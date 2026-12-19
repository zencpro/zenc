import { useQuery, useQueryClient } from "@tanstack/react-query";

import { findCustomersByName, ownerFindOrCreateCustomer } from "../../src/features/customers/api";
import { listPackages } from "../../src/features/packages/api";
import { PackageSellFlow } from "../../src/features/packages/PackageSellFlow";
import { useOwnerBookingChoices } from "../../src/features/packages/use-booking-choices";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function OwnerPackageSellScreen() {
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const queryClient = useQueryClient();
  const shopId = shop.data ?? null;
  const catalogue = useQuery({ enabled: shopId !== null, queryFn: () => listPackages(supabase, shopId ?? ""), queryKey: ["owner-packages", shopId] });
  const { choices, error: choicesError, isLoading: choicesLoading } = useOwnerBookingChoices();

  return (
    <PackageSellFlow
      choices={choices}
      createCustomer={async (input) => {
        const created = await ownerFindOrCreateCustomer(supabase, { ...input, shopId: shopId ?? "" });

        return { id: created.id, name: created.fullName };
      }}
      detailPath="/package-detail"
      error={shop.error ?? catalogue.error ?? choicesError}
      findCustomersByName={(name) => findCustomersByName(supabase, name)}
      loading={shop.isLoading || catalogue.isLoading || choicesLoading}
      shopId={shopId ?? undefined}
      packages={(catalogue.data ?? []).filter((pkg) => pkg.active)}
    />
  );
}
