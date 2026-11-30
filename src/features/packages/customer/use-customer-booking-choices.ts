import { useQuery } from "@tanstack/react-query";

import { useSupabaseSession } from "../../../providers/AppProviders";
import { useCurrentShop } from "../../shops/CurrentShopProvider";
import type { BookingChoice } from "../rules";

type Row = {
  id: string;
  professional_id: string;
  professionals: { active: boolean; archived_at: string | null; name: string } | null;
  service_id: string;
  services: { active: boolean; name: string } | null;
};

// Who does which service in the shop the customer is booking with (active, not archived professionals and active services): the choices of a
// package booking. The package's own items decide which of them are offered.
export function useCustomerBookingChoices() {
  const { supabase } = useSupabaseSession();
  const shopId = useCurrentShop().shop?.id ?? "";

  return useQuery({
    enabled: Boolean(shopId),
    queryFn: async (): Promise<BookingChoice[]> => {
      const { data, error } = await supabase
        .from("professional_services")
        .select("id, professional_id, service_id, professionals(name, active, archived_at), services(name, active)")
        .eq("shop_id", shopId);
      if (error) throw error;

      return ((data ?? []) as unknown as Row[]).flatMap((row) =>
        row.professionals?.active && !row.professionals.archived_at && row.services?.active
          ? [{ professionalId: row.professional_id, professionalName: row.professionals.name, professionalServiceId: row.id, serviceId: row.service_id, serviceName: row.services.name }]
          : [],
      ).sort((a, b) => a.serviceName.localeCompare(b.serviceName) || a.professionalName.localeCompare(b.professionalName));
    },
    queryKey: ["customer-booking-choices", shopId],
  });
}
