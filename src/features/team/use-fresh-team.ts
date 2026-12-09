import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef } from "react";

import { useUnreadCount } from "../notifications/use-unread";

const KEYS = ["shop-partners", "team-invites", "owner-professionals"];

// Equipe is a hidden tab that stays mounted, and other people change what it lists (they accept, decline or leave). So it reads again
// every time it is opened, and when a new notice arrives while it is there (the unread count is polled).
export function useFreshTeam() {
  const queryClient = useQueryClient();
  const unread = useUnreadCount().data;
  const seen = useRef(unread);
  const refresh = useCallback(() => {
    for (const key of KEYS) void queryClient.invalidateQueries({ queryKey: [key] });
  }, [queryClient]);

  useFocusEffect(refresh);
  useEffect(() => {
    const before = seen.current;
    seen.current = unread;
    if (before !== undefined && unread !== undefined && unread > before) refresh();
  }, [refresh, unread]);
}
