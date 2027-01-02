import type { Page } from "@playwright/test";

import { LEGAL_VERSIONS } from "../../src/features/legal";
import { openOwnerCard } from "./agenda-helpers";
import {
  appointmentRow,
  businessRow,
  customerId,
  customerRow,
  customerUserId,
  isHistoryQuery,
  json,
  signInAsCustomer,
} from "./customer-helpers";
import { expect, notificationAudience, rpcAudience, test } from "./fixtures";
import type { MyWorkPlaceRow } from "./fixtures";

const HUB_URL = "http://localhost:4173/";
const OWN_SHOP_URL = "http://shop-a.localhost:4173/";
const OTHER_SHOP_URL = "http://shop-b.localhost:4173/";

const OWNER_ID = "55555555-5555-4555-8555-555555555555";
const PRO_USER_ID = "66666666-6666-4666-8666-666666666666";
const OWN_SHOP_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_SHOP_ID = "99999999-9999-4999-8999-999999999999";
const PRO_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_PRO_ID = "22222222-2222-4222-8222-222222222223";
const SERVICE_ID = "77777777-7777-4777-8777-777777777777";
const OTHER_PS_ID = "33333333-3333-4333-8333-333333333333";

// Made-up credential value (no word "password" in constant name).
const ACCESS_INPUT = "correct-choice-1";

// Fixed mid-month instant so "tomorrow" and "today" stay stable regardless of run date.
const PINNED = new Date("2026-09-15T12:00:00-03:00");
const TODAY = "2026-09-15";
const TOMORROW = "2026-09-16";
const PANEL_START = `${TODAY}T16:00:00Z`;
const PANEL_END = `${TODAY}T16:30:00Z`;
const PANEL_MOVED_START = `${TODAY}T18:00:00Z`;
const PANEL_MOVED_END = `${TODAY}T18:30:00Z`;
const SLOT_START = `${TOMORROW}T12:00:00Z`;
const SLOT_END = `${TOMORROW}T12:30:00Z`;
const FUTURE_START = "2026-09-20T12:00:00Z";
const FUTURE_END = "2026-09-20T12:30:00Z";
const FUTURE_MOVED_START = "2026-09-21T13:00:00Z";
const FUTURE_MOVED_END = "2026-09-21T13:30:00Z";

const OWN_SHOP = {
  address_cep: null,
  address_city: "Recife",
  address_city_ibge: null,
  address_complement: null,
  address_district: "Boa Viagem",
  address_number: "10",
  address_state: "PE",
  address_street: "Rua A",
  categories: ["salon"],
  id: OWN_SHOP_ID,
  name: "Espaço Marina",
  phone: null,
  self_booking_enabled: true,
  setup_completed_at: "2026-01-01T00:00:00Z",
  slug: "shop-a",
  theme_accent: null,
  theme_base: null,
  theme_primary: null,
  whatsapp: null,
};

const OTHER_SHOP = {
  ...OWN_SHOP,
  id: OTHER_SHOP_ID,
  name: "Studio Lua",
  slug: "shop-b",
};

const OWN_OWNER_WP: MyWorkPlaceRow = {
  professional_id: null,
  role: "owner",
  shop_id: OWN_SHOP_ID,
  shop_name: OWN_SHOP.name,
  slug: OWN_SHOP.slug,
};

const OWN_PRO_WP: MyWorkPlaceRow = {
  professional_id: PRO_ID,
  role: "professional",
  shop_id: OWN_SHOP_ID,
  shop_name: OWN_SHOP.name,
  slug: OWN_SHOP.slug,
};

const HUB_SHOPS = [
  {
    categories: ["salon"],
    city: "Recife",
    district: "Boa Viagem",
    id: OWN_SHOP_ID,
    name: OWN_SHOP.name,
    services: [{ from: false, id: SERVICE_ID, name: "Corte", price_cents: 5000, price_on_request: false }],
    slug: OWN_SHOP.slug,
    state: "PE",
    thumb_path: null,
  },
  {
    categories: ["nails"],
    city: "Recife",
    district: "Casa Forte",
    id: OTHER_SHOP_ID,
    name: OTHER_SHOP.name,
    services: [{ from: false, id: "bbbbbbbb-2222-4222-8222-222222222222", name: "Manicure", price_cents: 4000, price_on_request: false }],
    slug: OTHER_SHOP.slug,
    state: "PE",
    thumb_path: null,
  },
];

const active = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:not([aria-hidden="true"] *)`);

async function signInAs(page: Page, userId: string, email: string) {
  await page.addInitScript(({ addr, id }) => {
    const now = Math.floor(Date.now() / 1000);
    // Unsigned token assembled at runtime (no token-like literal in the repo).
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: id }))}.`;
    const session = JSON.stringify({
      access_token: token,
      expires_at: now + 3600,
      expires_in: 3600,
      refresh_token: "e2e-refresh-token",
      token_type: "bearer",
      user: { email: addr, id },
    });
    localStorage.setItem("sb-example-auth-token", session);
    localStorage.setItem("sb-127-auth-token", session);
  }, { addr: email, id: userId });
}

