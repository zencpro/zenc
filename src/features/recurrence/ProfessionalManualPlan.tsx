import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { professionalFindOrCreateCustomer, searchMyCustomers } from "../../features/appointments/professional-booking";
import { findCustomersByName } from "../../features/customers/api";
import { getMyProfessionalProfile } from "../../features/professionals/api";
import { ManualRecurrenceFlow } from "../../features/recurrence/ManualRecurrenceFlow";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { useFreshOnFocus } from "../../lib/navigation/use-fresh-on-focus";
import { useSupabaseSession } from "../../providers/AppProviders";

// The professional creates a recurring plan (from Perfil > Planos or from "Agendar"; each has its own route, so neither leaves the other tab's stack dirty) for one of their customers: customer › plan › day › time › review (see ManualRecurrenceFlow).
export function ProfessionalManualPlan({ onCreated, onExit }: { onCreated: () => void; onExit: () => void }) {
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
        onCreated();
      }}
      onExit={onExit}
      onSearch={setTerm}
      today={formatInstantInShopTime(new Date()).localDate}
    />
  );
}
