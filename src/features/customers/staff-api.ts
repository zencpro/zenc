import type { SupabaseClient } from "@supabase/supabase-js";

import { toDomainError } from "../../lib/errors/domain-errors";

type Client = Pick<SupabaseClient, "rpc">;

export type StaffCustomer = { email: string | null; fullName: string; hasAccount: boolean; id: string; phone: string | null };
// `accountName` is only ever a partial name ("Samuel N.").
export type ContactLookup =
  | { status: "invalid" | "none" }
  | { accountName: string; status: "account" }
  | { accountName: string | null; record: { hasAccount: boolean; id: string; name: string }; status: "record" }
  | { record: { hasAccount: boolean; id: string; name: string } | null; status: "limited" };

async function call(supabase: Client, name: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args);

  if (error) throw toDomainError(error);

  return data;
}

// `shopId` null: a professional, who works in one business.
export async function searchShopCustomers(supabase: Client, shopId: string | null, term: string): Promise<StaffCustomer[]> {
  const rows = (await call(supabase, "search_shop_customers", { p_shop: shopId, p_term: term })) as Array<{ email: string | null; full_name: string; has_account: boolean; id: string; phone: string | null }>;

  return (rows ?? []).map((row) => ({ email: row.email, fullName: row.full_name, hasAccount: row.has_account, id: row.id, phone: row.phone }));
}

export async function lookupContact(supabase: Client, shopId: string | null, contact: string): Promise<ContactLookup> {
  const row = (await call(supabase, "lookup_contact", { p_shop: shopId, p_term: contact })) as { account_name?: string | null; record?: { has_account: boolean; id: string; name: string }; status: ContactLookup["status"] };
  const record = row.record ? { hasAccount: row.record.has_account, id: row.record.id, name: row.record.name } : null;

  if (row.status === "account") return { accountName: row.account_name ?? "", status: "account" };
  if (row.status === "record" && record) return { accountName: row.account_name ?? null, record, status: "record" };
  if (row.status === "limited") return { record, status: "limited" };

  return { status: row.status === "invalid" ? "invalid" : "none" };
}

export async function pickZencMatch(supabase: Client, shopId: string | null, contact: string) {
  return (await call(supabase, "pick_zenc_match", { p_shop: shopId, p_term: contact })) as { id: string; name: string };
}

export async function previewRecord(supabase: Client, customerId: string) {
  const row = (await call(supabase, "preview_record", { p_customer: customerId })) as { account_name?: string | null; limited?: boolean } | null;

  return { accountName: row?.account_name ?? null, limited: row?.limited === true };
}
