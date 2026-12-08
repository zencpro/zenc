import { expect, test } from "./fixtures";

import {
  appointmentRow, professionalId, professionalServiceId, customerId, customerUserId, json, mockCustomerRest, shopId, signInAsCustomer,
} from "./customer-helpers";

const slot = { ends_at: "2026-08-17T12:30:00Z", local_date: "2026-08-17", local_time: "09:00:00", starts_at: "2026-08-17T12:00:00Z" };

function bookingRest(
  page: import("@playwright/test").Page,
  onBook: (payload: Record<string, unknown>) => Promise<void> | void,
  bookStatus = 200,
  extra?: (route: import("@playwright/test").Route, url: URL) => Promise<boolean | void> | boolean | void,
) {
  return mockCustomerRest(page, async (route, url) => {
    if (extra && (await extra(route, url)) === true) return true;
    if (url.pathname.endsWith("/professional_services")) {
      await json(route, [{
        duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, service_id: "service-1",
        services: { duration_minutes: 30, name: "Browser Cut", price_cents: 4000 },
      }]);
      return true;
    }
    if (url.pathname.endsWith("/rpc/get_available_slots")) {
      expect((route.request().postDataJSON() as Record<string, unknown>).local_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      await json(route, [slot]);
      return true;
    }
    if (url.pathname.endsWith("/rpc/book_appointment")) {
      await onBook(route.request().postDataJSON() as Record<string, unknown>);
      if (bookStatus !== 200) {
        await json(route, { code: "23P01", message: "overlap" }, 409);
        return true;
      }
      await json(route, [{
        professional_buffer_minutes_snapshot: 0, professional_id: professionalId, professional_service_id: professionalServiceId,
        created_at: "2026-08-13T10:00:00Z", customer_id: customerId, ends_at: slot.ends_at, id: "appointment-1",
        notes: null, occupied_until: slot.ends_at, service_duration_minutes_snapshot: 30, service_id: "service-1",
        service_name_snapshot: "Browser Cut", service_price_cents_snapshot: 4000, shop_id: shopId, source: "customer",
        starts_at: slot.starts_at, status: "scheduled", updated_at: "2026-08-13T10:00:00Z",
      }]);
      return true;
    }
  });
}

// Earlier wizard screens stay mounted (aria-hidden) in the stack; address the active one.
const active = (page: import("@playwright/test").Page, testId: string) => page.locator(`[data-testid="${testId}"]:not([aria-hidden="true"] *)`);

async function walkToReview(page: import("@playwright/test").Page) {
  await page.goto("/book");
  // One shop: the picker is skipped and the professional list opens directly.
  await page.getByRole("button", { name: "Browser Professional" }).click();
  await page.getByRole("button", { name: "Browser Cut" }).click();
  await expect(page.getByTestId("month-calendar-title")).toBeVisible();
  await expect(page.getByTestId("month-calendar-prev")).toBeDisabled();
  // On the 1st of a 31-day month the booking window fits in one month, so there is nothing to page to.
  if (await page.getByTestId("month-calendar-next").isEnabled()) {
    await page.getByTestId("month-calendar-next").click();
    await page.getByTestId("month-calendar-prev").click();
  }
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose a time" })).toBeVisible();
  await expect(active(page, "step-label")).toHaveText("Step 4 of 6 · Time");
  await expect(page.getByText(/^\d{4}-\d{2}-\d{2}$/)).toBeVisible();
  await expect(page.getByTestId("book-time-continue")).toBeDisabled();
  await page.getByRole("button", { name: "09:00" }).click();
  await page.getByTestId("book-time-continue").click();
  await expect(page.getByTestId("booking-review-scroll")).toBeVisible();
  await expect(active(page, "step-label")).toHaveText("Step 5 of 6 · Review");
  await expect(page.getByTestId("booking-summary")).toContainText("09:00");
  await page.getByRole("button", { name: "Confirm booking" }).click();
}

test("an authenticated customer can select a slot and submit a booking", async ({ page }) => {
  let bookingPayload: Record<string, unknown> | null = null;
  await page.setViewportSize({ height: 480, width: 320 });
  await signInAsCustomer(page);
  await bookingRest(page, (payload) => { bookingPayload = payload; });

  await walkToReview(page);

  // After confirming, the customer goes back to Home, where the confirmation is shown.
  await expect(page).toHaveURL(/\/home/);
  await expect(page.getByText("Booked! Waiting for the professional to confirm.")).toBeVisible();
  expect(bookingPayload).toMatchObject({ customer_id: customerId, source: "customer", starts_at: "2026-08-17T12:00:00Z" });
});

test("the customer picks a category, then a service, and the booking finishes", async ({ page }) => {
  let bookingPayload: Record<string, unknown> | null = null;
  await signInAsCustomer(page);
  await bookingRest(page, (payload) => { bookingPayload = payload; }, 200, async (route, url) => {
    if (url.pathname.endsWith("/professional_services")) {
      await json(route, [
        { duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, service_id: "service-1", services: { duration_minutes: 30, name: "Browser Cut", price_cents: 4000 } },
        { duration_override_minutes: null, id: "professional-service-2", price_override_cents: null, service_id: "service-2", services: { duration_minutes: 20, name: "Browser Shave", price_cents: 3000 } },
      ]);
      return true;
    }
    if (url.pathname.endsWith("/service_categories")) {
      await json(route, [
        { id: "hair", name: "Hair", position: 1, service_category_links: [{ service_id: "service-1" }] },
        { id: "beard", name: "Beard", position: 2, service_category_links: [{ service_id: "service-1" }] },
      ]);
      return true;
    }
  });

  await page.goto("/book");
  await page.getByRole("button", { name: "Browser Professional" }).click();
  await expect(active(page, "step-label")).toHaveText("Step 2 of 7 · Category");
  await expect(page.getByTestId("category-card-hair")).toHaveText("Hair · 1 service");
  await expect(page.getByTestId("category-card-beard")).toHaveText("Beard · 1 service");
  await expect(page.getByTestId("category-card-other")).toHaveText("Other · 1 service");
  await expect(page.getByTestId("category-card-all")).toHaveText("See all services");

  await page.getByTestId("category-card-other").click();
  await expect(active(page, "step-label")).toHaveText("Step 3 of 7 · Service");
  await expect(page.getByRole("button", { name: "Browser Shave" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Browser Cut" })).toHaveCount(0);

  // Back from the services returns to the cards.
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByTestId("category-card-beard").click();
  await page.getByRole("button", { name: "Browser Cut" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "09:00" }).click();
  await page.getByTestId("book-time-continue").click();
  await page.getByRole("button", { name: "Confirm booking" }).click();

  await expect(page).toHaveURL(/\/home/);
  expect(bookingPayload).toMatchObject({ professional_service_id: professionalServiceId, starts_at: slot.starts_at });
});

test("a new booking appears on Home and Agenda without reloading", async ({ page }) => {
  let booked = false;
  await signInAsCustomer(page);
  await bookingRest(page, () => { booked = true; }, 200, async (route, url) => {
    if (url.pathname.endsWith("/appointments")) {
      await json(route, booked ? [appointmentRow()] : []);
      return true;
    }
  });

  // Home loads first (empty) and stays mounted under the tab bar.
  await page.goto("/home");
  await expect(page.getByText("No upcoming appointments")).toBeVisible();

  await page.getByTestId("tab-book").click();
  await page.getByRole("button", { name: "Browser Professional" }).click();
  await page.getByRole("button", { name: "Browser Cut" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "09:00" }).click();
  await page.getByTestId("book-time-continue").click();
  await page.getByRole("button", { name: "Confirm booking" }).click();

  // Confirming returns to Home, which already lists the new appointment.
  await expect(page).toHaveURL(/\/home/);
  await expect(page.getByTestId("home-next-appointment")).toBeVisible();

  await page.getByTestId("tab-appointments").click();
  await expect(page.getByTestId("appointment-card-appointment-upcoming")).toBeVisible();

  // The booking flow was reset: Book starts over instead of showing the old review screen.
  await page.getByTestId("tab-book").click();
  await expect(page.getByRole("button", { name: "Browser Professional" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm booking" })).not.toBeVisible();
});

test("a customer sees an unavailable error when booking loses the slot", async ({ page }) => {
  let bookingPayload: Record<string, unknown> | null = null;
  await signInAsCustomer(page);
  await bookingRest(page, (payload) => { bookingPayload = payload; }, 409);

  await walkToReview(page);

  await expect(page.getByText("That time is no longer available.")).toBeVisible();
  await expect(page.getByText("Booked! Waiting for the professional to confirm.")).not.toBeVisible();
  expect(bookingPayload).toMatchObject({ customer_id: customerId, source: "customer", starts_at: "2026-08-17T12:00:00Z" });
});

async function openReview(page: import("@playwright/test").Page) {
  await page.goto("/book");
  await page.getByRole("button", { name: "Browser Professional" }).click();
  await page.getByRole("button", { name: "Browser Cut" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "09:00" }).click();
  await page.getByTestId("book-time-continue").click();
}

test("review explains the disabled confirm button when the customer lookup fails, and retry recovers", async ({ page }) => {
  let failLookup = true;
  await signInAsCustomer(page);
  await bookingRest(page, () => undefined, 200, async (route, url) => {
    if (failLookup && url.pathname.endsWith("/customers")) {
      await json(route, { message: "boom" }, 500);
      return true;
    }
  });

  await openReview(page);

  // React Query retries a failing query before surfacing the error.
  const message = page.getByText("Unable to load your customer profile.");
  await expect(message).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Confirm booking" })).toBeDisabled();
  expect(await message.evaluate((el) => getComputedStyle(el).fontSize)).toBe("14px");

  failLookup = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(message).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm booking" })).toBeEnabled();
});

test("review explains the disabled confirm button when no active customer is found", async ({ page }) => {
  await signInAsCustomer(page);
  await bookingRest(page, () => undefined, 200, async (route, url) => {
    if (url.pathname.endsWith("/customers")) {
      await json(route, []);
      return true;
    }
  });

  await openReview(page);

  await expect(page.getByText("We couldn't find an active customer profile for your account.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm booking" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Try again" })).not.toBeVisible();
});

test("a new account is bootstrapped with ensure_my_customer before booking", async ({ page }) => {
  let ensureCalls = 0;
  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/ensure_my_customer")) {
      ensureCalls += 1;
      await json(route, { active: true, archived_at: null, email: "customer@example.com", full_name: "Browser Customer", id: customerId, phone: null, shop_id: shopId, user_id: customerUserId });
      return true;
    }
  });

  await page.goto("/book");
  await expect(page.getByRole("button", { name: "Browser Professional" })).toBeVisible();
  expect(ensureCalls).toBe(1);
});

test("an owner is redirected away from the customer booking flow", async ({ page }) => {
  await page.addInitScript(({ userId }) => {
    const now = Math.floor(Date.now() / 1000);
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: userId }))}.`;
    localStorage.setItem("sb-example-auth-token", JSON.stringify({
      access_token: token, expires_at: now + 3600, expires_in: 3600,
      refresh_token: "e2e-refresh-token", token_type: "bearer", user: { id: userId },
    }));
    localStorage.setItem("sb-127-auth-token", localStorage.getItem("sb-example-auth-token") ?? "");
  }, { userId: customerUserId });

  await page.route("**/rest/v1/**", async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/rpc/get_current_profile")) {
      await json(route, [{ role: "owner", user_id: customerUserId }]);
      return;
    }
    await route.abort();
  });

  await page.goto("/book");
  await expect(page).toHaveURL(/\/agenda/);
  await expect(page.getByTestId("tab-manage")).toBeVisible();
  await page.goto("/home");
  await expect(page).toHaveURL(/\/agenda/);
});

test("the step indicator marks the current step and completed steps lead back", async ({ page }) => {
  await signInAsCustomer(page);
  await bookingRest(page, () => undefined);

  await page.goto("/book");
  await expect(active(page, "step-label")).toHaveText("Step 1 of 6 · Professional");
  await expect(active(page, "step-professional")).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("button", { name: "Browser Professional" }).click();
  await expect(active(page, "step-label")).toHaveText("Step 2 of 6 · Service");
  await page.getByRole("button", { name: "Browser Cut" }).click();
  await expect(active(page, "step-label")).toHaveText("Step 3 of 6 · Date");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "09:00" }).click();
  await page.getByTestId("book-time-continue").click();
  await expect(page).toHaveURL(/\/book\/review/);

  // Back from checkout returns to the time step; a completed segment jumps to its step.
  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();
  await expect(active(page, "step-label")).toHaveText("Step 4 of 6 · Time");
  await active(page, "step-date").click();
  await expect(active(page, "step-label")).toHaveText("Step 3 of 6 · Date");
  await expect(page.getByTestId("month-calendar-title")).toHaveCount(1);
});

// On a phone the last services only exist for the customer if the step scrolls.
test("the customer's service step scrolls to the last service on a phone", async ({ page }) => {
  await page.setViewportSize({ height: 640, width: 360 });
  await signInAsCustomer(page);
  await bookingRest(page, () => {}, 200, async (route, url) => {
    if (url.pathname.endsWith("/professional_services")) {
      await json(route, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
        duration_override_minutes: null, id: `professional-service-${n}`, price_override_cents: null, service_id: `service-${n}`,
        services: { duration_minutes: 30, name: `Service ${n}`, price_cents: 4000 },
      })));
      return true;
    }
    if (url.pathname.endsWith("/service_categories")) {
      await json(route, ["Hair", "Beard", "Combo"].map((name, position) => ({ id: name, name, position, service_category_links: [{ service_id: "service-1" }] })));
      return true;
    }
  });

  await page.goto("/book");
  await page.getByRole("button", { name: "Browser Professional" }).click();
  const last = page.getByTestId("service-card-professional-service-9");
  await page.getByTestId("category-card-all").click();
  await expect(last).toBeAttached();
  await expect(last).not.toBeInViewport();
  // The wheel, not scrollIntoView: only a real scroll container answers it.
  await page.mouse.move(180, 400);
  await page.mouse.wheel(0, 2000);
  await expect(last).toBeInViewport({ ratio: 1 });
});
