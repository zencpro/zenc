import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";

import { getMyClient } from "../../src/features/clients/api";
import { listActivePackages } from "../../src/features/packages/api";
import { PackageSellFlow } from "../../src/features/packages/PackageSellFlow";
import { useMyBookingChoices } from "../../src/features/packages/use-my-booking-choices";
import { useMyShop } from "../../src/features/shops/my-shop";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// A professional sells a package to one of their clients (the client is fixed: this is reached from the client's screen).
export default function ProfessionalPackageSellScreen() {
  const { supabase } = useSupabaseSession();
  const { customerId } = useLocalSearchParams<{ customerId?: string }>();
  const shop = useMyShop();
  const shopId = shop.data?.shopId ?? null;
  const client = useQuery({ enabled: Boolean(customerId), queryFn: () => getMyClient(supabase, customerId ?? ""), queryKey: ["my-client", customerId] });
  const catalogue = useQuery({ enabled: shopId !== null, queryFn: () => listActivePackages(supabase, shopId ?? ""), queryKey: ["active-packages", shopId] });
  const { choices, error: choicesError, isLoading: choicesLoading } = useMyBookingChoices();
  const fixed = client.data ? { fullName: client.data.customer.fullName, id: customerId ?? "" } : undefined;

  return (
    <PackageSellFlow
      choices={choices}
      customers={[]}
      detailPath="/professional-package-detail"
      error={shop.error ?? client.error ?? catalogue.error ?? choicesError}
      fixedCustomer={fixed}
      loading={shop.isLoading || client.isLoading || catalogue.isLoading || choicesLoading || !fixed}
      packages={catalogue.data ?? []}
    />
  );
}
