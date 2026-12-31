import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { professionalId, json, shopId } from "./customer-helpers";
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
    if (path.endsWith("/schedule_overrides") && route.request().method() === "GET") return json(route, []);
    if (path.endsWith("/rpc/list_unavailable_dates")) return json(route, []);
    await route.abort();
  });
}

const clientRows = [
  { customer_id: "c1", email: null, full_name: "Ana Souza", has_account: false, is_lapsed: false, last_visit_at: "2026-09-28T15:00:00Z", next_visit_at: null, phone: "11988887777", visits: 5 },
  { customer_id: "c2", email: "bia@x.com", full_name: "Bia Lima", has_account: true, is_lapsed: true, last_visit_at: "2026-07-01T15:00:00Z", next_visit_at: null, phone: null, visits: 2 },
];

test("the clients tab lists clients, filters lapsed ones and searches", async ({ page }) => {
  const calls: Array<Record<string, unknown>> = [];

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_customers")) {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      calls.push(body);
      return json(route, body.only_lapsed ? clientRows.filter((r) => r.is_lapsed) : clientRows).then(() => true);
    }
  });

  await page.goto("/clients");
  await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();
  await expect(page.getByTestId("client-row-c1")).toContainText("Ana Souza");
  await expect(page.getByTestId("client-lapsed-c1")).toHaveCount(0);
  await expect(page.getByTestId("client-lapsed-c2")).toBeVisible();

  await page.getByTestId("clients-filter-lapsed").click();
  await expect(page.getByTestId("client-row-c1")).toHaveCount(0);
  await expect(page.getByTestId("client-row-c2")).toBeVisible();

  await page.getByTestId("clients-filter-all").click();
  await page.getByTestId("client-search").fill("ana");
  await expect.poll(() => calls.some((c) => c.search === "ana")).toBe(true);

  // The X appears with text, stays inside the box on a 320px phone, and clears the field.
  await page.setViewportSize({ height: 640, width: 320 });
  await expect(page.getByTestId("client-search-clear")).toBeVisible();
  const bar = await page.getByTestId("client-search-box").boundingBox();
  const clear = await page.getByTestId("client-search-clear").boundingBox();
  expect(bar!.x + bar!.width - (clear!.x + clear!.width)).toBeGreaterThanOrEqual(12);
  await page.setViewportSize({ height: 844, width: 390 });
  await page.getByTestId("client-search-clear").click();
  await expect(page.getByTestId("client-search")).toHaveValue("");
  await expect(page.getByTestId("client-search-clear")).toHaveCount(0);
});

test("a client detail shows stats, history, contact links and saves a private note", async ({ page }) => {
  let notePayload: Record<string, unknown> | null = null;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_customers")) return json(route, clientRows).then(() => true);
    if (url.pathname.endsWith("/rpc/get_my_customer")) {
      return json(route, {
        customer: { email: null, full_name: "Ana Souza", has_account: false, id: "c1", phone: "11988887777" },
        history: [{ id: "a1", service_name: "Browser Cut", starts_at: "2026-09-28T15:00:00Z", status: "completed" }],
        note: null,
        stats: { cancelled: 1, favorite_service: "Browser Cut", last_visit_at: "2026-09-28T15:00:00Z", next_visit_at: null, no_show: 0, visits: 5 },
      }).then(() => true);
    }
    if (url.pathname.endsWith("/rpc/set_my_customer_note")) {
      notePayload = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, null).then(() => true);
    }
  });

  await page.goto("/clients/c1");
  await expect(page.getByRole("heading", { name: "Ana Souza" })).toBeVisible();
  await expect(page.getByTestId("client-stat-visits")).toContainText("5");
  await expect(page.getByTestId("client-history")).toContainText("Browser Cut");
  await expect(page.getByTestId("client-whatsapp")).toHaveAttribute("href", "https://wa.me/5511988887777");

  await page.getByTestId("client-note").fill("Low fade, no clippers on the neck");
  await page.getByTestId("client-note-save").click();
  await expect(page.getByText("Note saved.")).toBeVisible();
  expect(notePayload).toEqual({ new_note: "Low fade, no clippers on the neck", target_customer_id: "c1" });
});

