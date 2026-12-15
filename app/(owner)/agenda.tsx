import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { AgendaCard } from "../../src/components/domain/AgendaCard";
import { AppointmentSheet } from "../../src/components/domain/AppointmentSheet";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { AgendaScopeSwitch } from "../../src/components/domain/AgendaScopeSwitch";
import { ScreenTopBar } from "../../src/components/domain/ScreenTopBar";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { DateField } from "../../src/components/ui/DateField";
import { Screen } from "../../src/components/ui/Screen";
import { RefreshableScrollView } from "../../src/components/ui/RefreshableScrollView";
import { listOwnerAgenda, listOwnerAgendaOverrides } from "../../src/features/appointments/agenda-query";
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
import { groupOverlaps } from "../../src/features/appointments/overlap-groups";
import { OverrideDialog } from "../../src/features/availability/OverrideDialog";
import { usePriceAgreement } from "../../src/features/appointments/use-price-agreement";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { useLanguage } from "../../src/i18n/use-language";
import { errorMessage } from "../../src/i18n/errors";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useSupabaseSession } from "../../src/providers/AppProviders";
import { useRefreshAll } from "../../src/lib/use-refresh";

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

export default function OwnerAgendaScreen() {
  const { t } = useTranslation();
  const language = useLanguage();
  const pull = useRefreshAll();
  const router = useRouter();
  const { created, date, open } = useLocalSearchParams<{ created?: string; date?: string; open?: string }>();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopName = useCurrentShop().shop?.name ?? "";
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  // Coming back from the new-appointment steps after a successful booking: confirm it here, once.
  useEffect(() => {
    if (!created) return;
    setFeedback({ message: t("owner.appointmentForm.created"), variant: "success" });
    router.setParams({ created: undefined });
  }, [created]);
  const [localDate, setLocalDate] = useState(formatInstantInShopTime(new Date()).localDate);
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<AgendaView>("day");
  const range = useMemo(() => agendaRange(localDate, view), [localDate, view]);
  const shopId = shop.data ?? null;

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
    mutationFn: (input: { id: string; status: "completed" | "confirmed" | "no_show" | "cancelled"; ask?: { id: string; name: string } }) =>
      input.status === "cancelled" ? cancelAppointment(supabase, input.id) : setOwnerAppointmentStatus(supabase, input.id, input.status),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.agenda.updateError")), variant: "error" }),
    onSuccess: (_data, input) => {
      setOpenId(null);
      if (input.ask) setAskPaid(input.ask);
      void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
    },
  });
  const paid = useMutation({
    mutationFn: (id: string) => setPackagePaid(supabase, id, true),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("owner.packages.saveError")), variant: "error" }),
    onSettled: () => setAskPaid(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
      void queryClient.invalidateQueries({ queryKey: ["owner-sold-packages"] });
    },
  });
  const agreement = usePriceAgreement(t, [["owner-agenda"]], () => setOpenId(null));
  const pricing = (appointment: (typeof appointments)[number]) => ({ durationMinutes: appointment.serviceDurationMinutesSnapshot, id: appointment.id, priceCents: appointment.servicePriceCentsSnapshot, serviceName: appointment.serviceNameSnapshot });
  const completeInput = (appointment: (typeof appointments)[number]) => ({
    ask: shouldAskPackagePaid(appointment, "owner") && appointment.customerPackageId ? { id: appointment.customerPackageId, name: appointment.packageName ?? "" } : undefined,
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
  useEffect(() => {
    const target = parseAgendaTarget({ date, open });

    if (!target.date && !target.open) return;
    if (target.date) {
      setView("day");
      setOffset(0);
      setLocalDate(target.date);
    }
    if (target.open) setOpenId(target.open);
    router.setParams({ date: undefined, open: undefined });
  }, [date, open]);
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
            <DateField label={t("common.localDate")} onChange={(value) => { setLocalDate(value); setOffset(0); }} step={view} testID="owner-agenda-date" value={localDate} />
            {nav.range ? <Text className="text-center text-sm font-sans text-neutral-600">{t(nav.range, { date: formatDateNumeric(localDate, language) })}</Text> : null}

            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? <Text className="text-sm font-sans text-danger-500">{errorMessage(loadError, t, t("owner.agenda.loadError"))}</Text> : null}
            {shop.data === null ? <EmptyState title={t("common.noShop")} /> : null}
            {agenda.data && appointments.length === 0 && overrides.length === 0 ? <EmptyState title={t("owner.agenda.empty")} /> : null}

            {(view === "day" ? groupOverlaps(appointments) : appointments.map((appointment) => [appointment])).map((group) => (
              <View className={group.length > 1 ? "w-full flex-row flex-wrap gap-2" : "w-full"} key={group[0].id} testID={group.length > 1 ? "owner-overlap-group" : undefined}>
                {group.map((appointment) => {
              const startsAt = formatInstantInShopTime(new Date(appointment.startsAt));

              return (
                <View className={group.length > 1 ? "min-w-[45%] flex-1" : "w-full"} key={appointment.id}>
                <AgendaCard
                  actions={quickActions({ canConfirm: true, endsAt: appointment.endsAt, now: new Date(), status: appointment.status })}
                  appointmentId={appointment.id}
                  awaitingPrice={awaitingPrice(appointment)}
                  busy={busy}
                  customerName={appointment.customerName}
                  key={appointment.id}
                  onComplete={() => update.mutate(completeInput(appointment))}
                  onConfirm={() => (awaitingPrice(appointment) ? agreement.open(pricing(appointment), true) : update.mutate({ id: appointment.id, status: "confirmed" }))}
                  onNoShow={() => update.mutate({ id: appointment.id, status: "no_show" })}
                  onOpen={() => setOpenId(appointment.id)}
                  packageName={appointment.packageName}
                  status={appointment.status}
                  subtitle={appointment.professionalName}
                  testPrefix="owner"
                  timeLabel={`${formatDateNumeric(startsAt.localDate, language)} ${startsAt.localTime}`}
                />
                </View>
              );
            })}
              </View>
            ))}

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
              onCancel={() => update.mutate({ id: openAppointment?.id ?? "", status: "cancelled" })}
              onClose={() => setOpenId(null)}
              onCorrectPrice={() => openAppointment && agreement.open(pricing(openAppointment), false)}
              priceMessageUrl={openAppointment && openStart && awaitingPrice(openAppointment) ? priceOnRequestWhatsappUrl(t, { business: shopName, customerName: openAppointment.customerName, date: formatDateNumeric(openStart.localDate, language), phone: openAppointment.customerPhone, service: openAppointment.serviceNameSnapshot, time: openStart.localTime }) : null}
              onOpenCustomer={() => {
                const customerId = openAppointment?.customerId;
                setOpenId(null);
                if (customerId) router.push({ params: { id: customerId }, pathname: "/customer-form" });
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
