import { readFile } from "node:fs/promises";

import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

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

const report = {
  professionals: [
    { professional_id: "b1", professional_share_cents: 4400, compensation_type: "commission", completed: 3, gross_cents: 11000, name: "Ana Professional", rent_estimate_cents: 0 },
    { professional_id: "b2", professional_share_cents: 5000, compensation_type: "chair_rental", completed: 1, gross_cents: 5000, name: "Bruno Chair", rent_estimate_cents: 7000 },
  ],
  days: [{ cancelled: 1, completed: 4, date: new Date().toISOString().slice(0, 10), gross_cents: 16000, no_show: 0, plan_cents: 4000, plan_completed: 1, single_cents: 12000, single_completed: 3, upcoming: 0 }],
  services: [{ completed: 3, gross_cents: 11000, name: "Browser Cut", service_id: "s1" }, { completed: 1, gross_cents: 5000, name: "Pro Cut", service_id: "s2" }],
};

async function mockOwnerRest(page: Page, requests: Array<Record<string, unknown>> = []) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status: 200 });

    if (path.endsWith("/rpc/get_current_profile")) return json([{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/rpc/get_shop_report")) {
      requests.push(route.request().postDataJSON() as Record<string, unknown>);
      return json(report);
    }
    if (path.endsWith("/rpc/list_rent_payments")) return json([]);
    if (path.endsWith("/rpc/list_professional_payouts") || path.endsWith("/rpc/get_payout_overview")) return json([]);
    await route.abort();
  });
}

test("the owner reaches Revenue from the tab bar and sees totals, charts and the professional table", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page);

  await page.goto("/");
  await page.getByTestId("tab-revenue").click();
  await expect(page).toHaveURL(/\/revenue/);

  await expect(page.getByTestId("stat-revenue")).toContainText("R$ 160,00");
  // 16000 - (4400 + 5000) + 0 paid = 6600 (the fixture has no rent payments)
  await expect(page.getByTestId("stat-shop-income")).toContainText("R$ 66,00");
  await expect(page.getByTestId("stat-completed")).toContainText("4");
  await expect(page.getByTestId("chart-revenue")).toBeVisible();
  await expect(page.getByTestId("donut-professionals")).toContainText("Ana Professional");
  await expect(page.getByTestId("donut-services")).toContainText("Browser Cut");
  await expect(page.getByTestId("donut-outcome")).toContainText("Cancelled");
  await expect(page.getByTestId("professional-row-b2")).toContainText("Bruno Chair");
  await expect(page.getByTestId("professional-row-b2")).toContainText("R$ 70,00");
  await expect(page.getByTestId("rent-hint-b2-info")).toBeVisible();
});

test("switching the period requests a new range", async ({ page }) => {
  const requests: Array<Record<string, unknown>> = [];

  await signInAsOwner(page);
  await mockOwnerRest(page, requests);

  await page.goto("/revenue");
  await expect(page.getByTestId("stat-revenue")).toBeVisible();
  const before = requests.length;
  await page.getByTestId("revenue-period-quarter").click();
  await expect.poll(() => requests.length > before).toBe(true);
});

test("the owner records and removes a chair rent payment", async ({ page }) => {
  const payments: Array<Record<string, unknown>> = [];
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status: 200 });
    const paid = payments.reduce((sum, p) => sum + (p.amount_cents as number), 0);

    if (path.endsWith("/rpc/get_current_profile")) return json([{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/rpc/get_shop_report")) {
      return json({ ...report, professionals: report.professionals.map((b) => (b.professional_id === "b2" ? { ...b, rent_paid_cents: paid } : { ...b, rent_paid_cents: 0 })) });
    }
    if (path.endsWith("/rpc/list_rent_payments")) return json(payments);
    if (path.endsWith("/rpc/list_professional_payouts") || path.endsWith("/rpc/get_payout_overview")) return json([]);
    if (path.endsWith("/rpc/record_rent_payment")) {
      calls.record = route.request().postDataJSON();
      const body = calls.record as { payment_amount_cents: number; payment_paid_on: string };
      payments.push({ amount_cents: body.payment_amount_cents, professional_id: "b2", professional_name: "Bruno Chair", id: "pay-1", note: null, paid_on: body.payment_paid_on });

      return json({ amount_cents: body.payment_amount_cents, professional_id: "b2", id: "pay-1", note: null, paid_on: body.payment_paid_on });
    }
    if (path.endsWith("/rpc/delete_rent_payment")) {
      calls.remove = route.request().postDataJSON();
      payments.length = 0;

      return json(null);
    }
    await route.abort();
  });

  await page.goto("/revenue");
  await page.getByTestId("rent-pay-b2").click();
  // Prefilled with what is still owed: the 70,00 estimate minus nothing paid yet.
  await expect(page.getByTestId("rent-amount")).toHaveValue("R$ 70,00");
  await page.getByTestId("rent-amount").fill("50,00");
  await page.getByTestId("rent-pay-save").click();

  await expect(page.getByTestId("rent-payment-pay-1")).toContainText("R$ 50,00");
  await expect(page.getByTestId("professional-row-b2")).toContainText("R$ 50,00");
  expect(calls.record).toEqual({ payment_amount_cents: 5000, payment_note: null, payment_paid_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), target_professional_id: "b2" });

  await page.getByTestId("rent-remove-pay-1").click();
  expect(calls.remove).toBeUndefined();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByTestId("rent-payment-pay-1")).toHaveCount(0);
  expect(calls.remove).toEqual({ payment_id: "pay-1" });
});

