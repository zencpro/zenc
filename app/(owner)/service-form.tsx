import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { Toggle } from "../../src/components/ui/Toggle";
import { Input, useFieldChain } from "../../src/components/ui/Input";
import { IntegerInput, MoneyInput } from "../../src/components/ui/MaskedInputs";
import { Screen } from "../../src/components/ui/Screen";
import { createService, setServiceActive, setServiceStandard, updateService } from "../../src/features/services/api";
import { setServiceCategories } from "../../src/features/services/categories";
import { CategoryPicker } from "../../src/features/services/CategoryPicker";
import { ServiceAssignments } from "../../src/features/services/ServiceAssignments";
import { useOwnerServiceCatalog } from "../../src/features/services/use-owner-catalog";
import { useServiceCategories } from "../../src/features/services/use-service-categories";
import { isIntegerInput, parseIntegerInput } from "../../src/features/services/validation";
import { errorMessage } from "../../src/i18n/errors";
import { centsToReaisInput, parseReaisToCents } from "../../src/lib/money";
import { useFromSetup } from "../../src/features/setup/from-setup";
import { useBack } from "../../src/lib/navigation/use-back";
import { useConfirmation } from "../../src/lib/use-confirmation";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// Create (no `id`) or edit (`?id=`) a service; editing also manages the standard flag, activation and which professionals offer it.
export default function OwnerServiceFormScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const field = useFieldChain(4);
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { catalog, shop, shopId } = useOwnerServiceCatalog();
  const service = id ? catalog.data?.services.find((candidate) => candidate.id === id) ?? null : null;
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  // Only what the owner changed, and in which form: a hidden tab stays mounted and moves from one service to another.
  const [picked, setPicked] = useState<{ form: string; ids: string[] } | null>(null);
  const categories = useServiceCategories(shopId);
  const formKey = id ?? "new";
  const changed = picked?.form === formKey ? picked.ids : null;
  const categoryIds = changed ?? (id ? (categories.data ?? []).filter((category) => category.serviceIds.includes(id)).map((category) => category.id) : []);
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [price, setPrice] = useState("25,00");
  const [priceOnRequest, setPriceOnRequest] = useState(false);
  const notify = (message: string, variant: "error" | "success") => setFeedback({ message, variant });
  // The categories carry their services' ids, so saving a service changes them too.
  const refresh = () => Promise.all([["owner-services"], ["service-categories"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  useEffect(() => {
    if (!service) return;
    setName(service.name);
    setDescription(service.description ?? "");
    setDurationMinutes(String(service.durationMinutes));
    setPrice(service.priceCents === null ? "" : centsToReaisInput(service.priceCents));
    setPriceOnRequest(service.priceOnRequest);
  }, [service]);

  const priceCents = parseReaisToCents(price);
  const validForm = name.trim().length > 0 && isIntegerInput(durationMinutes) && (priceOnRequest || priceCents !== null);

  const { fromSetup, returnToSetup } = useFromSetup();
  const save = useMutation({
    // `lost`: a new service exists but its categories were not saved. Not an error to retry: that would create it twice.
    mutationFn: async () => {
      const payload = { description: description.trim() || null, durationMinutes: parseIntegerInput(durationMinutes, "Duration"), name, priceCents: priceOnRequest ? null : priceCents, priceOnRequest };

      const saved = id ? await updateService(supabase, id, payload) : await createService(supabase, { ...payload, shopId: shopId ?? "" });
      if (!changed) return { lost: false };
      try {
        await setServiceCategories(supabase, saved.id, changed);
      } catch (error) {
        if (id) throw error;

        return { lost: true };
      }

      return { lost: false };
    },
    onError: (error) => notify(errorMessage(error, t, t("owner.services.saveError")), "error"),
    onSuccess: ({ lost }) => {
      void refresh().then(() => setPicked(null));
      if (lost) {
        setName("");
        setDescription("");
        notify(t("owner.services.categoriesNotSaved"), "error");

        return;
      }
      if (id) notify(t("owner.services.saved"), "success");
      else if (!fromSetup) router.navigate({ params: { saved: "1" }, pathname: "/services" });
      returnToSetup();
    },
  });

  const change = useMutation({
    mutationFn: (job: () => Promise<unknown>) => job(),
    onError: (error) => notify(errorMessage(error, t, t("owner.services.updateError")), "error"),
    onSuccess: () => {
      notify(t("owner.services.saved"), "success");
      void refresh();
    },
  });
  const deactivateConfirm = useConfirmation<string>(change.isPending);

  const loading = shop.isLoading || catalog.isLoading;
  const busy = save.isPending || change.isPending;
  const saveLabel = id ? t("owner.services.save") : t("owner.services.add");

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={id ? t("owner.services.editTitle") : t("owner.services.newTitle")} />
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} testID="service-toast" variant={feedback?.variant ?? "info"} visible={feedback !== null} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {catalog.error ? <ErrorRetry message={errorMessage(catalog.error, t, t("owner.services.loadError"))} testID="service-form-retry" /> : null}
            {id && catalog.data && !service ? <EmptyState title={t("owner.services.notFound")} /> : null}

            {!id || service ? (
              <Card>
                <View className="gap-3">
                  <Input {...field(0)} label={t("owner.services.nameLabel")} onChangeText={setName} placeholder={t("examples.serviceName")} testID="service-name" value={name} />
                  {shopId ? <CategoryPicker onChange={(ids) => setPicked({ form: formKey, ids })} saveLabel={saveLabel} shopId={shopId} value={categoryIds} /> : null}
                  <IntegerInput {...field(1)} label={t(priceOnRequest ? "owner.services.estimatedDurationLabel" : "owner.services.durationLabel")} maxDigits={4} onChangeValue={setDurationMinutes} placeholder={t("examples.minutes")} testID="service-duration" value={durationMinutes} />
                  <View className="flex-row items-center justify-between gap-3">
                    <Text className="flex-1 text-base font-sans-medium text-ink">{t("owner.services.priceOnRequestLabel")}</Text>
                    <Toggle accessibilityLabel={t("owner.services.priceOnRequestLabel")} onValueChange={setPriceOnRequest} testID="service-price-on-request" value={priceOnRequest} />
                  </View>
                  {priceOnRequest ? <Text className="text-sm font-sans text-neutral-600">{t("owner.services.priceOnRequestHint")}</Text> : <MoneyInput {...field(2)} label={t("owner.services.priceLabel")} onChangeValue={setPrice} testID="service-price" value={price} />}
                  <Input {...field(3)} label={t("owner.services.descriptionLabel")} onChangeText={setDescription} placeholder={t("examples.description")} testID="service-description" value={description} />
                  <Button disabled={!validForm || loading || busy || !shopId} label={saveLabel} onPress={() => save.mutate()} testID="service-save" />
                </View>
              </Card>
            ) : null}

            {service && catalog.data && shopId ? (
              <>
                <Button disabled={busy} label={service.isStandard ? t("owner.services.removeStandard") : t("owner.services.makeStandard")} onPress={() => change.mutate(() => setServiceStandard(supabase, service.id, !service.isStandard))} testID={`service-standard-${service.id}`} variant="outline" />
                <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.services.professionals")}</Text>
                <ServiceAssignments professionalServices={catalog.data.professionalServices} professionals={catalog.data.professionals} onFeedback={notify} service={service} shopId={shopId} />
                <Button disabled={busy} label={service.active ? t("common.deactivate") : t("common.activate")} onPress={() => (service.active ? deactivateConfirm.ask(service.id) : change.mutate(() => setServiceActive(supabase, service.id, true)))} testID={`service-toggle-${service.id}`} variant={service.active ? "danger" : "primary"} />
              </>
            ) : null}
            <ConfirmDialog
              body={t("confirm.deactivateService.body")}
              busy={change.isPending}
              cancelLabel={t("common.cancel")}
              confirmLabel={t("common.deactivate")}
              onCancel={deactivateConfirm.cancel}
              onConfirm={() => deactivateConfirm.confirm((serviceId) => change.mutate(() => setServiceActive(supabase, serviceId, false), { onSettled: deactivateConfirm.cancel }))}
              title={t("confirm.deactivateService.title")}
              visible={deactivateConfirm.target !== null}
            />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
