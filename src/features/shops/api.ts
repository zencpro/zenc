import type { SupabaseClient } from "@supabase/supabase-js";

import { toDomainError } from "../../lib/errors/domain-errors";
import { addressToColumns } from "./address";
import type { ShopAddress, ShopAddressColumns } from "./address";
import type { ShopPeriod } from "./hours";

export type PublicShop = ShopAddressColumns & { bookingWindowDays: number; id: string; name: string; phone: string | null; ready: boolean; selfBooking: boolean; slug: string; whatsapp: string | null };

const PUBLIC_SHOP_COLUMNS =
  "id, name, slug, phone, whatsapp, setup_completed_at, booking_window_days, self_booking_enabled, address_cep, address_street, address_number, address_complement, address_district, address_city, address_state, address_city_ibge";

// How far ahead a business is open when it has not chosen (and while older rows or mocks carry no value).
export const DEFAULT_BOOKING_WINDOW_DAYS = 30;

// A row without the column (older mocks) counts as open: only an explicit null means "not open yet".
function toPublicShop(row: Record<string, unknown>): PublicShop {
  const { booking_window_days: windowDays, self_booking_enabled: selfBooking, setup_completed_at: completedAt, ...rest } = row;

  return {
    ...(rest as Omit<PublicShop, "bookingWindowDays" | "ready" | "selfBooking">),
    bookingWindowDays: Number(windowDays ?? DEFAULT_BOOKING_WINDOW_DAYS),
    ready: completedAt !== null,
    selfBooking: selfBooking !== false,
  };
}

export async function listPublicShops(supabase: Pick<SupabaseClient, "from">) {
  const { data, error } = await supabase.from("shops").select(PUBLIC_SHOP_COLUMNS).order("name");

  if (error) {
    throw error;
  }

  return ((data ?? []) as Record<string, unknown>[]).map(toPublicShop);
}

// `.limit(1)` and an array (not `.maybeSingle()`): one shop per slug, and the e2e mocks answer with plain arrays.
export async function getShopBySlug(supabase: Pick<SupabaseClient, "from">, slug: string): Promise<PublicShop | null> {
  const { data, error } = await supabase.from("shops").select(PUBLIC_SHOP_COLUMNS).eq("slug", slug).limit(1);

  if (error) throw error;

  const row = (data ?? [])[0] as Record<string, unknown> | undefined;

  return row ? toPublicShop(row) : null;
}

export async function listShopHours(supabase: Pick<SupabaseClient, "from">, shopId: string): Promise<ShopPeriod[]> {
  const { data, error } = await supabase
    .from("shop_hours")
    .select("weekday, start_time, end_time")
    .eq("shop_id", shopId)
    .order("weekday")
    .order("start_time");
  if (error) throw toDomainError(error);

  return (data ?? []).map((row) => ({
    end: String(row.end_time).slice(0, 5),
    start: String(row.start_time).slice(0, 5),
    weekday: Number(row.weekday),
  }));
}

export async function saveShopHours(supabase: Pick<SupabaseClient, "rpc">, periods: ShopPeriod[]) {
  const { error } = await supabase.rpc("set_shop_hours", { p_periods: periods });
  if (error) throw toDomainError(error);
}

export async function updateShopContact(
  supabase: Pick<SupabaseClient, "from">,
  shopId: string,
  input: { address: ShopAddress; bookingWindowDays?: number; phone: string; selfBooking?: boolean; whatsapp: string },
) {
  const clean = (value: string) => value.trim() || null;
  const { error } = await supabase
    .from("shops")
    .update({
      ...addressToColumns(input.address),
      ...(input.bookingWindowDays === undefined ? {} : { booking_window_days: input.bookingWindowDays }),
      phone: clean(input.phone),
      ...(input.selfBooking === undefined ? {} : { self_booking_enabled: input.selfBooking }),
      whatsapp: clean(input.whatsapp),
    })
    .eq("id", shopId);
  if (error) throw toDomainError(error);
}

// How many active appointments start after `today + days` (and that cut-off day): the warning before the owner lowers the window.
export async function countAppointmentsBeyondWindow(supabase: Pick<SupabaseClient, "rpc">, shopId: string, days: number) {
  const { data, error } = await supabase.rpc("count_appointments_beyond_window", { p_shop_id: shopId, p_window_days: days });
  if (error) throw toDomainError(error);

  const row = (Array.isArray(data) ? data[0] : data) as { cutoff: string; total: number } | undefined;

  return { count: Number(row?.total ?? 0), cutoff: String(row?.cutoff ?? "") };
}
