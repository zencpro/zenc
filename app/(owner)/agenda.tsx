import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { AgendaCard } from "../../src/components/domain/AgendaCard";
import { AgendaDayPicker } from "../../src/components/domain/AgendaDayPicker";
import { AppointmentSheet } from "../../src/components/domain/AppointmentSheet";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { AgendaScopeSwitch } from "../../src/components/domain/AgendaScopeSwitch";
import { ScreenTopBar } from "../../src/components/domain/ScreenTopBar";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { DateField } from "../../src/components/ui/DateField";
import { Screen } from "../../src/components/ui/Screen";
import { RefreshableScrollView } from "../../src/components/ui/RefreshableScrollView";
import { agendaDatesQueryKey, agendaDateYears, listAgendaDates } from "../../src/features/appointments/agenda-dates";
import { listOwnerAgenda, listOwnerAgendaOverrides } from "../../src/features/appointments/agenda-query";
import { invalidateAgendaEffects } from "../../src/features/appointments/agenda-query-keys";
import { reminderWhatsappUrl } from "../../src/features/appointments/agenda-reminder";
import { cancelAppointment } from "../../src/features/appointments/lifecycle";
import { setOwnerAppointmentStatus } from "../../src/features/appointments/owner-api";
import { setPackagePaid } from "../../src/features/packages/api";
import { PackagePaidPrompt } from "../../src/features/packages/PackagePaidPrompt";
import { shouldAskPackagePaid } from "../../src/features/packages/rules";
import { quickActions } from "../../src/features/appointments/agenda-actions";
import { parseAgendaTarget } from "../../src/features/appointments/agenda-target";
import { agendaNavKeys } from "../../src/features/appointments/agenda-nav";
import { awaitingPrice, priceOnRequestWhatsappUrl } from "../../src/features/appointments/price-on-request";
import { PricePrompt } from "../../src/features/appointments/PricePrompt";
import { OverrideDialog } from "../../src/features/availability/OverrideDialog";
import { usePriceAgreement } from "../../src/features/appointments/use-price-agreement";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { useLanguage } from "../../src/i18n/use-language";
import { errorMessage } from "../../src/i18n/errors";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useSupabaseSession } from "../../src/providers/AppProviders";
import { useNow } from "../../src/lib/use-now";
import { useRefreshAll } from "../../src/lib/use-refresh";
import { useLinkMarks } from "../../src/features/customers/use-link-marks";

type AgendaView = "day" | "week" | "month";

const PAGE_SIZE = 100;

