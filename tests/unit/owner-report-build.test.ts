import { professionalRows, payoutsPaidByProfessional, sumShopReport, topByValue, type ShopReport } from "../../src/features/owner-reports/build";

const report: ShopReport = {
  professionals: [
    { professionalId: "a", professionalShareCents: 4400, compensationType: "commission", completed: 3, grossCents: 11000, name: "Ana", rentEstimateCents: 0, rentPaidCents: 0 },
    { professionalId: "b", professionalShareCents: 5000, compensationType: "chair_rental", completed: 1, grossCents: 5000, name: "Bruno", rentEstimateCents: 7000, rentPaidCents: 5000 },
    { professionalId: "d", professionalShareCents: 0, compensationType: "chair_rental", completed: 0, grossCents: 0, name: "Davi", rentEstimateCents: 7000, rentPaidCents: 0 },
  ],
  days: [
    { cancelled: 0, completed: 3, date: "2026-09-29", grossCents: 12000, noShow: 0, planCents: 2000, planCompleted: 1, singleCents: 10000, singleCompleted: 2, upcoming: 0 },
    { cancelled: 1, completed: 1, date: "2026-09-30", grossCents: 4000, noShow: 1, planCents: 0, planCompleted: 0, singleCents: 4000, singleCompleted: 1, upcoming: 2 },
  ],
  services: [],
  packages: { count: 0, items: [], paidCents: 0 },
};

describe("sumShopReport", () => {
  it("adds up revenue, shares, rent and shop income (paid rent only)", () => {
    expect(sumShopReport(report)).toEqual({
      professionalShareCents: 9400, cancelled: 1, cancellationRate: 0.333_333_333_333_333_3, completed: 4,
      grossCents: 16000, noShow: 1, packagesCents: 0, rentEstimateCents: 14000, rentPaidCents: 5000, shopIncomeCents: 11600,
    });
  });

  it("has no cancellation rate when nothing was closed", () => {
    expect(sumShopReport({ professionals: [], days: [], services: [], packages: { count: 0, items: [], paidCents: 0 } }).cancellationRate).toBeNull();
  });
});

describe("sumShopReport with packages", () => {
  it("counts the packages paid in the period in the revenue and in the shop income, and exposes them separately", () => {
    const withPackages: ShopReport = { ...report, packages: { count: 2, items: [], paidCents: 20000 } };

    expect(sumShopReport(withPackages)).toMatchObject({ grossCents: 36000, packagesCents: 20000, professionalShareCents: 9400, shopIncomeCents: 31600 });
  });
});

describe("professionalRows", () => {
  it("adds each professional's shop share: revenue minus their share plus the rent already paid", () => {
    expect(professionalRows(report).map((r) => [r.name, r.shopShareCents])).toEqual([["Ana", 6600], ["Bruno", 5000], ["Davi", 0]]);
  });
});

describe("topByValue", () => {
  const items = [
    { key: "a", name: "A", value: 50 }, { key: "b", name: "B", value: 30 }, { key: "c", name: "C", value: 20 },
    { key: "d", name: "D", value: 10 }, { key: "e", name: "E", value: 5 }, { key: "f", name: "F", value: 5 },
  ];

  it("keeps the top N by value and folds the tail into other", () => {
    const out = topByValue(items, 4);

    expect(out.map((i) => i.key)).toEqual(["a", "b", "c", "d", "other"]);
    expect(out.at(-1)).toEqual({ key: "other", name: "", value: 10 });
  });

  it("ignores zero-value items and adds no other slice when everything fits", () => {
    expect(topByValue([{ key: "a", name: "A", value: 5 }, { key: "z", name: "Z", value: 0 }], 4).map((i) => i.key)).toEqual(["a"]);
  });
});

describe("payoutsPaidByProfessional", () => {
  it("adds up the payouts of each professional", () => {
    const paid = payoutsPaidByProfessional([{ amountCents: 3000, professionalId: "a" }, { amountCents: 2000, professionalId: "a" }, { amountCents: 500, professionalId: "c" }]);

    expect(paid).toEqual({ a: 5000, c: 500 });
  });

  it("is empty without payouts", () => {
    expect(payoutsPaidByProfessional([])).toEqual({});
  });
});
