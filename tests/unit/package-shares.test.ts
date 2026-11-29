import { discountPercent, packageShares } from "../../src/features/packages/shares";

const item = (id: string, name: string, priceCents: number, quantity: number) => ({ id, name, priceCents, quantity });

describe("packageShares (the form preview of the SQL split)", () => {
  it("splits in proportion to price x quantity, in name order, the last item takes the rounding cents", () => {
    const shares = packageShares(10001, [item("c", "C", 1000, 1), item("a", "A", 5000, 1), item("b", "B", 3000, 4)]);

    expect(shares).toEqual([
      { id: "a", itemTotalCents: 2778, unitShareCents: 2778 },
      { id: "b", itemTotalCents: 6667, unitShareCents: 1666 },
      { id: "c", itemTotalCents: 556, unitShareCents: 556 },
    ]);
  });

  it("sums exactly to the total for many totals and shapes", () => {
    const items = [item("a", "A", 1999, 3), item("b", "B", 333, 7), item("c", "C", 1, 50)];

    for (let total = 0; total <= 400; total += 1) {
      expect(packageShares(total, items).reduce((sum, share) => sum + share.itemTotalCents, 0)).toBe(total);
    }
  });

  it("a free package has zero shares; a single item takes the whole total with a floor unit share", () => {
    expect(packageShares(0, [item("a", "A", 5000, 2), item("b", "B", 3000, 1)]).map((share) => share.itemTotalCents)).toEqual([0, 0]);
    expect(packageShares(1000, [item("a", "A", 3333, 3)])).toEqual([{ id: "a", itemTotalCents: 1000, unitShareCents: 333 }]);
    expect(packageShares(12345, [item("a", "A", 100, 50)])).toEqual([{ id: "a", itemTotalCents: 12345, unitShareCents: 246 }]);
  });

  it("splits by quantity when every price is zero", () => {
    expect(packageShares(100, [item("a", "A", 0, 1), item("b", "B", 0, 2)])).toEqual([
      { id: "a", itemTotalCents: 33, unitShareCents: 33 },
      { id: "b", itemTotalCents: 67, unitShareCents: 33 },
    ]);
  });

  it("orders equal names by id", () => {
    expect(packageShares(101, [item("2", "X", 1000, 1), item("1", "X", 1000, 1)]).map((share) => [share.id, share.itemTotalCents])).toEqual([["1", 50], ["2", 51]]);
  });

  it("rejects a negative total or no items", () => {
    expect(() => packageShares(-1, [item("a", "A", 1, 1)])).toThrow();
    expect(() => packageShares(10, [])).toThrow();
  });
});

describe("discountPercent", () => {
  it("is the rounded discount of the total against the normal price", () => {
    expect(discountPercent(23000, 20000)).toBe(13);
    expect(discountPercent(20000, 20000)).toBe(0);
  });

  it("is null without a normal price and negative when the total is above it", () => {
    expect(discountPercent(0, 100)).toBeNull();
    expect(discountPercent(10000, 12000)).toBe(-20);
  });
});
