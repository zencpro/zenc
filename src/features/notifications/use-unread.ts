import { useQuery } from "@tanstack/react-query";

import { useSupabaseSession } from "../../providers/AppProviders";
import { useCurrentShop } from "../shops/CurrentShopProvider";
import { countUnread } from "./inbox-api";

// Polls while the app is open; coming back to the foreground refetches too (see query-focus). A customer's bell counts every business.
export function useUnreadCount() {
  const { profile, supabase } = useSupabaseSession();
  const current = useCurrentShop().shop?.id ?? "";
  const everywhere = profile?.role === "customer";
  const shopId = everywhere ? null : current;

  return useQuery({
    enabled: Boolean(profile) && (everywhere || Boolean(current)),
    queryFn: () => countUnread(supabase, shopId),
    queryKey: ["notifications-unread", profile?.userId, shopId],
    refetchInterval: 30_000,
    staleTime: 20_000,
  });
}
