import { parseAgendaTarget } from "../../src/features/appointments/agenda-target";

describe("parseAgendaTarget", () => {
  it("accepts a date and an id", () => {
    expect(parseAgendaTarget({ date: "2026-11-20", open: "a1" })).toEqual({ date: "2026-11-20", open: "a1" });
  });

  it("drops a malformed date and an empty id", () => {
    expect(parseAgendaTarget({ date: "20/11/2026", open: "" })).toEqual({ date: null, open: null });
    expect(parseAgendaTarget({})).toEqual({ date: null, open: null });
  });

  it("drops dates that do not exist on the calendar", () => {
    expect(parseAgendaTarget({ date: "2026-13-45", open: "a1" })).toEqual({ date: null, open: "a1" });
    expect(parseAgendaTarget({ date: "2026-02-29" })).toEqual({ date: null, open: null });
    expect(parseAgendaTarget({ date: "2026-04-31" })).toEqual({ date: null, open: null });
    expect(parseAgendaTarget({ date: "2026-00-10" })).toEqual({ date: null, open: null });
    expect(parseAgendaTarget({ date: "2024-02-29" })).toEqual({ date: "2024-02-29", open: null });
  });
});
