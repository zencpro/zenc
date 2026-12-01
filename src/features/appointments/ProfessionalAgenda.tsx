import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { AgendaCard } from "../../components/domain/AgendaCard";
import { AppointmentSheet } from "../../components/domain/AppointmentSheet";
import { ProfessionalBookingSheet } from "../../components/domain/ProfessionalBookingSheet";
import { CalendarStrip } from "../../components/domain/CalendarStrip";
import { DaySummaryCard } from "../../components/domain/DaySummaryCard";
import { EmptyState } from "../../components/domain/EmptyState";
import { ScreenTopBar } from "../../components/domain/ScreenTopBar";
import { SkeletonBlock } from "../../components/domain/SkeletonLoader";
import { Toast } from "../../components/domain/Toast";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { RefreshableScrollView } from "../../components/ui/RefreshableScrollView";
import { quickActions } from "./agenda-actions";
import { listMyProfessionalAgenda, setMyAppointmentStatus, type ProfessionalAgendaAppointment, type ProfessionalAppointmentStatus } from "./professional-agenda";
import { setPackagePaid } from "../packages/api";
import { PackagePaidPrompt } from "../packages/PackagePaidPrompt";
import { shouldAskPackagePaid } from "../packages/rules";
import { parseAgendaTarget } from "./agenda-target";
import { groupByLocalDate, markAppointmentDays, pendingClosure } from "./agenda-view";
import { bookAsProfessional, searchMyCustomers, type ProfessionalCustomerInput } from "./professional-booking";
import { getMyClient } from "../../features/clients/api";
import { presetParams } from "../booking-type/presets";
import { buildDayTimeline, nextBusyStartAfter, slotFitsService } from "./day-slots";
import { buildDaySummary } from "./day-summary";
import { getAvailableSlots } from "../../features/availability/api";
import type { AvailableSlot } from "../../features/availability/types";
import { cancelAppointment } from "./lifecycle";
import { whatsappUrl } from "../../features/clients/format";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../../features/professionals/api";
import { getMyProfessionalReport } from "../../features/reports/api";
import { errorMessage } from "../../i18n/errors";
import { awaitingPrice, priceOnRequestWhatsappUrl } from "./price-on-request";
import { PricePrompt } from "./PricePrompt";
import { usePriceAgreement } from "./use-price-agreement";
import { useCurrentShop } from "../shops/CurrentShopProvider";
import { useLanguage } from "../../i18n/use-language";
import { buildCalendarStripDays } from "../../lib/dates/calendar-strip-days";
import { formatDateNumeric } from "../../lib/i18n/format";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { useSupabaseSession } from "../../providers/AppProviders";
import { useRefreshAll } from "../../lib/use-refresh";

const DAYS_AHEAD = 30;
const PENDING_DAYS_BACK = 30;

export type ProfessionalAgendaMode = "professional" | "owner";

