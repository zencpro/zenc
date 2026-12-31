import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { json } from "./customer-helpers";

const ownerId = "55555555-5555-4555-8555-555555555555";
const shop = "11111111-1111-4111-8111-111111111111";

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

const professionals = [
  { active: true, archived_at: null, commission_percent: "40.00", compensation_type: "commission", id: "b1", name: "Ana Professional", shop_id: shop, user_id: "u1" },
  { active: true, archived_at: null, chair_rental_amount_cents: 30000, chair_rental_frequency: "monthly", commission_percent: "0.00", compensation_type: "chair_rental", id: "b2", name: "Bruno Chair", shop_id: shop, user_id: null },
  { active: false, archived_at: "2026-09-01T00:00:00Z", commission_percent: "30.00", compensation_type: "commission", id: "b9", name: "Dani Inactive", shop_id: shop, user_id: null },
];

async function mockOwnerRest(page: Page, calls: Record<string, unknown>) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/rpc/list_owner_professionals")) return json(route, professionals);
    if (path.endsWith("/rpc/get_professional_account_status")) return json(route, true);
    if (path.endsWith("/professionals") && method === "POST") {
      calls.create = route.request().postDataJSON();

      return json(route, { active: true, archived_at: null, id: "b3", name: "Caio New", shop_id: shop });
    }
    if (path.endsWith("/rpc/set_professional_payout_schedule")) {
      calls.schedule = route.request().postDataJSON();

      return json(route, null);
    }
    if (path.endsWith("/rpc/set_professional_compensation")) {
      calls.compensation = route.request().postDataJSON();

      return json(route, [{ ...professionals[0], commission_percent: "55.00" }]);
    }
    if (path.endsWith("/professionals") && method === "PATCH") {
      calls.patch = route.request().postDataJSON();

      return json(route, { active: false, archived_at: "2026-10-01T00:00:00Z", id: "b1", name: "Ana Professional", shop_id: shop });
    }
    await route.abort();
  });
}

test("the owner sees each professional with account status and a readable compensation summary", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});

  await page.goto("/professionals");
  await expect(page.getByTestId("owner-professional-b1")).toContainText("Account: active");
  await expect(page.getByTestId("owner-professional-b1")).toContainText("Commission 40%");
  await expect(page.getByTestId("owner-professional-b2")).toContainText("Account: not invited");
  // Money is shown in reais, not raw cents.
  await expect(page.getByTestId("owner-professional-b2")).toContainText("R$ 300,00");
});

test("the professionals list shows the active ones, hides inactive ones behind a toggle, and has a + button instead of a form", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});

  await page.goto("/professionals");
  await expect(page.getByTestId("professional-name-input")).toHaveCount(0);
  await expect(page.getByTestId("fab-add")).toBeVisible();
  await expect(page.getByTestId("owner-professional-b1")).toBeVisible();
  await expect(page.getByTestId("owner-professional-b9")).toHaveCount(0);

  await page.getByTestId("professionals-show-inactive").click();
  await expect(page.getByTestId("owner-professional-b9")).toContainText("Dani Inactive");
});

test("the + button opens the registration screen and creates the professional", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/professionals");
  await page.getByTestId("fab-add").click();
  await expect(page).toHaveURL(/\/professional-new/);
  await expect(page.getByTestId("professional-save")).toBeDisabled();
  await page.getByTestId("professional-name-input").fill("Caio New");
  await page.getByTestId("professional-save").click();
  await expect.poll(() => calls.create).toMatchObject({ name: "Caio New", shop_id: shop });
  await expect(page).toHaveURL(/\/professionals/);
});

test("Edit opens the professional profile: rename, compensation and a red Deactivate", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/professionals");
  await page.getByTestId("professional-edit-b1").click();
  await expect(page).toHaveURL(/\/professional-profile\?id=b1/);
  await expect(page.getByTestId("professional-name-input")).toHaveValue("Ana Professional");
  await page.getByTestId("professional-name-input").fill("Ana Silva");
  await page.getByTestId("professional-save").click();
  await expect.poll(() => (calls.patch as { name?: string } | undefined)?.name).toBe("Ana Silva");

  await page.getByTestId("professional-comp-edit").click();
  await page.getByTestId("comp-percent").fill("55");
  await expect(page.getByTestId("comp-percent")).toHaveValue("55%");
  await page.getByTestId("comp-percent").fill("55,5abc");
  await expect(page.getByTestId("comp-percent")).toHaveValue("55,5%");
  await page.getByTestId("comp-percent").fill("250");
  await expect(page.getByTestId("comp-percent")).toHaveValue("100%");
  await page.getByTestId("comp-percent").fill("55");
  await page.getByTestId("comp-save").click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect.poll(() => calls.compensation).toMatchObject({ apply_retroactively: false, new_commission_percent: 55 });

  // Deactivate uses the app's danger colour (danger-500 #DC3B30).
  await expect(page.getByTestId("professional-toggle")).toContainText("Deactivate");
  await expect(page.getByTestId("professional-toggle")).toHaveCSS("background-color", "rgb(220, 59, 48)");
  await page.getByTestId("professional-toggle").click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect.poll(() => (calls.patch as { active?: boolean } | undefined)?.active).toBe(false);
});

