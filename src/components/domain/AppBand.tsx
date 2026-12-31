import { useFocusEffect, usePathname, useRouter } from "expo-router";
import { ChevronLeft } from "lucide-react-native";
import { useCallback, useEffect } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { clearPendingBooking } from "../../features/booking/pending-booking";
import { HubSignInButton } from "../../features/hub/HubSignInButton";
import { canLeaveBusiness } from "../../features/shops/can-leave-business";
import { useOptionalCurrentShop } from "../../features/shops/CurrentShopProvider";
import { HubLogo } from "../../features/shops/HubLogo";
import { useMyWorkPlace } from "../../features/shops/my-shop";
import { useOpenHub } from "../../features/shops/use-open-hub";
import { isWorkPath } from "../../features/shops/work-path";
import { DEFAULT_COLORS } from "../../lib/design/colors";
import { useBack } from "../../lib/navigation/use-back";
import { useSupabaseSession } from "../../providers/AppProviders";
import { enterBand } from "./band-status-bar";
import { NotificationBell } from "./NotificationBell";
import { Wordmark } from "./Wordmark";

export type AppBandFrameProps = {
  center?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  /** True only outside a navigator (ShopGate): registers with band-status-bar via useEffect instead of useFocusEffect. */
  standalone?: boolean;
  testID?: string;
};

export function AppBandFrame({
  center,
  left,
  right,
  standalone = false,
  testID = "shop-hub-band",
}: AppBandFrameProps) {
  const insets = useSafeAreaInsets();
  // White icons only where the band is behind them. Expo Go on Android keeps the app below the status bar (insets.top 0): that strip is white.
  const reachesStatusBar = insets.top > 0;

  useEffect(() => (standalone && reachesStatusBar ? enterBand() : undefined), [standalone, reachesStatusBar]);

  return (
    <View style={{ backgroundColor: DEFAULT_COLORS.ink, paddingTop: insets.top, width: "100%" }} testID={testID}>
      <View className="mx-auto min-h-14 w-full max-w-[460px] flex-row items-center justify-between px-5">
        {left ?? <View className="relative z-10 h-11 w-11" />}
        <View className="absolute inset-0 z-0 items-center justify-center" pointerEvents="box-none">
          {center}
        </View>
        <View className="relative z-10 flex-row items-center">
          {right}
        </View>
      </View>
    </View>
  );
}

export type AppBandProps = {
  /** "hub" = arrow to hub (web customer/visitor only); "back" = arrow calling onBack (testID="back"); "none" = spacer. */
  left?: "hub" | "back" | "none";
  /** Required when left="back". */
  onBack?: () => void;
  /** Defaults to t("common.back"). */
  backLabel?: string;
  /** Centered ZENC logo. False on /login (0.6). */
  logo?: boolean;
  /** Force logo non-pressable even on web customer/visitor (accept-terms, setup). */
  logoLink?: boolean;
  /** Show NotificationBell when signed in. False on notifications / auth / gates. */
  bell?: boolean;
  /** Show "Entrar" when signed out. False on /book/review, /me/*, legal, invite, notifications, auth, gates. */
  signIn?: boolean;
  /** Booking steps only (R2). If provided, band "Entrar" calls onSignIn() before /login.
   *  If omitted, band "Entrar" calls clearPendingBooking() before /login (R4). */
  onSignIn?: () => void;
};

// Only mounted for signed-in staff on a customer-side band (left="hub"), so other bands never pull in useBack/useMyWorkPlace.
function StaffHubBack({ backLabel, openHub }: { backLabel?: string; openHub: () => void }) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const shopCtx = useOptionalCurrentShop();
  const mine = useMyWorkPlace();
  const back = useBack();
  const atOwnShop = Boolean(mine.data?.slug && shopCtx?.slug && mine.data.slug === shopCtx.slug);

  // Panel main tabs use TabScreen (left="hub") too, and must never show an arrow (0.3).
  if (isWorkPath(pathname)) return null;

  if (atOwnShop) {
    return (
      <Pressable
        accessibilityLabel={backLabel ?? t("common.back")}
        accessibilityRole="button"
        className="relative z-10 h-11 w-11 items-start justify-center"
        hitSlop={8}
        onPress={back}
        testID="back"
      >
        <View style={{ marginLeft: -8 }}>
          <ChevronLeft color={DEFAULT_COLORS.white} size={24} />
        </View>
      </Pressable>
    );
  }
  if (!canLeaveBusiness()) return null;

  return (
    <Pressable
      accessibilityLabel={t("hub.backToHub")}
      accessibilityRole="link"
      className="relative z-10 h-11 w-11 items-start justify-center"
      hitSlop={8}
      onPress={openHub}
      testID="hub-band-back"
    >
      <View style={{ marginLeft: -8 }}>
        <ChevronLeft color={DEFAULT_COLORS.white} size={24} />
      </View>
    </Pressable>
  );
}

export function AppBand({
  backLabel,
  bell = true,
  left = "hub",
  logo = true,
  logoLink = true,
  onBack,
  onSignIn,
  signIn = true,
}: AppBandProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const openHub = useOpenHub();
  const { profile, session } = useSupabaseSession();
  const isVisitor = !session;
  const isStaff = !isVisitor && (profile?.role === "owner" || profile?.role === "professional");
  const showHubLink = canLeaveBusiness() && (isVisitor || Boolean(profile));
  const reachesStatusBar = insets.top > 0;

  useFocusEffect(useCallback(() => (reachesStatusBar ? enterBand() : undefined), [reachesStatusBar]));

  const leftSlot = left === "back" ? (
    <Pressable
      accessibilityLabel={backLabel ?? t("common.back")}
      accessibilityRole="button"
      className="relative z-10 h-11 w-11 items-start justify-center"
      hitSlop={8}
      onPress={onBack}
      testID="back"
    >
      <View style={{ marginLeft: -8 }}>
        <ChevronLeft color={DEFAULT_COLORS.white} size={24} />
      </View>
    </Pressable>
  ) : left === "hub" && isStaff ? (
    <StaffHubBack backLabel={backLabel} openHub={openHub} />
  ) : left === "hub" && showHubLink ? (
    <Pressable
      accessibilityLabel={t("hub.backToHub")}
      accessibilityRole="link"
      className="relative z-10 h-11 w-11 items-start justify-center"
      hitSlop={8}
      onPress={openHub}
      testID="hub-band-back"
    >
      <View style={{ marginLeft: -8 }}>
        <ChevronLeft color={DEFAULT_COLORS.white} size={24} />
      </View>
    </Pressable>
  ) : undefined;

  const centerSlot = logo
    ? logoLink && showHubLink
      ? <HubLogo accessibilityLabel={t("hub.logoLinkLabel")} maxFontSizeMultiplier={1.3} scheme="dark" size={24} />
      : <Wordmark maxFontSizeMultiplier={1.3} scheme="dark" size={24} />
    : null;

  const rightSlot = isVisitor
    ? signIn
      ? (
        <HubSignInButton
          compact
          maxFontSizeMultiplier={1.3}
          onPress={() => {
            if (onSignIn) onSignIn();
            else clearPendingBooking();
            router.navigate("/login");
          }}
          testID="visitor-sign-in"
        />
      )
      : null
    : bell
      ? <NotificationBell maxFontSizeMultiplier={1.3} tone="dark" />
      : null;

  return <AppBandFrame center={centerSlot} left={leftSlot} right={rightSlot} />;
}
