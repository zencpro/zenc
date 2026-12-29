import { LEGAL_VERSIONS } from "../../src/features/legal";
import { expect, test } from "./fixtures";

import { customerRow, customerUserId, json, mockCustomerRest, signInAsCustomer } from "./customer-helpers";

// Made-up values typed into the form.
const CHOSEN = "correct-password";
const OTHER = "brand-new-1";

test("a customer can sign in and land on the home tab", async ({ page }) => {
  let signInPayload: Record<string, unknown> | null = null;

  await page.route("**/auth/v1/token?grant_type=password", async (route) => {
    signInPayload = route.request().postDataJSON() as Record<string, unknown>;
    await json(route, {
      access_token: "customer-access-token",
      expires_in: 3600,
      refresh_token: "customer-refresh-token",
      token_type: "bearer",
      user: { id: "customer-user-1" },
    });
  });

  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Browser Customer", role: "customer", user_id: "customer-user-1" }]);
    if (path.endsWith("/rpc/ensure_my_customer")) return json(route, customerRow({ user_id: "customer-user-1" }));
    if (path.endsWith("/customers")) return json(route, [customerRow({ user_id: "customer-user-1" })]);
    if (path.endsWith("/appointments")) return json(route, []);
    if (path.endsWith("/shops")) return json(route, [{ id: "shop-1", name: "Browser Shop" }]);
    await route.abort();
  });

  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("customer@example.test");
  await page.getByLabel("Password", { exact: true }).fill(CHOSEN);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Hi, Browser" })).toBeVisible();
  await expect(page.getByTestId("tab-book")).toBeVisible();
  expect(signInPayload).toMatchObject({ email: "customer@example.test", password: CHOSEN });
});

test("an owner can sign in and lands on the agenda with the owner tabs", async ({ page }) => {
  let signInPayload: Record<string, unknown> | null = null;

  await page.route("**/auth/v1/token?grant_type=password", async (route) => {
    signInPayload = route.request().postDataJSON() as Record<string, unknown>;
    await json(route, {
      access_token: "owner-access-token",
      expires_in: 3600,
      refresh_token: "owner-refresh-token",
      token_type: "bearer",
      user: { id: "owner-user-1" },
    });
  });

  await page.route("**/rest/v1/rpc/get_current_profile", async (route) => {
    await json(route, [{ full_name: "Browser Owner", role: "owner", user_id: "owner-user-1" }]);
  });

  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
  await page.getByLabel("Password", { exact: true }).fill(CHOSEN);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/agenda/);
  await expect(page.getByTestId("tab-manage")).toBeVisible();
  await expect(page.getByTestId("tab-revenue")).toBeVisible();
  await expect(page.getByRole("link", { name: "Book an appointment" })).not.toBeVisible();
  expect(signInPayload).toMatchObject({ email: "owner@example.test", password: CHOSEN });
});

test("a visitor can request a password reset", async ({ page }) => {
  let redirectTo: string | null = null;

  await page.route("**/auth/v1/recover**", async (route) => {
    redirectTo = new URL(route.request().url()).searchParams.get("redirect_to");
    await json(route, {});
  });

  await page.goto("/forgot-password");
  await expect(page.getByRole("heading", { name: "Reset password" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("customer@example.test");
  await page.getByRole("button", { name: "Send reset email" }).click();
  await expect(page.getByText("Password reset email sent.")).toBeVisible();
  expect(redirectTo).toMatch(/\/reset-password$/);
});

test("a visitor can create an account and is asked to confirm their email", async ({ page }) => {
  let signUpPayload: Record<string, unknown> | null = null;

  let signUpRedirect: string | null = null;

  // The confirmation link must come back to this shop's address: supabase-js sends it as `redirect_to`.
  await page.route("**/auth/v1/signup**", async (route) => {
    signUpPayload = route.request().postDataJSON() as Record<string, unknown>;
    signUpRedirect = new URL(route.request().url()).searchParams.get("redirect_to");
    await json(route, {
      app_metadata: {}, aud: "authenticated", created_at: "2026-09-23T10:00:00Z",
      email: "ana@example.test", id: "new-user", user_metadata: {},
    });
  });

  await page.goto("/login");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();

  // The login screen stays mounted under signup in the Stack, so target signup's own fields.
  await page.getByTestId("signup-name").fill("Ana Silva");
  await page.getByTestId("signup-email").fill("Ana@Example.test");
  await page.getByTestId("signup-nickname").fill("Aninha");
  await page.getByTestId("signup-phone").fill("11900000000");
  await page.getByTestId("signup-password").fill(CHOSEN);
  await page.getByTestId("signup-confirm-password").fill(CHOSEN);
  await page.getByRole("checkbox", { name: "I accept the terms and privacy policy" }).click();
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByText("Check your email")).toBeVisible();
  expect(signUpRedirect).toBe(new URL(page.url()).origin);
  expect(signUpPayload).toMatchObject({
    data: { accepted_privacy_version: LEGAL_VERSIONS.privacy, accepted_terms_version: LEGAL_VERSIONS.terms, full_name: "Ana Silva", nickname: "Aninha", phone: "11900000000" },
    email: "ana@example.test",
    password: CHOSEN,
  });
});

test("signup requires accepting the terms and sends nothing otherwise", async ({ page }) => {
  let signUpCalled = false;
  await page.route("**/auth/v1/signup", async (route) => {
    signUpCalled = true;
    await json(route, {});
  });

  await page.goto("/signup");
  await page.getByLabel("Full name").fill("Ana Silva");
  await page.getByLabel("Email", { exact: true }).fill("ana@example.test");
  await page.getByLabel("Password", { exact: true }).fill(CHOSEN);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByText("Accept the terms and privacy policy to continue.")).toBeVisible();
  expect(signUpCalled).toBe(false);
});

test("design-system buttons render their variant styles", async ({ page }) => {
  await page.goto("/login");

  // primary variant = bg-primary-400 (#DB9A34); guards against className not reaching animated components
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCSS("background-color", "rgb(219, 154, 52)");
});

test("the terms and privacy page is reachable while signed out", async ({ page }) => {
  await page.goto("/legal");

  await expect(page).toHaveURL(/\/privacidade/);
  await expect(page.getByRole("heading", { name: "Política de Privacidade", level: 1 })).toBeVisible();
  await expect(page.getByText("10. Seus direitos")).toBeVisible();
});

function recoveryHash(type = "recovery") {
  const now = Math.floor(Date.now() / 1000);
  const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
  const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: customerUserId }))}.`;

  return `#access_token=${token}&refresh_token=e2e-recovery&token_type=bearer&expires_in=3600&type=${type}`;
}

