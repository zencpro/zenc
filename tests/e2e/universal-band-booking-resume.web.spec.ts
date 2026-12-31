import type { Page } from "@playwright/test";

import { addLocalDays } from "../../src/lib/dates/calendar-strip-days";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { expect, test } from "./fixtures";
import { customerId, customerRow, customerUserId, json, professionalId, professionalServiceId, shopId } from "./customer-helpers";

const SERVICE_ID = "77777777-7777-4777-8777-777777777777";
const ACCESS_INPUT = "correct-choice-1";
const TODAY = formatInstantInShopTime(new Date()).localDate;
const TOMORROW = addLocalDays(TODAY, 1);
const SLOT_START = `${TOMORROW}T12:00:00Z`;
const SLOT = { ends_at: `${TOMORROW}T12:30:00Z`, local_date: TOMORROW, local_time: "09:00:00", starts_at: SLOT_START };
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

async function mockAuthAndRest(page: Page) {
  await page.route("**/auth/v1/token**", async (route) => {
    const now = Math.floor(Date.now() / 1000);
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: customerUserId }))}.`;
    await json(route, {
      access_token: token,
      expires_at: now + 3600,
      expires_in: 3600,
      refresh_token: "e2e-refresh-token",
      token_type: "bearer",
      user: { email: "customer@example.com", id: customerUserId },
    });
  });

  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/shop_hours")) return await json(route, [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ end_time: "18:00:00", start_time: "09:00:00", weekday })));
    if (path.endsWith("/services")) return await json(route, [{ active: true, archived_at: null, description: null, duration_minutes: 30, id: SERVICE_ID, is_standard: false, name: "Cut", price_cents: 4000, price_on_request: false, shop_id: shopId }]);
    if (path.endsWith("/professionals")) return await json(route, [{ active: true, archived_at: null, avatar_url: null, id: professionalId, name: "Ana Pro", shop_id: shopId }]);
    if (path.endsWith("/professional_services")) return await json(route, [{ duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, professional_id: professionalId, service_id: SERVICE_ID, services: { duration_minutes: 30, name: "Cut", price_cents: 4000, price_on_request: false } }]);
    if (path.endsWith("/rpc/get_available_slots")) return await json(route, [SLOT]);
    if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Customer", role: "customer", user_id: customerUserId }]);
    if (path.endsWith("/rpc/ensure_my_customer")) return await json(route, customerRow({ id: customerId, shop_id: shopId, user_id: customerUserId }));
    if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
    if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
    return await json(route, []);
  });
}

async function submitLogin(page: Page) {
  await page.getByTestId("login-email").fill("customer@example.com");
  await page.getByTestId("login-password").fill(ACCESS_INPUT);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

async function pickTomorrow(page: Page) {
  const day = page.getByTestId(`month-calendar-day-${TOMORROW}`);
  if (!(await day.isVisible())) {
    await page.getByTestId("month-calendar-next").click();
  }
  await day.click();
  await expect(day).toHaveClass(/bg-ink/);
}

test.describe("booking resume from band sign-in", () => {
  test.use({ locale: "pt-BR", shop: SHOP });

  test("signing in from book/service resumes the same step and clears progress for /", async ({ page }) => {
    await mockAuthAndRest(page);
    await page.goto(`/book/service?shopId=${shopId}&professionalId=${professionalId}`);
    await active(page, "visitor-sign-in").click();
    await expect(page).toHaveURL(/\/login/);

    await submitLogin(page);
    await expect(page).toHaveURL(new RegExp(`/book/service\\?.*professionalId=${professionalId}`));
    await expect(active(page, "service-card-" + professionalServiceId)).toBeVisible();

    await page.goto("/");
    await expect(page).toHaveURL(/\/home/);
  });

  test("signing in from book/date resumes the same step with the picked day", async ({ page }) => {
    await mockAuthAndRest(page);
    await page.goto(`/book/date?shopId=${shopId}&professionalId=${professionalId}&professionalServiceId=${professionalServiceId}`);
    await pickTomorrow(page);

    await active(page, "visitor-sign-in").click();
    await submitLogin(page);

    await expect(page).toHaveURL(new RegExp(`/book/date\\?.*localDate=${TOMORROW}`));
    const day = page.getByTestId(`month-calendar-day-${TOMORROW}`);
    if (!(await day.isVisible())) {
      await page.getByTestId("month-calendar-next").click();
    }
    await expect(day).toHaveClass(/bg-ink/);

    await page.goto("/");
    await expect(page).toHaveURL(/\/home/);
  });

  test("signing in from book/time resumes the same step with the picked time", async ({ page }) => {
    await mockAuthAndRest(page);
    await page.goto(`/book/time?shopId=${shopId}&professionalId=${professionalId}&professionalServiceId=${professionalServiceId}&localDate=${TOMORROW}`);
    await active(page, "time-slot-09:00").click();
    await expect(active(page, "book-time-continue")).toBeEnabled();

    await active(page, "visitor-sign-in").click();
    await submitLogin(page);

    await expect(page).toHaveURL(/\/book\/time\?.*startsAt=/);
    await expect(active(page, "time-slot-09:00")).toHaveClass(/border-primary-400/);
    await expect(active(page, "book-time-continue")).toBeEnabled();

    await page.goto("/");
    await expect(page).toHaveURL(/\/home/);
  });

  test("tapping Entrar on /home after abandoning a booking lands on /home", async ({ page }) => {
    await mockAuthAndRest(page);
    await page.goto(`/book/date?shopId=${shopId}&professionalId=${professionalId}&professionalServiceId=${professionalServiceId}`);
    await pickTomorrow(page);
    await active(page, "visitor-sign-in").click();
    await expect(page).toHaveURL(/\/login/);

    // Leave login and sign in from the business home instead.
    await page.goto("/home");
    await active(page, "visitor-sign-in").click();
    await submitLogin(page);

    await expect(page).toHaveURL(/\/home/);
  });

  test("signing in from book/review restores notes without putting them in the URL", async ({ page }) => {
    await mockAuthAndRest(page);
    await page.goto(`/book/review?shopId=${shopId}&professionalId=${professionalId}&professionalServiceId=${professionalServiceId}&localDate=${TOMORROW}&startsAt=${encodeURIComponent(SLOT_START)}`);
    await active(page, "booking-notes-input").fill("Chego 5 minutos antes");
    await page.getByRole("button", { name: "Entrar para confirmar" }).click();
    await submitLogin(page);

    await expect(page).toHaveURL(/\/book\/review\?/);
    expect(page.url()).not.toContain("minutos");
    await expect(active(page, "booking-notes-input")).toHaveValue("Chego 5 minutos antes");
  });

  test("on a short phone the day step scrolls: its button is never behind the tab bar", async ({ page }) => {
    await mockAuthAndRest(page);
    await page.setViewportSize({ height: 568, width: 320 });
    await page.goto(`/book/date?shopId=${shopId}&professionalId=${professionalId}&professionalServiceId=${professionalServiceId}`);
    const button = page.getByTestId("book-date-continue");

    await expect(button).toBeVisible();
    await page.mouse.move(160, 300);
    await page.mouse.wheel(0, 2000);
    const tabBar = (await page.getByTestId("tab-home").boundingBox())!;

    await expect.poll(async () => { const box = (await button.boundingBox())!; return box.y + box.height; }).toBeLessThanOrEqual(tabBar.y);
  });
});
