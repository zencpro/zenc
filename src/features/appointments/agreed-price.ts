import { parseReaisToCents } from "../../lib/money";

// The price and duration the business types when booking a price-on-request service for a customer. Null while the price is missing or the
// duration is not a positive whole number; the duration is left out (null) when it is the service's estimate.
export function parseAgreedPrice(priceText: string, durationText: string, estimateMinutes: number): { agreedPriceCents: number; durationMinutes: number | null } | null {
  const priceCents = parseReaisToCents(priceText);
  const trimmed = durationText.trim();
  const minutes = /^\d{1,4}$/.test(trimmed) ? Number(trimmed) : null;

  if (priceCents === null || minutes === null || minutes <= 0) return null;

  return { agreedPriceCents: priceCents, durationMinutes: minutes === estimateMinutes ? null : minutes };
}
