import type { Page, Route } from "@playwright/test";

import { expect, test } from "./fixtures";
import { json, mockCustomerRest, professionalId, shopId, signInAsCustomer } from "./customer-helpers";

const SHOP_URL = "http://espaco-marina.localhost:4173/";
const OWNER_ID = "55555555-5555-4555-8555-555555555555";
const PRO_USER_ID = "66666666-6666-4666-8666-666666666666";
const SHOP = {
  address_cep: null,
  address_city: "Recife",
  address_city_ibge: null,
  address_complement: null,
  address_district: "Boa Viagem",
  address_number: "10",
  address_state: "PE",
  address_street: "Rua A",
  categories: ["salon"],
  id: shopId,
  name: "Espaço Marina",
  phone: null,
  self_booking_enabled: true,
  setup_completed_at: "2026-01-01T00:00:00Z",
  slug: "espaco-marina",
  theme_accent: null,
  theme_base: null,
  theme_primary: null,
  whatsapp: null,
};

const PRO_PROFILE = {
  avatar_url: null,
  bio: null,
  chair_rental_amount_cents: null,
  chair_rental_frequency: null,
  commission_percent: "40.00",
  compensation_type: "commission",
  id: professionalId,
  name: "Ana Pro",
  shop_id: shopId,
};

const active = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:not([aria-hidden="true"] *)`);
// The bell sits at the right of the band, with or without an arrow at the left.
async function expectBellAtTheRight(page: Page) {
  const bell = (await active(page, "notification-bell").boundingBox())!;
  const band = (await active(page, "shop-hub-band").boundingBox())!;

  expect(bell.x).toBeGreaterThan(band.x + band.width / 2);
}
const activeHeading = (page: Page) => page.locator('[role="heading"]:not([aria-hidden="true"] *)').first();

async function assertInnerBand(page: Page) {
  await expect(active(page, "shop-hub-band")).toBeVisible();
  await expect(active(page, "back")).toBeVisible();
  await expect(active(page, "notification-bell")).toHaveCount(1);
  const band = await active(page, "shop-hub-band").boundingBox();
  const title = await activeHeading(page).boundingBox();
  expect(band && title).toBeTruthy();
  expect(Math.abs(title!.y - (band!.y + band!.height) - 20)).toBeLessThanOrEqual(2);
}

async function signInAs(page: Page, userId: string, email: string) {
  await page.addInitScript(({ addr, id }) => {
    const now = Math.floor(Date.now() / 1000);
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: id }))}.`;
    const session = JSON.stringify({
      access_token: token,
      expires_at: now + 3600,
      expires_in: 3600,
      refresh_token: "e2e-refresh-token",
      token_type: "bearer",
      user: { email: addr, id },
    });
    localStorage.setItem("sb-example-auth-token", session);
    localStorage.setItem("sb-127-auth-token", session);
  }, { addr: email, id: userId });
}

async function mockOwnerRest(page: Page) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
    if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 1);
    if (path.endsWith("/shops")) return await json(route, [SHOP]);
    if (path.endsWith("/rpc/list_owner_professionals")) {
      return await json(route, [{ active: true, archived_at: null, commission_percent: "0.00", compensation_type: "commission", id: professionalId, name: "Olivia", shop_id: shopId, user_id: OWNER_ID }]);
    }
    if (path.endsWith("/rpc/get_my_professional_profile")) return await json(route, [PRO_PROFILE]);
    if (path.endsWith("/rpc/get_shop_report")) {
      return await json(route, { days: [], packages: { count: 0, items: [], paid_cents: 0 }, professionals: [], services: [] });
    }
    if (path.endsWith("/rpc/get_my_professional_report")) return await json(route, { days: [], salary_cents: 0, services: [] });
    return await json(route, []);
  });
}

async function mockProRest(page: Page) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Pro", role: "professional", user_id: PRO_USER_ID }]);
    if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 2);
    if (path.endsWith("/rpc/get_my_professional_profile")) return await json(route, [PRO_PROFILE]);
    if (path.endsWith("/rpc/get_my_professional_report")) return await json(route, { days: [], salary_cents: 0, services: [] });
    if (path.endsWith("/shops")) return await json(route, [SHOP]);
    return await json(route, []);
  });
}

async function answerCustomerTabs(route: Route, url: URL, unread: number) {
  const path = url.pathname;
  if (path.endsWith("/rpc/count_unread_notifications")) return json(route, unread).then(() => true);
  if (path.endsWith("/rpc/claim_my_records")) return json(route, 0).then(() => true);
  if (
    path.endsWith("/rpc/list_hub_shops") ||
    path.endsWith("/appointments") ||
    path.endsWith("/shop_hours") ||
    path.endsWith("/services") ||
    path.endsWith("/rpc/list_shop_service_offerings") ||
    path.endsWith("/rpc/get_my_team_invites") ||
    path.endsWith("/professional_services") ||
    path.endsWith("/service_categories") ||
    path.endsWith("/notifications")
  ) {
    return json(route, []).then(() => true);
  }
  return false;
}

