import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { NotificationBell } from "./NotificationBell";

// Top strip + title. Left and centre of the strip are reserved unless `left` is passed; the bell stays at the right unless `right` replaces it.
export function ScreenTopBar({ left, right, title }: { left?: ReactNode; right?: ReactNode; title: string }) {
  return (
    <View className="w-full max-w-[420px]">
      <View className="h-11 flex-row items-center justify-between">
        {left ?? <View className="w-11" />}
        <View className="flex-1" />
        {right ?? <NotificationBell />}
      </View>
      <Text accessibilityRole="header" className="text-3xl leading-[44px] font-display-bold text-ink">{title}</Text>
    </View>
  );
}
