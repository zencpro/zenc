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

const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const S2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const S3 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const B1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const B2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const BS1 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const BS2 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";

const services = [
  { active: true, archived_at: null, description: "Classic fade", duration_minutes: 30, id: S1, is_standard: true, name: "Cut", price_cents: 2500, shop_id: shop },
  { active: true, archived_at: null, description: null, duration_minutes: 45, id: S2, is_standard: false, name: "Beard", price_cents: 4500, shop_id: shop },
];
const professionals = [
  { active: true, archived_at: null, id: B1, name: "Ana Professional", shop_id: shop, user_id: null },
  { active: true, archived_at: null, id: B2, name: "Bruno Professional", shop_id: shop, user_id: null },
];
const professionalServices = [
  { active: true, archived_at: null, professional_id: B1, duration_override_minutes: null, id: BS1, price_override_cents: 3000, service_id: S1, shop_id: shop },
];

async function mockOwnerRest(page: Page, calls: Record<string, unknown>) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/rpc/list_owner_professionals")) return json(route, professionals);
    if (path.endsWith("/services") && method === "GET") return json(route, services);
    if (path.endsWith("/services") && method === "POST") {
      calls.createService = route.request().postDataJSON();

      return json(route, { ...services[0], id: S3, name: "Shave" });
    }
    if (path.endsWith("/professional_services") && method === "GET") return json(route, professionalServices);
    if (path.endsWith("/professional_services") && method === "POST") {
      calls.assign = route.request().postDataJSON();

      return json(route, { active: true, archived_at: null, professional_id: B2, duration_override_minutes: null, id: BS2, price_override_cents: null, service_id: S1, shop_id: shop });
    }
    if (path.endsWith("/professional_services") && method === "PATCH") {
      calls.patch = route.request().postDataJSON();

      return json(route, { ...professionalServices[0], ...(calls.patch as object) });
    }
    await route.abort();
  });
}

test("services show duration and price in reais with the standard badge", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});

  await page.goto("/services");
  await expect(page.getByTestId(`owner-service-${S1}`)).toContainText("30 min");
  await expect(page.getByTestId(`owner-service-${S1}`)).toContainText("R$ 25,00");
  await expect(page.getByTestId(`owner-service-${S1}`)).toContainText("Standard");
  await expect(page.getByTestId(`owner-service-${S2}`)).toContainText("R$ 45,00");
});

test("the list has a + button instead of a form, and it opens the registration screen", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});

  await page.goto("/services");
  await expect(page.getByTestId("service-name")).toHaveCount(0);
  await page.getByTestId("fab-add").click();
  await expect(page).toHaveURL(/\/service-form/);
});

test("the price field fills from the cents while typing and backspace removes the last digit", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});

  await page.goto("/services");
  await page.getByTestId("fab-add").click();
  const price = page.getByTestId("service-price");

  // A new service starts with the default 25,00 (now shown formatted); clearing it leaves the field empty, not R$ 0,00.
  await expect(price).toHaveValue("R$ 25,00");
  await price.fill("");
  await expect(price).toHaveValue("");
  await price.pressSequentially("123456");
  await expect(price).toHaveValue("R$ 1.234,56");
  await price.press("Backspace");
  await expect(price).toHaveValue("R$ 123,45");
  await price.fill("");
  await expect(price).toHaveValue("");
});

test("the duration field accepts digits only", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});

  await page.goto("/services");
  await page.getByTestId("fab-add").click();
  const duration = page.getByTestId("service-duration");

  await expect(duration).toHaveValue("30");
  await duration.fill("");
  await duration.pressSequentially("4a5-,.0");
  await expect(duration).toHaveValue("450");
  await duration.fill("12345678");
  await expect(duration).toHaveValue("1234");
});

test("the owner adds a service typing the price in reais", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/services");
  await page.getByTestId("fab-add").click();
  await expect(page.getByTestId("service-save")).toBeDisabled();
  await page.getByTestId("service-name").fill("Shave");
  await page.getByTestId("service-duration").fill("20");
  await page.getByTestId("service-price").fill("35,50");
  await page.getByTestId("service-save").click();

  await expect.poll(() => calls.createService).toMatchObject({ duration_minutes: 20, name: "Shave", price_cents: 3550, shop_id: shop });
  await expect(page).toHaveURL(/\/services/);
});

