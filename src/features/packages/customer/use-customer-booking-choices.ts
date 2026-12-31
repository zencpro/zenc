import { useQuery } from "@tanstack/react-query";

import { useSupabaseSession } from "../../../providers/AppProviders";
import { useCurrentShop } from "../../shops/CurrentShopProvider";
import { useMyWorkPlace } from "../../shops/my-shop";
import type { BookingChoice } from "../rules";

type Row = {
  active?: boolean;
  duration_override_minutes?: number | null;
  id: string;
  professional_id: string;
  professionals: { active: boolean; archived_at: string | null; name: string } | null;
  service_id: string;
  services: { active: boolean; duration_minutes?: number; name: string } | null;
};

// Who does which service in the shop the customer is booking with (active, not archived professionals and active services): the choices of a
// package booking. The package's own items decide which of them are offered.
export function useCustomerBookingChoices() {
  const { supabase } = useSupabaseSession();
  const shopId = useCurrentShop().shop?.id ?? "";
  const myProId = useMyWorkPlace().data?.professionalId ?? null;

  return useQuery({
    enabled: Boolean(shopId),
    queryFn: async (): Promise<BookingChoice[]> => {
      const { data, error } = await supabase
        .from("professional_services")
        .select("id, active, duration_override_minutes, professional_id, service_id, professionals(name, active, archived_at), services(name, active, duration_minutes)")
        .eq("shop_id", shopId)
        .eq("active", true);
      if (error) throw error;

      // Owner RLS returns inactive and archived rows too, so keep only public choices here.
      return ((data ?? []) as unknown as Row[]).flatMap((row) => {
        if (row.active === false || !row.professionals?.active || row.professionals.archived_at || !row.services?.active) return [];
        const durationMinutes = row.duration_override_minutes ?? row.services.duration_minutes;

        return [{
          ...(durationMinutes !== undefined ? { durationMinutes } : {}),
          professionalId: row.professional_id,
          professionalName: row.professionals.name,
          professionalServiceId: row.id,
          serviceId: row.service_id,
          serviceName: row.services.name,
        }];
      }).sort((a, b) => a.serviceName.localeCompare(b.serviceName) || a.professionalName.localeCompare(b.professionalName));
    },
    queryKey: ["customer-booking-choices", shopId],
    select: (items) => (myProId ? items.filter((item) => item.professionalId !== myProId) : items),
  });
}
