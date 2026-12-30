import { expect, test } from "./fixtures";

const shopId = "11111111-1111-4111-8111-111111111111";
const professionalServiceId = "22222222-2222-4222-8222-222222222222";
const customerId = "33333333-3333-4333-8333-333333333333";
const ownerId = "44444444-4444-4444-8444-444444444444";

test("an owner opens the manual recurrence steps and inspects a conflict", async ({ page }) => {
  await page.addInitScript(({ userId }) => {
    const now = Math.floor(Date.now() / 1000);
    const token = `eyJhbGciOiJub25lIn0.${btoa(JSON.stringify({ exp: now + 3600, sub: userId }))}.`;
    localStorage.setItem("sb-example-auth-token", JSON.stringify({
      access_token: token,
      expires_at: now + 3600,
      expires_in: 3600,
      refresh_token: "e2e-refresh-token",
      token_type: "bearer",
      user: { id: userId },
    }));
    localStorage.setItem("sb-127-auth-token", localStorage.getItem("sb-example-auth-token") ?? "");
  }, { userId: ownerId });

  const series = {
    active: true, professional_service_id: professionalServiceId, customer_id: customerId,
    customer_name: "Monthly Customer", ended_at: null, ends_on: null,
    id: "55555555-5555-4555-855555555555", interval_weeks: 4,
    local_start_date: "2026-08-17", local_start_time: "09:00:00", special_price_cents: 3500,
  };

  await page.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status: 200 });

    if (path.endsWith("/rpc/get_current_profile")) return json([{ role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json([{ id: shopId }]);
    if (path.endsWith("/customers")) return json([{ active: true, archived_at: null, email: "customer@example.com", full_name: "Monthly Customer", id: customerId, phone: "+55 11 99999-9999", shop_id: shopId, user_id: null }]);
    if (path.endsWith("/professional_services")) return json([{ active: true, archived_at: null, professional_id: "professional-1", duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, service_id: "service-1", shop_id: shopId }]);
    if (path.endsWith("/rpc/list_owner_professionals")) return json([{ active: true, archived_at: null, id: "professional-1", name: "Browser Professional", shop_id: shopId, user_id: null }]);
    if (path.endsWith("/services")) return json([{ active: true, archived_at: null, description: null, duration_minutes: 30, id: "service-1", is_standard: true, name: "Cut", price_cents: 4000, shop_id: shopId }]);
    if (path.endsWith("/rpc/list_owner_recurrence_series")) return json([series]);
    if (path.endsWith("/rpc/create_recurrence_for_customer")) return json([series]);
    if (path.endsWith("/rpc/list_recurrence_plans_for_professional")) return json([{ professional_service_id: professionalServiceId, interval_weeks: 1, name: "Corte mensal", normal_cents: 4000, plan_id: "plan-w1", price_cents: 3000, service_name: "Cut" }]);
    if (path.endsWith("/rpc/ensure_recurrence_window")) return json([{ appointments_created: 1, conflicts_created: 0 }]);
    if (path.endsWith("/rpc/list_owner_recurrence_conflicts")) return json([{
      customer_name: "Monthly Customer", customer_phone: "+55 11 99999-9999", id: "conflict-1",
      local_start_time: "09:00:00", occurrence_date: "2026-08-17", reason: "SLOT_UNAVAILABLE",
      series_id: series.id, service_name: "Cut", status: "open",
    }]);
    await route.abort();
  });

  await page.goto("/monthly-customers");
  await expect(page.getByRole("heading", { name: "Recurring customers" })).toBeVisible();
  await page.getByTestId("recurring-tab-active").click();
  // "Add manually" opens the step-by-step flow (covered in manual-recurrence-steps).
  await page.getByTestId("recurring-manual").click();
  await expect(page).toHaveURL(/\/recurrence-manual$/);
  await page.goBack();
  await page.getByTestId("recurrence-conflicts-link").click();
  await expect(page.getByRole("heading", { name: "Recurrence conflicts" })).toBeVisible();
  await expect(page.getByText("Monthly Customer · Cut")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open WhatsApp" })).toBeVisible();
});

