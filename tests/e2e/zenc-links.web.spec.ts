import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { appointmentRow, businessRow, json, mockCustomerRest, signInAsCustomer } from "./customer-helpers";

const ownerId = "55555555-5555-4555-8555-555555555555";
const C1 = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";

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

test("a locked item offers the business instead of changes, and can be refused after the warning", async ({ page }) => {
  let refused: unknown = null;

  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    if (url.pathname.endsWith("/appointments")) return json(route, url.searchParams.get("or") || refused ? [] : [appointmentRow({ locked_for_account: true, refusable_by_account: true, shops: businessRow({ whatsapp: "81999990000" }), source: "owner" })]), true;
    if (url.pathname.endsWith("/rpc/refuse_item")) return (refused = route.request().postDataJSON()), json(route, null), true;
    if (url.pathname.endsWith("/notifications")) return json(route, []), true;
  });

  await page.goto("/appointments");
  await page.getByTestId("appointment-card-appointment-upcoming").click();
  await expect(page.getByText("Booked by the business. To change it, talk to them.")).toBeVisible();
  await expect(page.getByTestId("shop-whatsapp")).toBeVisible();
  await expect(page.getByTestId("appointment-cancel-appointment-upcoming")).toHaveCount(0);
  await expect(page.getByTestId("appointment-reschedule-appointment-upcoming")).toHaveCount(0);
  await page.getByTestId("refuse-appointment-upcoming").click();
  await expect(page.getByTestId("confirm-dialog")).toContainText("leaves your account");
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect.poll(() => refused).toEqual({ p_appointment_id: "appointment-upcoming" });
  await expect(page.getByTestId("appointment-card-appointment-upcoming")).toHaveCount(0);
});

test("records found at sign-in are said once on the first screen", async ({ page }) => {
  let read = false;

  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    if (url.pathname.endsWith("/notifications")) return json(route, [{ appointment_id: null, created_at: "2026-12-18T10:00:00Z", id: "n1", kind: "records_found", params: {}, read_at: read ? "2026-12-18T10:01:00Z" : null, shops: null }]), true;
    if (url.pathname.endsWith("/rpc/mark_notifications_read")) return (read = true), json(route, 1), true;
    if (url.pathname.endsWith("/appointments")) return json(route, []), true;
  });

  await page.goto("/home");
  await expect(page.getByTestId("confirm-dialog")).toContainText("We found appointments for you");
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page).toHaveURL(/\/appointments/);
  await page.goto("/home");
  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
});

test("the owner sees who booked and what was not recognised", async ({ page }) => {
  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: "11111111-1111-4111-8111-111111111111" }]);
    if (path.endsWith("/rpc/staff_link_marks")) return json(route, [{ account_name: "Marina A.", appointment_id: null, customer_id: C1, refused_by: null }, { account_name: null, appointment_id: null, customer_id: C1, refused_by: "phone" }]);
    if (path.endsWith("/customers")) return json(route, [{ active: true, archived_at: null, confirmed_at: null, email: null, full_name: "Maria da loja", id: C1, phone: "81999991234", shop_id: "11111111-1111-4111-8111-111111111111", user_id: "66666666-6666-4666-8666-666666666666" }]);
    await json(route, []);
  });

  await page.goto(`/customer-form?id=${C1}`);
  await expect(page.getByTestId("link-mark")).toContainText("Zenc account: Marina A.");
  await expect(page.getByTestId("link-warning")).toContainText("Phone not recognised by the customer");
  await expect(page.getByTestId("customer-name")).toHaveValue("Maria da loja");
  await expect(page.getByTestId("customer-name")).toBeEditable();
});

test("a number the customer did not recognise stands out on the agenda, the pop-up and the record, which says what to do", async ({ page }) => {
  const start = new Date();
  const row = (id: string, name: string) => ({ ...appointmentRow({ customer_id: C1, id, starts_at: start.toISOString() }), customer_name: name, customer_phone: "81999991234", professional_name: "Bruno" });

  await page.setViewportSize({ height: 844, width: 390 });
  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json(route, [{ id: "11111111-1111-4111-8111-111111111111" }]);
    if (path.endsWith("/rpc/list_owner_agenda")) return json(route, [row("marked", "Maria da loja"), row("plain", "Joana Lima")]);
    if (path.endsWith("/rpc/staff_link_marks")) return json(route, [{ account_name: null, appointment_id: "marked", customer_id: C1, refused_by: "phone" }, { account_name: null, appointment_id: null, customer_id: C1, refused_by: "phone" }, { account_name: "Marina A.", appointment_id: "plain", customer_id: C1, refused_by: null }]);
    if (path.endsWith("/customers")) return json(route, [{ active: true, archived_at: null, confirmed_at: null, email: null, full_name: "Maria da loja", id: C1, phone: "81999991234", shop_id: "11111111-1111-4111-8111-111111111111", user_id: null }]);
    await json(route, []);
  });
  const paint = (testId: string) => page.getByTestId(testId).evaluate((node) => {
    const text = node.querySelector("[dir]") as HTMLElement;

    return { background: getComputedStyle(node).backgroundColor, border: getComputedStyle(node).borderTopColor, color: getComputedStyle(text).color, icon: node.querySelectorAll("svg").length, font: getComputedStyle(text).fontFamily };
  });

  await page.goto("/agenda");
  const mark = page.getByTestId("owner-refused-marked");

  await expect(mark).toContainText("Phone not recognised by the customer");
  await expect(page.getByTestId("owner-refused-plain")).toHaveCount(0);
  expect(await paint("owner-refused-marked")).toEqual({ background: "rgba(232, 169, 59, 0.3)", border: "rgb(201, 138, 31)", color: "rgb(23, 20, 18)", icon: 1, font: "Inter_600SemiBold" });
  // Who booked is information, not a problem: it stays plain text.
  expect(await page.getByTestId("owner-link-mark-plain").evaluate((node) => getComputedStyle(node).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  await page.screenshot({ path: "test-results/refused-agenda.png" });

  await page.getByTestId("owner-appointment-card-marked").click();
  await expect(page.getByTestId("owner-sheet-refused")).toContainText("Phone not recognised by the customer");
  await page.waitForTimeout(600); // the pop-up fades in
  await page.screenshot({ path: "test-results/refused-sheet.png" });

  await page.goto(`/customer-form?id=${C1}`);
  await expect(page.getByTestId("link-warning")).toContainText("Phone not recognised by the customer");
  await page.screenshot({ path: "test-results/refused-record.png" });
  await page.getByTestId("link-warning-action").click();
  await expect(page.getByTestId("customer-phone")).toBeFocused();
});
