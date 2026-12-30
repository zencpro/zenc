import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Card } from "../../src/components/ui/Card";
import { Screen } from "../../src/components/ui/Screen";
import { listOwnerAgenda } from "../../src/features/appointments/agenda-query";
import { invalidateAgendaEffects } from "../../src/features/appointments/agenda-query-keys";
import { allPages } from "../../src/features/appointments/all-pages";
import { rescheduleAppointment } from "../../src/features/appointments/lifecycle";
import { listMyProfessionalAgenda } from "../../src/features/appointments/professional-agenda";
import { RescheduleFlow } from "../../src/features/appointments/RescheduleFlow";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useLanguage } from "../../src/i18n/use-language";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../src/providers/AppProviders";

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

// The owner's move for both /agenda and /my-professional-agenda; loads by id so no customer data lives in the URL.
export default function OwnerMoveAppointmentScreen() {
  const params = useLocalSearchParams<{ appointmentId?: string; date?: string; from?: string }>();
  const appointmentId = param(params.appointmentId);
  const date = param(params.date);
  const from = param(params.from) === "mine" ? "mine" : "agenda";
  const targetPath = from === "mine" ? "/my-professional-agenda" : "/agenda";
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const language = useLanguage();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const movedStart = useRef<string | null>(null);
  // A tab that stays mounted: every opening, for any appointment, starts at the first step with nothing chosen.
  const { generation } = useFreshOnFocus();

  const lookup = useQuery({
    enabled: Boolean(appointmentId && date && (from === "mine" || shopId !== null)),
    queryFn: () =>
      from === "mine"
        ? allPages((offset) => listMyProfessionalAgenda(supabase, { limit: 100, offset, rangeEnd: date, rangeStart: date }))
        : allPages((offset) => listOwnerAgenda(supabase, { limit: 100, offset, rangeEnd: date, rangeStart: date, shopId: shopId ?? "" })),
    queryKey: from === "mine" ? ["professional-agenda", "move", date] : ["owner-agenda", shopId, date, date, "all"],
  });

  const appointment = (lookup.data ?? []).find((item) => item.id === appointmentId) ?? null;
  const loading = Boolean(appointmentId && date) && ((from !== "mine" && shop.isLoading) || lookup.isLoading);
  const loadError = (from !== "mine" ? shop.error : null) ?? lookup.error;

  const goToAgenda = (movedDate?: string) => {
    if (!movedDate) {
      router.navigate(targetPath);
      return;
    }
    router.navigate({ params: { date: movedDate, moved: "1" }, pathname: targetPath });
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
                message={errorMessage(loadError, t, t(from === "mine" ? "professional.agenda.loadError" : "owner.agenda.loadError"))}
                onRetry={() => void (from !== "mine" && shop.error ? shop.refetch() : lookup.refetch())}
                testID="owner-move-retry"
              />
            ) : null}
            {!loading && !loadError && !appointment ? (
              <EmptyState testID="owner-move-empty" title={t("errors.codes.APPOINTMENT_NOT_FOUND")} />
            ) : null}
          </View>
        </View>
      </Screen>
    );
  }

  const current = formatInstantInShopTime(new Date(appointment.startsAt));
  const summaryRows: Array<[string, string]> = [
    [t("agendaCard.customer"), appointment.customerName],
    [t("book.summary.service"), appointment.serviceNameSnapshot],
    ...(from === "mine" ? [] : ([[t("agendaCard.professional"), appointment.professionalName]] as Array<[string, string]>)),
  ];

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
      onMoved={async () => {
        const movedDate = movedStart.current ? formatInstantInShopTime(new Date(movedStart.current)).localDate : undefined;
        invalidateAgendaEffects(queryClient, appointment.customerId);
        await queryClient.invalidateQueries({ queryKey: [from === "mine" ? "professional-agenda" : "owner-agenda"] });
        router.navigate(movedDate ? { params: { date: movedDate, moved: "1" }, pathname: targetPath } : { params: { moved: "1" }, pathname: targetPath });
      }}
      excludeAppointmentId={appointment.id}
      staff
      submit={(startsAt, override) => {
        movedStart.current = startsAt;
        return rescheduleAppointment(supabase, appointment.id, startsAt, override);
      }}
      summaryRows={summaryRows}
      testPrefix="move"
    />
  );
}
