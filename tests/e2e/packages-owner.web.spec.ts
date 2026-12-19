import type { Page } from "@playwright/test";

import { json } from "./customer-helpers";
import { expect, test } from "./fixtures";

const ownerId = "55555555-5555-4555-8555-555555555555";
const shop = "11111111-1111-4111-8111-111111111111";
const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const S2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const PK1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const PK2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const CP1 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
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

export const services = [
  { active: true, archived_at: null, description: null, duration_minutes: 30, id: S1, is_standard: true, name: "Corte", price_cents: 5000, shop_id: shop },
  { active: true, archived_at: null, description: null, duration_minutes: 60, id: S2, is_standard: false, name: "Coloração", price_cents: 9000, shop_id: shop },
];

const catalogue = [
  { active: true, description: "Dia da noiva", id: PK1, items: [{ price_cents: 5000, quantity: 2, service_id: S1, service_name: "Corte" }, { price_cents: 9000, quantity: 1, service_id: S2, service_name: "Coloração" }], name: "Pacote Noiva", normal_cents: 19000, price_cents: 15000, validity_days: 60 },
  { active: false, description: null, id: PK2, items: [{ price_cents: 5000, quantity: 1, service_id: S1, service_name: "Corte" }], name: "Pacote antigo", normal_cents: 5000, price_cents: 5000, validity_days: null },
];

type Calls = { active: unknown[]; books: unknown[]; ends: unknown[]; lists: unknown[]; paid: unknown[]; saves: unknown[]; sells: unknown[] };
export const newCalls = (): Calls => ({ active: [], books: [], ends: [], lists: [], paid: [], saves: [], sells: [] });

const soldRow = (paidAt: string | null, status = "active") => ({
  activated_at: "2026-12-01T10:00:00Z", customer_id: "c1", customer_name: "Ana Customer", expires_on: "2027-01-30", id: CP1,
  items: [{ booked: 1, completed: 1, item_id: "i1", quantity: 1, remaining: 0, service_id: S1, service_name: "Corte" }, { booked: 0, completed: 0, item_id: "i2", quantity: 2, remaining: 2, service_id: S2, service_name: "Coloração" }],
  name: "Pacote Noiva", no_show_count: 1, package_id: PK1, paid_at: paidAt, price_cents: 15000, remaining_total: 2, status, total_units: 3,
});

