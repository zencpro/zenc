import { expect, test } from "./fixtures";

const shopId = "11111111-1111-4111-8111-111111111111";
const professionalId = "22222222-2222-4222-8222-222222222222";
const ownerId = "33333333-3333-4333-8333-333333333333";

test("an authenticated owner can add and remove schedule records", async ({ page }) => {
  const workingPeriods: Array<Record<string, unknown>> = [];
  const overrides: Array<Record<string, unknown>> = [];

  await page.addInitScript(({ nextOwnerId }) => {
    const now = Math.floor(Date.now() / 1000);
    const token = `eyJhbGciOiJub25lIn0.${btoa(JSON.stringify({ exp: now + 3600, sub: nextOwnerId }))}.`;

    localStorage.setItem("sb-example-auth-token", JSON.stringify({
      access_token: token,
      expires_at: now + 3600,
      expires_in: 3600,
      refresh_token: "e2e-refresh-token",
      token_type: "bearer",
      user: { id: nextOwnerId },
    }));
    localStorage.setItem("sb-127-auth-token", localStorage.getItem("sb-example-auth-token") ?? "");
  }, { nextOwnerId: ownerId });

  await page.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const json = (body: unknown) => route.fulfill({
      body: JSON.stringify(body),
      contentType: "application/json",
      status: 200,
    });

    if (path.endsWith("/rpc/get_current_profile")) {
      await json([{ role: "owner", user_id: ownerId }]);
      return;
    }

    if (path.endsWith("/rpc/list_owner_professionals")) {
      await json([{
        active: true,
        archived_at: null,
        id: professionalId,
        name: "Browser Professional",
        shop_id: shopId,
        user_id: null,
      }]);
      return;
    }

    if (path.endsWith("/shops")) {
      await json([{ id: shopId }]);
      return;
    }

    if (path.endsWith("/working_periods")) {
      if (request.method() === "GET") {
        await json(workingPeriods);
        return;
      }

      if (request.method() === "POST") {
        const input = request.postDataJSON() as Record<string, unknown>;
        const period = { id: "period-1", ...input };
        workingPeriods.push(period);
        await json(period);
        return;
      }

      if (request.method() === "DELETE") {
        workingPeriods.splice(0, workingPeriods.length);
        await json([]);
        return;
      }
    }

    if (path.endsWith("/schedule_overrides")) {
      if (request.method() === "GET") {
        await json(overrides);
        return;
      }

      if (request.method() === "POST") {
        const input = request.postDataJSON() as Record<string, unknown>;
        const override = { id: "override-1", ...input };
        overrides.push(override);
        await json(override);
        return;
      }

      if (request.method() === "DELETE") {
        overrides.splice(0, overrides.length);
        await json([]);
        return;
      }
    }

    await route.abort();
  });

  await page.goto("/schedule");

  await expect(page.getByRole("heading", { name: "Schedule" })).toBeVisible();
  await expect(page.getByText("Selected professional: Browser Professional")).toBeVisible();
  await expect(page.getByRole("button", { name: "Browser Professional (selected)" })).toBeVisible();

  await page.getByTestId("weekday-1").click();
  await page.getByTestId("period-start").fill("09:00");
  await page.getByTestId("period-end").fill("18:00");
  await page.getByRole("button", { name: "Add working period" }).click();
  await expect(page.getByText("Monday · 09:00–18:00")).toBeVisible();
  await page.getByTestId("period-remove-period-1").click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0); // it names what is being removed
  await expect(page.getByText("Monday · 09:00–18:00")).not.toBeVisible();

  await page.getByRole("button", { name: "Extra opening" }).click();
  await expect(page.getByRole("button", { name: "Extra opening (selected)" })).toBeVisible();
  await page.getByTestId("override-date").fill("2026-08-24");
  await page.getByTestId("override-start").fill("16:00");
  await page.getByTestId("override-end").fill("18:00");
  await page.getByRole("button", { name: "Add override" }).click();
  await expect(page.getByText("2026-08-24 · opening · 16:00–18:00")).toBeVisible();
  await page.getByTestId("override-remove-override-1").click();
  await page.getByTestId("confirm-dialog-confirm").click();
  await expect(page.getByTestId("confirm-dialog")).toHaveCount(0); // it names what is being removed
  await expect(page.getByText("2026-08-24 · opening · 16:00–18:00")).not.toBeVisible();
});

test("an owner who serves edits their own lunch break and sees read-only lunch for another professional", async ({ page }) => {
  const otherProfessionalId = "44444444-4444-4444-8444-444444444444";
  const lunchBreaks: Array<{ lunch_end: string; lunch_start: string; professional_id: string }> = [
    { lunch_end: "14:30:00", lunch_start: "13:30:00", professional_id: otherProfessionalId },
  ];
  const lunchCalls: unknown[] = [];

  await page.addInitScript(({ nextOwnerId }) => {
    const now = Math.floor(Date.now() / 1000);
    const token = `eyJhbGciOiJub25lIn0.${btoa(JSON.stringify({ exp: now + 3600, sub: nextOwnerId }))}.`;

    localStorage.setItem("sb-example-auth-token", JSON.stringify({
      access_token: token,
      expires_at: now + 3600,
      expires_in: 3600,
      refresh_token: "e2e-refresh-token",
      token_type: "bearer",
      user: { id: nextOwnerId },
    }));
    localStorage.setItem("sb-127-auth-token", localStorage.getItem("sb-example-auth-token") ?? "");
  }, { nextOwnerId: ownerId });

  await page.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (body: unknown) => route.fulfill({
      body: JSON.stringify(body),
      contentType: "application/json",
      status: 200,
    });

    if (path.endsWith("/rpc/get_current_profile")) return json([{ role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops")) return json([{ id: shopId }]);
    if (path.endsWith("/rpc/list_owner_professionals")) {
      return json([
        { active: true, archived_at: null, id: professionalId, name: "Owner Serving", shop_id: shopId, user_id: ownerId },
        { active: true, archived_at: null, id: otherProfessionalId, name: "Team Member", shop_id: shopId, user_id: null },
      ]);
    }
    if (path.endsWith("/rpc/list_shop_lunch_breaks")) return json(lunchBreaks);
    if (path.endsWith("/rpc/set_my_lunch_break")) {
      const body = request.postDataJSON() as { new_end: string | null; new_start: string | null };
      lunchCalls.push(body);
      const index = lunchBreaks.findIndex((item) => item.professional_id === professionalId);
      if (index >= 0) lunchBreaks.splice(index, 1);
      if (body.new_start && body.new_end) {
        lunchBreaks.push({ lunch_end: `${body.new_end}:00`, lunch_start: `${body.new_start}:00`, professional_id: professionalId });
      }
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith("/working_periods") || path.endsWith("/schedule_overrides")) return json([]);
    await route.abort();
  });

  await page.goto("/schedule");

  await expect(page.getByTestId("owner-schedule-lunch")).toBeVisible();
  await expect(page.getByTestId("schedule-lunch")).toHaveCount(0);
  await page.getByTestId("lunch-start").pressSequentially("1200");
  await page.getByTestId("lunch-end").pressSequentially("1300");
  await page.getByTestId("lunch-save").click();
  await expect.poll(() => lunchCalls).toEqual([{ new_end: "13:00", new_start: "12:00" }]);
  await expect(page.getByTestId("lunch-remove")).toBeVisible();

  await page.getByTestId(`schedule-professional-${otherProfessionalId}`).click();
  await expect(page.getByTestId("owner-schedule-lunch")).toHaveCount(0);
  await expect(page.getByTestId("schedule-lunch")).toContainText("13:30–14:30");
});