export function ProfessionalAgenda({ header, mode = "professional" }: { header?: ReactNode; mode?: ProfessionalAgendaMode }) {
  const { t } = useTranslation();
  const pull = useRefreshAll();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  const today = formatInstantInShopTime(new Date()).localDate;
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [bookingSlot, setBookingSlot] = useState<AvailableSlot | null>(null);
  const [customerTerm, setCustomerTerm] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const selectedDate = pickedDate ?? today;

  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", profile?.userId] });
  const rangeEnd = useMemo(() => buildCalendarStripDays(new Date(), DAYS_AHEAD, language).at(-1)?.date ?? today, [language, today]);
  const agenda = useQuery({
    queryFn: () => listMyProfessionalAgenda(supabase, { limit: 100, offset: 0, rangeEnd, rangeStart: today }),
    queryKey: ["professional-agenda", today, rangeEnd],
  });
  const pendingStart = formatInstantInShopTime(new Date(Date.now() - PENDING_DAYS_BACK * 86_400_000)).localDate;
  const pendingAgenda = useQuery({
    queryFn: () => listMyProfessionalAgenda(supabase, { limit: 100, offset: 0, rangeEnd: today, rangeStart: pendingStart }),
    queryKey: ["professional-agenda", "pending", pendingStart, today],
  });
  const services = useQuery({ queryFn: () => listMyProfessionalServices(supabase), queryKey: ["my-professional-services"] });
  const activeServices = useMemo(() => (services.data ?? []).filter((service) => service.active), [services.data]);
  // Free times come from the shortest service; the sheet then disables services that do not fit the chosen time.
  const shortest = useMemo(() => [...activeServices].sort((a, b) => a.durationMinutes - b.durationMinutes)[0] ?? null, [activeServices]);
  const slots = useQuery({
    enabled: Boolean(professional.data && shortest),
    queryFn: () => getAvailableSlots(supabase, { professionalId: professional.data?.id ?? "", professionalServiceId: shortest?.professionalServiceId ?? "", localDate: selectedDate }),
    queryKey: ["professional-slots", professional.data?.id, shortest?.professionalServiceId, selectedDate],
  });
  const customers = useQuery({
    enabled: bookingSlot !== null,
    queryFn: () => searchMyCustomers(supabase, customerTerm),
    queryKey: ["professional-customers", customerTerm],
  });

  const pending = useMemo(() => pendingClosure(pendingAgenda.data ?? []), [pendingAgenda.data]);
  const grouped = useMemo(() => groupByLocalDate(agenda.data ?? []), [agenda.data]);
  const days = useMemo(() => markAppointmentDays(buildCalendarStripDays(new Date(), DAYS_AHEAD, language), grouped), [grouped, language]);
  const dayAppointments = grouped.get(selectedDate) ?? [];
  const timeline = useMemo(() => buildDayTimeline(dayAppointments, slots.data ?? []), [dayAppointments, slots.data]);
  const showEarned = selectedDate <= today;
  // Booking again for a known client (from the client screen): the agenda carries `bookFor` until the booking is done or cancelled.
  const router = useRouter();
  const { bookFor, booked, date, moved, open } = useLocalSearchParams<{ bookFor?: string; booked?: string; date?: string; moved?: string; open?: string }>();
  const bookClient = useQuery({ enabled: Boolean(bookFor), queryFn: () => getMyClient(supabase, bookFor ?? ""), queryKey: ["my-client", bookFor] });
  const initialCustomer = useMemo(
    () => (bookClient.data ? { email: bookClient.data.customer.email, fullName: bookClient.data.customer.fullName, hasAccount: bookClient.data.customer.hasAccount, id: bookClient.data.customer.id, phone: bookClient.data.customer.phone } : null),
    [bookClient.data],
  );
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
  const clearBookFor = () => router.setParams({ bookFor: undefined });
  const earned = useQuery({
    enabled: showEarned,
    queryFn: () => getMyProfessionalReport(supabase, selectedDate, selectedDate),
    queryKey: ["professional-report", selectedDate, selectedDate],
  });
  const summary = useMemo(() => buildDaySummary(dayAppointments, slots.data ?? [], new Date()), [dayAppointments, slots.data]);
  const nextBusyStart = useMemo(() => {
    if (!bookingSlot) return null;
    const startsAt = bookingSlot.startsAt;

    return dayAppointments.filter((a) => a.status !== "cancelled" && a.startsAt > startsAt).map((a) => a.startsAt).sort()[0] ?? null;
  }, [bookingSlot, dayAppointments]);

  const fail = (error: unknown, fallback: string) => setFeedback({ message: errorMessage(error, t, fallback), variant: "error" });

  useEffect(() => {
    if (bookClient.error) {
      fail(bookClient.error, t("professional.clients.detailError"));
      router.setParams({ bookFor: undefined });
    }
  }, [bookClient.error]);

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
  const openStart = openAppointment ? formatInstantInShopTime(new Date(openAppointment.startsAt)) : null;
  const openRemindUrl = openAppointment && openStart && new Date(openAppointment.startsAt) > new Date()
    ? whatsappUrl(openAppointment.customerPhone, t("professional.agenda.remindMessage", { date: openStart.localDate, name: openAppointment.customerName, service: openAppointment.serviceNameSnapshot, time: openStart.localTime }))
    : null;

  // "Pacote pago?" (the owner serving as a professional only): asked once, when the first appointment of an unpaid package is completed.
  const [askPaid, setAskPaid] = useState<{ id: string; name: string } | null>(null);
  const markPaid = useMutation({
    mutationFn: (id: string) => setPackagePaid(supabase, id, true),
    onError: (error) => fail(error, t("owner.packages.saveError")),
    onSettled: () => setAskPaid(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["professional-agenda"] });
      void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
    },
  });
  const setStatus = useMutation({
    mutationFn: (input: { ask?: { id: string; name: string }; id: string; status: ProfessionalAppointmentStatus }) => setMyAppointmentStatus(supabase, input.id, input.status),
    onError: (error) => fail(error, t("professional.agenda.updateError")),
    onSuccess: (_data, input) => {
      if (input.ask) setAskPaid(input.ask);
      setFeedback({ message: t("professional.agenda.updated"), variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["professional-agenda"] });
      void queryClient.invalidateQueries({ queryKey: ["professional-earnings"] });
      void queryClient.invalidateQueries({ queryKey: ["professional-report"] });
    },
  });

  const refreshAgenda = () => {
    void queryClient.invalidateQueries({ queryKey: ["professional-agenda"] });
    void queryClient.invalidateQueries({ queryKey: ["professional-slots"] });
    void queryClient.invalidateQueries({ queryKey: ["professional-report"] });
  };

  const cancel = useMutation({
    mutationFn: (id: string) => cancelAppointment(supabase, id),
    onError: (error) => fail(error, t("professional.agenda.updateError")),
    onSuccess: () => {
      setOpenId(null);
      setFeedback({ message: t("professional.agenda.appointmentCancelled"), variant: "success" });
      refreshAgenda();
    },
  });

  const book = useMutation({
    mutationFn: (input: { agreedPriceCents?: number; durationMinutes?: number | null; professionalServiceId: string; customer: ProfessionalCustomerInput | { id: string } }) => {
      if (!bookingSlot) throw new Error("No slot selected.");

      return bookAsProfessional(supabase, { agreedPriceCents: input.agreedPriceCents, customer: input.customer, durationMinutes: input.durationMinutes, professionalServiceId: input.professionalServiceId, startsAt: bookingSlot.startsAt });
    },
    onError: (error) => {
      fail(error, t("professional.agenda.bookError"));
      void queryClient.invalidateQueries({ queryKey: ["professional-slots"] });
    },
    onSuccess: () => {
      setBookingSlot(null);
      if (bookFor) clearBookFor();
      setFeedback({ message: t("professional.agenda.bookSuccess"), variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["professional-agenda"] });
      void queryClient.invalidateQueries({ queryKey: ["professional-slots"] });
      void queryClient.invalidateQueries({ queryKey: ["professional-customers"] });
    },
  });

  const agreement = usePriceAgreement(t, [["professional-agenda"], ["owner-agenda"]], () => setOpenId(null));
  const shopName = useCurrentShop().shop?.name ?? "";
  const pricing = (appointment: ProfessionalAgendaAppointment) => ({ durationMinutes: appointment.serviceDurationMinutesSnapshot, id: appointment.id, priceCents: appointment.servicePriceCentsSnapshot, serviceName: appointment.serviceNameSnapshot });
  const busy = setStatus.isPending || book.isPending || cancel.isPending;

  const renderAppointment = (appointment: ProfessionalAgendaAppointment, withDate = false) => {
    const startsAt = formatInstantInShopTime(new Date(appointment.startsAt));
    const actions = quickActions({ canConfirm: true, endsAt: appointment.endsAt, now: new Date(), status: appointment.status });

    return (
      <AgendaCard
        actions={actions}
        appointmentId={appointment.id}
        awaitingPrice={awaitingPrice(appointment)}
        busy={busy}
        customerName={appointment.customerName}
        key={appointment.id}
        onComplete={() => setStatus.mutate({
          ask: shouldAskPackagePaid(appointment, profile?.role === "owner" ? "owner" : "professional") && appointment.customerPackageId ? { id: appointment.customerPackageId, name: appointment.packageName ?? "" } : undefined,
          id: appointment.id,
          status: "completed",
        })}
        onConfirm={() => (awaitingPrice(appointment) ? agreement.open(pricing(appointment), true) : setStatus.mutate({ id: appointment.id, status: "confirmed" }))}
        onNoShow={() => setStatus.mutate({ id: appointment.id, status: "no_show" })}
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
          {pending.length > 0 ? (
            <View className="w-full max-w-[420px] gap-3" testID="professional-pending-closure">
              <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">
                {t("professional.agenda.pendingTitle")}
              </Text>
              <Text className="text-sm font-sans text-neutral-600">{t("professional.agenda.pendingHint")}</Text>
              {pending.map((appointment) => renderAppointment(appointment, true))}
            </View>
          ) : null}
          <View className="w-full">
            <CalendarStrip days={days} onSelectDate={setPickedDate} selectedDate={selectedDate} />
          </View>
          {mode === "professional" && bookFor && initialCustomer ? (
            <View className="w-full max-w-[420px]">
              <Card testID="professional-booking-for">
                <View className="gap-2">
                  <Text className="text-sm font-sans-medium text-ink">{t("professional.agenda.bookingFor", { name: initialCustomer.fullName })}</Text>
                  <Button label={t("professional.agenda.bookCancel")} onPress={clearBookFor} size="sm" testID="professional-booking-for-cancel" variant="outline" />
                </View>
              </Card>
            </View>
          ) : null}
          {mode === "professional" ? (
            <View className="w-full max-w-[420px]">
              <Button label={t("professional.agenda.book")} onPress={() => router.push("/professional-book-type" as never)} testID="professional-new-booking" />
            </View>
          ) : null}
          <View className="w-full max-w-[420px]">
            <DaySummaryCard earnedCents={showEarned ? (earned.data?.days[0]?.earningsCents ?? 0) : null} summary={summary} testID="professional-day-summary" />
          </View>
          <View className="w-full max-w-[420px] gap-3">
            <Text accessibilityRole="header" className="text-xl font-display-semibold text-ink">
              {t("professional.agenda.slotsTitle")}
            </Text>
            {agenda.isLoading || slots.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {agenda.error ? (
              <Text className="text-sm font-sans text-danger-500">{errorMessage(agenda.error, t, t("professional.agenda.loadError"))}</Text>
            ) : null}
            {!agenda.isLoading && !agenda.error && !slots.isLoading && timeline.length === 0 ? <EmptyState title={t("professional.agenda.noFreeSlots")} /> : null}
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

          <PricePrompt appointment={agreement.target?.appointment ?? null} busy={agreement.busy} confirm={agreement.target?.confirm ?? true} error={agreement.error} onClose={agreement.close} onSubmit={agreement.submit} />
          <AppointmentSheet
            appointment={openAppointment && openStart ? {
              customerName: openAppointment.customerName,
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
            onCancel={() => cancel.mutate(openAppointment?.id ?? "")}
            onClose={() => setOpenId(null)}
            onCorrectPrice={() => openAppointment && agreement.open(pricing(openAppointment), false)}
            priceMessageUrl={openAppointment && openStart && awaitingPrice(openAppointment) ? priceOnRequestWhatsappUrl(t, { business: shopName, customerName: openAppointment.customerName, date: formatDateNumeric(openStart.localDate, language), phone: openAppointment.customerPhone, service: openAppointment.serviceNameSnapshot, time: openStart.localTime }) : null}
            onMove={mode === "owner" ? undefined : () => {
              if (!openAppointment) return;
              setOpenId(null);
              router.push({
                params: { appointmentId: openAppointment.id, professionalId: openAppointment.professionalId, professionalServiceId: openAppointment.professionalServiceId, customerName: openAppointment.customerName, serviceName: openAppointment.serviceNameSnapshot, startsAt: openAppointment.startsAt },
                pathname: "/move-appointment",
              });
            }}
            onOpenCustomer={mode === "owner" ? undefined : () => {
              const customerId = openAppointment?.customerId;
              setOpenId(null);
              if (customerId) router.push(`/clients/${customerId}` as never);
            }}
            remindUrl={openRemindUrl}
            testPrefix="professional"
          />
          <PackagePaidPrompt busy={markPaid.isPending} onLater={() => setAskPaid(null)} onYes={() => askPaid && markPaid.mutate(askPaid.id)} packageName={askPaid?.name ?? ""} visible={askPaid !== null} />
          {mode === "professional" ? (
            <ProfessionalBookingSheet
              busy={book.isPending}
              initialCustomer={initialCustomer}
              preferredServiceName={bookClient.data?.stats.favoriteService ?? null}
              fitsService={(service) => (bookingSlot ? slotFitsService(bookingSlot, nextBusyStart, service.durationMinutes) : true)}
              onClose={() => setBookingSlot(null)}
              onSearch={setCustomerTerm}
              onSubmit={(input) => book.mutate(input)}
              recent={customers.data ?? []}
              services={activeServices}
              slotLabel={bookingSlot?.localTime ?? ""}
              visible={bookingSlot !== null}
            />
          ) : null}
          <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
        </View>
      </RefreshableScrollView>
    </Screen>
  );
}
