import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { z } from "zod";

import { BookingSummary } from "../../../../src/components/domain/BookingSummary";
import { ScreenHeader } from "../../../../src/components/domain/ScreenHeader";
import { StepIndicator } from "../../../../src/components/domain/StepIndicator";
import { Toast } from "../../../../src/components/domain/Toast";
import { Button } from "../../../../src/components/ui/Button";
import { Input } from "../../../../src/components/ui/Input";
import { bookAppointment } from "../../../../src/features/appointments/api";
import { listPublicProfessionals } from "../../../../src/features/professionals/api";
import { listMyCustomers } from "../../../../src/features/customers/api";
import { useProfessionalServices } from "../../../../src/features/services/use-professional-services";
import { errorMessage } from "../../../../src/i18n/errors";
import { useLanguage } from "../../../../src/i18n/use-language";
import { formatInstantInShopTime } from "../../../../src/lib/dates/shop-time";
import { formatDateNumeric } from "../../../../src/lib/i18n/format";
import { useBack } from "../../../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../../../src/providers/AppProviders";
import { Screen } from "../../../../src/components/ui/Screen";
import { useBookingShopId } from "../../../../src/features/booking/use-booking-shop-id";

const notesSchema = z.object({ notes: z.string().trim().max(500) });
// The button is disabled until a time is chosen, so this is only a safety net; it is mapped to text in onError.
const NO_SLOT_SELECTED = "NO_SLOT_SELECTED";

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

export default function BookReviewScreen() {
  const params = useLocalSearchParams<{ categoryId?: string; professionalId?: string; professionalServiceId?: string; localDate?: string; startsAt?: string }>();
  const shopId = useBookingShopId();
  const categoryId = param(params.categoryId);
  const professionalId = param(params.professionalId);
  const professionalServiceId = param(params.professionalServiceId);
  const localDate = param(params.localDate);
  const startsAt = param(params.startsAt);
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = useBack();
  const { t } = useTranslation();
  const language = useLanguage();
  const { profile, supabase } = useSupabaseSession();
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; variant: "success" | "error" } | null>(null);
  const professionals = useQuery({
    enabled: Boolean(shopId),
    queryFn: () => listPublicProfessionals(supabase, shopId),
    queryKey: ["public-professionals", shopId],
  });
  const services = useProfessionalServices(professionalId);
  const option = services.data?.find((candidate) => candidate.professionalServiceId === professionalServiceId);
  const professional = professionals.data?.find((candidate) => candidate.id === professionalId);
  const customers = useQuery({
    enabled: profile?.role === "customer" && Boolean(shopId),
    queryFn: () => listMyCustomers(supabase, shopId),
    queryKey: ["my-customers", shopId],
  });
  const customer = customers.data?.find(
    (candidate) => candidate.active && candidate.userId === profile?.userId,
  );
  const booking = useMutation({
    mutationFn: (submittedNotes: string) => {
      if (profile?.role !== "customer" || !customer || !startsAt) {
        throw new Error(NO_SLOT_SELECTED);
      }
      return bookAppointment(supabase, {
        professionalServiceId,
        customerId: customer.id,
        notes: submittedNotes || null,
        source: "customer",
        startsAt,
      });
    },
    onError: (error) => {
      setFeedback({
        message: errorMessage(
          error,
          t,
          error instanceof Error && error.message === NO_SLOT_SELECTED ? t("book.chooseTime") : t("book.error"),
        ),
        variant: "error",
      });
      // The slot may have just been taken by someone else; refresh the list so the time step shows it as gone.
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
    },
    onSuccess: () => {
      // Home and Agenda stay mounted under the tab bar, so their cached lists must be refreshed explicitly.
      void queryClient.invalidateQueries({ queryKey: ["my-appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
      // Reset the booking stack so the Book tab starts over instead of showing this finished review.
      router.dismissAll();
      router.navigate(`/home?booked=${Date.now()}`);
    },
  });

  const submit = () => {
    const parsed = notesSchema.safeParse({ notes });
    if (!parsed.success) {
      setFeedback({ message: t("book.notesTooLong"), variant: "error" });
      return;
    }
    setFeedback(null);
    booking.mutate(parsed.data.notes);
  };

  return (
    <Screen edges={["top", "left", "right"]} className="flex-1 bg-canvas">
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled" testID="booking-review-scroll">
        <View className="items-center gap-4 p-5">
          <View className="w-full max-w-[420px]">
            <ScreenHeader backLabel={t("common.back")} onBack={back} title={t("book.reviewTitle")} />
          </View>
          <StepIndicator current="review" ids={{ categoryId, professionalId, professionalServiceId, localDate, shopId }} />
          {option && professional && localDate ? (
            <View className="w-full max-w-[420px]">
              <BookingSummary
                professionalName={professional.name}
                dateLabel={formatDateNumeric(localDate, language)}
                durationMinutes={option.durationMinutes}
                priceCents={option.priceCents}
                serviceName={option.name ?? t("book.fallbackService")}
                timeLabel={startsAt ? formatInstantInShopTime(new Date(startsAt)).localTime : undefined}
              />
              {option.priceOnRequest ? <Text className="pt-3 text-sm font-sans text-neutral-700" testID="price-on-request-notice">{t("book.priceOnRequestNotice")}</Text> : null}
            </View>
          ) : (
            <Text className="w-full max-w-[420px] text-base font-sans text-neutral-600">{localDate ? formatDateNumeric(localDate, language) : ""}</Text>
          )}
          <View className="w-full max-w-[420px]">
            <Input label={t("book.notes")} multiline onChangeText={setNotes} placeholder={t("examples.notes")} testID="booking-notes-input" value={notes} />
          </View>
          <Toast
            message={feedback?.message ?? ""}
            onDismiss={() => setFeedback(null)}
            variant={feedback?.variant ?? "info"}
            visible={feedback !== null}
          />
          <View className="w-full max-w-[420px] gap-2">
            {customers.error ? (
              <>
                <Text className="text-sm font-sans text-danger-500">{t("book.customerError")}</Text>
                <Button label={t("common.tryAgain")} onPress={() => void customers.refetch()} variant="outline" />
              </>
            ) : null}
            {customers.isSuccess && !customer ? (
              <Text className="text-sm font-sans text-danger-500">{t("book.customerMissing")}</Text>
            ) : null}
            <Button
              disabled={!startsAt || !customer || booking.isPending}
              label={t("book.confirm")}
              onPress={submit}
            />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
