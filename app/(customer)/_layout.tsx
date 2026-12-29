import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, useWindowDimensions, View } from "react-native";

import { claimMyRecords } from "../../src/features/account/api";
import { HUB_PANEL_WIDTH, isHubAccountPanel } from "../../src/features/hub/account-panel";
import { HubScreen } from "../../src/features/hub/HubScreen";
import { usePushRegistration } from "../../src/features/notifications/use-push-registration";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";
import { useHardwareBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// A cold start or web refresh on /reschedule still gets the tabs underneath, so back has somewhere to go.
export const unstable_settings = { initialRouteName: "(tabs)" };

export default function CustomerLayout() {
  useHardwareBack();
  const { t } = useTranslation();
  const router = useRouter();
  const segments = useSegments();
  const { width } = useWindowDimensions();
  const { status } = useCurrentShop();
  const { profile, supabase } = useSupabaseSession();
  const queryClient = useQueryClient();

  // No record is created here: a business gets one at the first booking, package or plan request.
  usePushRegistration(profile?.role === "customer");

  // Once per sign-in, in the background: it never holds the screens, and a failure only means the history joins next time.
  useQuery({
    enabled: profile?.role === "customer",
    queryFn: async () => {
      // Records joined: what is already on screen is read again.
      if ((await claimMyRecords(supabase)) > 0) {
        for (const key of ["my-appointments", "my-packages", "my-recurrence-requests", "my-customers", "notifications", "notifications-unread"]) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
      }

      return true;
    },
    queryKey: ["claim-my-records", profile?.userId],
    retry: false,
    staleTime: Infinity,
  });

  const stack = (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="business" />
      <Stack.Screen name="reschedule" />
      <Stack.Screen name="notifications" />
      <Stack.Screen name="me/index" />
      <Stack.Screen name="me/account" />
      <Stack.Screen name="me/security" />
      <Stack.Screen name="me/security/password" />
      <Stack.Screen name="me/settings" />
      <Stack.Screen name="me/language" />
      <Stack.Screen name="me/privacy" />
      <Stack.Screen name="me/recurrence" />
      <Stack.Screen name="me/packages" />
      <Stack.Screen name="me/package" />
      <Stack.Screen name="me/package-request" />
      <Stack.Screen name="me/package-book" />
      <Stack.Screen name="me/about" />
    </Stack>
  );

  const showPanel = isHubAccountPanel({ hasShop: status !== "no-slug", segments: segments as string[], width });

  if (showPanel) {
    return (
      <View className="flex-1">
        <HubScreen />
        <Pressable
          accessibilityLabel={t("common.close")}
          accessibilityRole="button"
          className="absolute inset-0 bg-ink/40"
          onPress={() => router.replace("/")}
          testID="hub-panel-scrim"
        />
        <View
          className="absolute bottom-0 right-0 top-0 bg-canvas shadow-lg"
          style={{ maxWidth: "100%", width: HUB_PANEL_WIDTH }}
          testID="hub-account-panel"
        >
          {stack}
        </View>
      </View>
    );
  }

  return stack;
}
