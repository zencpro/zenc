import type { Page } from "@playwright/test";

import { json, mockCustomerRest, professionalId, professionalServiceId, signInAsCustomer } from "./customer-helpers";
import { expect, test } from "./fixtures";

const ownerId = "55555555-5555-4555-8555-555555555555";
const shop = "11111111-1111-4111-8111-111111111111";
const SQ = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);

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

test("the owner creates a price-on-request service: no price, estimated duration", async ({ page }) => {
  const calls: { created: unknown[] } = { created: [] };

  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/rpc/list_owner_professionals")) return json(route, []);
    if (path.endsWith("/professional_services")) return json(route, []);
    if (path.endsWith("/services") && method === "GET") return json(route, [{ active: true, archived_at: null, description: null, duration_minutes: 60, id: SQ, is_standard: false, name: "Tranças", price_cents: null, price_on_request: true, shop_id: shop }]);
    if (path.endsWith("/services") && method === "POST") {
      calls.created.push(route.request().postDataJSON());

      return json(route, { active: true, archived_at: null, description: null, duration_minutes: 60, id: SQ, is_standard: false, name: "Tranças", price_cents: null, price_on_request: true, shop_id: shop });
    }
    await route.abort();
  });

  await page.goto("/service-form");
  await page.getByTestId("service-name").fill("Tranças");
  await expect(page.getByTestId("service-price")).toBeVisible();
  await page.getByTestId("service-price-on-request").click();
  await expect(page.getByTestId("service-price")).toHaveCount(0);
  await expect(page.getByText("Estimated duration in minutes")).toBeVisible();
  await expect(page.getByText("The customer books a time and you agree the price on WhatsApp before confirming.")).toBeVisible();
  await page.getByTestId("service-save").click();

  await expect.poll(() => calls.created.length).toBe(1);
  expect(calls.created[0]).toMatchObject({ name: "Tranças", price_cents: null, price_on_request: true, shop_id: shop });

  // the list says so
  await page.goto("/services");
  await expect(page.getByTestId(`owner-service-${SQ}`)).toContainText("60 min · On request");
});

test("the customer books it as 'On request', with the notice, and no price is sent", async ({ page }) => {
  const books: unknown[] = [];
  const slot = { ends_at: new Date(slotStart.getTime() + 60 * 60 * 1000).toISOString(), local_date: "2026-12-04", local_time: "10:30:00", starts_at: slotStart.toISOString() };

  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    if (url.pathname.endsWith("/professional_services")) {
      await json(route, [{ duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, service_id: "service-1", services: { duration_minutes: 60, name: "Tranças", price_cents: null, price_on_request: true } }]);

      return true;
    }
    if (url.pathname.endsWith("/rpc/get_available_slots")) {
      await json(route, [slot]);

      return true;
    }
    if (url.pathname.endsWith("/rpc/list_unavailable_dates")) {
      await json(route, []);

      return true;
    }
    if (url.pathname.endsWith("/rpc/book_appointment")) {
      books.push(route.request().postDataJSON());
      await json(route, [{ created_at: "2026-12-01T10:00:00Z", customer_id: "c", ends_at: slot.ends_at, id: "a1", notes: null, occupied_until: slot.ends_at, price_on_request: true, professional_buffer_minutes_snapshot: 0, professional_id: professionalId, professional_service_id: professionalServiceId, service_duration_minutes_snapshot: 60, service_id: "service-1", service_name_snapshot: "Tranças", service_price_cents_snapshot: null, shop_id: shop, source: "customer", starts_at: slot.starts_at, status: "scheduled", updated_at: "2026-12-01T10:00:00Z" }]);

      return true;
    }
  });

  await page.goto("/book");
  await page.getByRole("button", { name: "Browser Professional" }).click();
  const card = page.getByRole("button", { name: "Tranças" });

  await expect(card).toContainText("On request");
  await expect(card).not.toContainText("R$");
  await card.click();
  await expect(page.getByTestId("month-calendar-title")).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("book-time-continue").click();

  await expect(page.getByTestId("booking-summary")).toContainText("On request");
  await expect(page.getByTestId("price-on-request-notice")).toHaveText("The business will contact you on WhatsApp to agree the price. Your time is held, waiting for confirmation.");
  await page.getByRole("button", { name: "Confirm booking" }).click();

  await expect.poll(() => books.length).toBe(1);
  expect(books[0]).toEqual({ customer_id: expect.any(String), notes: null, professional_service_id: professionalServiceId, source: "customer", starts_at: slotStart.toISOString() });
});

const appointment = (over: Record<string, unknown> = {}) => ({
  created_at: "2026-12-01T10:00:00Z", customer_id: "c1", customer_name: "Ana Customer", customer_package_id: null, customer_phone: "11988887777",
  ends_at: new Date(slotStart.getTime() + 60 * 60 * 1000).toISOString(), id: "a1", notes: null, occupied_until: new Date(slotStart.getTime() + 60 * 60 * 1000).toISOString(),
  package_completed_before: 0, package_name: null, package_paid: false, price_on_request: true, professional_buffer_minutes_snapshot: 0, professional_id: "b1", professional_name: "Bruno Professional",
  professional_service_id: "bs1", service_duration_minutes_snapshot: 60, service_id: SQ, service_name_snapshot: "Tranças", service_price_cents_snapshot: null, shop_id: shop, source: "customer",
  starts_at: slotStart.toISOString(), status: "scheduled", updated_at: "2026-12-01T10:00:00Z", ...over,
});

