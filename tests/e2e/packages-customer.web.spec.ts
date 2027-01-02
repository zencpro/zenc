import type { Page } from "@playwright/test";

import { json, mockCustomerRest, professionalId, signInAsCustomer } from "./customer-helpers";
import { expect, test } from "./fixtures";

const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const S2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const PK1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const CP1 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const slotStart = new Date(Date.now() + 3 * 60 * 60 * 1000);

const catalogue = [{
  active: true, description: "Dia da noiva", id: PK1, name: "Pacote Noiva", normal_cents: 11000, price_cents: 9000, validity_days: 30,
  items: [{ price_cents: 5000, quantity: 1, service_id: S1, service_name: "Browser Cut" }, { price_cents: 3000, quantity: 2, service_id: S2, service_name: "Beard" }],
}];
const structure = [
  { id: "bs1", professional_id: professionalId, professionals: { active: true, archived_at: null, name: "Browser Professional" }, service_id: S1, services: { active: true, name: "Browser Cut" } },
  { id: "bs2", professional_id: professionalId, professionals: { active: true, archived_at: null, name: "Browser Professional" }, service_id: S2, services: { active: true, name: "Beard" } },
];

type State = { books: unknown[]; bookError: { code: string; message: string } | null; mine: Array<Record<string, unknown>>; requestError: { code: string; message: string } | null; requests: unknown[] };

const mineRow = (status: "active" | "pending") => ({
  activated_at: status === "active" ? "2026-12-01T10:00:00Z" : null, customer_id: "c1", customer_name: "Browser Customer", expires_on: status === "active" ? "2099-02-15" : null, id: CP1,
  items: [
    { booked: 1, completed: 0, item_id: "i1", quantity: 1, remaining: 0, service_id: S1, service_name: "Browser Cut" },
    { booked: 0, completed: 0, item_id: "i2", quantity: 2, remaining: 2, service_id: S2, service_name: "Beard" },
  ],
  name: "Pacote Noiva", no_show_count: 0, package_id: PK1, paid_at: null, price_cents: 9000, remaining_total: 2, status, total_units: 3,
});

// Fulfil the route and tell mockCustomerRest it was handled.
const reply = async (done: Promise<unknown>) => {
  await done;

  return true;
};

async function mock(page: Page, state: State) {
  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    const path = url.pathname;

    if (path.endsWith("/rpc/list_active_packages")) return reply(json(route, catalogue));
    if (path.endsWith("/rpc/list_customer_packages")) return reply(json(route, state.mine));
    if (path.endsWith("/rpc/get_customer_package")) {
      return reply(json(route, { ...state.mine[0], appointments: [{ id: "a1", price_cents: 4546, professional_id: professionalId, professional_name: "Browser Professional", service_id: S1, service_name: "Browser Cut", starts_at: slotStart.toISOString(), status: "confirmed" }], validity_days: 30 }));
    }
    if (path.endsWith("/professional_services")) return reply(json(route, structure));
    if (path.endsWith("/rpc/get_available_slots")) {
      return reply(json(route, [{ ends_at: new Date(slotStart.getTime() + 30 * 60 * 1000).toISOString(), local_date: "2026-12-04", local_time: "10:30:00", starts_at: slotStart.toISOString() }]));
    }
    if (path.endsWith("/rpc/list_unavailable_dates")) return reply(json(route, []));
    if (path.endsWith("/rpc/request_package")) {
      state.requests.push(route.request().postDataJSON());
      if (state.requestError) return reply(json(route, state.requestError, 400));
      state.mine = [mineRow("pending")];

      return reply(json(route, [mineRow("pending")]));
    }
    if (path.endsWith("/rpc/book_package_item")) {
      state.books.push(route.request().postDataJSON());
      if (state.bookError) return reply(json(route, state.bookError, 400));

      return reply(json(route, [{ id: "appt-new" }]));
    }
    if (path.endsWith("/rpc/list_my_appointments")) return reply(json(route, []));
    if (path.endsWith("/appointments")) return reply(json(route, []));
  });
}

const newState = (over: Partial<State> = {}): State => ({ bookError: null, books: [], mine: [], requestError: null, requests: [], ...over });

async function chooseSlot(page: Page, prefix: string) {
  await page.getByTestId(`${prefix}-continue-date`).click();
  await page.getByRole("button", { name: "10:30" }).click();
  await page.getByTestId(`${prefix}-continue-time`).click();
}

