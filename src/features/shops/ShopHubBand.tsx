import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ChevronLeft } from "lucide-react-native";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NotificationBell } from "../../components/domain/NotificationBell";
import { Wordmark } from "../../components/domain/Wordmark";
import { isDemoEnvironment } from "../../lib/demo";
import { DEFAULT_COLORS } from "../../lib/design/colors";
import { HubSignInButton } from "../hub/HubSignInButton";
import { canLeaveBusiness } from "./can-leave-business";
import { HubLogo } from "./HubLogo";
import { useOpenHub } from "./use-open-hub";

export function ShopHubBand({ mode }: { mode: "customer" | "visitor" }) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const openHub = useOpenHub();
  const canLeave = canLeaveBusiness();
  const [focused, setFocused] = useState(false);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  // White icons only where the band is behind them. Expo Go on Android keeps the app below the status bar (all insets 0): that strip is the system's, white.
  const lightStatus = focused && insets.top > 0 && !isDemoEnvironment(process.env.EXPO_PUBLIC_APP_ENV);

  return (
    <View style={{ backgroundColor: DEFAULT_COLORS.ink, paddingTop: insets.top, width: "100%" }} testID="shop-hub-band">
      <StatusBar style={lightStatus ? "light" : "dark"} />
      <View className="mx-auto min-h-14 w-full max-w-[460px] flex-row items-center justify-between px-5">
        {canLeave ? (
          <Pressable accessibilityLabel={t("hub.backToHub")} accessibilityRole="link" className="relative z-10 h-11 w-11 items-start justify-center" hitSlop={8} onPress={openHub} testID="hub-band-back">
            <View style={{ marginLeft: -8 }}>
              <ChevronLeft color={DEFAULT_COLORS.white} size={24} />
            </View>
          </Pressable>
        ) : <View className="relative z-10 h-11 w-11" />}
        <View className="absolute inset-0 z-0 items-center justify-center" pointerEvents="box-none">
          {canLeave ? <HubLogo accessibilityLabel={t("hub.logoLinkLabel")} maxFontSizeMultiplier={1.3} scheme="dark" size={24} /> : <Wordmark maxFontSizeMultiplier={1.3} scheme="dark" size={24} />}
        </View>
        <View className="relative z-10 flex-row items-center">
          {mode === "visitor" ? <HubSignInButton compact maxFontSizeMultiplier={1.3} onPress={() => router.navigate("/login")} testID="visitor-sign-in" /> : <NotificationBell maxFontSizeMultiplier={1.3} tone="dark" />}
        </View>
      </View>
    </View>
  );
}
