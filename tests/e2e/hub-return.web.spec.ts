import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { json, mockCustomerRest, signInAsCustomer } from "./customer-helpers";

const SHOP_URL = "http://espaco-marina.localhost:4173/";
const HUB_URL = "http://localhost:4173/";
const SHOP = {
  address_cep: null,
  address_city: "Jaboatão",
  address_city_ibge: null,
  address_complement: null,
  address_district: "Candeias",
  address_number: null,
  address_state: "PE",
  address_street: null,
  categories: ["salon"],
  id: "11111111-1111-4111-8111-111111111111",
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

const VIEWPORTS = [
  { height: 640, width: 320 },
  { height: 640, width: 360 },
  { height: 844, width: 390 },
  { height: 800, width: 1280 },
];

async function mockVisitorRest(page: Page) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/list_hub_shops")) return json(route, []);
    return json(route, []);
  });
}

async function assertBandGeometry(page: Page, width: number, rightTestId: string) {
  const band = await page.getByTestId("shop-hub-band").boundingBox();
  const arrow = await page.getByTestId("hub-band-back").boundingBox();
  const logo = await page.getByTestId("back-to-hub").boundingBox();
  const right = await page.getByTestId(rightTestId).boundingBox();
  const title = await page.getByRole("heading").first().boundingBox();

  expect(band && arrow && logo && right && title).toBeTruthy();
  expect(band!.width).toBe(width);

  const bg = await page.getByTestId("shop-hub-band").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe("rgb(23, 20, 18)");

  const logoCenter = logo!.x + logo!.width / 2;
  expect(Math.abs(logoCenter - width / 2)).toBeLessThanOrEqual(2);

  // Zero overlap and >= 16 px visual gap on both sides of the centered logo.
  expect(logo!.x - (arrow!.x + arrow!.width)).toBeGreaterThanOrEqual(16);
  expect(right!.x - (logo!.x + logo!.width)).toBeGreaterThanOrEqual(16);

  // Arrow and page title align with the 420 px content column (20 px side padding inside 460 px max row).
  const expectedLeft = width > 460 ? (width - 420) / 2 : 20;
  expect(Math.abs(arrow!.x - expectedLeft)).toBeLessThanOrEqual(2);
  expect(Math.abs(title!.x - expectedLeft)).toBeLessThanOrEqual(2);
  expect(title!.y).toBeGreaterThanOrEqual(band!.y + band!.height);
}

for (const [locale, expectedSignIn] of [
  ["pt-BR", "Entrar"],
  ["en-US", "Sign in"],
] as const) {
  test.describe(`hub return band (${locale} visitor)`, () => {
    test.use({ locale, shop: SHOP });

    for (const vp of VIEWPORTS) {
      test(`keeps logo centered and uncrowded at ${vp.width}x${vp.height}`, async ({ page }) => {
        await mockVisitorRest(page);
        await page.setViewportSize(vp);

        await page.goto(SHOP_URL);
        await expect(page.getByTestId("visitor-sign-in")).toContainText(expectedSignIn);
        await assertBandGeometry(page, vp.width, "visitor-sign-in");
      });
    }

    test("arrow and logo navigate back to the hub", async ({ page }) => {
      await mockVisitorRest(page);
      await page.setViewportSize({ height: 844, width: 390 });

      await page.goto(SHOP_URL);
      await page.getByTestId("hub-band-back").click();
      await expect(page).toHaveURL(HUB_URL);
      await expect(page.getByTestId("hub-search-box")).toBeVisible();

      await page.goto(SHOP_URL);
      await page.getByTestId("back-to-hub").click();
      await expect(page).toHaveURL(HUB_URL);
      await expect(page.getByTestId("hub-search-box")).toBeVisible();
    });
  });
}

test.describe("hub return band (signed-in customer)", () => {
  test.use({ locale: "pt-BR", shop: SHOP });

  for (const vp of VIEWPORTS) {
    test(`keeps logo centered beside notification bell at ${vp.width}x${vp.height}`, async ({ page }) => {
      await signInAsCustomer(page);
      await mockCustomerRest(page, async (route, url) => {
        if (url.pathname.endsWith("/rpc/count_unread_notifications")) return json(route, 2), true;
        if (url.pathname.endsWith("/rpc/list_hub_shops")) return json(route, []), true;
        if (url.pathname.endsWith("/appointments")) return json(route, []), true;
      });
      await page.setViewportSize(vp);

      await page.goto(`${SHOP_URL}home`);
      await expect(page.getByTestId("notification-badge")).toHaveText("2");
      await assertBandGeometry(page, vp.width, "notification-bell");
    });
  }

  test("profile menu row navigates back to the hub", async ({ page }) => {
    await signInAsCustomer(page);
    await mockCustomerRest(page, async (route, url) => {
      if (url.pathname.endsWith("/rpc/count_unread_notifications")) return json(route, 0), true;
      if (url.pathname.endsWith("/rpc/list_hub_shops")) return json(route, []), true;
      if (url.pathname.endsWith("/appointments")) return json(route, []), true;
    });
    await page.setViewportSize({ height: 844, width: 390 });

    await page.goto(`${SHOP_URL}profile`);
    await page.getByTestId("menu-hub").click();
    await expect(page).toHaveURL(HUB_URL);
    await expect(page.getByTestId("hub-search-box")).toBeVisible();
  });
});
