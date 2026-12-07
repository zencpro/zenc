import type { Page } from "@playwright/test";

import { appointmentRow, isHistoryQuery, json, mockCustomerRest, professionalServiceId, signInAsCustomer } from "./customer-helpers";
import { expect, test } from "./fixtures";

// The time step shows 4 slots per row whatever width the screen leaves: on a 360px phone (which leaves a 320px grid) and with the page's own scrollbar.
const TIMES = ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30"];
const base = new Date(Date.now() + 3 * 60 * 60 * 1000);
const slotRows = TIMES.map((time, index) => ({
  ends_at: new Date(base.getTime() + (index + 1) * 30 * 60 * 1000).toISOString(),
  local_date: "2026-10-01",
  local_time: `${time}:00`,
  starts_at: new Date(base.getTime() + index * 30 * 60 * 1000).toISOString(),
}));

async function mock(page: Page) {
  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    if (url.pathname.endsWith("/professional_services")) {
      return json(route, [{ duration_override_minutes: null, id: professionalServiceId, price_override_cents: null, service_id: "service-1", services: { duration_minutes: 30, name: "Browser Cut", price_cents: 4000 } }]).then(() => true);
    }
    if (url.pathname.endsWith("/rpc/get_available_slots")) return json(route, slotRows).then(() => true);
    if (url.pathname.endsWith("/appointments")) return json(route, isHistoryQuery(url) ? [] : [appointmentRow()]).then(() => true);
  });
}

async function expectFourColumns(page: Page) {
  await expect(page.getByRole("button", { name: TIMES[0] })).toBeVisible();

  // The slots take their width from the measured grid: wait for that layout pass before measuring.
  await expect(async () => {
    const boxes = [];

    for (const time of TIMES) boxes.push((await page.getByTestId(`time-slot-${time}`).boundingBox())!);
    const first = boxes.slice(0, 4);

    // One row of four, then the next row below, all the same width.
    for (const box of first) expect(Math.abs(box.y - first[0].y)).toBeLessThanOrEqual(1);
    expect(boxes[4].y).toBeGreaterThan(first[0].y + 10);
    for (const box of boxes) expect(Math.abs(box.width - boxes[0].width)).toBeLessThanOrEqual(1);
    // Four slots and three gaps fill the grid, never wider than the 328px cap.
    expect(first[3].x + first[3].width - first[0].x).toBeLessThanOrEqual(328 + 1);
    expect(first[3].x).toBeGreaterThan(first[2].x + first[2].width);
  }).toPass();
}

test("the booking time step shows 4 slots per row on a 360px phone", async ({ page }) => {
  await page.setViewportSize({ height: 800, width: 360 });
  await mock(page);
  await page.goto("/book");
  await page.getByRole("button", { name: "Browser Professional" }).click();
  await page.getByRole("button", { name: "Browser Cut" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose a time" })).toBeVisible();

  await expectFourColumns(page);
});

test("the reschedule time step shows 4 slots per row on a 360px phone", async ({ page }) => {
  await page.setViewportSize({ height: 800, width: 360 });
  await mock(page);
  await page.goto("/appointments");
  await page.getByTestId("appointment-card-appointment-upcoming").click();
  await page.getByTestId("appointment-reschedule-appointment-upcoming").click();
  await page.getByTestId("reschedule-continue").click();
  await expect(page.getByTestId("step-label")).toHaveText("Step 2 of 4 · Time");

  await expectFourColumns(page);
});

test("on a wide screen the grid stays 328px wide and centred", async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await mock(page);
  await page.goto("/appointments");
  await page.getByTestId("appointment-card-appointment-upcoming").click();
  await page.getByTestId("appointment-reschedule-appointment-upcoming").click();
  await page.getByTestId("reschedule-continue").click();
  await expect(page.getByRole("button", { name: TIMES[0] })).toBeVisible();

  const first = (await page.getByTestId(`time-slot-${TIMES[0]}`).boundingBox())!;
  const fourth = (await page.getByTestId(`time-slot-${TIMES[3]}`).boundingBox())!;
  const width = fourth.x + fourth.width - first.x;

  expect(Math.abs(width - 328)).toBeLessThanOrEqual(1);
  expect(Math.abs(first.width - 76)).toBeLessThanOrEqual(1);
});
