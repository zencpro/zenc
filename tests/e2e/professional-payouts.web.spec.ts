import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { professionalId, json, shopId } from "./customer-helpers";

const professionalUserId = "66666666-6666-4666-8666-666666666666";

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

const profile = { avatar_url: null, bio: null, chair_rental_amount_cents: null, chair_rental_frequency: null, commission_percent: "40.00", compensation_type: "commission", id: professionalId, name: "Browser Professional", shop_id: shopId };
const summary = {
  balance_cents: 7000, day_1: 1, day_2: null, next_due_date: "2026-11-02", past_unmarked_count: 3,
  payouts: [{ amount_cents: 3000, id: "p1", note: null, paid_on: "2026-10-20" }], schedule: "weekly", tracking_start: "2026-10-01",
};

async function mockProfessionalRest(page: Page, payoutSummary: unknown) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Browser Professional", role: "professional", user_id: professionalUserId }]);
    if (path.endsWith("/rpc/get_my_professional_profile")) return json(route, [profile]);
    if (path.endsWith("/rpc/get_my_payout_summary")) return json(route, payoutSummary);
    await route.abort();
  });
}

test("the professional sees what is left to receive, the next date and the payouts received", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, summary);
  await page.goto("/my-profile/compensation");

  await expect(page.getByTestId("my-payout-balance")).toContainText("R$ 70,00");
  await expect(page.getByTestId("my-payout-next")).toContainText("02/11");
  await expect(page.getByTestId("my-payout-unmarked")).toContainText("3");
  await expect(page.getByTestId("my-payout-row-p1")).toContainText("R$ 30,00");
});

test("a chair-rental professional sees no payout section", async ({ page }) => {
  await signIn(page, professionalUserId);
  await mockProfessionalRest(page, null);
  await page.goto("/my-profile/compensation");

  await expect(page.getByTestId("my-payout-balance")).toHaveCount(0);
});

test("a salaried professional reads the salary and sees the payments in Reports", async ({ page }) => {
  await signIn(page, professionalUserId);
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Browser Professional", role: "professional", user_id: professionalUserId }]);
    if (path.endsWith("/rpc/get_my_professional_profile")) return json(route, [{ ...profile, commission_percent: "10.00", compensation_type: "salary", payout_schedule: "monthly", salary_amount_cents: 200000 }]);
    if (path.endsWith("/rpc/get_my_professional_report")) return json(route, { days: [], salary_cents: 200000, services: [] });
    if (path.endsWith("/rpc/get_my_payout_summary")) return json(route, { ...summary, balance_cents: 200000, day_1: 5, schedule: "monthly" });
    await route.abort();
  });

  await page.goto("/my-profile/compensation");
  await expect(page.getByTestId("professional-compensation")).toContainText("Fixed salary: R$ 2.000,00 (monthly). Plus 10% of each completed service.");

  await page.goto("/earnings");
  await expect(page.getByTestId("stat-salary")).toContainText("R$ 2.000,00");
  await expect(page.getByTestId("stat-earned")).toContainText("R$ 2.000,00");
  await expect(page.getByTestId("my-payout-balance")).toContainText("R$ 2.000,00");
});