test("an invalid amount is rejected before calling the database", async ({ page }) => {
  const calls: string[] = [];

  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status: 200 });

    if (path.endsWith("/rpc/get_current_profile")) return json([{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/rpc/get_shop_report")) return json(report);
    if (path.endsWith("/rpc/list_rent_payments")) return json([]);
    if (path.endsWith("/rpc/list_professional_payouts") || path.endsWith("/rpc/get_payout_overview")) return json([]);
    if (path.endsWith("/rpc/record_rent_payment")) calls.push("record");
    await route.abort();
  });

  await page.goto("/revenue");
  await page.getByTestId("rent-pay-b2").click();
  await page.getByTestId("rent-amount").fill("abc");
  await page.getByTestId("rent-pay-save").click();

  await expect(page.getByText("Enter a valid amount.")).toBeVisible();
  expect(calls).toEqual([]);
});

test("the owner exports the revenue report as a CSV file", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page);

  await page.goto("/revenue");
  await expect(page.getByTestId("stat-revenue")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByTestId("report-export").click();
  const file = await download;
  const content = (await readFile((await file.path())!, "utf8")).replace("\uFEFF", "");

  expect(file.suggestedFilename()).toMatch(/^revenue-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/);
  expect(content).toContain("Professional;Completed;Revenue;Professional share;Rent (estimate);Rent paid");
  expect(content).toContain("Bruno Chair;1;50,00;50,00;70,00;0,00");
  expect(content).toContain("Browser Cut;3;110,00");
});

test("each professional and service shows the change versus the previous period", async ({ page }) => {
  // Same clock the app uses for "today" (shop time), so the mock can tell the current period from the previous one.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status: 200 });

    if (path.endsWith("/rpc/get_current_profile")) return json([{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/rpc/get_shop_report")) {
      const { period_end: end } = route.request().postDataJSON() as { period_end: string };
      if (end === today) return json(report);
      // Previous period: Ana earned half as much; the service was not sold at all; Bruno did not exist yet.
      return json({
        professionals: [{ ...report.professionals[0], gross_cents: 5500 }],
        days: report.days,
        services: [{ completed: 1, gross_cents: 5500, name: "Browser Cut", service_id: "s1" }],
      });
    }
    if (path.endsWith("/rpc/list_rent_payments")) return json([]);
    if (path.endsWith("/rpc/list_professional_payouts") || path.endsWith("/rpc/get_payout_overview")) return json([]);
    await route.abort();
  });

  await page.goto("/revenue");
  // 11000 vs 5500 = +100%; Bruno has no previous row, so there is nothing to compare.
  await expect(page.getByTestId("professional-delta-b1")).toContainText("+100%");
  await expect(page.getByTestId("professional-delta-b2")).toContainText("No previous data");

  await page.getByTestId("section-services-toggle").click();
  await expect(page.getByTestId("section-services")).toContainText("+100%");
});

const overviewRow = (patch: Record<string, unknown>) => ({
  balance_cents: 0, professional_id: "b1", professional_name: "Ana Professional", current_open_cents: 0, earned_cents: 0, last_due_date: null, next_due_date: null,
  paid_cents: 0, payout_day_1: 5, payout_day_2: null, payout_schedule: "weekly", period_start: "2026-10-30", prior_open_cents: 0, status: "ok", tracking_start: "2026-10-01", ...patch,
});

async function mockRevenueWithPayouts(page: Page, payouts: unknown[], overview: unknown[]) {
  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status: 200 });

    if (path.endsWith("/rpc/get_current_profile")) return json([{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/rpc/get_shop_report")) return json(report);
    if (path.endsWith("/rpc/list_rent_payments")) return json([]);
    if (path.endsWith("/rpc/list_professional_payouts")) return json(payouts);
    if (path.endsWith("/rpc/get_payout_overview")) return json(overview);
    await route.abort();
  });
}

