import type { Page } from "@playwright/test";

import { json, professionalId, shopId } from "./customer-helpers";
import { expect, test } from "./fixtures";

const professionalUserId = "66666666-6666-4666-8666-666666666666";
const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const S2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const PK1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const CP1 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);

async function signIn(page: Page) {
  await page.addInitScript(({ id }) => {
    const now = Math.floor(Date.now() / 1000);
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: id }))}.`;
    const session = JSON.stringify({ access_token: token, expires_at: now + 3600, expires_in: 3600, refresh_token: "e2e-refresh-token", token_type: "bearer", user: { id } });
    localStorage.setItem("sb-example-auth-token", session);
    localStorage.setItem("sb-127-auth-token", session);
  }, { id: professionalUserId });
}

const sold = {
  activated_at: "2026-12-01T10:00:00Z", customer_id: "c1", customer_name: "Ana Souza", expires_on: "2027-01-30", id: CP1,
  items: [{ booked: 1, completed: 1, item_id: "i1", quantity: 1, remaining: 0, service_id: S1, service_name: "Browser Cut" }, { booked: 0, completed: 0, item_id: "i2", quantity: 2, remaining: 2, service_id: S2, service_name: "Beard" }],
  name: "Pacote Noiva", no_show_count: 0, package_id: PK1, paid_at: null, price_cents: 15000, remaining_total: 2, status: "active", total_units: 3,
};

async function mockProfessional(page: Page, calls: { books: unknown[]; sells: unknown[] }) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Browser Professional", role: "professional", user_id: professionalUserId }]);
    if (path.endsWith("/rpc/get_my_professional_profile")) {
      return json(route, [{ avatar_url: null, bio: null, chair_rental_amount_cents: null, chair_rental_frequency: null, commission_percent: "40.00", compensation_type: "commission", id: professionalId, name: "Browser Professional", shop_id: shopId }]);
    }
    if (path.endsWith("/rpc/list_my_professional_services")) {
      return json(route, [
        { active: true, professional_service_id: "bs1", duration_minutes: 30, price_cents: 5000, service_id: S1, service_name: "Browser Cut" },
        { active: true, professional_service_id: "bs2", duration_minutes: 30, price_cents: 3000, service_id: S2, service_name: "Beard" },
      ]);
    }
    if (path.endsWith("/rpc/get_my_customer")) {
      return json(route, { customer: { email: null, full_name: "Ana Souza", has_account: false, id: "c1", phone: "11988887777" }, history: [], note: null, stats: { cancelled: 0, favorite_service: null, last_visit_at: null, next_visit_at: null, no_show: 0, visits: 5 } });
    }
    if (path.endsWith("/rpc/list_customer_packages")) return json(route, [sold]);
    if (path.endsWith("/rpc/get_customer_package")) {
      return json(route, { ...sold, appointments: [{ id: "a1", price_cents: 5000, professional_id: professionalId, professional_name: "Browser Professional", service_id: S1, service_name: "Browser Cut", starts_at: "2026-12-03T13:00:00Z", status: "completed" }], validity_days: 60 });
    }
    if (path.endsWith("/rpc/list_active_packages")) {
      return json(route, [{ active: true, description: null, id: PK1, items: [{ price_cents: 5000, quantity: 1, service_id: S1, service_name: "Browser Cut" }, { price_cents: 3000, quantity: 2, service_id: S2, service_name: "Beard" }], name: "Pacote Noiva", normal_cents: 11000, price_cents: 9000, validity_days: 30 }]);
    }
    if (path.endsWith("/rpc/sell_package")) {
      calls.sells.push(route.request().postDataJSON());

      return json(route, [sold]);
    }
    if (path.endsWith("/rpc/book_package_item")) {
      calls.books.push(route.request().postDataJSON());

      return json(route, [{ id: "appt-new" }]);
    }
    if (path.endsWith("/rpc/get_available_slots")) {
      return json(route, [{ ends_at: new Date(slotStart.getTime() + 30 * 60 * 1000).toISOString(), local_date: "2026-12-04", local_time: "10:30:00", starts_at: slotStart.toISOString() }]);
    }
    if (path.endsWith("/rpc/list_my_professional_agenda")) return json(route, []);
    if (path.endsWith("/schedule_overrides") && route.request().method() === "GET") return json(route, []);
    await route.abort();
  });
}

test("a professional sees a client's packages (paid state read only) and sells a new one on their own calendar", async ({ page }) => {
  const calls = { books: [] as unknown[], sells: [] as unknown[] };

  await signIn(page);
  await mockProfessional(page, calls);

  await page.goto("/clients/c1");
  await expect(page.getByRole("heading", { name: "Ana Souza" })).toBeVisible();
  const card = page.getByTestId(`sold-package-${CP1}`);

  await expect(card).toContainText("Pacote Noiva");
  await expect(page.getByTestId(`sold-paid-${CP1}`)).toHaveText("To pay");
  await expect(card).toContainText("2 services left");

  await page.getByTestId("client-sell-package").click();
  await expect(page).toHaveURL(/\/professional-package-sell/);
  // the client is fixed: the first step is the package
  await expect(page.getByTestId("sell-customer-search")).toHaveCount(0);
  await page.getByTestId("option-" + PK1).click();
  await page.getByTestId("option-" + S1).click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("package-sell-continue-date").click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("package-sell-continue-time").click();
  await expect(page.getByTestId("package-sell-summary")).toContainText("Ana Souza");
  await page.getByTestId("package-sell-confirm").click();

  await expect(page).toHaveURL(/\/professional-package-detail/);
  expect(calls.sells).toEqual([{ target_customer_id: "c1", target_notes: null, target_package_id: PK1, target_professional_service_id: "bs1", target_starts_at: slotStart.toISOString() }]);
});

test("the professional's package screen can book the next item but never mark paid or end", async ({ page }) => {
  const calls = { books: [] as unknown[], sells: [] as unknown[] };

  await signIn(page);
  await mockProfessional(page, calls);

  await page.goto(`/professional-package-detail?id=${CP1}`);
  await expect(page.getByTestId("detail-status")).toHaveText("Active");
  await expect(page.getByTestId("detail-paid")).toHaveText("To pay");
  await expect(page.getByTestId("package-toggle-paid")).toHaveCount(0);
  await expect(page.getByTestId("package-end")).toHaveCount(0);

  await page.getByTestId("package-book-next").click();
  await expect(page).toHaveURL(/\/professional-package-book/);
  await expect(page.getByTestId("option-" + S1)).toHaveCount(0);
  await page.getByTestId("option-" + S2).click();
  await page.getByTestId("option-bs2").click();
  await page.getByTestId("package-book-continue-date").click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId("package-book-continue-time").click();
  await page.getByTestId("package-book-confirm").click();

  await expect(page).toHaveURL(/\/professional-package-detail/);
  expect(calls.books).toEqual([{ target_customer_package_id: CP1, target_notes: null, target_professional_service_id: "bs2", target_starts_at: slotStart.toISOString() }]);
});
