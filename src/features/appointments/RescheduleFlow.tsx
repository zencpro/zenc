import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useStepBack } from "../../lib/navigation/use-step-back";
import { useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { BandScreen } from "../../components/domain/BandScreen";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { StepBar } from "../../components/domain/StepBar";
import { Toast } from "../../components/domain/Toast";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { errorMessage } from "../../i18n/errors";
import { useLanguage } from "../../i18n/use-language";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { addLocalDays } from "../../lib/dates/calendar-strip-days";
import { formatDateNumeric } from "../../lib/i18n/format";
import { useBookingWindowDays } from "../availability/booking-window";
import { OverrideDialog } from "../availability/OverrideDialog";
import { DateStep, TimeStep } from "../availability/steps";
import { BookingConfirmationError } from "../../lib/errors/domain-errors";

export type RescheduleFlowProps = {
  professionalId: string;
  professionalServiceId: string;
  // The slot being moved; shown in the review.
  current: { localDate: string; localTime: string } | null;
  // Label of the review's "current" row (default: the current time).
  currentLabel?: string;
  // Shown above the calendar on the first step.
  currentCard: ReactNode;
  // Title of that block (default: the current appointment).
  currentTitle?: string;
  // Pad the bottom safe area (default: true; tabbed staff screens pass false).
  bottomInset?: boolean;
  // The day the calendar starts on, if it is inside the booking window (today..30 days); otherwise today.
  initialDate?: string;
  // Label of the "keep" button (default: keep the current time).
  keepLabel?: string;
  // Back on the first step and "keep the current time".
  onExit: () => void;
  // After a successful move: refresh the lists and leave.
  // Receives the new start (an instant).
  onMoved: (startsAt: string) => Promise<void> | void;
  // The final action: reschedule the appointment, resolve the conflict... `override` is true when the staff confirmed a time that is not free.
  submit: (startsAt: string, override: boolean) => Promise<unknown>;
  // Called when the selected time changes (or is cleared).
  onSelectStartsAt?: (startsAt: string | null) => void;
  // The owner's and the professional's flows (not the customer's): any day, occupied and off-hours times with a confirmation.
  staff?: boolean;
  // The appointment being moved does not block itself in the time list.
  excludeAppointmentId?: string;
  // Service / professional (or customer) rows of the review.
  summaryRows: Array<[label: string, value: string]>;
  testPrefix: "conflict" | "move" | "owner" | "reschedule";
  // Optional non-blocking warning shown on the review step above Confirm.
  warning?: ReactNode;
};

type Step = "date" | "review" | "time";
const FLOW = ["date", "time", "review", "confirm"] as const;

// Reschedule like the booking wizard: date › time › review › confirm, with the step bar on top.
// "Confirm" is the button of the review step, as in booking, so it has no screen of its own.
export function RescheduleFlow({ bottomInset = true, excludeAppointmentId, onSelectStartsAt, professionalId, professionalServiceId, current, currentCard, currentLabel, currentTitle, initialDate, keepLabel, onExit, onMoved, staff = false, submit, summaryRows, testPrefix, warning }: RescheduleFlowProps) {
  const { t } = useTranslation();
  const language = useLanguage();
  const queryClient = useQueryClient();
  const today = formatInstantInShopTime(new Date()).localDate;
  const windowDays = useBookingWindowDays();
  const [trail, setTrail] = useState<Step[]>(["date"]);
  const step = trail[trail.length - 1];
  const [localDate, setLocalDate] = useState(initialDate && initialDate > today && initialDate <= addLocalDays(today, windowDays) ? initialDate : today);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  // The instant the staff confirmed (a time that is not free): it only counts while it is still the chosen one.
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState<string[] | null>(null);
  const override = confirmedAt !== null && confirmedAt === startsAt;
  const [error, setError] = useState<string | null>(null);
  const go = (next: Step) => setTrail((existing) => [...existing, next]);
  const goBack = () => (trail.length > 1 ? setTrail((existing) => existing.slice(0, -1)) : onExit());
  // Android Back (button and gesture) pops a step like the arrow; on the first step it goes to the screen's parent.
  useStepBack(trail.length > 1, goBack);

  const chosen = startsAt ? formatInstantInShopTime(new Date(startsAt)) : null;

  const move = useMutation({
    mutationFn: ({ newStartsAt, confirmed }: { confirmed: boolean; newStartsAt: string }) => submit(newStartsAt, confirmed),
    onError: (caught) => {
      // The time stopped being free while the staff were deciding: ask, keeping the choice.
      if (staff && caught instanceof BookingConfirmationError) {
        setNeedsConfirmation(caught.reasons);

        return;
      }
      setError(errorMessage(caught, t, t("reschedule.error")));
      // The time may have just been taken: drop the stale choice, go back to the times and reload them.
      setStartsAt(null);
      onSelectStartsAt?.(null);
      setTrail((existing) => existing.slice(0, existing.indexOf("time") + 1));
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
    },
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ["available-slots"] });
      await onMoved(startsAt ?? "");
    },
  });

  const title = step === "date" ? t("reschedule.dateTitle") : step === "time" ? t("reschedule.timeTitle") : t("reschedule.reviewTitle");
  const rows: Array<[string, string]> = [
    ...summaryRows,
    ...(current ? ([[currentLabel ?? t("reschedule.currentSlot"), `${formatDateNumeric(current.localDate, language)} · ${current.localTime}`]] as Array<[string, string]>) : []),
    ...(chosen ? ([[t("reschedule.newSlot"), `${formatDateNumeric(chosen.localDate, language)} · ${chosen.localTime}`]] as Array<[string, string]>) : []),
  ];

  return (
    <BandScreen bottomInset={bottomInset} left="back" onBack={goBack}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center gap-4 p-5">
          <View className="w-full max-w-[420px]">
            <ScreenHeader title={title} />
          </View>
          <StepBar
            canSelect={(key) => trail.includes(key as Step)}
            currentKey={step}
            label={t("book.stepOf", { current: FLOW.indexOf(step) + 1, name: t(`reschedule.steps.${step}`), total: FLOW.length })}
            onSelect={(key) => setTrail((existing) => existing.slice(0, existing.indexOf(key as Step) + 1))}
            steps={FLOW.map((key) => ({ key, label: t(`reschedule.steps.${key}`) }))}
          />

          {step === "date" ? (
            <DateStep localDate={localDate} onChange={(date) => { setLocalDate(date); setStartsAt(null); onSelectStartsAt?.(null); }} onContinue={() => go("time")} professionalId={professionalId} staff={staff} testID={`${testPrefix}-continue`} today={today}>
              {currentCard ? (
                <View className="w-full max-w-[420px] gap-2">
                  <Text className="text-sm font-sans-medium text-neutral-600">{currentTitle ?? t("reschedule.current")}</Text>
                  {currentCard}
                </View>
              ) : null}
            </DateStep>
          ) : null}

          {step === "time" ? (
            <TimeStep professionalId={professionalId} professionalServiceId={professionalServiceId} localDate={localDate} onContinue={() => go("review")} onSelect={(value, confirmed) => { setStartsAt(value); onSelectStartsAt?.(value); setConfirmedAt(confirmed ? value : null); }} excludeAppointmentId={excludeAppointmentId} staff={staff} startsAt={startsAt} testID={`${testPrefix}-continue`} />
          ) : null}

          {step === "review" ? (
            <View className="w-full max-w-[420px] gap-4">
              <Card testID={`${testPrefix}-summary`} variant="flat">
                <View className="gap-2">
                  {rows.map(([label, value]) => (
                    <View className="flex-row justify-between gap-3" key={label}>
                      <Text className="text-sm font-sans text-neutral-600">{label}</Text>
                      <Text className="flex-shrink text-right text-sm font-sans-semibold text-ink">{value}</Text>
                    </View>
                  ))}
                </View>
              </Card>
              {warning}
              <View className="gap-2">
                <Button disabled={!startsAt || move.isPending} label={t("reschedule.confirm")} onPress={() => { if (startsAt) move.mutate({ confirmed: override, newStartsAt: startsAt }); }} size="lg" testID={`${testPrefix}-confirm`} />
                <Button label={keepLabel ?? t("reschedule.keep")} onPress={onExit} testID={`${testPrefix}-keep`} variant="ghost" />
              </View>
            </View>
          ) : null}

          <OverrideDialog
            busy={move.isPending}
            onCancel={() => setNeedsConfirmation(null)}
            onConfirm={() => {
              setNeedsConfirmation(null);
              if (startsAt) {
                setConfirmedAt(startsAt);
                move.mutate({ confirmed: true, newStartsAt: startsAt });
              }
            }}
            reasons={needsConfirmation ?? []}
            visible={needsConfirmation !== null}
          />
          <Toast message={error ?? ""} onDismiss={() => setError(null)} variant="error" visible={error !== null} />
        </View>
      </KeyboardAwareScrollView>
    </BandScreen>
  );
}
