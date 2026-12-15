import { buildDayTimeline } from "../../src/features/appointments/day-slots";
import { groupOverlaps } from "../../src/features/appointments/overlap-groups";

const appt = (id: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({ id, occupiedUntil: `2099-01-05T${end}:00Z`, professionalId: "p1", startsAt: `2099-01-05T${start}:00Z`, status: "scheduled", ...extra });

describe("groupOverlaps", () => {
  it("keeps appointments that do not touch each other alone, in order", () => {
    const groups = groupOverlaps([appt("b", "13:00", "13:30"), appt("a", "12:00", "12:30")]);

    expect(groups.map((group) => group.map((item) => item.id))).toEqual([["a"], ["b"]]);
  });

  it("groups appointments that overlap, transitively", () => {
    const groups = groupOverlaps([appt("a", "12:00", "12:30"), appt("b", "12:20", "13:00"), appt("c", "12:50", "13:20"), appt("d", "14:00", "14:30")]);

    expect(groups.map((group) => group.map((item) => item.id))).toEqual([["a", "b", "c"], ["d"]]);
  });

  it("back to back (the end of one is the start of the next) is not an overlap", () => {
    expect(groupOverlaps([appt("a", "12:00", "12:30"), appt("b", "12:30", "13:00")])).toHaveLength(2);
  });

  it("only appointments of the same professional overlap", () => {
    expect(groupOverlaps([appt("a", "12:00", "12:30"), appt("b", "12:10", "12:40", { professionalId: "p2" })])).toHaveLength(2);
  });

  it("a cancelled appointment is never grouped", () => {
    const groups = groupOverlaps([appt("a", "12:00", "12:30"), appt("b", "12:10", "12:40", { status: "cancelled" })]);

    expect(groups).toHaveLength(2);
  });
});

describe("buildDayTimeline with overlaps", () => {
  it("shows overlapping appointments as one group at the time of the first, among the free times", () => {
    const timeline = buildDayTimeline(
      ([{ ...appt("a", "12:00", "12:30"), endsAt: "2099-01-05T12:30:00Z" }, { ...appt("b", "12:15", "12:45"), endsAt: "2099-01-05T12:45:00Z" }, { ...appt("c", "15:00", "15:30"), endsAt: "2099-01-05T15:30:00Z" }] as never),
      [{ endsAt: "2099-01-05T11:30:00Z", localDate: "2099-01-05", localTime: "08:00", startsAt: "2099-01-05T11:00:00Z" }],
      new Date("2098-01-01T00:00:00Z"),
    );

    expect(timeline.map((entry) => entry.kind)).toEqual(["free", "group", "appointment"]);
    expect(timeline[1].kind === "group" && timeline[1].appointments.map((item) => item.id)).toEqual(["a", "b"]);
  });
});
