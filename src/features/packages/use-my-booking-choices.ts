import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useSupabaseSession } from "../../providers/AppProviders";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../professionals/api";
import type { BookingChoice } from "./rules";

// A professional's own bookable services (a professional books only on their own calendar).
export function useMyBookingChoices() {
  const { supabase } = useSupabaseSession();
  const profile = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile"] });
  const services = useQuery({ queryFn: () => listMyProfessionalServices(supabase), queryKey: ["my-professional-services"] });
  const choices = useMemo<BookingChoice[]>(() => {
    if (!profile.data) return [];

    return (services.data ?? []).filter((service) => service.active).map((service) => ({
      durationMinutes: service.durationMinutes, professionalId: profile.data.id, professionalName: profile.data.name, professionalServiceId: service.professionalServiceId, serviceId: service.serviceId, serviceName: service.serviceName,
    }));
  }, [profile.data, services.data]);

  return { choices, error: profile.error ?? services.error, isLoading: profile.isLoading || services.isLoading };
}
