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

describe("getShopReport professionals", () => {
  const professional = { compensation_type: "commission", completed: 1, gross_cents: 5000, name: "Ana", professional_id: "b1", professional_share_cents: 2000, rent_estimate_cents: 0 };

  it("maps the share that comes from package visits, 0 when the payload does not have it", async () => {
    const withShare = { rpc: jest.fn().mockResolvedValue({ data: { days: [], packages: { count: 0, items: [], paid_cents: 0 }, professionals: [{ ...professional, package_share_cents: 3428 }], services: [] }, error: null }) };
    const without = { rpc: jest.fn().mockResolvedValue({ data: { days: [], packages: { count: 0, items: [], paid_cents: 0 }, professionals: [professional], services: [] }, error: null }) };

    expect((await getShopReport(withShare as never, "2026-12-01", "2026-12-07")).professionals[0].packageShareCents).toBe(3428);
    expect((await getShopReport(without as never, "2026-12-01", "2026-12-07")).professionals[0].packageShareCents).toBe(0);
  });
});

