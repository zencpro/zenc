import { PhoneOwnerError } from "../lib/errors/domain-errors";
import { en } from "./locales/en";

// The resource groups double as the list of known error codes: a code is translated
// when some group defines it. DomainError, ScheduleError, AvailabilityError and
// Supabase auth errors all expose a string `code`.
// `t` is typed loosely so screens can pass their typed `t` without casting; the keys built here are dynamic.
const GROUPS = ["codes", "schedule", "availability", "auth"] as const;

export function errorMessage(error: unknown, t: (key: never, options?: Record<string, unknown>) => string, fallback: string) {
  if (error instanceof PhoneOwnerError) {
    if (error.ownerName) {
      return t(`errors.codes.${error.code}` as never, { name: error.ownerName });
    }
    if (error.code === "CUSTOMER_PHONE_IN_USE") {
      return t("errors.codes.CUSTOMER_PHONE_IN_USE_unnamed" as never);
    }

    return fallback;
  }

  const code = (error as { code?: unknown } | null)?.code;

  // "..._REQUEST_FAILED" only says that something unknown failed (no internet, mostly): the screen knows better what it was doing.
  if (typeof code === "string" && !(code.endsWith("_REQUEST_FAILED") && fallback)) {
    for (const group of GROUPS) {
      if (Object.prototype.hasOwnProperty.call(en.errors[group], code)) {
        return t(`errors.${group}.${code}` as never);
      }
    }
  }

  return error instanceof RangeError ? t("errors.invalidDateTime" as never) : fallback;
}
