import { expect, test } from "./fixtures";

test("anonymous visitors see the visitor home and protected routes redirect to sign in", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveURL(/\/home/);
  await expect(page.locator('[data-testid="visitor-sign-in"]:not([aria-hidden="true"] *)')).toBeVisible();

  await page.goto("/me/account");

  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Use the same Zenc account on Web, iOS, or Android.")).toBeVisible();
});
