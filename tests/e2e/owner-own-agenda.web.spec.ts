import { LEGAL_VERSIONS } from "../../src/features/legal";
import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { openProfessionalCard } from "./agenda-helpers";
import { appointmentRow, professionalId, json, shopId } from "./customer-helpers";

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

// Starts "now" so its shop-local date is today's, the agenda's default day.
function agendaRow(overrides: Record<string, unknown> = {}) {
  const start = new Date();
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  return {
    ...appointmentRow({ ends_at: end.toISOString(), id: "appt-1", occupied_until: end.toISOString(), starts_at: start.toISOString() }),
    professional_name: "Owner Cuts", customer_name: "Ana Customer", customer_phone: "11988887777", ...overrides,
  };
}

// `serves` = the owner has an active professional row linked to their own account.
async function mockOwnerRest(page: Page, serves: boolean, calls: Record<string, unknown> = {}) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shopId }]);
    // The second page (outside the fixture) must not hit the legal re-accept gate either.
    if (path.endsWith("/consents")) return json(route, Object.entries(LEGAL_VERSIONS).map(([kind, version]) => ({ kind, version })));
    // This spec also opens a second page of the context (outside the fixture), so it answers the staff-shop lookup itself.
    if (path.endsWith("/rpc/get_my_work_place")) return json(route, [{ professional_id: serves ? professionalId : null, role: "owner", shop_id: shopId, shop_name: "Shop", slug: "shop-a" }]);
    if (path.endsWith("/rpc/get_my_shop")) return json(route, [{ shop_id: shopId, slug: "shop-a" }]);
    if (path.endsWith("/rpc/list_owner_professionals")) {
      return json(route, serves ? [{ active: true, archived_at: null, id: professionalId, name: "Owner Cuts", shop_id: shopId, user_id: ownerId }] : []);
    }
    if (path.endsWith("/rpc/list_owner_agenda")) return json(route, []);
    if (path.endsWith("/rpc/list_agenda_dates")) return json(route, []);
    if (path.endsWith("/rpc/list_owner_agenda_overrides")) return json(route, []);
    if (path.endsWith("/rpc/get_my_professional_profile")) {
      return json(route, [{ avatar_url: null, bio: null, chair_rental_amount_cents: null, chair_rental_frequency: null, commission_percent: "40.00", compensation_type: "commission", id: professionalId, name: "Owner Cuts", shop_id: shopId }]);
    }
    if (path.endsWith("/rpc/list_my_professional_services")) {
      return json(route, [{ active: true, professional_service_id: "bs1", duration_minutes: 30, price_cents: 4000, service_id: "s1", service_name: "Browser Cut" }]);
    }
    if (path.endsWith("/rpc/list_my_professional_agenda")) return json(route, [agendaRow()]);
    if (path.endsWith("/rpc/set_my_appointment_status")) {
      calls.status = route.request().postDataJSON();

      return json(route, [agendaRow({ status: "confirmed" })]);
    }
    if (path.endsWith("/schedule_overrides") && route.request().method() === "GET") return json(route, []);
    await route.abort();
  });
}

test("the Equipe | Minha agenda switch only appears while the owner serves as a professional", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, true);
  await page.goto("/agenda");
  await expect(page.getByTestId("agenda-scope-store")).toBeVisible();
  await expect(page.getByTestId("agenda-scope-mine")).toBeVisible();

  const other = await page.context().newPage();

  await signInAsOwner(other);
  await mockOwnerRest(other, false);
  await other.goto("/agenda");
  await expect(other.getByTestId("owner-new-appointment")).toBeVisible();
  await expect(other.getByTestId("agenda-scope-mine")).toHaveCount(0);
});

test("Minha agenda is the professional agenda: Confirmar, pop-up with WhatsApp and Ligar, no booking from free slots", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, true, calls);
  await page.goto("/agenda");
  await page.getByTestId("agenda-scope-mine").click();

  await expect(page).toHaveURL(/\/my-professional-agenda/);
  await expect(page.getByTestId("professional-new-booking")).toBeVisible();
  // On a wide screen the switch keeps the column of the page (the other agenda stays mounted behind: both are measured).
  const button = await page.getByTestId("professional-new-booking").boundingBox();
  const widths = await page.getByTestId("agenda-scope").evaluateAll((all) => all.map((node) => node.getBoundingClientRect().width));
  expect(Math.max(...widths)).toBeLessThanOrEqual(button?.width ?? 0);
  await expect(page.getByTestId("professional-appointment-appt-1")).toContainText("Ana Customer");
  await page.getByTestId("professional-confirm-appt-1").click();
  await expect.poll(() => calls.status).toEqual({ appointment_id: "appt-1", new_status: "confirmed" });

  await openProfessionalCard(page);
  await expect(page.getByTestId("professional-sheet")).toBeVisible();
  await expect(page.getByTestId("professional-appt-whatsapp-appt-1")).toBeVisible();
  await expect(page.getByTestId("professional-appt-call-appt-1")).toBeVisible();
  await expect(page.getByTestId("professional-move-appt-1")).toBeVisible();
  await page.getByTestId("professional-appointment-customer-appt-1").click();
  await expect(page).toHaveURL(/\/customer-detail\?id=/);
});

test("Minha agenda opens the owner move route with from=mine and no customerName in URL", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, true);
  await page.goto("/my-professional-agenda");
  await openProfessionalCard(page);
  await page.getByTestId("professional-move-appt-1").click();
  await expect(page).toHaveURL(/\/owner-move-appointment/);
  const params = new URL(page.url()).searchParams;
  expect(params.get("appointmentId")).toBe("appt-1");
  expect(params.get("date")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(params.get("from")).toBe("mine");
  for (const key of ["customerName", "customerPhone", "customerEmail", "phone", "email"]) {
    expect(params.has(key)).toBe(false);
  }
});

test("the switch leads back to the shop agenda", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, true);
  await page.goto("/my-professional-agenda");
  await expect(page.getByTestId("professional-appointment-appt-1")).toBeVisible();

  await page.getByTestId("agenda-scope-store").click();
  await expect(page).toHaveURL(/\/agenda$/);
  await expect(page.getByTestId("owner-new-appointment")).toBeVisible();
});
