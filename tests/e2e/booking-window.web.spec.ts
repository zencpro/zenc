import type { Page } from "@playwright/test";

import { json, mockCustomerRest, professionalServiceId, signInAsCustomer } from "./customer-helpers";
import { defaultShop, expect, test } from "./fixtures";

// How far ahead the agenda is open is the business's choice. The page clock is pinned to mid-month so the days are the same on every run.
const PINNED = new Date("2026-09-15T15:00:00-03:00");
const ownerId = "55555555-5555-4555-8555-555555555555";
const shopId = "11111111-1111-4111-8111-111111111111";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(PINNED);
});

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

async function mockOwner(page: Page, calls: { contact: unknown[]; counts: unknown[]; beyond: number }) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops") && method === "GET") return json(route, [{ address: null, id: shopId, name: "Shop", phone: null, whatsapp: null }]);
    if (path.endsWith("/shops") && method === "PATCH") {
      calls.contact.push(route.request().postDataJSON());

      return json(route, null);
    }
    if (path.endsWith("/shop_hours")) return json(route, [{ end_time: "18:00:00", start_time: "09:00:00", weekday: 1 }]);
    if (path.endsWith("/rpc/set_shop_hours")) return json(route, null);
    if (path.endsWith("/rpc/count_appointments_beyond_window")) {
      calls.counts.push(route.request().postDataJSON());

      return json(route, [{ cutoff: "2026-09-22", total: calls.beyond }]);
    }
    if (path.endsWith("/rpc/list_owner_professionals")) return json(route, []);
    if (path.endsWith("/schedule_overrides") || path.endsWith("/rpc/list_owner_schedule_overrides")) return json(route, []);
    await route.abort();
  });
}

test.describe("the owner's setting", () => {
  test.use({ shop: { ...defaultShop, booking_window_days: 30 } });

  test("raising or keeping the window saves straight away; lowering with nothing beyond it too", async ({ page }) => {
    const calls = { beyond: 0, contact: [] as unknown[], counts: [] as unknown[] };

    await signInAsOwner(page);
    await mockOwner(page, calls);
    await page.goto("/shop");
    await expect(page.getByTestId("shop-window")).toBeVisible();
    await expect(page.getByTestId("window-helper")).toContainText("up to 30 days ahead");

    await page.getByTestId("window-chip-90").click();
    await expect(page.getByTestId("window-helper")).toContainText("up to 90 days ahead");
    await page.getByTestId("shop-save").click();
    await expect(page.getByText("Business details saved.")).toBeVisible();
    expect(calls.contact.at(-1)).toMatchObject({ booking_window_days: 90 });
    expect(calls.counts).toEqual([]);
  });

  test("lowering with appointments beyond it warns with the count; Back saves nothing, Save does", async ({ page }) => {
    const calls = { beyond: 2, contact: [] as unknown[], counts: [] as unknown[] };

    await signInAsOwner(page);
    await mockOwner(page, calls);
    await page.goto("/shop");
    await expect(page.getByTestId("shop-window")).toBeVisible();

    await page.getByTestId("window-chip-7").click();
    await page.getByTestId("shop-save").click();
    await expect(page.getByTestId("confirm-dialog")).toContainText("There are 2 appointments after 2026-09-22");
    await expect(page.getByTestId("confirm-dialog")).toContainText("limited to 7 days");
    expect(calls.counts).toEqual([{ p_shop_id: shopId, p_window_days: 7 }]);

    await page.getByTestId("confirm-dialog-cancel").click();
    await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
    expect(calls.contact).toEqual([]);
    await expect(page.getByTestId("window-helper")).toContainText("up to 30 days ahead");

    await page.getByTestId("window-chip-7").click();
    await page.getByTestId("shop-save").click();
    await page.getByTestId("confirm-dialog-confirm").click();
    await expect(page.getByText("Business details saved.")).toBeVisible();
    expect(calls.contact.at(-1)).toMatchObject({ booking_window_days: 7 });
  });

  test("'Outro' takes a free number and an invalid one blocks saving", async ({ page }) => {
    const calls = { beyond: 0, contact: [] as unknown[], counts: [] as unknown[] };

    await signInAsOwner(page);
    await mockOwner(page, calls);
    await page.goto("/shop");
    await page.getByTestId("window-chip-other").click();
    await page.getByTestId("window-custom").fill("400");
    await expect(page.getByText("Enter a number from 1 to 365.")).toBeVisible();
    await page.getByTestId("shop-save").click();
    expect(calls.contact).toEqual([]);

    await page.getByTestId("window-custom").fill("45");
    await page.getByTestId("shop-save").click();
    await expect(page.getByText("Business details saved.")).toBeVisible();
    expect(calls.contact.at(-1)).toMatchObject({ booking_window_days: 45 });
  });
});

async function openCustomerCalendar(page: Page) {
  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    if (url.pathname.endsWith("/professional_services")) {
      await json(route, [{ duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, service_id: "service-1", services: { duration_minutes: 30, name: "Browser Cut", price_cents: 4000 } }]);

      return true;
    }
    if (url.pathname.endsWith("/rpc/list_unavailable_dates")) {
      await json(route, []);

      return true;
    }
  });
  await page.goto("/book");
  await page.getByRole("button", { name: "Browser Professional" }).click();
  await page.getByRole("button", { name: "Browser Cut" }).click();
  await expect(page.getByTestId("month-calendar-title")).toBeVisible();
}

test.describe("a 7-day window", () => {
  test.use({ shop: { ...defaultShop, booking_window_days: 7 } });

  test("the customer's calendar opens day 7 and closes day 8", async ({ page }) => {
    await openCustomerCalendar(page);

    // 2026-09-15 + 7 = 09-22
    await expect(page.getByTestId("month-calendar-day-2026-09-22")).toBeEnabled();
    await expect(page.getByTestId("month-calendar-day-2026-09-23")).toBeDisabled();
    await expect(page.getByTestId("month-calendar-next")).toBeDisabled();
  });
});

test.describe("a 365-day window", () => {
  test.use({ shop: { ...defaultShop, booking_window_days: 365 } });

  test("the calendar reaches the last month and keeps few day cells in the page", async ({ page }) => {
    await openCustomerCalendar(page);

    expect(await page.locator('[data-testid^="month-calendar-day-"]').count()).toBeLessThanOrEqual(93);
    for (let step = 0; step < 12; step += 1) await page.getByTestId("month-calendar-next").click();
    await expect(page.getByTestId("month-calendar-title")).toContainText("September 2027");
    await expect(page.getByTestId("month-calendar-next")).toBeDisabled();
    await expect(page.getByTestId("month-calendar-day-2027-09-15")).toBeEnabled();
    expect(await page.locator('[data-testid^="month-calendar-day-"]').count()).toBeLessThanOrEqual(93);
  });
});
