import { useQueryClient } from "@tanstack/react-query";

import { useSupabaseSession } from "../../providers/AppProviders";
import { useCurrentShop } from "../shops/CurrentShopProvider";
import { ensureMyCustomer } from "./api";

// A business gets a record of the customer only when something needs one (a booking, a package or plan request), never for looking.
export function useBookAsCustomer() {
  const { supabase } = useSupabaseSession();
  const queryClient = useQueryClient();
  const shopId = useCurrentShop().shop?.id ?? "";

  return async <T>(action: (customerId: string) => Promise<T>) => {
    const customer = await ensureMyCustomer(supabase, shopId);

    void queryClient.invalidateQueries({ queryKey: ["my-customers"] });

    return action(customer.id);
  };
}
