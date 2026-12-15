type Overlappable = { id: string; occupiedUntil: string; professionalId: string; startsAt: string; status: string };

// Appointments that overlap in time on the same professional's agenda (a staff-confirmed double booking), chained transitively, as groups in order of
// their first start. Everything else is a group of one. A cancelled appointment is never grouped (it is not occupying anything).
export function groupOverlaps<T extends Overlappable>(appointments: readonly T[]): T[][] {
  const sorted = [...appointments].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const groups: Array<{ end: string; items: T[]; professionalId: string }> = [];

  for (const item of sorted) {
    const open = item.status === "cancelled" ? undefined : groups.find((group) => group.professionalId === item.professionalId && group.items[0].status !== "cancelled" && group.end > item.startsAt);

    if (open) {
      open.items.push(item);
      if (item.occupiedUntil > open.end) open.end = item.occupiedUntil;
    } else {
      groups.push({ end: item.occupiedUntil, items: [item], professionalId: item.professionalId });
    }
  }

  return groups.map((group) => group.items);
}
