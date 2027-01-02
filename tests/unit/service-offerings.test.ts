import { listShopServiceOfferings, summarizeServicePrice } from "../../src/features/services/service-offerings";

describe("listShopServiceOfferings", () => {
  it("filters active assignments, active non-archived professionals, and active services", async () => {
    const calls: Array<[string, ...unknown[]]> = [];
    const data = [
      { active: true, duration_override_minutes: null, id: "ps-ok", price_override_cents: null, professional_id: "p1", professionals: { active: true, archived_at: null }, service_id: "s1", services: { active: true, duration_minutes: 30, name: "Cut", price_cents: 4000, price_on_request: false } },
      { active: false, duration_override_minutes: null, id: "ps-off", price_override_cents: null, professional_id: "p1", professionals: { active: true, archived_at: null }, service_id: "s1", services: { active: true, duration_minutes: 30, name: "Cut", price_cents: 4000, price_on_request: false } },
      { active: true, duration_override_minutes: null, id: "ps-pro-off", price_override_cents: null, professional_id: "p2", professionals: { active: false, archived_at: null }, service_id: "s1", services: { active: true, duration_minutes: 30, name: "Cut", price_cents: 4000, price_on_request: false } },
      { active: true, duration_override_minutes: null, id: "ps-pro-arch", price_override_cents: null, professional_id: "p3", professionals: { active: true, archived_at: "2026-01-01T00:00:00Z" }, service_id: "s1", services: { active: true, duration_minutes: 30, name: "Cut", price_cents: 4000, price_on_request: false } },
      { active: true, duration_override_minutes: null, id: "ps-svc-off", price_override_cents: null, professional_id: "p1", professionals: { active: true, archived_at: null }, service_id: "s2", services: { active: false, duration_minutes: 30, name: "Old", price_cents: 4000, price_on_request: false } },
    ];
    const chain = {
      eq: (...args: unknown[]) => (calls.push(["eq", ...args]), chain),
      order: async (...args: unknown[]) => (calls.push(["order", ...args]), { data, error: null }),
      select: (...args: unknown[]) => (calls.push(["select", ...args]), chain),
    };
    const supabase = { from: jest.fn(() => chain) };

    const result = await listShopServiceOfferings(supabase as never, "shop-1");

    expect(calls).toContainEqual(["eq", "shop_id", "shop-1"]);
    expect(calls).toContainEqual(["eq", "active", true]);
    expect(result.map((item) => item.professionalServiceId)).toEqual(["ps-ok"]);
  });
});

describe("summarizeServicePrice", () => {
  it("returns on_request when the service is price on request", () => {
    expect(summarizeServicePrice({ priceCents: null, priceOnRequest: true }, [{ priceCents: 4000, priceOnRequest: false }])).toEqual({ kind: "on_request", priceCents: null });
  });

  it("returns fixed when all offerings share one price", () => {
    expect(summarizeServicePrice({ priceCents: 4000, priceOnRequest: false }, [{ priceCents: 4000, priceOnRequest: false }, { priceCents: 4000, priceOnRequest: false }])).toEqual({ kind: "fixed", priceCents: 4000 });
  });

  it("returns from with the minimum price when professionals charge differently", () => {
    expect(summarizeServicePrice({ priceCents: 5000, priceOnRequest: false }, [{ priceCents: 5000, priceOnRequest: false }, { priceCents: 3500, priceOnRequest: false }])).toEqual({ kind: "from", priceCents: 3500 });
  });

  it("falls back to the base service price when there are no offerings", () => {
    expect(summarizeServicePrice({ priceCents: 4500, priceOnRequest: false }, [])).toEqual({ kind: "fixed", priceCents: 4500 });
  });
});
