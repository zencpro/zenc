import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { AppointmentCard } from "../../../src/components/domain/AppointmentCard";
import { CalendarStrip } from "../../../src/components/domain/CalendarStrip";
import { EmptyState } from "../../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../../src/components/domain/ErrorRetry";
import { SkeletonBlock } from "../../../src/components/domain/SkeletonLoader";
import { ShopContactButtons } from "../../../src/components/domain/ShopInfoCard";
import { Toast } from "../../../src/components/domain/Toast";
import { Button } from "../../../src/components/ui/Button";
import { groupByLocalDate, markAppointmentDays, stripLength, visibleAppointments } from "../../../src/features/appointments/agenda-view";
import { buildAppointmentIcs } from "../../../src/features/appointments/ics";
import { saveCalendarFile } from "../../../src/features/appointments/save-calendar-file";
import { cancelAppointment, HISTORY_PAGE_SIZE, isLifecycleWindowOpen, listMyAppointments } from "../../../src/features/appointments/lifecycle";
import type { Appointment } from "../../../src/features/appointments/types";
import { useAppointmentCards } from "../../../src/features/appointments/use-appointment-cards";
import { SignInPrompt } from "../../../src/features/auth/SignInPrompt";
import { SelfBookingOffNotice } from "../../../src/features/shops/SelfBookingOff";
import { useOpenOnBusiness } from "../../../src/features/shops/open-on-business";
import { errorMessage } from "../../../src/i18n/errors";
import { useLanguage } from "../../../src/i18n/use-language";
import { buildCalendarStripDays } from "../../../src/lib/dates/calendar-strip-days";
import { useNow } from "../../../src/lib/use-now";
import { useRefresh } from "../../../src/lib/use-refresh";
import { useSupabaseSession } from "../../../src/providers/AppProviders";
import { Screen } from "../../../src/components/ui/Screen";
import { RefreshableScrollView } from "../../../src/components/ui/RefreshableScrollView";
import { RefuseItem } from "../../../src/features/account/RefuseItem";
import { BusinessContact } from "../../../src/features/shops/BusinessContact";
import { formatShopAddress } from "../../../src/features/shops/address";

export default function AgendaScreen() {
  const { t } = useTranslation();
  const { session } = useSupabaseSession();

  if (!session) {
    return <SignInPrompt body={t("visitor.signInAgendaBody")} testID="agenda-sign-in" title={t("visitor.signInAgendaTitle")} />;
  }

  return <SignedInAgendaScreen />;
}

