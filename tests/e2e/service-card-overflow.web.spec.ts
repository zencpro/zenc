import type { Page } from "@playwright/test";

import { json } from "./customer-helpers";
import { defaultShop, expect, test } from "./fixtures";

const SHOP_ID = "11111111-1111-4111-8111-111111111111";
const SERVICE_ID = "44444444-4444-4444-8444-444444444444";
const PRO_1_ID = "22222222-2222-4222-8222-222222222221";
const PRO_2_ID = "22222222-2222-4222-8222-222222222222";
const SERVICE_NAME = "Pacote completo de tratamento e finalização premium";
const PRICE_LABEL = "a partir de R$ 1.200,00";

const LONG_WORD = "Tratamentocapilarintensivocompletosemespacos";

type ServiceCase = {
  id: string;
  label: string;
  name: string;
  priceCents: number | null;
  priceLabel: string;
  priceOnRequest: boolean;
};

const CASES: ServiceCase[] = [
  {
    id: SERVICE_ID,
    label: "long name",
    name: SERVICE_NAME,
    priceCents: 120000,
    priceLabel: PRICE_LABEL,
    priceOnRequest: false,
  },
  {
    id: "44444444-4444-4444-8444-444444444445",
    label: "single long word",
    name: LONG_WORD,
    priceCents: 120000,
    priceLabel: PRICE_LABEL,
    priceOnRequest: false,
  },
  {
    id: "44444444-4444-4444-8444-444444444446",
    label: "price on request",
    name: SERVICE_NAME,
    priceCents: null,
    priceLabel: "A combinar",
    priceOnRequest: true,
  },
];

function mockCatalog(page: Page, item: ServiceCase) {
  return page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const service = {
      active: true,
      archived_at: null,
      description: null,
      duration_minutes: 90,
      id: item.id,
      is_standard: false,
      name: item.name,
      price_cents: item.priceCents,
      price_on_request: item.priceOnRequest,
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
      const embedded = { active: true, duration_minutes: 90, name: item.name, price_cents: item.priceCents, price_on_request: item.priceOnRequest };

      return json(route, [
        { active: true, duration_override_minutes: null, id: "33333333-3333-4333-8333-333333333331", price_override_cents: null, professional_id: PRO_1_ID, service_id: item.id, services: embedded, professionals: { active: true, archived_at: null } },
        { active: true, duration_override_minutes: null, id: "33333333-3333-4333-8333-333333333332", price_override_cents: item.priceOnRequest ? null : 150000, professional_id: PRO_2_ID, service_id: item.id, services: embedded, professionals: { active: true, archived_at: null } },
      ]);
    }
    if (path.endsWith("/service_categories")) return json(route, []);
    if (route.request().method() === "GET") return json(route, []);
    return route.abort();
  });
}

test.describe("service card overflow", () => {
  test.use({ locale: "pt-BR", shop: { ...defaultShop, id: SHOP_ID } });

  for (const item of CASES) {
    for (const viewport of [
      { height: 640, width: 320 },
      { height: 640, width: 360 },
    ]) {
      test(`wraps ${item.label} and keeps ${item.priceLabel} inside card at ${viewport.width}px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await mockCatalog(page, item);
        await page.goto("/");

        const card = page.getByTestId(`visitor-service-${item.id}`);
        const name = card.getByText(item.name, { exact: true });
        const price = card.getByText(item.priceLabel, { exact: true });

        await expect(card).toBeVisible();
        await expect(price).toBeVisible();

        const cardBox = await card.boundingBox();
        const nameBox = await name.boundingBox();
        const priceBox = await price.boundingBox();

        expect(cardBox).not.toBeNull();
        expect(nameBox).not.toBeNull();
        expect(priceBox).not.toBeNull();

        // Long name wraps onto multiple lines inside the card.
        expect(nameBox!.height).toBeGreaterThan(28);
        expect(nameBox!.x + nameBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);
        // Price stays on one line inside the card's right edge without overlapping the name.
        expect(priceBox!.height).toBeLessThanOrEqual(32);
        expect(priceBox!.x).toBeGreaterThanOrEqual(nameBox!.x + nameBox!.width);
        expect(priceBox!.x + priceBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);

        const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);

        expect(scrollWidth).toBeLessThanOrEqual(viewport.width);
      });
    }
  }
});
