import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { z } from "zod";

import { BandScreen } from "../../../../src/components/domain/BandScreen";
import { BookingSummary } from "../../../../src/components/domain/BookingSummary";
import { ScreenHeader } from "../../../../src/components/domain/ScreenHeader";
import { StepIndicator } from "../../../../src/components/domain/StepIndicator";
import { Toast } from "../../../../src/components/domain/Toast";
import { WorkConflictNotice } from "../../../../src/components/domain/WorkConflictNotice";
import { Button } from "../../../../src/components/ui/Button";
import { Input } from "../../../../src/components/ui/Input";
import { useBookAsCustomer } from "../../../../src/features/account/use-book-as-customer";
import { useWorkConflict } from "../../../../src/features/account/use-work-conflict";
import { bookAppointment } from "../../../../src/features/appointments/api";
import { MAX_BOOKING_NOTES_LENGTH } from "../../../../src/features/appointments/staff-book/types";
import { getAvailableSlotsQueryOptions } from "../../../../src/features/availability/query";
import {
  clearPendingBooking,
  readPendingBooking,
  savePendingBooking,
  validateReviewChoice,
} from "../../../../src/features/booking/pending-booking";
import { stepHref } from "../../../../src/features/booking/steps";
import { useBookingShopId } from "../../../../src/features/booking/use-booking-shop-id";
import { RecordsFoundNotice } from "../../../../src/features/notifications/RecordsFoundNotice";
import { listPublicProfessionals } from "../../../../src/features/professionals/api";
import { useProfessionalServices } from "../../../../src/features/services/use-professional-services";
import { errorMessage } from "../../../../src/i18n/errors";
import { useLanguage } from "../../../../src/i18n/use-language";
import { formatInstantInShopTime } from "../../../../src/lib/dates/shop-time";
import { DomainError } from "../../../../src/lib/errors/domain-errors";
import { formatDateNumeric } from "../../../../src/lib/i18n/format";
import { useBack } from "../../../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../../../src/providers/AppProviders";

const notesSchema = z.object({ notes: z.string().trim().max(MAX_BOOKING_NOTES_LENGTH) });
// The button is disabled until a time is chosen, so this is only a safety net; it is mapped to text in onError.
const NO_SLOT_SELECTED = "NO_SLOT_SELECTED";
const LOST_SLOT_CODES = new Set(["SLOT_UNAVAILABLE", "INVALID_BOOKING_START", "BOOKING_WINDOW_CLOSED"]);

