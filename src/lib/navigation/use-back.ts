import { useGlobalSearchParams, useRouter, useSegments } from "expo-router";
import { useEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";

import { useOptionalCurrentShop } from "../../features/shops/CurrentShopProvider";
import { useAtOwnShop } from "../../features/shops/use-at-own-shop";
import { useSupabaseSession } from "../../providers/AppProviders";
import { HISTORY_ROUTES, parentOf, routePattern } from "./parents";

const STACK_FOLDERS = new Set(["clients", "my-profile", "owner-profile"]);

// Panel tab that owns the back button when signed-in staff browse their own business's customer side.
function useOwnCustomerPanel(): "/settings" | "/my-profile" | null {
  const segments = useSegments();
  const { profile } = useSupabaseSession();
  const atOwnShop = useAtOwnShop();

  if (segments[0] !== "(customer)" || !atOwnShop) return null;
  if (profile?.role === "owner") return "/settings";
  if (profile?.role === "professional") return "/my-profile";

  return null;
}

export function useParentHref() {
  const segments = useSegments();
  const params = useGlobalSearchParams();
  const pattern = routePattern(segments);
  const shopCtx = useOptionalCurrentShop();
  const ownPanel = useOwnCustomerPanel();
  const hasShop = shopCtx ? shopCtx.status !== "no-slug" : true;

  const href = parentOf(pattern, params, { hasShop, ownPanel });
  const folder = (segments as string[])[1] ?? "";
  const sameStack = STACK_FOLDERS.has(folder) && href?.split(/[/?]/)[1] === folder;

  // The first step of a booking goes to the home tab: a tab is switched to, never popped to.
  const otherTab = (segments as string[])[1] === "(tabs)" && href === "/home";

  return { group: segments[0] as string | undefined, href, otherTab, ownPanel, pattern, sameStack };
}

// Back always goes to the screen's fixed parent, never through the history: after a notification or a tab hop the
// history is not the user's mental model. Customer and auth screens pop back to the parent already in the stack (so
// only one login stays in history), owner and professional screens are hidden tab screens (switch to the parent). Inside
// a folder with its own Stack (clients, my-profile, owner-profile) `navigate` would open a second copy of the parent,
// so those pop back to the one already there.
export function useBack() {
  const router = useRouter();
  const { group, href, otherTab, ownPanel, pattern, sameStack } = useParentHref();

  return () => {
    if (href) {
      const leavingCustomerToPanel = Boolean(ownPanel) && group === "(customer)" && href === ownPanel;

      if ((group === "(customer)" && !leavingCustomerToPanel && !otherTab) || group === "(auth)" || sameStack) router.dismissTo(href as never);
      else router.navigate(href as never);

      return;
    }
    if (HISTORY_ROUTES.has(pattern) && router.canGoBack()) router.back();
    else router.replace("/");
  };
}

// Android's hardware/gesture back follows the same parent map; roots keep the default (leave the app).
// It subscribes ONCE and reads the route in front through a ref. Handlers answer last-registered-first, and a flow's own step handler (useStepBack)
// must always be asked before this one: re-subscribing on every route change put this one last, so a screen opened for the first time (its handler
// registered in the same render as the route change) lost to it and Back skipped the step.
export function useHardwareBack() {
  const back = useBack();
  const { href } = useParentHref();
  const latest = useRef({ back, href });

  latest.current = { back, href };
  useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!latest.current.href) return false;
      latest.current.back();

      return true;
    });

    return () => subscription.remove();
  }, []);
}
