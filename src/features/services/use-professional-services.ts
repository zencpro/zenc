import { useQuery } from "@tanstack/react-query";

import { useSupabaseSession } from "../../providers/AppProviders";
import { resolveEffectiveServiceFields } from "./resolve-effective-fields";

type Row = {
  duration_override_minutes: number | null;
  id: string;
  price_override_cents: number | null;
  service_id: string;
  services: { duration_minutes: number; name: string; price_cents: number | null; price_on_request?: boolean } | null;
};

export type ProfessionalServiceOption = {
  professionalServiceId: string;
  durationMinutes: number;
  name: string | null;
  priceCents: number | null;
  priceOnRequest: boolean;
  serviceId: string;
};

export function useProfessionalServices(professionalId: string) {
  const { supabase } = useSupabaseSession();

  return useQuery({
    enabled: Boolean(professionalId),
    queryFn: async (): Promise<ProfessionalServiceOption[]> => {
      const { data, error } = await supabase
        .from("professional_services")
        .select("id, service_id, duration_override_minutes, price_override_cents, services(name, duration_minutes, price_cents, price_on_request)")
        .eq("professional_id", professionalId)
        .order("id");
      if (error) throw error;

      return ((data ?? []) as unknown as Row[]).map((row) => ({
        ...resolveEffectiveServiceFields({
          durationMinutes: row.services?.duration_minutes ?? 0,
          durationOverrideMinutes: row.duration_override_minutes,
          priceCents: row.services?.price_cents ?? null,
          priceOnRequest: row.services?.price_on_request ?? false,
          priceOverrideCents: row.price_override_cents,
        }),
        priceOnRequest: row.services?.price_on_request ?? false,
        professionalServiceId: row.id,
        name: row.services?.name ?? null,
        serviceId: row.service_id,
      }));
    },
    queryKey: ["public-professional-services", professionalId],
  });
}
