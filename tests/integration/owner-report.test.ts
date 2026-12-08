import { getShopReport } from "../../src/features/owner-reports/api";
import { toDomainError } from "../../src/lib/errors/domain-errors";

describe("owner shop report client", () => {
  it("has no packages when the payload has none (older server)", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: { days: [], professionals: [], services: [] }, error: null });

    await expect(getShopReport({ rpc } as never, "2026-10-01", "2026-10-07")).resolves.toMatchObject({ packages: { count: 0, items: [], paidCents: 0 } });
  });

  it("maps the jsonb payload and sends the period", async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: {
        professionals: [{ professional_id: "b1", professional_share_cents: 4400, compensation_type: "commission", completed: 3, gross_cents: 11000, name: "Ana", package_share_cents: 1500, rent_estimate_cents: 0, rent_paid_cents: 1200 }],
        days: [{ cancelled: 1, completed: 3, date: "2026-10-01", gross_cents: 11000, no_show: 0, plan_cents: 3000, plan_completed: 1, single_cents: 8000, single_completed: 2, upcoming: 2 }],
        services: [{ completed: 3, gross_cents: 11000, name: "Cut", service_id: "s1" }],
        packages: { count: 1, items: [{ customer_name: "Ana", id: "cp1", name: "Pacote Noiva", paid_on: "2026-10-03", price_cents: 20000 }], paid_cents: 20000 },
      },
      error: null,
    });

    await expect(getShopReport({ rpc } as never, "2026-10-01", "2026-10-07")).resolves.toEqual({
      professionals: [{ professionalId: "b1", professionalShareCents: 4400, compensationType: "commission", completed: 3, grossCents: 11000, name: "Ana", packageShareCents: 1500, rentEstimateCents: 0, rentPaidCents: 1200, salaryPaidCents: 0 }],
      days: [{ cancelled: 1, completed: 3, date: "2026-10-01", grossCents: 11000, noShow: 0, planCents: 3000, planCompleted: 1, singleCents: 8000, singleCompleted: 2, upcoming: 2 }],
      services: [{ completed: 3, grossCents: 11000, name: "Cut", serviceId: "s1" }],
      packages: { count: 1, items: [{ customerName: "Ana", id: "cp1", name: "Pacote Noiva", paidOn: "2026-10-03", priceCents: 20000 }], paidCents: 20000 },
    });
    expect(rpc).toHaveBeenCalledWith("get_shop_report", { period_end: "2026-10-07", period_start: "2026-10-01" });
  });

  it("rejects ranges over 92 days before calling the database", async () => {
    const rpc = jest.fn();

    await expect(getShopReport({ rpc } as never, "2026-01-01", "2026-12-31")).rejects.toMatchObject({ code: "EARNINGS_INVALID_RANGE" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps a non-owner to REPORT_FORBIDDEN", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "P0029" } });

    await expect(getShopReport({ rpc } as never, "2026-10-01", "2026-10-07")).rejects.toMatchObject({ code: "REPORT_FORBIDDEN" });
    expect(toDomainError({ code: "P0029" }).code).toBe("REPORT_FORBIDDEN");
  });
});
