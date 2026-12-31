import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { formatPriceBRL } from "../../src/components/domain/ServiceCard";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { DateInput } from "../../src/components/ui/MaskedInputs";
import { Screen } from "../../src/components/ui/Screen";
import { invalidateAgendaEffects } from "../../src/features/appointments/agenda-query-keys";
import { listOwnerProfessionals } from "../../src/features/professionals/api";
import type { OwnerProfessional } from "../../src/features/professionals/types";
import { listOwnerCustomers } from "../../src/features/customers/api";
import { listMonthlyCustomers } from "../../src/features/customers/monthly-api";
import { cancelRecurrenceOccurrence, endRecurrenceSeries, reactivateRecurrenceSeries, setRecurrenceSeriesActive } from "../../src/features/recurrence/api";
import { recurrenceLabel } from "../../src/features/recurrence/pricing";
import { CancellationCard } from "../../src/features/recurrence/CancellationCard";
import { PlanSummary } from "../../src/features/recurrence/PlanSummary";
import { RequestCard } from "../../src/features/recurrence/RequestCard";
import { decideRecurrenceRequest, decideSeriesCancellation, listCancellationRequests, listRecurrenceRequests } from "../../src/features/recurrence/requests-api";
import type { RecurrenceSeries } from "../../src/features/recurrence/types";
import { listOwnerProfessionalServices, listOwnerServices } from "../../src/features/services/api";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useLanguage } from "../../src/i18n/use-language";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useBack } from "../../src/lib/navigation/use-back";
import { useConfirmation } from "../../src/lib/use-confirmation";
import { useSupabaseSession } from "../../src/providers/AppProviders";
import { isRealDate } from "../../src/lib/dates/real-date";

type Tab = "active" | "requests";

