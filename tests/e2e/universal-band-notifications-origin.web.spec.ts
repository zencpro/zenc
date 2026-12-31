import type { Page } from "@playwright/test";

import { addLocalDays } from "../../src/lib/dates/calendar-strip-days";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";
import { expect, test } from "./fixtures";
import { appointmentRow, isHistoryQuery, json, mockCustomerRest, professionalId, professionalServiceId, shopId, signInAsCustomer } from "./customer-helpers";

const OWNER_ID = "55555555-5555-4555-8555-555555555555";
const PRO_USER_ID = "66666666-6666-4666-8666-666666666666";
const TODAY = formatInstantInShopTime(new Date()).localDate;
const TOMORROW = addLocalDays(TODAY, 1);
const SLOT_START = `${TOMORROW}T12:00:00Z`;
const SLOT = { ends_at: `${TOMORROW}T12:30:00Z`, local_date: TOMORROW, local_time: "09:00:00", starts_at: SLOT_START };
const active = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:not([aria-hidden="true"] *)`);

async function signInStaff(page: Page, userId: string) {
  await page.addInitScript(({ id }) => {
    const now = Math.floor(Date.now() / 1000);
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: id }))}.`;
    const session = JSON.stringify({
      access_token: token,
      expires_at: now + 3600,
      expires_in: 3600,
      refresh_token: "e2e-refresh-token",
      token_type: "bearer",
      user: { id },
    });
    localStorage.setItem("sb-example-auth-token", session);
    localStorage.setItem("sb-127-auth-token", session);
  }, { id: userId });
}

async function mockOwner(page: Page) {
  const customers = [{ active: true, archived_at: null, email: null, full_name: "Ana Customer", id: "c1", phone: null, shop_id: shopId, user_id: null }];

  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
    if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 1);
    if (path.endsWith("/shops")) return await json(route, [{ id: shopId, name: "Espaço Marina", slug: "espaco-marina" }]);
    if (path.endsWith("/rpc/list_owner_professionals")) return await json(route, [{ active: true, archived_at: null, id: professionalId, name: "Ana Pro", shop_id: shopId, user_id: null }]);
    if (path.endsWith("/services")) return await json(route, [{ active: true, archived_at: null, description: null, duration_minutes: 30, id: "s1", is_standard: true, name: "Cut", price_cents: 4000, shop_id: shopId }]);
    if (path.endsWith("/professional_services")) return await json(route, [{ active: true, archived_at: null, duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, professional_id: professionalId, service_id: "s1", shop_id: shopId }]);
    if (path.endsWith("/customers")) return await json(route, customers);
    if (path.endsWith("/rpc/search_shop_customers")) return await json(route, [{ email: null, full_name: "Ana Customer", has_account: false, id: "c1", phone: null }]);
    if (path.endsWith("/rpc/get_shop_report")) return await json(route, { days: [], packages: { count: 0, items: [], paid_cents: 0 }, professionals: [], services: [] });
    if (path.endsWith("/rpc/get_available_slots")) return await json(route, [SLOT]);
    return await json(route, []);
  });
}

async function mockPro(page: Page) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Pro", role: "professional", user_id: PRO_USER_ID }]);
    if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
    if (path.endsWith("/shops")) return await json(route, [{ id: shopId, name: "Espaço Marina", slug: "espaco-marina" }]);
    if (path.endsWith("/rpc/get_my_professional_profile")) return await json(route, [{ id: professionalId, name: "Ana Pro", shop_id: shopId }]);
    return await json(route, []);
  });
}

async function pickTomorrow(page: Page) {
  const day = page.getByTestId(`month-calendar-day-${TOMORROW}`);
  if (!(await day.isVisible())) {
    await page.getByTestId("month-calendar-next").click();
  }
  await day.click();
  await expect(day).toHaveClass(/bg-ink/);
}

