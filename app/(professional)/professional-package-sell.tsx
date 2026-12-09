import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { professionalFindOrCreateCustomer, searchMyCustomers } from "../../src/features/appointments/professional-booking";
import { parsePresets } from "../../src/features/booking-type/presets";
import { findCustomersByName } from "../../src/features/customers/api";
import { getMyClient } from "../../src/features/clients/api";
import { listActivePackages } from "../../src/features/packages/api";
import { PackageSellFlow } from "../../src/features/packages/PackageSellFlow";
import { useMyBookingChoices } from "../../src/features/packages/use-my-booking-choices";
import { useMyShop } from "../../src/features/shops/my-shop";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// A professional sells a package: to one of their clients (reached from the client's screen, the customer is fixed) or from "Agendar" (the customer
// is chosen first, found with the server-side search). A tapped free slot (`startsAt`/`until`) is where the first item is booked.
export default function ProfessionalPackageSellScreen() {
  const { supabase } = useSupabaseSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const presets = parsePresets(useLocalSearchParams());
  const customerId = presets.customerId ?? "";
  const [term, setTerm] = useState("");
  const shop = useMyShop();
  const shopId = shop.data?.shopId ?? null;
  const client = useQuery({ enabled: customerId !== "", queryFn: () => getMyClient(supabase, customerId), queryKey: ["my-client", customerId] });
  const found = useQuery({ enabled: customerId === "", queryFn: () => searchMyCustomers(supabase, term), queryKey: ["professional-customers", term] });
  const catalogue = useQuery({ enabled: shopId !== null, queryFn: () => listActivePackages(supabase, shopId ?? ""), queryKey: ["active-packages", shopId] });
  const { choices, error: choicesError, isLoading: choicesLoading } = useMyBookingChoices();
  const fixed = client.data ? { fullName: client.data.customer.fullName, id: customerId } : undefined;

  return (
    <PackageSellFlow
      choices={choices}
      createCustomer={async (input) => {
        const created = await professionalFindOrCreateCustomer(supabase, input);

        void queryClient.invalidateQueries({ queryKey: ["professional-customers"] });

        return { id: created.id, name: created.fullName };
      }}
      customers={(found.data ?? []).map((customer) => ({ email: customer.email, fullName: customer.fullName, id: customer.id }))}
      detailPath="/professional-package-detail"
      error={shop.error ?? client.error ?? found.error ?? catalogue.error ?? choicesError}
      fixedCustomer={fixed}
      findCustomersByName={(name) => findCustomersByName(supabase, name)}
      loading={shop.isLoading || client.isLoading || catalogue.isLoading || choicesLoading || (customerId !== "" && !fixed)}
      onChooseAnotherTime={() => router.navigate("/my-agenda")}
      onSearch={customerId === "" ? setTerm : undefined}
      packages={catalogue.data ?? []}
      preset={presets.startsAt ? { startsAt: presets.startsAt, until: presets.until } : undefined}
    />
  );
}
