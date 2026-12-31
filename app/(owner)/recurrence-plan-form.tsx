import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { RadioBlock } from "../../src/components/domain/RadioBlock";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { Input, useFieldChain } from "../../src/components/ui/Input";
import { IntegerInput, MoneyInput } from "../../src/components/ui/MaskedInputs";
import { Screen } from "../../src/components/ui/Screen";
import { listRecurrencePlans, saveRecurrencePlan } from "../../src/features/recurrence/plans-api";
import { recurrencePriceText } from "../../src/features/recurrence/price-text";
import { CategorySections } from "../../src/features/services/CategorySections";
import { CategoryTags } from "../../src/features/services/CategoryTags";
import { groupByCategory } from "../../src/features/services/group-by-category";
import { useOwnerServiceCatalog } from "../../src/features/services/use-owner-catalog";
import { useServiceCategories } from "../../src/features/services/use-service-categories";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { centsToReaisInput, parseReaisToCents } from "../../src/lib/money";
import { useBack } from "../../src/lib/navigation/use-back";
import { useConfirmation } from "../../src/lib/use-confirmation";
import { useSupabaseSession } from "../../src/providers/AppProviders";

type PlanPayload = { active: boolean; id: string | null; name: string; priceCents: number; serviceId: string; weeks: number };
type SavedPlan = { id: string; name: string; priceCents: number; serviceId: string; weeks: number };

// Create (no `id`) or edit (`?id=`) a recurrence plan.
export default function RecurrencePlanFormScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const field = useFieldChain(3);
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const { catalog } = useOwnerServiceCatalog();
  const categories = useServiceCategories(shopId);
  const plans = useQuery({ enabled: shopId !== null, queryFn: () => listRecurrencePlans(supabase, shopId ?? ""), queryKey: ["owner-recurrence-plans", shopId] });
  const plan = id ? plans.data?.find((candidate) => candidate.id === id) ?? null : null;
  // A service whose price is agreed per customer cannot be offered in a plan.
  const services = (catalog.data?.services ?? []).filter((service) => service.active && !service.priceOnRequest);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [priceText, setPriceText] = useState("");
  const [weeksText, setWeeksText] = useState("1");
  const [nameTouched, setNameTouched] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);

  useEffect(() => {
    if (!plan) return;
    setServiceId(plan.serviceId);
    setName(plan.name ?? "");
    setPriceText(centsToReaisInput(plan.priceCents));
    setWeeksText(String(plan.weeks));
  }, [plan]);

  const priceCents = parseReaisToCents(priceText);
  const weeks = Number(weeksText);
  const weeksValid = Number.isInteger(weeks) && weeks >= 1 && weeks <= 12;
  const nameValid = name.trim().length > 0;
  const valid = serviceId !== null && nameValid && priceCents !== null && weeksValid;

  const save = useMutation({
    mutationFn: (payload: PlanPayload) => saveRecurrencePlan(supabase, payload),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.plans.saveError")), variant: "error" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["owner-recurrence-plans"] });
      if (id) setFeedback({ message: t("owner.plans.saved"), variant: "success" });
      else router.navigate({ params: { saved: "1" }, pathname: "/recurrence-plans" });
    },
  });
  const deactivateConfirm = useConfirmation<SavedPlan>(save.isPending);
  const savedSnapshot = (target: NonNullable<typeof plan>): SavedPlan => ({
    id: target.id,
    name: target.name ?? "",
    priceCents: target.priceCents,
    serviceId: target.serviceId,
    weeks: target.weeks,
  });

  const loading = shop.isLoading || catalog.isLoading || plans.isLoading;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={id ? t("owner.plans.editTitle") : t("owner.plans.newTitle")} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {id && plans.data && !plan ? <EmptyState title={t("owner.plans.notFound")} /> : null}

            {!id || plan ? (
              <>
                <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.plans.service")}</Text>
                <CategorySections groups={groupByCategory(services, (service) => service.id, categories.data ?? [], t("categories.other"))}>
                  {(group) => <RadioBlock items={group.map((service) => ({ below: <CategoryTags categories={categories.data ?? []} serviceId={service.id} />, key: `plan-service-${service.id}`, label: service.name, onPress: () => setServiceId(service.id), selected: service.id === serviceId }))} />}
                </CategorySections>
                <Card>
                  <View className="gap-4">
                    <Input {...field(0)} error={nameTouched && !nameValid ? t("owner.plans.nameRequired") : undefined} label={t("owner.plans.name")} onChangeText={(value) => { setNameTouched(true); setName(value.slice(0, 60)); }} placeholder={t("examples.planTitle")} testID="plan-name" value={name} />
                    <MoneyInput {...field(1)} label={t("owner.plans.price")} onChangeValue={setPriceText} testID="plan-price" value={priceText} />
                    <View className="flex-row gap-2">
                      <Button label={t("owner.plans.quickWeekly")} onPress={() => setWeeksText("1")} size="sm" testID="plan-weeks-1" variant={weeksText === "1" ? "dark" : "outline"} />
                      <Button label={t("owner.plans.quickBiweekly")} onPress={() => setWeeksText("2")} size="sm" testID="plan-weeks-2" variant={weeksText === "2" ? "dark" : "outline"} />
                    </View>
                    <IntegerInput {...field(2)} label={t("owner.plans.every")} maxDigits={2} onChangeValue={setWeeksText} placeholder={t("examples.weeks")} testID="plan-weeks" value={weeksText} />
                    {priceCents !== null && weeksValid ? <Text className="text-sm font-sans-medium text-ink" testID="plan-summary">{recurrencePriceText(t, priceCents, weeks)}</Text> : null}
                  </View>
                </Card>
                <Button
                  disabled={!valid || save.isPending}
                  label={t("owner.plans.save")}
                  onPress={() => save.mutate({ active: plan ? plan.active : true, id: id ?? null, name, priceCents: priceCents ?? 0, serviceId: serviceId ?? "", weeks })}
                  testID="plan-save"
                />
                {plan ? (
                  <Button
                    disabled={save.isPending}
                    label={plan.active ? t("common.deactivate") : t("common.activate")}
                    onPress={() => (plan.active ? deactivateConfirm.ask(savedSnapshot(plan)) : save.mutate({ ...savedSnapshot(plan), active: true }))}
                    testID="plan-toggle"
                    variant={plan.active ? "danger" : "primary"}
                  />
                ) : null}
              </>
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
            <ConfirmDialog
              body={t("confirm.deactivatePlan.body")}
              busy={save.isPending}
              cancelLabel={t("common.cancel")}
              confirmLabel={t("common.deactivate")}
              onCancel={deactivateConfirm.cancel}
              onConfirm={() => deactivateConfirm.confirm((saved) => save.mutate({ ...saved, active: false }, { onSettled: deactivateConfirm.cancel }))}
              title={t("confirm.deactivatePlan.title")}
              visible={deactivateConfirm.target !== null}
            />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
