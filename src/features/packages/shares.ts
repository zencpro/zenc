// The form preview of the SQL split (supabase/migrations/0085_package_shares.sql, package_item_totals): same algorithm, same numbers, so
// what the owner sees before saving is what a sale freezes. Weight = normal price x quantity (the quantity alone when every price is 0);
// ordered by name, then id; every item but the last gets floor(total x weight / sum of weights) and the last takes the rest.
export type ShareItem = { id: string; name: string; priceCents: number; quantity: number };
export type Share = { id: string; itemTotalCents: number; unitShareCents: number };

export function packageShares(totalCents: number, items: ShareItem[]): Share[] {
  if (!Number.isInteger(totalCents) || totalCents < 0 || items.length === 0) throw new Error("PACKAGE_INVALID");

  const ordered = [...items].sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id));
  const allFree = ordered.every((entry) => entry.priceCents === 0);
  const weights = ordered.map((entry) => (allFree ? entry.quantity : entry.priceCents * entry.quantity));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  let assigned = 0;

  return ordered.map((entry, index) => {
    const last = index === ordered.length - 1;
    const itemTotalCents = last ? totalCents - assigned : Math.floor((totalCents * weights[index]) / totalWeight);

    assigned += itemTotalCents;

    return { id: entry.id, itemTotalCents, unitShareCents: Math.floor(itemTotalCents / entry.quantity) };
  });
}

// "R$ 230 -> R$ 200" is -13%: the rounded discount in percent (negative when the total is above the normal price), null without a normal price.
export function discountPercent(normalCents: number, totalCents: number): number | null {
  if (normalCents <= 0) return null;

  return Math.round(((normalCents - totalCents) / normalCents) * 100);
}