test("a professional books a known client again from the client screen", async ({ page }) => {
  const calls: string[] = [];
  let bookPayload: Record<string, unknown> | null = null;
  const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const appointment = {
    professional_buffer_minutes_snapshot: 0, professional_id: professionalId, professional_name: "Browser Professional", professional_service_id: "bs1", created_at: "2026-10-01T10:00:00Z",
    customer_id: "c1", customer_name: "Ana Souza", ends_at: new Date(slotStart.getTime() + 1_800_000).toISOString(), id: "appt-new", notes: null,
    occupied_until: new Date(slotStart.getTime() + 1_800_000).toISOString(), service_duration_minutes_snapshot: 30, service_id: "s1",
    service_name_snapshot: "Browser Cut", service_price_cents_snapshot: 4000, shop_id: shopId, source: "professional", starts_at: slotStart.toISOString(),
    status: "scheduled", updated_at: "2026-10-01T10:00:00Z",
  };

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    const name = url.pathname.split("/rpc/")[1];
    if (name) calls.push(name);
    if (name === "get_my_customer") {
      return json(route, {
        customer: { email: "ana@x.com", full_name: "Ana Souza", has_account: true, id: "c1", phone: "11988887777" },
        history: [], note: null,
        stats: { cancelled: 0, favorite_service: "Browser Cut", last_visit_at: null, next_visit_at: null, no_show: 0, visits: 3 },
      }).then(() => true);
    }
    if (name === "get_available_slots") {
      return json(route, [{ ends_at: appointment.ends_at, local_date: "2026-10-01", local_time: "09:30:00", starts_at: slotStart.toISOString() }]).then(() => true);
    }
    if (name === "professional_search_customers") return json(route, []).then(() => true);
    if (name === "book_appointment") {
      bookPayload = route.request().postDataJSON() as Record<string, unknown>;
      return json(route, [appointment]).then(() => true);
    }
  });

  await page.goto("/clients/c1");
  await page.getByTestId("client-book").click();
  await expect(page).toHaveURL(/\/professional-book/);

  // The customer is known: the flow starts at the service.
  await expect(page.getByTestId("professional-book-name")).toHaveCount(0);
  await page.getByTestId("option-bs1").click();
  await page.getByTestId("professional-book-continue-date").click();
  await page.getByRole("button", { name: "09:30" }).click();
  await page.getByTestId("professional-book-continue-time").click();
  await expect(page.getByTestId("professional-book-summary")).toContainText("Ana Souza");
  await page.getByTestId("professional-book-confirm").click();

  await expect(page.getByText("Appointment created.")).toBeVisible();
  expect(bookPayload).toMatchObject({ professional_service_id: "bs1", customer_id: "c1", source: "professional" });
  expect(calls).not.toContain("professional_find_or_create_customer");
});

test("the clients list loads more pages while a full page comes back", async ({ page }) => {
  const offsets: number[] = [];
  const row = (n: number) => ({
    customer_id: `p${n}`, email: null, full_name: `Client ${String(n).padStart(3, "0")}`, has_account: false, is_lapsed: false,
    last_visit_at: null, next_visit_at: null, phone: null, visits: 0,
  });

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (!url.pathname.endsWith("/rpc/list_my_customers")) return;
    const body = route.request().postDataJSON() as { page_limit: number; page_offset: number };
    offsets.push(body.page_offset);
    // 50 on the first page (full), 1 on the second (short, so the button goes away).
    const count = body.page_offset === 0 ? 50 : 1;
    await json(route, Array.from({ length: count }, (_, i) => row(body.page_offset + i + 1)));

    return true;
  });

  await page.goto("/clients");
  await expect(page.getByTestId("client-row-p50")).toBeVisible();
  await expect(page.getByTestId("client-row-p51")).toHaveCount(0);

  await page.getByTestId("clients-load-more").click();
  await expect(page.getByTestId("client-row-p51")).toBeVisible();
  await expect(page.getByTestId("clients-load-more")).toHaveCount(0);
  expect(offsets).toEqual([0, 50]);
});

test("the recent history is a fixed-height scroll area, not a long list", async ({ page }) => {
  const history = Array.from({ length: 20 }, (_, index) => ({ id: `a${index}`, service_name: `Cut ${index}`, starts_at: `2026-09-${String(10 + (index % 18)).padStart(2, "0")}T15:00:00Z`, status: "completed" }));

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/get_my_customer")) {
      return json(route, {
        customer: { email: null, full_name: "Ana Souza", has_account: false, id: "c1", phone: "11988887777" },
        history, note: null,
        stats: { cancelled: 0, favorite_service: "Cut 0", last_visit_at: null, next_visit_at: null, no_show: 0, visits: 20 },
      }).then(() => true);
    }
  });

  await page.goto("/clients/c1");
  const scroll = page.getByTestId("client-history-scroll");
  await expect(scroll).toBeVisible();
  const { client, content } = await scroll.evaluate((element) => ({ client: element.clientHeight, content: element.scrollHeight }));

  expect(client).toBeLessThanOrEqual(260);
  expect(content).toBeGreaterThan(client);
});

