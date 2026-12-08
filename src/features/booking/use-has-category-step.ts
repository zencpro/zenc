import { categoryCards } from "../services/category-step";
import { useProfessionalServices } from "../services/use-professional-services";
import { useServiceCategories } from "../services/use-service-categories";

// Whether the wizard counts a Category step. Before a professional is chosen there is no list yet: any categorised service counts.
export function useHasCategoryStep(shopId: string, professionalId?: string): boolean {
  const categories = useServiceCategories(shopId);
  const services = useProfessionalServices(professionalId ?? "");

  if (!professionalId) return (categories.data ?? []).some((category) => category.serviceIds.length > 0);

  return categoryCards(services.data ?? [], (service) => service.serviceId, categories.data ?? []).length > 0;
}
