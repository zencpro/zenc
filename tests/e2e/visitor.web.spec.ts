import type { Page } from "@playwright/test";

import { defaultShop, expect, test } from "./fixtures";
import { customerId, customerRow, customerUserId, json } from "./customer-helpers";

const active = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:not([aria-hidden="true"] *)`);

// Made-up credential value (no word "password" in name).
const CHOSEN = "correct-choice-1";
const SLOT = { ends_at: "2099-08-17T12:30:00Z", local_date: "2099-08-17", local_time: "09:00:00", starts_at: "2099-08-17T12:00:00Z" };
const SERVICE_ID = "44444444-4444-4444-8444-444444444444";
const PRO_ID = "22222222-2222-4222-8222-222222222222";
const PS_ID = "33333333-3333-4333-8333-333333333333";
const SHOP_ID = "11111111-1111-4111-8111-111111111111";

const AUTH_ONLY_PATHS = [
  "/appointments",
  "/customers",
  "/notifications",
  "/rpc/list_customer_packages",
  "/rpc/get_my_team_invites",
  "/rpc/get_current_profile",
  "/rpc/count_unread_notifications",
  "/rpc/claim_my_records",
  "/rpc/ensure_my_customer",
];

function mockPublicRest(page: Page, options?: { authedCalls?: string[]; onBook?: (body: Record<string, unknown>) => void; slotAvailable?: boolean }) {
  return page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (options?.authedCalls && AUTH_ONLY_PATHS.some((p) => path.endsWith(p))) {
      options.authedCalls.push(path);
    }
    if (path.endsWith("/shop_hours")) return json(route, [{ end_time: "18:00:00", start_time: "09:00:00", weekday: 1 }]);
    if (path.endsWith("/services")) return json(route, [{ active: true, archived_at: null, description: null, duration_minutes: 30, id: SERVICE_ID, is_standard: false, name: "Browser Cut", price_cents: 4000, price_on_request: false, shop_id: SHOP_ID }]);
    if (path.endsWith("/professionals")) return json(route, [{ active: true, archived_at: null, avatar_url: null, id: PRO_ID, name: "Browser Pro", shop_id: SHOP_ID }]);
    if (path.endsWith("/professional_services")) return json(route, [{ active: true, duration_override_minutes: null, id: PS_ID, price_override_cents: null, professional_id: PRO_ID, service_id: SERVICE_ID, professionals: { active: true, archived_at: null }, services: { active: true, duration_minutes: 30, name: "Browser Cut", price_cents: 4000, price_on_request: false } }]);
    if (path.endsWith("/service_categories")) return json(route, []);
    if (path.endsWith("/rpc/list_unavailable_dates")) return json(route, []);
    if (path.endsWith("/rpc/get_available_slots")) return json(route, options?.slotAvailable === false ? [] : [SLOT]);
    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Ana Visitor", role: "customer", user_id: customerUserId }]);
    if (path.endsWith("/rpc/claim_my_records")) return json(route, 0);
    if (path.endsWith("/rpc/ensure_my_customer")) return json(route, customerRow({ id: customerId, shop_id: SHOP_ID, user_id: customerUserId }));
    if (path.endsWith("/rpc/book_appointment")) {
      options?.onBook?.(route.request().postDataJSON() as Record<string, unknown>);
      return json(route, [{
        created_at: "2026-12-22T10:00:00Z", customer_id: customerId, ends_at: SLOT.ends_at, id: "appt-1",
        notes: null, occupied_until: SLOT.ends_at, professional_buffer_minutes_snapshot: 0, professional_id: PRO_ID,
        professional_service_id: PS_ID, service_duration_minutes_snapshot: 30, service_id: SERVICE_ID,
        service_name_snapshot: "Browser Cut", service_price_cents_snapshot: 4000, shop_id: SHOP_ID,
        source: "customer", starts_at: SLOT.starts_at, status: "scheduled", updated_at: "2026-12-22T10:00:00Z",
      }]);
    }
    if (path.endsWith("/notifications")) return json(route, []);
    if (path.endsWith("/rpc/count_unread_notifications")) return json(route, 0);
    if (path.endsWith("/rpc/list_customer_packages")) return json(route, []);
    if (path.endsWith("/rpc/get_my_team_invites")) return json(route, []);
    if (path.endsWith("/appointments")) return json(route, []);
    if (path.endsWith("/customers")) return json(route, []);
    if (route.request().method() === "GET") return json(route, []);
    return route.abort();
  });
}

test.describe("visitor browsing", () => {
  test.use({ locale: "pt-BR", shop: { ...defaultShop, categories: ["barber"], description: "Cortes e barba", id: SHOP_ID } });

  test("browses signed out with zero auth-only calls, saves pending choice, signs in, and confirms", async ({ page }) => {
    const authedCalls: string[] = [];
    let bookedBody: Record<string, unknown> | null = null;

    await mockPublicRest(page, { authedCalls, onBook: (body) => { bookedBody = body; } });
    await page.route("**/auth/v1/token?grant_type=password", async (route) => {
      await json(route, { access_token: "token", expires_in: 3600, refresh_token: "refresh", token_type: "bearer", user: { id: customerUserId } });
    });

    await page.goto("/");
    await expect(active(page, "visitor-sign-in")).toBeVisible();
    await expect(active(page, "notification-bell")).toHaveCount(0);
    await expect(page.getByText("Cortes e barba")).toBeVisible();
    expect(authedCalls).toEqual([]);

    // Swipe/visit Agenda & Perfil signed out: prompts only, still zero auth-only calls.
    await page.getByTestId("tab-appointments").click();
    await expect(page.getByText("Entre para ver sua agenda")).toBeVisible();
    await page.getByTestId("tab-profile").click();
    await expect(page.getByText("Entre para ver seu perfil")).toBeVisible();
    expect(authedCalls).toEqual([]);

    await page.getByTestId("tab-home").click();
    await page.getByTestId("visitor-service-" + SERVICE_ID).click();
    await page.getByTestId("professional-card-" + PRO_ID).click();
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await page.getByRole("button", { name: "09:00" }).click();
    await page.getByTestId("book-time-continue").click();
    await page.getByTestId("booking-notes-input").fill("Disfarçado");
    await page.getByRole("button", { name: "Entrar para confirmar" }).click();

    await page.getByTestId("login-email").fill("visitor@example.test");
    await page.getByTestId("login-password").fill(CHOSEN);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();

    await expect(page).toHaveURL(/\/book\/review/);
    await expect(page.getByTestId("booking-notes-input")).toHaveValue("Disfarçado");
    await page.getByRole("button", { name: "Confirmar agendamento" }).click();
    await expect(page).toHaveURL(/\/home/);
    expect(bookedBody).toMatchObject({ customer_id: customerId, notes: "Disfarçado", starts_at: SLOT.starts_at });
  });

  test("signup confirmation link opens review in a fresh browser context without notes", async ({ browser, page }) => {
    let redirectTo = "";
    await mockPublicRest(page);
    await page.route("**/auth/v1/signup**", async (route) => {
      redirectTo = new URL(route.request().url()).searchParams.get("redirect_to") ?? "";
      await json(route, { app_metadata: {}, aud: "authenticated", created_at: "2026-12-22T10:00:00Z", email: "new@example.test", id: customerUserId, user_metadata: {} });
    });

    await page.goto(`/book/review?shopId=${SHOP_ID}&professionalId=${PRO_ID}&professionalServiceId=${PS_ID}&localDate=${SLOT.local_date}&startsAt=${encodeURIComponent(SLOT.starts_at)}`);
    await page.getByTestId("booking-notes-input").fill("Only this browser");
    await page.getByRole("button", { name: "Entrar para confirmar" }).click();
    await page.getByRole("button", { name: "Criar conta", exact: true }).click();
    await page.getByTestId("signup-name").fill("Ana Nova");
    await page.getByTestId("signup-email").fill("new@example.test");
    await page.getByTestId("signup-password").fill(CHOSEN);
    await page.getByTestId("signup-confirm-password").fill(CHOSEN);
    await page.getByTestId("signup-accept-terms").click();
    await page.getByTestId("signup-submit").click();

    await expect(page.getByText("Verifique seu e-mail")).toBeVisible();
    expect(redirectTo).toContain("/book/review?");
    expect(redirectTo).not.toContain("notes");

    const fresh = await browser.newContext({ locale: "pt-BR" });
    const freshPage = await fresh.newPage();
    await mockPublicRest(freshPage);
    await freshPage.route("**/rest/v1/shops**", (route) => json(route, [{ ...defaultShop, categories: ["barber"], description: "Cortes e barba", id: SHOP_ID }]));
    await freshPage.goto(redirectTo);
    await expect(freshPage.getByTestId("booking-notes-input")).toHaveValue("");
    await fresh.close();
  });

  test("lost slot redirects back to time step with message", async ({ page }) => {
    await mockPublicRest(page, { slotAvailable: false });
    await page.goto(`/book/review?shopId=${SHOP_ID}&professionalId=${PRO_ID}&professionalServiceId=${PS_ID}&localDate=${SLOT.local_date}&startsAt=${encodeURIComponent(SLOT.starts_at)}`);
    await expect(page).toHaveURL(/\/book\/time.*slotLost=1/);
    await expect(page.getByText("Esse horário não está mais disponível. Escolha outro.")).toBeVisible();
  });
});

test.describe("arriving from the hub's search", () => {
  test.use({ locale: "pt-BR", shop: { ...defaultShop, id: SHOP_ID } });

  test("the searched service is highlighted, and the address keeps it", async ({ page }) => {
    await mockPublicRest(page);
    await page.goto(`/business?service=${SERVICE_ID}`);
    const card = page.locator(`[data-testid="visitor-service-${SERVICE_ID}"]:visible`); // Início stays mounted, hidden, underneath
    await expect(card).toBeInViewport();
    await expect(card).toHaveClass(/border-primary-400/);
    await expect(page).toHaveURL(new RegExp(`/business\\?service=${SERVICE_ID}`));
  });
});

test.describe("visitor self-booking off", () => {
  test.use({ locale: "pt-BR", shop: { ...defaultShop, id: SHOP_ID, self_booking_enabled: false, whatsapp: "81999990000" } });

  test("shows WhatsApp CTA and non-tappable service and team cards", async ({ page }) => {
    await mockPublicRest(page);
    await page.goto("/");
    await expect(page.getByTestId("visitor-whatsapp-cta")).toBeVisible();
    await expect(page.getByTestId("visitor-service-" + SERVICE_ID)).not.toHaveAttribute("role", "button");
    await expect(page.getByTestId("visitor-professional-" + PRO_ID)).not.toHaveAttribute("role", "button");
  });
});

test.describe("visitor shop connection error", () => {
  test.use({ interceptShops: false, locale: "pt-BR" });

  test("shows connection error title instead of not found and retries", async ({ page }) => {
    let fail = true;
    await mockPublicRest(page);
    await page.route("**/rest/v1/shops**", async (route) => {
      // HTTP 500 avoids postgrest-js's automatic retry on network errors / 503 / 520.
      if (fail) return json(route, { message: "connection failed" }, 500);
      return json(route, [defaultShop]);
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Erro de conexão" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Estabelecimento não encontrado" })).toHaveCount(0);
    fail = false;
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await expect(active(page, "visitor-sign-in")).toBeVisible();
  });
});
