import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { json } from "./customer-helpers";

const ownerId = "55555555-5555-4555-8555-555555555555";
const shop = "11111111-1111-4111-8111-111111111111";
const C1 = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
const C2 = "dddddddd-dddd-4ddd-8ddd-ddddddddddd2";
const C_REMOVED = "dddddddd-dddd-4ddd-8ddd-ddddddddddd4";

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

type CustomerRowMock = {
  active: boolean;
  anonymized_at: string | null;
  archived_at: string | null;
  confirmed_at: string | null;
  email: string | null;
  full_name: string;
  id: string;
  phone: string | null;
  shop_id: string;
  user_id: string | null;
};

const customers: CustomerRowMock[] = [
  { active: true, anonymized_at: null, archived_at: null, confirmed_at: null, email: "ana@x.com", full_name: "Ana Souza", id: C1, phone: "11988887777", shop_id: shop, user_id: null },
  { active: false, anonymized_at: null, archived_at: "2026-09-01T00:00:00Z", confirmed_at: null, email: null, full_name: "Caio Lima", id: C2, phone: "11977776666", shop_id: shop, user_id: null },
];

function detailPayload(row: CustomerRowMock) {
  return {
    customer: {
      active: row.active,
      anonymized_at: row.anonymized_at,
      archived_at: row.archived_at,
      avatar_path: null,
      confirmed_at: row.confirmed_at,
      email: row.email,
      full_name: row.full_name,
      has_account: Boolean(row.user_id),
      id: row.id,
      phone: row.phone,
    },
    history: [
      { id: "appt-1", professional_name: "Bruno Silva", service_name: "Haircut", starts_at: "2026-10-01T14:00:00Z", status: "completed" },
    ],
    stats: { cancelled: 0, favorite_service: "Haircut", last_visit_at: "2026-10-01T14:00:00Z", next_visit_at: null, no_show: 0, visits: 1 },
  };
}

async function mockOwnerRest(page: Page, calls: Record<string, unknown>, list: CustomerRowMock[] = customers) {
  const rows = list.map((item) => ({ ...item }));

  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/rpc/get_owner_customer")) {
      const targetId = (route.request().postDataJSON() as { target_customer_id?: string } | null)?.target_customer_id;
      const row = rows.find((item) => item.id === targetId);
      if (!row) {
        return route.fulfill({
          body: JSON.stringify({ code: "P0007", details: null, hint: null, message: "CUSTOMER_UNAVAILABLE" }),
          contentType: "application/json",
          status: 400,
        });
      }
      return json(route, detailPayload(row));
    }
    if (path.endsWith("/rpc/list_customer_packages")) return json(route, []);
    if (path.endsWith("/customers") && method === "GET") return json(route, rows);
    if (path.endsWith("/customers") && method === "POST") {
      calls.create = route.request().postDataJSON();

      return json(route, { ...rows[0], id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd3", full_name: "Dani Costa" });
    }
    if (path.endsWith("/customers") && method === "PATCH") {
      const patch = route.request().postDataJSON() as Partial<CustomerRowMock>;
      const idFilter = new URL(route.request().url()).searchParams.get("id")?.replace(/^eq\./, "");
      const target = rows.find((item) => item.id === idFilter) ?? rows[0];
      Object.assign(target, patch);
      calls.patch = patch;

      return json(route, target);
    }
    await route.abort();
  });
}

test("customers list contact info, archived state, and filter by search", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});

  await page.goto("/customers");
  await expect(page.getByTestId(`owner-customer-${C1}`)).toContainText("ana@x.com");
  await expect(page.getByTestId(`owner-customer-${C2}`)).toContainText("(archived)");
  await expect(page.getByTestId(`owner-customer-${C2}`)).toContainText(/no email/i);

  await page.getByTestId("customer-search").fill("caio");
  await expect(page.getByTestId(`owner-customer-${C1}`)).toHaveCount(0);
  await expect(page.getByTestId(`owner-customer-${C2}`)).toBeVisible();
  await page.getByTestId("customer-search").fill("98888");
  await expect(page.getByTestId(`owner-customer-${C1}`)).toBeVisible();
});

