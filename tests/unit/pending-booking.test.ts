import {
  buildEmailConfirmReviewUrl,
  buildEmailConfirmStepUrl,
  buildPendingBookingHref,
  buildReviewHref,
  buildSignupRedirectUrl,
  clearPendingBooking,
  hasPendingBooking,
  PENDING_BOOKING_KEY,
  PENDING_BOOKING_TTL_MS,
  readPendingBooking,
  readPendingBookingHref,
  savePendingBooking,
  validatePendingBooking,
  validateReviewChoice,
} from "../../src/features/booking/pending-booking";

const SHOP = "11111111-1111-4111-8111-111111111111";
const PRO = "22222222-2222-4222-8222-222222222222";
const PS = "33333333-3333-4333-8333-333333333333";
const SVC = "44444444-4444-4444-8444-444444444444";
const CAT = "55555555-5555-4555-8555-555555555555";
const DATE = "2099-08-17";
const START = "2099-08-17T12:00:00Z";
const NOW = Date.parse("2099-08-10T12:00:00Z");

const originalLocalStorage = globalThis.localStorage;
const store = new Map<string, string>();
const mockLocalStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, String(value));
  },
  removeItem: (key: string) => {
    store.delete(key);
  },
  clear: () => {
    store.clear();
  },
};

