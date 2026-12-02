import { bookSteps } from "../../src/features/appointments/professional-book/flow";

describe("bookSteps", () => {
  it("is customer, service, date, time, review from the button", () => {
    expect(bookSteps({ customerKnown: false, slotPreset: false })).toEqual(["customer", "service", "date", "time", "review"]);
  });

  it("skips date and time when a free slot was tapped", () => {
    expect(bookSteps({ customerKnown: false, slotPreset: true })).toEqual(["customer", "service", "review"]);
  });

  it("skips the customer when it comes from the client screen", () => {
    expect(bookSteps({ customerKnown: true, slotPreset: false })).toEqual(["service", "date", "time", "review"]);
    expect(bookSteps({ customerKnown: true, slotPreset: true })).toEqual(["service", "review"]);
  });
});
