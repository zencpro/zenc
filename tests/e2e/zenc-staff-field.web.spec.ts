import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { json } from "./customer-helpers";

const ownerId = "55555555-5555-4555-8555-555555555555";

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

test("Gerenciar > Clientes > Novo asks the number first and offers whose it is", async ({ page }) => {
  const calls: Array<[string, unknown]> = [];

  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const rpc = path.split("/rpc/")[1];

    if (rpc) calls.push([rpc, route.request().postDataJSON()]);
    if (rpc === "get_current_profile") return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (rpc === "lookup_contact") return json(route, { account_name: "Samuel N.", status: "account" });
    if (rpc === "pick_zenc_match") return json(route, { id: "c9", name: "Samuel N." });
    if (path.endsWith("/shops")) return json(route, [{ id: "11111111-1111-4111-8111-111111111111" }]);
    await json(route, []);
  });

  await page.goto("/customer-form");
  const phone = page.getByTestId("customer-phone");

  await expect(phone).toBeVisible();
  expect((await phone.boundingBox())!.y).toBeLessThan((await page.getByTestId("customer-name").boundingBox())!.y);
  await page.getByTestId("customer-name").fill("Outra Pessoa");
  await phone.pressSequentially("81999991234", { delay: 60 });
  await expect(page.getByText("Samuel N. · has an account")).toBeVisible();
  await expect(page.getByTestId("customer-save")).toBeDisabled();
  // One question for the whole number, none while it was being typed.
  expect(calls.filter(([name]) => name === "lookup_contact")).toEqual([["lookup_contact", { p_shop: "11111111-1111-4111-8111-111111111111", p_term: "81999991234" }]]);
  await page.getByTestId("lookup-account").click();
  await expect(page).toHaveURL(/id=c9/);
});

test("registering a family member without a phone succeeds", async ({ page }) => {
  let created: unknown = null;

  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const rpc = path.split("/rpc/")[1];

    if (rpc === "get_current_profile") return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (rpc === "find_customers_by_name") return json(route, []);
    if (path.endsWith("/shops")) return json(route, [{ id: "11111111-1111-4111-8111-111111111111" }]);
    if (path.endsWith("/customers") && method === "POST") {
      created = route.request().postDataJSON();
      return json(route, { active: true, archived_at: null, email: null, full_name: "Filho Silva", id: "c10", phone: null, shop_id: "11111111-1111-4111-8111-111111111111", user_id: null });
    }
    await json(route, []);
  });

  await page.goto("/customer-form");
  await page.getByTestId("customer-name").fill("Filho Silva");
  await expect(page.getByTestId("customer-save")).toBeEnabled();
  await page.getByTestId("customer-save").click();
  await expect.poll(() => created).toMatchObject({ full_name: "Filho Silva", phone: null });
});
