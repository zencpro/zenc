import { useTranslation } from "react-i18next";
import { Pressable } from "react-native";

import { Wordmark } from "../../components/domain/Wordmark";
import type { WordmarkProps } from "../../components/domain/Wordmark";
import { useOpenHub } from "./use-open-hub";

export type HubLogoProps = Omit<WordmarkProps, "decorative"> & { accessibilityLabel?: string; className?: string };

// The Zenc logo as the way back to the hub. Only the logo itself is pressable, not its row.
export function HubLogo({ accessibilityLabel, className = "", ...wordmark }: HubLogoProps) {
  const { t } = useTranslation();
  const openHub = useOpenHub();

  return (
    <Pressable accessibilityLabel={accessibilityLabel ?? t("common.appName")} accessibilityRole="link" className={`min-h-[44px] justify-center ${className}`} hitSlop={8} onPress={openHub} testID="back-to-hub">
      <Wordmark {...wordmark} decorative />
    </Pressable>
  );
}