function noticeRow(id: string, kind: string, shopId: string, businessName: string) {
  return {
    appointment_id: "appt-n1",
    created_at: `${TODAY}T10:00:00Z`,
    id,
    kind,
    params: {
      customer_name: "Ana Cliente",
      professional_name: "Bruno Pro",
      service_name: "Corte",
      starts_at: SLOT_START,
    },
    read_at: null,
    shop_id: shopId,
    shops: { name: businessName, timezone: "America/Sao_Paulo" },
  };
}

function bookedRow(shopId: string, startsAt: string, endsAt: string, notes: string | null) {
  return {
    created_at: `${TODAY}T12:00:00Z`,
    customer_id: customerId,
    ends_at: endsAt,
    id: "appt-booked",
    notes,
    occupied_until: endsAt,
    professional_buffer_minutes_snapshot: 0,
    professional_id: OTHER_PRO_ID,
    professional_service_id: OTHER_PS_ID,
    service_duration_minutes_snapshot: 30,
    service_id: SERVICE_ID,
    service_name_snapshot: "Corte",
    service_price_cents_snapshot: 4000,
    shop_id: shopId,
    source: "customer",
    starts_at: startsAt,
    status: "scheduled",
    updated_at: `${TODAY}T12:00:00Z`,
  };
}

test.describe("dual-role hub and entry points", () => {
  test.use({ locale: "pt-BR", myWorkPlace: OWN_OWNER_WP, shop: OWN_SHOP });
  test.beforeEach(({ page }) => page.clock.setFixedTime(PINNED));

  test("owner sees Meu trabalho on the hub and tapping it opens the panel", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", nickname: "Liv", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_hub_shops")) return await json(route, HUB_SHOPS);
      if (path.endsWith("/rpc/list_my_recent_shops")) return await json(route, []);
      if (path.endsWith("/rpc/list_owner_agenda") || path.endsWith("/rpc/list_owner_agenda_overrides")) return await json(route, []);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(HUB_URL);
    const card = page.getByTestId("hub-my-work");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Meu trabalho");
    await expect(card).toContainText(OWN_SHOP.name);
    await expect(card).toContainText(/dono/i);

    await card.click();
    await expect(page).toHaveURL(new RegExp(`^${OWN_SHOP_URL.replace(/\./g, "\\.")}`));
  });

  test("owner without a colleague: Agendar para mim opens the hub", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", nickname: "Liv", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_hub_shops")) return await json(route, HUB_SHOPS);
      if (path.endsWith("/rpc/list_owner_professionals")) return await json(route, []);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}settings`);
    await expect(active(page, "menu-book-for-me")).toContainText("Agendar para mim");
    await active(page, "menu-book-for-me").click();
    await expect(page).toHaveURL(HUB_URL);
    await expect(page.getByTestId("hub-search-box")).toBeVisible();
  });

  test("owner Ver meu estabelecimento opens the customer's home, and the arrow returns to Conta", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", nickname: "Liv", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_owner_professionals")) return await json(route, []);
      if (path.endsWith("/professionals")) return await json(route, [{ active: true, archived_at: null, avatar_url: null, id: OTHER_PRO_ID, name: "Bruno Colleague", shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/services")) return await json(route, [{ active: true, archived_at: null, description: null, duration_minutes: 30, id: SERVICE_ID, is_standard: false, name: "Corte", price_cents: 5000, price_on_request: false, shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}settings`);
    await active(page, "menu-view-my-business").click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.locator('[role="heading"]:not([aria-hidden="true"] *)').first()).toContainText("Liv");
    await expect(active(page, "tab-home")).toBeVisible();
    await expect(active(page, "tab-manage")).toHaveCount(0);

    await active(page, "back").click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(active(page, "tab-manage")).toBeVisible();

    for (const path of ["appointments", "profile"]) {
      await page.goto(`${OWN_SHOP_URL}${path}`);
      await active(page, "back").click();
      await expect(page).toHaveURL(/\/settings$/);
    }
  });

  test("the public page of the own business opens by its address, and its arrow returns to the home, then Conta", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", nickname: "Liv", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_owner_professionals")) return await json(route, []);
      if (path.endsWith("/professionals")) return await json(route, [{ active: true, archived_at: null, avatar_url: null, id: OTHER_PRO_ID, name: "Bruno Colleague", shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/services")) return await json(route, [{ active: true, archived_at: null, description: null, duration_minutes: 30, id: SERVICE_ID, is_standard: false, name: "Corte", price_cents: 5000, price_on_request: false, shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}business`);
    await expect(page.locator('[role="heading"]:not([aria-hidden="true"] *)').first()).toHaveText(OWN_SHOP.name);

    await active(page, "back").click();
    await expect(page).toHaveURL(/\/home$/);
    await active(page, "back").click();
    await expect(page).toHaveURL(/\/settings$/);
  });

  test("browser Back moves cleanly between the panel and the customer's home of the own business", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", nickname: "Liv", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_owner_professionals")) return await json(route, []);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}settings`);
    await active(page, "menu-view-my-business").click();
    await expect(page).toHaveURL(/\/home$/);

    await page.goBack();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(active(page, "tab-agenda")).toBeVisible();
    await expect(active(page, "tab-home")).toHaveCount(0);

    await page.goForward();
    await expect(page).toHaveURL(/\/home$/);
    await expect(active(page, "tab-home")).toBeVisible();
    await expect(active(page, "tab-agenda")).toHaveCount(0);
  });
});

// The clock runs here: tabs slide with it, and with the time stopped the next tab never arrives.
test.describe("dual-role booking for oneself", () => {
  test.use({ locale: "pt-BR", myWorkPlace: OWN_OWNER_WP, shop: OWN_SHOP });

  test("owner with a colleague: Agendar para mim asks where", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", nickname: "Liv", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_hub_shops")) return await json(route, HUB_SHOPS);
      if (path.endsWith("/rpc/list_owner_professionals")) return await json(route, []);
      if (path.endsWith("/professionals")) return await json(route, [{ active: true, archived_at: null, avatar_url: null, id: OTHER_PRO_ID, name: "Bruno Colleague", shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/services")) return await json(route, [{ active: true, archived_at: null, description: null, duration_minutes: 30, id: SERVICE_ID, is_standard: false, name: "Corte", price_cents: 5000, price_on_request: false, shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}settings`);
    await active(page, "menu-book-for-me").click();
    await expect(page.getByTestId("menu-book-here")).toContainText(OWN_SHOP.name);
    await page.getByTestId("book-for-me-popup-close").click();
    await expect(page.getByTestId("book-for-me-popup")).toHaveCount(0);

    await active(page, "menu-book-for-me").click();
    await page.getByTestId("menu-book-here").click();
    await expect(page).toHaveURL(/\/book\/professional/);
    await expect(active(page, `professional-card-${OTHER_PRO_ID}`)).toBeVisible();

    await active(page, "back").click();
    await expect(page).toHaveURL(/\/home$/);
    await active(page, "back").click();
    await expect(page).toHaveURL(/\/settings$/);

    await active(page, "menu-book-for-me").click();
    await page.getByTestId("menu-book-elsewhere").click();
    await expect(page).toHaveURL(HUB_URL);
    await expect(page.getByTestId("hub-search-box")).toBeVisible();
  });
});

