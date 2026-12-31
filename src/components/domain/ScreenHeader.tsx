import type { ReactNode } from "react";
import { Text, View } from "react-native";

// The size of the header's icons (an InfoHint in the `right` slot): a 44 x 44 touch box around it.
export const HEADER_ICON_SIZE = 26;

export type ScreenHeaderProps = {
  title: string;
  right?: ReactNode;
  testID?: string;
};

export function ScreenHeader({ title, right, testID }: ScreenHeaderProps) {
  return (
    <View className="flex-row items-center gap-2" testID={testID}>
      <Text accessibilityRole="header" className={`text-3xl leading-[44px] font-display-bold text-ink${right ? " flex-1" : ""}`}>
        {title}
      </Text>
      {right}
    </View>
  );
}