export default function MonthlyCustomersScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const router = useRouter();
  const back = useBack();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const today = formatInstantInShopTime(new Date()).localDate;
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
  const [occurrenceDate, setOccurrenceDate] = useState(today);

  const data = useQuery({
    enabled: shopId !== null,
    queryFn: async () => {
      const id = shopId ?? "";
      const [customers, professionalServices, professionals, services, series] = await Promise.all([
        listOwnerCustomers(supabase, id),
        listOwnerProfessionalServices(supabase, id),
        listOwnerProfessionals(supabase, id),
        listOwnerServices(supabase, id),
        listMonthlyCustomers(supabase, id),
      ]);

      return { professionalServices: professionalServices.filter((item) => item.active), professionals, customers: customers.filter((customer) => customer.active), series, services };
    },
    queryKey: ["owner-recurring", shopId],
  });
  const requests = useQuery({ enabled: shopId !== null, queryFn: () => listRecurrenceRequests(supabase, shopId ?? ""), queryKey: ["owner-recurrence-requests", shopId] });
  const cancellations = useQuery({ enabled: shopId !== null, queryFn: () => listCancellationRequests(supabase, shopId ?? ""), queryKey: ["owner-recurrence-cancellations", shopId] });

  // The service and professional names behind each series' professional service; the card shows them on separate lines.
  const labels = useMemo(() => {
    const map = new Map<string, { professionalName: string; serviceName: string }>();
    for (const item of data.data?.professionalServices ?? []) {
      const professional = data.data?.professionals.find((candidate: OwnerProfessional) => candidate.id === item.professionalId);
      const service = data.data?.services.find((candidate) => candidate.id === item.serviceId);
      if (professional && service) map.set(item.id, { professionalName: professional.name, serviceName: service.name });
    }

    return map;
  }, [data.data]);

  const fail = (error: unknown, fallback: string) => setFeedback({ message: errorMessage(error, t, fallback), variant: "error" });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["owner-recurring"] });
    void queryClient.invalidateQueries({ queryKey: ["owner-recurrence-requests"] });
    void queryClient.invalidateQueries({ queryKey: ["owner-recurrence-cancellations"] });
    invalidateAgendaEffects(queryClient);
  };

  const decide = useMutation({
    mutationFn: (input: { accept: boolean; id: string }) => decideRecurrenceRequest(supabase, input.id, input.accept),
    onError: (error) => fail(error, t("recurrence.decideError")),
    onSuccess: refresh,
  });
  const decideCancel = useMutation({
    mutationFn: (input: { accept: boolean; seriesId: string }) => decideSeriesCancellation(supabase, input.seriesId, input.accept),
    onError: (error) => fail(error, t("recurrence.decideError")),
    onSuccess: (_data, input) => {
      setFeedback({ message: t(input.accept ? "recurrence.cancellationAccepted" : "recurrence.cancellationDeclined"), variant: "success" });
      refresh();
    },
  });
  const change = useMutation({
    mutationFn: (job: () => Promise<unknown>) => job(),
    onError: (error) => fail(error, t("owner.recurring.updateError")),
    onSuccess: refresh,
  });
  const confirming = useConfirmation<{ action: "cancelOccurrence" | "deactivate" | "end"; date?: string; item: RecurrenceSeries }>(change.isPending);

  const activeSeries = (data.data?.series ?? []).filter((item: RecurrenceSeries) => item.endedAt === null);
  const endedSeries = (data.data?.series ?? []).filter((item: RecurrenceSeries) => item.endedAt !== null);
  const busy = decide.isPending || change.isPending || decideCancel.isPending;
  const loading = shop.isLoading || data.isLoading;
  const loadError = shop.error ?? data.error;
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
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("owner.recurring.title")} />
            <Button label={t("owner.recurring.conflictsLink")} onPress={() => router.push("/recurrence-conflicts")} size="sm" testID="recurrence-conflicts-link" variant="outline" />
            <View className="flex-row gap-2">
              {tabButton("requests", requestsLabel)}
              {tabButton("active", t("recurrence.activeTab"))}
            </View>

            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? (
              <ErrorRetry
                message={errorMessage(loadError, t, t("owner.recurring.loadError"))}
                onRetry={() => {
                  if (shop.error) void shop.refetch();
                  if (data.error) void data.refetch();
                }}
                testID="recurring-retry"
              />
            ) : null}
            {shop.data === null ? <EmptyState title={t("common.noShop")} /> : null}

            {tab === "requests" ? (
              <>
                {requests.error ? <ErrorRetry message={errorMessage(requests.error, t, t("loadFailed.planRequests"))} onRetry={() => void requests.refetch()} testID="recurring-requests-retry" /> : null}
                {!requests.error && !cancellations.error && requests.data && cancellations.data && requests.data.length === 0 && cancellations.data.length === 0 ? <EmptyState title={t("recurrence.noRequests")} /> : null}
                {(requests.data ?? []).map((request) => (
                  <RequestCard busy={decide.isPending} key={request.id} onDecide={(accept) => decide.mutate({ accept, id: request.id })} request={request} />
                ))}
                {(cancellations.data ?? []).length > 0 || Boolean(cancellations.error) ? (
                  <View className="gap-3">
                    {cancellations.data?.length ? <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{t("recurrence.cancellationTitle")}</Text> : null}
                    {cancellations.error ? <ErrorRetry message={errorMessage(cancellations.error, t, t("loadFailed.planCancellations"))} onRetry={() => void cancellations.refetch()} testID="recurring-cancellations-retry" /> : null}
                    {(cancellations.data ?? []).map((request) => (
                      <CancellationCard busy={decideCancel.isPending} key={request.seriesId} onDecide={(accept) => decideCancel.mutate({ accept, seriesId: request.seriesId })} request={request} />
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}

            {tab === "active" ? (
              <>
                <Button label={t("recurrence.addManual")} onPress={() => router.push("/recurrence-manual")} size="sm" testID="recurring-manual" variant="outline" />
                <DateInput label={t("owner.recurring.occurrenceLabel")} onChangeValue={setOccurrenceDate} testID="recurrence-occurrence-date" value={occurrenceDate} />
                {!loadError && data.data && activeSeries.length === 0 && endedSeries.length === 0 ? <EmptyState title={t("owner.recurring.emptyActive")} /> : null}
                {[
                  { items: activeSeries, key: "active", title: t("owner.recurring.activeSection") },
                  { items: endedSeries, key: "ended", title: t("owner.recurring.endedSection") },
                ].map((group) => (
                  group.items.length > 0 ? (
                    <View className="gap-3" key={group.key}>
                      <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">{group.title}</Text>
                      {group.items.map((item: RecurrenceSeries) => (
                      <Card key={item.id} testID={`series-${item.id}`} variant="outlined">
                        <View className={`gap-2 ${item.endedAt !== null ? "opacity-70" : ""}`}>
                          <PlanSummary periodicity={recurrenceLabel(t, item.intervalWeeks)} title={labels.get(item.professionalServiceId)?.serviceName ?? (item.customerName || item.customerId)} />
                          <Text className="text-sm font-sans text-neutral-700">
                            {t("owner.recurring.priceState", {
                              price: item.specialPriceCents === null ? t("owner.recurring.catalogPrice") : formatPriceBRL(item.specialPriceCents),
                              state: item.endedAt !== null ? t("owner.recurring.endedBadge") : item.active ? t("owner.recurring.active") : t("owner.recurring.inactive"),
                            })}
                          </Text>
                          {labels.has(item.professionalServiceId) ? <Text className="text-sm font-sans text-neutral-700">{item.customerName || item.customerId}</Text> : null}
                          {labels.has(item.professionalServiceId) ? <Text className="text-sm font-sans text-neutral-700">{labels.get(item.professionalServiceId)?.professionalName}</Text> : null}
                          <Text className="text-sm font-sans text-neutral-700" style={{ fontVariant: ["tabular-nums"] }}>
                            {t("owner.recurring.when", { date: formatDateNumeric(item.localStartDate, language), time: item.localStartTime })}
                          </Text>
                          <View className="flex-row flex-wrap gap-2">
                            {item.endedAt !== null ? (
                              <Button
                                disabled={busy}
                                label={t("owner.recurring.reactivate")}
                                onPress={() => change.mutate(async () => {
                                  await reactivateRecurrenceSeries(supabase, item.id);
                                  setFeedback({ message: t("owner.recurring.reactivated"), variant: "success" });
                                })}
                                size="sm"
                                testID={`series-reactivate-${item.id}`}
                              />
                            ) : (
                              <>
                                {item.active ? <Button disabled={busy} label={t("common.deactivate")} onPress={() => confirming.ask({ action: "deactivate", item })} size="sm" testID={`series-deactivate-${item.id}`} variant="outline" /> : null}
                                <Button
                                  disabled={busy}
                                  label={t("owner.recurring.cancelOccurrence")}
                                  onPress={() => {
                                    if (!isRealDate(occurrenceDate)) return setFeedback({ message: t("payouts.form.dateInvalid"), variant: "error" });
                                    confirming.ask({ action: "cancelOccurrence", date: occurrenceDate, item });
                                  }}
                                  size="sm"
                                  testID={`series-cancel-${item.id}`}
                                  variant="outline"
                                />
                                <Button disabled={busy || !item.active} label={t("recurrence.endPlan")} onPress={() => confirming.ask({ action: "end", item })} size="sm" testID={`series-end-${item.id}`} variant="danger" />
                              </>
                            )}
                          </View>
                        </View>
                      </Card>

                      ))}
                    </View>
                  ) : null
                ))}
              </>
            ) : null}
            <ConfirmDialog
              body={confirming.target?.action === "deactivate" ? t("confirm.deactivateSeries.body") : confirming.target?.action === "cancelOccurrence" ? t("confirm.cancelOccurrence.body", { date: formatDateNumeric(confirming.target.date ?? "", language) }) : t("recurrence.endPlanBody")}
              busy={change.isPending}
              cancelLabel={confirming.target?.action === "cancelOccurrence" ? t("common.back") : t("common.cancel")}
              confirmLabel={confirming.target?.action === "deactivate" ? t("common.deactivate") : confirming.target?.action === "cancelOccurrence" ? t("confirm.cancelOccurrence.confirm") : t("recurrence.endPlan")}
              onCancel={confirming.cancel}
              onConfirm={() => confirming.confirm((target) => {
                if (target.action === "deactivate") change.mutate(() => setRecurrenceSeriesActive(supabase, target.item.id, false));
                else if (target.action === "cancelOccurrence") change.mutate(() => cancelRecurrenceOccurrence(supabase, target.item.id, target.date ?? ""));
                else change.mutate(() => endRecurrenceSeries(supabase, target.item.id));
              })}
              title={confirming.target?.action === "deactivate" ? t("confirm.deactivateSeries.title") : confirming.target?.action === "cancelOccurrence" ? t("confirm.cancelOccurrence.title") : t("recurrence.endPlanTitle")}
              visible={confirming.target !== null}
            />
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
