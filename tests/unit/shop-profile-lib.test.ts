import { readFileSync } from "node:fs";
import { join } from "node:path";

import { SHOP_CATEGORIES } from "../../src/features/directory/categories";
import { hubMissing } from "../../src/features/directory/hub-missing";
import { centerCrop, photoPath, uploadShopPhoto } from "../../src/features/shops/shop-photos";

const complete = { categories: ["barber"], coverPath: "s/cover-1.jpg", hubVisible: true, ready: true };

describe("categories", () => {
  it("are the ones the database check accepts, with Portuguese search terms", () => {
    const sql = readFileSync(join(__dirname, "..", "..", "supabase", "migrations", "0114_shop_profile.sql"), "utf8");
    const inSql = [.../categories <@ array\[([^\]]+)\]/.exec(sql)![1].matchAll(/'([a-z]+)'/g)].map((match) => match[1]);

    expect(SHOP_CATEGORIES.map((category) => category.key)).toEqual(inSql);
    expect(SHOP_CATEGORIES.find((category) => category.key === "nails")?.terms).toContain("manicure");
  });
});

describe("hubMissing", () => {
  it("lists what keeps the business out of the hub", () => {
    expect(hubMissing(complete)).toEqual([]);
    expect(hubMissing({ ...complete, categories: [], coverPath: null, ready: false })).toEqual(["setup", "photo", "category"]);
  });

  it("says nothing when the owner turned the switch off", () => {
    expect(hubMissing({ categories: [], coverPath: null, hubVisible: false, ready: false })).toEqual([]);
  });
});

describe("shop photos", () => {
  it("crops the centre to the ratio, whichever side is too long", () => {
    expect(centerCrop(4000, 3000, 16 / 9)).toEqual({ height: 2250, originX: 0, originY: 375, width: 4000 });
    expect(centerCrop(3000, 1000, 16 / 9)).toEqual({ height: 1000, originX: 611, originY: 0, width: 1778 });
    expect(centerCrop(600, 800, 1)).toEqual({ height: 600, originX: 0, originY: 100, width: 600 });
  });

  it("names every upload anew, inside the shop's folder", () => {
    expect(photoPath("shop-1", "cover", 5)).toBe("shop-1/cover-5.jpg");
    expect(photoPath("shop-1", "cover-thumb", 5)).toBe("shop-1/cover-thumb-5.jpg");
    // The logo stays a PNG: JPEG would paint its transparent background.
    expect(photoPath("shop-1", "logo", 5)).toBe("shop-1/logo-5.png");
  });

  function client(update: { error: unknown } = { error: null }) {
    const bucket = { remove: jest.fn().mockResolvedValue({ error: null }), upload: jest.fn().mockResolvedValue({ error: null }) };
    const eq = jest.fn().mockResolvedValue(update);
    const set = jest.fn(() => ({ eq }));

    return { bucket, set, supabase: { from: jest.fn(() => ({ update: set })), storage: { from: jest.fn(() => bucket) } } };
  }
  const bytes = new ArrayBuffer(8);

  it("uploads the cover and its thumbnail, points the shop at them and drops the old files", async () => {
    const { bucket, set, supabase } = client();

    await uploadShopPhoto(supabase as never, "shop-1", { files: [{ column: "cover_path", data: bytes, kind: "cover" }, { column: "cover_thumb_path", data: bytes, kind: "cover-thumb" }], previous: ["shop-1/cover-1.jpg", null], now: 9 });

    expect(bucket.upload).toHaveBeenNthCalledWith(1, "shop-1/cover-9.jpg", bytes, { contentType: "image/jpeg" });
    expect(set).toHaveBeenCalledWith({ cover_path: "shop-1/cover-9.jpg", cover_thumb_path: "shop-1/cover-thumb-9.jpg" });
    expect(bucket.remove).toHaveBeenCalledWith(["shop-1/cover-1.jpg"]);
  });

  it("uploads the logo as what it is, a PNG", async () => {
    const { bucket, supabase } = client();

    await uploadShopPhoto(supabase as never, "shop-1", { files: [{ column: "logo_path", data: bytes, kind: "logo" }], previous: [null], now: 9 });

    expect(bucket.upload).toHaveBeenCalledWith("shop-1/logo-9.png", bytes, { contentType: "image/png" });
  });

  it("removes what it uploaded and keeps the old photo when the shop cannot be updated", async () => {
    const { bucket, supabase } = client({ error: { code: "42501" } });

    await expect(uploadShopPhoto(supabase as never, "shop-1", { files: [{ column: "logo_path", data: bytes, kind: "logo" }], previous: ["shop-1/logo-1.jpg"], now: 9 })).rejects.toBeTruthy();
    expect(bucket.remove).toHaveBeenCalledTimes(1);
    expect(bucket.remove).toHaveBeenCalledWith(["shop-1/logo-9.png"]);
  });
});
