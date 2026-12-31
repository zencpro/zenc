import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { useSupabaseSession } from "../../providers/AppProviders";
import { getMyWorkPlace } from "./my-shop";

// `get_my_work_place` (security definer) replaces the old "first row of `shops`", which picked the alphabetically first business for
// every owner once a second shop existed.
export async function getOwnerShopId(supabase: Pick<SupabaseClient, "rpc">): Promise<string | null> {
  return (await getMyWorkPlace(supabase))?.shopId ?? null;
}

// The owner's shop id, from the get_my_work_place RPC. `null` data means the owner has no shop yet.
// Same query key as useMyWorkPlace (the ShopGate), so the RPC runs once and both read the same cache entry.
export function useOwnerShopId() {
  const { profile, supabase } = useSupabaseSession();

  return useQuery({ queryFn: () => getMyWorkPlace(supabase), queryKey: ["my-work-place", profile?.userId], select: (shop) => shop?.shopId ?? null, staleTime: 5 * 60_000 });
}
