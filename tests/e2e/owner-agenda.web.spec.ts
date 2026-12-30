import { openOwnerCard } from "./agenda-helpers";
import { defaultShop, expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { deriveTheme } from "../../src/lib/design/theme/derive";
import { appointmentRow, json } from "./customer-helpers";

const ownerId = "55555555-5555-4555-8555-555555555555";

async function signInAsOwner(page: Page) {
  await page.addInitScript(({ id }) => {
    const now = Math.floor(Date.now() / 1000);
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: id }))}.`;
    const session = JSON.stringify({ access_token: token, expires_at: now + 3600, expires_in: 3600, refresh_token: "e2e-refresh-token", token_type: "bearer", user: { id } });
    localStorage.setItem("sb-example-auth-token", session);
    localStorage.setItem("sb-127-auth-token", session);
  }, { id: ownerId });
}

// Starts "now" so the shop-local date is today's, the agenda's default day.
const agendaRow = (overrides: Record<string, unknown> = {}) => ({
  ...appointmentRow({ id: "appt-1", starts_at: new Date().toISOString(), ...overrides }),
  professional_name: "Bruno Professional", customer_name: "Ana Customer",
});

async function mockOwnerRest(page: Page, state: { agendaDates?: string[]; calls: Record<string, unknown>; noOverrides?: boolean; onAgenda?: (body: { page_offset?: number; range_start: string }) => unknown[] | null; rows: unknown[]; slots?: unknown[] }) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: "11111111-1111-4111-8111-111111111111" }]);
    if (path.endsWith("/rpc/list_agenda_dates")) return json(route, state.agendaDates ?? []);
    if (path.endsWith("/rpc/list_owner_agenda")) {
      const body = (route.request().postDataJSON() ?? {}) as { page_offset?: number; range_start: string };
      const custom = state.onAgenda?.(body);
      return json(route, custom ?? state.rows);
    }
    if (path.endsWith("/rpc/list_owner_agenda_overrides")) {
      if (state.noOverrides) return json(route, []);

      return json(route, [{ professional_id: "b1", professional_name: "Bruno Professional", end_time: "13:00:00", id: "ov-1", kind: "block", local_date: "2026-10-01", start_time: "12:00:00" }]);
    }
    if (path.endsWith("/rpc/get_available_slots")) return json(route, state.slots ?? []);
    if (path.endsWith("/rpc/list_staff_day_slots")) return json(route, []);
    if (path.endsWith("/rpc/reschedule_appointment")) {
      state.calls.reschedule = route.request().postDataJSON();
      return json(route, [agendaRow()]);
    }
    if (path.endsWith("/rpc/set_owner_appointment_status")) {
      state.calls.status = route.request().postDataJSON();
      return json(route, [agendaRow({ status: "completed" })]);
    }
    if (path.endsWith("/rpc/cancel_appointment")) {
      state.calls.cancel = route.request().postDataJSON();
      return json(route, [agendaRow({ status: "cancelled" })]);
    }
    await route.abort();
  });
}

test("the owner agenda lists appointments and time off with status badges", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, { calls: {}, rows: [agendaRow()] });

  await page.goto("/agenda");
  await expect(page.getByRole("heading", { name: "Day calendar" })).toBeVisible();
  const card = page.getByTestId("owner-appointment-appt-1");
  await expect(card).toContainText("Ana Customer");
  await expect(card).toContainText("Bruno Professional");
  await expect(card).toContainText("Scheduled");
  await expect(card).not.toContainText("R$");
  await expect(page.getByTestId("owner-override-ov-1")).toContainText("12:00–13:00");
});

test("the owner completes and cancels from the agenda", async ({ page }) => {
  const state = { calls: {} as Record<string, unknown>, rows: [agendaRow()] };

  await signInAsOwner(page);
  await mockOwnerRest(page, state);

  await page.goto("/agenda");
  await page.getByTestId("owner-complete-appt-1").click();
  await expect.poll(() => state.calls.status).toEqual({ appointment_id: "appt-1", new_status: "completed" });
  await expect(page.getByText("Appointment updated.")).toBeVisible();

  await openOwnerCard(page);
  await page.getByTestId("owner-cancel-appt-1").click(); // opens the confirmation dialog
  expect(state.calls.cancel).toBeUndefined();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect.poll(() => state.calls.cancel).toEqual({ appointment_id: "appt-1" });
  await expect(page.getByText("Appointment cancelled.")).toBeVisible();
});

test("an empty range shows the empty state and the Agendar button opens the type step, and Serviço comum the form", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, { calls: {}, noOverrides: true, rows: [] });

  await page.goto("/agenda");
  await expect(page.getByText("No appointments in this range.")).toBeVisible();
  await page.getByTestId("owner-new-appointment").click();
  await expect(page).toHaveURL(/\/book-type/);
  await page.getByTestId("booking-type-service").click();
  await expect(page).toHaveURL(/\/appointment-form/);
});

const nextDay = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

test("the date field arrows step by the selected view and ask for the matching range", async ({ page }) => {
  const ranges: string[] = [];

  await signInAsOwner(page);
  await mockOwnerRest(page, { calls: {}, noOverrides: true, rows: [] });
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc/list_owner_agenda")) ranges.push((request.postDataJSON() as { range_start: string }).range_start);
  });

  await page.goto("/agenda");
  await expect(page.getByRole("heading", { name: "Day calendar" })).toBeVisible();
  await expect.poll(() => ranges.length).toBeGreaterThan(0);
  const start = ranges.at(-1)!;

  await page.getByTestId("owner-agenda-date-next").click();
  await expect.poll(() => ranges.at(-1)).toBe(nextDay(start, 1));

  await page.getByTestId("owner-view-week").click();
  await expect(page.getByRole("heading", { name: "Week calendar" })).toBeVisible();
  await expect(page.getByLabel("Next week")).toBeVisible();
  const beforeWeek = ranges.at(-1)!;
  await page.getByTestId("owner-agenda-date-next").click();
  await expect.poll(() => ranges.at(-1)).toBe(nextDay(beforeWeek, 7));

  await page.getByTestId("owner-view-month").click();
  await expect(page.getByRole("heading", { name: "Month calendar" })).toBeVisible();
  await expect(page.getByLabel("Next month")).toBeVisible();
});

test("tapping the date opens the calendar pop-up; picking a day loads that day, past days included", async ({ page }) => {
  const ranges: string[] = [];

  await signInAsOwner(page);
  await mockOwnerRest(page, { calls: {}, noOverrides: true, rows: [] });
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc/list_owner_agenda")) ranges.push((request.postDataJSON() as { range_start: string }).range_start);
  });

  await page.goto("/agenda");
  await page.getByTestId("owner-agenda-date").click();
  await expect(page.getByTestId("date-picker")).toBeVisible();
  const first = page.locator('[data-testid^="date-picker-day-"]').first();
  const picked = ((await first.getAttribute("data-testid")) ?? "").replace("date-picker-day-", "");

  await first.click();
  await expect(page.getByTestId("date-picker")).toHaveCount(0);
  await expect.poll(() => ranges.at(-1)).toBe(picked);

  await page.getByTestId("owner-agenda-date").click();
  await page.getByTestId("date-picker-close").click();
  await expect(page.getByTestId("date-picker")).toHaveCount(0);
});

test("the owner pop-up has the customer's WhatsApp and phone and opens the customer", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, { calls: {}, rows: [agendaRow({ customer_phone: "11988887777" })] });

  await page.goto("/agenda");
  await openOwnerCard(page);
  await expect(page.getByTestId("owner-appt-whatsapp-appt-1")).toHaveAttribute("href", "https://wa.me/5511988887777");
  await expect(page.getByTestId("owner-appt-call-appt-1")).toHaveAttribute("href", "tel:+5511988887777");
  await page.getByTestId("owner-appointment-customer-appt-1").click();
  await expect(page).toHaveURL(/\/customer-detail\?id=/);
});

test("tapping outside the appointment pop-up closes it", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, { calls: {}, rows: [agendaRow()] });

  await page.goto("/agenda");
  await openOwnerCard(page);
  await expect(page.getByTestId("owner-sheet")).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.getByTestId("owner-sheet")).toHaveCount(0);
});

test("the owner confirms a scheduled appointment from its card", async ({ page }) => {
  const state = { calls: {} as Record<string, unknown>, rows: [agendaRow()] };

  await signInAsOwner(page);
  await mockOwnerRest(page, state);

  await page.goto("/agenda");
  await page.getByTestId("owner-confirm-appt-1").click();

  await expect.poll(() => state.calls.status).toEqual({ appointment_id: "appt-1", new_status: "confirmed" });
});

test("an agenda link with ?open= opens that appointment's pop-up once", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, { calls: {}, rows: [agendaRow()] });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

  await page.goto(`/agenda?date=${today}&open=appt-1`);

  await expect(page.getByTestId("owner-sheet")).toBeVisible();
  await expect(page.getByTestId("owner-sheet")).toContainText("Ana Customer");
  // The params are consumed once: closing the pop-up must not reopen it.
  await page.getByTestId("owner-sheet-close").click();
  await expect(page.getByTestId("owner-sheet")).toHaveCount(0);
});

test("the scheduled badge uses the default accent, and the shop's accent when it has one", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, { calls: {}, noOverrides: true, rows: [agendaRow()] });

  await page.goto("/agenda");
  const badge = page.getByTestId("owner-appointment-appt-1").getByText("Scheduled");

  await expect(badge).toBeVisible();
  expect(await badge.evaluate((node) => getComputedStyle(node).color)).toBe("rgb(219, 154, 52)");
});

test.describe("with a shop accent", () => {
  test.use({ shop: { ...defaultShop, theme_accent: "#2F6FDB" } });

  test("the scheduled badge follows the accent while confirmed stays green", async ({ page }) => {
    await signInAsOwner(page);
    await mockOwnerRest(page, { calls: {}, noOverrides: true, rows: [agendaRow(), agendaRow({ id: "appt-2", status: "confirmed" })] });

    await page.goto("/agenda");
    const accent = deriveTheme({ accent: "#2F6FDB" }).colors.accent;
    const rgb = `rgb(${[1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16)).join(", ")})`;

    await expect.poll(() => page.getByTestId("owner-appointment-appt-1").getByText("Scheduled").evaluate((node) => getComputedStyle(node).color)).toBe(rgb);
    const confirmed = await page.getByTestId("owner-appointment-appt-2").getByText("Confirmed").evaluate((node) => getComputedStyle(node).color);

    expect(confirmed).not.toBe(rgb);
  });
});

test("overlapping appointments are full-width cards, one below the other in start order", async ({ page }) => {
  const start = Date.now();
  const at = (minutes: number) => new Date(start + minutes * 60000).toISOString();

  await signInAsOwner(page);
  await mockOwnerRest(page, { calls: {}, noOverrides: true, rows: [agendaRow({ id: "appt-1", starts_at: at(0), ends_at: at(60) }), agendaRow({ id: "appt-2", starts_at: at(30), ends_at: at(90) })] });

  await page.goto("/agenda");
  const first = await page.getByTestId("owner-appointment-appt-1").boundingBox();
  const second = await page.getByTestId("owner-appointment-appt-2").boundingBox();

  expect(first && second).toBeTruthy();
  expect(Math.round(second!.width)).toBe(Math.round(first!.width));
  expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height);
  expect(second!.x).toBeCloseTo(first!.x, 0);
});

test("booking opened from a record, browser Back, then Agenda -> New appointment starts at the customer step", async ({ page }) => {
  const customerId = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";

  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: "11111111-1111-4111-8111-111111111111" }]);
    if (path.endsWith("/rpc/list_agenda_dates")) return json(route, []);
    if (path.endsWith("/rpc/list_owner_agenda")) return json(route, []);
    if (path.endsWith("/rpc/list_owner_agenda_overrides")) return json(route, []);
    if (path.endsWith("/rpc/list_owner_professionals")) return json(route, [{ active: true, id: "p1", name: "Bruno" }]);
    if (path.endsWith("/professional_services")) return json(route, [{ active: true, id: "ps1", professional_id: "p1", service_id: "s1" }]);
    if (path.endsWith("/services")) return json(route, [{ active: true, duration_minutes: 30, id: "s1", name: "Haircut", price_cents: 5000, price_on_request: false }]);
    if (path.endsWith("/service_categories")) return json(route, []);
    if (path.endsWith("/customers")) return json(route, [{ active: true, anonymized_at: null, archived_at: null, email: "ana@x.com", full_name: "Ana Souza", id: customerId, phone: "11988887777", shop_id: "11111111-1111-4111-8111-111111111111", user_id: null }]);
    if (path.endsWith("/rpc/search_shop_customers")) return json(route, [{ email: "ana@x.com", full_name: "Ana Souza", has_account: false, id: customerId, phone: "11988887777" }]);
    await route.abort();
  });

  await page.goto("/agenda");
  await expect(page.getByTestId("owner-new-appointment")).toBeVisible();
  await page.goto(`/appointment-form?customerId=${customerId}`);
  await expect(page.getByTestId("owner-service-list")).toBeVisible();
  await expect(page.getByTestId("owner-customer-search")).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/\/agenda/);
  await page.getByTestId("owner-new-appointment").click();
  await expect(page).toHaveURL(/\/book-type/);
  await page.getByTestId("booking-type-service").click();
  await expect(page).toHaveURL(/\/appointment-form/);
  await expect(page.getByTestId("owner-customer-search")).toBeVisible();
  await expect(page.getByTestId("owner-service-list")).toHaveCount(0);
});

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

test("the owner moves an appointment without PII in the URL, survives hard refresh, and sees the WhatsApp reminder", async ({ page }) => {
  const targetDay = inDays(2);
  const slotDate = inDays(3);
  const futureStart = `${targetDay}T13:00:00Z`;
  const futureEnd = `${targetDay}T13:30:00Z`;
  const slotStart = `${slotDate}T18:00:00Z`;
  const slotEnd = `${slotDate}T18:30:00Z`;
  const state = {
    calls: {} as Record<string, unknown>,
    noOverrides: true,
    rows: [agendaRow({ customer_phone: "11988887777", ends_at: futureEnd, starts_at: futureStart })],
    slots: [{ ends_at: slotEnd, local_date: slotDate, local_time: "15:00:00", starts_at: slotStart }],
  };

  await signInAsOwner(page);
  await mockOwnerRest(page, state);

  await page.goto(`/agenda?date=${targetDay}`);
  await openOwnerCard(page);
  await expect(page.getByTestId("owner-remind-appt-1")).toHaveAttribute("href", /https:\/\/wa\.me\/5511988887777\?text=/);
  await page.getByTestId("owner-move-appt-1").click();

  await expect(page).toHaveURL(/\/owner-move-appointment\?/);
  const moveUrl = new URL(page.url());
  expect(page.url()).not.toContain("Ana");
  expect(page.url()).not.toContain("customerName");
  expect(page.url()).not.toContain("11988887777");
  expect(page.url()).not.toContain("phone");
  expect(moveUrl.searchParams.get("date")).toBe(targetDay);
  await expect(page.getByTestId("move-current")).toContainText("Ana Customer");

  // Hard refresh of the move route loads the appointment by id and keeps working.
  await page.reload();
  await expect(page.getByTestId("move-current")).toContainText("Ana Customer");
  await page.getByTestId("move-continue").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 2 of 4 · Time");
  await page.getByTestId("time-slot-15:00").click();
  await page.getByTestId("move-continue").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 3 of 4 · Review");
  await page.getByTestId("move-confirm").click();

  await expect.poll(() => state.calls.reschedule).toEqual({ appointment_id: "appt-1", new_starts_at: new Date(slotStart).toISOString() });
  await expect(page).toHaveURL(/\/agenda/);
  await expect(page.getByText("Appointment moved.")).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get("moved")).toBeNull();
});

test("owner move finds an appointment past the first 100 rows", async ({ page }) => {
  const targetDay = inDays(2);
  const startIso = `${targetDay}T13:00:00Z`;
  const state = {
    calls: {} as Record<string, unknown>,
    noOverrides: true,
    onAgenda: ({ page_offset = 0 }: { page_offset?: number }) =>
      page_offset === 0
        ? Array.from({ length: 100 }, (_, i) => agendaRow({ id: `other-${i}`, starts_at: startIso }))
        : [agendaRow({ customer_name: "Dora Late", id: "appt-101", starts_at: startIso })],
    rows: [],
  };

  await signInAsOwner(page);
  await mockOwnerRest(page, state);

  await page.goto(`/owner-move-appointment?appointmentId=appt-101&date=${targetDay}&from=agenda`);
  await expect(page.getByTestId("move-current")).toContainText("Dora Late");
});