function SignedInAgendaScreen() {
  // Rescheduling and booking again follow the rules of the item's business: they open on its address.
  const openOn = useOpenOnBusiness();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const language = useLanguage();
  const now = useNow();
  const { supabase } = useSupabaseSession();
  const [segment, setSegment] = useState<"upcoming" | "history">("upcoming");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; variant: "success" | "error" } | null>(null);
  const router = useRouter();
  const { rescheduled } = useLocalSearchParams<{ rescheduled?: string }>();
  useEffect(() => {
    if (!rescheduled) return;
    setFeedback({ message: t("reschedule.done"), variant: "success" });
    router.setParams({ rescheduled: undefined });
  }, [rescheduled]);
  const [pickedDate, setPickedDate] = useState<string | null>(null);

  const upcoming = useQuery({ queryFn: () => listMyAppointments(supabase, null), queryKey: ["my-appointments", "all", "upcoming"] });
  const history = useInfiniteQuery({
    getNextPageParam: (last: Appointment[], all: Appointment[][]) => (last.length === HISTORY_PAGE_SIZE ? all.length * HISTORY_PAGE_SIZE : undefined),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => listMyAppointments(supabase, null, true, new Date(), { from: pageParam, to: pageParam + HISTORY_PAGE_SIZE - 1 }),
    queryKey: ["my-appointments", "all", "history"],
  });
  const historyItems = useMemo(() => history.data?.pages.flat() ?? [], [history.data]);
  const refresh = useRefresh([upcoming.refetch, history.refetch]);
  const toCardProps = useAppointmentCards();

  const grouped = useMemo(() => groupByLocalDate(upcoming.data ?? []), [upcoming.data]);
  const days = useMemo(
    () => markAppointmentDays(buildCalendarStripDays(now, stripLength(upcoming.data ?? [], now), language), grouped),
    [grouped, language, now, upcoming.data],
  );
  const shown = visibleAppointments(grouped, pickedDate);
  const selectDate = (date: string) => setPickedDate((current) => (current === date ? null : date));

  const cancel = useMutation({
    mutationFn: (appointmentId: string) => cancelAppointment(supabase, appointmentId),
    onError: (error) => setFeedback({ message: errorMessage(error, t, t("appointments.cancelError")), variant: "error" }),
    onSuccess: () => {
      setConfirmingId(null);
      setSelectedId(null);
      setFeedback({ message: t("appointments.cancelled"), variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["my-appointments"] });
    },
  });

  const addToCalendar = async (appointment: Appointment) => {
    const card = toCardProps(appointment);
    try {
      await saveCalendarFile(
        `appointment-${appointment.id}.ics`,
        buildAppointmentIcs({
          description: card.professionalName,
          endsAt: appointment.endsAt,
          id: appointment.id,
          location: appointment.business ? formatShopAddress(appointment.business) || null : null,
          startsAt: appointment.startsAt,
          summary: `${card.serviceName} — ${card.shopName}`,
        }),
      );
    } catch {
      setFeedback({ message: t("appointments.calendarError"), variant: "error" });
    }
  };

  const renderAppointment = (appointment: Appointment, withActions: boolean) => {
    const open = isLifecycleWindowOpen(appointment.startsAt, now);
    const business = appointment.business;
    const bookingOff = business?.selfBooking === false;

    return (
      <View className="gap-2" key={appointment.id}>
        <AppointmentCard
          {...toCardProps(appointment)}
          onPress={() => setSelectedId(selectedId === appointment.id ? null : appointment.id)}
          testID={`appointment-card-${appointment.id}`}
        />
        {selectedId === appointment.id ? (
          <View className="gap-2 px-1">
            {withActions ? (
              <Button
                label={t("appointments.addToCalendar")}
                onPress={() => void addToCalendar(appointment)}
                testID={`appointment-calendar-${appointment.id}`}
                variant="outline"
              />
            ) : bookingOff ? null : (
              <Button
                label={t("appointments.bookAgain")}
                onPress={() => openOn(business?.slug,
                  `/book/date?shopId=${encodeURIComponent(appointment.shopId)}&professionalId=${encodeURIComponent(appointment.professionalId)}&professionalServiceId=${encodeURIComponent(appointment.professionalServiceId)}`,
                )}
                testID={`appointment-rebook-${appointment.id}`}
              />
            )}
            {withActions && appointment.locked && business ? <BusinessContact contact={business} /> : null}
            {withActions && !appointment.locked ? (
              <>
              {!open ? (
                <View className="gap-2">
                  <Text className="text-sm font-sans text-neutral-600">{t("appointments.locked")}</Text>
                  {!bookingOff && (business?.phone || business?.whatsapp) ? (
                    <Text className="text-sm font-sans text-neutral-600">{t("shop.contactToChange")}</Text>
                  ) : null}
                  {!bookingOff && business ? <ShopContactButtons phone={business.phone} whatsapp={business.whatsapp} /> : null}
                </View>
              ) : null}
              {confirmingId === appointment.id ? (
                <>
                  <Button
                    disabled={cancel.isPending}
                    label={t("appointments.confirmCancel")}
                    onPress={() => cancel.mutate(appointment.id)}
                    testID={`appointment-cancel-confirm-${appointment.id}`}
                    variant="danger"
                  />
                  <Button label={t("appointments.keep")} onPress={() => setConfirmingId(null)} variant="ghost" />
                </>
              ) : (
                <>
                  {bookingOff ? <SelfBookingOffNotice business={business} /> : (
                  <Button
                    disabled={!open}
                    label={t("appointments.reschedule")}
                    onPress={() => openOn(business?.slug,
                      `/reschedule?appointmentId=${encodeURIComponent(appointment.id)}&professionalId=${encodeURIComponent(appointment.professionalId)}&professionalServiceId=${encodeURIComponent(appointment.professionalServiceId)}`,
                    )}
                    testID={`appointment-reschedule-${appointment.id}`}
                    variant="outline"
                  />
                  )}
                  <Button
                    disabled={!open}
                    label={t("appointments.cancel")}
                    onPress={() => setConfirmingId(appointment.id)}
                    testID={`appointment-cancel-${appointment.id}`}
                    variant="danger"
                  />
                </>
              )}
              </>
            ) : null}
            {appointment.refusable ? <RefuseItem appointmentId={appointment.id} onDone={() => setSelectedId(null)} /> : null}
          </View>
        ) : null}
      </View>
    );
  };

  const loading = segment === "upcoming" ? upcoming.isLoading : history.isLoading;
  const failed = segment === "upcoming" ? upcoming.error : history.error;

  return (
    <Screen edges={["top", "left", "right"]} className="flex-1 bg-canvas">
      <RefreshableScrollView className="flex-1" onRefresh={refresh.onRefresh} refreshing={refresh.refreshing}>
        <View className="items-center gap-4 p-5">
          <Text accessibilityRole="header" className="w-full max-w-[420px] text-3xl leading-[44px] font-display-bold text-ink">{t("appointments.title")}</Text>
          <View className="w-full max-w-[420px] flex-row gap-2">
            <Button
              label={t("appointments.upcoming")}
              onPress={() => setSegment("upcoming")}
              size="sm"
              testID="agenda-segment-upcoming"
              variant={segment === "upcoming" ? "dark" : "outline"}
            />
            <Button
              label={t("appointments.history")}
              onPress={() => setSegment("history")}
              size="sm"
              testID="agenda-segment-history"
              variant={segment === "history" ? "dark" : "outline"}
            />
          </View>
          {segment === "upcoming" ? (
            <View className="w-full">
              <CalendarStrip days={days} onSelectDate={selectDate} selectedDate={pickedDate ?? ""} />
              {pickedDate ? (
                <View className="mt-2 w-full max-w-[420px] flex-row self-center">
                  <Button
                    label={t("appointments.showAll")}
                    onPress={() => setPickedDate(null)}
                    size="sm"
                    testID="agenda-show-all"
                    variant="outline"
                  />
                </View>
              ) : null}
            </View>
          ) : null}
          <View className="w-full max-w-[420px] gap-3">
            {loading ? <SkeletonBlock height={120} width={320} /> : null}
            {failed ? (
              <ErrorRetry
                message={t("appointments.loadError")}
                onRetry={() => void (segment === "upcoming" ? upcoming : history).refetch()}
                testID="agenda-retry"
              />
            ) : null}
            {!loading && !failed && segment === "upcoming" && shown.length === 0 ? (
              <EmptyState title={t(pickedDate ? "appointments.emptyDay" : "appointments.emptyUpcoming")} />
            ) : null}
            {!loading && !failed && segment === "history" && historyItems.length === 0 ? (
              <EmptyState title={t("appointments.emptyHistory")} />
            ) : null}
            {segment === "upcoming"
              ? shown.map((appointment) => renderAppointment(appointment, true))
              : historyItems.map((appointment) => renderAppointment(appointment, false))}
            {segment === "history" && history.hasNextPage ? (
              <Button
                disabled={history.isFetchingNextPage}
                label={t("appointments.loadMore")}
                onPress={() => void history.fetchNextPage()}
                testID="agenda-load-more"
                variant="outline"
              />
            ) : null}
          </View>
          <Toast
            message={feedback?.message ?? ""}
            onDismiss={() => setFeedback(null)}
            variant={feedback?.variant ?? "info"}
            visible={feedback !== null}
          />
        </View>
      </RefreshableScrollView>
    </Screen>
  );
}