async function mockOwnerAgenda(page: Page, state: { calls: unknown[]; error: { code: string; message: string } | null; row: Record<string, unknown> }) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop, name: "Studio Zenc" }]);
    if (path.endsWith("/rpc/list_owner_agenda")) return json(route, [state.row]);
    if (path.endsWith("/rpc/list_owner_agenda_overrides") || path.endsWith("/schedule_overrides")) return json(route, []);
    if (path.endsWith("/rpc/set_appointment_price")) {
      state.calls.push(route.request().postDataJSON());
      if (state.error) return json(route, state.error, 400);
      state.row = { ...state.row, service_duration_minutes_snapshot: 90, service_price_cents_snapshot: 8000, status: "confirmed" };

      return json(route, [state.row]);
    }
    await route.abort();
  });
}

test("the owner sets the price and duration to confirm; the WhatsApp message is pre-filled; the price can be corrected afterwards", async ({ page }) => {
  const localDate = new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo", year: "numeric" }).format(slotStart);
  const state = { calls: [] as unknown[], error: null as { code: string; message: string } | null, row: appointment() };

  await signInAsOwner(page);
  await mockOwnerAgenda(page, state);
  await page.goto(`/agenda?date=${localDate}`);

  await expect(page.getByTestId("owner-price-tag-a1")).toHaveText("On request");
  await expect(page.getByTestId("owner-confirm-a1")).toHaveText("Set price and confirm");

  // the sheet: no price yet, the WhatsApp to agree it is pre-filled
  await page.getByTestId("owner-appointment-card-a1").click();
  await expect(page.getByTestId("owner-sheet")).toContainText("Tranças · On request");
  const whatsapp = page.getByTestId("owner-appt-whatsapp-price-a1");

  await expect(whatsapp).toBeVisible();
  expect(decodeURIComponent((await whatsapp.getAttribute("href")) ?? "")).toContain("This is Shop, about your Tranças appointment on");
  await page.getByTestId("owner-sheet-close").click();

  // a duration that does not fit is explained and keeps the pop-up open
  await page.getByTestId("owner-confirm-a1").click();
  await expect(page.getByTestId("price-prompt")).toBeVisible();
  await expect(page.getByTestId("price-prompt-submit")).toBeDisabled();
  await expect(page.getByTestId("price-prompt-duration")).toHaveValue("60");
  state.error = { code: "P0055", message: "APPOINTMENT_DURATION_UNAVAILABLE" };
  await page.getByTestId("price-prompt-price").fill("8000");
  await page.getByTestId("price-prompt-duration").fill("600");
  await page.getByTestId("price-prompt-submit").click();
  await expect(page.getByTestId("price-prompt-error")).toHaveText("That length does not fit the agenda.");

  state.error = null;
  await page.getByTestId("price-prompt-duration").fill("90");
  await page.getByTestId("price-prompt-submit").click();
  await expect(page.getByTestId("price-prompt")).toHaveCount(0);
  expect(state.calls.at(-1)).toEqual({ target_appointment_id: "a1", target_confirm: true, target_duration_minutes: 90, target_price_cents: 8000 });

  // confirmed at the agreed price: no tag, and "Correct price" is offered until it is completed
  await expect(page.getByTestId("owner-price-tag-a1")).toHaveCount(0);
  await page.getByTestId("owner-appointment-card-a1").click();
  await expect(page.getByTestId("owner-sheet")).toContainText("Tranças · R$ 80,00");
  await page.getByTestId("owner-correct-price-a1").click();
  await expect(page.getByTestId("price-prompt-price")).toHaveValue("R$ 80,00");
  await page.getByTestId("price-prompt-price").fill("9000");
  await page.getByTestId("price-prompt-submit").click();
  await expect(page.getByTestId("price-prompt")).toHaveCount(0);
  expect(state.calls.at(-1)).toEqual({ target_appointment_id: "a1", target_confirm: false, target_duration_minutes: null, target_price_cents: 9000 });
});

test("a normal appointment confirms straight away, with no tag", async ({ page }) => {
  const localDate = new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo", year: "numeric" }).format(slotStart);
  const state = { calls: [] as unknown[], error: null, row: appointment({ price_on_request: false, service_price_cents_snapshot: 4000 }) };
  const statusCalls: unknown[] = [];

  await signInAsOwner(page);
  await mockOwnerAgenda(page, state);
  await page.route("**/rest/v1/rpc/set_owner_appointment_status", (route) => {
    statusCalls.push(route.request().postDataJSON());

    return json(route, [{ ...state.row, status: "confirmed" }]);
  });
  await page.goto(`/agenda?date=${localDate}`);

  await expect(page.getByTestId("owner-price-tag-a1")).toHaveCount(0);
  await page.getByTestId("owner-confirm-a1").click();
  await expect.poll(() => statusCalls.length).toBe(1);
  expect(state.calls).toEqual([]);
});
