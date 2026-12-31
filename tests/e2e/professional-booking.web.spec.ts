import { openProfessionalCard } from "./agenda-helpers";
import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { appointmentRow, professionalId, json, shopId } from "./customer-helpers";
import type { RestHandler } from "./customer-helpers";

const professionalUserId = "66666666-6666-4666-8666-666666666666";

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

const professionalProfile = {
  avatar_url: null, bio: null, chair_rental_amount_cents: null, chair_rental_frequency: null,
  commission_percent: "40.00", compensation_type: "commission", id: professionalId, name: "Browser Professional", shop_id: shopId,
};

function bookedRow(overrides: Record<string, unknown> = {}) {
  const start = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  return {
    ...appointmentRow({ ends_at: end.toISOString(), id: "appt-new", occupied_until: end.toISOString(), starts_at: start.toISOString() }),
    professional_name: "Browser Professional", customer_name: "Walk In", source: "professional", ...overrides,
  };
}

async function mockProfessionalRest(page: Page, handler?: RestHandler) {
  await page.route("**/rest/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (handler && (await handler(route, url)) === true) return;
    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Browser Professional", role: "professional", user_id: professionalUserId }]);
    if (path.endsWith("/rpc/get_my_professional_profile")) return json(route, [professionalProfile]);
    if (path.endsWith("/rpc/list_my_professional_services")) {
      return json(route, [{ active: true, professional_service_id: "bs1", duration_minutes: 30, price_cents: 4000, service_id: "s1", service_name: "Browser Cut" }]);
    }
    if (path.endsWith("/rpc/list_my_professional_agenda")) return json(route, []);
    if (path.endsWith("/rpc/list_agenda_dates")) return json(route, []);
    if (path.endsWith("/schedule_overrides") && route.request().method() === "GET") return json(route, []);
    if (path.endsWith("/rpc/list_unavailable_dates")) return json(route, []);
    await route.abort();
  });
}

test("a professional books a name-only customer from a free slot on the agenda", async ({ page }) => {
  const bodies: Record<string, unknown> = {};
  const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const slotRow = {
    ends_at: new Date(slotStart.getTime() + 30 * 60 * 1000).toISOString(),
    local_date: "2026-10-01",
    local_time: "09:30:00",
    starts_at: slotStart.toISOString(),
  };

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name === "get_available_slots") return json(route, [slotRow]).then(() => true);
    if (name === "search_shop_customers") return json(route, []).then(() => true);
    if (name === "professional_find_or_create_customer") {
      bodies[name] = route.request().postDataJSON();
      return json(route, [{ full_name: "Walk In", has_account: false, id: "c-new" }]).then(() => true);
    }
    if (name === "book_appointment") {
      bodies[name] = route.request().postDataJSON();
      return json(route, bookedRow()).then(() => true);
    }
  });

  await page.goto("/my-agenda");
  await page.getByTestId("professional-free-slot").first().click();
  // The free slot opens the type step; service, plan or package.
  await expect(page.getByRole("heading", { name: "What to book?" })).toBeVisible();
  await expect(page.getByTestId("booking-type-plan")).toBeVisible();
  await page.getByTestId("booking-type-service").click();

  await page.getByTestId("professional-book-new-customer").click();
  await expect(page.getByTestId("professional-book-customer-continue")).toBeDisabled();
  await page.getByTestId("professional-book-name").fill("Walk In");
  await expect(page.getByTestId("professional-book-no-email")).toHaveText(
    "Without an email, the customer only sees the appointments in the app if their account has the same phone number.",
  );
  await page.getByTestId("professional-book-customer-continue").click();
  await page.getByTestId("option-bs1").click();
  // A tapped slot fixes the date and the time: the next step is the review.
  await expect(page.getByTestId("professional-book-summary")).toContainText("Walk In");
  await page.getByTestId("professional-book-notes").fill("no clippers");
  await page.getByTestId("professional-book-confirm").click();

  await expect(page.getByText("Appointment created.")).toBeVisible();
  await expect(page).toHaveURL(/\/my-agenda/);
  expect(bodies.professional_find_or_create_customer).toEqual({ target_email: null, target_name: "Walk In", target_phone: null });
  expect(bodies.book_appointment).toMatchObject({ customer_id: "c-new", notes: "no clippers" });
});

