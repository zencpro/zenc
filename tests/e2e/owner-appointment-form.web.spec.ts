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
    if (path.endsWith("/rpc/search_shop_customers")) {
      const term = String((route.request().postDataJSON() as { p_term: string }).p_term).toLowerCase();

      return json(route, customers.filter((c) => c.full_name.toLowerCase().includes(term)).map((c) => ({ email: c.email, full_name: c.full_name, has_account: false, id: c.id, phone: c.phone })));
    }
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

test("the owner books with the booking steps: customer, service, date, time, review, create", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/appointment-form");
  await expect(page.getByRole("heading", { name: "Choose the customer" })).toBeVisible();
  await expect(page.getByTestId("step-label")).toHaveText("Step 1 of 6 · Customer");
  // The old form controls are gone.
  await expect(page.getByTestId("owner-appointment-date")).toHaveCount(0);
  await expect(page.getByTestId("owner-form-load-times")).toHaveCount(0);

  // The customer list filters as the owner types; X stays inside on 320px phones and clears the field.
  await page.setViewportSize({ height: 640, width: 320 });
  await page.getByTestId("owner-customer-search").fill("caio");
  await expect(page.getByTestId("option-c1")).toHaveCount(0);
  await expect(page.getByTestId("owner-customer-search-clear")).toBeVisible();
  const bar = await page.getByTestId("owner-customer-search-box").boundingBox();
  const clear = await page.getByTestId("owner-customer-search-clear").boundingBox();
  expect(bar!.x + bar!.width - (clear!.x + clear!.width)).toBeGreaterThanOrEqual(12);
  await page.getByTestId("owner-customer-search-clear").click();
  await expect(page.getByTestId("owner-customer-search")).toHaveValue("");
  await page.setViewportSize({ height: 844, width: 390 });
  await page.getByTestId("option-c1").click();

  await expect(page.getByTestId("step-label")).toHaveText("Step 2 of 6 · Service");
  await expect(page.getByTestId("option-s1")).toContainText("Cut");
  await expect(page.getByTestId("option-s1")).not.toContainText("Bruno");
  await page.getByTestId("option-s1").click();

  await expect(page.getByTestId("step-label")).toHaveText("Step 3 of 6 · Professional");
  await expect(page.getByTestId("option-bs1")).toContainText("Bruno Professional");
  await page.getByTestId("option-bs1").click();

  await expect(page.getByTestId("step-label")).toHaveText("Step 4 of 6 · Date");
  await expect(page.getByTestId("month-calendar")).toBeVisible();
  await page.getByTestId("owner-continue").click();

  await expect(page.getByTestId("step-label")).toHaveText("Step 5 of 6 · Time");
  await expect(page.getByTestId("owner-continue")).toBeDisabled();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("owner-continue").click();

  await expect(page.getByTestId("step-label")).toHaveText("Step 6 of 6 · Review");
  const summary = page.getByTestId("owner-summary");

  await expect(summary).toContainText("Ana Customer");
  await expect(summary).toContainText("Bruno Professional");
  await expect(summary).toContainText("Cut");
  await expect(summary).toContainText("30 min");
  await expect(summary).toContainText(/R\$\s?40,00/);
  await page.getByTestId("owner-form-notes").fill("window seat");
  await page.getByTestId("owner-form-create").click();

  await expect(page).toHaveURL(/\/agenda/);
  await expect(page.getByText("Appointment created.")).toBeVisible();
  expect(calls.book).toEqual({ professional_service_id: "bs1", customer_id: "c1", notes: "window seat", source: "owner", starts_at: slotStart.toISOString() });
});

test("back steps back, a finished step is tappable, and the first step leaves", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  const back = () => page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();

  await page.goto("/agenda");
  await page.getByTestId("owner-new-appointment").click();
  await page.getByTestId("booking-type-service").click();
  await page.getByTestId("option-c1").click();
  await page.getByTestId("option-s1").click();
  await page.getByTestId("option-bs1").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 4 of 6 · Date");

  await back();
  await expect(page.getByTestId("step-label")).toHaveText("Step 3 of 6 · Professional");
  await page.getByTestId("step-customer").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 1 of 6 · Customer");
  // The first step leaves to the type step it was opened from, and that one to the agenda.
  await back();
  await expect(page).toHaveURL(/\/book-type/);
  await back();
  await expect(page).toHaveURL(/\/agenda/);
});

test("a time taken meanwhile returns to the time step with the error", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {}, true);

  await page.goto("/appointment-form");
  await page.getByTestId("option-c1").click();
  await page.getByTestId("option-s1").click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("owner-continue").click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("owner-continue").click();
  await page.getByTestId("owner-form-create").click();

  await expect(page.getByTestId("owner-book-error")).toHaveText("That time is no longer available.");
  await expect(page.getByTestId("step-label")).toHaveText("Step 5 of 6 · Time");
  await expect(page.getByTestId("owner-continue")).toBeDisabled();
});

