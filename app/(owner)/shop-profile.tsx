import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ComponentProps, ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { Image, Pressable, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { Input } from "../../src/components/ui/Input";
import { CepInput, PhoneInput } from "../../src/components/ui/MaskedInputs";
import { Screen } from "../../src/components/ui/Screen";
import { Toggle } from "../../src/components/ui/Toggle";
import { phoneDigits } from "../../src/features/account/phone";
import { SHOP_CATEGORIES } from "../../src/features/directory/categories";
import { hubMissing } from "../../src/features/directory/hub-missing";
import { HubMissingNotice } from "../../src/features/directory/HubMissingNotice";
import { useFromSetup } from "../../src/features/setup/from-setup";
import { addressFromColumns, EMPTY_ADDRESS } from "../../src/features/shops/address";
import type { ShopAddress } from "../../src/features/shops/address";
import { updateShopProfile } from "../../src/features/shops/api";
import { lookupCep, mergeCepResult } from "../../src/features/shops/cep";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";
import { pickShopLogo, pickShopPhoto } from "../../src/features/shops/pick-photo";
import { shopPhotoUrl, uploadShopPhoto } from "../../src/features/shops/shop-photos";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../src/providers/AppProviders";

const DESCRIPTION_MAX = 300;
const NAME_MAX = 80;

type Form = { address: ShopAddress; categories: string[]; description: string; hubVisible: boolean; name: string; phone: string; whatsapp: string };

export default function OwnerShopProfileScreen() {
  // A hidden tab stays mounted: without this it would reopen with old values and unsaved typing, and "Salvar" would write them back.
  const { generation } = useFreshOnFocus();

  return <ShopProfileForm key={generation} />;
}

function ShopProfileForm() {
  const { t } = useTranslation();
  const back = useBack();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { returnToSetup } = useFromSetup();
  // The owner is always on their own shop's address (ShopGate redirects any other host).
  const { shop } = useCurrentShop();
  const [form, setForm] = useState<Form>({ address: EMPTY_ADDRESS, categories: [], description: "", hubVisible: true, name: "", phone: "", whatsapp: "" });
  const [nameError, setNameError] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const numberRef = useRef<ComponentRef<typeof TextInput>>(null);
  const latestCep = useRef("");

  // The form follows the shop once, not on every refetch: a photo upload must not throw away what is being typed.
  const loadedShop = useRef<string | null>(null);
  useEffect(() => {
    if (!shop || loadedShop.current === shop.id) return;
    loadedShop.current = shop.id;
    setForm({ address: addressFromColumns(shop), categories: shop.categories, description: shop.description ?? "", hubVisible: shop.hubVisible, name: shop.name, phone: phoneDigits(shop.phone ?? ""), whatsapp: phoneDigits(shop.whatsapp ?? "") });
  }, [shop]);

  const patch = (next: Partial<Form>) => setForm((current) => ({ ...current, ...next }));
  // Editing the city by hand invalidates the IBGE code the lookup filled in.
  const patchAddress = (next: Partial<ShopAddress>) => setForm((current) => ({ ...current, address: { ...current.address, ...next, ...("city" in next ? { cityIbge: "" } : {}) } }));
  const changeCep = (cep: string) => {
    patchAddress({ cep });
    const digits = cep.replace(/\D/g, "");
    latestCep.current = digits;
    if (digits.length !== 8) return;

    void lookupCep(digits).then((result) => {
      if (result.status === "found") {
        // Ignore an answer for a CEP the owner has already changed.
        setForm((current) => (current.address.cep.replace(/\D/g, "") === digits ? { ...current, address: mergeCepResult(current.address, result.address) } : current));
        // Only a still-current answer moves the focus (a late one must not steal it).
        if (latestCep.current === digits) numberRef.current?.focus();
      } else {
        setFeedback({ message: t(result.status === "not-found" ? "owner.shop.cepNotFound" : "owner.shop.cepUnavailable"), variant: "error" });
      }
    });
  };
  const addressField = (key: keyof ShopAddress, label: string, example: string, extra: Partial<ComponentProps<typeof Input>> = {}) => (
    <Input label={label} onChangeText={(value) => patchAddress({ [key]: value })} placeholder={t(example as never)} testID={`shop-${key}`} value={form.address[key]} {...extra} />
  );
  const contactField = (key: "phone" | "whatsapp", label: string) => (
    <PhoneInput label={label} onChangeValue={(value) => patch({ [key]: value })} placeholder={t("examples.phone")} testID={`shop-${key}`} value={form[key]} />
  );
  const toggleCategory = (key: string) => patch({ categories: form.categories.includes(key) ? form.categories.filter((item) => item !== key) : [...form.categories, key] });

  const save = useMutation({
    mutationFn: () => updateShopProfile(supabase, shop!.id, form),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.shopProfile.saveError")), variant: "error" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["current-shop"] });
      setFeedback({ message: t("owner.shopProfile.saved"), variant: "success" });
      returnToSetup();
    },
  });
  const submit = () => {
    setNameError(!form.name.trim());
    if (shop && form.name.trim()) save.mutate();
  };

  // Photos are saved as soon as they are picked, like the profile photo of a person.
  const photo = useMutation({
    mutationFn: async (kind: "cover" | "logo") => {
      if (kind === "logo") {
        const data = await pickShopLogo();

        if (data === null || data === "invalid") return data;
        await uploadShopPhoto(supabase, shop!.id, { files: [{ column: "logo_path", data, kind: "logo" }], previous: [shop!.logoPath] });
      } else {
        const files = await pickShopPhoto(16 / 9, [1280, 640]);

        if (files === null || files === "invalid") return files;
        await uploadShopPhoto(supabase, shop!.id, {
          files: [{ column: "cover_path", data: files[0], kind: "cover" }, { column: "cover_thumb_path", data: files[1], kind: "cover-thumb" }],
          previous: [shop!.coverPath, shop!.coverThumbPath],
        });
      }

      return "saved" as const;
    },
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.shopProfile.photoError")), variant: "error" }),
    onSuccess: async (result) => {
      if (result === "invalid") setFeedback({ message: t("owner.shopProfile.photoInvalid"), variant: "error" });
      if (result === "saved") await queryClient.invalidateQueries({ queryKey: ["current-shop"] });
    },
  });

  const cover = shopPhotoUrl(supabase, shop?.coverPath ?? null);
  const logo = shopPhotoUrl(supabase, shop?.logoPath ?? null);
  const categoryNames = SHOP_CATEGORIES.filter((category) => form.categories.includes(category.key)).map((category) => t(`directory.categories.${category.key}`)).join(" · ");
  const place = [form.address.district, form.address.city].map((part) => part.trim()).filter(Boolean).join(", ");

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.shopProfile.title")} />
            <HubMissingNotice missing={shop ? hubMissing({ categories: form.categories, coverPath: shop.coverPath, hubVisible: form.hubVisible, ready: shop.ready }) : []} visible={Boolean(shop) && form.hubVisible} />

            <Card>
              <View className="gap-3">
                <Text className="text-base font-sans-semibold text-ink">{t("owner.shopProfile.cover")}</Text>
                <Text className="text-sm font-sans text-neutral-600">{t("owner.shopProfile.preview")}</Text>
                <View className="overflow-hidden rounded-[20px] border border-neutral-200 bg-surface" testID="profile-card-preview">
                  <View className="aspect-video w-full items-center justify-center bg-neutral-100" testID="profile-cover-box">
                    {cover ? <Image source={{ uri: cover }} style={{ height: "100%", width: "100%" }} testID="profile-cover" /> : <Text className="text-sm font-sans text-neutral-600">{t("owner.shopProfile.coverEmpty")}</Text>}
                  </View>
                  <View className="gap-1 p-4">
                    <Text className="text-base font-sans-semibold text-ink">{form.name.trim()}</Text>
                    {categoryNames ? <Text className="text-sm font-sans text-neutral-700">{categoryNames}</Text> : null}
                    {place ? <Text className="text-sm font-sans text-neutral-600">{place}</Text> : null}
                  </View>
                </View>
                <Button disabled={!shop || photo.isPending} label={t("owner.shopProfile.coverPick")} onPress={() => photo.mutate("cover")} size="sm" testID="profile-cover-pick" variant="outline" />
              </View>
            </Card>

            <Card>
              <View className="gap-3">
                <Text className="text-base font-sans-semibold text-ink">{t("owner.shopProfile.logo")}</Text>
                <Text className="text-sm font-sans text-neutral-600">{t("owner.shopProfile.logoHint")}</Text>
                {logo ? <View className="h-24 w-full rounded-2xl bg-neutral-100 p-2" testID="profile-logo-box"><Image resizeMode="contain" source={{ uri: logo }} style={{ height: "100%", width: "100%" }} testID="profile-logo" /></View> : null}
                <Button disabled={!shop || photo.isPending} label={t("owner.shopProfile.logoPick")} onPress={() => photo.mutate("logo")} size="sm" testID="profile-logo-pick" variant="outline" />
              </View>
            </Card>

            <Card>
              <View className="gap-3">
                <Input error={nameError ? t("owner.shopProfile.nameRequired") : undefined} label={t("owner.shopProfile.name")} maxLength={NAME_MAX} onChangeText={(name) => patch({ name })} placeholder={t("examples.shopName")} testID="profile-name" value={form.name} />
                <Input label={t("owner.shopProfile.description")} maxLength={DESCRIPTION_MAX} multiline onChangeText={(description) => patch({ description })} placeholder={t("owner.shopProfile.descriptionExample")} testID="profile-description" value={form.description} />
                <Text className="self-end text-xs font-sans text-neutral-600">{`${form.description.length}/${DESCRIPTION_MAX}`}</Text>
              </View>
            </Card>

            <Card>
              <View className="gap-2">
                <Text className="text-base font-sans-semibold text-ink">{t("owner.shopProfile.categories")}</Text>
                <Text className="text-sm font-sans text-neutral-600">{t("owner.shopProfile.categoriesHint")}</Text>
                {SHOP_CATEGORIES.map(({ key }) => {
                  const checked = form.categories.includes(key);

                  return (
                    <Pressable
                      accessibilityLabel={t(`directory.categories.${key}`)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      // react-native-web drops accessibilityState.checked: the browser needs the ARIA attribute.
                      aria-checked={checked}
                      className={`min-h-[44px] gap-0.5 rounded-xl border p-3 ${checked ? "border-accent bg-accent/10" : "border-neutral-200 bg-surface"}`}
                      key={key}
                      onPress={() => toggleCategory(key)}
                      testID={`profile-category-${key}`}
                    >
                      <Text className="text-base font-sans-semibold text-ink">{t(`directory.categories.${key}`)}</Text>
                      <Text className="text-xs font-sans text-neutral-600">{t(`directory.terms.${key}`)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </Card>

            <Card>
              <View className="gap-3">
                <CepInput label={t("owner.shop.cep")} onChangeValue={changeCep} testID="shop-cep" value={form.address.cep} />
                {addressField("street", t("owner.shop.street"), "examples.street")}
                {addressField("number", t("owner.shop.number"), "examples.number", { inputRef: numberRef })}
                {addressField("complement", t("owner.shop.complement"), "examples.complement")}
                {addressField("district", t("owner.shop.district"), "examples.district")}
                {addressField("city", t("owner.shop.city"), "examples.city")}
                {addressField("state", t("owner.shop.state"), "examples.state", { autoCapitalize: "characters", maxLength: 2 })}
                {contactField("phone", t("owner.shop.phone"))}
                {contactField("whatsapp", t("owner.shop.whatsapp"))}
              </View>
            </Card>

            <Card>
              <View className="gap-2">
                <View className="flex-row items-center justify-between gap-3">
                  <Text className="flex-1 text-base font-sans-semibold text-ink">{t("owner.shopProfile.hubVisible")}</Text>
                  <Toggle accessibilityLabel={t("owner.shopProfile.hubVisible")} onValueChange={(hubVisible) => patch({ hubVisible })} testID="profile-hub-visible" value={form.hubVisible} />
                </View>
                <Text className="text-sm font-sans text-neutral-600">{t("owner.shopProfile.hubVisibleHint")}</Text>
              </View>
            </Card>

            <Button disabled={!shop || save.isPending} label={t("owner.shopProfile.save")} onPress={submit} testID="profile-save" />
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