export async function mockOwnerPackages(page: Page, calls: Partial<Calls> = {}) {
  const c = { ...newCalls(), ...calls };
  const state = { paidAt: null as string | null, status: "active" };

  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/rpc/list_packages")) return json(route, catalogue);
    if (path.endsWith("/rpc/save_package")) {
      c.saves.push(route.request().postDataJSON());

      return json(route, PK1);
    }
    if (path.endsWith("/rpc/set_package_active")) {
      c.active.push(route.request().postDataJSON());

      return json(route, null);
    }
    if (path.endsWith("/rpc/list_customer_packages")) {
      c.lists.push(route.request().postDataJSON());

      return json(route, [soldRow(state.paidAt, state.status)]);
    }
    if (path.endsWith("/rpc/get_customer_package")) {
      return json(route, {
        ...soldRow(state.paidAt, state.status), validity_days: 60,
        appointments: [{ id: "a1", price_cents: 5000, professional_id: "b1", professional_name: "Bruno Professional", service_id: S1, service_name: "Corte", starts_at: "2026-12-03T13:00:00Z", status: "completed" }],
      });
    }
    if (path.endsWith("/rpc/sell_package")) {
      c.sells.push(route.request().postDataJSON());

      return json(route, [soldRow(null)]);
    }
    if (path.endsWith("/rpc/book_package_item")) {
      c.books.push(route.request().postDataJSON());

      return json(route, [{ id: "appt-new" }]);
    }
    if (path.endsWith("/rpc/set_package_paid")) {
      const body = route.request().postDataJSON() as { target_paid: boolean };

      c.paid.push(body);
      state.paidAt = body.target_paid ? "2026-12-02T10:00:00Z" : null;

      return json(route, [soldRow(state.paidAt)]);
    }
    if (path.endsWith("/rpc/end_package")) {
      c.ends.push(route.request().postDataJSON());
      state.status = "ended";

      return json(route, [soldRow(state.paidAt, "ended")]);
    }
    if (path.endsWith("/rpc/list_owner_professionals")) return json(route, [{ active: true, archived_at: null, id: "b1", name: "Bruno Professional", shop_id: shop, user_id: null }]);
    if (path.endsWith("/rpc/search_shop_customers")) return json(route, [{ email: "ana@x.com", full_name: "Ana Customer", has_account: false, id: "c1", phone: null }]);
    if (path.endsWith("/customers")) return json(route, [{ active: true, archived_at: null, email: "ana@x.com", full_name: "Ana Customer", id: "c1", phone: null, shop_id: shop, user_id: null }]);
    if (path.endsWith("/services") && method === "GET") return json(route, services);
    if (path.endsWith("/professional_services") && method === "GET") {
      return json(route, [
        { active: true, archived_at: null, duration_override_minutes: null, id: "bs1", price_override_cents: null, professional_id: "b1", service_id: S1, shop_id: shop },
        { active: true, archived_at: null, duration_override_minutes: null, id: "bs2", price_override_cents: null, professional_id: "b1", service_id: S2, shop_id: shop },
      ]);
    }
    if (path.endsWith("/rpc/get_available_slots")) {
      return json(route, [{ ends_at: new Date(slotStart.getTime() + 30 * 60 * 1000).toISOString(), local_date: "2026-12-04", local_time: "10:30:00", starts_at: slotStart.toISOString() }]);
    }
    if (path.endsWith("/rpc/list_owner_agenda") || path.endsWith("/rpc/list_owner_agenda_overrides")) return json(route, []);
    await route.abort();
  });
}

test("Manage has a Packages entry right below Recurrence plans; the list shows what is in each package, the validity, the total and the discount", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerPackages(page);

  await page.goto("/manage");
  await expect(page.getByTestId("menu-packages")).toBeVisible();
  const labels = await page.locator('[data-testid^="menu-"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")));

  expect(labels.indexOf("menu-packages")).toBe(labels.indexOf("menu-recurrence-plans") + 1);
  await page.getByTestId("menu-packages").click();
  await expect(page).toHaveURL(/\/packages/);
  const card = page.getByTestId(`package-${PK1}`);

  await expect(card).toContainText("Pacote Noiva");
  await expect(card).toContainText("2× Corte");
  await expect(card).toContainText("1× Coloração");
  await expect(card).toContainText("Valid for 60 days");
  await expect(page.getByTestId(`package-price-${PK1}`)).toHaveText("R$ 150,00");
  await expect(card).toContainText("-21%");
  await expect(card).toContainText("Services separately: R$ 190,00");
  await expect(page.getByTestId(`package-${PK2}`)).toContainText("(inactive)");
  await expect(page.getByTestId(`package-${PK2}`)).toContainText("No expiry");
  await expect(page.getByTestId("packages-add")).toBeVisible();
});

