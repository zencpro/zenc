export type HubMissing = "category" | "photo" | "setup";

// What keeps a business out of the hub (the database twin is is_shop_listed). Empty when nothing does, and when the owner turned it off.
export function hubMissing(shop: { categories: string[]; coverPath: string | null; hubVisible: boolean; ready: boolean }): HubMissing[] {
  if (!shop.hubVisible) return [];

  return [...(shop.ready ? [] : (["setup"] as const)), ...(shop.coverPath ? [] : (["photo"] as const)), ...(shop.categories.length > 0 ? [] : (["category"] as const))];
}
