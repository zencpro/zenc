import { useQuery } from "@tanstack/react-query";

import { useSupabaseSession } from "../../../providers/AppProviders";
import { useCurrentShop } from "../../shops/CurrentShopProvider";
import { listActivePackages, listCustomerPackages } from "../api";

// The signed-in customer's packages of every business (the database returns only their own; payment is never included).
export function useMyPackages() {
  const { session, supabase } = useSupabaseSession();

  return useQuery({ enabled: Boolean(session), queryFn: () => listCustomerPackages(supabase, { shopId: null }), queryKey: ["my-packages", "all"] });
}

// The shop's active catalogue, to request from.
export function useActivePackages() {
  const { supabase } = useSupabaseSession();
  const shopId = useCurrentShop().shop?.id ?? "";

  return useQuery({ enabled: Boolean(shopId), queryFn: () => listActivePackages(supabase, shopId), queryKey: ["active-packages", shopId] });
}
