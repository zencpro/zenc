import { slotFitsService } from "../../src/features/appointments/day-slots";
import { fitsBefore, parsePresets, presetParams } from "../../src/features/booking-type/presets";

describe("parsePresets", () => {
  it("reads the slot and the customer, treating blanks as absent", () => {
    expect(parsePresets({ customerId: "c1", localDate: "2026-12-10", localTime: "09:30:00", startsAt: "2026-12-10T12:30:00Z", until: "" }))
      .toEqual({ customerId: "c1", localDate: "2026-12-10", localTime: "09:30:00", startsAt: "2026-12-10T12:30:00Z", until: null });
    expect(parsePresets({})).toEqual({ customerId: null, localDate: null, localTime: null, startsAt: null, until: null });
    expect(parsePresets({ startsAt: ["a", "b"] }).startsAt).toBeNull();
  });

  it("trims values and treats whitespace-only values as absent", () => {
    expect(parsePresets({ customerId: "  c1  ", localDate: " 2026-12-10 ", localTime: "   ", startsAt: "\t\n", until: " 2026-12-10T13:00:00Z " }))
      .toEqual({ customerId: "c1", localDate: "2026-12-10", localTime: null, startsAt: null, until: "2026-12-10T13:00:00Z" });
  });
});

describe("presetParams", () => {
  it("keeps only what is set and adds the extras", () => {
    expect(presetParams({ customerId: null, localDate: "2026-12-10", startsAt: "x", until: null }, { from: "type" })).toEqual({ from: "type", localDate: "2026-12-10", startsAt: "x" });
  });
});

describe("fitsBefore", () => {
  const at = "2026-12-10T12:00:00Z";

  it("fits when nothing follows", () => expect(fitsBefore(at, null, 240)).toBe(true));
  it("fits up to the next appointment, not past it", () => {
    expect(fitsBefore(at, "2026-12-10T12:30:00Z", 30)).toBe(true);
    expect(fitsBefore(at, "2026-12-10T12:30:00Z", 31)).toBe(false);
  });
  it("is what slotFitsService decides", () => {
    expect(slotFitsService({ endsAt: "", localDate: "", localTime: "", startsAt: at }, "2026-12-10T12:30:00Z", 45)).toBe(false);
  });
});
