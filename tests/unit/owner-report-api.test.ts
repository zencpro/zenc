import { getShopReport } from "../../src/features/owner-reports/api";

const rpcWith = (days: unknown[]) => ({ rpc: jest.fn().mockResolvedValue({ data: { days, packages: { count: 0, items: [], paid_cents: 0 }, professionals: [], services: [] }, error: null }) });

describe("getShopReport days", () => {
  it("maps the split of the day by type", async () => {
    const supabase = rpcWith([{ cancelled: 0, completed: 5, date: "2026-12-01", gross_cents: 9000, no_show: 0, plan_cents: 4000, plan_completed: 1, single_cents: 5000, single_completed: 1, upcoming: 0 }]);
    const report = await getShopReport(supabase as never, "2026-12-01", "2026-12-07");

    expect(report.days[0]).toEqual({ cancelled: 0, completed: 5, date: "2026-12-01", grossCents: 9000, noShow: 0, planCents: 4000, planCompleted: 1, singleCents: 5000, singleCompleted: 1, upcoming: 0 });
  });

  it("defaults the split to 0 when an older payload does not have it", async () => {
    const supabase = rpcWith([{ cancelled: 0, completed: 1, date: "2026-12-01", gross_cents: 5000, no_show: 0, upcoming: 0 }]);
    const report = await getShopReport(supabase as never, "2026-12-01", "2026-12-07");

    expect(report.days[0]).toMatchObject({ planCents: 0, planCompleted: 0, singleCents: 0, singleCompleted: 0 });
  });
});
