import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Card } from "../../src/components/ui/Card";
import { Screen } from "../../src/components/ui/Screen";
import { isOpenStatus } from "../../src/features/appointments/agenda-actions";
import { invalidateAgendaEffects } from "../../src/features/appointments/agenda-query-keys";
import { allPages } from "../../src/features/appointments/all-pages";
import { rescheduleAppointment } from "../../src/features/appointments/lifecycle";
import { listMyProfessionalAgenda, type ProfessionalAgendaAppointment } from "../../src/features/appointments/professional-agenda";
import { RescheduleFlow } from "../../src/features/appointments/RescheduleFlow";
import { errorMessage } from "../../src/i18n/errors";
import { useLanguage } from "../../src/i18n/use-language";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../src/providers/AppProviders";

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

// The professional's move: loads the appointment by id so no customer data lives in the URL.
export default function MoveAppointmentScreen() {
  const params = useLocalSearchParams<{ appointmentId?: string; date?: string }>();
  const appointmentId = param(params.appointmentId);
  const date = param(params.date);
  const validDate = isValidDate(date);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const language = useLanguage();
  const { supabase } = useSupabaseSession();
  // A tab that stays mounted: every opening, for any appointment, starts at the first step with nothing chosen.
  const { generation } = useFreshOnFocus();

  const canFetch = Boolean(appointmentId && validDate);
  const lookup = useQuery({
    enabled: canFetch,
    queryFn: () => allPages((offset) => listMyProfessionalAgenda(supabase, { limit: 100, offset, rangeEnd: date, rangeStart: date })),
    queryKey: ["professional-agenda", "move", date],
  });

  const focused = useRef(true);
  const firstFocus = useRef(true);
  const moving = useRef<{ id: string; item: ProfessionalAgendaAppointment } | null>(null);
  const latestFetch = useRef({ canFetch, refetch: lookup.refetch });
  latestFetch.current = { canFetch, refetch: lookup.refetch };

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      if (firstFocus.current) firstFocus.current = false;
      else {
        moving.current = null;
        if (latestFetch.current.canFetch) void latestFetch.current.refetch();
      }
      return () => {
        focused.current = false;
      };
    }, []),
  );

  const raw = (lookup.data ?? []).find((item) => item.id === appointmentId) ?? null;
  const candidate = raw && isOpenStatus(raw.status) ? raw : null;
  const appointment = (moving.current?.id === appointmentId ? moving.current.item : null) ?? candidate;
  const loading = Boolean(appointmentId && validDate) && lookup.isLoading;
  const loadError = !appointment ? lookup.error : null;

  const goToAgenda = (movedDate?: string) => {
    if (!movedDate) {
      router.navigate("/my-agenda");
      return;
    }
    router.navigate({ params: { date: movedDate, moved: "1" }, pathname: "/my-agenda" });
  };

  if (loading || loadError || !appointment) {
    return (
      <Screen className="flex-1 bg-canvas" edges={["top", "bottom", "left", "right"]}>
        <View className="flex-1 items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={() => goToAgenda()} title={t("reschedule.dateTitle")} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? (
              <ErrorRetry
                message={errorMessage(loadError, t, t("professional.agenda.loadError"))}
                onRetry={() => void lookup.refetch()}
                testID="move-appointment-retry"
              />
            ) : null}
            {!loading && !loadError && !appointment ? (
              <EmptyState testID="move-appointment-empty" title={t("errors.codes.APPOINTMENT_NOT_FOUND")} />
            ) : null}
          </View>
        </View>
      </Screen>
    );
  }

  const current = formatInstantInShopTime(new Date(appointment.startsAt));

  return (
    <RescheduleFlow
      key={`${generation}-${appointment.id}`}
      professionalId={appointment.professionalId}
      professionalServiceId={appointment.professionalServiceId}
      current={current}
      currentCard={(
        <Card testID="move-current">
          <View className="gap-1">
            <Text className="text-base font-sans-semibold text-ink">{appointment.customerName} · {appointment.serviceNameSnapshot}</Text>
            <Text className="text-sm font-sans text-neutral-600" style={{ fontVariant: ["tabular-nums"] }}>{formatDateNumeric(current.localDate, language)} {current.localTime}</Text>
          </View>
        </Card>
      )}
      initialDate={current.localDate}
      onExit={() => goToAgenda()}
      onMoved={(startsAt) => {
        moving.current = { id: appointment.id, item: appointment };
        invalidateAgendaEffects(queryClient, appointment.customerId);
        if (!focused.current) return;
        const movedDate = startsAt && !Number.isNaN(Date.parse(startsAt)) ? formatInstantInShopTime(new Date(startsAt)).localDate : undefined;
        router.navigate(movedDate ? { params: { date: movedDate, moved: "1" }, pathname: "/my-agenda" } : { params: { moved: "1" }, pathname: "/my-agenda" });
      }}
      excludeAppointmentId={appointment.id}
      staff
      submit={(startsAt, override) => rescheduleAppointment(supabase, appointment.id, startsAt, override)}
      summaryRows={[
        [t("agendaCard.customer"), appointment.customerName],
        [t("book.summary.service"), appointment.serviceNameSnapshot],
      ]}
      testPrefix="move"
    />
  );
}
