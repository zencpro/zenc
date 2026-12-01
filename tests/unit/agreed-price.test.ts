import { parseAgreedPrice } from "../../src/features/appointments/agreed-price";

describe("parseAgreedPrice", () => {
  it("needs a price and a positive whole duration", () => {
    expect(parseAgreedPrice("", "60", 60)).toBeNull();
    expect(parseAgreedPrice("R$ 80,00", "", 60)).toBeNull();
    expect(parseAgreedPrice("R$ 80,00", "0", 60)).toBeNull();
    expect(parseAgreedPrice("R$ 80,00", "6x", 60)).toBeNull();
  });

  it("returns the price in cents, and the duration only when it differs from the estimate", () => {
    expect(parseAgreedPrice("R$ 80,00", "60", 60)).toEqual({ agreedPriceCents: 8000, durationMinutes: null });
    expect(parseAgreedPrice("R$ 80,00", "90", 60)).toEqual({ agreedPriceCents: 8000, durationMinutes: 90 });
  });
});
