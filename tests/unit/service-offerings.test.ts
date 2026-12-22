import { summarizeServicePrice } from "../../src/features/services/service-offerings";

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
