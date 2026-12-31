import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { CheckCircle2, UserX, XCircle } from "lucide-react-native";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { Toast } from "../../src/components/domain/Toast";
import { Input } from "../../src/components/ui/Input";
import { DateInput, MoneyInput } from "../../src/components/ui/MaskedInputs";

import { ChartSection } from "../../src/components/charts/ChartSection";
import { ColumnChart } from "../../src/components/charts/ColumnChart";
import { DonutChart } from "../../src/components/charts/DonutChart";
import { SERVICE_SLICE_COLORS } from "../../src/components/charts/geometry";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { formatPriceBRL } from "../../src/components/domain/ServiceCard";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { InfoHint } from "../../src/components/domain/InfoHint";
import { StatTile } from "../../src/components/domain/StatTile";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { Screen } from "../../src/components/ui/Screen";
import { RefreshableScrollView } from "../../src/components/ui/RefreshableScrollView";
import { BREAKDOWN_COLORS, BreakdownCard } from "../../src/features/owner-reports/BreakdownCard";
import { breakdown, professionalRows, payoutsPaidByProfessional, sumShopReport, topByValue } from "../../src/features/owner-reports/build";
import { getPayoutOverview, listProfessionalPayouts } from "../../src/features/payouts/api";
import { PeriodBreakdown } from "../../src/features/payouts/owner/PeriodBreakdown";
import { getShopReport } from "../../src/features/owner-reports/api";
import { ownerReportCsv } from "../../src/features/reports/csv";
import { useCsvLabels } from "../../src/features/reports/use-csv-labels";
import { saveExportFile } from "../../src/features/account/export-file";
import { deleteRentPayment, listRentPayments, recordRentPayment } from "../../src/features/owner-reports/rent";
import { parseReaisToCents } from "../../src/lib/money";
import { dailySeries, daysBetween, percentChange, previousRange, WEEKLY_THRESHOLD_DAYS } from "../../src/features/reports/build-report";
import { errorMessage } from "../../src/i18n/errors";
import { useLanguage } from "../../src/i18n/use-language";
import { addLocalDays } from "../../src/lib/dates/calendar-strip-days";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { useColors } from "../../src/lib/design/theme/ThemeProvider";
import { formatWeekdayShort } from "../../src/lib/i18n/format";
import { useConfirmation } from "../../src/lib/use-confirmation";
import { useSupabaseSession } from "../../src/providers/AppProviders";
import { useRefreshAll } from "../../src/lib/use-refresh";

type Period = "month" | "quarter" | "week";

function rangeFor(period: Period, today: string) {
  if (period === "week") return { end: today, start: addLocalDays(today, -6) };
  if (period === "quarter") return { end: today, start: addLocalDays(today, -89) };

  return { end: today, start: `${today.slice(0, 8)}01` };
}