test("changing an existing commission asks whether it also applies to earlier appointments", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.goto("/professional-profile?id=b1");
  await page.getByTestId("professional-comp-edit").click();
  await page.getByTestId("comp-percent").fill("55");
  await page.getByTestId("comp-save").click();

  await expect(page.getByTestId("confirm-dialog")).toContainText("Change commission");
  await page.getByTestId("confirm-dialog-alternate").click();

  await expect.poll(() => calls.compensation).toMatchObject({ apply_retroactively: true, new_commission_percent: 55 });
});

test("cancelling the commission prompt saves nothing and keeping the past is the highlighted choice", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.goto("/professional-profile?id=b1");
  await page.getByTestId("professional-comp-edit").click();
  await page.getByTestId("comp-percent").fill("55");
  await page.getByTestId("comp-save").click();
  await expect(page.getByTestId("confirm-dialog-confirm")).not.toHaveCSS("background-color", "rgb(220, 59, 48)");
  await page.getByTestId("confirm-dialog-cancel").click();
  expect(calls.compensation).toBeUndefined();

  await page.getByTestId("comp-save").click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect.poll(() => calls.compensation).toMatchObject({ apply_retroactively: false, new_commission_percent: 55 });
});

test("tapping outside the commission prompt cancels it", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.goto("/professional-profile?id=b1");
  await page.getByTestId("professional-comp-edit").click();
  await page.getByTestId("comp-percent").fill("55");
  await page.getByTestId("comp-save").click();
  await expect(page.getByTestId("confirm-dialog")).toBeVisible();
  await page.mouse.click(5, 5);

  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
  expect(calls.compensation).toBeUndefined();
});

test("an unchanged percent saves without asking", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.goto("/professional-profile?id=b1");
  await page.getByTestId("professional-comp-edit").click();
  await page.getByTestId("comp-save").click();

  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
  await expect.poll(() => calls.compensation).toMatchObject({ apply_retroactively: false, new_commission_percent: 40 });
});

test("the owner sets a weekly payout day for a commission professional", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.goto("/professional-profile?id=b1");

  await expect(page.getByTestId("payout-schedule-summary")).toContainText("No fixed schedule");
  await page.getByTestId("payout-schedule-weekly").click();
  await page.getByTestId("payout-weekday-1").click();
  await page.getByTestId("payout-schedule-save").click();

  await expect.poll(() => calls.schedule).toMatchObject({ new_day_1: 1, new_day_2: null, new_schedule: "weekly", target_professional_id: "b1" });
});

test("the twice-a-month schedule needs two ascending days", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.goto("/professional-profile?id=b1");

  await page.getByTestId("payout-schedule-biweekly").click();
  await page.getByTestId("payout-day-1").fill("20");
  await page.getByTestId("payout-day-2").fill("5");
  await expect(page.getByTestId("payout-schedule-save")).toBeDisabled();

  await page.getByTestId("payout-day-1").fill("5");
  await page.getByTestId("payout-day-2").fill("20");
  await page.getByTestId("payout-schedule-save").click();

  await expect.poll(() => calls.schedule).toMatchObject({ new_day_1: 5, new_day_2: 20, new_schedule: "biweekly" });
});

test("a chair-rental professional has no payout schedule", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.goto("/professional-profile?id=b2");

  await expect(page.getByTestId("professional-comp-edit")).toBeVisible();
  await expect(page.getByTestId("payout-schedule-weekly")).toHaveCount(0);
});

