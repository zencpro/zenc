import { useQuery } from "@tanstack/react-query";
import { usePathname } from "expo-router";

import { useSupabaseSession } from "../../providers/AppProviders";
import { useCurrentShop } from "../shops/CurrentShopProvider";
import { countUnread } from "./inbox-api";
import { routeAudience } from "./inbox-route";

// Polls while the app is open; coming back to the foreground refetches too (see query-focus).
// Work counts the current business's work notices (plus unscoped ones); personal counts every business.
export function useUnreadCount() {
  const pathname = usePathname();
  const { profile, supabase } = useSupabaseSession();
  const current = useCurrentShop().shop?.id ?? "";
  const audience = routeAudience(pathname);
  const shopId = audience === "work" ? current : null;

  return useQuery({
    enabled: Boolean(profile) && (audience === "personal" || Boolean(current)),
    queryFn: () => countUnread(supabase, shopId, audience),
    queryKey: ["notifications-unread", profile?.userId, audience, shopId],
    refetchInterval: 30_000,
    staleTime: 20_000,
  });
}
