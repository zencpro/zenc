import { expect, test } from "./fixtures";

import { appointmentRow, customerUserId, json, mockCustomerRest, signInAsCustomer } from "./customer-helpers";

const otherShopId = "99999999-9999-4999-8999-999999999999";
const business = (id: string, name: string, slug: string) => ({ address_cep: null, address_city: null, address_city_ibge: null, address_complement: null, address_district: null, address_number: null, address_state: null, address_street: null, id, name, phone: "8133334444", self_booking_enabled: true, slug, timezone: "America/Sao_Paulo", whatsapp: null });
const appointments = [
  appointmentRow({ id: "a-here", professionals: { name: "Ana" }, shops: business("11111111-1111-4111-8111-111111111111", "Shop", "shop-a") }),
  appointmentRow({ id: "a-there", professionals: { name: "Bia" }, service_name_snapshot: "Nails", shop_id: otherShopId, shops: business(otherShopId, "Studio Norte", "shop-b") }),
];
const sold = (id: string, name: string, shop: string, slug: string) => ({ activated_at: "2026-12-01T10:00:00Z", customer_id: "c1", customer_name: "Marina", expires_on: null, id, items: [], name, no_show_count: 0, package_id: null, paid_at: null, price_cents: 100, remaining_total: 2, shop_id: shop, shop_name: shop === otherShopId ? "Studio Norte" : "Shop", shop_slug: slug, status: "active", total_units: 2 });

test("the agenda, packages, inbox and bell show both businesses; another business's action opens its address; looking creates no record", async ({ page }) => {
  const seen: string[] = [];

  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    const path = url.pathname;

    seen.push(path);
    if (path.endsWith("/appointments")) { await json(route, url.searchParams.get("or") ? [] : appointments); return true; }
    if (path.endsWith("/rpc/list_customer_packages")) { await json(route, [sold("pk1", "Combo", "11111111-1111-4111-8111-111111111111", "shop-a"), sold("pk2", "Bridal", otherShopId, "shop-b")]); return true; }
    if (path.endsWith("/rpc/list_active_packages")) { await json(route, []); return true; }
    if (path.endsWith("/notifications")) { await json(route, [{ appointment_id: null, created_at: "2026-12-10T10:00:00Z", id: "n1", kind: "appointment_confirmed", params: {}, read_at: null, shops: { name: "Studio Norte" } }]); return true; }
    if (path.endsWith("/rpc/count_unread_notifications")) { await json(route, 1); return true; }
    if (path.endsWith("/rpc/claim_my_records")) { await json(route, 0); return true; }
    if (path.endsWith("/rpc/get_current_profile") || path.endsWith("/customers") || path.endsWith("/professionals")) return false;
    await json(route, []);
    return true;
  });

  await page.goto("/appointments");
  await expect(page.getByTestId("appointment-card-a-there")).toContainText("Studio Norte");
  await expect(page.getByTestId("appointment-card-a-there")).toContainText("Nails · Bia");

  await page.goto("/me/packages");
  await expect(page.getByTestId("sold-package-pk2")).toContainText("Studio Norte");

  await page.goto("/notifications");
  await expect(page.getByTestId("notification-n1")).toContainText("Studio Norte");

  expect(seen.filter((path) => path.endsWith("/rpc/ensure_my_customer"))).toHaveLength(0);

  await page.goto("/appointments");
  await page.getByTestId("appointment-card-a-there").click();
  await page.getByTestId("appointment-reschedule-a-there").click();
  await expect(page).toHaveURL(/^http:\/\/shop-b\.localhost:\d+\/reschedule\?appointmentId=a-there&/);
});

test("an account whose phone was taken at signup is told on the first screen", async ({ page }) => {
  await signInAsCustomer(page);
  await mockCustomerRest(page, async (route, url) => {
    if (url.pathname.endsWith("/rpc/get_current_profile")) { await json(route, [{ full_name: "Marina", phone: null, phone_taken: true, role: "customer", user_id: customerUserId }]); return true; }
    if (url.pathname.endsWith("/appointments")) { await json(route, []); return true; }
    return false;
  });

  await page.goto("/home");
  await expect(page.getByTestId("phone-taken-notice")).toBeVisible();
  await page.getByTestId("phone-taken-account").click();
  await expect(page).toHaveURL(/\/me\/account/);
});
