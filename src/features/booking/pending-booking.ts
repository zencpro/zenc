import { isUnderBaseDomain } from "../shops/resolve-slug";

export const PENDING_BOOKING_KEY = "zenc.pendingBooking";
export const PENDING_BOOKING_TTL_MS = 24 * 60 * 60 * 1000;

export type ReviewChoice = {
  categoryId?: string;
  localDate: string;
  professionalId: string;
  professionalServiceId: string;
  serviceId?: string;
  shopId: string;
  startsAt: string;
};

export type PendingBooking = ReviewChoice & {
  notes?: string;
  savedAt: number;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const SYNTHETIC_CATEGORIES = new Set(["other", "all"]);
const MAX_NOTES_LENGTH = 500;

// In-memory fallback for environments without localStorage (native / restricted browsers).
let memoryEntry: string | null = null;

function readRaw(): string | null {
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      return globalThis.localStorage.getItem(PENDING_BOOKING_KEY);
    }
  } catch {
    // Blocked storage: fall back to memory.
  }

  return memoryEntry;
}

function writeRaw(value: string) {
  memoryEntry = value;
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      globalThis.localStorage.setItem(PENDING_BOOKING_KEY, value);
    }
  } catch {
    // Blocked storage: keep memory copy for this session.
  }
}

export function clearPendingBooking() {
  memoryEntry = null;
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      globalThis.localStorage.removeItem(PENDING_BOOKING_KEY);
    }
  } catch {
    // Ignore storage errors on clear.
  }
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function isValidCategoryParam(value: unknown): value is string {
  return typeof value === "string" && (SYNTHETIC_CATEGORIES.has(value) || UUID_PATTERN.test(value));
}

export function isValidLocalDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = LOCAL_DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isValidIsoInstant(value: unknown): value is string {
  return typeof value === "string" && ISO_INSTANT_PATTERN.test(value) && !Number.isNaN(Date.parse(value));
}

export function validateReviewChoice(input: Partial<Record<keyof ReviewChoice, unknown>>): ReviewChoice | null {
  if (
    !isValidUuid(input.shopId) ||
    !isValidUuid(input.professionalId) ||
    !isValidUuid(input.professionalServiceId) ||
    !isValidLocalDate(input.localDate) ||
    !isValidIsoInstant(input.startsAt)
  ) {
    return null;
  }

  return {
    shopId: input.shopId,
    professionalId: input.professionalId,
    professionalServiceId: input.professionalServiceId,
    localDate: input.localDate,
    startsAt: input.startsAt,
    ...(isValidUuid(input.serviceId) ? { serviceId: input.serviceId } : {}),
    ...(isValidCategoryParam(input.categoryId) ? { categoryId: input.categoryId } : {}),
  };
}

export function buildReviewHref(choice: ReviewChoice): string {
  const e = encodeURIComponent;
  const base = `/book/review?shopId=${e(choice.shopId)}&professionalId=${e(choice.professionalId)}&professionalServiceId=${e(choice.professionalServiceId)}&localDate=${e(choice.localDate)}&startsAt=${e(choice.startsAt)}`;

  if (choice.serviceId) return `${base}&serviceId=${e(choice.serviceId)}`;
  if (choice.categoryId) return `${base}&categoryId=${e(choice.categoryId)}`;

  return base;
}

export function buildEmailConfirmReviewUrl(
  origin: string,
  choice: Pick<ReviewChoice, "shopId" | "professionalId" | "professionalServiceId" | "localDate" | "startsAt">,
  shopSlug?: string | null,
): string {
  const e = encodeURIComponent;
  const path = `/book/review?shopId=${e(choice.shopId)}&professionalId=${e(choice.professionalId)}&professionalServiceId=${e(choice.professionalServiceId)}&localDate=${e(choice.localDate)}&startsAt=${e(choice.startsAt)}`;
  const shop = shopSlug ? `&shop=${e(shopSlug)}` : "";

  return `${origin.replace(/\/$/, "")}${path}${shop}`;
}

export function savePendingBooking(choice: Omit<PendingBooking, "savedAt">, now = Date.now()) {
  const validated = validateReviewChoice(choice);
  if (!validated) return;
  const trimmedNotes = typeof choice.notes === "string" ? choice.notes.trim().slice(0, MAX_NOTES_LENGTH) : "";
  const entry: PendingBooking = {
    ...validated,
    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
    savedAt: now,
  };
  writeRaw(JSON.stringify(entry));
}

export function readPendingBooking(now = Date.now()): PendingBooking | null {
  const raw = readRaw();
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<PendingBooking>;
    const savedAt = parsed?.savedAt;
    if (typeof savedAt !== "number" || !Number.isFinite(savedAt) || now - savedAt > PENDING_BOOKING_TTL_MS || savedAt > now + 60_000) {
      clearPendingBooking();
      return null;
    }
    const validated = validateReviewChoice(parsed);
    if (!validated) {
      clearPendingBooking();
      return null;
    }
    const notes = typeof parsed.notes === "string" && parsed.notes.trim() ? parsed.notes.trim().slice(0, MAX_NOTES_LENGTH) : undefined;

    return { ...validated, ...(notes ? { notes } : {}), savedAt };
  } catch {
    clearPendingBooking();
    return null;
  }
}

export function readPendingBookingHref(now = Date.now()): string | null {
  const pending = readPendingBooking(now);

  return pending ? buildReviewHref(pending) : null;
}

export function buildSignupRedirectUrl(input: {
  baseDomain: string;
  defaultUrl: string;
  hostname: string;
  isWeb: boolean;
  origin: string;
  shopSlug: string | null;
}): string {
  if (!input.isWeb || !input.origin) return input.defaultUrl;
  const pending = readPendingBooking();
  if (!pending) return input.defaultUrl;
  const needsShopParam = !isUnderBaseDomain(input.hostname, input.baseDomain);

  return buildEmailConfirmReviewUrl(input.origin, pending, needsShopParam ? input.shopSlug : null);
}
