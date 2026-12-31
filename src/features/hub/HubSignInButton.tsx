import { useTranslation } from "react-i18next";
import { Pressable, Text } from "react-native";

export type HubSignInButtonProps = { compact?: boolean; onPress: () => void; testID: string };

export function HubSignInButton({ compact = false, onPress, testID }: HubSignInButtonProps) {
  const { t } = useTranslation();

  return (
    <Pressable
      accessibilityLabel={t("visitor.signIn")}
      accessibilityRole="button"
      className={`h-button-height-sm min-w-[44px] items-center justify-center rounded-full border border-white/40 ${compact ? "px-4" : "px-6"}`}
      onPress={onPress}
      testID={testID}
    >
      <Text className={`font-sans-semibold text-white ${compact ? "text-sm" : "text-base"}`} numberOfLines={compact ? 1 : undefined}>
        {t("visitor.signIn")}
      </Text>
    </Pressable>
  );
}
