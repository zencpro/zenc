import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../../components/ui/Button";
import { IntegerInput } from "../../../components/ui/MaskedInputs";
import type { PayoutSchedule, PayoutScheduleConfig } from "../types";

const SCHEDULES: PayoutSchedule[] = ["none", "weekly", "biweekly", "monthly"];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const;

// The days stay as typed text while editing; `toScheduleConfig` turns them into what is saved.
export type ScheduleDraft = { day1: string; day2: string; schedule: PayoutSchedule };

export const toScheduleDraft = ({ day1, day2, schedule }: PayoutScheduleConfig): ScheduleDraft => ({
  day1: day1 === null ? "" : String(day1),
  day2: day2 === null ? "" : String(day2),
  schedule,
});

const toNumber = (value: string) => (value.trim() === "" ? null : Number(value));

export const toScheduleConfig = ({ day1, day2, schedule }: ScheduleDraft): PayoutScheduleConfig => ({
  day1: schedule === "none" ? null : toNumber(day1),
  day2: schedule === "biweekly" ? toNumber(day2) : null,
  schedule,
});

// When the professional is paid. A salary always has a schedule, so it hides "none".
export function ScheduleFields({ allowNone, onChange, value }: { allowNone: boolean; onChange: (next: ScheduleDraft) => void; value: ScheduleDraft }) {
  const { t } = useTranslation();
  const { day1, day2, schedule } = value;
  const setDay1 = (next: string) => onChange({ ...value, day1: next });
  const setDay2 = (next: string) => onChange({ ...value, day2: next });

  return (
    <>
      <View className="flex-row flex-wrap gap-2">
        {SCHEDULES.filter((option) => allowNone || option !== "none").map((option) => (
          <Button key={option} label={t(`payouts.schedule.options.${option}`)} onPress={() => onChange({ ...value, schedule: option })} size="sm" testID={`payout-schedule-${option}`} variant={schedule === option ? "dark" : "outline"} />
        ))}
      </View>
      {schedule === "weekly" ? (
        <View className="flex-row flex-wrap gap-2">
          {WEEKDAYS.map((weekday) => (
            <Button key={weekday} label={t(`payouts.weekdayShort.d${weekday}`)} onPress={() => setDay1(String(weekday))} size="sm" testID={`payout-weekday-${weekday}`} variant={day1 === String(weekday) ? "dark" : "outline"} />
          ))}
        </View>
      ) : null}
      {schedule === "biweekly" ? (
        <View className="flex-row gap-2">
          <View className="flex-1"><IntegerInput label={t("payouts.schedule.firstDay")} maxDigits={2} onChangeValue={setDay1} placeholder={t("examples.day")} testID="payout-day-1" value={day1} /></View>
          <View className="flex-1"><IntegerInput label={t("payouts.schedule.secondDay")} maxDigits={2} onChangeValue={setDay2} placeholder={t("examples.day")} testID="payout-day-2" value={day2} /></View>
        </View>
      ) : null}
      {schedule === "monthly" ? <IntegerInput label={t("payouts.schedule.dayOfMonth")} maxDigits={2} onChangeValue={setDay1} placeholder={t("examples.day")} testID="payout-day-1" value={day1} /> : null}
      {schedule === "biweekly" || schedule === "monthly" ? <Text className="text-xs font-sans text-neutral-600">{t("payouts.schedule.shortMonthHint")}</Text> : null}
    </>
  );
}
