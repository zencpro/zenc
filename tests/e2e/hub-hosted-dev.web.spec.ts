import { expect, test } from "./fixtures";
import { json } from "./customer-helpers";

// The hosted dev address has no subdomain per shop: hub and shops share one origin and `?shop=` picks the shop. 127.0.0.1 is not under
// the test build's base domain (localhost), so it behaves the same way.
const ORIGIN = "http://127.0.0.1:4173";
const HUB_SHOP = { categories: ["nails"], city: "Recife", district: "Boa Viagem", id: "22222222-2222-4222-8222-222222222222", name: "Studio Lua", services: [], slug: "studio-lua", state: "PE", thumb_path: null };

test("on one shared address the hub opens a shop, and both the Zenc link and the bare address return to the hub", async ({ page }) => {
  await page.route("**/rest/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;

    if (path.endsWith("/rpc/list_hub_shops")) return json(route, [HUB_SHOP]);
    if (path.endsWith("/shops")) return json(route, [{ categories: ["nails"], id: HUB_SHOP.id, name: "Studio Lua", setup_completed_at: "2026-01-01T00:00:00Z", slug: "studio-lua" }]);

    return json(route, []);
  });

  await page.goto(`${ORIGIN}/`);
  await expect(page.getByTestId("hub-search-box")).toBeVisible();
  await page.getByText("Studio Lua").first().click();
  await expect(page).toHaveURL(/shop=studio-lua/);
  await expect(page.getByTestId("hub-search-box")).toHaveCount(0);

  await page.locator('[data-testid="back-to-hub"]:not([aria-hidden="true"] *)').click();
  await expect(page.getByTestId("hub-search-box")).toBeVisible();

  await page.goto(`${ORIGIN}/?shop=studio-lua`);
  await expect(page.getByTestId("hub-search-box")).toHaveCount(0);
  await page.goto(`${ORIGIN}/`);
  await expect(page.getByTestId("hub-search-box")).toBeVisible();
});