test("a customer requests a package from Profile > Packages and it waits for the business; once active Home shows its card and the next item can be booked", async ({ page }) => {
  const state = newState();

  await mock(page, state);
  await page.goto("/profile");
  await page.getByTestId("menu-packages").click();
  await expect(page).toHaveURL(/\/me\/packages/);

  const card = page.getByTestId(`package-${PK1}`);

  await expect(card).toContainText("Pacote Noiva");
  await expect(card).toContainText("1× Browser Cut");
  await expect(card).toContainText("2× Beard");
  await expect(card).toContainText("R$ 90,00");
  await expect(page.getByText("You have no packages yet.")).toBeVisible();

  await page.getByTestId(`package-request-${PK1}`).click();
  await expect(page).toHaveURL(/\/me\/package-request/);
  await page.getByTestId(`option-${S1}`).click();
  await page.getByTestId("option-bs1").click();
  await chooseSlot(page, "package-request");
  await expect(page.getByRole("heading", { name: "Review and request" })).toBeVisible();
  await expect(page.getByTestId("package-request-summary")).toContainText("Pacote Noiva");
  await expect(page.getByTestId("package-request-summary")).toContainText("R$ 90,00");
  await expect(page.getByTestId("package-request-review-note")).toHaveText("The business confirms the package and the first service.");
  await page.getByTestId("package-request-confirm").click();

  await expect(page).toHaveURL(/\/me\/packages/);
  expect(state.requests).toEqual([{ target_notes: null, target_package_id: PK1, target_professional_service_id: "bs1", target_starts_at: slotStart.toISOString() }]);
  await expect(page.getByTestId(`sold-status-${CP1}`).first()).toHaveText("Awaiting confirmation");
  await expect(page.getByTestId(`sold-paid-${CP1}`)).toHaveCount(0);

  // the business confirms: the package is active
  state.mine = [mineRow("active")];
  await page.goto("/home");
  const home = page.getByTestId(`home-package-${CP1}`);

  await expect(home).toContainText("Pacote Noiva · 2 services left · valid until");
  await home.click();
  await expect(page).toHaveURL(/\/me\/package\?id=/);
  await expect(page.getByTestId("detail-status")).toHaveText("Active");
  await expect(page.getByTestId("detail-paid")).toHaveCount(0);
  await expect(page.getByTestId(`package-book-item-${S1}`)).toHaveCount(0);

  await page.getByTestId(`package-book-item-${S2}`).click();
  await expect(page).toHaveURL(/\/me\/package-book/);
  // the service is already decided: it starts at the professional
  await page.getByTestId("option-bs2").click();
  await chooseSlot(page, "package-book");
  await expect(page.getByRole("heading", { name: "Review and book" })).toBeVisible();
  await expect(page.getByTestId("package-book-summary")).not.toContainText("Customer");
  await page.getByTestId("package-book-confirm").click();

  await expect(page).toHaveURL(/\/me\/package\?id=/);
  expect(state.books).toEqual([{ p_as_customer: true, target_customer_package_id: CP1, target_notes: null, target_professional_service_id: "bs2", target_starts_at: slotStart.toISOString() }]);
});

test("a package past its validity shows the expiry message and goes back to the times", async ({ page }) => {
  const state = newState({ bookError: { code: "P0050", message: "PACKAGE_EXPIRED" }, mine: [mineRow("active")] });

  await mock(page, state);
  await page.goto(`/me/package?id=${CP1}`);
  await page.getByTestId(`package-book-item-${S2}`).click();
  await page.getByTestId("option-bs2").click();
  await chooseSlot(page, "package-book");
  await page.getByTestId("package-book-confirm").click();

  await expect(page.getByText("The package is not valid for that date.")).toBeVisible();
  await expect(page).toHaveURL(/\/me\/package-book/);
  await expect(page.getByTestId("package-book-continue-time")).toBeVisible();
});

test("requesting a package that is already waiting for confirmation explains it", async ({ page }) => {
  const state = newState({ requestError: { code: "P0052", message: "PACKAGE_REQUEST_DUPLICATE" } });

  await mock(page, state);
  await page.goto(`/me/package-request?packageId=${PK1}`);
  await page.getByTestId(`option-${S2}`).click();
  await page.getByTestId("option-bs2").click();
  await chooseSlot(page, "package-request");
  await page.getByTestId("package-request-confirm").click();

  await expect(page.getByText("You already requested this package and are waiting for the business to confirm it.")).toBeVisible();
  await expect(page).toHaveURL(/\/me\/package-request/);
});

test("a pending package offers no 'Book' button", async ({ page }) => {
  const state = newState({ mine: [mineRow("pending")] });

  await mock(page, state);
  await page.goto(`/me/package?id=${CP1}`);
  await expect(page.getByTestId("detail-status")).toHaveText("Awaiting confirmation");
  await expect(page.getByTestId(`package-book-item-${S2}`)).toHaveCount(0);
});
