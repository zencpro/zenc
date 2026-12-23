jest.mock("expo-linking", () => ({ createURL: jest.fn(() => "zenc://") }));
jest.mock("../../src/features/shops/host", () => ({
  currentShopSlug: jest.fn(() => "alfa"),
  shopBaseDomain: jest.fn(() => "zencpro.app"),
}));

import { buildSignupRedirectUrl } from "../../src/features/booking/pending-booking";
import { clearPendingBooking, savePendingBooking } from "../../src/features/booking/pending-booking";

const SHOP = "11111111-1111-4111-8111-111111111111";
const PRO = "22222222-2222-4222-8222-222222222222";
const PS = "33333333-3333-4333-8333-333333333333";
const DATE = "2099-08-17";
const START = "2099-08-17T12:00:00Z";

describe("buildSignupRedirectUrl", () => {
  beforeEach(() => clearPendingBooking());

  it("falls back to defaultUrl when there is no pending booking", () => {
    expect(buildSignupRedirectUrl({ baseDomain: "zencpro.app", defaultUrl: "https://alfa.zencpro.app/", hostname: "alfa.zencpro.app", isWeb: true, origin: "https://alfa.zencpro.app", shopSlug: "alfa" })).toBe("https://alfa.zencpro.app/");
  });

  it("keeps zenc:// on native even when a pending booking is in memory", () => {
    savePendingBooking({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START, notes: "secret" });
    expect(buildSignupRedirectUrl({ baseDomain: "zencpro.app", defaultUrl: "zenc://", hostname: "", isWeb: false, origin: "", shopSlug: "alfa" })).toBe("zenc://");
  });

  it("returns the choice-only review URL on a shop subdomain", () => {
    savePendingBooking({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START, notes: "keep out of email" });
    const url = buildSignupRedirectUrl({ baseDomain: "zencpro.app", defaultUrl: "https://alfa.zencpro.app/", hostname: "alfa.zencpro.app", isWeb: true, origin: "https://alfa.zencpro.app", shopSlug: "alfa" });
    expect(url).toBe(`https://alfa.zencpro.app/book/review?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}&startsAt=${encodeURIComponent(START)}`);
    expect(url).not.toContain("notes");
    expect(url).not.toContain("keep");
  });

  it("adds &shop= on hosts outside the base domain (e.g. hosted dev workers.dev)", () => {
    savePendingBooking({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START });
    const url = buildSignupRedirectUrl({ baseDomain: "zencpro.app", defaultUrl: "https://zenc-web-dev.zenc.workers.dev/", hostname: "zenc-web-dev.zenc.workers.dev", isWeb: true, origin: "https://zenc-web-dev.zenc.workers.dev", shopSlug: "alfa" });
    expect(url).toContain("&shop=alfa");
  });
});