test.describe("notifications origin return", () => {
  test("customer bell in mid-booking returns to the same date step with the picked day", async ({ page }) => {
    await signInAsCustomer(page);
    await mockCustomerRest(page, async (route, url) => {
      if (url.pathname.endsWith("/rpc/count_unread_notifications")) return json(route, 1).then(() => true);
      if (url.pathname.endsWith("/rpc/claim_my_records")) return json(route, 0).then(() => true);
      if (url.pathname.endsWith("/shop_hours")) return json(route, [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ end_time: "18:00:00", start_time: "09:00:00", weekday }))).then(() => true);
      if (url.pathname.endsWith("/rpc/get_current_profile")) return false;
      await json(route, []);

      return true;
    });

    await page.goto(`/book/date?shopId=${shopId}&professionalId=${professionalId}&professionalServiceId=${professionalServiceId}`);
    await pickTomorrow(page);
    await active(page, "notification-bell").click();
    await expect(page).toHaveURL(/\/notifications\?from=/);

    await active(page, "back").click();
    await expect(page).toHaveURL(/\/book\/date/);
    await expect(page.getByTestId(`month-calendar-day-${TOMORROW}`)).toHaveClass(/bg-ink/);
  });

  test("customer bell during reschedule keeps the active step and choices", async ({ page }) => {
    await signInAsCustomer(page);
    await mockCustomerRest(page, async (route, url) => {
      if (url.pathname.endsWith("/rpc/count_unread_notifications")) return json(route, 1).then(() => true);
      if (url.pathname.endsWith("/rpc/claim_my_records")) return json(route, 0).then(() => true);
      if (url.pathname.endsWith("/appointments")) return json(route, isHistoryQuery(url) ? [] : [appointmentRow()]).then(() => true);
      if (url.pathname.endsWith("/rpc/get_available_slots")) return json(route, [SLOT]).then(() => true);
      if (url.pathname.endsWith("/rpc/get_current_profile")) return false;
      await json(route, []);

      return true;
    });

    await page.goto(`/reschedule?appointmentId=appointment-upcoming&professionalId=${professionalId}&professionalServiceId=${professionalServiceId}`);
    await active(page, "reschedule-continue").click();
    await expect(active(page, "time-slot-09:00")).toBeVisible();
    await active(page, "time-slot-09:00").click();
    await expect(active(page, "time-slot-09:00")).toHaveClass(/border-primary-400/);

    await active(page, "notification-bell").click();
    await expect(page).toHaveURL(/\/notifications\?from=/);
    await active(page, "back").click();

    await expect(page).toHaveURL(/\/reschedule/);
    await expect(active(page, "time-slot-09:00")).toHaveClass(/border-primary-400/);

    // The browser's own Back still goes one step back inside the flow.
    await page.goBack();
    await expect(active(page, "reschedule-continue")).toBeVisible();
    await expect(page).toHaveURL(/\/reschedule/);
  });

  test("owner bell inside staff booking returns to the same step with the choice kept", async ({ page }) => {
    await signInStaff(page, OWNER_ID);
    await mockOwner(page);
    await page.goto("/appointment-form");

    await active(page, "owner-customer-search").fill("Ana");
    await active(page, "owner-customer-list").getByRole("radio", { name: /Ana Customer/ }).click();
    await expect(active(page, "owner-service-list")).toBeVisible();

    await active(page, "notification-bell").click();
    await expect(page).toHaveURL(/\/owner-notifications\?from=/);
    await active(page, "back").click();

    await expect(page).toHaveURL(/\/appointment-form/);
    await expect(active(page, "owner-service-list")).toBeVisible();
  });

  test("owner switching to another tab resets the staff booking flow on return", async ({ page }) => {
    await signInStaff(page, OWNER_ID);
    await mockOwner(page);
    await page.goto("/appointment-form");

    await active(page, "owner-customer-search").fill("Ana");
    await active(page, "owner-customer-list").getByRole("radio", { name: /Ana Customer/ }).click();
    await expect(active(page, "owner-service-list")).toBeVisible();

    await page.getByTestId("tab-revenue").click();
    await expect(page).toHaveURL(/\/revenue/);
    // Back in the same app (a reload would start over anyway).
    await page.goBack();
    await expect(page).toHaveURL(/\/appointment-form/);
    await expect(active(page, "owner-customer-search")).toBeVisible();
    await expect(active(page, "owner-service-list")).toHaveCount(0);
  });

  test("notifications opened directly by address return to their fixed parents for all roles", async ({ page }) => {
    await signInAsCustomer(page);
    await mockCustomerRest(page, async (route, url) => {
      if (url.pathname.endsWith("/rpc/get_current_profile")) return false;
      await json(route, []);

      return true;
    });
    await page.goto("/notifications");
    await active(page, "back").click();
    await expect(page).toHaveURL(/\/home$/);

    await page.unroute("**/rest/v1/**");
    await signInStaff(page, OWNER_ID);
    await mockOwner(page);
    await page.goto("/owner-notifications");
    await active(page, "back").click();
    await expect(page).toHaveURL(/\/agenda$/);

    await page.unroute("**/rest/v1/**");
    await signInStaff(page, PRO_USER_ID);
    await mockPro(page);
    await page.goto("/professional-notifications");
    await active(page, "back").click();
    await expect(page).toHaveURL(/\/my-agenda$/);
  });

  test("browser Back from notifications returns to the origin screen", async ({ page }) => {
    await signInStaff(page, OWNER_ID);
    await mockOwner(page);
    await page.goto("/revenue");
    await active(page, "notification-bell").click();
    await expect(page).toHaveURL(/\/owner-notifications\?from=/);

    await page.goBack();
    await expect(page).toHaveURL(/\/revenue/);
  });
});
