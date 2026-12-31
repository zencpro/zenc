import { expect, test } from "./fixtures";
import { json, signInAsCustomer } from "./customer-helpers";

const HUB_URL = "http://localhost:4173/";
const USER_ID = "55555555-5555-4555-8555-555555555555";

const HUB_SHOPS = [
  {
    categories: ["salon", "makeup"],
    city: "Jaboatão",
    district: "Candeias",
    id: "11111111-1111-4111-8111-111111111111",
    name: "Espaço Marina",
    services: [{ from: false, id: "aaaaaaaa-1111-4111-8111-111111111111", name: "Progressiva", price_cents: 15000, price_on_request: false }],
    slug: "espaco-marina",
    state: "PE",
    thumb_path: "11111111-1111-4111-8111-111111111111/cover-thumb-1.jpg",
  },
  {
    categories: ["nails"],
    city: "Recife",
    district: "Boa Viagem",
    id: "22222222-2222-4222-8222-222222222222",
    name: "Studio Lua",
    services: [{ from: false, id: "bbbbbbbb-2222-4222-8222-222222222222", name: "Manicure", price_cents: 4000, price_on_request: false }],
    slug: "studio-lua",
    state: "PE",
    thumb_path: "22222222-2222-4222-8222-222222222222/cover-thumb-1.jpg",
  },
  {
    categories: ["barber"],
    city: "Recife",
    district: "Casa Forte",
    id: "33333333-3333-4333-8333-333333333333",
    name: "Navalha & Cia",
    services: [{ from: true, id: "cccccccc-3333-4333-8333-333333333333", name: "Corte", price_cents: 5000, price_on_request: false }],
    slug: "navalha-cia",
    state: "PE",
    thumb_path: "33333333-3333-4333-8333-333333333333/cover-thumb-1.jpg",
  },
];

