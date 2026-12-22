import { Pressable, Text, View } from "react-native";
import { MapPin, Star } from "lucide-react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";
import { Avatar } from "./Avatar";

export type ProfessionalCardProps = {
  name: string;
  avatarUrl?: string | null;
  specialty?: string;
  rating?: number;
  distanceKm?: number;
  selected?: boolean;
  onPress?: () => void;
  testID?: string;
};

export function ProfessionalCard({
  name,
  avatarUrl,
  specialty,
  rating,
  distanceKm,
  selected = false,
  onPress,
  testID,
}: ProfessionalCardProps) {
  const colors = useColors();
  const cardClass = `flex-row items-center gap-3 rounded-[20px] border p-4 bg-surface ${selected ? "border-[1.5px] border-primary-400 bg-primary-50" : "border-neutral-200"}`;
  const content = (
    <>
      <Avatar name={name} size={56} uri={avatarUrl} />
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center justify-between">
          <Text className="text-lg font-display-semibold text-ink">{name}</Text>
          {rating !== undefined ? (
            <View className="flex-row items-center gap-1">
              <Star color={colors.warning[400]} fill={colors.warning[400]} size={14} />
              <Text
                className="text-sm font-sans-semibold text-ink"
                style={{ fontVariant: ["tabular-nums"] }}
              >
                {rating}
              </Text>
            </View>
          ) : null}
        </View>
        {specialty ? <Text className="text-sm font-sans text-neutral-500">{specialty}</Text> : null}
        {distanceKm !== undefined ? (
          <View className="flex-row items-center gap-1">
            <MapPin color={colors.neutral[500]} size={14} />
            <Text className="text-sm font-sans text-neutral-500">{distanceKm} km</Text>
          </View>
        ) : null}
      </View>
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
