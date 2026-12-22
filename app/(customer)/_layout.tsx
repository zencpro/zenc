import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";

import { claimMyRecords } from "../../src/features/account/api";
import { usePushRegistration } from "../../src/features/notifications/use-push-registration";
import { useHardwareBack } from "../../src/lib/navigation/use-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// A cold start or web refresh on /reschedule still gets the tabs underneath, so back has somewhere to go.
export const unstable_settings = { initialRouteName: "(tabs)" };

export default function CustomerLayout() {
  useHardwareBack();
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

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="business" />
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