test.describe("inviting a professional by e-mail", () => {
  test("a failed re-invite on the profile shows a clear error that stays, and a later success confirms", async ({ page }) => {
    let attempt = 0;

    await signInAsOwner(page);
    await mockOwnerRest(page, {});
    await page.route("**/functions/v1/invite-professional", async (route) => {
      attempt += 1;
      if (attempt === 1) return route.abort("connectionrefused");
      if (attempt === 2) return route.fulfill({ body: JSON.stringify({ code: "PROFESSIONAL_INVITE_CONFLICT" }), contentType: "application/json", status: 409 });

      return route.fulfill({ body: JSON.stringify({ userId: "u9" }), contentType: "application/json", status: 200 });
    });

    await page.goto("/professional-profile?id=b2");
    await page.getByTestId("professional-invite-email").fill("novo@example.com");
    await page.getByTestId("professional-invite-send").click();
    // The function could not be reached (not running, offline): a message that stays until the next attempt.
    await expect(page.getByTestId("professional-invite-status")).toContainText("Unable to send the invite");
    await page.waitForTimeout(3500);
    await expect(page.getByTestId("professional-invite-status")).toContainText("Unable to send the invite");

    await page.getByTestId("professional-invite-send").click();
    await expect(page.getByTestId("professional-invite-status")).toContainText("already has an account");

    await page.getByTestId("professional-invite-send").click();
    await expect(page.getByTestId("professional-invite-status")).toContainText("Invite sent to novo@example.com");
  });

  test("creating a professional with an e-mail: an invite that fails keeps the professional and says so, with a retry", async ({ page }) => {
    const calls: Record<string, unknown> = {};
    let attempt = 0;

    await signInAsOwner(page);
    await mockOwnerRest(page, calls);
    await page.route("**/functions/v1/invite-professional", async (route) => {
      attempt += 1;
      if (attempt === 1) return route.abort("connectionrefused");

      return route.fulfill({ body: JSON.stringify({ userId: "u9" }), contentType: "application/json", status: 200 });
    });

    await page.goto("/professional-new");
    await page.getByTestId("professional-name-input").fill("Caio New");
    await page.getByTestId("professional-invite-email").fill("caio@example.com");
    await page.getByTestId("professional-save").click();

    await expect(page.getByTestId("professional-new-status")).toContainText("Professional created, but the invite could not be sent");
    await expect(page).toHaveURL(/\/professional-new/);
    expect(calls.create).toMatchObject({ name: "Caio New" });

    // Retrying only re-sends the invite: the professional is not created twice.
    await page.getByTestId("professional-save").click();
    await expect(page.getByTestId("professional-new-status")).toContainText("Invite sent to caio@example.com");
    await expect(page).toHaveURL(/\/professionals/);
  });

  test("creating a professional with an e-mail whose invite works confirms it before leaving", async ({ page }) => {
    await signInAsOwner(page);
    await mockOwnerRest(page, {});
    await page.route("**/functions/v1/invite-professional", (route) => route.fulfill({ body: JSON.stringify({ userId: "u9" }), contentType: "application/json", status: 200 }));

    await page.goto("/professional-new");
    await page.getByTestId("professional-name-input").fill("Caio New");
    await page.getByTestId("professional-invite-email").fill("caio@example.com");
    await page.getByTestId("professional-save").click();

    await expect(page.getByTestId("professional-new-status")).toContainText("Invite sent to caio@example.com");
    await expect(page).toHaveURL(/\/professionals/);
  });
});

test("the owner puts a professional on a fixed salary with a percent on top", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.goto("/professional-profile?id=b1");
  await page.getByTestId("professional-comp-edit").click();
  await page.getByTestId("comp-type-salary").click();
  await expect(page.getByTestId("payout-schedule-none")).toHaveCount(0);
  await page.getByTestId("comp-salary").fill("200000");
  await expect(page.getByTestId("comp-salary")).toHaveValue("R$ 2.000,00");
  await page.getByTestId("comp-salary-percent").fill("10");
  await page.getByTestId("payout-day-1").fill("5");
  await page.getByTestId("comp-save").click();

  await expect.poll(() => calls.compensation).toMatchObject({
    new_commission_percent: 10, new_day_1: 5, new_salary_amount_cents: 200000, new_schedule: "monthly", new_type: "salary",
  });
  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
});

test("a \"Choose services\" button opens the profile at the services; opened normally it starts at the top", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.setViewportSize({ height: 700, width: 390 });

  await page.goto("/professional-profile?id=b2");
  await expect(page.getByText("Bruno Chair").last()).toBeInViewport();
  await expect(page.getByRole("heading", { name: "Services and prices" })).not.toBeInViewport();

  // The list arrives late, as on a real network: the page is too short to reach the services at first.
  await page.route("**/rest/v1/services*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await json(route, Array.from({ length: 6 }, (_, index) => ({ active: true, archived_at: null, category_id: null, description: null, duration_minutes: 30, id: `s${index}`, name: `Service ${index}`, price_cents: 5000, price_on_request: false, shop_id: shop })));
  });
  await page.route("**/rest/v1/professional_services*", (route) => json(route, []));
  await page.goto("/professional-profile?id=b2&section=services");
  await expect(page.getByText("Service 5")).toBeAttached();
  await expect.poll(async () => (await page.getByRole("heading", { name: "Services and prices" }).boundingBox())!.y).toBeLessThan(136);

  // Opening the pay editor above, by hand, does not pull the screen back to the services.
  const edit = page.getByTestId("professional-comp-edit");
  await edit.scrollIntoViewIfNeeded();
  const pay = page.getByRole("heading", { name: "Compensation" });
  const before = (await pay.boundingBox())!.y;
  await edit.click();
  await expect(edit).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(Math.abs((await pay.boundingBox())!.y - before)).toBeLessThan(5);
});