export default function OwnerRevenueScreen() {
  const colors = useColors();
  const { t } = useTranslation();
  const pull = useRefreshAll();
  const language = useLanguage();
  const { supabase } = useSupabaseSession();
  const [period, setPeriod] = useState<Period>("month");
  const today = formatInstantInShopTime(new Date()).localDate;
  const range = useMemo(() => rangeFor(period, today), [period, today]);
  const previous = useMemo(() => previousRange(range.start, range.end), [range]);

  const current = useQuery({ queryFn: () => getShopReport(supabase, range.start, range.end), queryKey: ["owner-report", range.start, range.end] });
  const before = useQuery({ queryFn: () => getShopReport(supabase, previous.start, previous.end), queryKey: ["owner-report", previous.start, previous.end] });

  const queryClient = useQueryClient();
  const router = useRouter();
  const payments = useQuery({ queryFn: () => listRentPayments(supabase, range.start, range.end), queryKey: ["rent-payments", range.start, range.end] });
  // Money paid out to commission professionals in the period, and the running balance still owed (not period-bound). Failures just hide the lines.
  const payouts = useQuery({ queryFn: () => listProfessionalPayouts(supabase, range.start, range.end), queryKey: ["payout-history", "revenue", range.start, range.end] });
  const payoutOverview = useQuery({ queryFn: () => getPayoutOverview(supabase), queryKey: ["payout-overview"] });
  const paidOut = useMemo(() => payoutsPaidByProfessional(payouts.data ?? []), [payouts.data]);
  // Rent payment form: one professional at a time; remove opens ConfirmDialog.
  const [payingFor, setPayingFor] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const refreshRent = () => {
    void queryClient.invalidateQueries({ queryKey: ["owner-report"] });
    void queryClient.invalidateQueries({ queryKey: ["rent-payments"] });
  };
  const savePayment = useMutation({
    mutationFn: (input: { amountCents: number; professionalId: string }) => recordRentPayment(supabase, { ...input, note, paidOn }),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.revenue.loadError")), variant: "error" }),
    onSuccess: () => {
      setPayingFor(null);
      setFeedback({ message: t("owner.revenue.paymentSaved"), variant: "success" });
      refreshRent();
    },
  });
  const removePayment = useMutation({
    mutationFn: (id: string) => deleteRentPayment(supabase, id),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.revenue.loadError")), variant: "error" }),
    onSuccess: () => {
      setFeedback({ message: t("owner.revenue.paymentRemoved"), variant: "success" });
      refreshRent();
    },
  });
  const removing = useConfirmation<string>(removePayment.isPending);
  const openPayment = (professionalId: string, owedCents: number) => {
    setPayingFor(professionalId);
    setAmount((Math.max(owedCents, 0) / 100).toFixed(2).replace(".", ","));
    setPaidOn(today);
    setNote("");
  };
  const submitPayment = (professionalId: string) => {
    const cents = parseReaisToCents(amount);

    if (cents === null) return setFeedback({ message: t("owner.revenue.invalidAmount"), variant: "error" });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return setFeedback({ message: t("payouts.form.dateInvalid"), variant: "error" });
    savePayment.mutate({ amountCents: cents, professionalId });
  };

  const csvLabels = useCsvLabels();
  const report = current.data;
  const exportCsv = async () => {
    if (!report) return;
    try {
      await saveExportFile({ content: ownerReportCsv(report, csvLabels), filename: `revenue-${range.start}_${range.end}.csv`, mimeType: "text/csv;charset=utf-8" });
    } catch {
      setFeedback({ message: t("csv.exportError"), variant: "error" });
    }
  };
  const totals = report ? sumShopReport(report) : null;
  const previousTotals = before.data ? sumShopReport(before.data) : null;
  const money = (cents: number) => formatPriceBRL(cents);
  const delta = (now: number, was: number | undefined): string | undefined => {
    if (before.error) return undefined;
    const change = was === undefined ? null : percentChange(now, was);

    return change === null ? t("professional.reports.noPrevious") : `${change > 0 ? "+" : ""}${change}% ${t("professional.reports.vsPrevious")}`;
  };
  // Per-professional and per-service change against the previous period (null when there is nothing to compare).
  const professionalDelta = (professionalId: string, now: number) => {
    const was = before.data?.professionals.find((b) => b.professionalId === professionalId)?.grossCents;

    return delta(now, was);
  };
  const shortDelta = (now: number, was: number | undefined) => {
    const change = was === undefined ? null : percentChange(now, was);

    return change === null ? "" : ` · ${change > 0 ? "+" : ""}${change}%`;
  };
  const hasActivity = totals ? totals.completed + totals.cancelled + totals.noShow > 0 || totals.packagesCents > 0 || (report?.days.some((d) => d.upcoming > 0) ?? false) : false;

  const grouped = daysBetween(range.start, range.end) > WEEKLY_THRESHOLD_DAYS;
  // One stacked column per day (or week): single services and plan visits on the day they happened, packages on the day they were paid.
  const byType = report
    ? {
        packages: dailySeries(report.packages.items.map((item) => ({ date: item.paidOn, value: item.priceCents })), range.start, range.end, (item) => item.value),
        plan: dailySeries(report.days, range.start, range.end, (d) => d.planCents),
        single: dailySeries(report.days, range.start, range.end, (d) => d.singleCents),
      }
    : null;
  const revenueData = (byType?.single ?? []).map((p, index) => {
    const segments = (["single", "plan", "packages"] as const).map((key) => ({ color: BREAKDOWN_COLORS[key], key, value: byType?.[key][index]?.value ?? 0 }));

    return {
      key: p.key,
      label: grouped ? `${p.from.slice(8)}/${p.from.slice(5, 7)}` : (byType?.single.length ?? 0) <= 8 ? formatWeekdayShort(p.from, language) : p.from.slice(8),
      segments,
      value: segments.reduce((sum, segment) => sum + segment.value, 0),
    };
  });
  const rows = report ? professionalRows(report) : [];
  // Chair rent owes nothing back, unless a balance from before the switch is still open or payouts were paid in the period.
  const hasPayouts = (row: (typeof rows)[number]) =>
    row.compensationType !== "chair_rental" ||
    Boolean(payoutOverview.data?.some((o) => o.professionalId === row.professionalId)) ||
    Boolean(paidOut[row.professionalId]);
  const payoutLines = (professionalId: string) => {
    const item = payoutOverview.data?.find((o) => o.professionalId === professionalId);

    if (!item) return null;

    return (
      <>
        <PeriodBreakdown item={item} showTotal testIdPrefix={`revenue-period-${professionalId}`} />
        <Button label={t("owner.revenue.viewPayouts")} onPress={() => router.push("/payouts" as never)} size="sm" testID={`revenue-payouts-link-${professionalId}`} variant="outline" />
      </>
    );
  };
  const donutColor = (key: string, index: number) => (key === "other" ? colors.neutral[500] : SERVICE_SLICE_COLORS[index % SERVICE_SLICE_COLORS.length]);
  const professionalItems = report ? topByValue(report.professionals.map((b) => ({ key: b.professionalId, name: b.name, value: b.grossCents }))) : [];
  // Services only (single and plan visits): packages are in the breakdown card, not mixed into this chart.
  const serviceItems = report ? topByValue(report.services.map((s) => ({ key: s.serviceId, name: s.name, value: s.grossCents }))) : [];
  const label = (item: { key: string; name: string }) => (item.key === "other" ? t("professional.reports.other") : item.name);

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <RefreshableScrollView className="flex-1" onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
        <View className="items-center gap-4 p-5">
          <Text accessibilityRole="header" className="w-full max-w-[420px] text-3xl leading-[44px] font-display-bold text-ink">{t("owner.revenue.title")}</Text>
          <View className="w-full max-w-[420px] flex-row flex-wrap gap-2">
            {(["week", "month", "quarter"] as const).map((key) => (
              <Button
                key={key}
                label={t(`professional.reports.period${key === "week" ? "Week" : key === "month" ? "Month" : "Quarter"}`)}
                onPress={() => setPeriod(key)}
                size="sm"
                testID={`revenue-period-${key}`}
                variant={period === key ? "dark" : "outline"}
              />
            ))}
          </View>

          <View className="w-full max-w-[420px] gap-3">
            {report ? <Button label={t("csv.export")} onPress={() => void exportCsv()} size="sm" testID="report-export" variant="outline" /> : null}
            {current.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {current.error ? <ErrorRetry message={errorMessage(current.error, t, t("owner.revenue.loadError"))} onRetry={() => void current.refetch()} testID="revenue-retry" /> : null}
            {report && totals ? (
              <>
                <View className="flex-row flex-wrap gap-3">
                  <StatTile label={t("owner.revenue.revenue")} sublabel={delta(totals.grossCents, previousTotals?.grossCents)} testID="stat-revenue" value={money(totals.grossCents)} />
                </View>
                <BreakdownCard packagesCount={report.packages.count} rows={breakdown(totals, previousTotals)} />
                {before.error ? <ErrorRetry message={errorMessage(before.error, t, t("loadFailed.previousPeriod"))} onRetry={() => void before.refetch()} testID="revenue-previous-retry" /> : null}
                <View className="flex-row flex-wrap gap-3">
                  <StatTile
                    corner={<InfoHint accessibilityLabel={t("owner.revenue.averageTicketInfo")} body={t("owner.revenue.averageTicketBody")} corner testID="ticket-hint" title={t("owner.revenue.averageTicket")} />}
                    label={t("owner.revenue.averageTicket")}
                    sublabel={`${t("owner.revenue.averageTicketHint")}${totals.averageTicketCents === null ? "" : shortDelta(totals.averageTicketCents, previousTotals?.averageTicketCents ?? undefined)}`}
                    testID="stat-average-ticket"
                    value={totals.averageTicketCents === null ? "—" : money(totals.averageTicketCents)}
                  />
                  <StatTile
                    corner={totals.packageShareCents > 0 ? <InfoHint accessibilityLabel={t("owner.revenue.packageShareInfo")} body={t("owner.revenue.packageShareBody")} corner testID="package-share-hint" title={t("owner.revenue.packageShareTitle")} /> : undefined}
                    footer={totals.packageShareCents > 0 ? <Text className="text-xs font-sans text-neutral-500" testID="package-share-caption">{t("owner.revenue.packageShareCaption", { amount: money(totals.packageShareCents) })}</Text> : undefined}
                    label={t("owner.revenue.shopIncome")}
                    sublabel={`${t("owner.revenue.shopIncomeHint")}${shortDelta(totals.shopIncomeCents, previousTotals?.shopIncomeCents)}`}
                    testID="stat-shop-income"
                    value={money(totals.shopIncomeCents)}
                  />
                  <StatTile label={t("professional.reports.completed")} sublabel={delta(totals.completed, previousTotals?.completed)} testID="stat-completed" value={String(totals.completed)} />
                  <StatTile
                    label={t("professional.reports.cancellationRate")}
                    sublabel={t("professional.reports.cancellationHint", { count: totals.cancelled + totals.noShow })}
                    testID="stat-cancellation"
                    value={totals.cancellationRate === null ? "—" : `${Math.round(totals.cancellationRate * 100)}%`}
                  />
                </View>

                {!hasActivity ? <EmptyState title={t("professional.reports.empty")} /> : null}
                {hasActivity ? (
                  <>
                    <ChartSection rows={revenueData.filter((d) => d.value > 0).map((d) => ({ label: d.label, value: money(d.value) }))} testID="section-revenue" title={t(grouped ? "owner.revenue.byWeek" : "owner.revenue.byDay")}>
                      <ColumnChart accessibilityLabel={t("owner.revenue.revenue")} data={revenueData} formatTick={(v) => (v === 0 ? "0" : String(Math.round(v / 100)))} formatValue={money} testID="chart-revenue" />
                    </ChartSection>

                    {professionalItems.length > 0 ? (
                      <ChartSection rows={professionalItems.map((i) => ({ label: label(i), value: `${money(i.value)}${i.key === "other" ? "" : shortDelta(i.value, before.data?.professionals.find((x) => x.professionalId === i.key)?.grossCents)}` }))} testID="section-professionals" title={t("owner.revenue.byProfessional")}>
                        <DonutChart
                          centerLabel={t("owner.revenue.revenue")}
                          centerValue={money(totals.grossCents)}
                          formatValue={money}
                          slices={professionalItems.map((i, index) => ({ color: donutColor(i.key, index), key: i.key, label: label(i), value: i.value }))}
                          testID="donut-professionals"
                        />
                      </ChartSection>
                    ) : null}

                    {serviceItems.length > 0 ? (
                      <ChartSection rows={serviceItems.map((i) => ({ label: label(i), value: `${money(i.value)}${i.key === "other" ? "" : shortDelta(i.value, before.data?.services.find((x) => x.serviceId === i.key)?.grossCents)}` }))} testID="section-services" title={t("owner.revenue.byService")}>
                        <DonutChart
                          centerLabel={t("owner.revenue.revenue")}
                          centerValue={money(totals.singleCents + totals.planCents)}
                          formatValue={money}
                          slices={serviceItems.map((i, index) => ({ color: donutColor(i.key, index), key: i.key, label: label(i), value: i.value }))}
                          testID="donut-services"
                        />
                      </ChartSection>
                    ) : null}

                    <ChartSection
                      rows={[
                        { label: t("professional.reports.outcomeCompleted"), value: String(totals.completed) },
                        { label: t("professional.reports.outcomeCancelled"), value: String(totals.cancelled) },
                        { label: t("professional.reports.outcomeNoShow"), value: String(totals.noShow) },
                      ]}
                      testID="section-outcome"
                      title={t("professional.reports.byOutcome")}
                    >
                      <DonutChart
                        centerLabel={t("professional.reports.total")}
                        centerValue={String(totals.completed + totals.cancelled + totals.noShow)}
                        slices={[
                          { color: colors.success[500], icon: CheckCircle2, key: "completed", label: t("professional.reports.outcomeCompleted"), value: totals.completed },
                          { color: colors.danger[500], icon: XCircle, key: "cancelled", label: t("professional.reports.outcomeCancelled"), value: totals.cancelled },
                          { color: colors.warning[500], icon: UserX, key: "no_show", label: t("professional.reports.outcomeNoShow"), value: totals.noShow },
                        ]}
                        testID="donut-outcome"
                      />
                    </ChartSection>
                  </>
                ) : null}

                <Text accessibilityRole="header" className="pt-2 text-lg font-display-semibold text-ink">{t("owner.revenue.professionalsTable")}</Text>
                {payouts.error ? <ErrorRetry message={errorMessage(payouts.error, t, t("loadFailed.payoutHistory"))} onRetry={() => void payouts.refetch()} testID="revenue-payouts-retry" /> : null}
                {payoutOverview.error ? <ErrorRetry message={errorMessage(payoutOverview.error, t, t("loadFailed.payouts"))} onRetry={() => void payoutOverview.refetch()} testID="revenue-payout-overview-retry" /> : null}
                {rows.map((row) => (
                  <Card
                    corner={row.rentEstimateCents > 0 ? <InfoHint accessibilityLabel={t("owner.revenue.rentInfo")} body={t("owner.revenue.rentBody")} corner testID={`rent-hint-${row.professionalId}`} title={t("owner.revenue.rentTitle")} /> : undefined}
                    key={row.professionalId}
                    testID={`professional-row-${row.professionalId}`}
                    variant="outlined"
                  >
                    <View className="gap-2">
                      <View className={`flex-row items-center justify-between${row.rentEstimateCents > 0 ? " pr-8" : ""}`}>
                        <Text className="text-base font-sans-semibold text-ink">{row.name}</Text>
                        <Text className="text-xs font-sans text-neutral-500">{t("owner.revenue.colCompleted")}: {row.completed}</Text>
                      </View>
                      <View className="flex-row justify-between">
                        <Text className="text-sm font-sans text-neutral-600">{t("owner.revenue.colRevenue")}</Text>
                        <Text className="text-sm font-sans-medium text-ink">{money(row.grossCents)}</Text>
                      </View>
                      {!before.error ? <Text className="text-right text-xs font-sans text-neutral-500" testID={`professional-delta-${row.professionalId}`}>{professionalDelta(row.professionalId, row.grossCents)}</Text> : null}
                      <View className="flex-row justify-between">
                        <Text className="text-sm font-sans text-neutral-600">{t("owner.revenue.colProfessionalShare")}</Text>
                        <Text className="text-sm font-sans-medium text-ink">{money(row.professionalShareCents)}</Text>
                      </View>
                      {row.rentEstimateCents > 0 ? (
                        <View className="flex-row justify-between">
                          <Text className="text-sm font-sans text-neutral-600">{t("owner.revenue.rentEstimate")}</Text>
                          <Text className="text-sm font-sans-medium text-ink">{money(row.rentEstimateCents)}</Text>
                        </View>
                      ) : null}
                      {row.compensationType === "chair_rental" || row.rentPaidCents > 0 ? (
                        <View className="flex-row justify-between">
                          <Text className="text-sm font-sans text-neutral-600">{t("owner.revenue.rentPaid")}</Text>
                          <Text className="text-sm font-sans-medium text-ink">{money(row.rentPaidCents)}</Text>
                        </View>
                      ) : null}
                      {row.compensationType === "salary" || row.salaryPaidCents > 0 ? (
                        <View className="flex-row justify-between">
                          <Text className="text-sm font-sans text-neutral-600">{t("owner.revenue.salaryPaid")}</Text>
                          <Text className="text-sm font-sans-medium text-ink" testID={`revenue-salary-paid-${row.professionalId}`}>{money(row.salaryPaidCents)}</Text>
                        </View>
                      ) : null}
                      <View className="flex-row justify-between">
                        <Text className="text-sm font-sans-semibold text-ink">{t("owner.revenue.colShopShare")}</Text>
                        <Text className="text-sm font-sans-semibold text-ink">{money(row.shopShareCents)}</Text>
                      </View>
                      {row.compensationType === "chair_rental" && payingFor !== row.professionalId ? (
                        <Button label={t("owner.revenue.recordPayment")} onPress={() => openPayment(row.professionalId, row.rentEstimateCents - row.rentPaidCents)} size="sm" testID={`rent-pay-${row.professionalId}`} variant="outline" />
                      ) : null}
                      {hasPayouts(row) && payouts.data ? (
                        <View className="flex-row justify-between">
                          <Text className="flex-1 text-sm font-sans text-neutral-600">{t(row.salaryPaidCents > 0 ? "owner.revenue.payoutsPaidWithSalary" : "owner.revenue.payoutsPaid")}</Text>
                          <Text className="text-sm font-sans-medium text-ink" testID={`revenue-payouts-paid-${row.professionalId}`}>{money(paidOut[row.professionalId] ?? 0)}</Text>
                        </View>
                      ) : null}
                      {hasPayouts(row) ? payoutLines(row.professionalId) : null}
                      {payingFor === row.professionalId ? (
                        <View className="gap-2">
                          <MoneyInput label={t("owner.revenue.paymentAmount")} onChangeValue={setAmount} testID="rent-amount" value={amount} />
                          <DateInput label={t("owner.revenue.paymentDate")} onChangeValue={setPaidOn} testID="rent-date" value={paidOn} />
                          <Input label={t("owner.revenue.paymentNote")} onChangeText={setNote} placeholder={t("examples.note")} testID="rent-note" value={note} />
                          <View className="flex-row gap-2">
                            <Button disabled={savePayment.isPending} label={t("owner.revenue.savePayment")} onPress={() => submitPayment(row.professionalId)} size="sm" testID="rent-pay-save" />
                            <Button label={t("owner.revenue.cancelPayment")} onPress={() => setPayingFor(null)} size="sm" variant="outline" />
                          </View>
                        </View>
                      ) : null}
                    </View>
                  </Card>
                ))}
                {totals.rentEstimateCents > 0 || (payments.data?.length ?? 0) > 0 || Boolean(payments.error) ? (
                  <View className="gap-2" testID="rent-payments">
                    {payments.error && !payments.data ? null : <Text accessibilityRole="header" className="pt-2 text-lg font-display-semibold text-ink">{t("owner.revenue.paymentsTitle")}</Text>}
                    {payments.error ? <ErrorRetry message={errorMessage(payments.error, t, t("loadFailed.rentPayments"))} onRetry={() => void payments.refetch()} testID="revenue-payments-retry" /> : null}
                    {!payments.error && payments.data?.length === 0 ? <Text className="text-sm font-sans text-neutral-600">{t("owner.revenue.noPayments")}</Text> : null}
                    {(payments.data ?? []).map((payment) => (
                      <Card key={payment.id} testID={`rent-payment-${payment.id}`} variant="outlined">
                        <View className="flex-row items-center justify-between gap-2">
                          <View className="flex-1 gap-0.5">
                            <Text className="text-base font-sans-semibold text-ink">{payment.professionalName}</Text>
                            <Text className="text-sm font-sans text-neutral-600" style={{ fontVariant: ["tabular-nums"] }}>
                              {payment.paidOn} · {money(payment.amountCents)}
                            </Text>
                            {payment.note ? <Text className="text-xs font-sans text-neutral-500">{payment.note}</Text> : null}
                          </View>
                          <Button
                            disabled={removePayment.isPending}
                            label={t("owner.revenue.removePayment")}
                            onPress={() => removing.ask(payment.id)}
                            size="sm"
                            testID={`rent-remove-${payment.id}`}
                            variant="danger"
                          />
                        </View>
                      </Card>
                    ))}
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
        </View>
        <ConfirmDialog
          body={t("confirm.removeRent.body")}
          busy={removePayment.isPending}
          cancelLabel={t("common.cancel")}
          confirmLabel={t("common.remove")}
          onCancel={removing.cancel}
          onConfirm={() => removing.confirm((id) => removePayment.mutate(id))}
          title={t("confirm.removeRent.title")}
          visible={removing.target !== null}
        />
        <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
      </RefreshableScrollView>
    </Screen>
  );
}
