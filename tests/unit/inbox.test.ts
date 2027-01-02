import { countUnread, deleteNotifications, listNotifications, markRead } from "../../src/features/notifications/inbox-api";
import { inboxRoute, notificationsPath, routeAudience } from "../../src/features/notifications/inbox-route";
import { inboxText } from "../../src/features/notifications/inbox-text";

function makeListSupabase(rows: unknown[] = []) {
  const limit = jest.fn().mockResolvedValue({ data: rows, error: null });
  const order = jest.fn().mockReturnValue({ limit });
  const or = jest.fn().mockReturnValue({ order });
  const eq = jest.fn().mockReturnValue({ or, order });
  const select = jest.fn().mockReturnValue({ eq, or, order });
  const from = jest.fn().mockReturnValue({ select });

  return { eq, from, limit, or, order, select };
}

it("maps rows", async () => {
  const supabase = makeListSupabase([
    { appointment_id: "a1", created_at: "2026-10-20T10:00:00Z", id: "n1", kind: "appointment_cancelled", params: { professional_name: "Bia", customer_name: "Ana", service_name: "Cut", starts_at: "2026-10-21T13:00:00Z" }, read_at: null },
  ]);

  const [item] = await listNotifications(supabase as never, "s1", 50, "work");

  expect(item).toEqual({
    appointmentId: "a1", createdAt: "2026-10-20T10:00:00Z", id: "n1", kind: "appointment_cancelled",
    params: { amountCents: null, priceOnRequest: false, professionalName: "Bia", professionalNames: "", customerName: "Ana", intervalWeeks: null, packageName: "", paidOn: "", serviceName: "Cut", startsAt: "2026-10-21T13:00:00Z" }, readAt: null,
  });
  expect(supabase.from).toHaveBeenCalledWith("notifications");
  expect(supabase.eq).toHaveBeenCalledWith("audience", "work");
  expect(supabase.or).toHaveBeenCalledWith("shop_id.eq.s1,shop_id.is.null");
});

it("filters personal notifications by audience only without shop scope", async () => {
  const supabase = makeListSupabase([]);

  await listNotifications(supabase as never, "s1");

  expect(supabase.eq).toHaveBeenCalledWith("audience", "personal");
  expect(supabase.or).not.toHaveBeenCalled();
});

it("filters work notifications without a shop by audience only", async () => {
  const supabase = makeListSupabase([]);

  await listNotifications(supabase as never, null, 20, "work");

  expect(supabase.eq).toHaveBeenCalledWith("audience", "work");
  expect(supabase.or).not.toHaveBeenCalled();
  expect(supabase.limit).toHaveBeenCalledWith(20);
});

it("counts, marks, and deletes with p_audience", async () => {
  const rpc = jest.fn()
    .mockResolvedValueOnce({ data: 3, error: null })
    .mockResolvedValueOnce({ data: 4, error: null })
    .mockResolvedValueOnce({ data: 2, error: null })
    .mockResolvedValueOnce({ data: 1, error: null });

  expect(await countUnread({ rpc } as never, "s1", "work")).toBe(3);
  expect(rpc).toHaveBeenNthCalledWith(1, "count_unread_notifications", { p_audience: "work", p_shop_id: "s1" });

  expect(await countUnread({ rpc } as never, null)).toBe(4);
  expect(rpc).toHaveBeenNthCalledWith(2, "count_unread_notifications", { p_audience: "personal", p_shop_id: null });

  expect(await markRead({ rpc } as never, ["n1"])).toBe(2);
  expect(rpc).toHaveBeenNthCalledWith(3, "mark_notifications_read", { p_audience: "personal", p_shop_id: null, target_ids: ["n1"] });

  expect(await deleteNotifications({ rpc } as never, undefined, "s1", "work")).toBe(1);
  expect(rpc).toHaveBeenNthCalledWith(4, "delete_notifications", { p_audience: "work", p_shop_id: "s1", target_ids: null });
});

