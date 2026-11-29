import { changeQuantity, normalTotalCents, toggleService, validatePackageForm } from "../../src/features/packages/form";
import { remainingServicesText, validityText } from "../../src/features/packages/format";

const base = { description: "", name: "Noiva", noValidity: false, priceText: "R$ 200,00", validityText: "60" };
const items = [{ quantity: 2, serviceId: "s1" }];

describe("validatePackageForm", () => {
  it("accepts a complete package and returns the parsed values", () => {
    expect(validatePackageForm({ ...base, items })).toEqual({ errors: {}, ok: true, priceCents: 20000, validityDays: 60 });
  });

  it("'no validity' means null days whatever is typed", () => {
    expect(validatePackageForm({ ...base, items, noValidity: true, validityText: "xx" })).toMatchObject({ ok: true, validityDays: null });
  });

  it("reports every problem at once", () => {
    const result = validatePackageForm({ description: "", items: [], name: "  ", noValidity: false, priceText: "", validityText: "0" });

    expect(result.ok).toBe(false);
    expect(result.errors).toEqual({ items: "required", name: "required", price: "invalid", validity: "invalid" });
  });

  it.each([["0"], ["731"], ["1.5"], ["abc"], [""]])("validity %p is invalid", (text) => {
    expect(validatePackageForm({ ...base, items, validityText: text }).errors.validity).toBe("invalid");
  });

  it.each([["1"], ["730"]])("validity %p is valid", (text) => {
    expect(validatePackageForm({ ...base, items, validityText: text }).errors.validity).toBeUndefined();
  });

  it("limits the name to 60 characters and the description to 300", () => {
    expect(validatePackageForm({ ...base, items, name: "x".repeat(61) }).errors.name).toBe("tooLong");
    expect(validatePackageForm({ ...base, description: "y".repeat(301), items }).errors.description).toBe("tooLong");
  });
});

describe("the service list", () => {
  it("adds a service with quantity 1 and removes it again", () => {
    const added = toggleService([], "s1");

    expect(added).toEqual([{ quantity: 1, serviceId: "s1" }]);
    expect(toggleService(added, "s1")).toEqual([]);
  });

  it("changes the quantity within 1 and 50", () => {
    expect(changeQuantity(items, "s1", 1)).toEqual([{ quantity: 3, serviceId: "s1" }]);
    expect(changeQuantity([{ quantity: 1, serviceId: "s1" }], "s1", -1)).toEqual([{ quantity: 1, serviceId: "s1" }]);
    expect(changeQuantity([{ quantity: 50, serviceId: "s1" }], "s1", 1)).toEqual([{ quantity: 50, serviceId: "s1" }]);
  });

  it("sums the normal price of the chosen services times their quantities", () => {
    expect(normalTotalCents([{ quantity: 2, serviceId: "s1" }, { quantity: 1, serviceId: "s2" }], [{ id: "s1", priceCents: 5000 }, { id: "s2", priceCents: 9000 }, { id: "s3", priceCents: 1 }])).toBe(19000);
  });
});

describe("texts", () => {
  const t = (key: string, options?: { count?: number; date?: string }) => `${key}|${options?.count ?? ""}|${options?.date ?? ""}`;

  it("validity", () => {
    expect(validityText(t as never, null)).toBe("owner.packages.noValidity||");
    expect(validityText(t as never, 60)).toBe("owner.packages.validityDays|60|");
  });

  it("what is left", () => {
    expect(remainingServicesText(t as never, 3)).toBe("packages.remaining|3|");
    expect(remainingServicesText(t as never, 0)).toBe("packages.nothingLeft||");
  });
});
