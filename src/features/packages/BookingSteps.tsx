import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { RadioBlock } from "../../components/domain/RadioBlock";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { StepBar } from "../../components/domain/StepBar";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { errorMessage } from "../../i18n/errors";
import { useLanguage } from "../../i18n/use-language";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { formatDateNumeric } from "../../lib/i18n/format";
import { DateStep, TimeStep } from "../availability/steps";
import type { BookingChoice } from "./rules";

type Step = "date" | "professional" | "review" | "service" | "time";
const FLOW: Step[] = ["service", "professional", "date", "time", "review"];

export type PackageBooking = { notes: string; professionalServiceId: string; startsAt: string };

// The booking steps of a package service, shared by selling a package, "Agendar próximo" and (customer side) requesting a package:
// service > professional > date > time > review. `choices` are the professional services that can be booked; `summary` rows (customer, package...)
// come first in the review. A failed `onConfirm` (the time may have been taken) returns to the times and shows why at the top, where it is seen
// without scrolling, until another time is chosen.
export function PackageBookingSteps({ choices, confirmLabel, errorFallback, initialServiceId, onConfirm, onExit, reviewNote, reviewTitle, summary = [], testIDPrefix }: {
  choices: BookingChoice[];
  confirmLabel: string;
  errorFallback: string;
  initialServiceId?: string;
  onConfirm: (booking: PackageBooking) => Promise<void>;
  onExit: () => void;
  reviewNote?: string;
  reviewTitle?: string;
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
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const go = (next: Step) => setTrail((existing) => [...existing, next]);
  const goBack = () => (trail.length > 1 ? setTrail((existing) => existing.slice(0, -1)) : onExit());

  const services = useMemo(() => {
    const seen = new Map<string, string>();

    for (const choice of choices) if (!seen.has(choice.serviceId)) seen.set(choice.serviceId, choice.serviceName);

    return [...seen].map(([id, name]) => ({ id, name }));
  }, [choices]);
  const professionals = choices.filter((choice) => choice.serviceId === serviceId);
  const choice = choices.find((candidate) => candidate.professionalServiceId === professionalServiceId) ?? null;
  const chosen = startsAt ? formatInstantInShopTime(new Date(startsAt)) : null;

  const confirm = async () => {
    if (!professionalServiceId || !startsAt) return;
    setBusy(true);
    try {
      await onConfirm({ notes: notes.trim(), professionalServiceId, startsAt });
    } catch (error) {
      setStartsAt(null);
      setTrail((existing) => existing.slice(0, existing.indexOf("time") + 1));
      setFeedback(errorMessage(error, t, errorFallback));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ScreenHeader backLabel={t("common.back")} onBack={goBack} title={step === "review" && reviewTitle ? reviewTitle : t(`owner.packages.sellTitles.${step}`)} />
      <StepBar
        canSelect={(key) => trail.includes(key as Step)}
        currentKey={step}
        label={t("book.stepOf", { current: FLOW.indexOf(step) + 1, name: t(`owner.packages.sellSteps.${step}`), total: FLOW.length })}
        onSelect={(key) => setTrail((existing) => existing.slice(0, existing.indexOf(key as Step) + 1))}
        steps={FLOW.map((key) => ({ key, label: t(`owner.packages.sellSteps.${key}`) }))}
      />

      {feedback ? <Text accessibilityRole="alert" className="rounded-2xl bg-danger-500 p-4 text-sm font-sans-medium text-white" testID={`${testIDPrefix}-error`}>{feedback}</Text> : null}

      {step === "service" ? (
        <RadioBlock
          items={services.map((option) => ({
            key: option.id,
            label: option.name,
            onPress: () => {
              setServiceId(option.id);
              setProfessionalServiceId(null);
              setStartsAt(null);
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
              setStartsAt(null);
              go("date");
            },
            selected: option.professionalServiceId === professionalServiceId,
          }))}
          testID={`${testIDPrefix}-professional-list`}
        />
      ) : null}

      {step === "date" ? <DateStep localDate={localDate} onChange={(date) => { setLocalDate(date); setStartsAt(null); }} onContinue={() => go("time")} professionalId={choice?.professionalId} testID={`${testIDPrefix}-continue-date`} today={today} /> : null}

      {step === "time" && choice ? (
        <TimeStep localDate={localDate} onContinue={() => go("review")} onSelect={(value) => { setFeedback(null); setStartsAt(value); }} professionalId={choice.professionalId} professionalServiceId={choice.professionalServiceId} startsAt={startsAt} testID={`${testIDPrefix}-continue-time`} />
      ) : null}

      {step === "review" ? (
        <>
          <View className="gap-2 rounded-[20px] bg-neutral-50 p-4" testID={`${testIDPrefix}-summary`}>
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
          {reviewNote ? <Text className="text-sm font-sans text-neutral-600" testID={`${testIDPrefix}-review-note`}>{reviewNote}</Text> : null}
          <Input label={t("book.notes")} multiline onChangeText={setNotes} placeholder={t("examples.notes")} testID={`${testIDPrefix}-notes`} value={notes} />
          <Button disabled={!startsAt || busy} label={confirmLabel} onPress={() => void confirm()} size="lg" testID={`${testIDPrefix}-confirm`} />
        </>
      ) : null}
    </>
  );
}
