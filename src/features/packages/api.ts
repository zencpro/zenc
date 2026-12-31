import type { SupabaseClient } from "@supabase/supabase-js";

import { toDomainError } from "../../lib/errors/domain-errors";
import type { Package, PackageAppointment, PackageItemProgress, PackageStatus, SoldPackage, SoldPackageDetail } from "./types";

type Client = Pick<SupabaseClient, "rpc">;
type Row = Record<string, unknown>;

async function call(supabase: Client, name: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toDomainError(error);

  return data as unknown;
}

const rows = (data: unknown) => (Array.isArray(data) ? data : data ? [data] : []) as Row[];

const toPackage = (row: Row): Package => ({
  active: Boolean(row.active),
  description: (row.description as string | null) ?? null,
  id: String(row.id),
  items: ((row.items as Row[] | null) ?? []).map((item) => ({ priceCents: Number(item.price_cents), quantity: Number(item.quantity), serviceId: String(item.service_id), serviceName: String(item.service_name) })),
  name: String(row.name),
  normalCents: Number(row.normal_cents),
  priceCents: Number(row.price_cents),
  validityDays: row.validity_days === null || row.validity_days === undefined ? null : Number(row.validity_days),
});

const toProgress = (item: Row): PackageItemProgress => ({
  booked: Number(item.booked), completed: Number(item.completed), itemId: String(item.item_id), quantity: Number(item.quantity), remaining: Number(item.remaining), serviceId: String(item.service_id), serviceName: String(item.service_name),
});

const toSold = (row: Row): SoldPackage => ({
  activatedAt: (row.activated_at as string | null) ?? null,
  customerId: String(row.customer_id),
  customerName: String(row.customer_name ?? ""),
  expiresOn: (row.expires_on as string | null) ?? null,
  id: String(row.id),
  items: ((row.items as Row[] | null) ?? []).map(toProgress),
  name: String(row.name),
  noShowCount: Number(row.no_show_count ?? 0),
  packageId: (row.package_id as string | null) ?? null,
  paidAt: (row.paid_at as string | null) ?? null,
  priceCents: Number(row.price_cents),
  remainingTotal: Number(row.remaining_total ?? 0),
  ...(row.shop_name ? { shopName: String(row.shop_name), shopSlug: String(row.shop_slug) } : {}),
  status: row.status as PackageStatus,
  totalUnits: Number(row.total_units ?? 0),
});

const toAppointment = (row: Row): PackageAppointment => ({
  id: String(row.id),
  priceCents: Number(row.price_cents),
  professionalId: String(row.professional_id),
  professionalName: String(row.professional_name ?? ""),
  serviceId: String(row.service_id),
  serviceName: String(row.service_name),
  startsAt: String(row.starts_at),
  status: row.status as PackageAppointment["status"],
});

export async function listPackages(supabase: Client, shopId: string): Promise<Package[]> {
  return rows(await call(supabase, "list_packages", { target_shop_id: shopId })).map(toPackage);
}

export async function listActivePackages(supabase: Client, shopId: string): Promise<Package[]> {
  return rows(await call(supabase, "list_active_packages", { p_shop_id: shopId })).map(toPackage);
}

export type SavePackageInput = {
  active: boolean;
  description: string;
  id: string | null;
  items: Array<{ quantity: number; serviceId: string }>;
  name: string;
  priceCents: number;
  shopId: string;
  validityDays: number | null;
};

export async function savePackage(supabase: Client, input: SavePackageInput): Promise<string> {
  const id = await call(supabase, "save_package", {
    target_active: input.active,
    target_description: input.description.trim() || null,
    target_items: input.items.map((item) => ({ quantity: item.quantity, service_id: item.serviceId })),
    target_name: input.name.trim(),
    target_package_id: input.id,
    target_price_cents: input.priceCents,
    target_shop_id: input.shopId,
    target_validity_days: input.validityDays,
  });

  return String(id);
}

export async function setPackageActive(supabase: Client, packageId: string, active: boolean) {
  await call(supabase, "set_package_active", { target_active: active, target_package_id: packageId });
}

export async function listCustomerPackages(supabase: Client, input: { customerId?: string; shopId: string | null; status?: PackageStatus }): Promise<SoldPackage[]> {
  return rows(await call(supabase, "list_customer_packages", { p_customer_id: input.customerId ?? null, p_shop_id: input.shopId, p_status: input.status ?? null })).map(toSold);
}

export async function getCustomerPackage(supabase: Client, id: string, asCustomer = false): Promise<SoldPackageDetail> {
  const row = (await call(supabase, "get_customer_package", { target_id: id, ...(asCustomer ? { p_as_customer: true } : {}) })) as Row;
  const sold = toSold(row);
  const appointments = ((row.appointments as Row[] | null) ?? []).map(toAppointment);

  // The detail carries the items and the appointments, so the counts of the list are derived from them.
  return {
    ...sold,
    appointments,
    ...(row.shop_timezone ? { shopTimezone: String(row.shop_timezone) } : {}),
    ...(row.locked === true ? { locked: true } : {}),
    ...(row.refusable === true ? { refusable: true } : {}),
    ...(row.shop_contact ? { shopContact: row.shop_contact as SoldPackageDetail["shopContact"] } : {}),
    noShowCount: appointments.filter((appointment) => appointment.status === "no_show").length,
    remainingTotal: sold.items.reduce((sum, item) => sum + item.remaining, 0),
    totalUnits: sold.items.reduce((sum, item) => sum + item.quantity, 0),
    validityDays: row.validity_days === null || row.validity_days === undefined ? null : Number(row.validity_days),
  };
}

export async function sellPackage(supabase: Client, input: { customerId: string; notes?: string; override?: boolean; packageId: string; professionalServiceId: string; startsAt: string }) {
  const sold = rows(await call(supabase, "sell_package", {
    target_customer_id: input.customerId,
    target_notes: input.notes?.trim() || null,
    target_package_id: input.packageId,
    target_professional_service_id: input.professionalServiceId,
    target_starts_at: input.startsAt,
    ...(input.override ? { target_override: true } : {}),
  }));

  return toSold(sold[0] ?? {});
}

// A customer requests a package: pending, with its first appointment awaiting the business's confirmation.
export async function requestPackage(supabase: Client, input: { notes?: string; packageId: string; professionalServiceId: string; startsAt: string }) {
  const requested = rows(await call(supabase, "request_package", {
    target_notes: input.notes?.trim() || null,
    target_package_id: input.packageId,
    target_professional_service_id: input.professionalServiceId,
    target_starts_at: input.startsAt,
  }));

  return toSold(requested[0] ?? {});
}

export async function bookPackageItem(supabase: Client, input: { asCustomer?: boolean; customerPackageId: string; notes?: string; override?: boolean; professionalServiceId: string; startsAt: string }) {
  await call(supabase, "book_package_item", {
    target_customer_package_id: input.customerPackageId,
    target_notes: input.notes?.trim() || null,
    target_professional_service_id: input.professionalServiceId,
    target_starts_at: input.startsAt,
    ...(input.asCustomer ? { p_as_customer: true } : {}),
    ...(input.override ? { target_override: true } : {}),
  });
}

export async function setPackagePaid(supabase: Client, customerPackageId: string, paid: boolean) {
  await call(supabase, "set_package_paid", { target_customer_package_id: customerPackageId, target_paid: paid });
}

export async function endPackage(supabase: Client, customerPackageId: string) {
  await call(supabase, "end_package", { target_customer_package_id: customerPackageId });
}