function addDays(localDate: string, days: number) {
  const date = new Date(`${localDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function agendaRange(localDate: string, view: AgendaView) {
  if (view === "day") return { end: localDate, start: localDate };
  if (view === "week") return { end: addDays(localDate, 6), start: localDate };
  return { end: addDays(localDate, 30), start: localDate };
}

const VIEW_LABEL = { day: "owner.agenda.viewDay", month: "owner.agenda.viewMonth", week: "owner.agenda.viewWeek" } as const;

function single(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}

export default function OwnerAgendaScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const pull = useRefreshAll();
  const router = useRouter();
  const { created, date, moved, open } = useLocalSearchParams<{ created?: string; date?: string; moved?: string; open?: string }>();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const marks = useLinkMarks();
  const shopName = useCurrentShop().shop?.name ?? "";
  const now = useNow();
  const today = formatInstantInShopTime(now).localDate;
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  // Coming back from the new-appointment steps after a successful booking: confirm it here, once.
  const createdParam = single(created);
  useEffect(() => {
    if (!createdParam) return;
    setFeedback({ message: t("owner.appointmentForm.created"), variant: "success" });
    router.setParams({ created: undefined });
  }, [createdParam]);
  // Coming back from the move screen after a successful move: confirm it here, once.
  const movedParam = single(moved);
  useEffect(() => {
    if (!movedParam) return;
    setFeedback({ message: t("professional.agenda.appointmentMoved"), variant: "success" });
    router.setParams({ moved: undefined });
  }, [movedParam]);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const localDate = pickedDate ?? today;
  const [pagination, setPagination] = useState<{ day: string; offset: number }>({ day: today, offset: 0 });
  const offset = pagination.day === localDate ? pagination.offset : 0;
  const setOffset = (next: number) => setPagination({ day: localDate, offset: next });
  const pickFromStrip = (value: string) => {
    setPickedDate(value === today ? null : value);
    setPagination({ day: value, offset: 0 });
    setOpenId(null);
  };
  const pickManualDate = (value: string) => {
    setPickedDate(value);
    setOpenId(null);
    setPagination({ day: value, offset: 0 });
  };
  const [view, setView] = useState<AgendaView>("day");
  const range = useMemo(() => agendaRange(localDate, view), [localDate, view]);
  const shopId = shop.data ?? null;

  const dotYears = useMemo(() => agendaDateYears(localDate, today), [localDate, today]);
  const lastDots = useRef<string[]>([]);
  const combineDots = useCallback((results: Array<{ data?: string[] }>) => {
    const next = results.flatMap((result) => result.data ?? []);
    const prev = lastDots.current;
    if (prev.length === next.length && prev.every((value, index) => value === next[index])) return prev;
    lastDots.current = next;
    return next;
  }, []);
  const markedDates = useQueries({
    combine: combineDots,
    queries: dotYears.map((year) => ({
      enabled: shopId !== null,
      queryFn: () => listAgendaDates(supabase, { targetShop: shopId, year }),
      queryKey: agendaDatesQueryKey(shopId ?? "", year),
    })),
  });

  const agenda = useQuery({
    enabled: shopId !== null,
    queryFn: async () => {
      const input = { limit: PAGE_SIZE, offset, rangeEnd: range.end, rangeStart: range.start, shopId: shopId ?? "" };
      const [appointments, overrides] = await Promise.all([listOwnerAgenda(supabase, input), listOwnerAgendaOverrides(supabase, input)]);

      return { appointments, overrides };
    },
    queryKey: ["owner-agenda", shopId, range.start, range.end, offset],
  });

  // "Pacote pago?": asked once, when the first appointment of an unpaid package is completed.
  const [askPaid, setAskPaid] = useState<{ id: string; name: string } | null>(null);
  const update = useMutation({
    mutationFn: (input: { ask?: { id: string; name: string }; customerId?: string | null; id: string; status: "completed" | "confirmed" | "no_show" | "cancelled" }) =>
      input.status === "cancelled" ? cancelAppointment(supabase, input.id) : setOwnerAppointmentStatus(supabase, input.id, input.status),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.agenda.updateError")), variant: "error" }),
    onSuccess: (_data, input) => {
      setOpenId(null);
      if (input.ask) setAskPaid(input.ask);
      setFeedback({
        message: t(input.status === "cancelled" ? "professional.agenda.appointmentCancelled" : "professional.agenda.updated"),
        variant: "success",
      });
      invalidateAgendaEffects(queryClient, input.customerId);
    },
  });
  const paid = useMutation({
    mutationFn: (id: string) => setPackagePaid(supabase, id, true),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.packages.saveError")), variant: "error" }),
    onSettled: () => setAskPaid(null),
    onSuccess: () => {
      invalidateAgendaEffects(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
    },
  });
  const agreement = usePriceAgreement(t, () => setOpenId(null));
  const pricing = (appointment: (typeof appointments)[number]) => ({ durationMinutes: appointment.serviceDurationMinutesSnapshot, id: appointment.id, priceCents: appointment.servicePriceCentsSnapshot, serviceName: appointment.serviceNameSnapshot });
  const completeInput = (appointment: (typeof appointments)[number]) => ({
    ask: shouldAskPackagePaid(appointment, "owner") && appointment.customerPackageId ? { id: appointment.customerPackageId, name: appointment.packageName ?? "" } : undefined,
    customerId: appointment.customerId,
    id: appointment.id,
    status: "completed" as const,
  });

  const selectView = (nextView: AgendaView) => {
    setOffset(0);
    setView(nextView);
  };

  const nav = agendaNavKeys(view);
  const loading = shop.isLoading || agenda.isLoading;
  const loadError = shop.error ?? agenda.error;
  const appointments = agenda.data?.appointments ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  const openAppointment = appointments.find((appointment) => appointment.id === openId) ?? null;
  // Coming from a notification: show that day and open that appointment, once.
  const dateParam = single(date);
  const openParam = single(open);
  useEffect(() => {
    const target = parseAgendaTarget({ date: dateParam, open: openParam });

    if (!target.date && !target.open) return;
    if (target.date) {
      setView("day");
      setPickedDate(target.date);
      setPagination({ day: target.date, offset: 0 });
    }
    if (target.open) setOpenId(target.open);
    router.setParams({ date: undefined, open: undefined });
  }, [dateParam, openParam]);
  // The list loaded without the linked appointment: forget it, so it never opens later by surprise.
  useEffect(() => {
    if (openId && !openAppointment && agenda.isSuccess && !agenda.isFetching) setOpenId(null);
  }, [agenda.isFetching, agenda.isSuccess, openAppointment, openId]);
  const openStart = openAppointment ? formatInstantInShopTime(new Date(openAppointment.startsAt)) : null;
  const overrides = agenda.data?.overrides ?? [];
  const busy = update.isPending;

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <RefreshableScrollView as={KeyboardAwareScrollView} bottomOffset={24} onRefresh={pull.onRefresh} refreshing={pull.refreshing} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenTopBar title={t(nav.title)} />
            <AgendaScopeSwitch scope="store" />
            <Button label={t("owner.agenda.newAppointment")} onPress={() => router.push("/book-type")} testID="owner-new-appointment" />

            <View className="flex-row gap-2">
              {(["day", "week", "month"] as const).map((item) => (
                <Button key={item} label={t(VIEW_LABEL[item])} onPress={() => selectView(item)} size="sm" testID={`owner-view-${item}`} variant={view === item ? "dark" : "outline"} />
              ))}
            </View>
            {view === "day" ? (
              <AgendaDayPicker markedDates={markedDates} onChange={pickFromStrip} selectedDate={localDate} testID="owner-agenda-date" today={today} />
            ) : (
              <>
                <DateField hideLabel label={t("agenda.datePickerLabel")} markedDates={markedDates} onChange={pickManualDate} step={view} testID="owner-agenda-date" value={localDate} />
                {nav.range ? <Text className="text-center text-sm font-sans text-neutral-600">{t(nav.range, { date: formatDateNumeric(localDate, language) })}</Text> : null}
              </>
            )}

            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? (
              <ErrorRetry
                message={errorMessage(loadError, t, t("owner.agenda.loadError"))}
                onRetry={() => {
                  if (shop.error) void shop.refetch();
                  if (agenda.error) void agenda.refetch();
                }}
                testID="owner-agenda-retry"
              />
            ) : null}
            {!loadError && shop.data === null ? <EmptyState title={t("common.noShop")} /> : null}
            {agenda.data && appointments.length === 0 && overrides.length === 0 ? <EmptyState title={t("owner.agenda.empty")} /> : null}

            {appointments.map((appointment) => {
              const startsAt = formatInstantInShopTime(new Date(appointment.startsAt));

              return (
                <AgendaCard
                  actions={quickActions({ canConfirm: true, endsAt: appointment.endsAt, now, status: appointment.status })}
                  appointmentId={appointment.id}
                  awaitingPrice={awaitingPrice(appointment)}
                  busy={busy}
                  customerName={appointment.customerName}
                  note={marks.appointment(appointment.id)}
                  warning={marks.appointmentWarning(appointment.id)?.text}
                  key={appointment.id}
                  onComplete={() => update.mutate(completeInput(appointment))}
                  onConfirm={() => (awaitingPrice(appointment) ? agreement.open(pricing(appointment), true) : update.mutate({ customerId: appointment.customerId, id: appointment.id, status: "confirmed" }))}
                  onNoShow={() => update.mutate({ customerId: appointment.customerId, id: appointment.id, status: "no_show" })}
                  onOpen={() => setOpenId(appointment.id)}
                  packageName={appointment.packageName}
                  status={appointment.status}
                  subtitle={appointment.professionalName}
                  testPrefix="owner"
                  timeLabel={`${formatDateNumeric(startsAt.localDate, language)} ${startsAt.localTime}`}
                />
              );
            })}

            {overrides.map((override) => (
              <Card key={override.id} testID={`owner-override-${override.id}`} variant="outlined">
                <View className="gap-1">
                  <Text className="text-base font-sans-semibold text-ink">{override.professionalName} · {override.kind === "opening" ? t("owner.schedule.kindOpening") : t("owner.schedule.kindBlock")}</Text>
                  <Text className="text-sm font-sans text-neutral-600" style={{ fontVariant: ["tabular-nums"] }}>
                    {formatDateNumeric(override.localDate, language)} · {override.startTime ? `${override.startTime.slice(0, 5)}–${override.endTime?.slice(0, 5)}` : t("common.allDay")}
                  </Text>
                </View>
              </Card>
            ))}

            <AppointmentSheet
              appointment={openAppointment && openStart ? {
                professionalName: openAppointment.professionalName,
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
              onCancel={() => openAppointment && update.mutate({ customerId: openAppointment.customerId, id: openAppointment.id, status: "cancelled" })}
              onClose={() => setOpenId(null)}
              onCorrectPrice={() => openAppointment && agreement.open(pricing(openAppointment), false)}
              onMove={() => {
                if (!openAppointment || !openStart) return;
                setOpenId(null);
                router.push({
                  params: { appointmentId: openAppointment.id, date: openStart.localDate, from: "agenda" },
                  pathname: "/owner-move-appointment",
                });
              }}
              priceMessageUrl={openAppointment && openStart && awaitingPrice(openAppointment) ? priceOnRequestWhatsappUrl(t, { business: shopName, customerName: openAppointment.customerName, date: formatDateNumeric(openStart.localDate, language), phone: openAppointment.customerPhone, service: openAppointment.serviceNameSnapshot, time: openStart.localTime }) : null}
              remindUrl={openAppointment && openStart ? reminderWhatsappUrl(t, openAppointment, openStart, now) : null}
              onOpenCustomer={() => {
                const customerId = openAppointment?.customerId;
                setOpenId(null);
                if (customerId) router.push({ params: { id: customerId }, pathname: "/customer-detail" });
              }}
              testPrefix="owner"
            />
            <OverrideDialog busy={agreement.busy} extend onCancel={agreement.dismissConfirmation} onConfirm={agreement.confirmOverride} reasons={agreement.confirmation ?? []} visible={agreement.confirmation !== null} />
            <PricePrompt appointment={agreement.target?.appointment ?? null} busy={agreement.busy} confirm={agreement.target?.confirm ?? true} error={agreement.error} onClose={agreement.close} onSubmit={agreement.submit} />
            <PackagePaidPrompt busy={paid.isPending} onLater={() => setAskPaid(null)} onYes={() => askPaid && paid.mutate(askPaid.id)} packageName={askPaid?.name ?? ""} visible={askPaid !== null} />

            {offset > 0 || appointments.length >= PAGE_SIZE ? (
              <View className="flex-row justify-between gap-2">
                <Button disabled={offset === 0 || loading} label={t("owner.agenda.previousPage")} onPress={() => setOffset(Math.max(0, offset - PAGE_SIZE))} size="sm" variant="outline" />
                <Button disabled={appointments.length < PAGE_SIZE || loading} label={t("owner.agenda.nextPage")} onPress={() => setOffset(offset + PAGE_SIZE)} size="sm" variant="outline" />
              </View>
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </RefreshableScrollView>
    </Screen>
  );
}
