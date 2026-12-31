import type { SupabaseClient } from "@supabase/supabase-js";

import { resolveEffectiveServiceFields } from "./resolve-effective-fields";

type OfferingRow = {
  active?: boolean;
  duration_override_minutes: number | null;
  id: string;
  price_override_cents: number | null;
  professional_id: string;
  professionals?: { active?: boolean; archived_at?: string | null } | null;
  service_id: string;
  services: { active?: boolean; duration_minutes: number; name: string; price_cents: number | null; price_on_request?: boolean } | null;
};

export type ServiceOffering = {
  durationMinutes: number;
  priceCents: number | null;
  priceOnRequest: boolean;
  professionalId: string;
  professionalServiceId: string;
  serviceId: string;
  serviceName: string | null;
};

export type ServicePriceSummary =
  | { kind: "on_request"; priceCents: null }
  | { kind: "fixed"; priceCents: number }
  | { kind: "from"; priceCents: number };

export async function listShopServiceOfferings(supabase: Pick<SupabaseClient, "from">, shopId: string): Promise<ServiceOffering[]> {
  const { data, error } = await supabase
    .from("professional_services")
    .select("id, active, professional_id, service_id, duration_override_minutes, price_override_cents, professionals(active, archived_at), services(name, duration_minutes, price_cents, price_on_request, active)")
    .eq("shop_id", shopId)
    .eq("active", true)
    .order("id");
  if (error) throw error;

  // Owner RLS returns inactive and archived rows too, so keep only public offerings here.
  return ((data ?? []) as unknown as OfferingRow[])
    .filter((row) => row.active !== false && row.professionals?.active === true && !row.professionals.archived_at && row.services?.active === true)
    .map((row) => ({
    ...resolveEffectiveServiceFields({
      durationMinutes: row.services?.duration_minutes ?? 0,
      durationOverrideMinutes: row.duration_override_minutes,
      priceCents: row.services?.price_cents ?? null,
      priceOnRequest: row.services?.price_on_request ?? false,
      priceOverrideCents: row.price_override_cents,
    }),
    priceOnRequest: row.services?.price_on_request ?? false,
    professionalId: row.professional_id,
    professionalServiceId: row.id,
    serviceId: row.service_id,
    serviceName: row.services?.name ?? null,
  }));
}

export function summarizeServicePrice(
  service: { priceCents: number | null; priceOnRequest: boolean },
  offerings: Array<{ priceCents: number | null; priceOnRequest: boolean }>,
): ServicePriceSummary {
  if (service.priceOnRequest) return { kind: "on_request", priceCents: null };
  const source = offerings.length > 0 ? offerings : [service];
  const prices = [...new Set(source.filter((item) => !item.priceOnRequest && item.priceCents !== null).map((item) => item.priceCents as number))];

  if (prices.length === 0) return { kind: "on_request", priceCents: null };
  if (prices.length === 1) return { kind: "fixed", priceCents: prices[0] };

  return { kind: "from", priceCents: Math.min(...prices) };
}