function param(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

export default function BookReviewScreen() {
  const params = useLocalSearchParams<{
    categoryId?: string;
    localDate?: string;
    professionalId?: string;
    professionalServiceId?: string;
    serviceId?: string;
    shopId?: string;
    startsAt?: string;
  }>();
  const shopId = useBookingShopId();
  const categoryId = param(params.categoryId);
  const serviceId = param(params.serviceId);
  const professionalId = param(params.professionalId);
  const professionalServiceId = param(params.professionalServiceId);
  const localDate = param(params.localDate);
  const startsAt = param(params.startsAt);
  const validChoice = validateReviewChoice({
    categoryId: categoryId || undefined,
    localDate,
    professionalId,
    professionalServiceId,
    serviceId: serviceId || undefined,
    shopId: param(params.shopId),
    startsAt,
  });
  const router = useRouter();
  const queryClient = useQueryClient();
  const back = useBack();
  const { t } = useTranslation();
  const language = useLanguage();
  const { profile, session, supabase } = useSupabaseSession();
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; variant: "success" | "error" } | null>(null);
  const timeHref = stepHref("time", { categoryId, localDate, professionalId, professionalServiceId, serviceId, shopId });
  const goPickAnotherTime = () => {
    if (timeHref) router.replace(`${timeHref}&slotLost=1` as never);
  };

  // Restore notes once (guards against StrictMode double effects) and clear pending storage when resumed signed in.
  const restored = useRef(false);
  useEffect(() => {
    if (!validChoice || !shopId || restored.current) return;
    restored.current = true;
    const pending = readPendingBooking();
    if (pending?.notes && pending.shopId === shopId) setNotes(pending.notes);
    if (profile) clearPendingBooking();
  }, [profile, shopId, validChoice]);

  const professionals = useQuery({
    enabled: Boolean(validChoice && shopId),
    queryFn: () => listPublicProfessionals(supabase, shopId),
    queryKey: ["public-professionals", shopId],
  });
  const services = useProfessionalServices(validChoice ? professionalId : "");
  const availability = useQuery({
    ...getAvailableSlotsQueryOptions(supabase, { professionalId, professionalServiceId, localDate }),
    enabled: Boolean(validChoice && professionalId && professionalServiceId && localDate),
  });
  const option = services.data?.find((candidate) => candidate.professionalServiceId === professionalServiceId);
  const professional = professionals.data?.find((candidate) => candidate.id === professionalId);
  const bookAsCustomer = useBookAsCustomer();
  const workConflict = useWorkConflict(validChoice && startsAt ? startsAt : null, option?.durationMinutes ?? null);

  // Checked once, when the review opens. Later refreshes (after booking, the time is the customer's own and leaves the free slots) must not
  // send them away: from then on a lost time is the booking's own error (LOST_SLOT_CODES below).
  const slotChecked = useRef(false);
  // Set when Confirm is pressed: a booking under way or done owns the time, whatever the free-slot list says afterwards.
  const confirming = useRef(false);
  useEffect(() => {
    if (!validChoice || !availability.isSuccess || slotChecked.current || confirming.current) return;
    slotChecked.current = true;
    if (!availability.data.some((slot) => slot.startsAt === startsAt)) {
      if (timeHref) router.replace(`${timeHref}&slotLost=1` as never);
    }
  }, [availability.data, availability.isSuccess, router, startsAt, timeHref, validChoice]);

  const booking = useMutation({
    mutationFn: (submittedNotes: string) => {
      confirming.current = true;
      if (!session || !profile || !startsAt) {
        throw new Error(NO_SLOT_SELECTED);
      }
      return bookAsCustomer((customerId) => bookAppointment(supabase, {
        professionalServiceId,
        customerId,
        notes: submittedNotes || null,
        source: "customer",
        startsAt,
      }));
    },
    onError: (error) => {
      confirming.current = false;
      // The slot may have just been taken by someone else; refresh the list so the time step shows it as gone.
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
      if (error instanceof DomainError && LOST_SLOT_CODES.has(error.code)) {
        goPickAnotherTime();
        return;
      }
      setFeedback({
        message: errorMessage(
          error,
          t,
          error instanceof Error && error.message === NO_SLOT_SELECTED ? t("book.chooseTime") : t("book.error"),
        ),
        variant: "error",
      });
    },
    onSuccess: () => {
      clearPendingBooking();
      // Home and Agenda stay mounted under the tab bar, so their cached lists must be refreshed explicitly.
      void queryClient.invalidateQueries({ queryKey: ["my-appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
      // Reset the booking stack so the Book tab starts over instead of showing this finished review.
      router.dismissAll();
      router.navigate(`/home?booked=${Date.now()}`);
    },
  });

  if (!validChoice) return <Redirect href="/" />;

  const signInToConfirm = () => {
    savePendingBooking({
      ...(categoryId ? { categoryId } : {}),
      localDate,
      notes,
      professionalId,
      professionalServiceId,
      ...(serviceId ? { serviceId } : {}),
      shopId,
      startsAt,
    });
    router.push("/login");
  };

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
    <BandScreen left="back" onBack={back} signIn={false}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled" testID="booking-review-scroll">
        <View className="items-center gap-4 p-5">
          <View className="w-full max-w-[420px]">
            <ScreenHeader title={t("book.reviewTitle")} />
          </View>
          <StepIndicator current="review" ids={{ categoryId, professionalId, professionalServiceId, serviceId, localDate, shopId }} />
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
            {workConflict.data?.hasConflict ? <WorkConflictNotice endsAt={workConflict.data.endsAt} /> : null}
            {!session ? (
              <Button disabled={!startsAt} label={t("book.signInToConfirm")} onPress={signInToConfirm} />
            ) : (
              <Button
                disabled={!startsAt || booking.isPending}
                label={t("book.confirm")}
                onPress={submit}
              />
            )}
          </View>
        </View>
      </KeyboardAwareScrollView>
      {session && profile ? <RecordsFoundNotice /> : null}
    </BandScreen>
  );
}
