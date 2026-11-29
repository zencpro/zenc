import type { Page } from "@playwright/test";

import { json } from "./customer-helpers";
import { expect, test } from "./fixtures";

const ownerId = "55555555-5555-4555-8555-555555555555";
const shop = "11111111-1111-4111-8111-111111111111";
const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const S2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const PK1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const PK2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";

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

export const services = [
  { active: true, archived_at: null, description: null, duration_minutes: 30, id: S1, is_standard: true, name: "Corte", price_cents: 5000, shop_id: shop },
  { active: true, archived_at: null, description: null, duration_minutes: 60, id: S2, is_standard: false, name: "Coloração", price_cents: 9000, shop_id: shop },
];

const catalogue = [
  { active: true, description: "Dia da noiva", id: PK1, items: [{ price_cents: 5000, quantity: 2, service_id: S1, service_name: "Corte" }, { price_cents: 9000, quantity: 1, service_id: S2, service_name: "Coloração" }], name: "Pacote Noiva", normal_cents: 19000, price_cents: 15000, validity_days: 60 },
  { active: false, description: null, id: PK2, items: [{ price_cents: 5000, quantity: 1, service_id: S1, service_name: "Corte" }], name: "Pacote antigo", normal_cents: 5000, price_cents: 5000, validity_days: null },
];

export async function mockOwnerPackages(page: Page, calls: { saves: unknown[]; active: unknown[] } = { active: [], saves: [] }) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/rpc/list_packages")) return json(route, catalogue);
    if (path.endsWith("/rpc/save_package")) {
      calls.saves.push(route.request().postDataJSON());

      return json(route, PK1);
    }
    if (path.endsWith("/rpc/set_package_active")) {
      calls.active.push(route.request().postDataJSON());

      return json(route, null);
    }
    if (path.endsWith("/rpc/list_owner_professionals")) return json(route, []);
    if (path.endsWith("/services") && method === "GET") return json(route, services);
    if (path.endsWith("/professional_services") && method === "GET") return json(route, []);
    await route.abort();
  });
}

test("Manage has a Packages entry right below Recurrence plans; the list shows what is in each package, the validity, the total and the discount", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerPackages(page);

  await page.goto("/manage");
  await expect(page.getByTestId("menu-packages")).toBeVisible();
  const labels = await page.locator('[data-testid^="menu-"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")));

  expect(labels.indexOf("menu-packages")).toBe(labels.indexOf("menu-recurrence-plans") + 1);
  await page.getByTestId("menu-packages").click();
  await expect(page).toHaveURL(/\/packages/);
  const card = page.getByTestId(`package-${PK1}`);

  await expect(card).toContainText("Pacote Noiva");
  await expect(card).toContainText("2× Corte");
  await expect(card).toContainText("1× Coloração");
  await expect(card).toContainText("Valid for 60 days");
  await expect(page.getByTestId(`package-price-${PK1}`)).toHaveText("R$ 150,00");
  await expect(card).toContainText("-21%");
  await expect(card).toContainText("Services separately: R$ 190,00");
  await expect(page.getByTestId(`package-${PK2}`)).toContainText("(inactive)");
  await expect(page.getByTestId(`package-${PK2}`)).toContainText("No expiry");
  await expect(page.getByTestId("packages-add")).toBeVisible();
});

test("the owner creates a package: services with quantities, total price, validity", async ({ page }) => {
  const calls = { active: [] as unknown[], saves: [] as unknown[] };

  await signInAsOwner(page);
  await mockOwnerPackages(page, calls);

  await page.goto("/packages");
  await page.getByTestId("packages-add").click();
  await expect(page).toHaveURL(/\/package-form/);

  // validation shows after the first attempt
  await page.getByTestId("package-save").click();
  await expect(page.getByText("Give the package a name.")).toBeVisible();
  await expect(page.getByTestId("package-items-error")).toBeVisible();
  expect(calls.saves).toEqual([]);

  await page.getByTestId("package-name").fill("Pacote Noiva");
  await page.getByTestId(`package-service-${S1}`).click();
  await page.getByTestId(`package-qty-plus-${S1}`).click();
  await page.getByTestId(`package-service-${S2}`).click();
  await expect(page.getByTestId(`package-qty-${S1}`)).toHaveText("2");
  await page.getByTestId("package-price").fill("15000");
  await expect(page.getByTestId("package-reference")).toContainText("R$ 190,00");
  await expect(page.getByTestId("package-reference")).toContainText("-21%");
  await page.getByTestId("package-validity").fill("45");
  await page.getByTestId("package-save").click();

  await expect.poll(() => calls.saves.length).toBe(1);
  expect(calls.saves[0]).toMatchObject({
    target_active: true, target_items: [{ quantity: 2, service_id: S1 }, { quantity: 1, service_id: S2 }], target_name: "Pacote Noiva", target_package_id: null,
    target_price_cents: 15000, target_shop_id: shop, target_validity_days: 45,
  });
  await expect(page).not.toHaveURL(/package-form/);
});

test("'no expiry' clears the validity; editing loads the package; an inactive package can be activated", async ({ page }) => {
  const calls = { active: [] as unknown[], saves: [] as unknown[] };

  await signInAsOwner(page);
  await mockOwnerPackages(page, calls);

  await page.goto("/packages");
  await page.getByTestId(`package-edit-${PK2}`).click();
  await expect(page.getByTestId("package-name")).toHaveValue("Pacote antigo");
  await expect(page.getByTestId("package-validity")).toHaveCount(0);
  await expect(page.getByTestId("package-qty-1")).toHaveCount(0);
  await expect(page.getByTestId(`package-qty-${S1}`)).toHaveText("1");
  await page.getByTestId("package-toggle").click();
  await expect.poll(() => calls.active.length).toBe(1);
  expect(calls.active[0]).toEqual({ target_active: true, target_package_id: PK2 });
});
