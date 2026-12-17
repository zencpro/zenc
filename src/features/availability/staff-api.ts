import type { SupabaseClient } from "@supabase/supabase-js";

import { toDomainError } from "../../lib/errors/domain-errors";

type Client = Pick<SupabaseClient, "rpc">;

// A candidate time of the staff time step: free (the same rows customers see) or taken by appointments, with who is there.
export type StaffDaySlot = {
  endsAt: string;
  localDate: string;
  localTime: string;
  occupantCount: number;
  occupantFirstName: string | null;
  occupied: boolean;
  startsAt: string;
  // Free start whose service would run into the next appointment: where that appointment starts (null: it does not).
  touchesAt: string | null;
};

type StaffDaySlotRow = {
  ends_at: string;
  local_date: string;
  local_time: string;
  occupant_count: number;
  occupant_first_name: string | null;
  occupied: boolean;
  starts_at: string;
  touches_at: string | null;
};

export type StaffSlotInput = { durationMinutes?: number | null; excludeAppointmentId?: string | null; localDate: string; professionalId: string; professionalServiceId: string };

export async function listStaffDaySlots(supabase: Client, input: StaffSlotInput): Promise<StaffDaySlot[]> {
  const { data, error } = await supabase.rpc("list_staff_day_slots", {
    p_duration_minutes: input.durationMinutes ?? null,
    ...(input.excludeAppointmentId ? { p_exclude_appointment_id: input.excludeAppointmentId } : {}),
    target_date: input.localDate,
    target_professional_id: input.professionalId,
    target_professional_service_id: input.professionalServiceId,
  });
  if (error) throw toDomainError(error);

  return ((data ?? []) as StaffDaySlotRow[]).map((row) => ({
    endsAt: row.ends_at,
    localDate: row.local_date,
    localTime: row.local_time.slice(0, 5),
    occupantCount: row.occupant_count,
    occupantFirstName: row.occupant_first_name,
    occupied: row.occupied,
    startsAt: row.starts_at,
    touchesAt: row.touches_at ?? null,
  }));
}

// Why a start (any 5-minute mark) is not free for the service: "occupied", "blocked", "closed_day", "outside_hours". Empty: it is free.
export async function checkStaffBooking(supabase: Client, input: { durationMinutes?: number | null; excludeAppointmentId?: string | null; professionalId: string; professionalServiceId: string; startsAt: string }): Promise<string[]> {
  const { data, error } = await supabase.rpc("check_staff_booking", {
    p_duration_minutes: input.durationMinutes ?? null,
    ...(input.excludeAppointmentId ? { p_exclude_appointment_id: input.excludeAppointmentId } : {}),
    target_professional_id: input.professionalId,
    target_professional_service_id: input.professionalServiceId,
    target_starts_at: input.startsAt,
  });
  if (error) throw toDomainError(error);

  return (data ?? []) as string[];
}
