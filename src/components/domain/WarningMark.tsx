import { TriangleAlert } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";

// Something staff should notice and act on, in the warning tone with an icon. `action`: what to do, tappable when it leads somewhere.
export function WarningMark({ action, onAction, testID, text }: { action?: string; onAction?: () => void; testID: string; text: string }) {
  const colors = useColors();

  return (
    <View className="gap-1 rounded-xl border border-warning-500 bg-warning-400/30 px-3 py-2" testID={testID}>
      <View className="flex-row items-center gap-2">
        <TriangleAlert color={colors.ink} size={18} />
        <Text className="flex-1 text-sm font-sans-semibold text-ink">{text}</Text>
      </View>
      {action && onAction ? (
        <Pressable accessibilityRole="button" className="min-h-11 justify-center" onPress={onAction} testID={`${testID}-action`}>
          <Text className="text-sm font-sans-semibold text-ink underline">{action}</Text>
        </Pressable>
      ) : null}
      {action && !onAction ? <Text className="text-sm font-sans text-ink">{action}</Text> : null}
    </View>
  );
}