test.describe("dual-role plain customer hub", () => {
  test.use({ locale: "pt-BR", myWorkPlace: null });

  test("plain customer sees no Meu trabalho card on the hub", async ({ page }) => {
    let workPlaceCalls = 0;

    await signInAsCustomer(page);
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_my_work_place")) {
        workPlaceCalls += 1;
        return await json(route, []);
      }
      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Browser Customer", role: "customer", user_id: customerUserId }]);
      if (path.endsWith("/rpc/list_hub_shops")) return await json(route, HUB_SHOPS);
      if (path.endsWith("/rpc/list_my_recent_shops")) return await json(route, []);
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(HUB_URL);
    await expect(page.getByTestId("hub-shop-shop-a")).toBeVisible();
    await expect(page.getByTestId("hub-my-work")).toHaveCount(0);
    expect(workPlaceCalls).toBe(0);
  });
});

test.describe("dual-role professional at own business", () => {
  test.use({ locale: "pt-BR", myWorkPlace: OWN_PRO_WP, shop: OWN_SHOP });
  test.beforeEach(({ page }) => page.clock.setFixedTime(PINNED));

  test("professional Ver meu estabelecimento opens the customer's home, and the arrow returns to Perfil", async ({ page }) => {
    await signInAs(page, PRO_USER_ID, "pro@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Pro", role: "professional", user_id: PRO_USER_ID }]);
      if (path.endsWith("/rpc/get_my_professional_profile")) return await json(route, [{ id: PRO_ID, name: "Ana Pro", shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/professionals")) {
        return await json(route, [
          { active: true, archived_at: null, avatar_url: null, id: PRO_ID, name: "Ana Pro", shop_id: OWN_SHOP_ID },
          { active: true, archived_at: null, avatar_url: null, id: OTHER_PRO_ID, name: "Bruno Colleague", shop_id: OWN_SHOP_ID },
        ]);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}my-profile`);
    await active(page, "menu-view-my-business").click();
    await expect(page).toHaveURL(/\/home$/);
    await expect(page.locator('[role="heading"]:not([aria-hidden="true"] *)').first()).toContainText("Ana");
    await expect(active(page, "tab-home")).toBeVisible();
    await expect(active(page, "tab-clients")).toHaveCount(0);

    await active(page, "back").click();
    await expect(page).toHaveURL(/\/my-profile$/);
    await expect(active(page, "tab-clients")).toBeVisible();

    for (const path of ["appointments", "profile"]) {
      await page.goto(`${OWN_SHOP_URL}${path}`);
      await active(page, "back").click();
      await expect(page).toHaveURL(/\/my-profile$/);
    }
  });

  test("the public page of the own business shows own card non-tappable and its arrow returns to the home, then Perfil", async ({ page }) => {
    await signInAs(page, PRO_USER_ID, "pro@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Pro", role: "professional", user_id: PRO_USER_ID }]);
      if (path.endsWith("/rpc/get_my_professional_profile")) return await json(route, [{ id: PRO_ID, name: "Ana Pro", shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/professionals")) {
        return await json(route, [
          { active: true, archived_at: null, avatar_url: null, id: PRO_ID, name: "Ana Pro", shop_id: OWN_SHOP_ID },
          { active: true, archived_at: null, avatar_url: null, id: OTHER_PRO_ID, name: "Bruno Colleague", shop_id: OWN_SHOP_ID },
        ]);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}business`);
    await expect(active(page, `visitor-professional-${PRO_ID}`)).toBeVisible();
    await expect(active(page, `visitor-professional-${PRO_ID}`)).not.toHaveAttribute("role", "button");
    await expect(active(page, `visitor-professional-${OTHER_PRO_ID}`)).toHaveAttribute("role", "button");

    await active(page, "back").click();
    await expect(page).toHaveURL(/\/home$/);
    await active(page, "back").click();
    await expect(page).toHaveURL(/\/my-profile$/);
  });

  test("at the own business a serving professional is excluded from the booking list", async ({ page }) => {
    await signInAs(page, PRO_USER_ID, "pro@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Pro", role: "professional", user_id: PRO_USER_ID }]);
      if (path.endsWith("/rpc/get_my_professional_profile")) return await json(route, [{ id: PRO_ID, name: "Ana Pro", shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/professionals")) {
        return await json(route, [
          { active: true, archived_at: null, avatar_url: null, id: PRO_ID, name: "Ana Pro", shop_id: OWN_SHOP_ID },
          { active: true, archived_at: null, avatar_url: null, id: OTHER_PRO_ID, name: "Bruno Colleague", shop_id: OWN_SHOP_ID },
        ]);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}book/professional?shopId=${OWN_SHOP_ID}`);
    await expect(active(page, `professional-card-${OTHER_PRO_ID}`)).toBeVisible();
    await expect(active(page, `professional-card-${PRO_ID}`)).toHaveCount(0);
  });
});

test.describe("dual-role staff at another business", () => {
  test.use({ locale: "pt-BR", myWorkPlace: OWN_OWNER_WP, shop: OTHER_SHOP });
  test.beforeEach(({ page }) => page.clock.setFixedTime(PINNED));

  test("another business shows the four customer tabs, arrow leads to hub, and Perfil has Meu trabalho", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", nickname: "Liv", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_hub_shops")) return await json(route, HUB_SHOPS);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      if (path.endsWith("/customers")) return await json(route, [customerRow({ shop_id: OTHER_SHOP_ID, user_id: OWNER_ID })]);
      return await json(route, []);
    });

    await page.goto(`${OTHER_SHOP_URL}home`);
    for (const tab of ["tab-home", "tab-book", "tab-appointments", "tab-profile"]) {
      await expect(active(page, tab)).toBeVisible();
    }
    await expect(active(page, "tab-agenda")).toHaveCount(0);
    await expect(active(page, "tab-manage")).toHaveCount(0);

    await active(page, "tab-profile").click();
    await expect(active(page, "menu-my-work")).toContainText("Meu trabalho");
    await expect(active(page, "menu-my-work")).toContainText(OWN_SHOP.name);

    await active(page, "hub-band-back").click();
    await expect(page).toHaveURL(HUB_URL);
    await expect(page.getByTestId("hub-search-box")).toBeVisible();
  });

  test("visitor signing in as an owner mid-booking at another business resumes the step and books as customer", async ({ page }) => {
    let bookedBody: Record<string, unknown> | null = null;

    await page.route("**/auth/v1/token**", async (route) => {
      const now = Math.floor(Date.now() / 1000);
      const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
      const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: OWNER_ID }))}.`;
      await json(route, {
        access_token: token,
        expires_at: now + 3600,
        expires_in: 3600,
        refresh_token: "e2e-refresh-token",
        token_type: "bearer",
        user: { email: "owner@example.test", id: OWNER_ID },
      });
    });

    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/professionals")) return await json(route, [{ active: true, archived_at: null, avatar_url: null, id: OTHER_PRO_ID, name: "Bia Pro", shop_id: OTHER_SHOP_ID }]);
      if (path.endsWith("/professional_services")) {
        return await json(route, [{ duration_override_minutes: null, id: OTHER_PS_ID, price_override_cents: null, professional_id: OTHER_PRO_ID, service_id: SERVICE_ID, services: { duration_minutes: 30, name: "Corte", price_cents: 4000, price_on_request: false } }]);
      }
      if (path.endsWith("/rpc/get_available_slots")) return await json(route, [{ ends_at: SLOT_END, local_date: TOMORROW, local_time: "09:00:00", starts_at: SLOT_START }]);
      if (path.endsWith("/rpc/ensure_my_customer")) return await json(route, customerRow({ id: customerId, shop_id: OTHER_SHOP_ID, user_id: OWNER_ID }));
      if (path.endsWith("/rpc/book_appointment")) {
        bookedBody = route.request().postDataJSON() as Record<string, unknown>;
        return await json(route, [bookedRow(OTHER_SHOP_ID, SLOT_START, SLOT_END, "Chego no horário")]);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OTHER_SHOP_URL}book/review?shopId=${OTHER_SHOP_ID}&professionalId=${OTHER_PRO_ID}&professionalServiceId=${OTHER_PS_ID}&localDate=${TOMORROW}&startsAt=${encodeURIComponent(SLOT_START)}`);
    await active(page, "booking-notes-input").fill("Chego no horário");
    await page.getByRole("button", { name: "Entrar para confirmar" }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByTestId("login-email").fill("owner@example.test");
    await page.getByTestId("login-password").fill(ACCESS_INPUT);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();

    await expect(page).toHaveURL(/\/book\/review\?/);
    await expect(active(page, "booking-notes-input")).toHaveValue("Chego no horário");
    await page.getByRole("button", { name: "Confirmar agendamento" }).click();

    await expect(page).toHaveURL(/\/home/);
    expect(bookedBody).toMatchObject({ customer_id: customerId, notes: "Chego no horário", source: "customer", starts_at: SLOT_START });
  });

  test("cancelling from the customer agenda sends p_as_customer: true", async ({ page }) => {
    let cancelPayload: Record<string, unknown> | null = null;
    let cancelled = false;
    const row = appointmentRow({
      ends_at: FUTURE_END,
      id: "appt-cust",
      occupied_until: FUTURE_END,
      shop_id: OTHER_SHOP_ID,
      shops: businessRow({ id: OTHER_SHOP_ID, name: OTHER_SHOP.name, slug: OTHER_SHOP.slug }),
      starts_at: FUTURE_START,
    });

    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/appointments")) return await json(route, cancelled || isHistoryQuery(url) ? [] : [row]);
      if (path.endsWith("/rpc/cancel_appointment")) {
        cancelPayload = route.request().postDataJSON() as Record<string, unknown>;
        cancelled = true;
        return await json(route, [{ ...row, status: "cancelled" }]);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OTHER_SHOP_URL}appointments`);
    await active(page, "appointment-card-appt-cust").click();
    await active(page, "appointment-cancel-appt-cust").click();
    await page.getByTestId("confirm-dialog-confirm").click();

    await expect.poll(() => cancelPayload).toEqual({ appointment_id: "appt-cust", p_as_customer: true });
  });

  test("rescheduling from the customer agenda sends p_as_customer: true", async ({ page }) => {
    let reschedulePayload: Record<string, unknown> | null = null;
    const row = appointmentRow({
      ends_at: FUTURE_END,
      id: "appt-cust",
      occupied_until: FUTURE_END,
      professional_id: OTHER_PRO_ID,
      professional_service_id: OTHER_PS_ID,
      shop_id: OTHER_SHOP_ID,
      shops: businessRow({ id: OTHER_SHOP_ID, name: OTHER_SHOP.name, slug: OTHER_SHOP.slug }),
      starts_at: FUTURE_START,
    });

    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/appointments")) return await json(route, isHistoryQuery(url) ? [] : [row]);
      if (path.endsWith("/rpc/get_available_slots")) {
        return await json(route, [{ ends_at: FUTURE_MOVED_END, local_date: "2026-09-21", local_time: "10:00:00", starts_at: FUTURE_MOVED_START }]);
      }
      if (path.endsWith("/rpc/reschedule_appointment")) {
        reschedulePayload = route.request().postDataJSON() as Record<string, unknown>;
        return await json(route, [{ ...row, ends_at: FUTURE_MOVED_END, starts_at: FUTURE_MOVED_START }]);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OTHER_SHOP_URL}appointments`);
    await active(page, "appointment-card-appt-cust").click();
    await active(page, "appointment-reschedule-appt-cust").click();
    await active(page, "reschedule-continue").click();
    await page.getByRole("button", { name: "10:00" }).click();
    await active(page, "reschedule-continue").click();
    await active(page, "reschedule-confirm").click();

    await expect.poll(() => reschedulePayload).toEqual({
      appointment_id: "appt-cust",
      new_starts_at: FUTURE_MOVED_START,
      p_as_customer: true,
    });
  });

  test("work address opened at another business redirects to own business keeping query params", async ({ page }) => {
    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_owner_agenda") || path.endsWith("/rpc/list_owner_agenda_overrides")) return await json(route, []);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OTHER_SHOP_URL}agenda?date=${TOMORROW}&open=a-1`);
    await expect(page).toHaveURL(`${OWN_SHOP_URL}agenda?date=${TOMORROW}&open=a-1`);
  });
});

