import { useQuery } from "@tanstack/react-query";

import { useSupabaseSession } from "../../providers/AppProviders";
import { listServiceCategories } from "./categories";

// Callers use `data ?? []`, so a failed read only means an ungrouped list.
export function useServiceCategories(shopId: string | null | undefined) {
  const { supabase } = useSupabaseSession();

  return useQuery({
    enabled: Boolean(shopId),
    queryFn: () => listServiceCategories(supabase, shopId ?? ""),
    queryKey: ["service-categories", shopId],
  });
}
