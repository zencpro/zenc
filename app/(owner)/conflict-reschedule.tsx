import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Card } from "../../src/components/ui/Card";
import { Screen } from "../../src/components/ui/Screen";
import { RescheduleFlow } from "../../src/features/appointments/RescheduleFlow";
import { listOwnerRecurrenceConflicts, resolveRecurrenceConflict } from "../../src/features/recurrence/api";
import type { RecurrenceConflict } from "../../src/features/recurrence/types";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { errorMessage } from "../../src/i18n/errors";
import { useLanguage } from "../../src/i18n/use-language";
import { formatDateNumeric } from "../../src/lib/i18n/format";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../src/providers/AppProviders";

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

// Reschedule one conflicted occurrence of a recurring plan; loads by id so no customer data lives in the URL.
export default function ConflictRescheduleScreen() {
  const params = useLocalSearchParams<{ conflictId?: string }>();
  const conflictId = param(params.conflictId);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const language = useLanguage();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  // A tab that stays mounted: every opening, for any conflict, starts at the first step with nothing chosen.
  const { generation } = useFreshOnFocus();

  const conflicts = useQuery({
    enabled: Boolean(conflictId) && shopId !== null,
    queryFn: () => listOwnerRecurrenceConflicts(supabase, shopId ?? ""),
    queryKey: ["owner-recurrence-conflicts", shopId],
  });

  const conflict = ((conflicts.data ?? []) as RecurrenceConflict[]).find((item) => item.id === conflictId) ?? null;
  const loading = Boolean(conflictId) && (shop.isLoading || conflicts.isLoading);
  const loadError = shop.error ?? conflicts.error;

  if (loading || loadError || !conflict) {
    return (
      <Screen className="flex-1 bg-canvas" edges={["top", "bottom", "left", "right"]}>
        <View className="flex-1 items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader backLabel={t("common.back")} onBack={() => router.navigate("/recurrence-conflicts")} title={t("reschedule.dateTitle")} />
            {loading ? <SkeletonBlock height={96} width={320} /> : null}
            {loadError ? (
              <ErrorRetry
                message={errorMessage(loadError, t, t("owner.conflicts.loadError"))}
                onRetry={() => void (shop.error ? shop.refetch() : conflicts.refetch())}
                testID="conflict-reschedule-retry"
              />
            ) : null}
            {!loading && !loadError && !conflict ? (
              <EmptyState testID="conflict-reschedule-empty" title={t("errors.codes.APPOINTMENT_NOT_FOUND")} />
            ) : null}
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <RescheduleFlow
      key={`${generation}-${conflict.id}`}
      professionalId={conflict.professionalId}
      professionalServiceId={conflict.professionalServiceId}
      current={{ localDate: conflict.occurrenceDate, localTime: conflict.localStartTime }}
      currentCard={(
        <Card testID="conflict-current">
          <View className="gap-1">
            <Text className="text-base font-sans-semibold text-ink">{conflict.customerName} · {conflict.serviceName}</Text>
            <Text className="text-sm font-sans text-neutral-600" style={{ fontVariant: ["tabular-nums"] }}>{formatDateNumeric(conflict.occurrenceDate, language)} {conflict.localStartTime}</Text>
          </View>
        </Card>
      )}
      currentLabel={t("owner.conflicts.flowCurrent")}
      currentTitle={t("owner.conflicts.flowTitle")}
      initialDate={conflict.occurrenceDate}
      keepLabel={t("owner.conflicts.flowKeep")}
      onExit={() => router.navigate("/recurrence-conflicts")}
      onMoved={async () => {
        void queryClient.invalidateQueries({ queryKey: ["owner-agenda"] });
        await queryClient.invalidateQueries({ queryKey: ["owner-recurrence-conflicts"] });
        router.navigate({ params: { done: "rescheduled" }, pathname: "/recurrence-conflicts" });
      }}
      staff
      submit={(startsAt, override) => resolveRecurrenceConflict(supabase, { id: conflict.id, override, startsAt })}
      summaryRows={[
        [t("agendaCard.customer"), conflict.customerName],
        [t("book.summary.service"), conflict.serviceName],
      ]}
      testPrefix="conflict"
    />
  );
}
