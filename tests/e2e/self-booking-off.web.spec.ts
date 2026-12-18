import { defaultShop, expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { appointmentRow, businessRow, isHistoryQuery, json, mockCustomerRest, signInAsCustomer } from "./customer-helpers";

const ownerId = "66666666-6666-4666-8666-666666666666";
const message = "The business makes the bookings";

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

test.describe("the owner", () => {
  test("turns customer self-booking off and saves it", async ({ page }) => {
    let patch: Record<string, unknown> | null = null;

    await signInAsOwner(page);
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
      if (path.endsWith("/shops") && route.request().method() === "PATCH") {
        patch = route.request().postDataJSON() as Record<string, unknown>;

        return json(route, null);
      }
      if (path.endsWith("/shop_hours")) return json(route, [{ end_time: "18:00:00", start_time: "09:00:00", weekday: 1 }]);
      if (path.endsWith("/rpc/set_shop_hours")) return json(route, null);
      if (path.endsWith("/rpc/list_owner_professionals") || path.endsWith("/schedule_overrides")) return json(route, []);
      await route.abort();
    });

    await page.goto("/shop");
    await expect(page.getByTestId("shop-day-1")).toBeVisible();
    await page.getByTestId("shop-self-booking").click();
    await page.getByTestId("shop-save").click();

    await expect(page.getByText("Shop details saved.")).toBeVisible();
    expect(patch).toMatchObject({ self_booking_enabled: false });
  });
});

test.describe("with self-booking off", () => {
  test.use({ shop: { ...defaultShop, self_booking_enabled: false, whatsapp: "11999998888" } });

  test("the link page says the business makes the bookings", async ({ page }) => {
    await page.goto("/login");

    await expect(page.getByTestId("self-booking-off")).toContainText(message);
    await expect(page.getByTestId("shop-whatsapp")).toBeVisible();
  });

  test("the customer cannot book or reschedule, and can still cancel", async ({ page }) => {
    let cancelled = false;

    const offBusiness = businessRow({ self_booking_enabled: false, whatsapp: "11999998888" });

    await signInAsCustomer(page);
    await mockCustomerRest(page, async (route, url) => {
      if (url.pathname.endsWith("/appointments")) {
        await json(route, cancelled || isHistoryQuery(url) ? [] : [appointmentRow({ shops: offBusiness })]);

        return true;
      }
      if (url.pathname.endsWith("/rpc/cancel_appointment")) {
        cancelled = true;
        await json(route, [appointmentRow({ shops: offBusiness, status: "cancelled" })]);

        return true;
      }
    });

    // The tab pager keeps Home and Agendar mounted side by side: the notice in the viewport is the current tab's.
    const notices = page.getByTestId("self-booking-off");

    await page.goto("/");
    await expect(notices.first()).toContainText(message);
    await expect(notices.first()).toBeInViewport();

    await page.getByTestId("tab-book").click();
    await expect(page).toHaveURL(/\/book/);
    await expect(notices.last()).toBeInViewport();
    await expect(notices.last()).toContainText(message);
    // The mocked professional would be the first booking step.
    await expect(page.getByRole("button", { name: "Browser Professional" })).toHaveCount(0);

    await page.getByTestId("tab-appointments").click();
    await page.getByTestId("appointment-card-appointment-upcoming").click();
    await expect(page.getByTestId("appointment-reschedule-appointment-upcoming")).toHaveCount(0);
    await page.getByTestId("appointment-cancel-appointment-upcoming").click();
    await page.getByTestId("appointment-cancel-confirm-appointment-upcoming").click();
    await expect(page.getByText("Appointment cancelled.")).toBeVisible();
    expect(cancelled).toBe(true);
  });

  // The Category step came after this switch: an old or typed link must not open it either.
  for (const path of ["/book/category?professionalId=browser-pro", "/book/service?professionalId=browser-pro&categoryId=all"]) {
    test(`a direct link to ${path.split("?")[0]} shows the notice instead of the step`, async ({ page }) => {
      await signInAsCustomer(page);
      await mockCustomerRest(page, async (route, url) => {
        if (url.pathname.endsWith("/professional_services")) {
          await json(route, [{ duration_override_minutes: null, id: "ps1", price_override_cents: null, service_id: "s1", services: { duration_minutes: 30, name: "Browser Cut", price_cents: 4000 } }]);
          return true;
        }
        if (url.pathname.endsWith("/service_categories")) {
          await json(route, [{ id: "hair", name: "Hair", position: 1, service_category_links: [{ service_id: "s1" }] }]);
          return true;
        }
      });

      await page.goto(path);

      await expect(page.getByTestId("self-booking-off").last()).toContainText(message);
      await expect(page.getByTestId("self-booking-off").last()).toBeInViewport();
      await expect(page.getByTestId("category-card-hair")).toHaveCount(0);
      await expect(page.getByTestId("service-card-ps1")).toHaveCount(0);
    });
  }
});