test("searching an unknown number prefills /clients/new with no PII in URL and Back keeps search and filter", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_customers")) {
      const body = route.request().postDataJSON() as { only_lapsed?: boolean; search?: string };
      if (body.search === "11999990001") return json(route, []).then(() => true);
      return json(route, body.only_lapsed ? clientRows.filter((r) => r.is_lapsed) : clientRows).then(() => true);
    }
    if (url.pathname.endsWith("/rpc/lookup_contact")) return json(route, { status: "none" }).then(() => true);
  });

  await page.goto("/clients");
  await page.getByTestId("clients-filter-lapsed").click();
  await page.getByTestId("client-search").fill("11999990001");
  await expect(page.getByText("No customer matches your search.")).toBeVisible();

  await page.getByTestId("fab-add").click();
  await expect(page).toHaveURL(/\/clients\/new$/);
  expect(page.url()).not.toContain("11999990001");
  await expect(page.getByTestId("client-new-phone")).toHaveValue("(11) 99999-0001");

  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();
  await expect(page).toHaveURL(/\/clients$/);
  await expect(page.getByTestId("client-search")).toHaveValue("11999990001");
  await page.getByTestId("client-search-clear").click();
  await expect(page.getByTestId("client-row-c1")).toHaveCount(0);
  await expect(page.getByTestId("client-row-c2")).toBeVisible();
});

test("saving on /clients/new replaces the form with the record, Back keeps list search and filter, and no PII goes in the URL", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_customers")) {
      const body = route.request().postDataJSON() as { only_lapsed?: boolean; search?: string };
      if (body.search === "Joana Nova" || body.search === "joana@example.com") return json(route, []).then(() => true);
      return json(route, body.only_lapsed ? clientRows.filter((r) => r.is_lapsed) : clientRows).then(() => true);
    }
    if (url.pathname.endsWith("/rpc/lookup_contact")) return json(route, { status: "none" }).then(() => true);
    if (url.pathname.endsWith("/rpc/find_customers_by_name")) return json(route, []).then(() => true);
    if (url.pathname.endsWith("/rpc/professional_find_or_create_customer")) {
      return json(route, [{ full_name: "Joana Nova", has_account: false, id: "c5" }]).then(() => true);
    }
    if (url.pathname.endsWith("/rpc/get_my_customer")) {
      return json(route, {
        customer: { email: null, full_name: "Joana Nova", has_account: false, id: "c5", phone: null },
        history: [], note: null,
        stats: { cancelled: 0, favorite_service: null, last_visit_at: null, next_visit_at: null, no_show: 0, visits: 0 },
      }).then(() => true);
    }
  });

  // Direct open starts empty.
  await page.goto("/clients/new");
  await expect(page.getByTestId("client-new-phone")).toHaveValue("");
  await expect(page.getByTestId("client-new-name")).toHaveValue("");
  await expect(page.getByTestId("client-new-email")).toHaveValue("");

  // Email never appears in URL.
  await page.goto("/clients");
  await page.getByTestId("clients-filter-lapsed").click();
  await page.getByTestId("client-search").fill("joana@example.com");
  await expect(page.getByText("No customer matches your search.")).toBeVisible();
  await page.getByTestId("fab-add").click();
  await expect(page).toHaveURL(/\/clients\/new$/);
  expect(page.url()).not.toContain("joana");
  expect(page.url()).not.toContain("@");
  await expect(page.getByTestId("client-new-email")).toHaveValue("joana@example.com");
  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();

  // Name never appears in URL; saving replaces /clients/new with /clients/c5.
  await page.getByTestId("client-search").fill("Joana Nova");
  await expect(page.getByText("No customer matches your search.")).toBeVisible();
  await page.getByTestId("fab-add").click();
  await expect(page).toHaveURL(/\/clients\/new$/);
  expect(page.url().toLowerCase()).not.toContain("joana");
  await expect(page.getByTestId("client-new-name")).toHaveValue("Joana Nova");
  await page.getByTestId("client-new-customer-continue").click();
  await expect(page).toHaveURL(/\/clients\/c5$/);
  await expect(page.getByRole("heading", { name: "Joana Nova" })).toBeVisible();

  // Back returns to the list (not the form) with search and lapsed filter kept.
  await page.goBack();
  await expect(page).toHaveURL(/\/clients$/);
  await expect(page.getByTestId("client-search")).toHaveValue("Joana Nova");
  await page.getByTestId("client-search-clear").click();
  await expect(page.getByTestId("client-row-c1")).toHaveCount(0);
  await expect(page.getByTestId("client-row-c2")).toBeVisible();
});

