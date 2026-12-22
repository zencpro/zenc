import { BOOKING_STEPS, bookingStepsFor, stepHref, stepNumber } from "../../src/features/booking/steps";

it("numbers the steps, with one fewer when there is no Category step", () => {
  expect(BOOKING_STEPS).toHaveLength(7);
  expect(stepNumber("professional")).toBe(1);
  expect(stepNumber("category")).toBe(2);
  expect(stepNumber("time")).toBe(5);
  const without = BOOKING_STEPS.filter((step) => step !== "category");
  expect(stepNumber("service", without)).toBe(2);
  expect(stepNumber("confirm", without)).toBe(6);
});

it("carries the chosen category from the service step on", () => {
  const ids = { categoryId: "c 1", professionalId: "b1", professionalServiceId: "bs1", localDate: "2026-11-02", shopId: "s1" };

  expect(stepHref("category", ids)).toBe("/book/category?shopId=s1&professionalId=b1");
  expect(stepHref("service", ids)).toBe("/book/service?shopId=s1&professionalId=b1&categoryId=c%201");
  expect(stepHref("date", ids)).toBe("/book/date?shopId=s1&professionalId=b1&professionalServiceId=bs1&categoryId=c%201");
  expect(stepHref("time", ids)).toBe("/book/time?shopId=s1&professionalId=b1&professionalServiceId=bs1&categoryId=c%201&localDate=2026-11-02");
});

it("builds the route of a completed step from the choices so far", () => {
  const ids = { professionalId: "b 1", professionalServiceId: "bs1", localDate: "2026-11-02", shopId: "s1" };

  expect(stepHref("professional", ids)).toBe("/book/professional?shopId=s1");
  expect(stepHref("service", ids)).toBe("/book/service?shopId=s1&professionalId=b%201");
  expect(stepHref("date", ids)).toBe("/book/date?shopId=s1&professionalId=b%201&professionalServiceId=bs1");
  expect(stepHref("time", ids)).toBe("/book/time?shopId=s1&professionalId=b%201&professionalServiceId=bs1&localDate=2026-11-02");
});

it("returns null when a needed choice is missing or the step has no screen", () => {
  expect(stepHref("category", { shopId: "s1" })).toBeNull();
  expect(stepHref("service", { shopId: "s1" })).toBeNull();
  expect(stepHref("date", { professionalId: "b1", shopId: "s1" })).toBeNull();
  expect(stepHref("review", { professionalId: "b1", professionalServiceId: "bs1", localDate: "2026-11-02", shopId: "s1" })).toBeNull();
  expect(stepHref("confirm", { shopId: "s1" })).toBeNull();
});

describe("service-first booking (serviceId)", () => {
  const ids = { serviceId: "svc1", professionalId: "p1", professionalServiceId: "ps1", localDate: "2026-11-02", shopId: "s1" };

  it("drops category and service so StepIndicator shows 5 steps", () => {
    const steps = bookingStepsFor(ids, true, "date");
    expect(steps).toEqual(["professional", "date", "time", "review", "confirm"]);
    expect(steps).toHaveLength(5);
    expect(stepNumber("date", steps)).toBe(2);
    expect(stepNumber("review", steps)).toBe(4);
  });

  it("keeps serviceId on professional, date and time hrefs", () => {
    expect(stepHref("professional", ids)).toBe("/book/professional?shopId=s1&serviceId=svc1");
    expect(stepHref("date", ids)).toBe("/book/date?shopId=s1&professionalId=p1&professionalServiceId=ps1&serviceId=svc1");
    expect(stepHref("time", ids)).toBe("/book/time?shopId=s1&professionalId=p1&professionalServiceId=ps1&serviceId=svc1&localDate=2026-11-02");
  });

  it("routes stepHref('service', ids) back to professional when serviceId is set", () => {
    expect(stepHref("service", ids)).toBe("/book/professional?shopId=s1&serviceId=svc1");
  });
});
