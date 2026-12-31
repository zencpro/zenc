export const NOTIFICATION_PATHS = ["/notifications", "/owner-notifications", "/professional-notifications"] as const;
export const AUTH_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password"] as const;

const EPHEMERAL_PARAMS = new Set(["slotLost", "booked", "moved", "requested"]);

function splitPath(raw: string): string {
  return raw.split(/[?#]/, 1)[0] ?? "";
}

function isBlocked(pathname: string, blockedPrefixes: readonly string[]): boolean {
  return blockedPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** Rejects non-root paths, "//", "://", a backslash, and blocked pathname prefixes. */
export function safeInternalHref(raw: unknown, blockedPrefixes: readonly string[]): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("://") || trimmed.includes("\\")) return null;
  if (isBlocked(splitPath(trimmed), blockedPrefixes)) return null;

  return trimmed;
}

/** Serialises pathname + safe scalar search params (drops `slotLost`, `booked`, `moved`, `requested`). */
export function currentHref(pathname: string, params: Record<string, string | string[] | undefined>): string {
  const parts: string[] = [];

  for (const [key, value] of Object.entries(params)) {
    if (EPHEMERAL_PARAMS.has(key) || typeof value !== "string" || !value) continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }

  return parts.length > 0 ? `${pathname}?${parts.join("&")}` : pathname;
}
