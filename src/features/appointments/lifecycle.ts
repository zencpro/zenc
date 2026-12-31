import type { SupabaseClient } from "@supabase/supabase-js";

import { DomainError, toDomainError } from "../../lib/errors/domain-errors";
import { toAppointment, appointmentColumns } from "./api";
import type { Appointment, AppointmentRow } from "./types";
import { isLifecycleWindowOpen, parseLifecycleStart } from "./validation";

type LifecycleSupabaseClient = Pick<SupabaseClient, "from" | "rpc">;

export { isLifecycleWindowOpen };

function toLifecycleDomainError(error: { code?: string; details?: string | null }) {
  const domainError = toDomainError(error);

  return domainError.code === "BOOKING_REQUEST_FAILED"
    ? new DomainError("APPOINTMENT_REQUEST_FAILED", "Unable to change the appointment.")
    : domainError;
}

async function callLifecycleRpc(
  supabase: Pick<LifecycleSupabaseClient, "rpc">,
  rpc: "cancel_appointment" | "reschedule_appointment",
  input: Record<string, string | boolean>,
) {
  const { data, error } = await supabase.rpc(rpc, input);

  if (error) {
    throw toLifecycleDomainError(error);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    throw toLifecycleDomainError({ code: "unknown" });
  }

  return toAppointment(row as AppointmentRow);
}

export function cancelAppointment(
  supabase: Pick<LifecycleSupabaseClient, "rpc">,
  appointmentId: string,
  asCustomer = false,
) {
  return callLifecycleRpc(supabase, "cancel_appointment", {
    appointment_id: appointmentId,
    ...(asCustomer ? { p_as_customer: true } : {}),
  });
}

export function rescheduleAppointment(
  supabase: Pick<LifecycleSupabaseClient, "rpc">,
  appointmentId: string,
  newStartsAt: string,
  override = false,
  asCustomer = false,
) {
  return callLifecycleRpc(supabase, "reschedule_appointment", {
    appointment_id: appointmentId,
    new_starts_at: parseLifecycleStart(newStartsAt),
    ...(override ? { target_override: true } : {}),
    ...(asCustomer ? { p_as_customer: true } : {}),
  });
}

export const HISTORY_PAGE_SIZE = 20;

// The business and the professional come in the same query: no lookup per item, whatever the number of businesses.
const CUSTOMER_COLUMNS = `${appointmentColumns}, professionals(name), shops(id, name, slug, phone, whatsapp, self_booking_enabled, timezone, address_cep, address_street, address_number, address_complement, address_district, address_city, address_state, address_city_ibge), locked_for_account, refusable_by_account`;

type CustomerAppointmentRow = AppointmentRow & { locked_for_account?: boolean; refusable_by_account?: boolean; professionals?: { name: string } | null; shops?: (Record<string, unknown> & { self_booking_enabled?: boolean }) | null };

function toCustomerAppointment({ locked_for_account: locked, professionals, refusable_by_account: refusable, shops, ...row }: CustomerAppointmentRow): Appointment {
  const { self_booking_enabled: selfBooking, ...business } = shops ?? {};

  return {
    ...toAppointment(row),
    ...(locked ? { locked: true } : {}),
    ...(refusable ? { refusable: true } : {}),
    ...(shops ? { business: { ...business, selfBooking: selfBooking !== false } as Appointment["business"] } : {}),
    ...(professionals ? { professionalName: professionals.name } : {}),
  };
}

// `shopId` null: every business of the signed-in customer (row security returns only their own).
export async function listMyAppointments(
  supabase: Pick<LifecycleSupabaseClient, "from">,
  shopId: string | null,
  history = false,
  now = new Date(),
  range?: { from: number; to: number },
): Promise<Appointment[]> {
  const nowIso = now.toISOString();
  const all = supabase.from("appointments").select(CUSTOMER_COLUMNS);
  const query = shopId ? all.eq("shop_id", shopId) : all;
  // Finished appointments nobody closed (still scheduled/confirmed) belong to history, not "upcoming".
  const ordered = (history
    ? query.or(`status.in.(cancelled,completed,no_show),and(status.in.(scheduled,confirmed),ends_at.lt.${nowIso})`)
    : query.in("status", ["scheduled", "confirmed"]).gte("ends_at", nowIso)
  ).order("starts_at", { ascending: !history });
  const { data, error } = await (range ? ordered.range(range.from, range.to) : ordered);

  if (error) {
    throw toDomainError(error);
  }

  return ((data ?? []) as unknown as CustomerAppointmentRow[]).map(toCustomerAppointment);
}