test("a customer who is not the professional's yet: offers to book, and Back returns to the filled form", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_customers")) return json(route, clientRows).then(() => true);
    if (url.pathname.endsWith("/rpc/lookup_contact")) return json(route, { status: "none" }).then(() => true);
    if (url.pathname.endsWith("/rpc/find_customers_by_name")) return json(route, [{ full_name: "Joana Nova", id: "c9", phone: "•••• 0001" }]).then(() => true);
    if (url.pathname.endsWith("/rpc/get_my_customer")) return route.fulfill({ body: JSON.stringify({ code: "P0007", message: "CUSTOMER_UNAVAILABLE" }), contentType: "application/json", status: 400 }).then(() => true);
  });

  await page.goto("/clients");
  await page.getByTestId("fab-add").click();
  await page.getByTestId("client-new-name").fill("Joana Nova");
  await page.getByTestId("client-new-customer-continue").click();
  await expect(page.getByTestId("duplicate-use-c9")).toHaveText("Book");
  await page.getByTestId("duplicate-use-c9").click();
  await expect(page).toHaveURL(/\/professional-book\?/);
  expect(page.url().toLowerCase()).not.toContain("joana");
  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);

  await page.locator('[data-testid="back"]:not([aria-hidden="true"] *)').click();
  await expect(page).toHaveURL(/\/clients\/new$/);
  await expect(page.getByTestId("client-new-name")).toHaveValue("Joana Nova");
});

test("a record that does not open says so at once, asking the server only once", async ({ page }) => {
  let asked = 0;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (!url.pathname.endsWith("/rpc/get_my_customer")) return;
    asked += 1;
    return route.fulfill({ body: JSON.stringify({ code: "P0007", message: "CUSTOMER_UNAVAILABLE" }), contentType: "application/json", status: 500 }).then(() => true);
  });

  await page.goto("/clients/c9");
  await expect(page.getByTestId("client-not-found")).toBeVisible();
  expect(asked).toBe(1);
});

test("somebody who became a client meanwhile is in the list on coming back to the tab", async ({ page }) => {
  let rows = clientRows.slice(0, 1);

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/list_my_customers")) return json(route, rows).then(() => true);
  });

  await page.goto("/clients");
  await expect(page.getByTestId("client-row-c1")).toBeVisible();
  await page.getByRole("tab", { name: "Agenda" }).or(page.getByRole("tab", { name: "Calendar" })).first().click();
  await expect(page).toHaveURL(/\/my-agenda/);
  rows = clientRows;
  await page.getByRole("tab", { name: "Customers" }).click();
  await expect(page.getByTestId("client-row-c2")).toBeVisible();
});

test("losing the connection does not take the screens away: the tab stays open with what it had", async ({ page }) => {
  let offline = false;

  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, async (route, url) => {
    if (offline) return route.abort().then(() => true);
    if (url.pathname.endsWith("/rpc/list_my_customers")) return json(route, clientRows).then(() => true);
  });

  await page.goto("/clients");
  await expect(page.getByTestId("client-row-c1")).toBeVisible();
  offline = true;
  // The agenda asks for the profile again, and that fails.
  await page.getByRole("tab", { name: "Agenda" }).click();
  // Several requests fail; which one first varies, but the screen shows a single card.
  const cards = page.locator('[data-testid$="-retry"]:visible');
  await expect(cards).toHaveCount(1, { timeout: 15_000 });
  await expect(page.getByTestId("agenda-day-picker")).toBeVisible();
  await expect(page.getByText("Unable to load your profile.")).toHaveCount(0);
  await page.getByRole("tab", { name: "Customers" }).click();
  await expect(page).toHaveURL(/\/clients$/);
  await expect(page.getByTestId("client-row-c1")).toBeVisible();
  await expect(page.getByTestId("clients-retry")).toBeVisible({ timeout: 15_000 });
});
