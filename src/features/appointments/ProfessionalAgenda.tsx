import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { AgendaCard } from "../../components/domain/AgendaCard";
import { AgendaDayPicker } from "../../components/domain/AgendaDayPicker";
import { AppointmentSheet } from "../../components/domain/AppointmentSheet";
import { DaySummaryCard } from "../../components/domain/DaySummaryCard";
import { EmptyState } from "../../components/domain/EmptyState";
import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { ScreenTopBar } from "../../components/domain/ScreenTopBar";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { Toast } from "../../components/domain/Toast";
import { Button } from "../../components/ui/Button";
import { Screen } from "../../components/ui/Screen";
import { RefreshableScrollView } from "../../components/ui/RefreshableScrollView";
import { quickActions } from "./agenda-actions";
import { agendaDatesQueryKey, agendaDateYears, listAgendaDates } from "./agenda-dates";
import { invalidateAgendaEffects } from "./agenda-query-keys";
import { reminderWhatsappUrl } from "./agenda-reminder";
import { allPages } from "./all-pages";
import { listMyProfessionalAgenda, setMyAppointmentStatus, type ProfessionalAgendaAppointment, type ProfessionalAppointmentStatus } from "./professional-agenda";
import { setPackagePaid } from "../packages/api";
import { PackagePaidPrompt } from "../packages/PackagePaidPrompt";
import { shouldAskPackagePaid } from "../packages/rules";
import { parseAgendaTarget } from "./agenda-target";
import { groupByLocalDate, pendingClosure } from "./agenda-view";
import { presetParams } from "../booking-type/presets";
import { buildDayTimeline, nextBusyStartAfter } from "./day-slots";
import { buildDaySummary } from "./day-summary";
import { getAvailableSlots } from "../../features/availability/api";
import { useBookingWindowDays } from "../availability/booking-window";
import { cancelAppointment } from "./lifecycle";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../../features/professionals/api";
import { getMyProfessionalReport } from "../../features/reports/api";
import { errorMessage } from "../../i18n/errors";
import { awaitingPrice, priceOnRequestWhatsappUrl } from "./price-on-request";
import { PricePrompt } from "./PricePrompt";
import { OverrideDialog } from "../availability/OverrideDialog";
import { usePriceAgreement } from "./use-price-agreement";
import { useCurrentShop } from "../shops/CurrentShopProvider";
import { useLanguage } from "../../i18n/use-language";
import { addLocalDays } from "../../lib/dates/calendar-strip-days";
import { formatDateNumeric } from "../../lib/i18n/format";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { useSupabaseSession } from "../../providers/AppProviders";
import { useConfirmation } from "../../lib/use-confirmation";
import { useNow } from "../../lib/use-now";
import { useRefreshAll } from "../../lib/use-refresh";
import { useLinkMarks } from "../customers/use-link-marks";

const PENDING_DAYS_BACK = 30;

function monthBounds(date: string) {
  const month = date.slice(0, 7);
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { monthEnd: `${month}-${String(lastDay).padStart(2, "0")}`, monthStart: `${month}-01` };
}

export type ProfessionalAgendaMode = "professional" | "owner";