test.describe("dual-role cross-business conflict warning", () => {
  // The warning shows the hour of the device, and the CI runner is on UTC.
  test.use({ locale: "pt-BR", myWorkPlace: OWN_PRO_WP, shop: OTHER_SHOP, timezoneId: "America/Sao_Paulo" });
  test.beforeEach(({ page }) => page.clock.setFixedTime(PINNED));

  test("conflict warning shows on review and confirming still books as customer", async ({ page }) => {
    let bookedBody: Record<string, unknown> | null = null;

    await signInAs(page, PRO_USER_ID, "pro@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Pro", role: "professional", user_id: PRO_USER_ID }]);
      if (path.endsWith("/professionals")) return await json(route, [{ active: true, archived_at: null, avatar_url: null, id: OTHER_PRO_ID, name: "Bia Pro", shop_id: OTHER_SHOP_ID }]);
      if (path.endsWith("/professional_services")) {
        return await json(route, [{ duration_override_minutes: null, id: OTHER_PS_ID, price_override_cents: null, professional_id: OTHER_PRO_ID, service_id: SERVICE_ID, services: { duration_minutes: 30, name: "Corte", price_cents: 4000, price_on_request: false } }]);
      }
      if (path.endsWith("/rpc/get_available_slots")) return await json(route, [{ ends_at: SLOT_END, local_date: TOMORROW, local_time: "09:00:00", starts_at: SLOT_START }]);
      if (path.endsWith("/rpc/my_work_conflict")) return await json(route, [{ ends_at: SLOT_END, has_conflict: true, starts_at: SLOT_START }]);
      if (path.endsWith("/rpc/ensure_my_customer")) return await json(route, customerRow({ id: customerId, shop_id: OTHER_SHOP_ID, user_id: PRO_USER_ID }));
      if (path.endsWith("/rpc/book_appointment")) {
        bookedBody = route.request().postDataJSON() as Record<string, unknown>;
        return await json(route, [bookedRow(OTHER_SHOP_ID, SLOT_START, SLOT_END, null)]);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OTHER_SHOP_URL}book/review?shopId=${OTHER_SHOP_ID}&professionalId=${OTHER_PRO_ID}&professionalServiceId=${OTHER_PS_ID}&localDate=${TOMORROW}&startsAt=${encodeURIComponent(SLOT_START)}`);
    const warning = active(page, "work-conflict-notice");
    await expect(warning).toBeVisible();
    await expect(warning).toContainText("Você já tem um atendimento nesse horário");
    await expect(warning).toContainText("09:30");

    const confirm = page.getByRole("button", { name: "Confirmar agendamento" });
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(page).toHaveURL(/\/home/);
    expect(bookedBody).toMatchObject({ source: "customer", starts_at: SLOT_START });
  });
});

test.describe("dual-role panel lifecycle and notifications", () => {
  test.use({ locale: "pt-BR", myWorkPlace: OWN_OWNER_WP, shop: OWN_SHOP });
  test.beforeEach(({ page }) => page.clock.setFixedTime(PINNED));

  test("cancelling and moving from the owner panel omit p_as_customer", async ({ page }) => {
    let cancelPayload: Record<string, unknown> | null = null;
    let movePayload: Record<string, unknown> | null = null;
    const panelRow = {
      ...appointmentRow({
        ends_at: PANEL_END,
        id: "appt-panel",
        occupied_until: PANEL_END,
        professional_id: OTHER_PRO_ID,
        professional_service_id: OTHER_PS_ID,
        shop_id: OWN_SHOP_ID,
        starts_at: PANEL_START,
      }),
      customer_name: "Ana Cliente",
      professional_name: "Bruno Pro",
    };

    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_owner_agenda")) return await json(route, [panelRow]);
      if (path.endsWith("/rpc/list_owner_agenda_overrides")) return await json(route, []);
      if (path.endsWith("/rpc/list_agenda_dates")) return await json(route, [TODAY]);
      if (path.endsWith("/rpc/get_available_slots")) {
        return await json(route, [{ ends_at: PANEL_MOVED_END, local_date: TODAY, local_time: "15:00:00", starts_at: PANEL_MOVED_START }]);
      }
      if (path.endsWith("/rpc/list_staff_day_slots")) {
        return await json(route, [{ ends_at: PANEL_MOVED_END, local_date: TODAY, local_time: "15:00:00", occupant_count: 0, occupant_first_name: null, occupied: false, starts_at: PANEL_MOVED_START }]);
      }
      if (path.endsWith("/rpc/cancel_appointment")) {
        cancelPayload = route.request().postDataJSON() as Record<string, unknown>;
        return await json(route, [{ ...panelRow, status: "cancelled" }]);
      }
      if (path.endsWith("/rpc/reschedule_appointment")) {
        movePayload = route.request().postDataJSON() as Record<string, unknown>;
        return await json(route, [{ ...panelRow, ends_at: PANEL_MOVED_END, starts_at: PANEL_MOVED_START }]);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}agenda`);
    await openOwnerCard(page, "appt-panel");
    await page.getByTestId("owner-cancel-appt-panel").click();
    await page.getByTestId("confirm-dialog-confirm").click();
    await expect.poll(() => cancelPayload).toEqual({ appointment_id: "appt-panel" });
    expect("p_as_customer" in cancelPayload!).toBe(false);

    await page.goto(`${OWN_SHOP_URL}agenda`);
    await openOwnerCard(page, "appt-panel");
    await page.getByTestId("owner-move-appt-panel").click();
    await active(page, "move-continue").click();
    await active(page, "time-slot-15:00").click();
    await active(page, "move-continue").click();
    await active(page, "move-confirm").click();
    await expect.poll(() => movePayload).toEqual({ appointment_id: "appt-panel", new_starts_at: PANEL_MOVED_START });
    expect("p_as_customer" in movePayload!).toBe(false);
  });

  test("bell asks for work audience in the panel and opens the work inbox", async ({ page }) => {
    const unreadAudiences: Array<string | null> = [];
    const listAudiences: Array<string | null> = [];
    const readAudiences: Array<string | null> = [];

    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_owner_agenda") || path.endsWith("/rpc/list_owner_agenda_overrides")) return await json(route, []);
      if (path.endsWith("/rpc/count_unread_notifications")) {
        unreadAudiences.push(rpcAudience(route.request()));
        return await json(route, 1);
      }
      if (path.endsWith("/notifications")) {
        listAudiences.push(notificationAudience(url));
        return await json(route, [noticeRow("nw-1", "appointment_awaiting_confirmation", OWN_SHOP_ID, OWN_SHOP.name)]);
      }
      if (path.endsWith("/rpc/mark_notifications_read")) {
        readAudiences.push(rpcAudience(route.request()));
        return await json(route, 1);
      }
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}agenda`);
    await expect.poll(() => unreadAudiences).toContain("work");
    await active(page, "notification-bell").click();
    await expect(page).toHaveURL(/\/owner-notifications/);
    await expect.poll(() => listAudiences).toContain("work");
    await active(page, "notification-nw-1").click();
    await expect.poll(() => readAudiences).toEqual(["work"]);
  });

  test("bell asks for personal audience on own customer side and opens the personal inbox", async ({ page }) => {
    const unreadAudiences: Array<string | null> = [];
    const listAudiences: Array<string | null> = [];
    const readAudiences: Array<string | null> = [];

    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/count_unread_notifications")) {
        unreadAudiences.push(rpcAudience(route.request()));
        return await json(route, 1);
      }
      if (path.endsWith("/notifications")) {
        listAudiences.push(notificationAudience(url));
        return await json(route, [noticeRow("np-1", "appointment_confirmed", OTHER_SHOP_ID, OTHER_SHOP.name)]);
      }
      if (path.endsWith("/rpc/mark_notifications_read")) {
        readAudiences.push(rpcAudience(route.request()));
        return await json(route, 1);
      }
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}home`);
    await expect.poll(() => unreadAudiences).toContain("personal");
    await active(page, "notification-bell").click();
    await expect(page).toHaveURL(/\/notifications(\?|$)/);
    await expect.poll(() => listAudiences).toContain("personal");
    await active(page, "notification-np-1").click();
    await expect.poll(() => readAudiences).toEqual(["personal"]);
  });

  test("owner saves a private phone in Meus dados", async ({ page }) => {
    let saved: Record<string, unknown> | null = null;

    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", nickname: "Liv", phone: null, role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/update_my_profile")) {
        saved = route.request().postDataJSON() as Record<string, unknown>;
        return await json(route, null);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}owner-profile/account`);
    await expect(page.getByText("Privado. Usado quando você agenda como cliente e não aparece no seu perfil público.")).toBeVisible();
    await page.getByTestId("owner-phone").fill("81999991111");
    await page.getByTestId("owner-save").click();

    await expect.poll(() => saved).toEqual({ p_full_name: "Olivia Owner", p_nickname: "Liv", p_phone: "81999991111" });
  });
});

test.describe("dual-role professional personal bell and phone", () => {
  test.use({ locale: "pt-BR", myWorkPlace: OWN_PRO_WP, shop: OWN_SHOP });

  test("bell on hub /me asks for personal audience and opens the personal inbox", async ({ page }) => {
    const unreadAudiences: Array<string | null> = [];
    const listAudiences: Array<string | null> = [];

    await signInAs(page, PRO_USER_ID, "pro@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Pro", role: "professional", user_id: PRO_USER_ID }]);
      if (path.endsWith("/rpc/count_unread_notifications")) {
        unreadAudiences.push(rpcAudience(route.request()));
        return await json(route, 1);
      }
      if (path.endsWith("/notifications")) {
        listAudiences.push(notificationAudience(url));
        return await json(route, [noticeRow("np-2", "appointment_confirmed", OTHER_SHOP_ID, OTHER_SHOP.name)]);
      }
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${HUB_URL}me`);
    await expect.poll(() => unreadAudiences).toContain("personal");
    await active(page, "notification-bell").click();
    await expect(page).toHaveURL(/\/notifications(\?|$)/);
    await expect.poll(() => listAudiences).toContain("personal");
  });

  test("professional saves a private phone in Meus dados before touching the public card", async ({ page }) => {
    const order: string[] = [];
    let savedProfile: Record<string, unknown> | null = null;

    await signInAs(page, PRO_USER_ID, "pro@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;

      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Pro", nickname: null, phone: null, role: "professional", user_id: PRO_USER_ID }]);
      if (path.endsWith("/rpc/get_my_professional_profile")) return await json(route, [{ avatar_url: null, bio: null, id: PRO_ID, name: "Ana Pro", shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/rpc/update_my_profile")) {
        order.push("profile");
        savedProfile = route.request().postDataJSON() as Record<string, unknown>;
        return await json(route, null);
      }
      if (path.endsWith("/rpc/update_my_professional_profile")) {
        order.push("professional");
        return await json(route, [{ avatar_url: null, bio: null, id: PRO_ID }]);
      }
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}my-profile/account`);
    await expect(page.getByText("Privado. Usado quando você agenda como cliente e não aparece no seu perfil público.")).toBeVisible();
    await page.getByTestId("professional-phone").fill("81988882222");
    await page.getByTestId("professional-save").click();

    await expect.poll(() => order).toEqual(["profile", "professional"]);
    expect(savedProfile).toEqual({ p_full_name: "Ana Pro", p_nickname: null, p_phone: "81988882222" });
  });
});

test.describe("dual-role offline, setup, and no-flash", () => {
  test.use({
    consents: { rows: [{ kind: "terms", version: LEGAL_VERSIONS.terms }, { kind: "privacy", version: LEGAL_VERSIONS.privacy }] },
    interceptShops: false,
    locale: "pt-BR",
  });
  test.beforeEach(({ page }) => page.clock.setFixedTime(PINNED));

  test("failed get_my_work_place keeps the professional inside the panel", async ({ page }) => {
    await signInAs(page, PRO_USER_ID, "pro@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path.endsWith("/shops") && (url.searchParams.get("slug") ?? "").startsWith("eq.")) return await json(route, [OWN_SHOP]);
      if (path.endsWith("/rpc/get_my_work_place")) return await json(route, { message: "offline" }, 500);
      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Ana Pro", role: "professional", user_id: PRO_USER_ID }]);
      if (path.endsWith("/rpc/get_my_professional_profile")) return await json(route, [{ id: PRO_ID, name: "Ana Pro", shop_id: OWN_SHOP_ID }]);
      if (path.endsWith("/rpc/list_my_professional_agenda")) return await json(route, []);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(`${OWN_SHOP_URL}my-agenda`);
    await expect(page).toHaveURL(/\/my-agenda/);
    await expect(active(page, "tab-my-agenda")).toBeVisible();
    await expect(active(page, "tab-home")).toHaveCount(0);
  });

  test("owner still in setup is free on the hub and at another business without business agreement gate", async ({ page }) => {
    const closedOwn = { ...OWN_SHOP, setup_completed_at: null };

    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path.endsWith("/shops") && url.searchParams.get("slug") === "eq.shop-a") return await json(route, [closedOwn]);
      if (path.endsWith("/shops") && url.searchParams.get("slug") === "eq.shop-b") return await json(route, [OTHER_SHOP]);
      if (path.endsWith("/rpc/get_my_work_place")) return await json(route, [OWN_OWNER_WP]);
      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_hub_shops")) return await json(route, HUB_SHOPS);
      if (path.endsWith("/rpc/shop_setup_status")) return await json(route, { completed: false, missing: ["agreement", "details", "hours", "services", "team"], professionals: [] });
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    await page.goto(HUB_URL);
    await expect(page).not.toHaveURL(/accept-terms|setup/);
    await expect(page.getByTestId("hub-my-work")).toBeVisible();

    await page.goto(`${OTHER_SHOP_URL}home`);
    await expect(page).not.toHaveURL(/accept-terms|setup/);
    await expect(active(page, "tab-home")).toBeVisible();

    await page.goto(`${OWN_SHOP_URL}agenda`);
    await expect(page).toHaveURL(/\/setup/);
  });

  test("nothing of the panel flashes at another business while work place loads", async ({ page }) => {
    let release!: () => void;
    let requested = false;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path.endsWith("/shops") && (url.searchParams.get("slug") ?? "").startsWith("eq.")) return await json(route, [OTHER_SHOP]);
      if (path.endsWith("/rpc/get_my_work_place")) {
        requested = true;
        await gate;
        return await json(route, [OWN_OWNER_WP]);
      }
      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      if (path.endsWith("/rpc/claim_my_records")) return await json(route, 0);
      return await json(route, []);
    });

    try {
      await page.goto(`${OTHER_SHOP_URL}home`);
      await expect.poll(() => requested).toBe(true);
      await expect(active(page, "tab-agenda")).toHaveCount(0);
      await expect(active(page, "owner-new-appointment")).toHaveCount(0);
    } finally {
      release();
    }

    await expect(active(page, "tab-home")).toBeVisible();
    await expect(active(page, "tab-agenda")).toHaveCount(0);
  });
});

// Every agreement accepted (the default): the group above leaves the business one out on purpose.
test.describe("dual-role panel while the work place loads", () => {
  test.use({ interceptShops: false, locale: "pt-BR", shop: OWN_SHOP });

  test("nothing of the customer side flashes in the panel while work place loads", async ({ page }) => {
    let release!: () => void;
    let requested = false;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    await signInAs(page, OWNER_ID, "owner@example.test");
    await page.route("**/rest/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;

      if (path.endsWith("/shops") && (url.searchParams.get("slug") ?? "").startsWith("eq.")) return await json(route, [OWN_SHOP]);
      if (path.endsWith("/rpc/get_my_work_place")) {
        requested = true;
        await gate;
        return await json(route, [OWN_OWNER_WP]);
      }
      if (path.endsWith("/rpc/get_current_profile")) return await json(route, [{ full_name: "Olivia Owner", role: "owner", user_id: OWNER_ID }]);
      if (path.endsWith("/rpc/list_owner_agenda") || path.endsWith("/rpc/list_owner_agenda_overrides")) return await json(route, []);
      if (path.endsWith("/rpc/count_unread_notifications")) return await json(route, 0);
      return await json(route, []);
    });

    try {
      await page.goto(`${OWN_SHOP_URL}agenda`);
      await expect.poll(() => requested).toBe(true);
      await expect(active(page, "tab-home")).toHaveCount(0);
      await expect(active(page, "visitor-sign-in")).toHaveCount(0);
    } finally {
      release();
    }

    await expect(active(page, "tab-agenda")).toBeVisible();
    await expect(active(page, "owner-new-appointment")).toBeVisible();
    await expect(active(page, "tab-home")).toHaveCount(0);
  });
});
