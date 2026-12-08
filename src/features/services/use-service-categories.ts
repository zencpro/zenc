import { useQuery } from "@tanstack/react-query";

import { useSupabaseSession } from "../../providers/AppProviders";
import { listServiceCategories } from "./categories";

// Callers use `data ?? []`, so a failed read only means no categories. `pending` is the wait booking accepts: the first try, not the
// retries, because categories never block a booking.
export function useServiceCategories(shopId: string | null | undefined) {
  const { supabase } = useSupabaseSession();

  const query = useQuery({
    enabled: Boolean(shopId),
    queryFn: () => listServiceCategories(supabase, shopId ?? ""),
    queryKey: ["service-categories", shopId],
  });

  return { ...query, pending: query.isLoading && query.failureCount === 0 };
}
