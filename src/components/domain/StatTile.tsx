import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { shadows } from "../../lib/design/shadows";

export type StatTileProps = {
  label: string;
  value: string;
  sublabel?: string;
  // Anything extra under the sublabel (a caption with an info button...).
  footer?: ReactNode;
  // Pinned to the top-right corner of the tile (an InfoHint with `corner`); the label leaves room for it.
  corner?: ReactNode;
  testID?: string;
};

export function StatTile({ corner, footer, label, value, sublabel, testID }: StatTileProps) {
  return (
    <View
      accessibilityLabel={sublabel ? `${label}: ${value}, ${sublabel}` : `${label}: ${value}`}
      accessible
      className="min-w-[140px] flex-1 gap-1 rounded-[20px] bg-surface p-4"
      style={shadows.level1}
      testID={testID}
    >
      <Text className={`text-sm font-sans-medium text-neutral-600${corner ? " pr-8" : ""}`}>{label}</Text>
      <Text className="text-2xl font-display-bold text-ink" style={{ fontVariant: ["tabular-nums"] }}>
        {value}
      </Text>
      {sublabel ? <Text className="text-xs font-sans text-neutral-500">{sublabel}</Text> : null}
      {footer}
      {corner}
    </View>
  );
}
