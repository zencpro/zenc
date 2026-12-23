import {
  buildEmailConfirmReviewUrl,
  buildReviewHref,
  clearPendingBooking,
  PENDING_BOOKING_KEY,
  PENDING_BOOKING_TTL_MS,
  readPendingBooking,
  readPendingBookingHref,
  savePendingBooking,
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
});