test("the list has no form at the top: a search with an X and a + button", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});

  await page.goto("/customers");
  await expect(page.getByTestId("customer-name")).toHaveCount(0);
  await expect(page.getByTestId("fab-add")).toBeVisible();

  await page.getByTestId("customer-search").fill("caio");
  await expect(page.getByTestId(`owner-customer-${C1}`)).toHaveCount(0);
  await page.getByTestId("customer-search-clear").click();
  await expect(page.getByTestId("customer-search")).toHaveValue("");
  await expect(page.getByTestId(`owner-customer-${C1}`)).toBeVisible();
});

test("the + button opens the registration screen; only the name is required", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/customers");
  await page.getByTestId("fab-add").click();
  await expect(page).toHaveURL(/\/customer-form/);
  await expect(page.getByTestId("customer-save")).toBeDisabled();
  await page.getByTestId("customer-name").fill("Dani Costa");
  await expect(page.getByTestId("customer-save")).toBeEnabled();
  await page.getByTestId("customer-email").fill("dani@x.com");
  await page.getByTestId("customer-phone").pressSequentially("11912345678");
  await expect(page.getByTestId("customer-phone")).toHaveValue("(11) 91234-5678");
  await page.getByTestId("customer-save").click();

  await expect.poll(() => calls.create).toMatchObject({ email: "dani@x.com", full_name: "Dani Costa", phone: "11912345678", shop_id: shop });
  await expect(page).toHaveURL(/\/customers/);
});

test("a name-only customer whose name exists is warned about; 'Use this customer' opens the existing one", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.route("**/rest/v1/rpc/find_customers_by_name", (route) => json(route, [{ full_name: "Ana Souza", id: C1, phone: null }]));

  await page.goto("/customer-form");
  await page.getByTestId("customer-name").fill("ana souza");
  await page.getByTestId("customer-save").click();
  await expect(page.getByTestId("duplicate-customer")).toContainText("Ana Souza already exists");
  await page.getByTestId(`duplicate-use-${C1}`).click();

  await expect(page).toHaveURL(new RegExp(`/customer-form\\?id=${C1}`));
  await expect(page.getByTestId("customer-name")).toHaveValue("Ana Souza");
  expect(calls.create).toBeUndefined();
});

test("the owner opens the customer record from the list, edits with from=detail, and deactivates with confirmation", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/customers");
  await expect(page.getByTestId(`customer-edit-${C1}`)).toHaveCount(0);
  await expect(page.getByTestId(`customer-toggle-${C1}`)).toHaveCount(0);
  await page.getByTestId(`owner-customer-${C1}`).click();
  await expect(page).toHaveURL(new RegExp(`/customer-detail\\?id=${C1}`));
  await expect(page.getByTestId("client-note")).toHaveCount(0);

  await page.getByTestId("customer-edit").click();
  await expect(page).toHaveURL(new RegExp(`/customer-form\\?from=detail&id=${C1}`));
  await expect(page.getByTestId("customer-name")).toHaveValue("Ana Souza");
  await page.getByTestId("customer-name").fill("Ana S. Souza");
  await page.getByTestId("customer-save").click();
  await expect.poll(() => (calls.patch as { full_name?: string } | undefined)?.full_name).toBe("Ana S. Souza");
  await expect(page).toHaveURL(new RegExp(`/customer-detail\\?id=${C1}`));
  await expect(page.getByTestId("toast-host").getByText("Customer saved.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ana S. Souza" })).toBeVisible();

  await expect(page.getByTestId("customer-toggle")).toHaveCSS("background-color", "rgb(220, 59, 48)");
  await page.getByTestId("customer-toggle").click();
  await expect(page.getByTestId("confirm-dialog")).toBeVisible();
  await page.getByTestId("confirm-dialog-cancel").click();
  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
  expect((calls.patch as { active?: boolean } | undefined)?.active).toBeUndefined();

  await page.getByTestId("customer-toggle").click();
  await expect(page.getByTestId("confirm-dialog")).toBeVisible();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect.poll(() => (calls.patch as { active?: boolean } | undefined)?.active).toBe(false);
  await expect(page.getByTestId("toast-host").getByText("Customer deactivated.")).toBeVisible();
  await expect(page.getByTestId("customer-toggle")).toContainText("Activate");
});

