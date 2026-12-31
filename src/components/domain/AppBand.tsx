import { useFocusEffect, useRouter } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HubSignInButton } from "../../features/hub/HubSignInButton";
import { canLeaveBusiness } from "../../features/shops/can-leave-business";
import { HubLogo } from "../../features/shops/HubLogo";
import { useOpenHub } from "../../features/shops/use-open-hub";
import { DEFAULT_COLORS } from "../../lib/design/colors";
import { useSupabaseSession } from "../../providers/AppProviders";
import { enterBand } from "./band-status-bar";
import { NotificationBell } from "./NotificationBell";
import { Wordmark } from "./Wordmark";

export type AppBandProps = { bell?: boolean };

export function AppBand({ bell = true }: AppBandProps = {}) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const openHub = useOpenHub();
  const { profile, session } = useSupabaseSession();
  const isVisitor = !session;
  const showHubLink = canLeaveBusiness() && (isVisitor || profile?.role === "customer");
  // White icons only where the band is behind them. Expo Go on Android keeps the app below the status bar (insets.top 0): that strip is white.
  const reachesStatusBar = insets.top > 0;

  useFocusEffect(useCallback(() => (reachesStatusBar ? enterBand() : undefined), [reachesStatusBar]));

  return (
    <View style={{ backgroundColor: DEFAULT_COLORS.ink, paddingTop: insets.top, width: "100%" }} testID="shop-hub-band">
      <View className="mx-auto min-h-14 w-full max-w-[460px] flex-row items-center justify-between px-5">
        {showHubLink ? (
          <Pressable accessibilityLabel={t("hub.backToHub")} accessibilityRole="link" className="relative z-10 h-11 w-11 items-start justify-center" hitSlop={8} onPress={openHub} testID="hub-band-back">
            <View style={{ marginLeft: -8 }}>
              <ChevronLeft color={DEFAULT_COLORS.white} size={24} />
            </View>
          </Pressable>
        ) : <View className="relative z-10 h-11 w-11" />}
        <View className="absolute inset-0 z-0 items-center justify-center" pointerEvents="box-none">
          {showHubLink ? <HubLogo accessibilityLabel={t("hub.logoLinkLabel")} maxFontSizeMultiplier={1.3} scheme="dark" size={24} /> : <Wordmark maxFontSizeMultiplier={1.3} scheme="dark" size={24} />}
        </View>
        <View className="relative z-10 flex-row items-center">
          {isVisitor ? <HubSignInButton compact maxFontSizeMultiplier={1.3} onPress={() => router.navigate("/login")} testID="visitor-sign-in" /> : bell ? <NotificationBell maxFontSizeMultiplier={1.3} tone="dark" /> : null}
        </View>
      </View>
    </View>
  );
}
