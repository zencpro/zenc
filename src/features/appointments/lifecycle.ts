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
) {
  return callLifecycleRpc(supabase, "cancel_appointment", {
    appointment_id: appointmentId,
  });
}

export function rescheduleAppointment(
  supabase: Pick<LifecycleSupabaseClient, "rpc">,
  appointmentId: string,
  newStartsAt: string,
  override = false,
) {
  return callLifecycleRpc(supabase, "reschedule_appointment", {
    appointment_id: appointmentId,
    new_starts_at: parseLifecycleStart(newStartsAt),
    ...(override ? { target_override: true } : {}),
  });
}

export const HISTORY_PAGE_SIZE = 20;

export async function listMyAppointments(
  supabase: Pick<LifecycleSupabaseClient, "from">,
  shopId: string,
  history = false,
  now = new Date(),
  range?: { from: number; to: number },
): Promise<Appointment[]> {
  const nowIso = now.toISOString();
  const query = supabase.from("appointments").select(appointmentColumns).eq("shop_id", shopId);
  // Finished appointments nobody closed (still scheduled/confirmed) belong to history, not "upcoming".
  const ordered = (history
    ? query.or(`status.in.(cancelled,completed,no_show),and(status.in.(scheduled,confirmed),ends_at.lt.${nowIso})`)
    : query.in("status", ["scheduled", "confirmed"]).gte("ends_at", nowIso)
  ).order("starts_at", { ascending: !history });
  const { data, error } = await (range ? ordered.range(range.from, range.to) : ordered);

  if (error) {
    throw toDomainError(error);
  }

  return (data ?? []).map((row) => toAppointment(row as AppointmentRow));
}