test("an anonymized customer shows (removed) in the list and is read-only on its record", async ({ page }) => {
  const removed: CustomerRowMock = {
    active: false,
    anonymized_at: "2026-10-01T00:00:00Z",
    archived_at: "2026-10-01T00:00:00Z",
    confirmed_at: null,
    email: null,
    full_name: "Cliente removido",
    id: C_REMOVED,
    phone: null,
    shop_id: shop,
    user_id: null,
  };

  await signInAsOwner(page);
  await mockOwnerRest(page, {}, [...customers, removed]);

  await page.goto("/customers");
  await expect(page.getByTestId(`owner-customer-${C_REMOVED}`)).toContainText("(removed)");
  await page.getByTestId(`owner-customer-${C_REMOVED}`).click();
  await expect(page).toHaveURL(new RegExp(`/customer-detail\\?id=${C_REMOVED}`));
  await expect(page.getByTestId("client-whatsapp")).toHaveCount(0);
  await expect(page.getByTestId("client-call")).toHaveCount(0);
  await expect(page.getByTestId("client-book")).toHaveCount(0);
  await expect(page.getByTestId("client-sell-package")).toHaveCount(0);
  await expect(page.getByTestId("customer-edit")).toHaveCount(0);
  await expect(page.getByTestId("customer-toggle")).toHaveCount(0);
  await expect(page.getByTestId("client-note")).toHaveCount(0);
});

test("double-clicking customer-save without an e-mail creates one customer and confirms on the list", async ({ page }) => {
  let creates = 0;

  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("**/rest/v1/rpc/find_customers_by_name", (route) => json(route, []));
  await page.route("**/rest/v1/customers**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    creates += 1;
    await new Promise((resolve) => setTimeout(resolve, 300));

    return json(route, { ...customers[0], email: null, full_name: "Lia Martins", id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd9" });
  });

  await page.goto("/customers");
  await page.getByTestId("fab-add").click();
  await page.getByTestId("customer-name").fill("Lia Martins");
  await page.getByTestId("customer-save").dblclick();

  await expect(page).toHaveURL(/\/customers/);
  await expect(page.getByText("Customer saved.")).toBeVisible();
  expect(creates).toBe(1);
});

test("after saving on a long list and small phone viewport, the confirmation shows near the top", async ({ page }) => {
  const manyCustomers = Array.from({ length: 40 }, (_, index) => ({
    active: true,
    archived_at: null,
    email: `customer${index + 1}@x.com`,
    full_name: `Customer ${index + 1}`,
    id: `dddddddd-dddd-4ddd-8ddd-${String(index + 1).padStart(12, "0")}`,
    phone: null,
    shop_id: shop,
    user_id: null,
  }));

  await page.setViewportSize({ height: 667, width: 375 });
  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/rpc/find_customers_by_name")) return json(route, []);
    if (path.endsWith("/customers") && method === "GET") return json(route, manyCustomers);
    if (path.endsWith("/customers") && method === "POST") {
      return json(route, { ...manyCustomers[0], email: null, full_name: "Nova Cliente", id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" });
    }
    await route.abort();
  });

  await page.goto("/customers");
  await page.getByTestId("fab-add").click();
  await page.getByTestId("customer-name").fill("Nova Cliente");
  await page.getByTestId("customer-save").click();

  await expect(page).toHaveURL(/\/customers/);
  const toast = page.getByTestId("toast-host").getByText("Customer saved.");
  await expect(toast).toBeVisible();
  await expect(toast).toBeInViewport();
  const box = await toast.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.y ?? -1).toBeGreaterThanOrEqual(68);
  expect(box?.y ?? Infinity).toBeLessThan(120);
});

