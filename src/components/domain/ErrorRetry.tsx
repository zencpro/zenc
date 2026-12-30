import { TriangleAlert } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { useColors } from "../../lib/design/theme/ThemeProvider";
import { Button } from "../ui/Button";

export type ErrorRetryProps = { message: string; onRetry: () => void; testID?: string };

// What every screen shows when something did not load: what failed, and the way to ask again. A card of its own, so it is not missed above old data.
export function ErrorRetry({ message, onRetry, testID }: ErrorRetryProps) {
  const colors = useColors();
  const { t } = useTranslation();

  return (
    <View accessibilityLiveRegion="polite" accessibilityRole="alert" className="w-full gap-4 rounded-[20px] border border-danger-500 bg-danger-50 p-4" testID={testID}>
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-full bg-surface">
          <TriangleAlert color={colors.danger[500]} size={24} />
        </View>
        <Text className="flex-1 text-base font-sans-semibold text-ink">{message}</Text>
      </View>
      <Button label={t("common.tryAgain")} onPress={onRetry} variant="dark" />
    </View>
  );
}
