import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Button } from "../../components/ui/Button";
import { addLocalDays } from "../../lib/dates/calendar-strip-days";

export type ReportPeriod = "month" | "quarter" | "week";
const PERIOD_KEYS = ["week", "month", "quarter"] as const;
const LABELS = {
  month: "professional.reports.periodMonth",
  quarter: "professional.reports.periodQuarter",
  week: "professional.reports.periodWeek",
} as const satisfies Record<ReportPeriod, string>;

export function rangeForPeriod(period: ReportPeriod, today: string) {
  if (period === "week") return { end: today, start: addLocalDays(today, -6) };
  if (period === "quarter") return { end: today, start: addLocalDays(today, -89) };
  return { end: today, start: `${today.slice(0, 8)}01` };
}

export function PeriodButtons({ onChange, period, testPrefix }: {
  onChange: (period: ReportPeriod) => void;
  period: ReportPeriod;
  testPrefix: "earnings" | "revenue";
}) {
  const { t } = useTranslation();
  return (
    <View className="w-full max-w-[420px] flex-row flex-wrap gap-2">
      {PERIOD_KEYS.map((key) => (
        <Button key={key} label={t(LABELS[key])} onPress={() => onChange(key)} size="sm" testID={`${testPrefix}-period-${key}`} variant={period === key ? "dark" : "outline"} />
      ))}
    </View>
  );
}
