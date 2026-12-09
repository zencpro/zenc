import { useQuery, useQueryClient } from "@tanstack/react-query";

import { findCustomersByName, listOwnerCustomers, ownerFindOrCreateCustomer } from "../../src/features/customers/api";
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
  const customers = useQuery({ enabled: shopId !== null, queryFn: () => listOwnerCustomers(supabase, shopId ?? ""), queryKey: ["owner-customers-for-sale", shopId] });
  const catalogue = useQuery({ enabled: shopId !== null, queryFn: () => listPackages(supabase, shopId ?? ""), queryKey: ["owner-packages", shopId] });
  const { choices, error: choicesError, isLoading: choicesLoading } = useOwnerBookingChoices();

  return (
    <PackageSellFlow
      choices={choices}
      createCustomer={async (input) => {
        const created = await ownerFindOrCreateCustomer(supabase, { ...input, shopId: shopId ?? "" });

        void queryClient.invalidateQueries({ queryKey: ["owner-customers-for-sale"] });

        return { id: created.id, name: created.fullName };
      }}
      customers={(customers.data ?? []).filter((candidate) => candidate.active).map((candidate) => ({ email: candidate.email, fullName: candidate.fullName, id: candidate.id }))}
      detailPath="/package-detail"
      error={shop.error ?? customers.error ?? catalogue.error ?? choicesError}
      findCustomersByName={(name) => findCustomersByName(supabase, name)}
      loading={shop.isLoading || customers.isLoading || catalogue.isLoading || choicesLoading}
      packages={(catalogue.data ?? []).filter((pkg) => pkg.active)}
    />
  );
}
