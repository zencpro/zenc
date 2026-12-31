import { expect, test } from "./fixtures";

test("reloads once and renders the app when the bundle returns HTML on the first load", async ({ page }) => {
  let firstUrl = "";
  let hits = 0;
  await page.route("**/_expo/static/js/web/*.js", async (route) => {
    const url = route.request().url();
    if (!firstUrl) firstUrl = url;
    if (url === firstUrl) {
      hits += 1;
      if (hits === 1) {
        await route.fulfill({ body: "<html>old</html>", contentType: "text/html", status: 200 });
        return;
      }
    }
    await route.continue();
  });

  await page.goto("/login");

  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(hits).toBe(2);
});

test.describe("Portuguese recovery fallback", () => {
  test.use({ locale: "pt-BR" });

  test("shows the alert and reload button without looping when the bundle still returns HTML", async ({ page }) => {
    let firstUrl = "";
    let hits = 0;
    await page.route("**/_expo/static/js/web/*.js", async (route) => {
      const url = route.request().url();
      if (!firstUrl) firstUrl = url;
      if (url === firstUrl) hits += 1;
      await route.fulfill({ body: "<html>old</html>", contentType: "text/html", status: 200 });
    });

    await page.goto("/login");

    const alert = page.getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert.getByRole("button", { name: "Recarregar" })).toBeVisible();
    await page.waitForTimeout(500);
    expect(hits).toBe(2);
  });
});
