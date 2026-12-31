import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";

import { BandScreen } from "../../../../src/components/domain/BandScreen";
import { EmptyState } from "../../../../src/components/domain/EmptyState";
import { ErrorRetry } from "../../../../src/components/domain/ErrorRetry";
import { ScreenHeader } from "../../../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../../../src/components/domain/SkeletonLoader";
import { StepIndicator } from "../../../../src/components/domain/StepIndicator";
import { TimeSlotPicker } from "../../../../src/components/domain/TimeSlotPicker";
import type { TimeSlot } from "../../../../src/components/domain/TimeSlotPicker";
import { Toast } from "../../../../src/components/domain/Toast";
import { Button } from "../../../../src/components/ui/Button";
import { allSlotsPassed } from "../../../../src/features/availability/api";
import { getAvailableSlotsQueryOptions } from "../../../../src/features/availability/query";
import type { AvailableSlot } from "../../../../src/features/availability/types";
import { isValidIsoInstant, savePendingBooking } from "../../../../src/features/booking/pending-booking";
import { useSpendPendingBooking } from "../../../../src/features/booking/use-spend-pending-booking";
import { useLanguage } from "../../../../src/i18n/use-language";
import { formatInstantInShopTime } from "../../../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../../../src/lib/i18n/format";
import { useBack } from "../../../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../../../src/providers/AppProviders";
import { useBookingShopId } from "../../../../src/features/booking/use-booking-shop-id";

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

export default function BookTimeScreen() {
  const params = useLocalSearchParams<{ categoryId?: string; professionalId?: string; professionalServiceId?: string; serviceId?: string; localDate?: string; slotLost?: string; startsAt?: string }>();
  const categoryId = param(params.categoryId);
  const serviceId = param(params.serviceId);
  const professionalId = param(params.professionalId);
  const professionalServiceId = param(params.professionalServiceId);
  const localDate = param(params.localDate);
  const slotLost = param(params.slotLost);
  const paramStartsAt = param(params.startsAt);
  const shopId = useBookingShopId();
  const router = useRouter();
  const back = useBack();
  const { t } = useTranslation();
  const language = useLanguage();
  const { supabase } = useSupabaseSession();
  useSpendPendingBooking();
  const [startsAt, setStartsAt] = useState<string | null>(() => (isValidIsoInstant(paramStartsAt) ? paramStartsAt : null));
  const [showSlotLost, setShowSlotLost] = useState(false);

  useEffect(() => {
    if (slotLost === "1") setShowSlotLost(true);
  }, [slotLost]);
  const availability = useQuery({
    ...getAvailableSlotsQueryOptions(supabase, { professionalId, professionalServiceId, localDate }),
    enabled: Boolean(professionalId && professionalServiceId && localDate),
  });
  const passed = useQuery({
    ...getAvailableSlotsQueryOptions(supabase, { professionalId, professionalServiceId, localDate }),
    enabled: Boolean(professionalId && professionalServiceId && localDate),
    select: allSlotsPassed,
  });
  const todayPassed = passed.data === true && localDate === formatInstantInShopTime(new Date()).localDate;
  const slots: TimeSlot[] = (availability.data ?? []).map((slot: AvailableSlot) => ({
    status: slot.startsAt === startsAt ? "selected" : "free",
    time: slot.localTime,
  }));

  // After a lost booking race the list is refetched; a time that is no longer offered must not stay selected.
  const selectedStillFree = Boolean(startsAt && availability.data?.some((slot: AvailableSlot) => slot.startsAt === startsAt));

  const selectSlot = (time: string) => {
    setStartsAt(availability.data?.find((slot: AvailableSlot) => slot.localTime === time)?.startsAt ?? null);
  };

  const next = () =>
    router.push(
      `/book/review?shopId=${encodeURIComponent(shopId)}&professionalId=${encodeURIComponent(professionalId)}&professionalServiceId=${encodeURIComponent(professionalServiceId)}&localDate=${encodeURIComponent(localDate)}&startsAt=${encodeURIComponent(startsAt ?? "")}${categoryId ? `&categoryId=${encodeURIComponent(categoryId)}` : ""}${serviceId ? `&serviceId=${encodeURIComponent(serviceId)}` : ""}`,
    );

  const onSignIn = () =>
    savePendingBooking({
      step: "time",
      shopId,
      professionalId,
      professionalServiceId,
      localDate,
      ...(categoryId ? { categoryId } : {}),
      ...(serviceId ? { serviceId } : {}),
      ...(startsAt ? { startsAt } : {}),
    });

  return (
    <BandScreen left="back" onBack={back} onSignIn={onSignIn}>
      <ScrollView className="flex-1">
        <View className="items-center gap-4 p-5">
          <View className="w-full max-w-[420px]">
            <ScreenHeader title={t("book.timeTitle")} />
          </View>
          <StepIndicator current="time" ids={{ categoryId, professionalId, professionalServiceId, serviceId, localDate, shopId }} />
          <Text className="w-full max-w-[420px] text-base font-sans text-neutral-600">{localDate ? formatDateNumeric(localDate, language) : ""}</Text>
          <View className="w-full max-w-[420px] gap-2">
            {availability.isLoading ? (
              <>
                <SkeletonBlock height={56} width={320} />
                <SkeletonBlock height={56} width={320} />
              </>
            ) : null}
            {availability.error ? (
              <ErrorRetry
                message={t("book.timesError")}
                onRetry={() => void availability.refetch()}
                testID="book-time-retry"
              />
            ) : null}
            {!availability.isLoading && !availability.error && slots.length === 0 ? (todayPassed ? <EmptyState subtitle={t("staffOverride.todayPassedHint")} title={t("staffOverride.todayPassed")} /> : <EmptyState title={t("book.noTimes")} />) : null}
            {slots.length > 0 ? <TimeSlotPicker onSelectSlot={selectSlot} slots={slots} /> : null}
          </View>
          <Toast message={t("book.slotLost")} onDismiss={() => setShowSlotLost(false)} variant="error" visible={showSlotLost} />
          <View className="w-full max-w-[420px]">
            <Button disabled={!selectedStillFree} label={t("book.continueToCheckout")} onPress={next} testID="book-time-continue" />
          </View>
        </View>
      </ScrollView>
    </BandScreen>
  );
}