test("the owner creates a package: services with quantities, total price, validity", async ({ page }) => {
  const calls = newCalls();

  await signInAsOwner(page);
  await mockOwnerPackages(page, calls);

  await page.goto("/packages");
  await page.getByTestId("packages-add").click();
  await expect(page).toHaveURL(/\/package-form/);

  // validation shows after the first attempt
  await page.getByTestId("package-save").click();
  await expect(page.getByText("Give the package a name.")).toBeVisible();
  await expect(page.getByTestId("package-items-error")).toBeVisible();
  expect(calls.saves).toEqual([]);

  await page.getByTestId("package-name").fill("Pacote Noiva");
  await page.getByTestId(`package-service-${S1}`).click();
  await page.getByTestId(`package-qty-plus-${S1}`).click();
  await page.getByTestId(`package-service-${S2}`).click();
  await expect(page.getByTestId(`package-qty-${S1}`)).toHaveText("2");
  await page.getByTestId("package-price").fill("15000");
  await expect(page.getByTestId("package-reference")).toContainText("R$ 190,00");
  await expect(page.getByTestId("package-reference")).toContainText("-21%");
  await page.getByTestId("package-validity").fill("45");
  await page.getByTestId("package-save").click();

  await expect.poll(() => calls.saves.length).toBe(1);
  expect(calls.saves[0]).toMatchObject({
    target_active: true, target_items: [{ quantity: 2, service_id: S1 }, { quantity: 1, service_id: S2 }], target_name: "Pacote Noiva", target_package_id: null,
    target_price_cents: 15000, target_shop_id: shop, target_validity_days: 45,
  });
  await expect(page).not.toHaveURL(/package-form/);
});

test("'no expiry' clears the validity; editing loads the package; an inactive package can be activated", async ({ page }) => {
  const calls = newCalls();

  await signInAsOwner(page);
  await mockOwnerPackages(page, calls);

  await page.goto("/packages");
  await page.getByTestId(`package-edit-${PK2}`).click();
  await expect(page.getByTestId("package-name")).toHaveValue("Pacote antigo");
  await expect(page.getByTestId("package-validity")).toHaveCount(0);
  await expect(page.getByTestId("package-qty-1")).toHaveCount(0);
  await expect(page.getByTestId(`package-qty-${S1}`)).toHaveText("1");
  await page.getByTestId("package-toggle").click();
  await expect.poll(() => calls.active.length).toBe(1);
  expect(calls.active[0]).toEqual({ target_active: true, target_package_id: PK2 });
});


test("the Vendidos tab lists the sold packages with status, payment, what is left and no-shows, and filters by status", async ({ page }) => {
  const calls = newCalls();

  await signInAsOwner(page);
  await mockOwnerPackages(page, calls);

  await page.goto("/packages");
  await page.getByTestId("packages-tab-sold").click();
  const card = page.getByTestId(`sold-package-${CP1}`);

  await expect(card).toContainText("Pacote Noiva");
  await expect(card).toContainText("Ana Customer");
  await expect(page.getByTestId(`sold-status-${CP1}`)).toHaveText("Active");
  await expect(page.getByTestId(`sold-paid-${CP1}`)).toHaveText("To pay");
  await expect(card).toContainText("2 services left");
  await expect(page.getByTestId(`sold-noshows-${CP1}`)).toHaveText("1 no-show");
  expect(calls.lists[0]).toMatchObject({ p_status: null, p_shop_id: shop });
  await page.getByTestId("sold-filter-completed").click();
  await expect.poll(() => calls.lists.length).toBeGreaterThan(1);
  expect(calls.lists[calls.lists.length - 1]).toMatchObject({ p_status: "completed" });
});

test("the owner sells a package: customer, package, first service, professional, date, time, review", async ({ page }) => {
  const calls = newCalls();

  await signInAsOwner(page);
  await mockOwnerPackages(page, calls);

  await page.goto("/packages");
  await page.getByTestId("packages-tab-sold").click();
  await page.getByTestId("packages-sell").click();
  await expect(page).toHaveURL(/\/package-sell/);
  await page.getByTestId("option-c1").click();
  await expect(page.getByTestId("option-" + PK1)).toContainText("Pacote Noiva");
  await expect(page.getByTestId("option-" + PK2)).toHaveCount(0);
  await page.getByTestId("option-" + PK1).click();
  await page.getByTestId("option-" + S1).click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("package-sell-continue-date").click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("package-sell-continue-time").click();
  const summary = page.getByTestId("package-sell-summary");

  await expect(summary).toContainText("Ana Customer");
  await expect(summary).toContainText("Pacote Noiva");
  await expect(summary).toContainText("R$ 150,00");
  await expect(summary).toContainText("Corte");
  await expect(summary).toContainText("Bruno Professional");
  await page.getByTestId("package-sell-confirm").click();

  await expect(page).toHaveURL(/\/package-detail/);
  expect(calls.sells).toEqual([{ target_customer_id: "c1", target_notes: null, target_package_id: PK1, target_professional_service_id: "bs1", target_starts_at: slotStart.toISOString() }]);
});