test("a professional with an unpaid previous period shows the total, the leftover and the current period, linked to Repasses", async ({ page }) => {
  await mockRevenueWithPayouts(
    page,
    [{ amount_cents: 3000, professional_id: "b1", professional_name: "Ana Professional", id: "p1", note: null, paid_on: "2026-10-20" }, { amount_cents: 1000, professional_id: "b1", professional_name: "Ana Professional", id: "p2", note: null, paid_on: "2026-10-25" }],
    [overviewRow({ balance_cents: 7000, current_open_cents: 5000, next_due_date: "2026-11-06", prior_open_cents: 2000 })],
  );

  await page.goto("/revenue");
  const ana = page.getByTestId("professional-row-b1");

  await expect(ana).toContainText("Professional share");
  await expect(page.getByTestId("revenue-payouts-paid-b1")).toContainText("R$ 40,00");
  await expect(page.getByTestId("revenue-period-b1-total")).toContainText("R$ 70,00");
  await expect(page.getByTestId("revenue-period-b1-prior")).toContainText("R$ 20,00");
  await expect(ana).toContainText("Left from the previous period");
  await expect(page.getByTestId("revenue-period-b1-current")).toContainText("R$ 50,00");
  await expect(ana).toContainText("Current period · until 05/11");
  await expect(ana).not.toContainText("Counting since");
  // Chair-rental professionals are paid by the professional, so they get no payout lines.
  await expect(page.getByTestId("revenue-payouts-paid-b2")).toHaveCount(0);

  await page.getByTestId("revenue-payouts-link-b1").click();
  await expect(page).toHaveURL(/\/payouts/);
});

test("with nothing left from before, only the current period shows", async ({ page }) => {
  await mockRevenueWithPayouts(page, [], [overviewRow({ balance_cents: 4400, current_open_cents: 4400, next_due_date: "2026-11-06" })]);

  await page.goto("/revenue");
  await expect(page.getByTestId("revenue-period-b1-current")).toContainText("R$ 44,00");
  await expect(page.getByTestId("revenue-period-b1-prior")).toHaveCount(0);
  await expect(page.getByTestId("revenue-period-b1-total")).toHaveCount(0);
});

test("an overpaid balance stays inside the card", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await mockRevenueWithPayouts(page, [{ amount_cents: 2500, professional_id: "b1", professional_name: "Ana Professional", id: "p1", note: null, paid_on: "2026-10-27" }], [overviewRow({ balance_cents: -2500, current_open_cents: -2500, paid_cents: 2500, tracking_start: "2026-10-27" })]);

  await page.goto("/revenue");
  const card = page.getByTestId("professional-row-b1");
  const overpaid = page.getByTestId("revenue-period-b1-overpaid");

  await expect(overpaid).toContainText("R$ 25,00");
  await expect(card).toContainText("Overpaid");
  const box = (await overpaid.boundingBox())!;
  const cardBox = (await card.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
});

test("packages paid in the period show in the breakdown card, in the revenue and in the CSV, not as a tile nor a services slice", async ({ page }) => {
  const paidOn = new Date().toISOString().slice(0, 10);
  const withPackages = { ...report, packages: { count: 1, items: [{ customer_name: "Ana Customer", id: "cp1", name: "Pacote Noiva", paid_on: paidOn, price_cents: 20000 }], paid_cents: 20000 } };

  await signInAsOwner(page);
  await mockOwnerRest(page);
  await page.route("**/rest/v1/rpc/get_shop_report", (route) => route.fulfill({ body: JSON.stringify(withPackages), contentType: "application/json", status: 200 }));

  await page.goto("/revenue");
  await expect(page.getByTestId("breakdown-row-packages")).toContainText("R$ 200,00");
  await expect(page.getByTestId("breakdown-row-packages")).toContainText("1 paid");
  await expect(page.getByTestId("stat-packages")).toHaveCount(0);
  // 16000 of services + 20000 of packages; the shop keeps all of it minus the professionals' shares (9400)
  await expect(page.getByTestId("stat-revenue")).toContainText("R$ 360,00");
  await expect(page.getByTestId("stat-shop-income")).toContainText("R$ 266,00");
  await expect(page.getByTestId("donut-services")).not.toContainText("Packages");

  const download = page.waitForEvent("download");
  await page.getByTestId("report-export").click();
  const content = (await readFile((await (await download).path())!, "utf8")).replace("﻿", "");

  expect(content).toContain("Package;Customer;Paid on;Revenue");
  expect(content).toContain(`Pacote Noiva;Ana Customer;${paidOn};200,00`);
});

