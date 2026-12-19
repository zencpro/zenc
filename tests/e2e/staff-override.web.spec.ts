import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { json } from "./customer-helpers";

const ownerId = "55555555-5555-4555-8555-555555555555";
const shop = "11111111-1111-4111-8111-111111111111";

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

const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);

async function mockOwnerRest(page: Page, calls: Record<string, unknown>, bookFails = false, options: { matches?: unknown[]; nobodyOffers?: boolean } = {}) {
  const customers: Array<{ active: boolean; archived_at: null; email: string | null; full_name: string; id: string; phone: string | null; shop_id: string; user_id: null }> = [
    { active: true, archived_at: null, email: "ana@x.com", full_name: "Ana Customer", id: "c1", phone: null, shop_id: shop, user_id: null },
    { active: true, archived_at: null, email: null, full_name: "Caio Customer", id: "c2", phone: "11999990000", shop_id: shop, user_id: null },
  ];

  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/rpc/list_owner_professionals")) return json(route, [{ active: true, archived_at: null, id: "b1", name: "Bruno Professional", shop_id: shop, user_id: null }]);
    if (path.endsWith("/customers")) return json(route, customers);
    // The customer step searches on the server.
    if (path.endsWith("/rpc/search_shop_customers")) return json(route, customers.map((c) => ({ email: c.email, full_name: c.full_name, has_account: false, id: c.id, phone: c.phone })));
    if (path.endsWith("/rpc/find_customers_by_name")) return json(route, options.matches ?? []);
    if (path.endsWith("/rpc/owner_find_or_create_customer")) {
      calls.create = route.request().postDataJSON();
      customers.push({ active: true, archived_at: null, email: null, full_name: "Zeca Walk-in", id: "c3", phone: null, shop_id: shop, user_id: null });

      return json(route, [{ full_name: "Zeca Walk-in", has_account: false, id: "c3" }]);
    }
    if (path.endsWith("/services")) return json(route, [{ active: true, archived_at: null, description: null, duration_minutes: 30, id: "s1", is_standard: true, name: "Cut", price_cents: 4000, shop_id: shop }]);
    if (path.endsWith("/professional_services")) {
      if (options.nobodyOffers) return json(route, []);

      return json(route, [{ active: true, archived_at: null, professional_id: "b1", duration_override_minutes: null, id: "bs1", price_override_cents: null, service_id: "s1", shop_id: shop }]);
    }
    if (path.endsWith("/rpc/get_available_slots")) {
      calls.slots = route.request().postDataJSON();

      return json(route, [{ ends_at: new Date(slotStart.getTime() + 30 * 60 * 1000).toISOString(), local_date: "2026-10-01", local_time: "10:30:00", starts_at: slotStart.toISOString() }]);
    }
    if (path.endsWith("/rpc/list_staff_day_slots")) {
      calls.staffSlots = route.request().postDataJSON();

      return json(route, [
        { ends_at: new Date(slotStart.getTime() + 30 * 60 * 1000).toISOString(), local_date: "2026-10-01", local_time: "10:30:00", occupant_count: 0, occupant_first_name: null, occupied: false, starts_at: slotStart.toISOString() },
        { ends_at: new Date(slotStart.getTime() + 60 * 60 * 1000).toISOString(), local_date: "2026-10-01", local_time: "11:00:00", occupant_count: 1, occupant_first_name: "Ana", occupied: true, starts_at: new Date(slotStart.getTime() + 30 * 60 * 1000).toISOString() },
      ]);
    }
    if (path.endsWith("/rpc/check_staff_booking")) {
      calls.check = route.request().postDataJSON();

      return json(route, ["outside_hours"]);
    }
    if (path.endsWith("/rpc/list_owner_agenda") || path.endsWith("/rpc/list_owner_agenda_overrides")) return json(route, []);
    if (path.endsWith("/rpc/book_appointment")) {
      calls.book = route.request().postDataJSON();
      if (bookFails) return json(route, { code: "P0001", message: "SLOT_UNAVAILABLE" }, 400);

      return json(route, [{
        professional_buffer_minutes_snapshot: 0, professional_id: "b1", professional_service_id: "bs1", created_at: "2026-10-01T10:00:00Z", customer_id: "c1",
        ends_at: slotStart.toISOString(), id: "appt-new", notes: null, occupied_until: slotStart.toISOString(), service_duration_minutes_snapshot: 30,
        service_id: "s1", service_name_snapshot: "Cut", service_price_cents_snapshot: 4000, shop_id: shop, source: "owner",
        starts_at: slotStart.toISOString(), status: "scheduled", updated_at: "2026-10-01T10:00:00Z",
      }]);
    }
    await route.abort();
  });
}

