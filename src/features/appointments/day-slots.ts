import type { AvailableSlot } from "../availability/types";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { fitsBefore } from "../booking-type/presets";
import { groupOverlaps } from "./overlap-groups";
import type { ProfessionalAgendaAppointment } from "./professional-agenda";

export type DayEntry =
  | { appointment: ProfessionalAgendaAppointment; kind: "appointment"; time: string }
  // Appointments of the same professional that overlap (a staff-confirmed double booking): shown side by side.
  | { appointments: ProfessionalAgendaAppointment[]; kind: "group"; time: string }
  | { kind: "free"; slot: AvailableSlot; time: string };

export function buildDayTimeline(appointments: ProfessionalAgendaAppointment[], slots: AvailableSlot[], now = new Date()): DayEntry[] {
  const live = appointments.filter((appointment) => appointment.status !== "cancelled");
  // The server rejects bookings that start in the past, so those times are not offered.
  const free = slots.filter((slot) => new Date(slot.startsAt) > now && !live.some((a) => slot.startsAt >= a.startsAt && slot.startsAt < a.occupiedUntil));

  const entries: Array<{ at: string; entry: DayEntry }> = [
    ...groupOverlaps(live).map((group) => ({
      at: group[0].startsAt,
      entry: group.length > 1
        ? { appointments: group, kind: "group" as const, time: formatInstantInShopTime(new Date(group[0].startsAt)).localTime }
        : { appointment: group[0], kind: "appointment" as const, time: formatInstantInShopTime(new Date(group[0].startsAt)).localTime },
    })),
    ...free.map((slot) => ({ at: slot.startsAt, entry: { kind: "free" as const, slot, time: slot.localTime } })),
  ];

  return entries.sort((a, b) => a.at.localeCompare(b.at)).map(({ entry }) => entry);
}

export function slotFitsService(slot: AvailableSlot, nextBusyStart: string | null, durationMinutes: number) {
  return fitsBefore(slot.startsAt, nextBusyStart, durationMinutes);
}

// Where the free time starting at `startsAt` ends: the start of the first live appointment after it (null: nothing follows that day).
export function nextBusyStartAfter(appointments: Array<Pick<ProfessionalAgendaAppointment, "startsAt" | "status">>, startsAt: string): string | null {
  return appointments.filter((appointment) => appointment.status !== "cancelled" && appointment.startsAt > startsAt).map((appointment) => appointment.startsAt).sort()[0] ?? null;
}
