import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ConfirmDialog } from "../../../src/components/domain/ConfirmDialog";
import { EmptyState } from "../../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../src/components/domain/SkeletonLoader";
import { Toast } from "../../../src/components/domain/Toast";
import { Button } from "../../../src/components/ui/Button";
import { Card } from "../../../src/components/ui/Card";
import { Screen } from "../../../src/components/ui/Screen";
import { invalidateAgendaEffects } from "../../../src/features/appointments/agenda-query-keys";
import { getMyProfessionalProfile } from "../../../src/features/professionals/api";
import { endRecurrenceSeries, listMyRecurrenceSeries } from "../../../src/features/recurrence/api";
import type { MyRecurrenceSeries } from "../../../src/features/recurrence/api";
import { CancellationCard } from "../../../src/features/recurrence/CancellationCard";
import { PlanSummary } from "../../../src/features/recurrence/PlanSummary";
import { recurrenceLabel } from "../../../src/features/recurrence/pricing";
import { RequestCard } from "../../../src/features/recurrence/RequestCard";
import { decideRecurrenceRequest, decideSeriesCancellation, listCancellationRequests, listRecurrenceRequests } from "../../../src/features/recurrence/requests-api";
import { errorMessage } from "../../../src/i18n/errors";
import { useLanguage } from "../../../src/i18n/use-language";
import { formatDateNumeric } from "../../../src/lib/i18n/format";
import { useBack } from "../../../src/lib/navigation/use-back";
import { useConfirmation } from "../../../src/lib/use-confirmation";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

type Tab = "active" | "requests";

export default function ProfessionalRecurrenceScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  const router = useRouter();
  const language = useLanguage();
  const [tab, setTab] = useState<Tab>("requests");
  const { created } = useLocalSearchParams<{ created?: string }>();
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  // Coming back from the manual recurrence steps after creating the plan: confirm it here, once.
  useEffect(() => {
    if (!created) return;
    setTab("active");
    setFeedback({ message: t("owner.recurring.saved"), variant: "success" });
    router.setParams({ created: undefined });
  }, [created]);

  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", profile?.userId] });
  const requests = useQuery({
    enabled: Boolean(professional.data),
    queryFn: () => listRecurrenceRequests(supabase, professional.data?.shopId ?? ""),
    queryKey: ["professional-recurrence-requests", professional.data?.shopId],
  });
  const cancellations = useQuery({
    enabled: Boolean(professional.data),
    queryFn: () => listCancellationRequests(supabase, professional.data?.shopId ?? ""),
    queryKey: ["professional-recurrence-cancellations", professional.data?.shopId],
  });

  const decide = useMutation({
    mutationFn: (input: { accept: boolean; id: string }) => decideRecurrenceRequest(supabase, input.id, input.accept),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("recurrence.decideError")), variant: "error" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["professional-recurrence-requests"] });
      invalidateAgendaEffects(queryClient);
    },
  });

  const plans = useQuery({ queryFn: () => listMyRecurrenceSeries(supabase), queryKey: ["professional-recurrence-series"] });
  const activePlans = (plans.data ?? []).filter((plan) => plan.active);

  const endPlan = useMutation({
    mutationFn: (seriesId: string) => endRecurrenceSeries(supabase, seriesId),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("recurrence.decideError")), variant: "error" }),
    onSuccess: () => {
      setFeedback({ message: t("recurrence.planEnded"), variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["professional-recurrence-series"] });
      void queryClient.invalidateQueries({ queryKey: ["professional-recurrence-cancellations"] });
      invalidateAgendaEffects(queryClient);
    },
  });
  const ending = useConfirmation<MyRecurrenceSeries>(endPlan.isPending);

  const decideCancel = useMutation({
    mutationFn: (input: { accept: boolean; seriesId: string }) => decideSeriesCancellation(supabase, input.seriesId, input.accept),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("recurrence.decideError")), variant: "error" }),
    onSuccess: (_data, input) => {
      setFeedback({ message: t(input.accept ? "recurrence.cancellationAccepted" : "recurrence.cancellationDeclined"), variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["professional-recurrence-cancellations"] });
      invalidateAgendaEffects(queryClient);
    },
  });

  const waitingCount = (requests.data?.length ?? 0) + (cancellations.data?.length ?? 0);
  const requestsLabel = waitingCount > 0 ? t("recurrence.requestsTabCount", { count: waitingCount }) : t("recurrence.requestsTab");
  const tabButton = (key: Tab, label: string) => (
    <Button key={key} label={label} onPress={() => setTab(key)} size="sm" testID={`recurring-tab-${key}`} variant={tab === key ? "dark" : "outline"} />
  );

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("professional.hub.menu.recurrence")} />
            {professional.error ? <ErrorRetry message={errorMessage(professional.error, t, t("professional.profile.loadError"))} onRetry={() => void professional.refetch()} testID="recurrence-profile-retry" /> : null}
            {requests.error ? <ErrorRetry message={errorMessage(requests.error, t, t("loadFailed.planRequests"))} onRetry={() => void requests.refetch()} testID="recurrence-requests-retry" /> : null}
            {cancellations.error ? <ErrorRetry message={errorMessage(cancellations.error, t, t("loadFailed.planCancellations"))} onRetry={() => void cancellations.refetch()} testID="recurrence-cancellations-retry" /> : null}
            {plans.error ? <ErrorRetry message={errorMessage(plans.error, t, t("loadFailed.plans"))} onRetry={() => void plans.refetch()} testID="recurrence-plans-retry" /> : null}
            <View className="flex-row gap-2">
              {tabButton("requests", requestsLabel)}
              {tabButton("active", t("recurrence.activeTab"))}
            </View>

            {tab === "requests" ? (
              <>
                {requests.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
                {!professional.error && !requests.error && !cancellations.error && requests.data && cancellations.data && requests.data.length === 0 && cancellations.data.length === 0 ? <EmptyState title={t("recurrence.noRequests")} /> : null}
                {(requests.data ?? []).map((request) => (
                  <RequestCard busy={decide.isPending} key={request.id} onDecide={(accept) => decide.mutate({ accept, id: request.id })} request={request} />
                ))}
                {(cancellations.data ?? []).length > 0 ? (
                  <View className="gap-3">
                    <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("recurrence.cancellationTitle")}</Text>
                    {(cancellations.data ?? []).map((request) => (
                      <CancellationCard busy={decideCancel.isPending} key={request.seriesId} onDecide={(accept) => decideCancel.mutate({ accept, seriesId: request.seriesId })} request={request} />
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}

            {tab === "active" ? (
              <>
                <Button label={t("recurrence.addManual")} onPress={() => router.push("/professional-recurrence-manual")} size="sm" testID="recurring-manual" variant="outline" />
                {plans.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
                {!plans.error && plans.data && activePlans.length === 0 ? <EmptyState title={t("recurrence.emptyActive")} /> : null}
                {activePlans.length > 0 ? (
                  <View className="gap-3">
                    <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("recurrence.myPlansTitle")}</Text>
                    <Text className="text-sm font-sans text-neutral-600">{t("recurrence.noEnd")}</Text>
                    {activePlans.map((plan) => (
                      <Card key={plan.id} testID={`my-series-${plan.id}`} variant="outlined">
                        <View className="gap-2">
                          <PlanSummary periodicity={recurrenceLabel(t, plan.intervalWeeks)} title={plan.serviceName} />
                          <Text className="text-sm font-sans text-neutral-700">{plan.customerName}</Text>
                          <Text className="text-sm font-sans text-neutral-700" style={{ fontVariant: ["tabular-nums"] }}>{t("recurrence.startsOn", { date: formatDateNumeric(plan.localStartDate, language) })} · {plan.localStartTime}</Text>
                          <View className="flex-row">
                            <Button disabled={endPlan.isPending} label={t("recurrence.endPlan")} onPress={() => ending.ask(plan)} size="sm" testID={`my-series-end-${plan.id}`} variant="outline" />
                          </View>
                        </View>
                      </Card>
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}

            <ConfirmDialog
              body={t("recurrence.endPlanBody")}
              busy={endPlan.isPending}
              cancelLabel={t("common.cancel")}
              confirmLabel={t("recurrence.endPlan")}
              onCancel={ending.cancel}
              onConfirm={() => ending.confirm((plan) => endPlan.mutate(plan.id))}
              title={t("recurrence.endPlanTitle")}
              visible={ending.target !== null}
            />
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
