import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { professionalFindOrCreateCustomer, searchMyCustomers } from "../../src/features/appointments/professional-booking";
import { parsePresets, presetParams } from "../../src/features/booking-type/presets";
import { findCustomersByName } from "../../src/features/customers/api";
import { getMyProfessionalProfile } from "../../src/features/professionals/api";
import { ManualRecurrenceFlow } from "../../src/features/recurrence/ManualRecurrenceFlow";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../src/providers/AppProviders";

// The professional creates a recurring plan for one of their customers (from Perfil > Planos or from Agendar): customer › plan › day › time › review (see ManualRecurrenceFlow).
export default function ProfessionalRecurrenceManualScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { from } = params as { from?: string };
  const { generation, restart } = useFreshOnFocus();
  const queryClient = useQueryClient();
  const { profile, supabase } = useSupabaseSession();
  const [term, setTerm] = useState("");
  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", profile?.userId] });
  const customers = useQuery({ queryFn: () => searchMyCustomers(supabase, term), queryKey: ["professional-customers", term] });

  return (
    <ManualRecurrenceFlow
      key={generation}
      professionals={professional.data ? [{ avatarUrl: professional.data.avatarUrl, id: professional.data.id, name: professional.data.name }] : []}
      createCustomer={async (input) => {
        const created = await professionalFindOrCreateCustomer(supabase, input);

        void queryClient.invalidateQueries({ queryKey: ["professional-customers"] });

        return { id: created.id, name: created.fullName };
      }}
      customers={(customers.data ?? []).map((customer) => ({ id: customer.id, name: customer.fullName }))}
      findCustomersByName={(name) => findCustomersByName(supabase, name)}
      onCreated={() => {
        restart();
        router.navigate({ params: { created: "1" }, pathname: "/my-profile/recurrence" });
      }}
      // A flat hidden route like the owner's (never inside the Perfil stack): from "O que agendar?" the first step goes back to it, with the free slot it came with.
      onExit={() => (from === "type" ? router.navigate({ params: presetParams({ ...parsePresets(params), customerId: null }), pathname: "/professional-book-type" } as never) : router.navigate("/my-profile/recurrence"))}
      onSearch={setTerm}
      today={formatInstantInShopTime(new Date()).localDate}
    />
  );
}
