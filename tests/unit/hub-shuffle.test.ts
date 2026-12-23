import { buildHubCategories, orderRecentShops, saoPauloDateKey, shuffleShopsForDay } from "../../src/features/hub/shuffle";
import type { HubShop } from "../../src/features/hub/types";

const makeShop = (id: string, categories: HubShop["categories"] = ["barber"]): HubShop => ({
  categories,
  city: "Recife",
  district: "Centro",
  id,
  name: `Shop ${id}`,
  services: [],
  slug: `shop-${id}`,
  state: "PE",
  thumbPath: `${id}/cover-thumb.jpg`,
});

describe("hub daily shuffle, category chips and recents", () => {
  it("computes the date key in America/Sao_Paulo", () => {
    // 2026-12-22 02:30 UTC is still 2026-12-21 23:30 in Sao Paulo (UTC-3).
    expect(saoPauloDateKey(new Date("2026-12-22T02:30:00Z"))).toBe("2026-12-21");
    expect(saoPauloDateKey(new Date("2026-12-22T03:30:00Z"))).toBe("2026-12-22");
  });

  it("is deterministic for the same day and changes on another day", () => {
    const shops = Array.from({ length: 20 }, (_, i) => makeShop(`id-${i}`));
    const day1a = shuffleShopsForDay(shops, "2026-12-22").map((s) => s.id);
    const day1b = shuffleShopsForDay([...shops].reverse(), "2026-12-22").map((s) => s.id);
    const day2 = shuffleShopsForDay(shops, "2026-12-23").map((s) => s.id);

    expect(day1a).toEqual(day1b);
    expect(day1a).not.toEqual(day2);
    expect(new Set(day1a)).toEqual(new Set(shops.map((s) => s.id)));
  });

  it("returns only categories that have listed shops, in SHOP_CATEGORIES order", () => {
    const shops = [makeShop("1", ["spa", "nails"]), makeShop("2", ["barber", "nails"])];

    expect(buildHubCategories(shops)).toEqual(["barber", "nails", "spa"]);
    expect(buildHubCategories([])).toEqual([]);
  });

  it("orders recent shops matching recentIds and ignores unknown ids", () => {
    const shops = [makeShop("a"), makeShop("b"), makeShop("c")];

    expect(orderRecentShops(shops, ["c", "missing", "a"]).map((s) => s.id)).toEqual(["c", "a"]);
    expect(orderRecentShops(shops, [])).toEqual([]);
  });
});