test("double-clicking duplicate-create creates one customer and confirms on the list", async ({ page }) => {
  let creates = 0;

  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("**/rest/v1/rpc/find_customers_by_name", (route) => json(route, [{ full_name: "Ana Souza", id: C1, phone: null }]));
  await page.route("**/rest/v1/customers**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    creates += 1;
    await new Promise((resolve) => setTimeout(resolve, 300));

    return json(route, { ...customers[0], email: null, full_name: "Ana Souza", id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd8" });
  });

  await page.goto("/customers");
  await page.getByTestId("fab-add").click();
  await page.getByTestId("customer-name").fill("Ana Souza");
  await page.getByTestId("customer-save").click();
  await expect(page.getByTestId("duplicate-customer")).toBeVisible();
  await page.getByTestId("duplicate-create").dblclick();

  await expect(page).toHaveURL(/\/customers/);
  await expect(page.getByText("Customer saved.")).toBeVisible();
  expect(creates).toBe(1);
});

test("Novo with an existing record's number offers that record and disables create", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.route("**/rest/v1/rpc/lookup_contact", (route) =>
    json(route, { account_name: null, record: { has_account: false, id: C1, name: "Ana Souza" }, status: "record" }),
  );

  await page.goto("/customer-form");
  await page.getByTestId("customer-name").fill("Outra Pessoa");
  await page.getByTestId("customer-phone").pressSequentially("11988887777", { delay: 40 });
  await expect(page.getByTestId("lookup-record")).toContainText("Ana Souza");
  await expect(page.getByTestId("customer-save")).toBeDisabled();
  await page.getByTestId("lookup-record").click();
  await expect(page).toHaveURL(new RegExp(`/customer-form\\?id=${C1}`));
  expect(calls.create).toBeUndefined();
});

test("reactivating a customer whose number belongs to an active record shows the refusal toast", async ({ page }) => {
  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/rpc/get_owner_customer")) return json(route, detailPayload(customers[1]));
    if (path.endsWith("/rpc/list_customer_packages")) return json(route, []);
    if (path.endsWith("/customers") && method === "GET") return json(route, customers);
    if (path.endsWith("/customers") && method === "PATCH") {
      return route.fulfill({
        body: JSON.stringify({ code: "P0071", details: "Ana Souza", hint: null, message: "CUSTOMER_PHONE_IN_USE" }),
        contentType: "application/json",
        status: 400,
      });
    }
    await route.abort();
  });

  await page.goto("/customers");
  await page.getByTestId(`owner-customer-${C2}`).click();
  await expect(page).toHaveURL(new RegExp(`/customer-detail\\?id=${C2}`));
  await page.getByTestId("customer-toggle").click();
  await expect(page.getByTestId("confirm-dialog")).toBeVisible();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByText("This number already belongs to Ana Souza, a customer of this business.")).toBeVisible();
});

test("search ignores accents and word order, includes archived customers, and keeps X inside on a 320px phone", async ({ page }) => {
  const C3 = "dddddddd-dddd-4ddd-8ddd-ddddddddddd3";
  const list = [
    ...customers,
    { active: false, archived_at: "2026-10-01T00:00:00Z", email: null, full_name: "Filho José", id: C3, phone: "11966665555", shop_id: shop, user_id: null },
  ];

  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shop }]);
    if (path.endsWith("/customers") && route.request().method() === "GET") return json(route, list);
    await route.abort();
  });

  await page.setViewportSize({ height: 640, width: 320 });
  await page.goto("/customers");
  await page.getByTestId("customer-search").fill("jose filho");
  await expect(page.getByTestId(`owner-customer-${C3}`)).toBeVisible();
  await expect(page.getByTestId(`owner-customer-${C1}`)).toHaveCount(0);

  const bar = await page.getByTestId("customer-search-box").boundingBox();
  const clear = await page.getByTestId("customer-search-clear").boundingBox();
  expect(bar!.x + bar!.width - (clear!.x + clear!.width)).toBeGreaterThanOrEqual(12);
});

test("searching an unknown number shows nobody found and prefills the form without putting digits in the URL", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("**/rest/v1/rpc/lookup_contact", (route) => json(route, { status: "none" }));

  await page.goto("/customers");
  await page.getByTestId("customer-search").fill("11999990001");
  await expect(page.getByTestId("customer-search-empty")).toBeVisible();

  await page.getByTestId("fab-add").click();
  await expect(page).toHaveURL(/\/customer-form/);
  expect(page.url()).not.toMatch(/11999990001|99999|0001/);
  await expect(page.getByTestId("customer-phone")).toHaveValue("(11) 99999-0001");
});
