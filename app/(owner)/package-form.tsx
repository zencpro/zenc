import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Check, Minus, Plus } from "lucide-react-native";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { formatPriceBRL } from "../../src/components/domain/ServiceCard";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Input, useFieldChain } from "../../src/components/ui/Input";
import { IntegerInput, MoneyInput } from "../../src/components/ui/MaskedInputs";
import { Screen } from "../../src/components/ui/Screen";
import { Toggle } from "../../src/components/ui/Toggle";
import { listPackages, savePackage, setPackageActive } from "../../src/features/packages/api";
import { changeQuantity, MAX_QUANTITY, MIN_QUANTITY, normalTotalCents, toggleService, validatePackageForm } from "../../src/features/packages/form";
import type { FormItem } from "../../src/features/packages/form";
import { NoProfessionalHint } from "../../src/features/packages/NoProfessionalHint";
import { unservedServiceIds } from "../../src/features/packages/rules";
import { discountPercent } from "../../src/features/packages/shares";
import { useOwnerBookingChoices } from "../../src/features/packages/use-booking-choices";
import { CategorySections } from "../../src/features/services/CategorySections";
import { CategoryTags } from "../../src/features/services/CategoryTags";
import { groupByCategory } from "../../src/features/services/group-by-category";
import { useOwnerServiceCatalog } from "../../src/features/services/use-owner-catalog";
import { useServiceCategories } from "../../src/features/services/use-service-categories";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useColors } from "../../src/lib/design/theme/ThemeProvider";
import { centsToReaisInput } from "../../src/lib/money";
import { useBack } from "../../src/lib/navigation/use-back";
import { useConfirmation } from "../../src/lib/use-confirmation";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// Create (no `id`) or edit (`?id=`) a package of the catalogue.
export default function PackageFormScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const back = useBack();
  const router = useRouter();
  const field = useFieldChain(4);
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const { catalog } = useOwnerServiceCatalog();
  const categories = useServiceCategories(shopId);
  const packages = useQuery({ enabled: shopId !== null, queryFn: () => listPackages(supabase, shopId ?? ""), queryKey: ["owner-packages", shopId] });
  const existing = id ? packages.data?.find((candidate) => candidate.id === id) ?? null : null;
  // A service whose price is agreed per customer cannot be sold in a package.
  const services = (catalog.data?.services ?? []).filter((service) => service.active && !service.priceOnRequest).map((service) => ({ ...service, priceCents: service.priceCents ?? 0 }));
  const { choices } = useOwnerBookingChoices();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [priceText, setPriceText] = useState("");
  const [validityText, setValidityText] = useState("60");
  const [noValidity, setNoValidity] = useState(false);
  const [items, setItems] = useState<FormItem[]>([]);
  const unserved = new Set(unservedServiceIds(items.map((item) => item.serviceId), choices));
  const [submitted, setSubmitted] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);

  useEffect(() => {
    if (!existing) return;
    setName(existing.name);
    setDescription(existing.description ?? "");
    setPriceText(centsToReaisInput(existing.priceCents));
    setNoValidity(existing.validityDays === null);
    setValidityText(existing.validityDays === null ? "60" : String(existing.validityDays));
    setItems(existing.items.map((item) => ({ quantity: item.quantity, serviceId: item.serviceId })));
  }, [existing]);

  const result = validatePackageForm({ description, items, name, noValidity, priceText, validityText });
  const errors = submitted ? result.errors : {};
  const normalCents = normalTotalCents(items, services);
  const discount = result.priceCents === null ? null : discountPercent(normalCents, result.priceCents);

  const save = useMutation({
    mutationFn: (active: boolean) =>
      savePackage(supabase, { active, description, id: id ?? null, items, name, priceCents: result.priceCents ?? 0, shopId: shopId ?? "", validityDays: result.validityDays }),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.packages.saveError")), variant: "error" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["owner-packages"] });
      if (id) setFeedback({ message: t("owner.packages.saved"), variant: "success" });
      else router.navigate({ params: { saved: "1" }, pathname: "/packages" });
    },
  });
  const toggleActive = useMutation({
    mutationFn: (target: { active: boolean; id: string }) => setPackageActive(supabase, target.id, target.active),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.packages.saveError")), variant: "error" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["owner-packages"] });
      setFeedback({ message: t("owner.packages.saved"), variant: "success" });
    },
  });
  const deactivateConfirm = useConfirmation<string>(toggleActive.isPending);

  const submit = () => {
    setSubmitted(true);
    if (result.ok) save.mutate(existing ? existing.active : true);
  };
  const loading = shop.isLoading || catalog.isLoading || packages.isLoading;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={id ? t("owner.packages.editTitle") : t("owner.packages.newTitle")} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {id && packages.data && !existing ? <EmptyState title={t("owner.packages.notFound")} /> : null}

            {!id || existing ? (
              <>
                <Input
                  {...field(0)}
                  error={errors.name === "required" ? t("owner.packages.nameRequired") : errors.name === "tooLong" ? t("owner.packages.nameTooLong") : undefined}
                  label={t("owner.packages.name")}
                  onChangeText={(value) => setName(value.slice(0, 80))}
                  placeholder={t("examples.packageName")}
                  testID="package-name"
                  value={name}
                />
                <Input
                  {...field(1)}
                  error={errors.description ? t("owner.packages.descriptionTooLong") : undefined}
                  label={t("owner.packages.description")}
                  multiline
                  onChangeText={setDescription}
                  placeholder={t("examples.packageDescription")}
                  testID="package-description"
                  value={description}
                />

                <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.packages.services")}</Text>
                {services.length === 0 && !loading ? <Text className="text-sm font-sans text-neutral-600">{t("owner.packages.servicesEmpty")}</Text> : null}
                <CategorySections groups={groupByCategory(services, (service) => service.id, categories.data ?? [], t("categories.other"))}>
                  {(group, key) => (
                    <View className="overflow-hidden rounded-[20px] border border-neutral-200 bg-surface" testID={key === "all" ? "package-services" : `package-services-${key}`}>
                      {group.map((service, index) => {
                        const chosen = items.find((item) => item.serviceId === service.id);

                        return (
                          <View className={`min-h-[56px] flex-row items-center gap-3 px-4 py-2 ${index > 0 ? "border-t border-neutral-200" : ""}`} key={service.id}>
                            <Pressable
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: Boolean(chosen) }}
                              aria-checked={Boolean(chosen)}
                              className="min-h-[44px] flex-1 flex-row items-center gap-3"
                              onPress={() => setItems(toggleService(items, service.id))}
                              testID={`package-service-${service.id}`}
                            >
                              <View className={`h-6 w-6 items-center justify-center rounded-md border ${chosen ? "border-primary-500 bg-primary-500" : "border-neutral-300 bg-surface"}`}>
                                {chosen ? <Check color={colors.white} size={16} /> : null}
                              </View>
                              <View className="flex-1">
                                <Text className={`text-base ${chosen ? "font-sans-semibold text-ink" : "font-sans-medium text-neutral-700"}`}>{service.name}</Text>
                                <CategoryTags categories={categories.data ?? []} serviceId={service.id} />
                                <Text className="text-xs font-sans text-neutral-500">{formatPriceBRL(service.priceCents)}</Text>
                                {chosen && unserved.has(service.id) ? <NoProfessionalHint service={service.name} testID={`package-unserved-${service.id}`} /> : null}
                              </View>
                            </Pressable>
                            {chosen ? (
                              <View className="flex-row items-center gap-2">
                                <Pressable
                                  accessibilityLabel={t("owner.packages.decrease", { name: service.name })}
                                  accessibilityRole="button"
                                  className="h-9 w-9 items-center justify-center rounded-full border border-neutral-300"
                                  disabled={chosen.quantity <= MIN_QUANTITY}
                                  onPress={() => setItems(changeQuantity(items, service.id, -1))}
                                  testID={`package-qty-minus-${service.id}`}
                                >
                                  <Minus color={colors.ink} size={16} />
                                </Pressable>
                                <Text accessibilityLabel={t("owner.packages.quantity", { name: service.name })} className="w-7 text-center text-base font-sans-semibold text-ink" testID={`package-qty-${service.id}`}>{chosen.quantity}</Text>
                                <Pressable
                                  accessibilityLabel={t("owner.packages.increase", { name: service.name })}
                                  accessibilityRole="button"
                                  className="h-9 w-9 items-center justify-center rounded-full border border-neutral-300"
                                  disabled={chosen.quantity >= MAX_QUANTITY}
                                  onPress={() => setItems(changeQuantity(items, service.id, 1))}
                                  testID={`package-qty-plus-${service.id}`}
                                >
                                  <Plus color={colors.ink} size={16} />
                                </Pressable>
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </CategorySections>
                {errors.items ? <Text className="text-sm font-sans text-danger-500" testID="package-items-error">{t("owner.packages.servicesRequired")}</Text> : null}

                <MoneyInput {...field(2)} error={errors.price ? t("owner.packages.priceInvalid") : undefined} label={t("owner.packages.price")} onChangeValue={setPriceText} testID="package-price" value={priceText} />
                {items.length > 0 && result.priceCents !== null ? (
                  <Text className="text-sm font-sans-medium text-ink" testID="package-reference">
                    {t("owner.packages.reference", { normal: formatPriceBRL(normalCents), total: formatPriceBRL(result.priceCents) })}
                    {discount !== null && discount > 0 ? ` ${t("owner.packages.discount", { percent: discount })}` : ""}
                  </Text>
                ) : null}

                <View className="flex-row items-center justify-between gap-3">
                  <Text className="flex-1 text-base font-sans-medium text-ink">{t("owner.packages.noValidity")}</Text>
                  <Toggle accessibilityLabel={t("owner.packages.noValidity")} onValueChange={setNoValidity} testID="package-no-validity" value={noValidity} />
                </View>
                {noValidity ? null : (
                  <IntegerInput {...field(3)} error={errors.validity ? t("owner.packages.validityInvalid") : undefined} label={t("owner.packages.validity")} maxDigits={3} onChangeValue={setValidityText} testID="package-validity" value={validityText} />
                )}

                <Button disabled={save.isPending} label={t("owner.packages.save")} onPress={submit} testID="package-save" />
                {existing ? (
                  <Button
                    disabled={toggleActive.isPending}
                    label={existing.active ? t("common.deactivate") : t("common.activate")}
                    onPress={() => (existing.active ? deactivateConfirm.ask(existing.id) : toggleActive.mutate({ active: true, id: existing.id }))}
                    testID="package-toggle"
                    variant={existing.active ? "danger" : "primary"}
                  />
                ) : null}
              </>
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
            <ConfirmDialog
              body={t("confirm.deactivatePackage.body")}
              busy={toggleActive.isPending}
              cancelLabel={t("common.cancel")}
              confirmLabel={t("common.deactivate")}
              onCancel={deactivateConfirm.cancel}
              onConfirm={() => deactivateConfirm.confirm((packageId) => toggleActive.mutate({ active: false, id: packageId }, { onSettled: deactivateConfirm.cancel }))}
              title={t("confirm.deactivatePackage.title")}
              visible={deactivateConfirm.target !== null}
            />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
