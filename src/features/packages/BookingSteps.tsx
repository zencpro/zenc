import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { BandScreen } from "../../components/domain/BandScreen";
import { RadioBlock } from "../../components/domain/RadioBlock";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { StepBar } from "../../components/domain/StepBar";
import { StepError } from "../../components/domain/StepError";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input } from "../../components/ui/Input";
import { errorMessage } from "../../i18n/errors";
import { useLanguage } from "../../i18n/use-language";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { formatDateNumeric } from "../../lib/i18n/format";
import { useStepBack } from "../../lib/navigation/use-step-back";
import { OverrideDialog } from "../availability/OverrideDialog";
import { DateStep, TimeStep } from "../availability/steps";
import { BookingConfirmationError } from "../../lib/errors/domain-errors";
import type { SellStep } from "./sell-steps";
import type { BookingChoice } from "./rules";

type Step = "date" | "professional" | "review" | "service" | "time";
const FLOW: Step[] = ["service", "professional", "date", "time", "review"];

// `override` is true when the staff confirmed a time that is not free.
export type PackageBooking = { notes: string; override: boolean; professionalServiceId: string; startsAt: string };

// The booking steps of a package service, shared by selling a package, "Agendar próximo" and (customer side) requesting a package:
// service > professional > date > time > review. `choices` are the professional services that can be booked; `summary` rows (customer, package...)
// come first in the review. A failed `onConfirm` (the time may have been taken) returns to the times and shows why at the top, where it is seen
// without scrolling, until another time is chosen.
export function PackageBookingSteps({ notice, bottomInset = false, choices, confirmLabel, errorFallback, initialServiceId, leading = [], onConfirm, onExit, onLeadingSelect, presetStartsAt, reviewNote, reviewTitle, reviewWarning, signIn = true, staff = false, summary = [], testIDPrefix }: {
  notice?: ReactNode;
  bottomInset?: boolean;
  choices: BookingChoice[];
  confirmLabel: string;
  errorFallback: string;
  initialServiceId?: string;
  // The steps of the screen around that came before these (a sale: customer, package): they are counted in the bar, and tapping one calls
  // `onLeadingSelect`.
  leading?: SellStep[];
  onConfirm: (booking: PackageBooking) => Promise<void>;
  onExit: () => void;
  onLeadingSelect?: (key: SellStep) => void;
  // A free slot was picked beforehand: date and time are skipped and the first booking is at this time.
  presetStartsAt?: string;
  reviewNote?: string;
  reviewTitle?: string;
  reviewWarning?: ReactNode | ((booking: { durationMinutes: number | null; startsAt: string | null }) => ReactNode);
  signIn?: boolean;
  // The owner's and the professional's flows: any day, occupied and off-hours times with a confirmation (never the customer's).
  staff?: boolean;
  summary?: Array<[string, string]>;
  testIDPrefix: string;
}) {
  const { t } = useTranslation();
  const language = useLanguage();
  const [trail, setTrail] = useState<Step[]>([initialServiceId ? "professional" : "service"]);
  const step = trail[trail.length - 1];
  const today = formatInstantInShopTime(new Date()).localDate;
  const [localDate, setLocalDate] = useState(today);
  const [serviceId, setServiceId] = useState<string | null>(initialServiceId ?? null);
  const [professionalServiceId, setProfessionalServiceId] = useState<string | null>(null);
  const [startsAt, setStartsAt] = useState<string | null>(presetStartsAt ?? null);
  const flow = presetStartsAt ? FLOW.filter((key) => key !== "date" && key !== "time") : FLOW;
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  // The instant the staff confirmed (a time that is not free): it only counts while it is still the chosen one.
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState<string[] | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const go = (next: Step) => setTrail((existing) => [...existing, next]);
  const goBack = () => (trail.length > 1 ? setTrail((existing) => existing.slice(0, -1)) : onExit());
  // Android Back pops a step; on the first step it goes to the screen around (the layout, or the sell flow's own back).
  useStepBack(trail.length > 1, goBack);

  const services = useMemo(() => {
    const seen = new Map<string, string>();

    for (const choice of choices) if (!seen.has(choice.serviceId)) seen.set(choice.serviceId, choice.serviceName);

    return [...seen].map(([id, name]) => ({ id, name }));
  }, [choices]);
  const professionals = choices.filter((choice) => choice.serviceId === serviceId);
  const choice = choices.find((candidate) => candidate.professionalServiceId === professionalServiceId) ?? null;
  const chosen = startsAt ? formatInstantInShopTime(new Date(startsAt)) : null;

  const confirm = async (confirmed = confirmedAt !== null && confirmedAt === startsAt) => {
    if (!professionalServiceId || !startsAt) return;
    setBusy(true);
    try {
      await onConfirm({ notes: notes.trim(), override: staff && confirmed, professionalServiceId, startsAt });
    } catch (error) {
      // The time stopped being free while the staff were deciding: ask, keeping the choice.
      if (error instanceof BookingConfirmationError) {
        setNeedsConfirmation(error.reasons);

        return;
      }
      if (!presetStartsAt) {
        setStartsAt(null);
        setTrail((existing) => existing.slice(0, existing.indexOf("time") + 1));
      }
      setFeedback(errorMessage(error, t, errorFallback));
    } finally {
      setBusy(false);
    }
  };

  return (
    <BandScreen bottomInset={bottomInset} left="back" onBack={goBack} signIn={signIn}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader title={step === "review" && reviewTitle ? reviewTitle : t(`owner.packages.sellTitles.${step}`)} />
            {notice}
      <StepBar
        canSelect={(key) => (leading.includes(key as SellStep) ? Boolean(onLeadingSelect) : trail.includes(key as Step))}
        currentKey={step}
        label={t("book.stepOf", { current: leading.length + flow.indexOf(step) + 1, name: t(`owner.packages.sellSteps.${step}`), total: leading.length + flow.length })}
        onSelect={(key) => (leading.includes(key as SellStep) ? onLeadingSelect?.(key as SellStep) : setTrail((existing) => existing.slice(0, existing.indexOf(key as Step) + 1)))}
        steps={[...leading, ...flow].map((key) => ({ key, label: t(`owner.packages.sellSteps.${key}`) }))}
      />

      <StepError message={feedback} testID={`${testIDPrefix}-error`} />

      {step === "service" ? (
        <RadioBlock
          items={services.map((option) => ({
            key: option.id,
            label: option.name,
            onPress: () => {
              setServiceId(option.id);
              setProfessionalServiceId(null);
              setStartsAt(presetStartsAt ?? null);
              go("professional");
            },
            selected: option.id === serviceId,
          }))}
          testID={`${testIDPrefix}-service-list`}
        />
      ) : null}

      {step === "professional" ? (
        <RadioBlock
          items={professionals.map((option) => ({
            key: option.professionalServiceId,
            label: option.professionalName,
            onPress: () => {
              setProfessionalServiceId(option.professionalServiceId);
              setStartsAt(presetStartsAt ?? null);
              go(presetStartsAt ? "review" : "date");
            },
            selected: option.professionalServiceId === professionalServiceId,
          }))}
          testID={`${testIDPrefix}-professional-list`}
        />
      ) : null}

      {step === "date" ? <DateStep localDate={localDate} onChange={(date) => { setLocalDate(date); setStartsAt(null); }} onContinue={() => go("time")} professionalId={choice?.professionalId} staff={staff} testID={`${testIDPrefix}-continue-date`} today={today} /> : null}

      {step === "time" && choice ? (
        <TimeStep localDate={localDate} onContinue={() => go("review")} onSelect={(value, confirmed) => { setFeedback(null); setStartsAt(value); setConfirmedAt(confirmed ? value : null); }} staff={staff} professionalId={choice.professionalId} professionalServiceId={choice.professionalServiceId} startsAt={startsAt} testID={`${testIDPrefix}-continue-time`} />
      ) : null}

      {step === "review" ? (
        <>
          <Card testID={`${testIDPrefix}-summary`} variant="flat">
            <View className="gap-2">
              {[
                ...summary,
                [t("book.summary.service"), choice?.serviceName ?? ""],
                [t("book.summary.professional"), choice?.professionalName ?? ""],
                [t("book.summary.date"), chosen ? formatDateNumeric(chosen.localDate, language) : ""],
                [t("book.summary.time"), chosen?.localTime ?? ""],
              ].map(([label, value]) => (
                <View className="flex-row justify-between gap-3" key={label}>
                  <Text className="text-sm font-sans text-neutral-600">{label}</Text>
                  <Text className="flex-shrink text-right text-sm font-sans-semibold text-ink">{value}</Text>
                </View>
              ))}
            </View>
          </Card>
          {reviewNote ? <Text className="text-sm font-sans text-neutral-600" testID={`${testIDPrefix}-review-note`}>{reviewNote}</Text> : null}
          <Input label={t("book.notes")} multiline onChangeText={setNotes} placeholder={t("examples.notes")} testID={`${testIDPrefix}-notes`} value={notes} />
          {!staff ? (typeof reviewWarning === "function" ? reviewWarning({ durationMinutes: choice?.durationMinutes ?? null, startsAt }) : reviewWarning) : null}
          <Button disabled={!startsAt || busy} label={confirmLabel} onPress={() => confirm()} size="lg" testID={`${testIDPrefix}-confirm`} />
        </>
      ) : null}
      <OverrideDialog
        busy={busy}
        onCancel={() => setNeedsConfirmation(null)}
        onConfirm={() => {
          setNeedsConfirmation(null);
          if (startsAt) setConfirmedAt(startsAt);
          void confirm(true);
        }}
        reasons={needsConfirmation ?? []}
        visible={needsConfirmation !== null}
      />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </BandScreen>
  );
}
