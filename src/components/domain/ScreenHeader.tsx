import { ChevronLeft } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";

// The size of the header's icons (the back chevron, an InfoHint in the `right` slot): a 44 x 44 touch box around it.
export const HEADER_ICON_SIZE = 26;

export type ScreenHeaderProps = { title: string; onBack: () => void; backLabel: string; right?: ReactNode; testID?: string };

export function ScreenHeader({ title, onBack, backLabel, right, testID }: ScreenHeaderProps) {
  const colors = useColors();
  return (
    <View className="flex-row items-center gap-2" testID={testID}>
      <Pressable
        accessibilityLabel={backLabel}
        accessibilityRole="button"
        className="min-h-[44px] min-w-[44px] items-center justify-center"
        hitSlop={8}
        onPress={onBack}
        testID="back"
      >
        <ChevronLeft color={colors.ink} size={HEADER_ICON_SIZE} />
      </Pressable>
      <Text accessibilityRole="header" className={`text-2xl font-display-bold text-ink${right ? " flex-1" : ""}`}>{title}</Text>
      {right}
    </View>
  );
}
