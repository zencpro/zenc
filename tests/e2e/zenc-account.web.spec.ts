import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { customerRow, json, signInAsCustomer } from "./customer-helpers";

const ownerId = "55555555-5555-4555-8555-555555555555";
const C1 = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";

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

test("the account screen shows the account's name and phone, and a taken number is explained", async ({ page }) => {
  const claims: number[] = [];

  await signInAsCustomer(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Marina Alves", nickname: null, phone: "81999991234", role: "customer", user_id: "55555555-5555-4555-8555-555555555555" }]);
    if (path.endsWith("/rpc/ensure_my_customer")) return json(route, customerRow());
    if (path.endsWith("/rpc/claim_my_records")) { claims.push(1); return json(route, 0); }
    if (path.endsWith("/customers")) return json(route, [customerRow({ full_name: "Nome digitado pela loja", phone: "8133334444" })]);
    if (path.endsWith("/rpc/update_my_profile")) return json(route, { code: "P0066", message: "PHONE_TAKEN" }, 400);
    await json(route, []);
  });

  await page.goto("/me/account");
  await expect(page.getByTestId("profile-name")).toHaveValue("Marina Alves");
  await expect(page.getByTestId("profile-phone")).toHaveValue("(81) 99999-1234");
  await page.getByTestId("profile-save").click();
  await expect(page.getByText("This number is already on another account. If it is yours, contact Zenc (contato@zencpro.com.br).")).toBeVisible();
  expect(claims).toHaveLength(1);
});

test("the owner sees a confirmed customer's name, e-mail and phone as read-only", async ({ page }) => {
  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: "11111111-1111-4111-8111-111111111111" }]);
    if (path.endsWith("/customers")) return json(route, [{ active: true, archived_at: null, confirmed_at: "2026-12-01T00:00:00Z", email: "marina@x.com", full_name: "Marina Alves", id: C1, phone: "81999991234", shop_id: "11111111-1111-4111-8111-111111111111", user_id: "66666666-6666-4666-8666-666666666666" }]);
    await json(route, []);
  });

  await page.goto(`/customer-form?id=${C1}`);
  await expect(page.getByTestId("customer-name")).toHaveValue("Marina Alves");
  for (const field of ["customer-name", "customer-email", "customer-phone"]) await expect(page.getByTestId(field)).not.toBeEditable();
  const note = page.getByText("The customer changes this on their Zenc account.");

  await expect(note).toBeVisible();
  // The note comes before the fields, and a locked field is painted unlike an editable one.
  expect((await note.boundingBox())!.y).toBeLessThan((await page.getByTestId("customer-name").boundingBox())!.y);
  const paint = await page.getByTestId("customer-name").evaluate((node) => ({ background: getComputedStyle(node).backgroundColor, color: getComputedStyle(node).color }));

  expect(paint.background).toBe("rgb(242, 238, 232)");
  await expect(page.getByTestId("customer-save")).toHaveCount(0);
});
