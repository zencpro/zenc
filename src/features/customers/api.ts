import type { SupabaseClient } from "@supabase/supabase-js";

import { toDomainError } from "../../lib/errors/domain-errors";
import type { Customer, CustomerInput, CustomerRow } from "./types";
import { parseCustomerInput, parseCustomerUpdateInput } from "./validation";

type CustomerSupabaseClient = Pick<SupabaseClient, "from">;

function throwIfError(error: Error | null) {
  if (error) {
    throw error;
  }
}

function throwDomainIfError(error: { code?: string; details?: string | null; message?: string } | null) {
  if (error) {
    throw toDomainError(error);
  }
}

export function toCustomer(row: CustomerRow): Customer {
  return {
    active: row.active,
    ...(row.anonymized_at === undefined ? {} : { anonymizedAt: row.anonymized_at }),
    ...(row.avatar_path ? { avatarPath: row.avatar_path } : {}),
    archivedAt: row.archived_at,
    ...(row.confirmed_at === undefined ? {} : { confirmedAt: row.confirmed_at }),
    email: row.email ?? null,
    fullName: row.full_name,
    id: row.id,
    phone: row.phone ?? null,
    shopId: row.shop_id,
    userId: row.user_id,
  };
}

export const customerColumns =
  "id, shop_id, user_id, full_name, email, phone, active, archived_at, confirmed_at, avatar_path, anonymized_at";

export async function listOwnerCustomers(
  supabase: CustomerSupabaseClient,
  shopId: string,
) {
  const { data, error } = await supabase
    .from("customers")
    .select(customerColumns)
    .eq("shop_id", shopId)
    .order("full_name", { ascending: true });
  throwIfError(error);

  return (data ?? []).map((row) => toCustomer(row as CustomerRow));
}

// The signed-in customer's own row in one shop (an account has one customer row per shop it uses).
export async function listMyCustomers(supabase: CustomerSupabaseClient, shopId: string, userId?: string) {
  let query = supabase
    .from("customers")
    .select(customerColumns)
    .eq("shop_id", shopId);
  if (userId) query = query.eq("user_id", userId);
  const { data, error } = await query.order("full_name", { ascending: true });
  throwIfError(error);

  return (data ?? []).map((row) => toCustomer(row as CustomerRow));
}

export async function createCustomer(
  supabase: CustomerSupabaseClient,
  input: CustomerInput,
) {
  const parsed = parseCustomerInput(input);
  const { data, error } = await supabase
    .from("customers")
    .insert({
      email: parsed.email,
      full_name: parsed.fullName,
      phone: parsed.phone,
      shop_id: parsed.shopId,
      user_id: parsed.userId,
    })
    .select(customerColumns)
    .maybeSingle();
  throwDomainIfError(error);

  if (!data) {
    throw new Error("Customer insert returned no row.");
  }

  return toCustomer(data as CustomerRow);
}

export async function updateCustomer(
  supabase: CustomerSupabaseClient,
  customerId: string,
  input: Omit<CustomerInput, "shopId">,
) {
  const parsed = parseCustomerUpdateInput(input);
  const { data, error } = await supabase
    .from("customers")
    .update({
      email: parsed.email,
      full_name: parsed.fullName,
      phone: parsed.phone,
      ...(Object.prototype.hasOwnProperty.call(parsed, "userId")
        ? { user_id: parsed.userId }
        : {}),
    })
    .eq("id", customerId)
    .select(customerColumns)
    .maybeSingle();
  throwDomainIfError(error);

  if (!data) {
    throw new Error("Customer update returned no row.");
  }

  return toCustomer(data as CustomerRow);
}

export async function setCustomerActive(
  supabase: CustomerSupabaseClient,
  customerId: string,
  active: boolean,
) {
  const { data, error } = await supabase
    .from("customers")
    .update({
      active,
      archived_at: active ? null : new Date().toISOString(),
    })
    .eq("id", customerId)
    .select(customerColumns)
    .maybeSingle();
  throwDomainIfError(error);

  if (!data) {
    throw new Error("Customer status update returned no row.");
  }

  return toCustomer(data as CustomerRow);
}

// `bookOnly`: in the business, but not this professional's client yet, so the record would not open for them.
export type CustomerNameMatch = { bookOnly?: boolean; fullName: string; id: string; phone: string | null };

// The customers of the caller's own shop with the same name (case, accents and spaces apart): asked before creating one without an e-mail.
export async function findCustomersByName(supabase: Pick<SupabaseClient, "rpc">, name: string): Promise<CustomerNameMatch[]> {
  const { data, error } = await supabase.rpc("find_customers_by_name", { target_name: name });
  if (error) throw toDomainError(error);

  return ((data ?? []) as Array<{ full_name: string; id: string; phone: string | null }>).map((row) => ({ fullName: row.full_name, id: row.id, phone: row.phone }));
}

// The owner's booking adds a customer on the spot: an e-mail already in the shop is that customer, a confirmed account gets linked.
export async function ownerFindOrCreateCustomer(supabase: Pick<SupabaseClient, "rpc">, input: { email: string; name: string; phone: string; shopId: string }): Promise<{ fullName: string; id: string }> {
  const { data, error } = await supabase.rpc("owner_find_or_create_customer", { target_email: input.email.trim() || null, target_name: input.name, target_phone: input.phone || null, target_shop_id: input.shopId });
  if (error) throw toDomainError(error);

  const row = (data as Array<{ full_name: string; id: string }>)[0];

  return { fullName: row.full_name, id: row.id };
}
