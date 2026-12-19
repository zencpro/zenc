import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useSupabaseSession } from "../../providers/AppProviders";
import { fullContact } from "./contact";
import { lookupContact } from "./staff-api";

// Waits for typing to stop, so that a term being written is not asked about.
export function useSettled<T>(value: T, delayMs: number) {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);

    return () => clearTimeout(timer);
  }, [delayMs, value]);

  return settled;
}

// Looks a whole phone or e-mail up, once per value. `shopId` null: a professional; undefined: not known yet.
export function useContactLookup(shopId: string | null | undefined, typed: string) {
  const { supabase } = useSupabaseSession();
  const contact = fullContact(useSettled(typed, 600));
  const query = useQuery({
    enabled: shopId !== undefined && contact !== null,
    queryFn: () => lookupContact(supabase, shopId ?? null, contact ?? ""),
    queryKey: ["zenc-lookup", shopId, contact],
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  // Only an answer for what is on screen now.
  const current = contact !== null && contact === fullContact(typed);

  return { contact: current ? contact : null, lookup: current ? query.data : undefined };
}
