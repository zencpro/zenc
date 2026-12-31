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
  const [focused, setFocused] = useState(true);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  const lightStatus = focused && !isDemoEnvironment(process.env.EXPO_PUBLIC_APP_ENV);

  return (
    <View style={{ backgroundColor: DEFAULT_COLORS.ink, paddingTop: insets.top, width: "100%" }} testID="shop-hub-band">
      <StatusBar style={lightStatus ? "light" : "dark"} />
      <View className="mx-auto h-14 w-full max-w-[460px] flex-row items-center justify-between px-5">
        {canLeave ? (
          <Pressable accessibilityLabel={t("hub.backToHub")} accessibilityRole="link" className="h-11 w-11 items-start justify-center" hitSlop={8} onPress={openHub} testID="hub-band-back">
            <ChevronLeft color={DEFAULT_COLORS.white} size={24} />
          </Pressable>
        ) : <View className="h-11 w-11" />}
        <View className="flex-row items-center">
          {mode === "visitor" ? <HubSignInButton compact onPress={() => router.push("/login")} testID="visitor-sign-in" /> : <NotificationBell tone="dark" />}
        </View>
        <View className="absolute inset-0 items-center justify-center" pointerEvents="box-none">
          {canLeave ? <HubLogo accessibilityLabel={t("hub.logoLinkLabel")} scheme="dark" size={24} /> : <Wordmark scheme="dark" size={24} />}
        </View>
      </View>
    </View>
  );
}
