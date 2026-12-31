import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { formatPriceBRL } from "../../src/components/domain/ServiceCard";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { FabAdd } from "../../src/components/ui/FabAdd";
import { Screen } from "../../src/components/ui/Screen";
import { listRecurrencePlans, planTitle } from "../../src/features/recurrence/plans-api";
import { PlanSummary } from "../../src/features/recurrence/PlanSummary";
import { recurrenceLabel } from "../../src/features/recurrence/pricing";
import { staffPlanPrice } from "../../src/features/recurrence/price-text";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function RecurrencePlansScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const { saved } = useLocalSearchParams<{ saved?: string }>();
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);

  useEffect(() => {
    if (!saved) return;
    setFeedback({ message: t("owner.plans.saved"), variant: "success" });
    router.setParams({ saved: undefined });
  }, [saved]);
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const plans = useQuery({ enabled: shopId !== null, queryFn: () => listRecurrencePlans(supabase, shopId ?? ""), queryKey: ["owner-recurrence-plans", shopId] });
  const loading = shop.isLoading || plans.isLoading;
  const loadError = shop.error ?? plans.error;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 96 }}>
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.plans.title")} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? <ErrorRetry message={errorMessage(loadError, t, t("loadFailed.plans"))} testID="recurrence-plans-retry" /> : null}
            {plans.data && plans.data.length === 0 ? <EmptyState title={t("owner.plans.empty")} /> : null}
            {(plans.data ?? []).map((plan) => {
              const price = staffPlanPrice(t, plan.priceCents, plan.weeks);

              return (
                <Card key={plan.id} testID={`plan-${plan.id}`} variant="outlined">
                  <View className="gap-2">
                    <PlanSummary amountText={price.amountText} caption={price.caption} normalText={t("recurrence.normalPrice", { price: formatPriceBRL(plan.normalCents) })} title={`${planTitle(plan)}${plan.active ? "" : ` ${t("owner.plans.inactive")}`}`} />
                    <Text className="text-sm font-sans text-neutral-700">{plan.serviceName} · {recurrenceLabel(t, plan.weeks)}</Text>
                    <View className="flex-row">
                      <Button label={t("common.edit")} onPress={() => router.push({ params: { id: plan.id }, pathname: "/recurrence-plan-form" })} size="sm" testID={`plan-edit-${plan.id}`} variant="outline" />
                    </View>
                  </View>
                </Card>
              );
            })}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </ScrollView>
      <FabAdd label={t("owner.plans.add")} onPress={() => router.push("/recurrence-plan-form")} />
    </Screen>
  );
}