test.describe("Zenc hub (bare host)", () => {
  test.use({ locale: "pt-BR" });

  test("signed-out phone: renders header, chips, cards, footer, filters, searches with typo and filler words, never selects from shops", async ({ page }) => {
    const shopDirectCalls: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("/rest/v1/shops")) shopDirectCalls.push(req.url());
    });
    await page.route("**/rest/v1/rpc/list_hub_shops", (route) => json(route, HUB_SHOPS));
    await page.setViewportSize({ height: 844, width: 390 });

    await page.goto(HUB_URL);
    await expect(page.getByTestId("hub-sign-in")).toBeVisible();
    await expect(page.getByText("Sua vez. Seu estilo.")).toBeVisible();
    await expect(page.getByTestId("hub-chip-salon")).toBeVisible();
    await expect(page.getByTestId("hub-chip-spa")).toHaveCount(0);
    await expect(page.getByTestId("hub-footer")).toBeVisible();
    expect(shopDirectCalls).toEqual([]);

    // Category filter.
    await page.getByTestId("hub-chip-nails").click();
    await expect(page.getByTestId("hub-shop-studio-lua")).toBeVisible();
    await expect(page.getByTestId("hub-shop-espaco-marina")).toHaveCount(0);

    // Typing key by key: the field is the same one from the first letter on, so it never loses the focus.
    const search = page.getByTestId("hub-search-input");
    await search.click();
    await page.keyboard.type("unha", { delay: 60 });
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("unha");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();

    // On a narrow phone the field shrinks instead of pushing the X out of the bar.
    await page.setViewportSize({ height: 640, width: 320 });
    await search.fill("unha");
    const bar = await page.getByTestId("hub-search-box").boundingBox();
    const clear = await page.getByTestId("hub-search-clear").boundingBox();
    expect(bar!.x + bar!.width - (clear!.x + clear!.width)).toBeGreaterThanOrEqual(12);
    await page.setViewportSize({ height: 844, width: 390 });

    // Search with typo correction.
    await page.getByTestId("hub-search-input").fill("progresiva");
    await expect(page.getByTestId("hub-search-corrected")).toContainText("progressiva");
    await expect(page.getByTestId("hub-result-shop-espaco-marina")).toContainText("Progressiva · R$ 150,00");

    // Search with filler words.
    await page.getByTestId("hub-search-input").fill("unha em boa viagem");
    await expect(page.getByTestId("hub-result-shop-studio-lua")).toBeVisible();

    // Clicking matched shop opens its /business page with ?service=<id>.
    await page.getByTestId("hub-search-input").fill("progresiva");
    const nav = page.waitForRequest((req) => req.url().includes("espaco-marina.localhost:4173/business?service=aaaaaaaa-1111-4111-8111-111111111111"));
    await page.getByTestId("hub-result-shop-espaco-marina").click();
    await nav;
  });

  test("desktop: 3 cards per row and sticky search bar (computed CSS)", async ({ page }) => {
    await page.route("**/rest/v1/rpc/list_hub_shops", (route) => json(route, HUB_SHOPS));
    await page.setViewportSize({ height: 800, width: 1280 });

    await page.goto(HUB_URL);
    await expect(page.getByTestId("hub-shop-espaco-marina")).toBeVisible();

    const position = await page.getByTestId("hub-search-bar").evaluate((el) => getComputedStyle(el).position);
    expect(position).toBe("sticky");

    const boxes = await Promise.all([
      page.getByTestId("hub-shop-espaco-marina").boundingBox(),
      page.getByTestId("hub-shop-studio-lua").boundingBox(),
      page.getByTestId("hub-shop-navalha-cia").boundingBox(),
    ]);
    expect(Math.abs((boxes[0]?.y ?? 0) - (boxes[1]?.y ?? 0))).toBeLessThan(8);
    expect(Math.abs((boxes[1]?.y ?? 0) - (boxes[2]?.y ?? 0))).toBeLessThan(8);
  });

  test("signed-in customer: recents, full-screen /me on phone, side panel ~420px on desktop, saving without a shop, plans/packages open business address", async ({ page }) => {
    let savedPayload: Record<string, unknown> | null = null;
    await signInAsCustomer(page);
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Sofia Lima", nickname: null, phone: "81999991234", role: "customer", user_id: USER_ID }]);
      if (path.endsWith("/rpc/claim_my_records")) return json(route, 0);
      if (path.endsWith("/rpc/list_hub_shops")) return json(route, HUB_SHOPS);
      if (path.endsWith("/rpc/list_my_recent_shops")) return json(route, [HUB_SHOPS[1].id]);
      if (path.endsWith("/rpc/update_my_profile")) {
        savedPayload = route.request().postDataJSON() as Record<string, unknown>;
        return route.fulfill({ body: "", status: 204 });
      }
      if (path.endsWith("/rpc/list_customer_packages")) {
        return json(route, [{
          activated_at: "2026-12-01T10:00:00Z",
          customer_id: "c1",
          customer_name: "Sofia Lima",
          expires_on: null,
          id: "pkg-1",
          items: [],
          name: "Pacote 4x",
          no_show_count: 0,
          package_id: null,
          paid_at: null,
          price_cents: 12000,
          remaining_total: 2,
          shop_id: HUB_SHOPS[0].id,
          shop_name: "Espaço Marina",
          shop_slug: "espaco-marina",
          status: "active",
          total_units: 4,
        }]);
      }
      if (path.endsWith("/rpc/list_my_recurrence_requests")) {
        return json(route, [{
          cancel_requested_at: null,
          id: "req-1",
          interval_weeks: 2,
          local_start_date: "2026-12-01",
          local_start_time: "09:00:00",
          plan_name: null,
          professional_name: "Ana",
          recurrence_cents: 4500,
          series_active: true,
          series_ended_at: null,
          series_id: "ser-1",
          service_name: "Corte",
          shop_id: HUB_SHOPS[0].id,
          shop_name: "Espaço Marina",
          shop_slug: "espaco-marina",
          status: "accepted",
        }]);
      }
      return json(route, []);
    });

    // Desktop side panel assertion.
    await page.setViewportSize({ height: 800, width: 1280 });
    await page.goto(HUB_URL);
    await expect(page.getByTestId("hub-avatar")).toBeVisible();
    await expect(page.getByTestId("hub-recent-studio-lua")).toBeVisible();
    await page.getByTestId("hub-avatar").click();
    const panel = page.getByTestId("hub-account-panel");
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(Math.round(box?.width ?? 0)).toBeGreaterThanOrEqual(400);
    expect(Math.round(box?.width ?? 0)).toBeLessThanOrEqual(440);

    // Save account details with no shop visited yet.
    await panel.getByTestId("menu-account").click();
    await expect(panel.getByTestId("profile-name")).toHaveValue("Sofia Lima");
    await panel.getByTestId("profile-nickname").fill("Sofi");
    await panel.getByTestId("profile-save").click();
    await expect.poll(() => savedPayload?.p_nickname).toBe("Sofi");

    // Plans list action leaves the hub for the business's own address.
    await panel.locator('[data-testid="back"]:visible').click();
    await panel.getByTestId("menu-recurrence").click();
    const planNav = page.waitForRequest((req) => req.url().includes("espaco-marina.localhost:4173/me/recurrence"));
    await panel.getByTestId("plan-change-at-req-1").click();
    await planNav;

    // Packages list renders Zenc-wide packages without shop catalogue.
    await page.goto(`${HUB_URL}me/packages`);
    await expect(page.getByTestId("sold-package-pkg-1")).toContainText("Espaço Marina");

    // Phone full-screen /me (no panel scrim, no bottom bar).
    await page.setViewportSize({ height: 844, width: 390 });
    await page.goto(`${HUB_URL}me`);
    await expect(page.getByTestId("menu-account")).toBeVisible();
    await expect(page.getByTestId("hub-panel-scrim")).toHaveCount(0);
  });
});

