import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { SERVICE_SLICE_COLORS } from "../../components/charts/geometry";
import { formatPriceBRL } from "../../components/domain/ServiceCard";
import { Card } from "../../components/ui/Card";
import type { BreakdownRow } from "./build";

// The colours of the three types, shared with the stacked columns of the revenue chart.
export const BREAKDOWN_COLORS: Record<BreakdownRow["key"], string> = { packages: SERVICE_SLICE_COLORS[2], plan: SERVICE_SLICE_COLORS[1], single: SERVICE_SLICE_COLORS[0] };

const changeText = (change: number | null) => (change === null ? "—" : change > 0 ? `↑ ${change}%` : change < 0 ? `↓ ${Math.abs(change)}%` : "0%");

// "De onde veio o dinheiro": one bar split by the share of each type, then a row per type with its value, its share and its change.
export function BreakdownCard({ packagesCount, rows }: { packagesCount: number; rows: BreakdownRow[] }) {
  const { t } = useTranslation();
  const empty = rows.every((row) => row.cents === 0);

  return (
    <Card testID="breakdown-card">
      <View className="gap-3">
        <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.revenue.breakdownTitle")}</Text>
        <View className="h-3 flex-row overflow-hidden rounded-full bg-neutral-200" testID={empty ? "breakdown-bar-empty" : undefined}>
          {rows.filter((row) => row.share > 0).map((row) => (
            <View key={row.key} style={{ backgroundColor: BREAKDOWN_COLORS[row.key], flex: row.share }} testID={`breakdown-bar-${row.key}`} />
          ))}
        </View>
        {empty ? <Text className="text-sm font-sans text-neutral-600">{t("owner.revenue.noSales")}</Text> : null}
        {rows.map((row) => (
          <View className="flex-row items-center gap-2" key={row.key} testID={`breakdown-row-${row.key}`}>
            <View className="h-3 w-3 rounded-full" style={{ backgroundColor: BREAKDOWN_COLORS[row.key] }} />
            <View className="flex-1">
              <Text className="text-sm font-sans-medium text-ink">{t(`owner.revenue.type.${row.key}`)}</Text>
              {row.key === "packages" && packagesCount > 0 ? <Text className="text-xs font-sans text-neutral-500">{t("owner.revenue.paidCount", { count: packagesCount })}</Text> : null}
            </View>
            <View className="items-end">
              <Text className="text-sm font-sans-semibold text-ink" style={{ fontVariant: ["tabular-nums"] }}>{formatPriceBRL(row.cents)}</Text>
              <Text className="text-xs font-sans text-neutral-500" style={{ fontVariant: ["tabular-nums"] }}>{`${Math.round(row.share * 100)}% · ${changeText(row.change)}`}</Text>
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}
