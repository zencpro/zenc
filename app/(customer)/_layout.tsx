import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Button } from "../../src/components/ui/Button";
import { claimMyRecords, ensureMyCustomer } from "../../src/features/account/api";
import { usePushRegistration } from "../../src/features/notifications/use-push-registration";
import { useHardwareBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";
import { Screen } from "../../src/components/ui/Screen";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";

// A cold start or web refresh on /reschedule still gets the tabs underneath, so back has somewhere to go.
export const unstable_settings = { initialRouteName: "(tabs)" };

export default function CustomerLayout() {
  const { t } = useTranslation();
  useHardwareBack();
  const { profile, supabase } = useSupabaseSession();
  const shopId = useCurrentShop().shop?.id ?? "";
  const bootstrap = useQuery({
    enabled: profile?.role === "customer" && Boolean(shopId),
    queryFn: () => ensureMyCustomer(supabase, shopId),
    queryKey: ["ensure-my-customer", profile?.userId, shopId],
    staleTime: Infinity,
  });

  usePushRegistration(Boolean(bootstrap.data));

  // Once per sign-in, in the background: it never holds the screens, and a failure only means the history joins next time.
  useQuery({
    enabled: profile?.role === "customer",
    queryFn: async () => {
      await claimMyRecords(supabase);

      return true;
    },
    queryKey: ["claim-my-records", profile?.userId],
    retry: false,
    staleTime: Infinity,
  });

  if (bootstrap.isError) {
    return (
      <Screen className="flex-1 bg-canvas">
        <View className="flex-1 items-center justify-center gap-4 p-5">
          <Text className="text-base font-sans text-danger-500">{t("layout.bootstrapError")}</Text>
          <Button label={t("common.tryAgain")} onPress={() => void bootstrap.refetch()} />
        </View>
      </Screen>
    );
  }

  if (!bootstrap.data) {
    return (
      <Screen className="flex-1 bg-canvas">
        <View className="items-center gap-3 p-5">
          <SkeletonBlock height={56} width={320} />
          <SkeletonBlock height={56} width={320} />
        </View>
      </Screen>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="reschedule" />
      <Stack.Screen name="notifications" />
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
}
