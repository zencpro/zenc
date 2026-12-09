import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";

import { listOwnerProfessionals } from "../../src/features/professionals/api";
import type { OwnerProfessional } from "../../src/features/professionals/types";
import { findCustomersByName, listOwnerCustomers, ownerFindOrCreateCustomer } from "../../src/features/customers/api";
import { ManualRecurrenceFlow } from "../../src/features/recurrence/ManualRecurrenceFlow";
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// The owner creates a recurring plan for a customer: customer › plan › professional › day › time › review (see ManualRecurrenceFlow).
export default function OwnerRecurrenceManualScreen() {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  // Hidden tab: the flow starts over each time the screen is focused again and after a plan is created.
  const { generation, restart } = useFreshOnFocus();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  const shop = useOwnerShopId();
  const shopId = shop.data ?? null;
  const customers = useQuery({ enabled: shopId !== null, queryFn: () => listOwnerCustomers(supabase, shopId ?? ""), queryKey: ["owner-manual-customers", shopId] });
  const professionals = useQuery({ enabled: shopId !== null, queryFn: () => listOwnerProfessionals(supabase, shopId ?? ""), queryKey: ["owner-manual-professionals", shopId] });

  return (
    <ManualRecurrenceFlow
      key={generation}
      professionals={(professionals.data ?? []).filter((professional: OwnerProfessional) => professional.active).map((professional: OwnerProfessional) => ({ avatarUrl: professional.avatarUrl ?? null, id: professional.id, name: professional.name }))}
      createCustomer={async (input) => {
        const created = await ownerFindOrCreateCustomer(supabase, { ...input, shopId: shopId ?? "" });

        void queryClient.invalidateQueries({ queryKey: ["owner-manual-customers"] });

        return { id: created.id, name: created.fullName };
      }}
      customers={(customers.data ?? []).filter((customer) => customer.active).map((customer) => ({ id: customer.id, name: customer.fullName }))}
      findCustomersByName={(name) => findCustomersByName(supabase, name)}
      onCreated={() => {
        restart();
        router.navigate({ params: { created: "1" }, pathname: "/monthly-customers" });
      }}
      onExit={() => router.navigate(from === "type" ? "/book-type" : "/monthly-customers")}
      today={formatInstantInShopTime(new Date()).localDate}
    />
  );
}
