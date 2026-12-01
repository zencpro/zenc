import { bookableChoices, canBookNext, canEnd, STATUS_FILTERS, unservedOpenItems, unservedServiceIds } from "../../src/features/packages/rules";
import type { SoldPackage } from "../../src/features/packages/types";

const sold = (patch: Partial<SoldPackage> = {}): SoldPackage => ({
  activatedAt: null, customerId: "c1", customerName: "Ana", expiresOn: null, id: "cp1",
  items: [
    { booked: 1, completed: 1, itemId: "i1", quantity: 1, remaining: 0, serviceId: "sA", serviceName: "A" },
    { booked: 0, completed: 0, itemId: "i2", quantity: 2, remaining: 2, serviceId: "sB", serviceName: "B" },
  ],
  name: "Noiva", noShowCount: 0, packageId: "p1", paidAt: null, priceCents: 100, remainingTotal: 2, status: "active", totalUnits: 3, ...patch,
});

const choices = [
  { professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "A" },
  { professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps2", serviceId: "sB", serviceName: "B" },
  { professionalId: "b2", professionalName: "Bruno", professionalServiceId: "ps3", serviceId: "sB", serviceName: "B" },
];

describe("canBookNext", () => {
  it("needs an active package with something still open", () => {
    expect(canBookNext(sold())).toBe(true);
    expect(canBookNext(sold({ remainingTotal: 0 }))).toBe(false);
    for (const status of ["pending", "completed", "ended", "expired"] as const) expect(canBookNext(sold({ status }))).toBe(false);
  });
});

describe("canEnd", () => {
  it("is for active and pending packages only", () => {
    expect(canEnd(sold())).toBe(true);
    expect(canEnd(sold({ status: "pending" }))).toBe(true);
    for (const status of ["completed", "ended", "expired"] as const) expect(canEnd(sold({ status }))).toBe(false);
  });
});

describe("bookableChoices", () => {
  it("keeps the professional services whose item still has units open", () => {
    expect(bookableChoices(sold(), choices).map((choice) => choice.professionalServiceId)).toEqual(["ps2", "ps3"]);
  });

  it("is empty when nothing is open", () => {
    expect(bookableChoices(sold({ items: sold().items.map((item) => ({ ...item, remaining: 0 })) }), choices)).toEqual([]);
  });
});

describe("STATUS_FILTERS", () => {
  it("offers all, then every status in the order a business reads them", () => {
    expect(STATUS_FILTERS).toEqual([null, "active", "pending", "completed", "ended", "expired"]);
  });
});

describe("unservedOpenItems", () => {
  it("lists the open items whose service no professional performs", () => {
    expect(unservedOpenItems(sold(), choices.filter((choice) => choice.serviceId !== "sB")).map((item) => item.serviceName)).toEqual(["B"]);
  });

  it("ignores items that are done and items someone performs", () => {
    expect(unservedOpenItems(sold(), choices)).toEqual([]);
    expect(unservedOpenItems(sold(), [])).toEqual([{ ...sold().items[1] }]);
  });
});

describe("unservedServiceIds", () => {
  it("keeps the services that nobody performs", () => {
    expect(unservedServiceIds(["sA", "sB", "sC"], choices)).toEqual(["sC"]);
  });
});
