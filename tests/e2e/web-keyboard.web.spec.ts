import { devices } from "@playwright/test";

import { expect, test } from "./fixtures";

// The on-screen keyboard cannot be opened by a test. With `interactive-widget=resizes-content` it shrinks the page, so shrinking the
// viewport under a focused field is the same event.
test.use({ ...devices["Pixel 7"], defaultBrowserType: undefined, locale: "pt-BR", viewport: { height: 740, width: 360 } });

test("the document asks the browser to shrink the page when the keyboard opens", async ({ page }) => {
  await page.goto("/login");
  expect(await page.locator('meta[name="viewport"]').getAttribute("content")).toContain("interactive-widget=resizes-content");
});

for (const [path, field] of [["/login", "login-password"], ["/signup", "signup-confirm-password"]] as const) {
  test(`${path}: the keyboard opening never covers the field being typed in`, async ({ page }) => {
    await page.goto(path);
    const input = page.getByTestId(field);
    await input.tap();
    await page.setViewportSize({ height: 380, width: 360 });

    await expect.poll(async () => { const box = (await input.boundingBox())!; return box.y >= 0 && box.y + box.height <= 380; }).toBe(true);
    await expect(input).toBeFocused();
  });
}

test("a small resize (the address bar hiding) leaves the reader's scroll alone", async ({ page }) => {
  await page.goto("/signup");
  const name = page.getByTestId("signup-name");
  await name.tap();
  await page.setViewportSize({ height: 380, width: 360 });
  await page.waitForTimeout(300); // The keyboard has settled; now the reader scrolls.
  await page.getByTestId("signup-confirm-password").scrollIntoViewIfNeeded();
  const before = (await name.boundingBox())!.y;
  await page.setViewportSize({ height: 340, width: 360 });
  await page.waitForTimeout(400);
  expect((await name.boundingBox())!.y).toBe(before);
});
