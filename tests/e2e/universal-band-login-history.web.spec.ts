import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";
import { json, professionalId, professionalServiceId, shopId } from "./customer-helpers";

const SHOP_URL = "http://espaco-marina.localhost:4173/";
const HUB_URL = "http://localhost:4173/";
const SERVICE_ID = "77777777-7777-4777-8777-777777777777";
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

const active = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:not([aria-hidden="true"] *)`);

async function mockVisitor(page: Page) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/professionals")) return await json(route, [{ active: true, archived_at: null, avatar_url: null, id: professionalId, name: "Ana Pro", shop_id: shopId }]);
    if (path.endsWith("/professional_services")) {
      return await json(route, [{ duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, professional_id: professionalId, service_id: SERVICE_ID, services: { duration_minutes: 30, name: "Cut", price_cents: 4000, price_on_request: false } }]);
    }
    return await json(route, []);
  });
}

test.describe("login history and single login entry", () => {
  test.use({ locale: "pt-BR", shop: SHOP });

  test("booking step to login to signup then Back, Back returns to the booking step", async ({ page }) => {
    await mockVisitor(page);
    await page.goto(`${SHOP_URL}book/service?shopId=${shopId}&professionalId=${professionalId}`);
    await active(page, "visitor-sign-in").click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page).toHaveURL(/\/signup/);

    await active(page, "back").click();
    await expect(page).toHaveURL(/\/login/);

    await active(page, "back").click();
    await expect(page).toHaveURL(new RegExp(`/book/service\\?.*professionalId=${professionalId}`));
    await expect(active(page, "service-card-" + professionalServiceId)).toBeVisible();
  });

  test("login to forgot-password then back to sign in keeps one login before returning to booking", async ({ page }) => {
    await mockVisitor(page);
    await page.goto(`${SHOP_URL}book/date?shopId=${shopId}&professionalId=${professionalId}&professionalServiceId=${professionalServiceId}`);
    await active(page, "visitor-sign-in").click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByRole("button", { name: "Esqueci minha senha" }).click();
    await expect(page).toHaveURL(/\/forgot-password/);

    await page.getByRole("button", { name: "Voltar para entrar" }).click();
    await expect(page).toHaveURL(/\/login/);

    await active(page, "back").click();
    await expect(page).toHaveURL(new RegExp(`/book/date\\?.*professionalServiceId=${professionalServiceId}`));
  });

  test("login opened directly by address on a shop host returns to /home", async ({ page }) => {
    await mockVisitor(page);
    await page.goto(`${SHOP_URL}login`);
    await active(page, "back").click();
    await expect(page).toHaveURL(/\/home$/);
  });

  test("login opened directly by address on the bare hub returns to /", async ({ page }) => {
    await mockVisitor(page);
    await page.goto(`${HUB_URL}login`);
    await active(page, "back").click();
    await expect(page).toHaveURL(HUB_URL);
    await expect(page.getByTestId("hub-search-box")).toBeVisible();
  });
});
