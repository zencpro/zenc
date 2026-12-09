import { breakdown, professionalRows, payoutsPaidByProfessional, sumShopReport, topByValue, type ShopReport } from "../../src/features/owner-reports/build";

const report: ShopReport = {
  professionals: [
    { professionalId: "a", professionalShareCents: 4400, compensationType: "commission", completed: 3, grossCents: 11000, name: "Ana", packageShareCents: 0, rentEstimateCents: 0, rentPaidCents: 0, salaryPaidCents: 0 },
    { professionalId: "b", professionalShareCents: 5000, compensationType: "chair_rental", completed: 1, grossCents: 5000, name: "Bruno", packageShareCents: 0, rentEstimateCents: 7000, rentPaidCents: 5000, salaryPaidCents: 0 },
    { professionalId: "d", professionalShareCents: 0, compensationType: "chair_rental", completed: 0, grossCents: 0, name: "Davi", packageShareCents: 0, rentEstimateCents: 7000, rentPaidCents: 0, salaryPaidCents: 0 },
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
      grossCents: 16000, noShow: 1, packagesCents: 0, rentEstimateCents: 14000, rentPaidCents: 5000, salaryPaidCents: 0, shopIncomeCents: 11600,
      averageTicketCents: 4000, packageShareCents: 0, planCents: 2000, sales: 4, singleCents: 14000,
    });
  });

  it("splits the revenue by type", () => {
    expect(sumShopReport(report)).toMatchObject({ planCents: 2000, singleCents: 14000 });
  });

  it("has no cancellation rate when nothing was closed", () => {
    expect(sumShopReport({ professionals: [], days: [], services: [], packages: { count: 0, items: [], paidCents: 0 } }).cancellationRate).toBeNull();
  });
});

describe("sumShopReport package visit share", () => {
  it("adds up what the professionals earn from package visits (a part of the share the shop income already subtracts)", () => {
    const withShares: ShopReport = { ...report, professionals: report.professionals.map((b, i) => ({ ...b, packageShareCents: i === 0 ? 3428 : 1000 })) };

    expect(sumShopReport(withShares)).toMatchObject({ packageShareCents: 5428, shopIncomeCents: 11600 });
    expect(sumShopReport(report).packageShareCents).toBe(0);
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

const day = (over: Partial<ShopReport["days"][number]>): ShopReport["days"][number] => ({ cancelled: 0, completed: 0, date: "2026-12-01", grossCents: 0, noShow: 0, planCents: 0, planCompleted: 0, singleCents: 0, singleCompleted: 0, upcoming: 0, ...over });
const reportOf = (days: ShopReport["days"], packages = { count: 0, paidCents: 0 }): ShopReport => ({ days, packages: { ...packages, items: [] }, professionals: [], services: [] });

describe("the average ticket", () => {
  // The spec example: 40 single appointments (R$ 2.000) + 10 plan visits (R$ 400) + 2 packages (R$ 600) = R$ 3.000 over 52 sales.
  const example = reportOf(
    [day({ completed: 60, grossCents: 240_000, planCents: 40_000, planCompleted: 10, singleCents: 200_000, singleCompleted: 40 })],
    { count: 2, paidCents: 60_000 },
  );

  it("is R$ 57,69: each paid package is one sale at its full price, package visits are not counted", () => {
    // `completed` (60) has 10 package visits in it: they never enter the denominator.
    expect(sumShopReport(example)).toMatchObject({ averageTicketCents: 5769, grossCents: 300_000, sales: 52 });
  });

  it("is null when nothing was sold", () => {
    expect(sumShopReport(reportOf([day({ cancelled: 2 })]))).toMatchObject({ averageTicketCents: null, sales: 0 });
  });
});

describe("breakdown", () => {
  const totals = (over: Record<string, number>) => ({ ...sumShopReport(reportOf([])), ...over }) as ReturnType<typeof sumShopReport>;
  const now = totals({ grossCents: 10_000, packagesCents: 2_000, planCents: 3_000, singleCents: 5_000 });
  const before = totals({ grossCents: 8_000, packagesCents: 0, planCents: 3_000, singleCents: 5_000 });

  it("gives the three rows with value, share and the change against the previous period", () => {
    expect(breakdown(now, before)).toEqual([
      { cents: 5_000, change: 0, key: "single", share: 0.5 },
      { cents: 3_000, change: 0, key: "plan", share: 0.3 },
      { cents: 2_000, change: null, key: "packages", share: 0.2 },
    ]);
  });

  it("rounds the change to a whole percent, down as well as up", () => {
    const rows = breakdown(totals({ grossCents: 9_000, packagesCents: 0, planCents: 3_000, singleCents: 6_000 }), totals({ grossCents: 8_000, packagesCents: 0, planCents: 4_000, singleCents: 4_000 }));

    expect(rows.map((row) => row.change)).toEqual([50, -25, null]);
  });

  it("has no change without a previous period, and no shares when the total is zero", () => {
    expect(breakdown(now, null).map((row) => row.change)).toEqual([null, null, null]);
    expect(breakdown(totals({ grossCents: 0, packagesCents: 0, planCents: 0, singleCents: 0 }), null).map((row) => row.share)).toEqual([0, 0, 0]);
  });
});
