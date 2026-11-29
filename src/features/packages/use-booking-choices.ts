import { useMemo } from "react";

import { useOwnerServiceCatalog } from "../services/use-owner-catalog";
import type { BookingChoice } from "./rules";

// Which professional does which service, for the owner's shop: the professional services of active professionals and active services.
export function useOwnerBookingChoices() {
  const { catalog, shopId } = useOwnerServiceCatalog();
  const choices = useMemo<BookingChoice[]>(() => {
    const data = catalog.data;

    if (!data) return [];

    return data.professionalServices
      .filter((item) => item.active)
      .map((item) => ({ professional: data.professionals.find((professional) => professional.id === item.professionalId), item, service: data.services.find((service) => service.id === item.serviceId && service.active) }))
      .flatMap(({ item, professional, service }) =>
        professional && service ? [{ professionalId: professional.id, professionalName: professional.name, professionalServiceId: item.id, serviceId: service.id, serviceName: service.name }] : [],
      );
  }, [catalog.data]);

  return { choices, isLoading: catalog.isLoading, error: catalog.error, shopId };
}