test("an owner can cancel an occurrence and end a recurring booking", async ({ page }) => {
  await page.addInitScript(({ userId }) => {
    const now = Math.floor(Date.now() / 1000);
    const token = `eyJhbGciOiJub25lIn0.${btoa(JSON.stringify({ exp: now + 3600, sub: userId }))}.`;
    localStorage.setItem("sb-example-auth-token", JSON.stringify({
      access_token: token,
      expires_at: now + 3600,
      expires_in: 3600,
      refresh_token: "e2e-refresh-token",
      token_type: "bearer",
      user: { id: userId },
    }));
    localStorage.setItem("sb-127-auth-token", localStorage.getItem("sb-example-auth-token") ?? "");
  }, { userId: ownerId });

  let currentSeries = {
    active: true, professional_service_id: professionalServiceId, customer_id: customerId,
    customer_name: "Monthly Customer", ended_at: null as string | null, ends_on: null,
    id: "55555555-5555-4555-855555555555", interval_weeks: 4,
    local_start_date: "2026-08-17", local_start_time: "09:00:00", special_price_cents: 3500,
  };
  let cancelOccurrencePayload: Record<string, unknown> | undefined;
  let endPayload: Record<string, unknown> | undefined;

  await page.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status: 200 });

    if (path.endsWith("/rpc/get_current_profile")) return json([{ role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json([{ id: shopId }]);
    if (path.endsWith("/customers")) return json([{ active: true, archived_at: null, email: "customer@example.com", full_name: "Monthly Customer", id: customerId, phone: "+55 11 99999-9999", shop_id: shopId, user_id: null }]);
    if (path.endsWith("/professional_services")) return json([{ active: true, archived_at: null, professional_id: "professional-1", duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, service_id: "service-1", shop_id: shopId }]);
    if (path.endsWith("/rpc/list_owner_professionals")) return json([{ active: true, archived_at: null, id: "professional-1", name: "Browser Professional", shop_id: shopId, user_id: null }]);
    if (path.endsWith("/services")) return json([{ active: true, archived_at: null, description: null, duration_minutes: 30, id: "service-1", is_standard: true, name: "Cut", price_cents: 4000, shop_id: shopId }]);
    if (path.endsWith("/rpc/list_owner_recurrence_series")) return json([currentSeries]);
    if (path.endsWith("/rpc/ensure_recurrence_window")) return json([{ appointments_created: 0, conflicts_created: 0 }]);
    if (path.endsWith("/rpc/cancel_recurrence_occurrence")) {
      cancelOccurrencePayload = request.postDataJSON();
      return route.fulfill({ body: "", status: 204 });
    }
    if (path.endsWith("/rpc/end_recurrence_series")) {
      endPayload = request.postDataJSON();
      currentSeries = { ...currentSeries, active: false, ended_at: "2026-08-17T12:00:00.000Z" };
      return json([currentSeries]);
    }
    await route.abort();
  });

  await page.goto("/monthly-customers");
  await expect(page.getByRole("heading", { name: "Recurring customers" })).toBeVisible();
  await page.getByTestId("recurring-tab-active").click();
  await page.getByTestId("recurrence-occurrence-date").fill("");
  await page.getByTestId("recurrence-occurrence-date").pressSequentially("20260824");
  await page.getByRole("button", { name: "Cancel occurrence" }).click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByText("Unable to update recurring booking.")).not.toBeVisible();
  await expect.poll(() => cancelOccurrencePayload).toEqual({ target_occurrence_date: "2026-08-24", target_series_id: currentSeries.id });

  await page.getByRole("button", { name: "End series" }).click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByRole("heading", { name: "Ended" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reactivate" })).toBeVisible();
  expect(endPayload).toEqual({ target_series_id: currentSeries.id });
});
