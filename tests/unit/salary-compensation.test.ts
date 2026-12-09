import { getShopReport } from "../../src/features/owner-reports/api";
import { breakdown, professionalRows, sumShopReport, type ShopReport } from "../../src/features/owner-reports/build";
import { setProfessionalCompensation, toCompensation } from "../../src/features/professionals/api";
import { parseCompensationInput } from "../../src/features/professionals/validation";
import { getMyProfessionalReport } from "../../src/features/reports/api";

const monthly = { day1: 5, day2: null, schedule: "monthly" as const };
const salary = { amountCents: 200000, commissionPercent: 10, config: monthly, type: "salary" as const };

const rpcReturning = (data: unknown) => {
  const rpc = jest.fn().mockResolvedValue({ data, error: null });
  return { client: { rpc } as never, rpc };
};

describe("fixed salary on the client", () => {
  it("maps a salary row, with its schedule", () => {
    expect(
      toCompensation({
        commission_percent: "10.00", compensation_type: "salary", payout_day_1: 5, payout_day_2: null,
        payout_schedule: "monthly", salary_amount_cents: 200000,
      }),
    ).toEqual(salary);
  });

  it.each([
    ["a zero amount", { ...salary, amountCents: 0 }],
    ["no schedule", { ...salary, config: { day1: null, day2: null, schedule: "none" } }],
    ["unordered biweekly days", { ...salary, config: { day1: 20, day2: 5, schedule: "biweekly" } }],
  ])("refuses a salary with %s", (_name, input) => {
    expect(() => parseCompensationInput(input)).toThrow();
  });

  it("sends the salary and its schedule", async () => {
    const { client, rpc } = rpcReturning(null);

    await setProfessionalCompensation(client, "p1", salary);

    expect(rpc).toHaveBeenCalledWith("set_professional_compensation", {
      apply_retroactively: false, new_commission_percent: 10, new_day_1: 5, new_day_2: null, new_rental_amount_cents: null,
      new_rental_frequency: null, new_salary_amount_cents: 200000, new_schedule: "monthly", new_type: "salary", target_professional_id: "p1",
    });
  });

  it("sends no salary keys for the other types", async () => {
    const { client, rpc } = rpcReturning(null);

    await setProfessionalCompensation(client, "p1", { commissionPercent: 40, type: "commission" });
    await setProfessionalCompensation(client, "p1", { amountCents: 5000, frequency: "weekly", type: "chair_rental" });

    for (const [, args] of rpc.mock.calls) {
      expect(Object.keys(args)).not.toEqual(expect.arrayContaining(["new_salary_amount_cents"]));
      expect(args).not.toHaveProperty("new_schedule");
      expect(args).not.toHaveProperty("new_day_1");
      expect(args).not.toHaveProperty("new_day_2");
    }
  });

  const report: ShopReport = {
    days: [
      { cancelled: 0, completed: 2, date: "2026-12-01", grossCents: 10000, noShow: 0, planCents: 0, planCompleted: 0, singleCents: 10000, singleCompleted: 2, upcoming: 0 },
    ],
    packages: { count: 0, items: [], paidCents: 0 },
    professionals: [
      { compensationType: "salary", completed: 2, grossCents: 10000, name: "Ana", packageShareCents: 0, professionalId: "p1", professionalShareCents: 1000, rentEstimateCents: 0, rentPaidCents: 0, salaryPaidCents: 3000 },
    ],
    services: [],
  };

  it("takes the salary paid out of the shop income, and only out of it", () => {
    const totals = sumShopReport(report);

    expect(totals.salaryPaidCents).toBe(3000);
    expect(totals.shopIncomeCents).toBe(6000);
    expect(totals.grossCents).toBe(10000);
    expect(totals.averageTicketCents).toBe(5000);
    expect(breakdown(totals, null).map((row) => row.cents)).toEqual([10000, 0, 0]);
    expect(professionalRows(report)[0].shopShareCents).toBe(6000);
  });

  it("reads the salary paid from the shop report", async () => {
    const { client } = rpcReturning({
      professionals: [{ compensation_type: "salary", completed: 0, gross_cents: 0, name: "Ana", professional_id: "p1", professional_share_cents: 0, rent_estimate_cents: 0, salary_paid_cents: 3000 }],
    });

    expect((await getShopReport(client, "2026-12-01", "2026-12-31")).professionals[0].salaryPaidCents).toBe(3000);
  });

  it("reads the salary of the period from the professional report, zero when absent", async () => {
    expect((await getMyProfessionalReport(rpcReturning({ salary_cents: 200000 }).client, "2026-12-01", "2026-12-31")).salaryCents).toBe(200000);
    expect((await getMyProfessionalReport(rpcReturning({}).client, "2026-12-01", "2026-12-31")).salaryCents).toBe(0);
  });
});