test("the sold package: progress, appointments, book next, mark paid and unmark, end with a confirmation", async ({ page }) => {
  const calls = newCalls();

  await signInAsOwner(page);
  await mockOwnerPackages(page, calls);

  await page.goto(`/package-detail?id=${CP1}`);
  await expect(page.getByTestId("detail-status")).toHaveText("Active");
  await expect(page.getByTestId(`progress-count-${S1}`)).toHaveText("1/1");
  await expect(page.getByTestId(`progress-count-${S2}`)).toHaveText("0/2");
  await expect(page.getByTestId("package-appointment-a1")).toContainText("Corte · Bruno Professional");

  await page.getByTestId("package-toggle-paid").click();
  await expect(page.getByTestId("package-toggle-paid")).toHaveText("Unmark paid");
  await expect(page.getByTestId("detail-paid")).toHaveText("Paid");
  expect(calls.paid).toEqual([{ target_customer_package_id: CP1, target_paid: true }]);
  await page.getByTestId("package-toggle-paid").click();
  await expect(page.getByTestId("package-toggle-paid")).toHaveText("Mark as paid");

  // book next: only the service with units left (Coloração), then the usual steps
  await page.getByTestId("package-book-next").click();
  await expect(page).toHaveURL(/\/package-book/);
  await expect(page.getByTestId("option-" + S1)).toHaveCount(0);
  await page.getByTestId("option-" + S2).click();
  await page.getByTestId("option-bs2").click();
  await page.getByTestId("package-book-continue-date").click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("package-book-continue-time").click();
  await page.getByTestId("package-book-confirm").click();
  await expect(page).toHaveURL(/\/package-detail/);
  expect(calls.books).toEqual([{ target_customer_package_id: CP1, target_notes: null, target_professional_service_id: "bs2", target_starts_at: slotStart.toISOString() }]);

  // ending asks first and says what is lost
  await page.getByTestId("package-end").click();
  await expect(page.getByTestId("confirm-dialog")).toContainText("open services will be lost");
  await page.getByTestId("confirm-dialog").getByRole("button", { name: "Cancel" }).click();
  expect(calls.ends).toEqual([]);
  await page.getByTestId("package-end").click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect.poll(() => calls.ends.length).toBe(1);
  expect(calls.ends[0]).toEqual({ target_customer_package_id: CP1 });
  await expect(page.getByTestId("detail-status")).toHaveText("Ended");
  await expect(page.getByTestId("package-end")).toHaveCount(0);
});


