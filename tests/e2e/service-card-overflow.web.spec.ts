import type { Page } from "@playwright/test";

import { json } from "./customer-helpers";
import { defaultShop, expect, test } from "./fixtures";

const SHOP_ID = "11111111-1111-4111-8111-111111111111";
const SERVICE_ID = "44444444-4444-4444-8444-444444444444";
const PRO_1_ID = "22222222-2222-4222-8222-222222222221";
const PRO_2_ID = "22222222-2222-4222-8222-222222222222";
const SERVICE_NAME = "Pacote completo de tratamento e finalização premium";
const PRICE_LABEL = "a partir de R$ 1.200,00";

function mockCatalog(page: Page) {
  return page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const service = {
      active: true,
      archived_at: null,
      description: null,
      duration_minutes: 90,
      id: SERVICE_ID,
      is_standard: false,
      name: SERVICE_NAME,
      price_cents: 120000,
      price_on_request: false,
      shop_id: SHOP_ID,
    };

    if (path.endsWith("/shop_hours")) return json(route, [{ end_time: "18:00:00", start_time: "09:00:00", weekday: 1 }]);
    if (path.endsWith("/services")) return json(route, [service]);
    if (path.endsWith("/professionals")) {
      return json(route, [
        { active: true, archived_at: null, avatar_url: null, id: PRO_1_ID, name: "Ana", shop_id: SHOP_ID },
        { active: true, archived_at: null, avatar_url: null, id: PRO_2_ID, name: "Bia", shop_id: SHOP_ID },
      ]);
    }
    if (path.endsWith("/professional_services")) {
      const embedded = { duration_minutes: 90, name: SERVICE_NAME, price_cents: 120000, price_on_request: false };

      return json(route, [
        { duration_override_minutes: null, id: "33333333-3333-4333-8333-333333333331", price_override_cents: null, professional_id: PRO_1_ID, service_id: SERVICE_ID, services: embedded },
        { duration_override_minutes: null, id: "33333333-3333-4333-8333-333333333332", price_override_cents: 150000, professional_id: PRO_2_ID, service_id: SERVICE_ID, services: embedded },
      ]);
    }
    if (path.endsWith("/service_categories")) return json(route, []);
    if (route.request().method() === "GET") return json(route, []);
    return route.abort();
  });
}

test.describe("service card overflow", () => {
  test.use({ locale: "pt-BR", shop: { ...defaultShop, id: SHOP_ID } });

  for (const viewport of [
    { height: 640, width: 320 },
    { height: 640, width: 360 },
  ]) {
    test(`wraps long name and keeps price inside card at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await mockCatalog(page);
      await page.goto("/");

      const card = page.getByTestId(`visitor-service-${SERVICE_ID}`);
      const name = card.getByText(SERVICE_NAME, { exact: true });
      const price = card.getByText(PRICE_LABEL, { exact: true });

      await expect(card).toBeVisible();
      await expect(price).toBeVisible();

      const cardBox = await card.boundingBox();
      const nameBox = await name.boundingBox();
      const priceBox = await price.boundingBox();

      expect(cardBox).not.toBeNull();
      expect(nameBox).not.toBeNull();
      expect(priceBox).not.toBeNull();

      // Long name wraps onto multiple lines.
      expect(nameBox!.height).toBeGreaterThan(28);
      // Price stays on one line inside the card's right edge without overlapping the name.
      expect(priceBox!.height).toBeLessThanOrEqual(32);
      expect(priceBox!.x).toBeGreaterThanOrEqual(nameBox!.x + nameBox!.width);
      expect(priceBox!.x + priceBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);

      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);

      expect(scrollWidth).toBeLessThanOrEqual(viewport.width);
    });
  }
});
