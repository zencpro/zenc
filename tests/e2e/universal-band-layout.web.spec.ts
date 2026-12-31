import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { json, mockCustomerRest, professionalId, professionalServiceId, shopId, signInAsCustomer } from "./customer-helpers";

const SHOP_URL = "http://espaco-marina.localhost:4173/";
const HUB_URL = "http://localhost:4173/";
const OWNER_ID = "55555555-5555-4555-8555-555555555555";
const PRO_USER_ID = "66666666-6666-4666-8666-666666666666";
const SERVICE_ID = "77777777-7777-4777-8777-777777777777";
const SLOT_START = "2099-08-17T12:00:00Z";
const SLOT = { ends_at: "2099-08-17T12:30:00Z", local_date: "2099-08-17", local_time: "09:00:00", starts_at: SLOT_START };
const WIDTHS = [320, 360, 390, 1280];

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
const activeHeading = (page: Page) => page.locator('[role="heading"]:not([aria-hidden="true"] *)').first();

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

async function mockVisitorRest(page: Page) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/professionals")) return await json(route, [{ active: true, archived_at: null, avatar_url: null, id: professionalId, name: "Ana Pro", shop_id: shopId }]);
    if (path.endsWith("/professional_services")) {
      return await json(route, [{ duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, professional_id: professionalId, service_id: SERVICE_ID, services: { duration_minutes: 30, name: "Cut", price_cents: 4000, price_on_request: false } }]);
    }
    if (path.endsWith("/rpc/get_available_slots")) return await json(route, [SLOT]);
    return await json(route, []);
  });
}

async function mockStaffRest(page: Page, role: "owner" | "professional", userId: string) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: role === "owner" ? "Olivia Owner" : "Ana Pro", role, user_id: userId }]);
    if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 1);
    if (path.endsWith("/shops")) return await json(route, [SHOP]);
    if (path.endsWith("/rpc/get_my_professional_profile")) return await json(route, [PRO_PROFILE]);
    return await json(route, []);
  });
}

async function assertBandBase(page: Page, width: number) {
  const bandEl = active(page, "shop-hub-band");
  await expect(bandEl).toHaveCount(1);
  await expect(bandEl).toBeVisible();
  // The page follows the new width a moment later.
  await expect.poll(async () => Math.round((await bandEl.boundingBox())?.width ?? 0)).toBe(width);
  const band = await bandEl.boundingBox();
  expect(band).toBeTruthy();
  expect(Math.round(band!.width)).toBe(width);
  const bg = await bandEl.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe("rgb(23, 20, 18)");

  return band!;
}

async function assertCenteredLogo(page: Page, width: number, band: { height: number; width: number; x: number; y: number }, linkLogo: boolean) {
  const logo = linkLogo ? active(page, "back-to-hub") : active(page, "shop-hub-band").getByTestId("wordmark");
  await expect(logo).toBeVisible();
  const logoBox = await logo.boundingBox();
  expect(logoBox).toBeTruthy();
  expect(Math.abs(logoBox!.x + logoBox!.width / 2 - width / 2)).toBeLessThanOrEqual(2);
  expect(logoBox!.y).toBeGreaterThanOrEqual(band.y);
  expect(logoBox!.y + logoBox!.height).toBeLessThanOrEqual(band.y + band.height);

  return logoBox!;
}

async function assertTitleBelow(page: Page, band: { height: number; y: number }) {
  const title = await activeHeading(page).boundingBox();
  expect(title).toBeTruthy();
  expect(Math.abs(title!.y - (band.y + band.height) - 20)).toBeLessThanOrEqual(2);
}