describe("pending booking storage and validation", () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: mockLocalStorage });
  });

  afterAll(() => {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: originalLocalStorage });
  });

  beforeEach(() => {
    mockLocalStorage.clear();
    clearPendingBooking();
  });

  it("saves and reads a valid choice with notes", () => {
    savePendingBooking({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, serviceId: SVC, localDate: DATE, startsAt: START, notes: "  corte baixo  " }, NOW);

    expect(readPendingBooking(NOW + 1000)).toEqual({
      shopId: SHOP,
      professionalId: PRO,
      professionalServiceId: PS,
      serviceId: SVC,
      localDate: DATE,
      startsAt: START,
      notes: "corte baixo",
      savedAt: NOW,
    });
    expect(readPendingBookingHref(NOW + 1000)).toBe(
      `/book/review?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}&startsAt=${encodeURIComponent(START)}&serviceId=${SVC}`,
    );
  });

  it("accepts UUID, 'other' and 'all' as categoryId", () => {
    expect(validateReviewChoice({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, categoryId: CAT, localDate: DATE, startsAt: START })?.categoryId).toBe(CAT);
    expect(validateReviewChoice({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, categoryId: "other", localDate: DATE, startsAt: START })?.categoryId).toBe("other");
    expect(validateReviewChoice({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, categoryId: "all", localDate: DATE, startsAt: START })?.categoryId).toBe("all");
    expect(validateReviewChoice({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, categoryId: "https://evil.test", localDate: DATE, startsAt: START })?.categoryId).toBeUndefined();
  });

  it("rejects open-redirect or malformed IDs, dates and instants", () => {
    expect(validateReviewChoice({ shopId: "https://evil.test", professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START })).toBeNull();
    expect(validateReviewChoice({ shopId: SHOP, professionalId: "../admin", professionalServiceId: PS, localDate: DATE, startsAt: START })).toBeNull();
    expect(validateReviewChoice({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: "2099-02-31", startsAt: START })).toBeNull();
    expect(validateReviewChoice({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: "javascript:alert(1)" })).toBeNull();
  });

  it("expires and clears after 24 hours", () => {
    savePendingBooking({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START }, NOW);

    expect(readPendingBooking(NOW + PENDING_BOOKING_TTL_MS)).not.toBeNull();
    expect(readPendingBooking(NOW + PENDING_BOOKING_TTL_MS + 1)).toBeNull();
    expect(globalThis.localStorage?.getItem(PENDING_BOOKING_KEY)).toBeNull();
  });

  it("clears corrupt JSON", () => {
    globalThis.localStorage?.setItem(PENDING_BOOKING_KEY, "{not-json");
    expect(readPendingBooking(NOW)).toBeNull();
    expect(globalThis.localStorage?.getItem(PENDING_BOOKING_KEY)).toBeNull();
  });

  it("builds a choice-only email confirmation URL without notes and adds shop= when given", () => {
    const choice = { shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START };
    const prod = buildEmailConfirmReviewUrl("https://alfa.zencpro.app", choice);
    expect(prod).toBe(`https://alfa.zencpro.app/book/review?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}&startsAt=${encodeURIComponent(START)}`);
    expect(prod).not.toContain("notes");

    const dev = buildEmailConfirmReviewUrl("https://zenc-web-dev.zenc.workers.dev", choice, "alfa");
    expect(dev).toContain("&shop=alfa");
  });

  it("buildReviewHref encodes every parameter and never puts notes in the URL", () => {
    const href = buildReviewHref({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START, categoryId: "other" });
    expect(href).toBe(`/book/review?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}&startsAt=${encodeURIComponent(START)}&categoryId=other`);
  });

  it("validates and builds href for every booking step", () => {
    expect(validatePendingBooking({ step: "professional", shopId: SHOP, serviceId: SVC })).toEqual({
      step: "professional",
      shopId: SHOP,
      serviceId: SVC,
    });
    expect(buildPendingBookingHref({ step: "professional", shopId: SHOP, serviceId: SVC })).toBe(
      `/book/professional?shopId=${SHOP}&serviceId=${SVC}`,
    );

    expect(validatePendingBooking({ step: "category", shopId: SHOP, professionalId: PRO })).toEqual({
      step: "category",
      shopId: SHOP,
      professionalId: PRO,
    });
    expect(buildPendingBookingHref({ step: "category", shopId: SHOP, professionalId: PRO })).toBe(
      `/book/category?shopId=${SHOP}&professionalId=${PRO}`,
    );

    expect(validatePendingBooking({ step: "service", shopId: SHOP, professionalId: PRO, categoryId: CAT })).toEqual({
      step: "service",
      shopId: SHOP,
      professionalId: PRO,
      categoryId: CAT,
    });
    expect(buildPendingBookingHref({ step: "service", shopId: SHOP, professionalId: PRO, categoryId: CAT })).toBe(
      `/book/service?shopId=${SHOP}&professionalId=${PRO}&categoryId=${CAT}`,
    );

    expect(validatePendingBooking({ step: "date", shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE })).toEqual({
      step: "date",
      shopId: SHOP,
      professionalId: PRO,
      professionalServiceId: PS,
      localDate: DATE,
    });
    expect(buildPendingBookingHref({ step: "date", shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE })).toBe(
      `/book/date?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}`,
    );

    expect(validatePendingBooking({ step: "time", shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START })).toEqual({
      step: "time",
      shopId: SHOP,
      professionalId: PRO,
      professionalServiceId: PS,
      localDate: DATE,
      startsAt: START,
    });
    expect(buildPendingBookingHref({ step: "time", shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START })).toBe(
      `/book/time?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}&startsAt=${encodeURIComponent(START)}`,
    );

    expect(validatePendingBooking({ step: "review", shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START })).toEqual({
      step: "review",
      shopId: SHOP,
      professionalId: PRO,
      professionalServiceId: PS,
      localDate: DATE,
      startsAt: START,
    });
    expect(validatePendingBooking({ step: "time", shopId: SHOP, professionalId: PRO, professionalServiceId: PS })).toBeNull();
    expect(validatePendingBooking({ step: "unknown" as never, shopId: SHOP })).toBeNull();
  });

  it("never includes notes in buildPendingBookingHref or buildEmailConfirmStepUrl", () => {
    const draft = {
      step: "review" as const,
      shopId: SHOP,
      professionalId: PRO,
      professionalServiceId: PS,
      localDate: DATE,
      startsAt: START,
      notes: "secret note",
    };
    const href = buildPendingBookingHref(draft);
    expect(href).not.toContain("notes");
    expect(href).not.toContain("secret");

    const url = buildEmailConfirmStepUrl("https://alfa.zencpro.app/", draft, "alfa");
    expect(url).toBe(
      `https://alfa.zencpro.app/book/review?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}&startsAt=${encodeURIComponent(START)}&shop=alfa`,
    );
    expect(url).not.toContain("notes");
    expect(url).not.toContain("secret");
  });

  it("treats legacy entry without step as review", () => {
    globalThis.localStorage?.setItem(
      PENDING_BOOKING_KEY,
      JSON.stringify({ shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE, startsAt: START, savedAt: NOW }),
    );
    expect(readPendingBookingHref(NOW + 100)).toBe(
      `/book/review?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}&startsAt=${encodeURIComponent(START)}`,
    );
  });

  it("clears and returns null when currentShopId mismatches pending.shopId", () => {
    savePendingBooking({ step: "date", shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE }, NOW);

    expect(readPendingBookingHref(NOW + 100, "99999999-9999-4999-8999-999999999999")).toBeNull();
    expect(readPendingBooking(NOW + 100)).toBeNull();
  });

  it("does not clear when currentShopId is null or undefined", () => {
    savePendingBooking({ step: "date", shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE }, NOW);

    expect(readPendingBookingHref(NOW + 100, null)).toContain("/book/date?");
    expect(readPendingBookingHref(NOW + 100, undefined)).toContain("/book/date?");
    expect(readPendingBooking(NOW + 100)).not.toBeNull();
  });

  it("hasPendingBooking returns true for valid entry and false for expired or missing", () => {
    expect(hasPendingBooking(NOW)).toBe(false);
    savePendingBooking({ step: "professional", shopId: SHOP }, NOW);
    expect(hasPendingBooking(NOW + 100)).toBe(true);
    expect(hasPendingBooking(NOW + PENDING_BOOKING_TTL_MS + 1)).toBe(false);
  });

  it("buildSignupRedirectUrl builds step URL with and without shop query param", () => {
    savePendingBooking({ step: "date", shopId: SHOP, professionalId: PRO, professionalServiceId: PS, localDate: DATE }, Date.now());
    const withSubdomain = buildSignupRedirectUrl({
      baseDomain: "zencpro.app",
      defaultUrl: "https://alfa.zencpro.app/",
      hostname: "alfa.zencpro.app",
      isWeb: true,
      origin: "https://alfa.zencpro.app",
      shopSlug: "alfa",
    });
    expect(withSubdomain).toBe(
      `https://alfa.zencpro.app/book/date?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}`,
    );

    const externalHost = buildSignupRedirectUrl({
      baseDomain: "zencpro.app",
      defaultUrl: "https://zenc-web-dev.zenc.workers.dev/",
      hostname: "zenc-web-dev.zenc.workers.dev",
      isWeb: true,
      origin: "https://zenc-web-dev.zenc.workers.dev",
      shopSlug: "alfa",
    });
    expect(externalHost).toBe(
      `https://zenc-web-dev.zenc.workers.dev/book/date?shopId=${SHOP}&professionalId=${PRO}&professionalServiceId=${PS}&localDate=${DATE}&shop=alfa`,
    );
  });
});
