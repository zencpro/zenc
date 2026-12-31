import { inboxRoute } from "../../src/features/notifications/inbox-route";
import { notificationPath } from "../../supabase/functions/_shared/notification-path";

describe("notificationPath", () => {
  it.each([
    ["appointment.booked", "customer", "/appointments"],
    ["appointment.reminder", "customer", "/appointments"],
    ["staff.booked", "professional", "/my-agenda"],
    ["staff.cancelled", "owner", "/agenda"],
    ["recurrence.requested", "professional", "/my-profile/recurrence"],
    ["recurrence.accepted", "customer", "/me/recurrence"],
    ["recurrence.requested", "owner", "/monthly-customers"],
    ["recurrence.conflict", "owner", "/recurrence-conflicts"],
    ["payout.due", "owner", "/payouts"],
    ["payout.paid", "professional", "/my-profile/compensation"],
  ])("%s for %s opens %s", (eventType, role, path) => {
    expect(notificationPath(eventType, role)).toBe(path);
  });

  it("falls back to the customer's agenda when the role is unknown", () => {
    expect(notificationPath("appointment.booked", null)).toBe("/appointments");
    expect(notificationPath("appointment.booked", "something-new")).toBe("/appointments");
  });

  // Personal events always open customer screens, even when the account also works somewhere.
  it.each([
    ["appointment.booked", "/appointments"],
    ["appointment.confirmed", "/appointments"],
    ["appointment.cancelled", "/appointments"],
    ["appointment.rescheduled", "/appointments"],
    ["appointment.booked_for_you", "/appointments"],
    ["appointment.reminder", "/appointments"],
    ["package.activated", "/appointments"],
    ["package.ended", "/appointments"],
    ["recurrence.accepted", "/me/recurrence"],
    ["recurrence.rejected", "/me/recurrence"],
    ["recurrence.cancel_accepted", "/me/recurrence"],
    ["recurrence.cancel_declined", "/me/recurrence"],
  ])("%s always opens %s regardless of role", (eventType, path) => {
    expect(notificationPath(eventType)).toBe(path);
    for (const role of ["customer", "professional", "owner", null] as const) {
      expect(notificationPath(eventType, role)).toBe(path);
    }
  });

  // Work events still pick owner vs professional screens by role, matching the in-app inbox.
  it.each([
    ["staff.booked", "appointment_booked"],
    ["staff.awaiting_confirmation", "appointment_awaiting_confirmation"],
    ["staff.cancelled", "appointment_cancelled"],
    ["staff.rescheduled", "appointment_rescheduled"],
    ["recurrence.requested", "recurrence_requested"],
    ["recurrence.cancel_requested", "recurrence_cancel_requested"],
    ["payout.due", "payout_due"],
    ["payout.paid", "payout_paid"],
    ["team.invite_accepted", "team_invite_accepted"],
    ["team.invite_declined", "team_invite_declined"],
  ] as const)("%s agrees with the inbox route of %s for work roles", (eventType, kind) => {
    for (const role of ["professional", "owner"] as const) {
      expect(notificationPath(eventType, role)).toBe(inboxRoute(kind, role));
    }
  });

  it("opens shared work screens for team and conflict events", () => {
    for (const role of ["customer", "professional", "owner"] as const) {
      expect(notificationPath("team.invite_accepted", role)).toBe("/professionals");
      expect(notificationPath("recurrence.conflict", role)).toBe("/recurrence-conflicts");
    }
  });
});
