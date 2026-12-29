import type { SupabaseClient } from "@supabase/supabase-js";

import type { ShopCategoryKey } from "../directory/categories";
import type { HubService, HubShop } from "./types";

export const HUB_STALE_TIME_MS = 5 * 60_000;

type RawHubService = {
  from?: boolean;
  id: string;
  name: string;
  price_cents: number | null;
  price_on_request?: boolean;
};

type RawHubShop = {
  categories?: string[];
  city?: string | null;
  district?: string | null;
  id: string;
  name: string;
  services?: RawHubService[];
  slug: string;
  state?: string | null;
  thumb_path?: string | null;
};

function toHubService(raw: RawHubService): HubService {
  const priceOnRequest = raw.price_on_request === true;

  return {
    from: !priceOnRequest && raw.from === true,
    id: String(raw.id),
    name: String(raw.name),
    priceCents: priceOnRequest || raw.price_cents === null || raw.price_cents === undefined ? null : Number(raw.price_cents),
    priceOnRequest,
  };
}

function toHubShop(raw: RawHubShop): HubShop {
  return {
    categories: (raw.categories ?? []) as ShopCategoryKey[],
    city: raw.city ?? null,
    district: raw.district ?? null,
    id: String(raw.id),
    name: String(raw.name),
    services: (raw.services ?? []).map(toHubService),
    slug: String(raw.slug),
    state: raw.state ?? null,
    thumbPath: raw.thumb_path ?? null,
  };
}

// Always via RPC: the hub never selects from `shops` directly.
export async function listHubShops(supabase: Pick<SupabaseClient, "rpc">): Promise<HubShop[]> {
  const { data, error } = await supabase.rpc("list_hub_shops");
  if (error) throw error;

  return (Array.isArray(data) ? (data as RawHubShop[]) : []).map(toHubShop);
}

export async function listMyRecentShops(supabase: Pick<SupabaseClient, "rpc">): Promise<string[]> {
  const { data, error } = await supabase.rpc("list_my_recent_shops");
  if (error) throw error;

  return Array.isArray(data) ? data.map((value) => String(value)) : [];
}
