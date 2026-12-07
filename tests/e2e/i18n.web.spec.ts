import { expect, test } from "./fixtures";

import { appointmentRow, isHistoryQuery, json, mockCustomerRest, signInAsCustomer } from "./customer-helpers";

test.describe("Portuguese device", () => {
  test.use({ locale: "pt-BR" });

  test("auth screens follow the device language", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Esqueci minha senha" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");

    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page.getByRole("heading", { name: "Criar conta" })).toBeVisible();
    await page.getByTestId("signup-name").fill("Ana Silva");
    await page.getByTestId("signup-email").fill("ana@example.test");
    await page.getByTestId("signup-password").fill("correct-password");
    await page.getByTestId("signup-confirm-password").fill("correct-password");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page.getByText("Aceite os termos e a política de privacidade para continuar.")).toBeVisible();
  });

  test("the legal page is in Portuguese", async ({ page }) => {
    await page.goto("/legal");
    await expect(page.getByRole("heading", { name: "Política de Privacidade", level: 1 })).toBeVisible();
    await expect(page.getByText("Versão 2026-11-26")).toBeVisible();
  });
});

test.describe("Spanish device", () => {
  test.use({ locale: "es-ES" });

  test("auth screens follow the device language", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible();
    await expect(page.getByRole("button", { name: "¿Olvidaste tu contraseña?" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
  });
});

async function mockAppointments(page: import("@playwright/test").Page) {
  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    if (url.pathname.endsWith("/appointments")) {
      await json(route, isHistoryQuery(url) ? [] : [appointmentRow()]);
      return true;
    }
  });
}

test.describe("Portuguese customer", () => {
  test.use({ locale: "pt-BR" });

  test("home, agenda and profile are in Portuguese", async ({ page }) => {
    await mockAppointments(page);

    await page.goto("/home");
    await expect(page.getByRole("heading", { name: "Olá, Browser" })).toBeVisible();
    await expect(page.getByText("Seu próximo agendamento")).toBeVisible();
    await expect(page.getByTestId("tab-appointments")).toHaveAttribute("aria-label", "Agenda");
    await expect(page.getByTestId("tab-book")).toHaveAttribute("aria-label", "Agendar");

    await page.getByTestId("tab-appointments").click();
    await expect(page.getByTestId("agenda-segment-upcoming")).toContainText("Próximos");
    await expect(page.getByTestId("agenda-segment-history")).toContainText("Histórico");
    await expect(page.getByTestId("appointment-card-appointment-upcoming").getByText("Agendado")).toBeVisible();

    await page.getByTestId("tab-profile").click();
    await expect(page.getByTestId("menu-account")).toContainText("Meus dados");
    await expect(page.getByTestId("menu-security")).toContainText("Segurança");
    await page.getByTestId("menu-settings").click();
    await expect(page.getByTestId("profile-signout")).toContainText("Sair");
  });

  test("the calendar strip uses Portuguese weekday names", async ({ page }) => {
    await mockAppointments(page);

    await page.goto("/appointments");
    await expect(page.locator('[data-testid^="calendar-strip-day-"]').first()).toContainText(/seg|ter|qua|qui|sex|sáb|dom/i);
  });

  test("a booking error is translated", async ({ page }) => {
    await signInAsCustomer(page);
    await mockCustomerRest(page, async (route, url) => {
      if (url.pathname.endsWith("/professional_services")) {
        await json(route, [{ duration_override_minutes: null, id: "33333333-3333-4333-8333-333333333333", price_override_cents: null, service_id: "s", services: { duration_minutes: 30, name: "Corte", price_cents: 4000 } }]);
        return true;
      }
      if (url.pathname.endsWith("/rpc/get_available_slots")) {
        await json(route, [{ ends_at: "2099-01-01T12:30:00Z", local_date: "2099-01-01", local_time: "09:00:00", starts_at: "2099-01-01T12:00:00Z" }]);
        return true;
      }
      if (url.pathname.endsWith("/rpc/book_appointment")) {
        await json(route, { code: "23P01", message: "overlap" }, 409);
        return true;
      }
    });

    await page.goto("/book");
    await page.getByRole("button", { name: "Browser Professional" }).click();
    await page.getByRole("button", { name: "Corte" }).click();
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
    await page.getByRole("button", { name: "09:00" }).click();
    await page.getByRole("button", { name: "Ir para o checkout" }).click();
    await page.getByRole("button", { name: "Confirmar agendamento" }).click();

    await expect(page.getByText("Esse horário não está mais disponível.")).toBeVisible();
  });
});

test.describe("Spanish customer", () => {
  test.use({ locale: "es-ES" });

  test("home and agenda are in Spanish", async ({ page }) => {
    await mockAppointments(page);

    await page.goto("/home");
    await expect(page.getByRole("heading", { name: "Hola, Browser" })).toBeVisible();
    await expect(page.getByTestId("tab-book")).toHaveAttribute("aria-label", "Reservar");

    await page.getByTestId("tab-appointments").click();
    await expect(page.getByTestId("agenda-segment-upcoming")).toContainText("Próximas");
    await expect(page.getByTestId("appointment-card-appointment-upcoming").getByText("Programada")).toBeVisible();
  });
});

async function signInAsOwner(page: import("@playwright/test").Page, handler?: Parameters<typeof mockCustomerRest>[1]) {
  await signInAsCustomer(page);
  await page.route("**/rest/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (handler && (await handler(route, url)) === true) return;
    if (url.pathname.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Browser Owner", role: "owner", user_id: "55555555-5555-4555-8555-555555555555" }]);
    if (url.pathname.endsWith("/shops")) return json(route, [{ id: "11111111-1111-4111-8111-111111111111", name: "Browser Shop" }]);
    if (url.pathname.endsWith("/rpc/list_owner_professionals")) return json(route, [{ active: true, archived_at: null, id: "22222222-2222-4222-8222-222222222222", name: "Browser Professional", shop_id: "11111111-1111-4111-8111-111111111111", user_id: null }]);
    if (url.pathname.endsWith("/working_periods") || url.pathname.endsWith("/schedule_overrides")) return json(route, []);
    await route.abort();
  });
}

test.describe("Portuguese owner", () => {
  test.use({ locale: "pt-BR" });

  test("the owner tabs, manage menu and account are in Portuguese", async ({ page }) => {
    await signInAsOwner(page);

    await page.goto("/");
    await expect(page.getByTestId("tab-revenue")).toHaveAttribute("aria-label", "Receita");
    await page.getByTestId("tab-manage").click();
    await expect(page.getByRole("heading", { name: "Gerenciar" })).toBeVisible();
    await expect(page.getByTestId("menu-schedule")).toContainText("Gerenciar horários");

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Browser Owner" })).toBeVisible();
    await expect(page.getByTestId("menu-settings")).toContainText("Configurações");
    await page.getByTestId("menu-settings").click();
    await expect(page.getByTestId("menu-language")).toContainText("Idioma");
  });

  test("the owner schedule screen is in Portuguese", async ({ page }) => {
    await signInAsOwner(page);

    await page.goto("/schedule");
    await expect(page.getByRole("heading", { name: "Horários" })).toBeVisible();
    await expect(page.getByText("Profissional selecionado: Browser Professional")).toBeVisible();
    await expect(page.getByRole("button", { name: "Browser Professional (selecionado)" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Adicionar período de trabalho" })).toBeVisible();
  });
});

test.describe("Unsupported device language", () => {
  test.use({ locale: "fr-FR" });

  test("falls back to Portuguese", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  });
});