const recoveryUser = { app_metadata: {}, aud: "authenticated", created_at: "2026-09-23T10:00:00Z", email: "customer@example.com", id: customerUserId, user_metadata: {} };

test("the recovery link opens the new-password screen, saves it and returns to login", async ({ page }) => {
  let updated: Record<string, unknown> | null = null;
  let loggedOutGlobally = false;

  await mockCustomerRest(page);
  await page.route("**/auth/v1/user", (route) => {
    if (route.request().method() === "PUT") updated = route.request().postDataJSON() as Record<string, unknown>;
    return json(route, recoveryUser);
  });
  await page.route("**/auth/v1/logout**", (route) => {
    loggedOutGlobally = route.request().url().includes("scope=global");
    return route.fulfill({ status: 204 });
  });

  await page.goto(`/reset-password${recoveryHash()}`);
  await expect(page.getByRole("heading", { name: "New password" })).toBeVisible();
  await page.getByTestId("reset-new").fill(OTHER);
  await page.getByTestId("reset-confirm").fill("different-1");
  await expect(page.getByTestId("reset-submit")).toBeDisabled();
  await page.getByTestId("reset-confirm").fill(OTHER);
  await page.getByTestId("reset-submit").click();

  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText("Password reset. Sign in with your new password.")).toBeVisible();
  expect(updated).toMatchObject({ password: OTHER });
  expect(loggedOutGlobally).toBe(true);
});

test("an invite link opens 'Create your password', saves it and stays signed in (no login screen, no sign-out)", async ({ page }) => {
  let signedOut = false;

  await mockCustomerRest(page);
  await page.route("**/auth/v1/user", (route) => json(route, recoveryUser));
  await page.route("**/auth/v1/logout**", (route) => {
    signedOut = true;
    return route.fulfill({ status: 204 });
  });

  await page.goto(`/reset-password${recoveryHash("invite")}`);
  await expect(page.getByRole("heading", { name: "Create your password" })).toBeVisible();
  await page.getByTestId("reset-new").fill(OTHER);
  await page.getByTestId("reset-confirm").fill(OTHER);
  await page.getByTestId("reset-submit").click();

  await expect(page).not.toHaveURL(/\/(login|reset-password)/);
  await expect(page.getByTestId("login-email")).toHaveCount(0);
  expect(signedOut).toBe(false);
});

test("an expired recovery link shows the invalid state with a way to request another", async ({ page }) => {
  await page.goto("/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid");
  await expect(page.getByRole("heading", { name: "Invalid link" })).toBeVisible();
  await page.getByRole("button", { name: "Request a new link" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
});

test("opening /reset-password with an ordinary session does not offer the form", async ({ page }) => {
  await signInAsCustomer(page);
  await mockCustomerRest(page);
  await page.goto("/reset-password");
  await expect(page.getByRole("heading", { name: "Invalid link" })).toBeVisible();
});

test("the login form is centred vertically, shows the Zenc wordmark and a password eye", async ({ page }) => {
  await page.setViewportSize({ height: 844, width: 390 });
  await page.goto("/login");
  const wordmark = page.getByTestId("wordmark");

  await expect(wordmark).toBeVisible();
  const email = await page.getByTestId("login-email").boundingBox();
  const top = (await wordmark.boundingBox())!.y;

  // Not stuck at the top: the wordmark starts well below the top edge and the form sits in the middle band.
  expect(top).toBeGreaterThan(100);
  expect(email!.y + email!.height / 2).toBeGreaterThan(300);
  expect(email!.y + email!.height / 2).toBeLessThan(600);
  await expect(page.getByTestId("login-password")).toHaveAttribute("type", "password");
  await page.getByTestId("login-password-toggle").click();
  await expect(page.getByTestId("login-password")).not.toHaveAttribute("type", "password");
});

test("a phone number pasted after another one replaces it", async ({ page }) => {
  await page.goto("/signup");
  const phone = page.getByTestId("signup-phone");

  await phone.pressSequentially("11912345678");
  await expect(phone).toHaveValue("(11) 91234-5678");

  // insertText puts the whole text in one change at the cursor, which is what a paste does.
  await phone.press("End");
  await page.keyboard.insertText("+55 (021) 98888-7777");
  await expect(phone).toHaveValue("(21) 98888-7777");
});

test("the login page hydrates without a mismatch with the exported HTML", async ({ page }) => {
  const errors: string[] = [];

  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto("/login");
  await expect(page.getByTestId("login-email")).toBeVisible();

  expect(errors).toEqual([]);
});