test("Back from the first step of the booking returns to the type step, and from there to the agenda", async ({ page }) => {
  const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name === "get_available_slots") {
      return json(route, [{ ends_at: slotStart.toISOString(), local_date: "2026-10-01", local_time: "09:30:00", starts_at: slotStart.toISOString() }]).then(() => true);
    }
    if (name === "search_shop_customers") return json(route, []).then(() => true);
  });

  await page.goto("/my-agenda");
  await page.getByTestId("professional-free-slot").first().click();
  await page.getByTestId("booking-type-service").click();
  await expect(page.getByTestId("professional-book-new-customer")).toBeVisible();
  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();
  await expect(page).toHaveURL(/\/professional-book-type/);
  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();
  await expect(page).toHaveURL(/\/my-agenda/);
});

test("a slot conflict shows the error and opens the date step to choose another time", async ({ page }) => {
  const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name === "get_available_slots") {
      return json(route, [{ ends_at: slotStart.toISOString(), local_date: "2026-10-01", local_time: "09:30:00", starts_at: slotStart.toISOString() }]).then(() => true);
    }
    if (name === "search_shop_customers") return json(route, []).then(() => true);
    if (name === "professional_find_or_create_customer") return json(route, [{ full_name: "Walk In", has_account: false, id: "c-new" }]).then(() => true);
    if (name === "book_appointment") return json(route, { code: "P0001", message: "SLOT_UNAVAILABLE" }, 400).then(() => true);
  });

  await page.goto("/my-agenda");
  await page.getByTestId("professional-free-slot").first().click();
  await page.getByTestId("booking-type-service").click();
  await page.getByTestId("professional-book-new-customer").click();
  await page.getByTestId("professional-book-name").fill("Walk In");
  await page.getByTestId("professional-book-customer-continue").click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("professional-book-confirm").click();

  // The error stays at the top of the steps, and the date step opens to choose another time.
  await expect(page.getByTestId("professional-book-error")).toHaveText("That time is no longer available.");
  await expect(page.getByTestId("professional-book-continue-date")).toBeVisible();
});

test("the agenda shows the day summary with free times and today's earnings", async ({ page }) => {
  const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name === "get_available_slots") {
      return json(route, [{ ends_at: slotStart.toISOString(), local_date: "2026-10-01", local_time: "09:30:00", starts_at: slotStart.toISOString() }]).then(() => true);
    }
    if (name === "get_my_professional_report") {
      return json(route, { days: [{ cancelled: 0, completed: 2, date: new Date().toISOString().slice(0, 10), earnings_cents: 4800, no_show: 0, upcoming: 0 }], services: [] }).then(() => true);
    }
  });

  await page.goto("/my-agenda");
  const summary = page.getByTestId("professional-day-summary");
  await expect(summary).toBeVisible();
  await expect(summary).toContainText("Day summary");
  await expect(summary).toContainText("Free times");
  await expect(summary).toContainText("Nothing left");
  await expect(summary).toContainText("R$ 48,00");
});

function openAppointmentRow() {
  const start = new Date();
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  return {
    ...appointmentRow({ ends_at: end.toISOString(), id: "appt-1", occupied_until: end.toISOString(), starts_at: start.toISOString() }),
    professional_name: "Browser Professional", customer_name: "Ana Customer",
  };
}

test("a professional cancels an appointment after a second tap", async ({ page }) => {
  let cancelPayload: unknown = null;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name === "list_my_professional_agenda") return json(route, [openAppointmentRow()]).then(() => true);
    if (name === "cancel_appointment") {
      cancelPayload = route.request().postDataJSON();
      return json(route, [openAppointmentRow()]).then(() => true);
    }
  });

  await page.goto("/my-agenda");
  await openProfessionalCard(page);
  await page.getByTestId("professional-cancel-appt-1").click();
  expect(cancelPayload).toBeNull();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByText("Appointment cancelled.")).toBeVisible();
  expect(cancelPayload).toEqual({ appointment_id: "appt-1" });
});

