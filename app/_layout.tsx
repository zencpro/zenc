import "../global.css";

import { DefaultTheme, Stack, ThemeProvider, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import {
  Oswald_500Medium,
  Oswald_600SemiBold,
  Oswald_700Bold,
} from "@expo-google-fonts/oswald";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from "@expo-google-fonts/inter";
import { useEffect, useMemo } from "react";
import { ActivityIndicator, Platform, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { resolveAuthRedirect } from "../src/features/auth/session";
import { hasPendingBooking, readPendingBookingHref } from "../src/features/booking/pending-booking";
import { useBusinessAgreementDue, useSetupPending } from "../src/features/setup/use-setup-pending";
import { usePendingLegal } from "../src/features/legal/use-pending-legal";
import { clearInviteEntry, hasInviteEntry } from "../src/features/team/invite-entry";
import { CurrentShopProvider, useCurrentShop } from "../src/features/shops/CurrentShopProvider";
import { toWorkPlaceState, useMyWorkPlace } from "../src/features/shops/my-shop";
import { useAtOwnShop } from "../src/features/shops/use-at-own-shop";
import { NotificationsPromptGate } from "../src/features/notifications/NotificationsPromptGate";
import { ShopGate } from "../src/features/shops/ShopGate";
import { ShopThemeProvider } from "../src/features/shops/ShopThemeProvider";
import { isWorkPath } from "../src/features/shops/work-path";
import { routePattern } from "../src/lib/navigation/parents";
import { useBandStatusLight } from "../src/components/domain/band-status-bar";
import { DemoFrame } from "../src/components/domain/DemoBanner";
import { ToastHost } from "../src/components/domain/ToastHost";
import { useColors } from "../src/lib/design/theme/ThemeProvider";
import { initMonitoring, withMonitoring } from "../src/lib/monitoring/sentry";
import { AppProviders } from "../src/providers/AppProviders";
import { useSupabaseSession } from "../src/providers/AppProviders";

export function RootNavigator() {
  const router = useRouter();
  const colors = useColors();
  // The navigators paint their own scene background from this theme; the default grey showed between pages.
  const navigationTheme = useMemo(
    () => ({ ...DefaultTheme, colors: { ...DefaultTheme.colors, background: colors.canvas } }),
    [colors.canvas],
  );
  const segments = useSegments();
  const { isLoading, profile, session, sessionEnded } = useSupabaseSession();
  const { shop, status: shopStatus } = useCurrentShop();
  const role = profile?.role ?? null;
  const mine = useMyWorkPlace();
  const staff = session !== null && (role === "owner" || role === "professional");
  const workPlaceState = toWorkPlaceState(staff, mine);
  const atOwnShop = useAtOwnShop();
  const setupPending = useSetupPending();
  // An owner accepts the business agreement only at their own open business (D1); terms and privacy are asked everywhere.
  const legal = usePendingLegal(useBusinessAgreementDue());
  const pendingLegal = legal.pending.length > 0;
  const [fontsLoaded] = useFonts({
    Oswald_500Medium,
    Oswald_600SemiBold,
    Oswald_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const waitingForShop = shopStatus === "loading" && hasPendingBooking();
  const waitingForWorkPlace = staff && workPlaceState === "loading";
  const redirectingToWorkShop =
    Platform.OS === "web" &&
    staff &&
    workPlaceState === "ready" &&
    Boolean(mine.data?.slug) &&
    !atOwnShop &&
    isWorkPath(routePattern(segments as string[]));
  const redirect = useMemo(
    () =>
      resolveAuthRedirect({
        hasShop: shopStatus !== "no-slug",
        inviteEntry: hasInviteEntry(),
        isOwnShop: atOwnShop,
        ownerSetupPending: setupPending,
        // Read before the profile loads too: right after login it is not there yet.
        pendingBookingHref:
          // Only on the business's own address: the bare one has no business to book at.
          shopStatus === "ready" && shop ? readPendingBookingHref(Date.now(), shop.id) : null,
        pendingLegal,
        profileRole: role,
        segments,
        session,
        sessionEnded,
        workPlaceError: workPlaceState === "error",
      }),
    [atOwnShop, pendingLegal, role, segments, session, sessionEnded, setupPending, shop, shopStatus, workPlaceState],
  );

  // Back on the invite screen: the intention is spent.
  useEffect(() => {
    if (session && (segments as string[])[0] === "invite") clearInviteEntry();
  }, [segments, session]);

  useEffect(() => {
    // While the consents are loading `pending` is empty: redirecting then would bounce a blocked user off /accept-terms.
    // While the shop is loading with a pending booking, wait so pending.shopId is checked against the loaded shop.
    // While the work place is loading for staff, wait so own-shop checks do not bounce them off the panel.
    // While ShopGate redirects staff from a work path at another address to their own address, do not race to "/".
    if (!isLoading && !legal.isLoading && !waitingForShop && !waitingForWorkPlace && !redirectingToWorkShop && redirect) {
      router.replace(redirect as never);
    }
  }, [isLoading, legal.isLoading, redirect, redirectingToWorkShop, router, waitingForShop, waitingForWorkPlace]);

  if (isLoading || legal.isLoading || !fontsLoaded) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <ThemeProvider value={navigationTheme}>
      {/* After the loading screen on purpose: the exported HTML stops there, and a box around it breaks the hydration. */}
      <ToastHost>
        <ShopGate>
          <NotificationsPromptGate />
          <Stack screenOptions={{ headerShown: false }} />
        </ShopGate>
      </ToastHost>
    </ThemeProvider>
  );
}

initMonitoring();
if (typeof window !== "undefined") (window as Window & { __zencBooted?: boolean }).__zencBooted = true;

function AppStatusBar() {
  return <StatusBar style={useBandStatusLight() ? "light" : "dark"} />;
}

function RootLayout() {
  return (
    // Native gestures (MonthCalendar's swipe) need this root; JS responders are cancelled inside the Android pager.
    <GestureHandlerRootView style={styles.root}>
      <AppStatusBar />
      <AppProviders>
        <CurrentShopProvider>
          <ShopThemeProvider>
            <DemoFrame>
              <RootNavigator />
            </DemoFrame>
          </ShopThemeProvider>
        </CurrentShopProvider>
      </AppProviders>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  loadingScreen: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
});

export default withMonitoring(RootLayout);
