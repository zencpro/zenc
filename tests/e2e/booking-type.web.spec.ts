import type { Page } from "@playwright/test";

import { json, shopId, professionalId } from "./customer-helpers";
import type { RestHandler } from "./customer-helpers";
import { expect, test } from "./fixtures";

const professionalUserId = "66666666-6666-4666-8666-666666666666";
const ownerUserId = "55555555-5555-4555-8555-555555555555";

async function signIn(page: Page, userId: string) {
  await page.addInitScript(({ id }) => {
    const now = Math.floor(Date.now() / 1000);
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: id }))}.`;
    const session = JSON.stringify({ access_token: token, expires_at: now + 3600, expires_in: 3600, refresh_token: "e2e-refresh-token", token_type: "bearer", user: { id } });
    localStorage.setItem("sb-example-auth-token", session);
    localStorage.setItem("sb-127-auth-token", session);
  }, { id: userId });
}

const professionalProfile = {
  avatar_url: null, bio: null, chair_rental_amount_cents: null, chair_rental_frequency: null,
  commission_percent: "40.00", compensation_type: "commission", id: professionalId, name: "Browser Professional", shop_id: shopId,
};

async function mockProfessionalRest(page: Page, handler?: RestHandler) {
  await page.route("**/rest/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (handler && (await handler(route, url)) === true) return;
    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Browser Professional", role: "professional", user_id: professionalUserId }]);
    if (path.endsWith("/rpc/get_my_professional_profile")) return json(route, [professionalProfile]);
    if (path.endsWith("/rpc/list_my_professional_services")) return json(route, [{ active: true, professional_service_id: "bs1", duration_minutes: 30, price_cents: 4000, service_id: "s1", service_name: "Browser Cut" }]);
    if (path.endsWith("/rpc/list_my_professional_agenda")) return json(route, []);
    if (path.endsWith("/rpc/list_active_packages")) return json(route, []);
    if (path.endsWith("/rpc/professional_search_customers")) return json(route, [{ email: null, full_name: "Ana Souza", has_account: false, id: "c1", phone: null }]);
    if (path.endsWith("/rpc/list_unavailable_dates")) return json(route, []);
    if (path.endsWith("/schedule_overrides") && route.request().method() === "GET") return json(route, []);
    await route.abort();
  });
}

test("a professional books a known customer from the Agendar button: customer, service, date, time, review", async ({ page }) => {
  const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);
  let booking: Record<string, unknown> | null = null;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];

    if (name === "get_available_slots") {
      return json(route, [{ ends_at: new Date(slotStart.getTime() + 1_800_000).toISOString(), local_date: "2026-10-01", local_time: "09:30:00", starts_at: slotStart.toISOString() }]).then(() => true);
    }
    if (name === "book_appointment") {
      booking = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, [{ id: "appt-new" }]).then(() => true);
    }
  });

  await page.goto("/my-agenda");
  await page.getByTestId("professional-new-booking").click();
  await expect(page.getByRole("heading", { name: "What to book?" })).toBeVisible();
  await expect(page.getByTestId("booking-type-plan")).toBeVisible();
  await page.getByTestId("booking-type-service").click();

  await page.getByTestId("option-c1").click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("professional-book-continue-date").click();
  await page.getByRole("button", { name: "09:30" }).click();
  await page.getByTestId("professional-book-continue-time").click();
  await expect(page.getByTestId("professional-book-summary")).toContainText("Ana Souza");
  await page.getByTestId("professional-book-confirm").click();

  await expect(page.getByText("Appointment booked.")).toBeVisible();
  expect(booking).toMatchObject({ customer_id: "c1", professional_service_id: "bs1", source: "professional" });
});

test("a professional chooses Pacote on the type step and reaches the package flow's customer step", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page);

  await page.goto("/my-agenda");
  await page.getByTestId("professional-new-booking").click();
  await page.getByTestId("booking-type-package").click();
  await expect(page).toHaveURL(/\/professional-package-sell/);
  await expect(page.getByTestId("sell-customer-search")).toBeVisible();
  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();
  await expect(page).toHaveURL(/\/professional-book-type/);
});

test("an owner chooses Pacote and Plano on the type step; Back returns to it", async ({ page }) => {
  await signIn(page, ownerUserId);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Browser Owner", role: "owner", user_id: ownerUserId }]);
    if (path.endsWith("/rpc/get_owner_shop_id") || path.endsWith("/shops")) return json(route, [{ id: shopId }]);
    if (path.endsWith("/rpc/list_owner_agenda")) return json(route, []);
    return json(route, []);
  });

  await page.goto("/agenda");
  await page.getByTestId("owner-new-appointment").click();
  await expect(page.getByTestId("booking-type-plan")).toBeVisible();
  await page.getByTestId("booking-type-package").click();
  await expect(page).toHaveURL(/\/package-sell/);
  await expect(page.getByTestId("sell-customer-search")).toBeVisible();
  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();
  await expect(page).toHaveURL(/\/book-type/);
  await page.getByTestId("booking-type-plan").click();
  await expect(page).toHaveURL(/\/recurrence-manual/);
  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();
  await expect(page).toHaveURL(/\/book-type/);
});

test("a professional books a new name-only customer, after being warned that the name already exists", async ({ page }) => {
  const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);
  let booking: Record<string, unknown> | null = null;
  let asked: unknown = null;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];

    if (name === "get_available_slots") {
      return json(route, [{ ends_at: new Date(slotStart.getTime() + 1_800_000).toISOString(), local_date: "2026-10-01", local_time: "09:30:00", starts_at: slotStart.toISOString() }]).then(() => true);
    }
    if (name === "find_customers_by_name") {
      asked = route.request().postDataJSON();
      return json(route, [{ full_name: "João da Silva", id: "c9", phone: "11999990001" }]).then(() => true);
    }
    if (name === "professional_find_or_create_customer") {
      booking = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, [{ full_name: "joao da silva", has_account: false, id: "c-new" }]).then(() => true);
    }
    if (name === "book_appointment") return json(route, { id: "appt-new" }).then(() => true);
  });

  await page.goto("/my-agenda");
  await page.getByTestId("professional-new-booking").click();
  await page.getByTestId("booking-type-service").click();
  await page.getByTestId("professional-book-new-customer").click();
  await page.getByTestId("professional-book-name").fill("joao da silva");
  await page.getByTestId("professional-book-customer-continue").click();
  await expect(page.getByTestId("duplicate-customer")).toContainText("João da Silva already exists");
  await page.getByTestId("duplicate-create").click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("professional-book-continue-date").click();
  await page.getByRole("button", { name: "09:30" }).click();
  await page.getByTestId("professional-book-continue-time").click();
  await page.getByTestId("professional-book-confirm").click();

  await expect(page.getByText("Appointment booked.")).toBeVisible();
  expect(asked).toEqual({ target_name: "joao da silva" });
  expect(booking).toMatchObject({ target_email: null, target_name: "joao da silva", target_phone: null });
});

test("a professional with no services is told so before being asked for a customer", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_professional_services")) return json(route, []).then(() => true);
  });

  await page.goto("/my-agenda");
  await page.getByTestId("professional-new-booking").click();
  await page.getByTestId("booking-type-service").click();

  await expect(page.getByText("You have no services to book yet.")).toBeVisible();
  await expect(page.getByText("Ask the person in charge of the business to assign your services.")).toBeVisible();
  await expect(page.getByTestId("professional-book-name")).toHaveCount(0);
});

test("Agendar > Plano lives on its flat route: the Perfil tab still shows the profile afterwards (its first-step Back is covered by the book-type unit test)", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page);

  await page.goto("/my-agenda");
  await page.getByTestId("professional-new-booking").click();
  await page.getByTestId("booking-type-plan").click();
  await expect(page).toHaveURL(/\/professional-recurrence-manual/);
  await expect(page.getByTestId("manual-customer-search")).toBeVisible();

  // Leave through the Perfil tab: it must be the profile, not the plan flow.
  await page.getByTestId("tab-my-profile").click();
  await expect(page).toHaveURL(/\/my-profile$/);
  await expect(page.getByRole("heading", { name: "Browser Professional" })).toBeVisible();
});

test("Planos opened from outside the Perfil stack (after finishing a plan) has the profile under it", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page);

  await page.goto("/my-agenda");
  await page.getByTestId("professional-new-booking").click();
  await page.getByTestId("booking-type-plan").click();
  // Where onCreated lands: the plans list of the Perfil tab, opened cold (its stack never had the profile).
  await page.goto("/my-profile/recurrence");
  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').first().click();
  await expect(page).toHaveURL(/\/my-profile$/);
  await expect(page.getByRole("heading", { name: "Browser Professional" })).toBeVisible();
});