test("a professional moves an appointment: opens the calendar, picks the day, then the time", async ({ page }) => {
  const moved: { payload?: Record<string, string>; slotDates: string[] } = { slotDates: [] };
  const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name === "list_my_professional_agenda") return json(route, [openAppointmentRow()]).then(() => true);
    if (name === "get_available_slots") {
      const body = route.request().postDataJSON() as { professional_service_id: string; local_date: string };
      moved.slotDates.push(body.local_date);

      return json(route, [{ ends_at: new Date(slotStart.getTime() + 30 * 60 * 1000).toISOString(), local_date: body.local_date, local_time: "10:30:00", starts_at: slotStart.toISOString() }]).then(() => true);
    }
    if (name === "reschedule_appointment") {
      moved.payload = route.request().postDataJSON() as Record<string, string>;
      return json(route, [openAppointmentRow()]).then(() => true);
    }
  });

  await page.goto("/my-agenda");
  await openProfessionalCard(page);
  await page.getByTestId("professional-move-appt-1").click();

  // Like the customer's reschedule: date, then time, then review, with the step bar on top.
  await expect(page).toHaveURL(/\/move-appointment/);
  const moveParams = new URL(page.url()).searchParams;
  expect(moveParams.get("date")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  for (const key of ["customerName", "customerPhone", "customerEmail", "phone", "email"]) {
    expect(moveParams.has(key)).toBe(false);
  }
  await expect(page.getByTestId("step-label")).toHaveText("Step 1 of 4 · Date");
  await expect(page.getByTestId("move-current")).toContainText("Ana Customer");
  await expect(page.getByTestId("month-calendar")).toBeVisible();
  // The month on screen is the first page of the strip; the next month sits off screen.
  const day = page.getByTestId("month-pages").locator("> div").first().locator('[data-testid^="month-calendar-day-"]:not([aria-disabled="true"])').last();
  const chosenDate = ((await day.getAttribute("data-testid")) ?? "").replace("month-calendar-day-", "");
  await day.click();
  await page.getByTestId("move-continue").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 2 of 4 · Time");
  await expect(page.getByTestId("move-continue")).toBeDisabled();
  await page.getByTestId("time-slot-10:30").click();
  await page.getByTestId("move-continue").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 3 of 4 · Review");
  await page.getByTestId("move-confirm").click();

  await expect(page).toHaveURL(/\/my-agenda/);
  await expect(page.getByText("Appointment moved.")).toBeVisible();
  expect(moved.slotDates).toContain(chosenDate);
  expect(moved.payload?.appointment_id).toBe("appt-1");
  expect(new Date(moved.payload?.new_starts_at ?? "").getTime()).toBe(slotStart.getTime());
});

test("a failed move shows the error and goes back to the times", async ({ page }) => {
  const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name === "list_my_professional_agenda") return json(route, [openAppointmentRow()]).then(() => true);
    if (name === "get_available_slots") {
      return json(route, [{ ends_at: slotStart.toISOString(), local_date: "2026-10-01", local_time: "10:30:00", starts_at: slotStart.toISOString() }]).then(() => true);
    }
    if (name === "reschedule_appointment") return json(route, { code: "P0001", message: "SLOT_UNAVAILABLE" }, 400).then(() => true);
  });

  await page.goto("/my-agenda");
  await openProfessionalCard(page);
  await page.getByTestId("professional-move-appt-1").click();
  await page.getByTestId("move-continue").click();
  await page.getByTestId("time-slot-10:30").click();
  await page.getByTestId("move-continue").click();
  await page.getByTestId("move-confirm").click();

  await expect(page.getByText("That time is no longer available.")).toBeVisible();
  await expect(page).toHaveURL(/\/move-appointment/);
  const failMoveParams = new URL(page.url()).searchParams;
  expect(failMoveParams.get("date")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  for (const key of ["customerName", "customerPhone", "customerEmail", "phone", "email"]) {
    expect(failMoveParams.has(key)).toBe(false);
  }
  await expect(page.getByTestId("step-label")).toHaveText("Step 2 of 4 · Time");
});