export function ProfessionalAgenda({ header, mode = "professional" }: { header?: ReactNode; mode?: ProfessionalAgendaMode }) {
  const { t } = useTranslation();
  const pull = useRefreshAll();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  const now = useNow();
  const today = formatInstantInShopTime(now).localDate;
  const windowDays = useBookingWindowDays();
  const windowEnd = addLocalDays(today, windowDays);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const selectedDate = pickedDate ?? today;
  const withinBookingWindow = selectedDate >= today && selectedDate <= windowEnd;
  const isBeyondWindow = selectedDate > windowEnd;
  const { monthEnd, monthStart } = monthBounds(selectedDate);

  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", profile?.userId] });
  // With the profile already here, a refresh that failed changes nothing on the screen.
  const profileError = professional.data ? null : professional.error;
  const dotYears = useMemo(() => agendaDateYears(selectedDate, today, true), [selectedDate, today]);
  const dotDates = useQueries({
    combine: (results) => [...new Set(results.flatMap((result) => result.data ?? []))].sort(),
    queries: dotYears.map((year) => ({
      queryFn: () => listAgendaDates(supabase, { targetShop: null, year }),
      queryKey: agendaDatesQueryKey("mine", year),
    })),
  });
  const beyondWindowDates = useMemo(() => dotDates.filter((d) => d > windowEnd), [dotDates, windowEnd]);
  const agenda = useQuery({
    queryFn: () => allPages((offset) => listMyProfessionalAgenda(supabase, { limit: 100, offset, rangeEnd: monthEnd, rangeStart: monthStart })),
    queryKey: ["professional-agenda", monthStart, monthEnd],
  });
  const pendingStart = addLocalDays(today, -PENDING_DAYS_BACK);
  const pendingAgenda = useQuery({
    queryFn: () => allPages((offset) => listMyProfessionalAgenda(supabase, { limit: 100, offset, rangeEnd: today, rangeStart: pendingStart })),
    queryKey: ["professional-agenda", "pending", pendingStart, today],
  });
  const services = useQuery({ queryFn: () => listMyProfessionalServices(supabase), queryKey: ["my-professional-services"] });
  const activeServices = useMemo(() => (services.data ?? []).filter((service) => service.active), [services.data]);
  // Free times come from the shortest service; the booking flow then offers only the services that fit the chosen time.
  const shortest = useMemo(() => [...activeServices].sort((a, b) => a.durationMinutes - b.durationMinutes)[0] ?? null, [activeServices]);
  const slots = useQuery({
    enabled: Boolean(professional.data && shortest) && withinBookingWindow,
    queryFn: () => getAvailableSlots(supabase, { professionalId: professional.data?.id ?? "", professionalServiceId: shortest?.professionalServiceId ?? "", localDate: selectedDate }),
    queryKey: ["professional-slots", professional.data?.id, shortest?.professionalServiceId, selectedDate],
  });

  const showSlots = withinBookingWindow && agenda.data !== undefined;
  const activeSlots = useMemo(() => (showSlots ? (slots.data ?? []) : []), [showSlots, slots.data]);
  const pending = useMemo(() => pendingClosure(pendingAgenda.data ?? [], now), [now, pendingAgenda.data]);
  const grouped = useMemo(() => groupByLocalDate(agenda.data ?? []), [agenda.data]);
  const dayAppointments = useMemo(() => grouped.get(selectedDate) ?? [], [grouped, selectedDate]);
  const timeline = useMemo(() => buildDayTimeline(dayAppointments, activeSlots, now), [activeSlots, dayAppointments, now]);
  const showEarned = selectedDate <= today;
  const router = useRouter();
  const { booked, date, moved, open } = useLocalSearchParams<{ booked?: string; date?: string; moved?: string; open?: string }>();
  // Coming back from the move screen after a successful move: confirm it here, once.
  useEffect(() => {
    if (!moved) return;
    setFeedback({ message: t("professional.agenda.appointmentMoved"), variant: "success" });
    router.setParams({ moved: undefined });
  }, [moved]);
  // Coming back from the booking flow after a successful booking: confirm it here, once.
  useEffect(() => {
    if (!booked) return;
    setFeedback({ message: t("professional.agenda.bookSuccess"), variant: "success" });
    router.setParams({ booked: undefined });
  }, [booked]);
  const earned = useQuery({
    enabled: showEarned,
    queryFn: () => getMyProfessionalReport(supabase, selectedDate, selectedDate),
    queryKey: ["professional-report", selectedDate, selectedDate],
  });
  const summary = useMemo(() => buildDaySummary(dayAppointments, activeSlots, now), [activeSlots, dayAppointments, now]);

  const fail = (error: unknown, fallback: string) => setFeedback({ message: errorMessage(error, t, fallback), variant: "error" });


  const [openId, setOpenId] = useState<string | null>(null);
  // Coming from a notification: show that day and open that appointment, once.
  useEffect(() => {
    const target = parseAgendaTarget({ date, open });

    if (!target.date && !target.open) return;
    if (target.date) setPickedDate(target.date);
    if (target.open) setOpenId(target.open);
    router.setParams({ date: undefined, open: undefined });
  }, [date, open]);
  const openAppointment = [...pending, ...dayAppointments].find((appointment) => appointment.id === openId) ?? null;
  // Once both lists finished loading without the linked appointment, forget it so it never opens later by surprise.
  useEffect(() => {
    if (!openId) return;
    if (!agenda.isSuccess || !pendingAgenda.isSuccess) return;
    if (agenda.isFetching || pendingAgenda.isFetching) return;
    if (openAppointment) return;
    setOpenId(null);
  }, [agenda.isFetching, agenda.isSuccess, openAppointment, openId, pendingAgenda.isFetching, pendingAgenda.isSuccess]);
  const selectDate = (next: string) => {
    setPickedDate(next);
    setOpenId(null);
  };
  const openStart = openAppointment ? formatInstantInShopTime(new Date(openAppointment.startsAt)) : null;
  const openRemindUrl = openAppointment && openStart
    ? reminderWhatsappUrl(t, openAppointment, openStart, now)
    : null;

  // "Pacote pago?" (the owner serving as a professional only): asked once, when the first appointment of an unpaid package is completed.
  const markPaid = useMutation({
    mutationFn: (input: { customerId: string; id: string }) => setPackagePaid(supabase, input.id, true),
    onError: (error) => fail(error, t("owner.packages.saveError")),
    onSuccess: (_data, input) => {
      invalidateAgendaEffects(queryClient, input.customerId);
      void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
    },
  });
  const askPaid = useConfirmation<{ customerId: string; id: string; name: string }>(markPaid.isPending);
  const setStatus = useMutation({
    mutationFn: (input: { ask?: { customerId: string; id: string; name: string }; customerId?: string | null; id: string; status: ProfessionalAppointmentStatus }) => setMyAppointmentStatus(supabase, input.id, input.status),
    onError: (error) => fail(error, t("professional.agenda.updateError")),
    onSuccess: (_data, input) => {
      if (input.ask) askPaid.ask(input.ask);
      setFeedback({ message: t("professional.agenda.updated"), variant: "success" });
      invalidateAgendaEffects(queryClient, input.customerId ?? openAppointment?.customerId);
      void queryClient.invalidateQueries({ queryKey: ["professional-earnings"] });
      void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
    },
  });

  const cancel = useMutation({
    mutationFn: (input: { customerId?: string | null; id: string }) => cancelAppointment(supabase, input.id),
    onError: (error) => fail(error, t("professional.agenda.updateError")),
    onSuccess: (_data, input) => {
      setOpenId(null);
      setFeedback({ message: t("professional.agenda.appointmentCancelled"), variant: "success" });
      invalidateAgendaEffects(queryClient, input.customerId);
      void queryClient.invalidateQueries({ queryKey: ["professional-earnings"] });
      void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
    },
  });


  const agreement = usePriceAgreement(t, () => setOpenId(null));
  const marks = useLinkMarks();
  const shopName = useCurrentShop().shop?.name ?? "";
  const pricing = (appointment: ProfessionalAgendaAppointment) => ({ durationMinutes: appointment.serviceDurationMinutesSnapshot, id: appointment.id, priceCents: appointment.servicePriceCentsSnapshot, serviceName: appointment.serviceNameSnapshot });
  const busy = setStatus.isPending || cancel.isPending;

  const renderAppointment = (appointment: ProfessionalAgendaAppointment, withDate = false) => {
    const startsAt = formatInstantInShopTime(new Date(appointment.startsAt));
    const actions = quickActions({ canConfirm: true, endsAt: appointment.endsAt, now, status: appointment.status });

    return (
      <AgendaCard
        actions={actions}
        appointmentId={appointment.id}
        awaitingPrice={awaitingPrice(appointment)}
        busy={busy}
        customerName={appointment.customerName}
        note={marks.appointment(appointment.id)}
        warning={marks.appointmentWarning(appointment.id)?.text}
        key={appointment.id}
        onComplete={() => setStatus.mutate({
          ask: shouldAskPackagePaid(appointment, profile?.role === "owner" ? "owner" : "professional") && appointment.customerPackageId
            ? { customerId: appointment.customerId, id: appointment.customerPackageId, name: appointment.packageName ?? "" }
            : undefined,
          customerId: appointment.customerId,
          id: appointment.id,
          status: "completed",
        })}
        onConfirm={() => (awaitingPrice(appointment) ? agreement.open(pricing(appointment), true) : setStatus.mutate({ customerId: appointment.customerId, id: appointment.id, status: "confirmed" }))}
        onNoShow={() => setStatus.mutate({ customerId: appointment.customerId, id: appointment.id, status: "no_show" })}
        onOpen={() => setOpenId(appointment.id)}
        packageName={appointment.packageName}
        status={appointment.status}
        testPrefix="professional"
        timeLabel={`${withDate ? `${formatDateNumeric(startsAt.localDate, language)} ` : ""}${startsAt.localTime}`}
      />
    );
  };

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <RefreshableScrollView as={KeyboardAwareScrollView} bottomOffset={24} onRefresh={pull.onRefresh} refreshing={pull.refreshing} keyboardShouldPersistTaps="handled" className="flex-1">
        <View className="items-center gap-4 p-5">
          <ScreenTopBar title={t("professional.agenda.title")} />
          {header}
          <View className="w-full max-w-[420px]">
            <Button label={t("professional.agenda.book")} onPress={() => router.push((mode === "owner" ? "/book-type" : "/professional-book-type") as never)} testID="professional-new-booking" />
          </View>
          {profileError ? (
            <View className="w-full max-w-[420px]">
              <ErrorRetry
                message={errorMessage(profileError, t, t("professional.agenda.loadError"))}
                onRetry={() => void professional.refetch()}
                testID="professional-profile-retry"
              />
            </View>
          ) : null}
          {!profileError && (pending.length > 0 || pendingAgenda.error) ? (
            <View className="w-full max-w-[420px] gap-3" testID="professional-pending-closure">
              <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">
                {t("professional.agenda.pendingTitle")}
              </Text>
              {pending.length > 0 ? <Text className="text-sm font-sans text-neutral-600">{t("professional.agenda.pendingHint")}</Text> : null}
              {pendingAgenda.error ? (
                <ErrorRetry
                  message={errorMessage(pendingAgenda.error, t, t("professional.agenda.loadError"))}
                  onRetry={() => void pendingAgenda.refetch()}
                  testID="professional-pending-retry"
                />
              ) : null}
              {pending.map((appointment) => renderAppointment(appointment, true))}
            </View>
          ) : null}
          <View className="w-full max-w-[420px]">
            <AgendaDayPicker
              beyondWindowDates={beyondWindowDates}
              markedDates={dotDates}
              maxDate={windowEnd}
              onChange={selectDate}
              selectedDate={selectedDate}
              testID="professional-agenda-date"
              today={today}
            />
          </View>
          {profileError ? null : (
            <>
              {/* Without the day's appointments its zeros would be a wrong answer, not an empty day. */}
              {agenda.error && !agenda.data ? null : <View className="w-full max-w-[420px]">
                <DaySummaryCard earnedCents={showEarned ? (earned.data?.days[0]?.earningsCents ?? 0) : null} summary={summary} testID="professional-day-summary" />
              </View>}
              <View className="w-full max-w-[420px] gap-3">
                <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">
                  {t("professional.agenda.slotsTitle")}
                </Text>
                {isBeyondWindow ? (
                  <Text className="text-sm font-sans text-neutral-600" testID="professional-beyond-window-hint">
                    {t("professional.agenda.beyondWindowHint")}
                  </Text>
                ) : null}
                {agenda.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
                {agenda.error ? (
                  <ErrorRetry
                    message={errorMessage(agenda.error, t, t("professional.agenda.loadError"))}
                    onRetry={() => void agenda.refetch()}
                    testID="professional-agenda-retry"
                  />
                ) : null}
                {withinBookingWindow && services.error ? (
                  <ErrorRetry
                    message={t("loadFailed.services")}
                    onRetry={() => void services.refetch()}
                    testID="professional-services-retry"
                  />
                ) : null}
                {withinBookingWindow && !services.error && slots.isLoading ? <SkeletonBlock height={48} width={320} /> : null}
                {withinBookingWindow && !services.error && slots.error ? (
                  <ErrorRetry
                    message={errorMessage(slots.error, t, t("professional.agenda.loadError"))}
                    onRetry={() => void slots.refetch()}
                    testID="professional-slots-retry"
                  />
                ) : null}
                {!withinBookingWindow && !agenda.isLoading && !agenda.error && dayAppointments.length === 0 ? (
                  <EmptyState title={t("professional.agenda.noAppointmentsDay")} />
                ) : null}
                {withinBookingWindow && !agenda.isLoading && !agenda.error && !services.isLoading && !services.error && !slots.isLoading && !slots.error && timeline.length === 0 ? (
                  <EmptyState title={t("professional.agenda.noFreeSlots")} />
                ) : null}
                {timeline.map((entry) =>
                  entry.kind === "appointment" ? (
                    renderAppointment(entry.appointment)
                  ) : (
                    <Pressable
                      accessibilityRole={mode === "professional" ? "button" : undefined}
                      className="flex-row items-center justify-between rounded-xl border border-dashed border-neutral-300 p-3"
                      disabled={mode !== "professional"}
                      key={`free-${entry.slot.startsAt}`}
                      onPress={() => router.push({
                        params: presetParams({ localDate: entry.slot.localDate, localTime: entry.slot.localTime, startsAt: entry.slot.startsAt, until: nextBusyStartAfter(dayAppointments, entry.slot.startsAt) }),
                        pathname: "/professional-book-type",
                      } as never)}
                      testID="professional-free-slot"
                    >
                      <Text className="text-lg font-display-semibold text-ink" style={{ fontVariant: ["tabular-nums"] }}>
                        {entry.time}
                      </Text>
                      <Text className="text-sm font-sans text-neutral-600">{t("professional.agenda.freeSlot")}</Text>
                    </Pressable>
                  ),
                )}
              </View>
            </>
          )}

          <OverrideDialog busy={agreement.busy} extend onCancel={agreement.dismissConfirmation} onConfirm={agreement.confirmOverride} reasons={agreement.confirmation ?? []} visible={agreement.confirmation !== null} />
          <PricePrompt appointment={agreement.target?.appointment ?? null} busy={agreement.busy} confirm={agreement.target?.confirm ?? true} error={agreement.error} onClose={agreement.close} onSubmit={agreement.submit} />
          <AppointmentSheet
            appointment={openAppointment && openStart ? {
              customerName: openAppointment.customerName,
                linkMark: marks.appointment(openAppointment.id),
                linkWarning: marks.appointmentWarning(openAppointment.id)?.text,
              customerPhone: openAppointment.customerPhone,
              dateLabel: formatDateNumeric(openStart.localDate, language),
              id: openAppointment.id,
              notes: openAppointment.notes ?? null,
              packageName: openAppointment.packageName,
              priceCents: openAppointment.servicePriceCentsSnapshot,
              priceOnRequest: openAppointment.priceOnRequest,
              serviceName: openAppointment.serviceNameSnapshot,
              status: openAppointment.status,
              timeLabel: openStart.localTime,
            } : null}
            busy={busy}
            onCancel={() => openAppointment && cancel.mutate({ customerId: openAppointment.customerId, id: openAppointment.id })}
            onClose={() => setOpenId(null)}
            onCorrectPrice={() => openAppointment && agreement.open(pricing(openAppointment), false)}
            priceMessageUrl={openAppointment && openStart && awaitingPrice(openAppointment) ? priceOnRequestWhatsappUrl(t, { business: shopName, customerName: openAppointment.customerName, date: formatDateNumeric(openStart.localDate, language), phone: openAppointment.customerPhone, service: openAppointment.serviceNameSnapshot, time: openStart.localTime }) : null}
            onMove={() => {
              if (!openAppointment || !openStart) return;
              setOpenId(null);
              if (mode === "owner") {
                router.push({
                  params: { appointmentId: openAppointment.id, date: openStart.localDate, from: "mine" },
                  pathname: "/owner-move-appointment",
                } as never);
              } else {
                router.push({
                  params: { appointmentId: openAppointment.id, date: openStart.localDate },
                  pathname: "/move-appointment",
                });
              }
            }}
            onOpenCustomer={() => {
              const customerId = openAppointment?.customerId;
              setOpenId(null);
              if (!customerId) return;
              if (mode === "owner") router.push({ params: { id: customerId }, pathname: "/customer-detail" });
              else router.push(`/clients/${customerId}` as never);
            }}
            remindUrl={openRemindUrl}
            testPrefix="professional"
          />
          <PackagePaidPrompt
            busy={markPaid.isPending}
            onLater={askPaid.cancel}
            onYes={() => askPaid.confirm((target) => markPaid.mutate({ customerId: target.customerId, id: target.id }))}
            packageName={askPaid.target?.name ?? ""}
            visible={askPaid.target !== null}
          />
          <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
        </View>
      </RefreshableScrollView>
    </Screen>
  );
}
