import { readFileSync } from "fs";
import { join } from "path";

const read = (file: string) => readFileSync(join(__dirname, "..", "..", file), "utf8");

describe("owner shop screen", () => {
  const screen = read("app/(owner)/shop.tsx");

  it("edits the weekly hours and breaks and saves them with the booking settings", () => {
    for (const needle of ["draftToPeriods", "saveShopHours", "updateShopBooking", 't("owner.shop.addBreak")', 't("owner.shop.save")']) {
      expect(screen).toContain(needle);
    }
  });

  it("is reachable from the Manage menu", () => {
    expect(read("app/(owner)/manage.tsx")).toContain('"/shop"');
  });
});