test.describe("app band across all roles", () => {
  test.use({ locale: "pt-BR", shop: SHOP });

  test("visitor sees band with Entrar and hub links on home, book/professional, appointments, and profile", async ({ page }) => {
    await page.route("**/rest/v1/**", async (route) => await json(route, []));
    await page.setViewportSize({ height: 844, width: 390 });

    for (const path of ["home", `book/professional?shopId=${shopId}`, "appointments", "profile"]) {
      await page.goto(`${SHOP_URL}${path}`);
      await expect(active(page, "shop-hub-band")).toBeVisible();
      await expect(active(page, "visitor-sign-in")).toBeVisible();
      await expect(active(page, "hub-band-back")).toBeVisible();
      await expect(active(page, "back-to-hub")).toBeVisible();
      await expect(active(page, "notification-bell")).toHaveCount(0);
    }
  });

  test("signed-in customer sees one bell in band on all four main tabs and inner screens /me and business", async ({ page }) => {
    await signInAsCustomer(page);
    await mockCustomerRest(page, (route, url) => answerCustomerTabs(route, url, 1));
    await page.setViewportSize({ height: 844, width: 390 });

    for (const path of ["home", `book/professional?shopId=${shopId}`, "appointments", "profile"]) {
      await page.goto(`${SHOP_URL}${path}`);
      await expect(active(page, "shop-hub-band")).toBeVisible();
      await expect(active(page, "hub-band-back")).toBeVisible();
      await expect(active(page, "notification-bell")).toHaveCount(1);
      await expectBellAtTheRight(page);
    }

    await page.goto(`${SHOP_URL}me`);
    await assertInnerBand(page);

    await page.goto(`${SHOP_URL}business`);
    await assertInnerBand(page);
  });

  test("owner sees band with bell, hub logo link, and no hub arrow on all main tabs; agenda title starts 20 px below band", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.com");
    await mockOwnerRest(page);
    await page.setViewportSize({ height: 844, width: 390 });

    for (const path of ["agenda", "my-professional-agenda", "revenue", "manage", "settings"]) {
      await page.goto(`${SHOP_URL}${path}`);
      await expect(active(page, "shop-hub-band")).toBeVisible();
      await expect(active(page, "notification-bell")).toHaveCount(1);
      await expectBellAtTheRight(page);
      await expect(active(page, "hub-band-back")).toHaveCount(0);
      await expect(active(page, "back-to-hub")).toBeVisible();

      if (path === "agenda" || path === "my-professional-agenda") {
        const band = await active(page, "shop-hub-band").boundingBox();
        const title = await activeHeading(page).boundingBox();
        expect(band && title).toBeTruthy();
        expect(Math.abs(title!.y - (band!.y + band!.height) - 20)).toBeLessThanOrEqual(2);
      }
    }
  });

  test("professional sees band with bell, hub logo link, and no hub arrow on all main tabs and keeps FAB pinned on clients", async ({ page }) => {
    await signInAs(page, PRO_USER_ID, "pro@example.com");
    await mockProRest(page);
    await page.setViewportSize({ height: 844, width: 390 });

    for (const path of ["my-agenda", "clients", "earnings", "my-profile"]) {
      await page.goto(`${SHOP_URL}${path}`);
      await expect(active(page, "shop-hub-band")).toBeVisible();
      await expect(active(page, "notification-bell")).toHaveCount(1);
      await expectBellAtTheRight(page);
      await expect(active(page, "hub-band-back")).toHaveCount(0);
      await expect(active(page, "back-to-hub")).toBeVisible();

      if (path === "clients") {
        const fab = active(page, "fab-add");
        await expect(fab).toBeVisible();
        const fabBox = await fab.boundingBox();
        const tabBarBox = await page.getByRole("tablist").boundingBox();
        expect(fabBox && tabBarBox).toBeTruthy();
        // Right edge offset is right-5 (20 px) from the 390 px viewport edge; bottom clears the tab bar.
        expect(Math.abs(390 - (fabBox!.x + fabBox!.width) - 20)).toBeLessThanOrEqual(2);
        expect(fabBox!.y + fabBox!.height).toBeLessThanOrEqual(tabBarBox!.y);
      }
    }
  });

  test("inner customer screen (book/service) shows band with back and bell", async ({ page }) => {
    await page.setViewportSize({ height: 844, width: 390 });
    await signInAsCustomer(page);
    await mockCustomerRest(page, (route, url) => answerCustomerTabs(route, url, 0));
    await page.goto(`${SHOP_URL}book/service?shopId=${shopId}&professionalId=${professionalId}`);
    await assertInnerBand(page);
  });

  test("inner professional screen (clients/new) shows band with back and bell", async ({ page }) => {
    await page.setViewportSize({ height: 844, width: 390 });
    await signInAs(page, PRO_USER_ID, "pro@example.com");
    await mockProRest(page);
    await page.goto(`${SHOP_URL}clients/new`);
    await assertInnerBand(page);
  });

  test("inner owner screen (shop-profile) shows band with back and bell", async ({ page }) => {
    await page.setViewportSize({ height: 844, width: 390 });
    await signInAs(page, OWNER_ID, "owner@example.com");
    await mockOwnerRest(page);
    await page.goto(`${SHOP_URL}shop-profile`);
    await assertInnerBand(page);
  });
});
