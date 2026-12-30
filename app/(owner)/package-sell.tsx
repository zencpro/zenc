import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";

import { findCustomersByName, listOwnerCustomers, ownerFindOrCreateCustomer } from "../../src/features/customers/api";
import { listPackages } from "../../src/features/packages/api";
import { PackageSellFlow } from "../../src/features/packages/PackageSellFlow";
import { useOwnerBookingChoices } from "../../src/features/packages/use-booking-choices";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function OwnerPackageSellScreen() {
  const { supabase } = useSupabaseSession();
  const { customerId } = useLocalSearchParams<{ customerId?: string }>();
  const id = typeof customerId === "string" && customerId.trim() !== "" ? customerId.trim() : undefined;
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const catalogue = useQuery({ enabled: shopId !== null, queryFn: () => listPackages(supabase, shopId ?? ""), queryKey: ["owner-packages", shopId] });
  const customers = useQuery({ enabled: shopId !== null && id !== undefined, queryFn: () => listOwnerCustomers(supabase, shopId ?? ""), queryKey: ["owner-customers", shopId] });
  const { choices, error: choicesError, isLoading: choicesLoading } = useOwnerBookingChoices();
  const found = id ? customers.data?.find((candidate) => candidate.id === id && candidate.active && !candidate.anonymizedAt) : undefined;
  const fixedCustomer = found ? { email: found.email, fullName: found.fullName, id: found.id } : undefined;

  return (
    <PackageSellFlow
      key={`${id ?? ""}-${fixedCustomer ? "fixed" : "pick"}`}
      choices={choices}
      createCustomer={async (input) => {
        const created = await ownerFindOrCreateCustomer(supabase, { ...input, shopId: shopId ?? "" });

        return { id: created.id, name: created.fullName };
      }}
      detailPath="/package-detail"
      error={shop.error ?? catalogue.error ?? choicesError ?? (id ? customers.error : null)}
      findCustomersByName={(name) => findCustomersByName(supabase, name)}
      fixedCustomer={fixedCustomer}
      loading={shop.isLoading || catalogue.isLoading || choicesLoading || (id !== undefined && customers.isLoading)}
      shopId={shopId ?? undefined}
      packages={(catalogue.data ?? []).filter((pkg) => pkg.active)}
    />
  );
}
