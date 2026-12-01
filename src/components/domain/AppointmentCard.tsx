import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { Calendar, Clock, Scissors } from "lucide-react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";
import { shadows } from "../../lib/design/shadows";
import { StatusBadge } from "./StatusBadge";
import type { AppointmentStatus } from "./StatusBadge";

export type AppointmentCardProps = {
  status: AppointmentStatus;
  serviceName: string;
  professionalName: string;
  dateLabel: string;
  timeLabel: string;
  shopName: string;
  shopAddress?: string;
  // The price (or "A combinar" / "Pacote") shown on the card; none when omitted.
  priceLabel?: string;
  onPress?: () => void;
  testID?: string;
};

export function AppointmentCard({
  status,
  serviceName,
  professionalName,
  dateLabel,
  timeLabel,
  shopName,
  shopAddress,
  priceLabel,
  onPress,
  testID,
}: AppointmentCardProps) {
  const colors = useColors();
  const cancelled = status === "cancelled";
  const { t } = useTranslation();
  const accessibilityLabel = t("appointments.cardLabel", {
    professional: professionalName,
    date: dateLabel,
    service: serviceName,
    shop: shopName,
    time: timeLabel,
  });

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      className="rounded-[20px] bg-surface p-4 gap-2"
      onPress={onPress}
      style={[shadows.level1, cancelled ? { opacity: 0.6 } : undefined]}
      testID={testID}
    >
      <View className="flex-row items-center justify-between">
        <StatusBadge status={status} />
        {priceLabel ? <Text className="text-sm font-sans-semibold text-ink" testID={testID ? `${testID}-price` : undefined}>{priceLabel}</Text> : null}
      </View>
      <View className="flex-row items-center gap-1.5">
        <Scissors color={colors.neutral[600]} size={16} />
        <Text className="text-base font-sans-semibold text-ink">
          {serviceName} · {professionalName}
        </Text>
      </View>
      <View className="flex-row items-center gap-1.5">
        <Calendar color={colors.neutral[500]} size={16} />
        <Clock color={colors.neutral[500]} size={16} />
        <Text className="text-sm font-sans text-neutral-500" style={{ fontVariant: ["tabular-nums"] }}>
          {dateLabel} · {timeLabel}
        </Text>
      </View>
      <View className="h-px bg-neutral-200" />
      <Text className="text-sm font-sans text-neutral-500">
        {shopAddress ? `${shopName} · ${shopAddress}` : shopName}
      </Text>
    </Pressable>
  );
}