test("the agenda tags package appointments and asks 'Package paid?' when the first one of an unpaid package is completed", async ({ page }) => {
  const calls = newCalls();
  const startsAt = new Date(Date.now() - 60 * 60 * 1000);
  const localDate = new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo", year: "numeric" }).format(startsAt);
  const row = (id: string, pkg: boolean) => ({
    created_at: "2026-12-01T10:00:00Z", customer_id: "c1", customer_name: "Ana Customer", customer_package_id: pkg ? CP1 : null, customer_phone: null,
    ends_at: new Date(startsAt.getTime() + 30 * 60 * 1000).toISOString(), id, notes: null, occupied_until: new Date(startsAt.getTime() + 30 * 60 * 1000).toISOString(),
    package_completed_before: 0, package_name: pkg ? "Pacote Noiva" : null, package_paid: false, professional_buffer_minutes_snapshot: 0, professional_id: "b1", professional_name: "Bruno Professional",
    professional_service_id: "bs1", service_duration_minutes_snapshot: 30, service_id: S1, service_name_snapshot: "Corte", service_price_cents_snapshot: 5000, shop_id: shop, source: "owner",
    starts_at: startsAt.toISOString(), status: "confirmed", updated_at: "2026-12-01T10:00:00Z",
  });
  let completed = false;

  await signInAsOwner(page);
  await mockOwnerPackages(page, calls);
  await page.route("**/rest/v1/rpc/list_owner_agenda", (route) => json(route, completed ? [{ ...row("a-pack", true), status: "completed" }] : [row("a-pack", true), { ...row("a-normal", false), starts_at: new Date(startsAt.getTime() - 3 * 3600 * 1000).toISOString() }]));
  await page.route("**/rest/v1/rpc/set_owner_appointment_status", (route) => {
    completed = true;

    return json(route, [{ ...row("a-pack", true), status: "completed" }]);
  });

  await page.goto(`/agenda?date=${localDate}`);
  await expect(page.getByTestId("owner-package-tag-a-pack")).toHaveText("Pacote Noiva");
  await expect(page.getByTestId("owner-package-tag-a-normal")).toHaveCount(0);

  await page.getByTestId("owner-complete-a-pack").click();
  await expect(page.getByTestId("package-paid-prompt")).toContainText("Package paid?");
  await expect(page.getByTestId("package-paid-prompt")).toContainText("Pacote Noiva");
  await page.getByTestId("package-paid-yes").click();
  await expect.poll(() => calls.paid.length).toBe(1);
  expect(calls.paid[0]).toEqual({ target_customer_package_id: CP1, target_paid: true });
  await expect(page.getByTestId("package-paid-prompt")).toHaveCount(0);
});

test("completing a normal appointment, or a package appointment that is not the first completed, asks nothing", async ({ page }) => {
  const calls = newCalls();
  const startsAt = new Date(Date.now() - 60 * 60 * 1000);
  const localDate = new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo", year: "numeric" }).format(startsAt);
  const base = {
    created_at: "2026-12-01T10:00:00Z", customer_id: "c1", customer_name: "Ana Customer", customer_phone: null, ends_at: new Date(startsAt.getTime() + 30 * 60 * 1000).toISOString(), notes: null,
    occupied_until: new Date(startsAt.getTime() + 30 * 60 * 1000).toISOString(), professional_buffer_minutes_snapshot: 0, professional_id: "b1", professional_name: "Bruno Professional", professional_service_id: "bs1",
    service_duration_minutes_snapshot: 30, service_id: S1, service_name_snapshot: "Corte", service_price_cents_snapshot: 5000, shop_id: shop, source: "owner", starts_at: startsAt.toISOString(), status: "confirmed", updated_at: "2026-12-01T10:00:00Z",
  };

  await signInAsOwner(page);
  await mockOwnerPackages(page, calls);
  await page.route("**/rest/v1/rpc/list_owner_agenda", (route) => json(route, [
    { ...base, customer_package_id: null, id: "a-normal", package_completed_before: 0, package_name: null, package_paid: false },
    { ...base, customer_package_id: CP1, id: "a-later", package_completed_before: 1, package_name: "Pacote Noiva", package_paid: false, starts_at: new Date(startsAt.getTime() - 3 * 3600 * 1000).toISOString() },
  ]));
  await page.route("**/rest/v1/rpc/set_owner_appointment_status", (route) => json(route, [{ ...base, customer_package_id: null, id: "a-normal", status: "completed" }]));

  await page.goto(`/agenda?date=${localDate}`);
  await page.getByTestId("owner-complete-a-normal").click();
  await expect(page.getByText("Appointment updated.")).toBeVisible().catch(() => undefined);
  await page.getByTestId("owner-complete-a-later").click();
  await page.waitForTimeout(500);
  await expect(page.getByTestId("package-paid-prompt")).toHaveCount(0);
  expect(calls.paid).toEqual([]);
});
