export type Service = {
  active: boolean;
  archivedAt: string | null;
  categoryId: string | null;
  description: string | null;
  durationMinutes: number;
  id: string;
  isStandard: boolean;
  name: string;
  // Price on request ("a combinar"): there is no price; the business agrees it with the customer at confirmation.
  priceCents: number | null;
  priceOnRequest: boolean;
  shopId: string;
};

export type ServiceInput = {
  categoryId?: string | null;
  description?: string | null;
  durationMinutes: number;
  name: string;
  priceCents: number | null;
  priceOnRequest?: boolean;
  shopId: string;
};

export type ProfessionalService = {
  active: boolean;
  archivedAt: string | null;
  professionalId: string;
  durationOverrideMinutes: number | null;
  id: string;
  priceOverrideCents: number | null;
  serviceId: string;
  shopId: string;
};

export type ProfessionalServiceInput = {
  professionalId: string;
  durationOverrideMinutes?: number | null;
  priceOverrideCents?: number | null;
  serviceId: string;
  shopId: string;
};

export type ResolvedService = {
  active: boolean;
  professionalId: string;
  professionalName: string;
  professionalServiceId: string;
  durationMinutes: number;
  priceCents: number | null;
  priceOnRequest: boolean;
  serviceId: string;
  serviceName: string;
  shopId: string;
};

export type ServiceRow = {
  active: boolean;
  archived_at: string | null;
  category_id?: string | null;
  description: string | null;
  duration_minutes: number;
  id: string;
  is_standard: boolean;
  name: string;
  price_cents: number | null;
  price_on_request?: boolean;
  shop_id: string;
};

export type ProfessionalServiceRow = {
  active: boolean;
  archived_at: string | null;
  professional_id: string;
  duration_override_minutes: number | null;
  id: string;
  price_override_cents: number | null;
  service_id: string;
  shop_id: string;
};

export type ResolvedServiceRow = {
  active: boolean;
  professional_id: string;
  professional_name: string;
  professional_service_id: string;
  duration_minutes: number;
  price_cents: number | null;
  price_on_request?: boolean;
  service_id: string;
  service_name: string;
  shop_id: string;
};
