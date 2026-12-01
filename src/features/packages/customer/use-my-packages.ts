import { useQuery } from "@tanstack/react-query";

import { useSupabaseSession } from "../../../providers/AppProviders";
import { useCurrentShop } from "../../shops/CurrentShopProvider";
import { listActivePackages, listCustomerPackages } from "../api";

// The signed-in customer's packages in the shop they are booking with (the database returns only their own; payment is never included).
export function useMyPackages() {
  const { supabase } = useSupabaseSession();
  const shopId = useCurrentShop().shop?.id ?? "";

  return useQuery({ enabled: Boolean(shopId), queryFn: () => listCustomerPackages(supabase, { shopId }), queryKey: ["my-packages", shopId] });
}

// The shop's active catalogue, to request from.
export function useActivePackages() {
  const { supabase } = useSupabaseSession();
  const shopId = useCurrentShop().shop?.id ?? "";

  return useQuery({ enabled: Boolean(shopId), queryFn: () => listActivePackages(supabase, shopId), queryKey: ["active-packages", shopId] });
}
