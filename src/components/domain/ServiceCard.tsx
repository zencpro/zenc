import { Pressable, Text, View } from "react-native";
import { Clock, Scissors } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { useColors } from "../../lib/design/theme/ThemeProvider";

export type ServiceCardProps = {
  name: string;
  durationMinutes: number;
  // null: price on request ("A combinar").
  priceCents: number | null;
  priceLabel?: string;
  selected?: boolean;
  onPress?: () => void;
  testID?: string;
};

export function formatPriceBRL(cents: number): string {
  const abs = Math.abs(cents);
  // Manual grouping: Intl support on Hermes varies across devices.
  const reais = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const remainingCents = (abs % 100).toString().padStart(2, "0");

  return `${cents < 0 ? "-" : ""}R$ ${reais},${remainingCents}`;
}

export function ServiceCard({
  name,
  durationMinutes,
  priceCents,
  priceLabel,
  selected = false,
  onPress,
  testID,
}: ServiceCardProps) {
  const colors = useColors();
  const { t } = useTranslation();
  const cardClass = `flex-row items-center justify-between rounded-[20px] p-4 ${selected ? "bg-primary-50 border-[1.5px] border-primary-400" : "bg-neutral-50"}`;
  const content = (
    <>
      <View className="flex-row items-center gap-2">
        <Scissors color={colors.neutral[600]} size={16} />
        <View>
          <Text className="text-base font-sans-semibold text-ink">{name}</Text>
          <View className="flex-row items-center gap-1">
            <Clock color={colors.neutral[500]} size={14} />
            <Text
              className="text-xs font-sans text-neutral-500"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {durationMinutes} min
            </Text>
          </View>
        </View>
      </View>
      <Text
        className="text-xl font-display-bold text-primary-600"
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {priceLabel ?? (priceCents === null ? t("common.priceOnRequest") : formatPriceBRL(priceCents))}
      </Text>
    </>
  );

  if (!onPress) {
    return (
      <View className={cardClass} testID={testID}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={name}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={cardClass}
      onPress={onPress}
      testID={testID}
    >
      {content}
    </Pressable>
  );
}
