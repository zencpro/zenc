import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  AvailableSlot,
  AvailableSlotRow,
  AvailableSlotsInput,
} from "./types";

type AvailabilitySupabaseClient = Pick<SupabaseClient, "rpc">;

type AvailabilityDatabaseError = {
  code?: string;
};

export type AvailabilityErrorCode =
  | "AVAILABILITY_FORBIDDEN"
  | "AVAILABILITY_INVALID_DATE"
  | "AVAILABILITY_REQUEST_FAILED";

export class AvailabilityError extends Error {
  constructor(
    public readonly code: AvailabilityErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AvailabilityError";
  }
}

export function toAvailabilityError(error: AvailabilityDatabaseError): AvailabilityError {
  switch (error.code) {
    case "22007":
      return new AvailabilityError("AVAILABILITY_INVALID_DATE", "Choose a valid date.");
    case "42501":
      return new AvailabilityError(
        "AVAILABILITY_FORBIDDEN",
        "You do not have permission to view availability.",
      );
    default:
      return new AvailabilityError(
        "AVAILABILITY_REQUEST_FAILED",
        "Unable to load availability.",
      );
  }
}

function toTime(value: string) {
  return value.slice(0, 5);
}

function toAvailableSlot(row: AvailableSlotRow): AvailableSlot {
  return {
    endsAt: row.ends_at,
    localDate: row.local_date,
    localTime: toTime(row.local_time),
    startsAt: row.starts_at,
  };
}

// The database answers every free time of the day, the ones already behind us included (and the server refuses to book those).
export const futureSlots = <T extends { startsAt: string }>(slots: T[]) => slots.filter((slot) => new Date(slot.startsAt) > new Date());
// The day had times and every one of them is behind us.
export const allSlotsPassed = (slots: Array<{ startsAt: string }>) => slots.length > 0 && futureSlots(slots).length === 0;

export async function getAvailableSlots(
  supabase: AvailabilitySupabaseClient,
  input: AvailableSlotsInput,
  { includePast = false }: { includePast?: boolean } = {},
) {
  const { data, error } = await supabase.rpc("get_available_slots", {
    professional_id: input.professionalId,
    professional_service_id: input.professionalServiceId,
    local_date: input.localDate,
  });

  if (error) {
    throw toAvailabilityError(error);
  }

  const slots: AvailableSlot[] = (data ?? []).map((row: unknown) => toAvailableSlot(row as AvailableSlotRow));

  return includePast ? slots : futureSlots(slots);
}
