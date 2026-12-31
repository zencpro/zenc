import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { useSupabaseSession } from "../../providers/AppProviders";

export type WorkRole = "owner" | "partner" | "professional";
// `professionalId`: who the person is on the list of professionals, also an owner who serves; null when they do not serve.
export type MyWorkPlace = { professionalId: string | null; role: WorkRole; shopId: string; shopName: string; slug: string };
export type MyShop = MyWorkPlace;
export type WorkPlaceState = "none" | "loading" | "ready" | "error";

// Where the caller works, if anywhere. `shops.owner_user_id` and `professionals.user_id` are not readable by clients, so this goes through
// the security definer RPC get_my_work_place (migration 0125).
export async function getMyWorkPlace(supabase: Pick<SupabaseClient, "rpc">): Promise<MyWorkPlace | null> {
  const { data, error } = await supabase.rpc("get_my_work_place");

  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as { professional_id: string | null; role: WorkRole; shop_id: string; shop_name: string; slug: string } | null | undefined;

  return row ? { professionalId: row.professional_id, role: row.role, shopId: row.shop_id, shopName: row.shop_name, slug: row.slug } : null;
}

// No retries, and a screen that opens does not ask again after a failure (coming back to the app or to the internet does): a failed lookup
// must not hold anybody behind a spinner. `toWorkPlaceState` tells it from "works nowhere".
export function useMyWorkPlace() {
  const { profile, supabase } = useSupabaseSession();
  const staff = profile?.role === "owner" || profile?.role === "professional";

  return useQuery({ enabled: staff, queryFn: () => getMyWorkPlace(supabase), queryKey: ["my-work-place", profile?.userId], retry: false, retryOnMount: false, staleTime: 5 * 60_000 });
}

export function toWorkPlaceState(staff: boolean, query: { data?: MyWorkPlace | null; errorUpdateCount?: number; isError: boolean }): WorkPlaceState {
  if (!staff) return "none";
  if (query.data !== undefined) return query.data ? "ready" : "none";

  // Asked again after a failure it is "pending" once more, but the person is already in: still "error".
  return query.isError || (query.errorUpdateCount ?? 0) > 0 ? "error" : "loading";
}

export const getMyShop = getMyWorkPlace;
export const useMyShop = useMyWorkPlace;
