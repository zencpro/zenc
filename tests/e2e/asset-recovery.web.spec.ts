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

  test("shows the alert and reload button without looping, then recovers when pressed", async ({ page }) => {
    let firstUrl = "";
    let hits = 0;
    let broken = true;
    await page.route("**/_expo/static/js/web/*.js", async (route) => {
      const url = route.request().url();
      if (!firstUrl) firstUrl = url;
      if (broken && url === firstUrl) {
        hits += 1;
        await route.fulfill({ body: "<html>old</html>", contentType: "text/html", status: 200 });
        return;
      }
      await route.continue();
    });

    await page.goto("/login");

    const alert = page.getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert.getByRole("button", { name: "Recarregar" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt");
    await page.waitForTimeout(500);
    expect(hits).toBe(2);

    broken = false;
    await alert.getByRole("button", { name: "Recarregar" }).click();
    await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
  });
});

test.describe("English recovery fallback", () => {
  test.use({ locale: "en-US" });

  test("shows the English alert without looping, then recovers when pressed", async ({ page }) => {
    let firstUrl = "";
    let hits = 0;
    let broken = true;
    await page.route("**/_expo/static/js/web/*.js", async (route) => {
      const url = route.request().url();
      if (!firstUrl) firstUrl = url;
      if (broken && url === firstUrl) {
        hits += 1;
        await route.fulfill({ body: "<html>old</html>", contentType: "text/html", status: 200 });
        return;
      }
      await route.continue();
    });

    await page.goto("/login");

    const alert = page.getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert.getByText("Could not load the page")).toBeVisible();
    await expect(alert.getByText("The site was just updated or there was a connection issue.")).toBeVisible();
    await expect(alert.getByRole("button", { name: "Reload" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.waitForTimeout(500);
    expect(hits).toBe(2);

    broken = false;
    await alert.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
});
