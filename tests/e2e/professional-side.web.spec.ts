import { openProfessionalCard } from "./agenda-helpers";
import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { appointmentRow, professionalId, json, shopId } from "./customer-helpers";
import type { RestHandler } from "./customer-helpers";

const professionalUserId = "66666666-6666-4666-8666-666666666666";
const ownerUserId = "77777777-7777-4777-8777-777777777777";

async function signIn(page: Page, userId: string) {
  await page.addInitScript(({ id }) => {
    const now = Math.floor(Date.now() / 1000);
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: id }))}.`;
    const session = JSON.stringify({
      access_token: token, expires_at: now + 3600, expires_in: 3600,
      refresh_token: "e2e-refresh-token", token_type: "bearer", user: { id },
    });
    localStorage.setItem("sb-example-auth-token", session);
    localStorage.setItem("sb-127-auth-token", session);
  }, { id: userId });
}

const commissionProfile = {
  avatar_url: null, bio: "Fade specialist", chair_rental_amount_cents: null, chair_rental_frequency: null,
  commission_percent: "40.00", compensation_type: "commission", id: professionalId, name: "Browser Professional", shop_id: shopId,
};

// Appointment starts "now", so its shop-local date is always today's (the agenda's default day).
function agendaRow(overrides: Record<string, unknown> = {}) {
  const start = new Date();
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  return {
    ...appointmentRow({ ends_at: end.toISOString(), id: "appt-1", occupied_until: end.toISOString(), starts_at: start.toISOString() }),
    professional_name: "Browser Professional", customer_name: "Ana Customer", ...overrides,
  };
}

async function mockProfessionalRest(page: Page, handler?: RestHandler) {
  await page.route("**/rest/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (handler && (await handler(route, url)) === true) return;
    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Browser Professional", role: "professional", user_id: professionalUserId }]);
    if (path.endsWith("/rpc/get_my_professional_profile")) return json(route, [commissionProfile]);
    if (path.endsWith("/rpc/list_my_professional_services")) {
      return json(route, [{ active: true, professional_service_id: "bs1", duration_minutes: 30, price_cents: 4000, service_id: "s1", service_name: "Browser Cut" }]);
    }
    if (path.endsWith("/rpc/list_my_professional_agenda")) return json(route, [agendaRow()]);
    if (path.endsWith("/rpc/list_agenda_dates")) return json(route, []);
    if (path.endsWith("/schedule_overrides") && route.request().method() === "GET") return json(route, []);
    await route.abort();
  });
}

test("a professional lands on their own agenda and marks an appointment completed", async ({ page }) => {
  let agendaPayload: Record<string, unknown> | null = null;
  let statusPayload: Record<string, unknown> | null = null;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_professional_agenda")) {
      agendaPayload = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, [agendaRow()]).then(() => true);
    }
    if (url.pathname.endsWith("/rpc/set_my_appointment_status")) {
      statusPayload = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, [agendaRow({ status: "completed" })]).then(() => true);
    }
  });

  await page.goto("/");
  await expect(page).toHaveURL(/\/my-agenda/);
  await expect(page.getByRole("heading", { name: "My agenda" })).toBeVisible();
  await expect(page.getByTestId("professional-appointment-appt-1")).toContainText("Ana Customer");
  expect(Object.keys(agendaPayload ?? {}).sort()).toEqual(["page_limit", "page_offset", "range_end", "range_start"]);

  await page.getByTestId("professional-complete-appt-1").click();
  await expect(page.getByText("Appointment updated.")).toBeVisible();
  expect(statusPayload).toEqual({ appointment_id: "appt-1", new_status: "completed" });
});

test("a professional confirms a scheduled appointment", async ({ page }) => {
  let statusPayload: Record<string, unknown> | null = null;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/set_my_appointment_status")) {
      statusPayload = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, [agendaRow({ status: "confirmed" })]).then(() => true);
    }
  });

  await page.goto("/");
  await page.getByTestId("professional-confirm-appt-1").click();
  await expect(page.getByText("Appointment updated.")).toBeVisible();
  expect(statusPayload).toEqual({ appointment_id: "appt-1", new_status: "confirmed" });
});

test("a professional closes a past appointment from the awaiting-closure section", async ({ page }) => {
  const start = new Date(Date.now() - 26 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const pastRow = agendaRow({ ends_at: end.toISOString(), id: "appt-old", occupied_until: end.toISOString(), starts_at: start.toISOString() });
  let statusPayload: Record<string, unknown> | null = null;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_professional_agenda")) return json(route, [pastRow]).then(() => true);
    if (url.pathname.endsWith("/rpc/set_my_appointment_status")) {
      statusPayload = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, [{ ...pastRow, status: "no_show" }]).then(() => true);
    }
  });

  await page.goto("/");
  const section = page.getByTestId("professional-pending-closure");
  await expect(section.getByRole("heading", { name: "Awaiting closure" })).toBeVisible();
  await expect(section.getByTestId("professional-confirm-appt-old")).toHaveCount(0);

  await section.getByTestId("professional-noshow-appt-old").click();
  await expect(page.getByText("Appointment updated.")).toBeVisible();
  expect(statusPayload).toEqual({ appointment_id: "appt-old", new_status: "no_show" });
});

test("a professional cannot open the owner's area, and opens the customer's", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page);

  await page.goto("/agenda");
  await expect(page).toHaveURL(/\/my-agenda/);
  await page.goto("/home");
  await expect(page).toHaveURL(/\/home/);
  await expect(page.getByTestId("tab-home")).toBeVisible();
  await expect(page.getByTestId("tab-clients")).toHaveCount(0);
});

test("an owner invites a professional and sets a chair-rental compensation", async ({ page }) => {
  let invitePayload: Record<string, unknown> | null = null;
  let compensationPayload: Record<string, unknown> | null = null;

  await signIn(page, ownerUserId);
  await page.route("**/functions/v1/invite-professional", async (route) => {
    invitePayload = route.request().postDataJSON() as Record<string, unknown>;
    await json(route, { userId: "new-user" });
  });
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ role: "owner", user_id: ownerUserId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: shopId }]);
    if (path.endsWith("/rpc/list_owner_professionals")) {
      return json(route, [{ active: true, archived_at: null, commission_percent: "0.00", compensation_type: "commission", id: professionalId, name: "Browser Professional", shop_id: shopId, user_id: null }]);
    }
    if (path.endsWith("/rpc/set_professional_compensation")) {
      compensationPayload = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, [{ chair_rental_amount_cents: 30000, chair_rental_frequency: "weekly", commission_percent: 0, compensation_type: "chair_rental", id: professionalId }]);
    }
    await route.abort();
  });

  await page.goto("/professionals");
  await expect(page.getByText("Account: not invited")).toBeVisible();
  await page.getByTestId(`professional-edit-${professionalId}`).click();
  await page.getByTestId("professional-invite-email").fill("new.professional@example.com");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText("Invite sent to new.professional@example.com.")).toBeVisible();
  expect(invitePayload).toEqual({ professionalId, email: "new.professional@example.com" });

  await page.getByTestId("professional-comp-edit").click();
  await page.getByRole("button", { name: "Chair rental", exact: true }).click();
  await page.getByTestId("comp-rent").fill("300,00");
  await page.getByRole("button", { name: "per week" }).click();
  await page.getByRole("button", { name: "Save compensation" }).click();
  await expect(page.getByText("Compensation saved.")).toBeVisible();
  expect(compensationPayload).toEqual({
    apply_retroactively: false, new_commission_percent: null, new_rental_amount_cents: 30000, new_rental_frequency: "weekly",
    new_type: "chair_rental", target_professional_id: professionalId,
  });
});

test("an agenda card opens the client and offers WhatsApp and phone links", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_professional_agenda")) return json(route, [agendaRow({ customer_phone: "11988887777" })]).then(() => true);
    if (url.pathname.endsWith("/rpc/get_my_customer")) {
      return json(route, {
        customer: { email: null, full_name: "Ana Customer", has_account: true, id: "44444444-4444-4444-8444-444444444444", phone: "11988887777" },
        history: [], note: null,
        stats: { cancelled: 0, favorite_service: null, last_visit_at: null, next_visit_at: null, no_show: 0, visits: 0 },
      }).then(() => true);
    }
  });

  await page.goto("/my-agenda");
  await openProfessionalCard(page);
  await expect(page.getByTestId("professional-appt-whatsapp-appt-1")).toHaveAttribute("href", "https://wa.me/5511988887777");
  await expect(page.getByTestId("professional-appt-call-appt-1")).toHaveAttribute("href", "tel:+5511988887777");

  await page.getByTestId("professional-appointment-customer-appt-1").click();
  await expect(page).toHaveURL(/\/clients\/44444444-4444-4444-8444-444444444444/);
});

test("the agenda card shows only time, customer, status and quick buttons; details are in the pop-up", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_professional_agenda")) return json(route, [agendaRow({ customer_phone: "11988887777" })]).then(() => true);
  });

  await page.goto("/my-agenda");
  const card = page.getByTestId("professional-appointment-appt-1");
  await expect(card).toContainText("Ana Customer");
  await expect(card).toContainText("Scheduled");
  await expect(page.getByTestId("professional-confirm-appt-1")).toBeVisible();
  await expect(page.getByTestId("professional-complete-appt-1")).toBeVisible();
  await expect(page.getByTestId("professional-noshow-appt-1")).toBeVisible();
  // Not on the card any more:
  for (const id of ["professional-move-appt-1", "professional-cancel-appt-1", "professional-appt-whatsapp-appt-1", "professional-remind-appt-1"]) {
    await expect(page.getByTestId(id)).toHaveCount(0);
  }
  await expect(card).not.toContainText("R$");

  await openProfessionalCard(page);
  await expect(page.getByTestId("professional-sheet")).toContainText("Browser Cut");
  await expect(page.getByTestId("professional-move-appt-1")).toBeVisible();
  await page.getByTestId("professional-sheet-close").click();
  await expect(page.getByTestId("professional-sheet")).toHaveCount(0);
});

test("a link with ?open= opens that appointment's pop-up on the professional agenda, once", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

  await page.goto(`/my-agenda?date=${today}&open=appt-1`);

  await expect(page.getByTestId("professional-sheet")).toBeVisible();
  await expect(page.getByTestId("professional-sheet")).toContainText("Ana Customer");
  await page.getByTestId("professional-sheet-close").click();
  await expect(page.getByTestId("professional-sheet")).toHaveCount(0);
});