test.describe("universal band layout", () => {
  test.use({ locale: "pt-BR", shop: SHOP });

  test("visitor inner booking step shows arrow, centered logo, Entrar and title 20 px below at all widths", async ({ page }) => {
    await mockVisitorRest(page);
    await page.goto(`${SHOP_URL}book/service?shopId=${shopId}&professionalId=${professionalId}`);

    for (const width of WIDTHS) {
      await page.setViewportSize({ height: 844, width });
      const band = await assertBandBase(page, width);
      const arrow = await active(page, "back").boundingBox();
      const logo = await assertCenteredLogo(page, width, band, true);
      const signIn = await active(page, "visitor-sign-in").boundingBox();
      expect(arrow && signIn).toBeTruthy();
      expect(logo.x - (arrow!.x + arrow!.width)).toBeGreaterThanOrEqual(16);
      expect(signIn!.x - (logo.x + logo.width)).toBeGreaterThanOrEqual(16);
      await assertTitleBelow(page, band);
    }
  });

  test("visitor booking review hides Entrar in the band at all widths", async ({ page }) => {
    await mockVisitorRest(page);
    await page.goto(`${SHOP_URL}book/review?shopId=${shopId}&professionalId=${professionalId}&professionalServiceId=${professionalServiceId}&localDate=2099-08-17&startsAt=${encodeURIComponent(SLOT_START)}`);

    for (const width of WIDTHS) {
      await page.setViewportSize({ height: 844, width });
      const band = await assertBandBase(page, width);
      await expect(active(page, "back")).toBeVisible();
      await assertCenteredLogo(page, width, band, true);
      await expect(active(page, "visitor-sign-in")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Entrar para confirmar" })).toBeVisible();
      await assertTitleBelow(page, band);
    }
  });

  test("customer inner screens (/me and business) show band, arrow, logo, bell and title 20 px below", async ({ page }) => {
    await signInAsCustomer(page);
    await mockCustomerRest(page, async (route, url) => {
      if (url.pathname.endsWith("/rpc/count_unread_notifications")) return json(route, 1).then(() => true);
      if (url.pathname.endsWith("/rpc/claim_my_records")) return json(route, 0).then(() => true);
      if (url.pathname.endsWith("/rpc/get_current_profile")) return false;
      await json(route, []);

      return true;
    });

    for (const route of ["me", "business"]) {
      await page.goto(`${SHOP_URL}${route}`);
      for (const width of WIDTHS) {
        await page.setViewportSize({ height: 844, width });
        const band = await assertBandBase(page, width);
        await expect(active(page, "back")).toBeVisible();
        await expect(active(page, "notification-bell")).toHaveCount(1);
        await assertCenteredLogo(page, width, band, true);
        await assertTitleBelow(page, band);
      }
    }
  });

  test("professional and owner inner screens show band, arrow, hub logo link, bell and title 20 px below", async ({ page }) => {
    await signInAs(page, PRO_USER_ID, "pro@example.com");
    await mockStaffRest(page, "professional", PRO_USER_ID);
    await page.goto(`${SHOP_URL}clients/new`);
    for (const width of WIDTHS) {
      await page.setViewportSize({ height: 844, width });
      const band = await assertBandBase(page, width);
      await expect(active(page, "back")).toBeVisible();
      await expect(active(page, "back-to-hub")).toHaveCount(1);
      await expect(active(page, "notification-bell")).toHaveCount(1);
      await assertCenteredLogo(page, width, band, true);
      await assertTitleBelow(page, band);
    }

    await page.unroute("**/rest/v1/**");
    await signInAs(page, OWNER_ID, "owner@example.com");
    await mockStaffRest(page, "owner", OWNER_ID);
    await page.goto(`${SHOP_URL}shop-profile`);
    for (const width of WIDTHS) {
      await page.setViewportSize({ height: 844, width });
      const band = await assertBandBase(page, width);
      await expect(active(page, "back")).toBeVisible();
      await expect(active(page, "back-to-hub")).toHaveCount(1);
      await expect(active(page, "notification-bell")).toHaveCount(1);
      await assertCenteredLogo(page, width, band, true);
      await assertTitleBelow(page, band);
    }
  });

  test("login shows only the arrow in the band and keeps the big logo in the page", async ({ page }) => {
    await mockVisitorRest(page);
    await page.goto(`${SHOP_URL}login`);

    for (const width of WIDTHS) {
      await page.setViewportSize({ height: 844, width });
      const bandEl = active(page, "shop-hub-band");
      await assertBandBase(page, width);
      await expect(bandEl.getByTestId("back")).toBeVisible();
      await expect(bandEl.getByTestId("back-to-hub")).toHaveCount(0);
      await expect(bandEl.getByTestId("wordmark")).toHaveCount(0);
      await expect(bandEl.getByTestId("notification-bell")).toHaveCount(0);
      await expect(bandEl.getByTestId("visitor-sign-in")).toHaveCount(0);
      await expect(active(page, "back-to-hub")).toHaveCount(1);
      await expect(active(page, "login-back-to-hub")).toBeVisible();
    }
  });

  test("signup and legal pages show arrow and centered logo with no bell or Entrar", async ({ page }) => {
    await mockVisitorRest(page);

    for (const route of ["signup", "privacidade"]) {
      await page.goto(`${SHOP_URL}${route}`);
      for (const width of WIDTHS) {
        await page.setViewportSize({ height: 844, width });
        const band = await assertBandBase(page, width);
        await expect(active(page, "back")).toBeVisible();
        await assertCenteredLogo(page, width, band, true);
        await expect(active(page, "notification-bell")).toHaveCount(0);
        await expect(active(page, "visitor-sign-in")).toHaveCount(0);
      }
    }
  });
});

test.describe("universal band gates", () => {
  test.use({ consents: { rows: [] }, locale: "pt-BR", shop: SHOP });

  test("accept-terms shows only a non-link logo in the band", async ({ page }) => {
    await signInAsCustomer(page);
    await mockCustomerRest(page, async (route, url) => {
      if (url.pathname.endsWith("/rpc/count_unread_notifications")) return json(route, 0).then(() => true);
      if (url.pathname.endsWith("/rpc/get_current_profile")) return false;
      await json(route, []);

      return true;
    });
    await page.goto(`${SHOP_URL}home`);
    await expect(page).toHaveURL(/\/accept-terms/);

    for (const width of WIDTHS) {
      await page.setViewportSize({ height: 844, width });
      const band = await assertBandBase(page, width);
      await expect(active(page, "back")).toHaveCount(0);
      await expect(active(page, "hub-band-back")).toHaveCount(0);
      await expect(active(page, "back-to-hub")).toHaveCount(0);
      await expect(active(page, "notification-bell")).toHaveCount(0);
      await expect(active(page, "visitor-sign-in")).toHaveCount(0);
      await assertCenteredLogo(page, width, band, false);
    }
  });
});

test.describe("universal band setup gate", () => {
  test.use({ interceptShops: false, locale: "pt-BR" });

  test("setup shows only a non-link logo in the band", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.com");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path.endsWith("/shops") && (url.searchParams.get("slug") ?? "").startsWith("eq.")) return await json(route, [{ ...SHOP, setup_completed_at: null }]);
      if (path.endsWith("/rpc/get_my_work_place")) return await json(route, [{ professional_id: null, role: "owner", shop_id: shopId, shop_name: SHOP.name, slug: "espaco-marina" }]);
      if (path.endsWith("/rpc/get_my_shop")) return await json(route, [{ shop_id: shopId, slug: "espaco-marina" }]);
      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/shop_setup_status")) return await json(route, { completed: false, missing: ["agreement", "details", "hours", "services", "team"], professionals: [] });
      return await json(route, []);
    });
    await page.goto(`${SHOP_URL}setup`);

    for (const width of WIDTHS) {
      await page.setViewportSize({ height: 844, width });
      const band = await assertBandBase(page, width);
      await expect(active(page, "back")).toHaveCount(0);
      await expect(active(page, "hub-band-back")).toHaveCount(0);
      await expect(active(page, "back-to-hub")).toHaveCount(0);
      await expect(active(page, "notification-bell")).toHaveCount(0);
      await expect(active(page, "visitor-sign-in")).toHaveCount(0);
      await assertCenteredLogo(page, width, band, false);
    }
  });
});

test.describe("universal band business not found", () => {
  test.use({ locale: "pt-BR", shop: null });

  test("business not found shows logo only and leads to the hub", async ({ page }) => {
    await page.route("**/rest/v1/**", async (route) => await json(route, []));
    await page.goto(SHOP_URL);
    await expect(page.getByRole("heading", { name: "Estabelecimento não encontrado" })).toBeVisible();

    for (const width of WIDTHS) {
      await page.setViewportSize({ height: 844, width });
      const band = await assertBandBase(page, width);
      await expect(active(page, "back")).toHaveCount(0);
      await expect(active(page, "hub-band-back")).toHaveCount(0);
      await expect(active(page, "notification-bell")).toHaveCount(0);
      await expect(active(page, "visitor-sign-in")).toHaveCount(0);
      await assertCenteredLogo(page, width, band, true);
    }

    await active(page, "back-to-hub").click();
    await expect(page).toHaveURL(HUB_URL);
    await expect(page.getByTestId("hub-search-box")).toBeVisible();
  });
});