it("classifies audience from route group or path", () => {
  expect(routeAudience("(owner)")).toBe("work");
  expect(routeAudience("(professional)")).toBe("work");
  expect(routeAudience("/agenda")).toBe("work");
  expect(routeAudience("/agenda?date=2026-12-31")).toBe("work");
  expect(routeAudience("/owner-notifications")).toBe("work");
  expect(routeAudience("/my-agenda")).toBe("work");
  expect(routeAudience("/my-profile/account")).toBe("work");
  expect(routeAudience("/clients/c1")).toBe("work");
  expect(routeAudience("/professional-notifications")).toBe("work");
  expect(routeAudience("(customer)")).toBe("personal");
  expect(routeAudience("/")).toBe("personal");
  expect(routeAudience("/home")).toBe("personal");
  expect(routeAudience("/business")).toBe("personal");
  expect(routeAudience("/notifications")).toBe("personal");
  expect(routeAudience("/appointments")).toBe("personal");
  expect(routeAudience("/me/account")).toBe("personal");
});

it("has text keys for every kind", () => {
  expect(inboxText("appointment_confirmed")).toEqual({ bodyKey: "notifications.appointment_confirmed.body", titleKey: "notifications.appointment_confirmed.title" });
});

it("routes appointment events to the role's agenda", () => {
  expect(inboxRoute("appointment_confirmed", "customer")).toBe("/appointments");
  expect(inboxRoute("appointment_awaiting_confirmation", "professional")).toBe("/my-agenda");
  expect(inboxRoute("appointment_cancelled", "owner")).toBe("/agenda");
});

it("gives each role its own notifications URL", () => {
  expect(notificationsPath("customer")).toBe("/notifications");
  expect(notificationsPath("professional")).toBe("/professional-notifications");
  expect(notificationsPath("owner")).toBe("/owner-notifications");
});

it("routes recurrence notifications", () => {
  expect(inboxRoute("recurrence_requested", "professional")).toBe("/my-profile/recurrence");
  expect(inboxRoute("recurrence_requested", "owner")).toBe("/monthly-customers");
  expect(inboxRoute("recurrence_accepted", "customer")).toBe("/me/recurrence");
  expect(inboxRoute("recurrence_cancel_requested", "owner")).toBe("/monthly-customers");
  expect(inboxRoute("recurrence_cancel_requested", "professional")).toBe("/my-profile/recurrence");
  expect(inboxRoute("recurrence_cancel_accepted", "customer")).toBe("/me/recurrence");
  expect(inboxRoute("recurrence_cancel_declined", "customer")).toBe("/me/recurrence");
});

it("opens the appointment on its day for staff", () => {
  const target = { appointmentId: "a1", startsAt: "2026-11-20T15:00:00Z" };

  expect(inboxRoute("appointment_awaiting_confirmation", "professional", target)).toBe("/my-agenda?date=2026-11-20&open=a1");
  expect(inboxRoute("appointment_cancelled", "owner", target)).toBe("/agenda?date=2026-11-20&open=a1");
});

it("uses the shop-local day, not the UTC one", () => {
  // 01:30 UTC on the 21st is still the 20th in the shop's time zone (UTC-3).
  expect(inboxRoute("appointment_booked", "owner", { appointmentId: "a1", startsAt: "2026-11-21T01:30:00Z" })).toBe("/agenda?date=2026-11-20&open=a1");
});

it("keeps the role's agenda when the row has no appointment or no time", () => {
  expect(inboxRoute("appointment_booked", "owner", { appointmentId: null, startsAt: "2026-11-20T15:00:00Z" })).toBe("/agenda");
  expect(inboxRoute("appointment_booked", "owner", { appointmentId: "a1", startsAt: "" })).toBe("/agenda");
});

it("does not deep-link customers, recurrence or payouts", () => {
  const target = { appointmentId: "a1", startsAt: "2026-11-20T15:00:00Z" };

  expect(inboxRoute("appointment_confirmed", "customer", target)).toBe("/appointments");
  expect(inboxRoute("recurrence_requested", "owner", target)).toBe("/monthly-customers");
  expect(inboxRoute("payout_paid", "professional", target)).toBe("/my-profile/compensation");
});