test("the breakdown card, the average ticket and the change against the previous period are on screen, and the CSV starts with them", async ({ page }) => {
  const paidOn = new Date().toISOString().slice(0, 10);
  const current = { ...report, professionals: [{ ...report.professionals[0], package_share_cents: 1500 }, report.professionals[1]], packages: { count: 1, items: [{ customer_name: "Ana Customer", id: "cp1", name: "Pacote Noiva", paid_on: paidOn, price_cents: 20000 }], paid_cents: 20000 } };
  const previous = { ...report, days: [{ ...report.days[0], gross_cents: 8000, plan_cents: 0, plan_completed: 0, single_cents: 8000, single_completed: 2 }], packages: { count: 0, items: [], paid_cents: 0 } };

  await signInAsOwner(page);
  await mockOwnerRest(page);
  // The current period ends today; the previous one ended days ago.
  await page.route("**/rest/v1/rpc/get_shop_report", (route) => {
    const body = route.request().postDataJSON() as { period_end: string };
    const isCurrent = Date.parse(body.period_end) > Date.now() - 3 * 86_400_000;

    return route.fulfill({ body: JSON.stringify(isCurrent ? current : previous), contentType: "application/json", status: 200 });
  });

  await page.goto("/revenue");
  // The week: its previous period ended a week ago, whatever day of the month it is (the month can be a single day long).
  await page.getByTestId("revenue-period-week").click();
  const card = page.getByTestId("breakdown-card");

  await expect(card).toBeVisible();
  await expect(page.getByTestId("breakdown-row-single")).toContainText("R$ 120,00");
  await expect(page.getByTestId("breakdown-row-single")).toContainText("33%");
  await expect(page.getByTestId("breakdown-row-single")).toContainText("↑ 50%");
  await expect(page.getByTestId("breakdown-row-plan")).toContainText("R$ 40,00");
  await expect(page.getByTestId("breakdown-row-plan")).toContainText("—");
  await expect(page.getByTestId("breakdown-row-packages")).toContainText("R$ 200,00");
  // 12000 + 4000 + 20000 over 3 single + 1 plan visit + 1 package = R$ 72,00
  await expect(page.getByTestId("stat-average-ticket")).toContainText("R$ 72,00");
  await expect(page.getByTestId("stat-average-ticket")).toContainText("per sale");
  await expect(page.getByTestId("stat-shop-income")).toContainText("after payouts");
  await page.getByTestId("ticket-hint-info").click();
  await expect(page.getByTestId("ticket-hint-popup")).toContainText("Revenue ÷ appointments and packages sold.");
  await page.getByTestId("ticket-hint-popup-close").click();
  // The chair rent estimate is explained by an (i) next to its label, not by a note on the page.
  await expect(page.getByText("Chair rent is estimated")).toHaveCount(0);
  await page.getByTestId("rent-hint-b2-info").click();
  await expect(page.getByTestId("rent-hint-b2-popup")).toContainText("Estimate: weekly × days ÷ 7, monthly × days ÷ 30. Only rent recorded as paid counts in revenue.");
  await page.getByTestId("rent-hint-b2-popup-close").click();
  await expect(page.getByTestId("stat-revenue")).toContainText("R$ 360,00");
  await expect(page.getByTestId("stat-revenue")).toContainText("+350%");
  await expect(page.getByTestId("package-share-caption")).toHaveText("− R$ 15,00 package payouts");
  await page.getByTestId("package-share-hint-info").click();
  await expect(page.getByTestId("package-share-hint-popup")).toContainText("Commission for package visits in this period. The package's value counts as revenue on the day it was paid.");
  await page.getByTestId("package-share-hint-popup-close").click();
  await expect(page.getByTestId("package-share-hint-popup")).toHaveCount(0);
  await page.getByTestId("package-share-hint-info").click();
  await page.mouse.click(5, 5);
  await expect(page.getByTestId("package-share-hint-popup")).toHaveCount(0);

  const download = page.waitForEvent("download");
  await page.getByTestId("report-export").click();
  const lines = (await readFile((await (await download).path())!, "utf8")).replace("\uFEFF", "").split(/\r?\n/);

  expect(lines.slice(0, 5)).toEqual(["Single services;120,00", "Plans;40,00", "Packages;200,00", "Total revenue;360,00", "Average ticket;72,00"]);
});

