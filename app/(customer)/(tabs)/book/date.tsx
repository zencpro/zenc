import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { BandScreen } from "../../../../src/components/domain/BandScreen";
import { ScreenHeader } from "../../../../src/components/domain/ScreenHeader";
import { StepIndicator } from "../../../../src/components/domain/StepIndicator";
import { Button } from "../../../../src/components/ui/Button";
import { formatInstantInShopTime } from "../../../../src/lib/dates/shop-time";
import { useBack } from "../../../../src/lib/navigation/use-back";
import { useNow } from "../../../../src/lib/use-now";
import { AvailabilityCalendar } from "../../../../src/features/availability/AvailabilityCalendar";
import { useAvailabilitySelection } from "../../../../src/features/availability/use-availability-selection";
import { isValidLocalDate, savePendingBooking } from "../../../../src/features/booking/pending-booking";
import { stepHref } from "../../../../src/features/booking/steps";
import { useBookingShopId } from "../../../../src/features/booking/use-booking-shop-id";
import { useSpendPendingBooking } from "../../../../src/features/booking/use-spend-pending-booking";

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

export default function BookDateScreen() {
  const params = useLocalSearchParams<{ categoryId?: string; localDate?: string; professionalId?: string; professionalServiceId?: string; serviceId?: string }>();
  const router = useRouter();
  const categoryId = param(params.categoryId);
  const serviceId = param(params.serviceId);
  const professionalId = param(params.professionalId);
  const professionalServiceId = param(params.professionalServiceId);
  const paramLocalDate = param(params.localDate);
  const shopId = useBookingShopId();
  const { t } = useTranslation();
  const back = useBack();
  useSpendPendingBooking();
  const today = formatInstantInShopTime(useNow()).localDate;
  const [picked, setLocalDate] = useState(() => (isValidLocalDate(paramLocalDate) ? paramLocalDate : today));
  const localDate = picked < today ? today : picked;
  const selection = useAvailabilitySelection(professionalId, localDate, setLocalDate);
  const onSignIn = () =>
    savePendingBooking({
      step: "date",
      shopId,
      professionalId,
      professionalServiceId,
      ...(categoryId ? { categoryId } : {}),
      ...(serviceId ? { serviceId } : {}),
      localDate,
    });

  return (
    <BandScreen left="back" onBack={back} onSignIn={onSignIn}>
      <ScrollView className="flex-1">
        <View className="items-center gap-6 p-5">
          <View className="w-full max-w-[420px]">
            <ScreenHeader title={t("book.dateTitle")} />
          </View>
          <StepIndicator current="date" ids={{ categoryId, professionalId, professionalServiceId, serviceId, shopId }} />
          <AvailabilityCalendar selection={selection} today={today} />
          <View className="w-full max-w-[420px]">
            <Button
              disabled={!selection.canContinue}
              label={t("book.continue")}
              testID="book-date-continue"
              onPress={() => router.push(stepHref("time", { categoryId, localDate, professionalId, professionalServiceId, serviceId, shopId }) as never)}
            />
          </View>
        </View>
      </ScrollView>
    </BandScreen>
  );
}