async function toTimeStep(page: Page) {
  await page.goto("/appointment-form");
  await page.getByTestId("option-c1").click();
  await page.getByTestId("option-s1").click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("owner-continue").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 5 of 7 · Time");
}

test("the owner sees an occupied time with who is there, and books it after confirming", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await toTimeStep(page);

  // The busy times start hidden: only the customer grid.
  await expect(page.getByRole("button", { name: /10:30/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /11:00/ })).toHaveCount(0);
  await page.getByRole("switch").click();
  await expect(page.getByText("Ana", { exact: true })).toBeVisible();
  await expect(page.getByTestId("staff-busy-legend")).toBeVisible();
  const boxes = await page.locator('[data-testid^="time-slot-"][role="button"]').evaluateAll((els) => els.map((el) => ({ bg: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderTopStyle, h: Math.round(el.getBoundingClientRect().height) })));
  expect(new Set(boxes.map((box) => box.h)).size).toBe(1);
  expect(boxes.some((box) => box.border === "solid" && box.bg !== "rgba(0, 0, 0, 0)")).toBe(true);
  await page.getByRole("button", { name: /11:00/ }).click();
  await expect(page.getByText("This time already has an appointment. Book anyway?")).toBeVisible();
  await page.getByTestId("override-cancel").click();
  await expect(page.getByTestId("owner-continue")).toBeDisabled();

  await page.getByRole("button", { name: /11:00/ }).click();
  await page.getByTestId("override-confirm").click();
  await page.getByTestId("owner-form-create").click();

  await expect(page).toHaveURL(/\/agenda/);
  expect(calls.book).toMatchObject({ source: "owner", target_override: true });
});

test("a free time books without the override", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await toTimeStep(page);

  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("owner-continue").click();
  await page.getByTestId("owner-form-create").click();

  await expect(page).toHaveURL(/\/agenda/);
  expect(calls.book).not.toHaveProperty("target_override");
});

test("Another time: a start outside the hours is checked, confirmed and booked", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await toTimeStep(page);

  await page.getByTestId("other-time-open").click();
  await page.getByTestId("other-time-input").fill("0735");
  await page.getByTestId("other-time-use").click();
  await expect(page.getByText("Outside opening hours. Book anyway?")).toBeVisible();
  expect(calls.check).toMatchObject({ target_professional_id: "b1", target_professional_service_id: "bs1" });

  await page.getByTestId("override-confirm").click();
  await page.getByTestId("owner-form-create").click();

  await expect(page).toHaveURL(/\/agenda/);
  expect(calls.book).toMatchObject({ target_override: true });
});

test("a time that was taken meanwhile asks instead of failing", async ({ page }) => {
  const calls: Record<string, unknown> = {};
  let first = true;

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  // The server answers the first booking with the confirmation request, then accepts the confirmed one.
  await page.route("**/rest/v1/rpc/book_appointment", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;

    if (first && !body.target_override) {
      first = false;

      return json(route, { code: "P0065", details: "occupied", message: "BOOKING_NEEDS_CONFIRMATION" }, 400);
    }
    calls.book = body;

    return json(route, [{ professional_buffer_minutes_snapshot: 0, professional_id: "b1", professional_service_id: "bs1", created_at: "2026-10-01T10:00:00Z", customer_id: "c1", ends_at: slotStart.toISOString(), id: "appt-new", notes: null, occupied_until: slotStart.toISOString(), service_duration_minutes_snapshot: 30, service_id: "s1", service_name_snapshot: "Cut", service_price_cents_snapshot: 4000, shop_id: shop, source: "owner", starts_at: slotStart.toISOString(), status: "scheduled", updated_at: "2026-10-01T10:00:00Z" }]);
  });
  await toTimeStep(page);

  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("owner-continue").click();
  await page.getByTestId("owner-form-create").click();
  await expect(page.getByText("This time already has an appointment. Book anyway?")).toBeVisible();
  await page.getByTestId("override-confirm").click();

  await expect(page).toHaveURL(/\/agenda/);
  expect(calls.book).toMatchObject({ target_override: true });
});

test("the browser Back goes back one step of the wizard, not out of it", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await toTimeStep(page);

  await page.goBack();
  await expect(page.getByTestId("step-label")).toHaveText("Step 4 of 7 · Date");
  await page.goBack();
  await expect(page.getByTestId("step-label")).toHaveText("Step 3 of 7 · Professional");
  // The on-screen arrow and the browser Back stay in step with each other.
  await page.getByRole("button", { name: /back/i }).first().click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 2 of 7 · Service");
  await page.goBack();
  await expect(page.getByTestId("step-label")).toHaveText("Step 1 of 7 · Customer");
});
