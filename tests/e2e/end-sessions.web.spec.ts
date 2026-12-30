import type { Page } from "@playwright/test";

import { json, mockCustomerRest, signInAsCustomer } from "./customer-helpers";
import { expect, test } from "./fixtures";

const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

test.beforeEach(async ({ page }) => {
  await signInAsCustomer(page);
  await mockCustomerRest(page);
});

test("Security signs the other devices out after a confirmation, and this one stays", async ({ page }) => {
  const scopes: Array<string | null> = [];
  await page.route("**/auth/v1/logout*", (route) => { scopes.push(new URL(route.request().url()).searchParams.get("scope")); return route.fulfill({ status: 204 }); });
  await page.goto("/me/security");

  await page.getByTestId("menu-end-others").click();
  await page.getByTestId("confirm-dialog-cancel").click();
  expect(scopes).toEqual([]);

  await page.getByTestId("menu-end-others").click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByText("The other devices were signed out.")).toBeVisible();
  expect(scopes).toEqual(["others"]);
  await expect(page.getByTestId("menu-end-others")).toBeVisible();
});

test("Security signs every device out, this one included", async ({ page }) => {
  const scopes: Array<string | null> = [];
  await page.route("**/auth/v1/logout*", (route) => { scopes.push(new URL(route.request().url()).searchParams.get("scope")); return route.fulfill({ status: 204 }); });
  await page.goto("/me/security");

  await page.getByTestId("menu-end-all").click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByTestId("menu-end-all")).toHaveCount(0);
  expect(scopes).toEqual(["global"]);
});

test("coming back to the app after the session was ended elsewhere opens the login and says why", async ({ page }) => {
  let ended = false;
  await page.route("**/auth/v1/user", (route) => (ended ? route.fulfill({ body: JSON.stringify({ code: 403, error_code: "session_not_found", msg: "x" }), contentType: "application/json", status: 403 }) : json(route, { id: "u" })));
  await page.goto("/me/security");
  await expect(page.getByTestId("menu-end-others")).toBeVisible();

  ended = true;
  await comeBack(page);
  await expect(page.getByTestId("login-email")).toBeVisible();
  await expect(page.getByTestId("login-session-ended")).toBeVisible();
});

test("an owner signed out from another device lands on the login too, not on the business's page", async ({ page }) => {
  const ownerId = "66666666-6666-4666-8666-666666666666";
  let ended = false;
  await page.route("**/auth/v1/user", (route) => (ended ? route.fulfill({ body: JSON.stringify({ code: 403, error_code: "session_not_found", msg: "x" }), contentType: "application/json", status: 403 }) : json(route, { id: ownerId })));
  await page.route("**/rest/v1/rpc/get_current_profile", (route) => json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]));
  await page.goto("/agenda");
  await expect(page.getByTestId("owner-new-appointment")).toBeVisible();

  ended = true;
  await comeBack(page);
  await expect(page.getByTestId("login-session-ended")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("coming back without a network changes nothing", async ({ page }) => {
  await page.route("**/auth/v1/user", (route) => route.abort());
  await page.goto("/me/security");
  await expect(page.getByTestId("menu-end-others")).toBeVisible();
  await comeBack(page);
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("menu-end-others")).toBeVisible();
});
