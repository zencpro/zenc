import { usePathname, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import type { PropsWithChildren, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Platform, Text, View } from "react-native";

import { signOut } from "../auth/api";
import { LegalFooter } from "../legal/LegalLinks";
import { hasInviteEntry } from "../team/invite-entry";
import { AppBandFrame } from "../../components/domain/AppBand";
import { Wordmark } from "../../components/domain/Wordmark";
import { Button } from "../../components/ui/Button";
import { Screen } from "../../components/ui/Screen";
import { useSupabaseSession } from "../../providers/AppProviders";
import { canLeaveBusiness } from "./can-leave-business";
import { useCurrentShop } from "./CurrentShopProvider";
import { shopBaseDomain } from "./host";
import { HubLogo } from "./HubLogo";
import { toWorkPlaceState, useMyWorkPlace } from "./my-shop";
import { closedShopAction, closedShopAllows, resolveShopRoute } from "./shop-route";
import { shopUrl, withShopPath } from "./resolve-slug";
import { isWorkPath } from "./work-path";

function Message({ action, body, footer, logoLink = true, title }: { action?: { label: string; onPress: () => void; quiet?: boolean }; body: string; footer?: ReactNode; logoLink?: boolean; title: string }) {
  const { t } = useTranslation();
  const logo = logoLink && canLeaveBusiness()
    ? <HubLogo accessibilityLabel={t("hub.logoLinkLabel")} maxFontSizeMultiplier={1.3} scheme="dark" size={24} />
    : <Wordmark maxFontSizeMultiplier={1.3} scheme="dark" size={24} />;

  return (
    <Screen className="flex-1 bg-canvas" edges={["left", "right", "bottom"]}>
      <AppBandFrame center={logo} standalone />
      <View className="flex-1 items-center justify-center gap-4 p-5">
        <Text accessibilityRole="header" className="max-w-[420px] text-center text-3xl leading-[44px] font-display-bold text-ink">{title}</Text>
        <Text className="max-w-[420px] text-center text-base font-sans text-neutral-600">{body}</Text>
        {action ? <Button label={action.label} onPress={action.onPress} size={action.quiet ? "sm" : "md"} variant={action.quiet ? "outline" : "primary"} /> : null}
        {footer}
      </View>
    </Screen>
  );
}

// Decides what this host may show before any navigator renders: loading, "business not found", the bare-domain page,
// a retry, or a redirect of staff to their own shop's subdomain. Everything else is the normal app.
export function ShopGate({ children }: PropsWithChildren) {
  const { t } = useTranslation();
  const { profile, session, supabase } = useSupabaseSession();
  const { retry, shop, slug, status } = useCurrentShop();
  const pathname = usePathname();
  const router = useRouter();
  // The closed page renders BEFORE the navigator exists, so it cannot navigate itself: a tap records where to go, the navigator is
  // rendered for that one visit, and then this effect moves there (the page returns whenever the visitor is back on a blocked path).
  const [entry, setEntry] = useState<string | null>(null);
  // The staff chose to sign in: from then on the login and password recovery are reachable (see closedShopAllows).
  const [staffEntry, setStaffEntry] = useState(false);
  const mine = useMyWorkPlace();
  const staff = session !== null && (profile?.role === "owner" || profile?.role === "professional");
  const workPlaceState = toWorkPlaceState(staff, mine);
  const route = resolveShopRoute({
    canRedirect: Platform.OS === "web",
    currentSlug: slug,
    // Staff whose lookup failed or has no shop must not hang on the spinner; workPlaceError keeps them in their panel.
    mySlug: !staff ? null : workPlaceState === "loading" ? undefined : mine.data?.slug ?? null,
    role: profile?.role ?? null,
    shopReady: shop?.ready,
    signedIn: session !== null,
    status,
    workPath: isWorkPath(pathname),
    workPlaceError: workPlaceState === "error",
  });

  useEffect(() => {
    if (entry === null) return;
    if (pathname === entry) setEntry(null);
    else router.replace(entry as never);
  }, [entry, pathname, router]);

  useEffect(() => {
    if (route.kind !== "redirect") return;
    const path = route.preservePath ? withShopPath(pathname, window.location.search ?? "") : "/";
    window.location.replace(shopUrl(route.slug, shopBaseDomain(), window.location, path));
  }, [pathname, route]);

  if (route.kind === "wait" || route.kind === "redirect") {
    return <View className="flex-1 items-center justify-center bg-canvas"><ActivityIndicator /></View>;
  }
  if (route.kind === "not-found") return <Message body={t("shopGate.notFoundBody")} logoLink title={t("shopGate.notFoundTitle")} />;
  if (route.kind === "error") return <Message action={{ label: t("common.tryAgain"), onPress: retry }} body={t("shopGate.errorBody")} logoLink title={t("shopGate.errorTitle")} />;
  if (route.kind === "bare") {
    return <Message action={{ label: t("common.signOut"), onPress: () => void signOut(supabase) }} body={t("shopGate.bareBody")} logoLink={false} title={t("shopGate.bareTitle")} />;
  }

  if (route.kind === "coming-soon") {
    // The legal documents stay readable and the staff can reach the login (and password recovery) to finish the setup.
    if (closedShopAllows(pathname, staffEntry || hasInviteEntry()) || entry !== null) return <>{children}</>;

    const action = closedShopAction(session !== null);

    return (
      <Message
        action={action === "sign-out" ? { label: t("common.signOut"), onPress: () => void signOut(supabase), quiet: true } : { label: t("shopGate.staffLogin"), onPress: () => { setStaffEntry(true); setEntry("/login"); }, quiet: true }}
        body={t("shopGate.comingSoonBody", { name: shop?.name ?? "" })}
        footer={<LegalFooter onOpen={setEntry} />}
        logoLink
        title={t("shopGate.comingSoonTitle")}
      />
    );
  }

  return <>{children}</>;
}