test.describe("shop page back-to-hub link", () => {
  test.use({ interceptShops: false, locale: "pt-BR" });

  test("shop page header shows Zenc link back to the hub", async ({ page }) => {
    await page.route("**/rest/v1/shops*", (route) =>
      json(route, [{
        address_cep: null,
        address_city: "Jaboatão",
        address_city_ibge: null,
        address_complement: null,
        address_district: "Candeias",
        address_number: null,
        address_state: "PE",
        address_street: null,
        categories: ["salon"],
        id: "11111111-1111-4111-8111-111111111111",
        name: "Espaço Marina",
        phone: null,
        self_booking_enabled: true,
        setup_completed_at: "2026-01-01T00:00:00Z",
        slug: "espaco-marina",
        theme_accent: null,
        theme_base: null,
        theme_primary: null,
        whatsapp: null,
      }]),
    );
    await page.route("**/rest/v1/shop_hours*", (route) => json(route, []));
    await page.route("**/rest/v1/services*", (route) => json(route, []));
    await page.route("**/rest/v1/professional_services*", (route) => json(route, []));
    await page.route("**/rest/v1/professionals*", (route) => json(route, []));
    await page.setViewportSize({ height: 844, width: 390 });

    await page.goto("http://espaco-marina.localhost:4173/");
    await expect(page.locator('[data-testid="back-to-hub"]:not([aria-hidden="true"] *)')).toBeVisible();
  });

  for (const [address, way] of [
    ["http://espaco-marina.localhost:4173/login", "login-back-to-hub"],
    ["http://localhost:4173/login", "login-back-to-hub"],
    ["http://espaco-marina.localhost:4173/login", "back-to-hub"],
    ["http://localhost:4173/login", "back-to-hub"],
  ]) {
    test(`the sign-in screen has a way to the hub (${address}, ${way})`, async ({ page }) => {
      await page.route("**/rest/v1/**", (route) =>
        json(route, new URL(route.request().url()).pathname.endsWith("/shops")
          ? [{ categories: ["salon"], id: "11111111-1111-4111-8111-111111111111", name: "Espaço Marina", setup_completed_at: "2026-01-01T00:00:00Z", slug: "espaco-marina" }]
          : []),
      );
      await page.setViewportSize({ height: 640, width: 320 });

      await page.goto(address);
      const band = page.locator('[data-testid="shop-hub-band"]:not([aria-hidden="true"] *)');
      await expect(band.getByTestId("back")).toBeVisible();
      await expect(band.getByTestId("back-to-hub")).toHaveCount(0);
      await page.getByTestId(way).click();
      await expect(page).toHaveURL("http://localhost:4173/");
      await expect(page.getByTestId("hub-search-box")).toBeVisible();
    });
  }
});
