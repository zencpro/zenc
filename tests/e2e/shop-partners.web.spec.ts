import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { json, mockCustomerRest, signInAsCustomer } from "./customer-helpers";

const ownerId = "55555555-5555-4555-8555-555555555555";
const me = { email: "owner@example.com", full_name: "Owner", is_me: true, signed_in: true, user_id: ownerId };
const bia = { email: "bia@example.com", full_name: "Bia Partner", is_me: false, signed_in: true, user_id: "bia" };
const invite = { active_plans: 0, expires_at: "2099-01-01T00:00:00Z", id: "i1", level: "partner", packages_with_sessions: 0, shop_name: "Studio Bia", shop_slug: "shop-a", upcoming_bookings: 1 };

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

test("a partner manages the partners and the pending invites in Team", async ({ page }) => {
  let partners = [me, bia];
  let pending: unknown[] = [];
  const calls: Array<[string, unknown]> = [];

  await page.setViewportSize({ height: 844, width: 390 });
  await signInAsOwner(page);
  await page.route("**/functions/v1/invite-professional", async (route) => {
    calls.push(["invite", route.request().postDataJSON()]);
    pending = [{ created_at: "2026-12-09T12:00:00Z", email: "caio@example.com", expired: false, id: "i9", kind: "invite", level: "partner", professional_id: null }];
    await json(route, { email: "caio@example.com", invited: true });
  });
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/rpc/list_shop_partners")) return json(route, partners);
    if (path.endsWith("/rpc/list_team_invites")) return json(route, pending);
    if (path.endsWith("/rpc/demote_partner")) {
      calls.push(["demote", route.request().postDataJSON()]);
      partners = [me];

      return json(route, null);
    }
    if (path.endsWith("/rpc/list_owner_professionals")) return json(route, []);
    if (path.endsWith("/shops")) return json(route, [{ id: "11111111-1111-4111-8111-111111111111" }]);

    return json(route, []);
  });

  await page.goto("/professionals");
  await expect(page.getByRole("heading", { name: "Team" })).toBeVisible();
  await expect(page.getByTestId("partner-bia")).toContainText("bia@example.com");

  await page.getByTestId("partner-invite").click();
  await page.getByTestId("partner-invite-email").fill("caio@example.com");
  await page.getByTestId("partner-invite-send").click();
  await expect(page.getByTestId("partners-message")).toContainText("They need to accept it.");
  await expect(page.getByTestId("pending-i9")).toContainText("caio@example.com");

  await page.getByTestId("partner-demote-bia").click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByTestId("partner-bia")).toHaveCount(0);
  await expect(page.getByTestId("partner-leave")).toHaveCount(0);
  expect(calls).toEqual([["invite", { email: "caio@example.com", level: "partner" }], ["demote", { p_user_id: "bia" }]]);
});

test("a customer finds the invite on the home, reads the warning and accepts", async ({ page }) => {
  let accepted = false;

  await page.setViewportSize({ height: 844, width: 390 });
  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/get_my_team_invites")) {
      await json(route, accepted ? [] : [invite]);
      return true;
    }
    if (url.pathname.endsWith("/rpc/accept_team_invite")) {
      accepted = true;
      await json(route, null);
      return true;
    }
    if (accepted && url.pathname.endsWith("/rpc/get_current_profile")) {
      await json(route, [{ full_name: "Browser Customer", role: "owner", user_id: "u" }]);
      return true;
    }
    if (accepted) {
      await json(route, []);
      return true;
    }
  });

  await page.goto("/");
  await page.getByTestId("home-team-invite").click();
  await expect(page.getByTestId("invite-i1")).toContainText("Studio Bia");
  await expect(page.getByTestId("invite-warning-i1")).toContainText("You have 1 booking as a customer.");
  await page.getByTestId("invite-accept-i1").click();
  await page.getByTestId("confirm-dialog-confirm").click();

  // An owner now: the app opens the owner's calendar.
  await expect(page.getByRole("tab", { name: "Revenue" })).toBeVisible();
});

test("the e-mail link without a session asks to sign in", async ({ page }) => {
  await page.goto("/invite");

  await expect(page.getByTestId("invite-sign-in")).toBeVisible();
  await page.getByTestId("invite-sign-in").click();
  await expect(page).toHaveURL(/\/login/);
});