test("the form opens on the customer step again after leaving it mid-way and after booking", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/agenda");
  await page.getByTestId("owner-new-appointment").click();
  await page.getByTestId("booking-type-service").click();
  await page.getByTestId("option-c1").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 2 of 6 · Service");

  // Leave mid-way (another tab) and open the form anew: it must start at step 1 with nothing chosen.
  await page.getByTestId("tab-revenue").click();
  await page.getByTestId("tab-agenda").click();
  await page.getByTestId("owner-new-appointment").click();
  await page.getByTestId("booking-type-service").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 1 of 6 · Customer");
  await expect(page.getByTestId("owner-customer-search")).toHaveValue("");

  // After finishing a booking, the next "new appointment" starts at step 1 too.
  await page.getByTestId("option-c1").click();
  await page.getByTestId("option-s1").click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("owner-continue").click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("owner-continue").click();
  await page.getByTestId("owner-form-create").click();
  await expect(page).toHaveURL(/\/agenda/);
  await page.getByTestId("owner-new-appointment").click();
  await page.getByTestId("booking-type-service").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 1 of 6 · Customer");
});

async function toReview(page: Page) {
  await page.getByTestId("option-s1").click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("owner-continue").click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("owner-continue").click();
}

test("the owner books a new customer who is just a name, without leaving the booking", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/appointment-form");
  await page.getByTestId("owner-new-customer").click();
  await page.getByTestId("owner-new-customer-name").fill("Zeca Walk-in");
  await page.getByTestId("owner-new-customer-customer-continue").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 2 of 6 · Service");
  expect(calls.create).toEqual({ target_email: null, target_name: "Zeca Walk-in", target_phone: null, target_shop_id: shop });

  await toReview(page);
  await expect(page.getByTestId("owner-summary")).toContainText("Zeca Walk-in");
  await page.getByTestId("owner-form-create").click();
  await expect(page.getByText("Appointment created.")).toBeVisible();
  expect(calls.book).toMatchObject({ customer_id: "c3" });
});

test("a name that already exists is offered before creating another", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls, false, { matches: [{ full_name: "Caio Customer", id: "c2", phone: "11999990000" }] });

  await page.goto("/appointment-form");
  await page.getByTestId("owner-new-customer").click();
  await page.getByTestId("owner-new-customer-name").fill("caio customer");
  await page.getByTestId("owner-new-customer-customer-continue").click();
  await page.getByText("Use this customer").click();
  await toReview(page);
  await expect(page.getByTestId("owner-summary")).toContainText("Caio Customer");
  await page.getByTestId("owner-form-create").click();
  await expect(page.getByText("Appointment created.")).toBeVisible();
  expect(calls.create).toBeUndefined();
  expect(calls.book).toMatchObject({ customer_id: "c2" });
});

test("with nobody offering a service the form says so and leads to the professionals", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {}, false, { nobodyOffers: true });

  await page.goto("/appointment-form");
  await expect(page.getByText("No professional has services to book.")).toBeVisible();
  await page.getByTestId("owner-assign-services").click();
  await expect(page).toHaveURL(/\/professionals/);
});

test("with categories the owner picks one before the service, and Back returns to them", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("**/rest/v1/service_categories**", (route) => json(route, [{ id: "hair", name: "Hair", position: 1, service_category_links: [{ service_id: "s1" }] }]));

  await page.goto("/appointment-form");
  await page.getByTestId("option-c1").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 2 of 7 · Category");
  await expect(page.getByTestId("category-card-hair")).toHaveText("Hair · 1 service");
  await page.getByTestId("category-card-hair").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 3 of 7 · Service");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByTestId("category-card-all")).toBeVisible();
  await page.getByTestId("category-card-all").click();
  await page.getByTestId("option-s1").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 4 of 7 · Professional");
});

test("owner booking on a future day jumps the agenda to that day", async ({ page }) => {
  const futureStart = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  const futureDate = futureStart.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const agendaRanges: string[] = [];

  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("**/rest/v1/rpc/get_available_slots", (route) =>
    json(route, [{ ends_at: new Date(futureStart.getTime() + 30 * 60 * 1000).toISOString(), local_date: futureDate, local_time: "10:30:00", starts_at: futureStart.toISOString() }]),
  );
  await page.route("**/rest/v1/rpc/list_owner_agenda", (route) => {
    const body = (route.request().postDataJSON() ?? {}) as { range_start?: string };
    if (body.range_start) agendaRanges.push(body.range_start);
    return json(route, []);
  });

  await page.goto("/appointment-form");
  await page.getByTestId("option-c1").click();
  await page.getByTestId("option-s1").click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("owner-continue").click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("owner-continue").click();
  await page.getByTestId("owner-form-create").click();

  await expect(page).toHaveURL(/\/agenda/);
  await expect(page.getByText("Appointment created.")).toBeVisible();
  await expect.poll(() => agendaRanges).toContain(futureDate);
});