test("an empty period still shows the card with nothing sold and the ticket as a dash", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page);
  await page.route("**/rest/v1/rpc/get_shop_report", (route) => route.fulfill({ body: JSON.stringify({ days: [], professionals: [], services: [], packages: { count: 0, items: [], paid_cents: 0 } }), contentType: "application/json", status: 200 }));

  await page.goto("/revenue");
  await expect(page.getByTestId("breakdown-card")).toContainText("No sales in this period");
  await expect(page.getByTestId("breakdown-row-single")).toContainText("R$ 0,00");
  await expect(page.getByTestId("stat-average-ticket")).toContainText("—");
});

test("on a narrow phone the info hints sit in the top-right corner of their tile or card and never under the title", async ({ page }) => {
  const paidOn = new Date().toISOString().slice(0, 10);
  const current = { ...report, professionals: [{ ...report.professionals[0], package_share_cents: 1500 }, report.professionals[1]], packages: { count: 1, items: [{ customer_name: "Ana Customer", id: "cp1", name: "Pacote Noiva", paid_on: paidOn, price_cents: 20000 }], paid_cents: 20000 } };

  await page.setViewportSize({ height: 800, width: 360 });
  await signInAsOwner(page);
  await mockOwnerRest(page);
  await page.route("**/rest/v1/rpc/get_shop_report", (route) => route.fulfill({ body: JSON.stringify(current), contentType: "application/json", status: 200 }));
  await page.goto("/revenue");

  for (const [container, hint, title] of [["stat-average-ticket", "ticket-hint-info", "Average ticket"], ["stat-shop-income", "package-share-hint-info", "Business income"], ["professional-row-b2", "rent-hint-b2-info", "Bruno Chair"]] as const) {
    const box = (await page.getByTestId(container).boundingBox())!;
    const icon = (await page.getByTestId(hint).boundingBox())!;
    // The right edge of the title's glyphs (the element's own box includes its padding).
    const textRight = await page.getByTestId(container).getByText(title, { exact: false }).first().evaluate((element) => {
      const range = document.createRange();

      range.selectNodeContents(element);

      return range.getBoundingClientRect().right;
    });

    expect(icon.x + icon.width).toBeLessThanOrEqual(box.x + box.width);
    expect(icon.y).toBeGreaterThanOrEqual(box.y);
    expect(box.x + box.width - (icon.x + icon.width)).toBeLessThanOrEqual(16);
    expect(icon.y - box.y).toBeLessThanOrEqual(16);
    expect(textRight).toBeLessThanOrEqual(icon.x + 1);
  }
});


test("a salary paid in Payouts becomes a cost in Revenue", async ({ page }) => {
  let paid = 0;

  await signInAsOwner(page);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ body: JSON.stringify(body), contentType: "application/json", status: 200 });

    if (path.endsWith("/rpc/get_current_profile")) return json([{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/rpc/get_shop_report")) {
      return json({ ...report, professionals: [{ ...report.professionals[0], compensation_type: "salary", professional_share_cents: 1000, salary_paid_cents: paid }] });
    }
    if (path.endsWith("/rpc/list_rent_payments") || path.endsWith("/rpc/list_professional_payouts")) return json([]);
    if (path.endsWith("/rpc/get_payout_overview")) {
      return json([{ balance_cents: 5000 - paid, professional_id: "b1", professional_name: "Ana Professional", current_open_cents: 5000 - paid, earned_cents: 5000, last_due_date: "2026-11-05", next_due_date: "2026-12-05", paid_cents: paid, payout_day_1: 5, payout_day_2: null, payout_schedule: "monthly", period_start: "2026-11-05", prior_open_cents: 0, status: "pending", tracking_start: "2026-10-01" }]);
    }
    if (path.endsWith("/rpc/record_professional_payout")) {
      paid = 5000;
      return json({ amount_cents: 5000, id: "p1", note: null, paid_on: "2026-11-05", professional_id: "b1", salary_cents: 5000 });
    }
    await route.abort();
  });

  await page.goto("/revenue");
  await expect(page.getByTestId("revenue-salary-paid-b1")).toContainText("R$ 0,00");
  // 16000 gross - 1000 commission = 15000 before the salary is paid.
  await expect(page.getByTestId("stat-shop-income")).toContainText("R$ 150,00");

  await page.getByTestId("revenue-payouts-link-b1").click();
  await page.getByTestId("payout-pay-b1").click();
  await page.getByTestId("payout-submit").click();
  await expect(page.getByTestId("payout-sheet")).toHaveCount(0);
  await page.goBack();

  await expect(page.getByTestId("revenue-salary-paid-b1")).toContainText("R$ 50,00");
  await expect(page.getByTestId("stat-shop-income")).toContainText("R$ 100,00");
});