test("Edit opens the service form with its professionals, price overrides and a red Deactivate", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/services");
  await page.getByTestId(`service-edit-${S1}`).click();
  await expect(page).toHaveURL(new RegExp(`/service-form\\?id=${S1}`));
  await expect(page.getByTestId("service-name")).toHaveValue("Cut");
  await expect(page.getByTestId("service-price")).toHaveValue("R$ 25,00");

  // Ana already offers it with an override; Bruno does not offer it yet.
  await expect(page.getByTestId(`assignment-${S1}-${B1}`)).toContainText("R$ 30,00");
  await expect(page.getByTestId(`assignment-${S1}-${B2}`)).toContainText("Not offered");

  await page.getByTestId(`assign-${S1}-${B2}`).click();
  await expect.poll(() => calls.assign).toMatchObject({ professional_id: B2, service_id: S1, shop_id: shop, price_override_cents: null, duration_override_minutes: null });

  await page.getByTestId(`override-edit-${S1}-${B1}`).click();
  await page.getByTestId("override-price").fill("32,00");
  await page.getByTestId("override-duration").fill("40");
  await page.getByTestId("override-save").click();
  await expect.poll(() => calls.patch).toMatchObject({ duration_override_minutes: 40, price_override_cents: 3200 });

  await expect(page.getByTestId(`service-toggle-${S1}`)).toContainText("Deactivate");
  await expect(page.getByTestId(`service-toggle-${S1}`)).toHaveCSS("background-color", "rgb(220, 59, 48)");
  await page.route("**/rest/v1/services**", (route) => (route.request().method() === "PATCH" ? json(route, { ...services[0], active: false }) : route.fallback()));
  await page.getByTestId(`service-toggle-${S1}`).click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByTestId("service-toast")).toHaveText("Service saved.");
});

test("the owner puts a service in two categories and sees it once, with both tags and who does it", async ({ page }) => {
  const HAIR = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
  const BEARD = "dddddddd-dddd-4ddd-8ddd-ddddddddddd2";
  const categories: { id: string; name: string; position: number }[] = [];
  let links: string[] = [];
  let saved: Record<string, unknown> | null = null;

  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  // Registered after the catch-all, so these answer first.
  await page.route("**/rest/v1/service_categories**", async (route) => {
    if (route.request().method() === "POST") {
      const id = categories.length === 0 ? HAIR : BEARD;
      categories.push({ ...(route.request().postDataJSON() as { name: string; position: number }), id });

      return json(route, { id });
    }

    return json(route, categories.map((category) => ({ ...category, service_category_links: links.includes(category.id) ? [{ service_id: S1 }] : [] })));
  });
  await page.route("**/rest/v1/services**", async (route) => (route.request().method() === "PATCH" ? json(route, services[0]) : route.fallback()));
  await page.route("**/rest/v1/rpc/set_service_categories", async (route) => {
    saved = route.request().postDataJSON() as Record<string, unknown>;
    links = saved.category_ids as string[];

    return json(route, null);
  });

  await page.goto("/services");
  await expect(page.getByTestId(`owner-service-${S1}`)).toContainText("Done by: Ana Professional");
  await expect(page.getByTestId(`service-no-one-${S2}`)).toHaveText("No professional does this service");

  await page.getByTestId("services-categories").click();
  await page.getByTestId("category-new-name").fill("Hair");
  await page.getByTestId("category-add").click();
  await expect(page.getByTestId(`category-row-${HAIR}`)).toContainText("No services");

  await page.goto("/services");
  await page.getByTestId(`service-edit-${S1}`).click();
  await page.getByTestId("service-category").click();
  await page.getByTestId(`option-${HAIR}`).click();
  // A second one, created in the window: it starts ticked and the window stays open.
  await page.getByTestId("category-picker-new-name").fill("Beard");
  await page.getByTestId("category-picker-create").click();
  await expect(page.getByTestId(`option-${BEARD}`)).toBeChecked();
  await expect(page.getByTestId(`option-${HAIR}`)).toBeChecked();
  await page.getByTestId("category-picker-done").click();
  await expect(page.getByTestId("service-category")).toContainText("Hair, Beard");
  await page.getByTestId("service-save").click();
  await expect.poll(() => saved).toEqual({ category_ids: [HAIR, BEARD], target_service_id: S1 });

  await page.goto("/services");
  await expect(page.getByTestId(`category-${HAIR}`)).toHaveText("Hair");
  await expect(page.getByTestId(`owner-service-${S1}`)).toHaveCount(1);
  await expect(page.getByTestId(`category-tags-${S1}`)).toHaveText("HairBeard");
  await expect(page.getByTestId(`category-${BEARD}`)).toHaveCount(0);
  await expect(page.getByTestId("category-other")).toHaveText("Other");
});

test("double-clicking service-save creates one service and confirms on the list", async ({ page }) => {
  let creates = 0;

  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("**/rest/v1/services**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    creates += 1;
    await new Promise((resolve) => setTimeout(resolve, 300));

    return json(route, { ...services[0], id: S3, name: "Express Cut" });
  });

  await page.goto("/services");
  await page.getByTestId("fab-add").click();
  await page.getByTestId("service-name").fill("Express Cut");
  await page.getByTestId("service-save").dblclick();

  await expect(page).toHaveURL(/\/services/);
  await expect(page.getByText("Service saved.")).toBeVisible();
  expect(creates).toBe(1);
});
