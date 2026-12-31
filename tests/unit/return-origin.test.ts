import { AUTH_PATHS, currentHref, NOTIFICATION_PATHS, safeInternalHref } from "../../src/lib/navigation/return-origin";

describe("return-origin", () => {
  it("safeInternalHref accepts safe internal paths and query strings", () => {
    expect(safeInternalHref("/profile", NOTIFICATION_PATHS)).toBe("/profile");
    expect(safeInternalHref("/book/date?shopId=1", NOTIFICATION_PATHS)).toBe("/book/date?shopId=1");
  });

  it("safeInternalHref rejects non-root, protocol-relative, absolute, and blocked paths", () => {
    expect(safeInternalHref("//evil.com", NOTIFICATION_PATHS)).toBeNull();
    expect(safeInternalHref("https://evil.com", NOTIFICATION_PATHS)).toBeNull();
    expect(safeInternalHref("/notifications", NOTIFICATION_PATHS)).toBeNull();
    expect(safeInternalHref("/owner-notifications?from=/a", NOTIFICATION_PATHS)).toBeNull();
    expect(safeInternalHref("/professional-notifications", NOTIFICATION_PATHS)).toBeNull();
    expect(safeInternalHref("/login", AUTH_PATHS)).toBeNull();
    expect(safeInternalHref("profile", NOTIFICATION_PATHS)).toBeNull();
    expect(safeInternalHref(undefined, NOTIFICATION_PATHS)).toBeNull();
  });

  it("currentHref drops ephemeral params and preserves business IDs", () => {
    const href = currentHref("/book/time", {
      booked: "1",
      localDate: "2099-08-17",
      moved: "1",
      professionalId: "p1",
      requested: "1",
      shopId: "s1",
      slotLost: "1",
    });

    expect(href).toBe("/book/time?localDate=2099-08-17&professionalId=p1&shopId=s1");
    expect(currentHref("/revenue", { slotLost: "1" })).toBe("/revenue");
  });

  it("keeps the `from` of the screen itself: its own Back depends on it", () => {
    expect(currentHref("/customer-form", { from: "detail", id: "c1" })).toBe("/customer-form?from=detail&id=c1");
  });

  it("rejects a backslash, which a browser reads as a slash", () => {
    expect(safeInternalHref("/\\evil.com", [])).toBeNull();
  });
});
