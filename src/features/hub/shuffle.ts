import { SHOP_CATEGORIES } from "../directory/categories";
import type { ShopCategoryKey } from "../directory/categories";
import type { HubShop } from "./types";

const SAO_PAULO_TZ = "America/Sao_Paulo";

// YYYY-MM-DD in America/Sao_Paulo; manual fallback handles environments lacking full Intl tz data.
export function saoPauloDateKey(now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      day: "2-digit",
      month: "2-digit",
      timeZone: SAO_PAULO_TZ,
      year: "numeric",
    }).formatToParts(now);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";

    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    const shifted = new Date(now.getTime() - 3 * 60 * 60 * 1000);

    return shifted.toISOString().slice(0, 10);
  }
}

// FNV-1a 32-bit hash: fast, deterministic across JS engines, no dependencies.
function hash32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }

  // Murmur3 fmix32 finalizer so trailing character changes (e.g. consecutive dates) avalanche all bits.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;

  return hash >>> 0;
}

export function shuffleShopsForDay(shops: HubShop[], dateKey = saoPauloDateKey()): HubShop[] {
  return [...shops]
    .map((shop) => ({ key: hash32(`${shop.id}:${dateKey}`), shop }))
    .sort((a, b) => a.key - b.key || a.shop.id.localeCompare(b.shop.id))
    .map((item) => item.shop);
}

export function buildHubCategories(shops: HubShop[]): ShopCategoryKey[] {
  const present = new Set<string>();
  for (const shop of shops) {
    for (const key of shop.categories) present.add(key);
  }

  return SHOP_CATEGORIES.filter((cat) => present.has(cat.key)).map((cat) => cat.key);
}

export function orderRecentShops(shops: HubShop[], recentIds: string[]): HubShop[] {
  if (recentIds.length === 0) return [];
  const byId = new Map(shops.map((shop) => [shop.id, shop]));

  return recentIds.map((id) => byId.get(id)).filter((shop): shop is HubShop => Boolean(shop));
}
