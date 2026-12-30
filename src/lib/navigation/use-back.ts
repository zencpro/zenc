import { useGlobalSearchParams, useRouter, useSegments } from "expo-router";
import { useEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";

import { useOptionalCurrentShop } from "../../features/shops/CurrentShopProvider";
import { HISTORY_ROUTES, parentOf, routePattern } from "./parents";

const STACK_FOLDERS = new Set(["clients", "my-profile", "owner-profile"]);

export function useParentHref() {
  const segments = useSegments();
  const params = useGlobalSearchParams();
  const pattern = routePattern(segments);
  const shopCtx = useOptionalCurrentShop();
  const hasShop = shopCtx ? shopCtx.status !== "no-slug" : true;

  const href = parentOf(pattern, params, { hasShop });
  const folder = (segments as string[])[1] ?? "";
  const sameStack = STACK_FOLDERS.has(folder) && href?.split(/[/?]/)[1] === folder;

  return { group: segments[0] as string | undefined, href, pattern, sameStack };
}

// Back always goes to the screen's fixed parent, never through the history: after a notification or a tab hop the
// history is not the user's mental model. Customer screens sit in a root Stack (pop back to the parent), owner and
// professional screens are hidden tab screens (switch to the parent), auth screens replace. Inside a folder with its own Stack (clients,
// my-profile, owner-profile) `navigate` would open a second copy of the parent, so those pop back to the one already there.
export function useBack() {
  const router = useRouter();
  const { group, href, pattern, sameStack } = useParentHref();

  return () => {
    if (href) {
      if (group === "(customer)" || sameStack) router.dismissTo(href as never);
      else if (group === "(auth)") router.replace(href as never);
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