test("keeping the current time goes back to the agenda without calling the database", async ({ page }) => {
  let rescheduled = false;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name === "list_my_professional_agenda") return json(route, [openAppointmentRow()]).then(() => true);
    if (name === "get_available_slots") {
      const start = new Date(Date.now() + 3 * 60 * 60 * 1000);

      return json(route, [{ ends_at: start.toISOString(), local_date: "2026-10-01", local_time: "10:30:00", starts_at: start.toISOString() }]).then(() => true);
    }
    if (name === "reschedule_appointment") rescheduled = true;
  });

  await page.goto("/my-agenda");
  await openProfessionalCard(page);
  await page.getByTestId("professional-move-appt-1").click();
  await page.getByTestId("move-continue").click();
  await page.getByTestId("time-slot-10:30").click();
  await page.getByTestId("move-continue").click();
  await page.getByTestId("move-keep").click();

  await expect(page).toHaveURL(/\/my-agenda/);
  expect(rescheduled).toBe(false);
});

// A fixed noon in São Paulo: "in 15 minutes" from the real clock is tomorrow's agenda when the suite runs just before midnight.
const NOON = new Date("2026-12-16T15:00:00Z");

function upcomingRow(phone: string | null) {
  const start = new Date(NOON.getTime() + 15 * 60 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  return {
    ...appointmentRow({ ends_at: end.toISOString(), id: "appt-1", occupied_until: end.toISOString(), starts_at: start.toISOString() }),
    professional_name: "Browser Professional", customer_name: "Ana Customer", customer_phone: phone,
  };
}

test("an upcoming appointment of an account-less customer offers a WhatsApp reminder", async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_professional_agenda")) return json(route, [upcomingRow("11999990001")]).then(() => true);
  });

  // Keep the external WhatsApp host out of the test: the popup URL is what we assert on.
  await page.context().route("https://wa.me/**", (route) => route.fulfill({ body: "ok", contentType: "text/html" }));
  await page.goto("/my-agenda");
  await openProfessionalCard(page);
  const popup = page.waitForEvent("popup");
  await page.getByTestId("professional-remind-appt-1").click();
  const url = new URL((await popup).url());

  expect(url.origin + url.pathname).toBe("https://wa.me/5511999990001");
  expect(url.searchParams.get("text")).toContain("Ana Customer");
});

test("no reminder button without a phone number", async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_professional_agenda")) return json(route, [upcomingRow(null)]).then(() => true);
  });

  await page.goto("/my-agenda");
  await expect(page.getByTestId("professional-confirm-appt-1")).toBeVisible();
  await openProfessionalCard(page);
  await expect(page.getByTestId("professional-remind-appt-1")).toHaveCount(0);
});

test("booking a future slot jumps /my-agenda to that month and sends notes", async ({ page }) => {
  const futureStart = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000);
  const futureDate = futureStart.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const futureMonthStart = `${futureDate.slice(0, 7)}-01`;
  const agendaStarts: string[] = [];
  let bookPayload: Record<string, unknown> | null = null;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name === "search_shop_customers") return json(route, [{ email: null, full_name: "Ana Souza", has_account: false, id: "c1", phone: null }]).then(() => true);
    if (name === "get_available_slots") {
      return json(route, [{ ends_at: new Date(futureStart.getTime() + 30 * 60 * 1000).toISOString(), local_date: futureDate, local_time: "09:30:00", starts_at: futureStart.toISOString() }]).then(() => true);
    }
    if (name === "list_my_professional_agenda") {
      const body = (route.request().postDataJSON() ?? {}) as { range_start?: string };
      if (body.range_start) agendaStarts.push(body.range_start);
      return json(route, []).then(() => true);
    }
    if (name === "book_appointment") {
      bookPayload = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, bookedRow({ starts_at: futureStart.toISOString() })).then(() => true);
    }
  });

  await page.goto("/professional-book");
  await page.getByTestId("option-c1").click();
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("professional-book-continue-date").click();
  await page.getByRole("button", { name: "09:30" }).click();
  await page.getByTestId("professional-book-continue-time").click();
  await page.getByTestId("professional-book-notes").fill("morning preference");
  await page.getByTestId("professional-book-confirm").click();

  await expect(page).toHaveURL(/\/my-agenda/);
  await expect(page.getByText("Appointment created.")).toBeVisible();
  expect(bookPayload).toMatchObject({ customer_id: "c1", notes: "morning preference" });
  await expect.poll(() => agendaStarts).toContain(futureMonthStart);
});
