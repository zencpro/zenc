import {
  bookPackageItem, endPackage, getCustomerPackage, listActivePackages, listCustomerPackages, listPackages, savePackage, sellPackage, setPackageActive, setPackagePaid,
} from "../../src/features/packages/api";
import { toDomainError } from "../../src/lib/errors/domain-errors";
import { en } from "../../src/i18n/locales/en";
import { es } from "../../src/i18n/locales/es";
import { pt } from "../../src/i18n/locales/pt";

const packageRow = {
  active: true, description: "Dia da noiva", id: "p1", items: [{ price_cents: 5000, quantity: 2, service_id: "s1", service_name: "Corte" }], name: "Noiva", normal_cents: 10000, price_cents: 8000, validity_days: 60,
};

describe("catalogue", () => {
  it("lists the owner's packages and maps the rows", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [packageRow], error: null });

    expect(await listPackages({ rpc } as never, "shop1")).toEqual([
      { active: true, description: "Dia da noiva", id: "p1", items: [{ priceCents: 5000, quantity: 2, serviceId: "s1", serviceName: "Corte" }], name: "Noiva", normalCents: 10000, priceCents: 8000, validityDays: 60 },
    ]);
    expect(rpc).toHaveBeenCalledWith("list_packages", { target_shop_id: "shop1" });
  });

  it("lists the active catalogue", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ ...packageRow, description: null, validity_days: null }], error: null });
    const [first] = await listActivePackages({ rpc } as never, "shop1");

    expect(first).toMatchObject({ description: null, validityDays: null });
    expect(rpc).toHaveBeenCalledWith("list_active_packages", { p_shop_id: "shop1" });
  });

  it("saves a package with its items (create and edit) and trims the text", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: "p9", error: null });

    expect(await savePackage({ rpc } as never, { active: true, description: " ", id: null, items: [{ quantity: 2, serviceId: "s1" }], name: " Noiva ", priceCents: 8000, shopId: "shop1", validityDays: null })).toBe("p9");
    expect(rpc).toHaveBeenLastCalledWith("save_package", {
      target_active: true, target_description: null, target_items: [{ quantity: 2, service_id: "s1" }], target_name: "Noiva", target_package_id: null, target_price_cents: 8000, target_shop_id: "shop1", target_validity_days: null,
    });
    await savePackage({ rpc } as never, { active: false, description: "Texto", id: "p1", items: [{ quantity: 1, serviceId: "s2" }], name: "Noiva", priceCents: 1, shopId: "shop1", validityDays: 30 });
    expect(rpc).toHaveBeenLastCalledWith("save_package", expect.objectContaining({ target_active: false, target_description: "Texto", target_package_id: "p1", target_validity_days: 30 }));
  });

  it("activates and deactivates", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: null });

    await setPackageActive({ rpc } as never, "p1", false);
    expect(rpc).toHaveBeenCalledWith("set_package_active", { target_active: false, target_package_id: "p1" });
  });
});

const soldRow = {
  activated_at: "2026-12-01T10:00:00Z", customer_id: "c1", customer_name: "Ana", expires_on: "2027-01-30", id: "cp1", items: [{ booked: 1, completed: 1, item_id: "i1", quantity: 1, remaining: 0, service_id: "s1", service_name: "Corte" }],
  name: "Noiva", no_show_count: 1, package_id: "p1", paid_at: null, price_cents: 8000, remaining_total: 2, status: "active", total_units: 3,
};

describe("sold packages", () => {
  it("lists with the optional filters", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [soldRow], error: null });
    const [first] = await listCustomerPackages({ rpc } as never, { customerId: "c1", shopId: "shop1", status: "active" });

    expect(first).toEqual({
      activatedAt: "2026-12-01T10:00:00Z", customerId: "c1", customerName: "Ana", expiresOn: "2027-01-30", id: "cp1",
      items: [{ booked: 1, completed: 1, itemId: "i1", quantity: 1, remaining: 0, serviceId: "s1", serviceName: "Corte" }],
      name: "Noiva", noShowCount: 1, packageId: "p1", paidAt: null, priceCents: 8000, remainingTotal: 2, status: "active", totalUnits: 3,
    });
    expect(rpc).toHaveBeenCalledWith("list_customer_packages", { p_customer_id: "c1", p_shop_id: "shop1", p_status: "active" });
    await listCustomerPackages({ rpc } as never, { shopId: "shop1" });
    expect(rpc).toHaveBeenLastCalledWith("list_customer_packages", { p_customer_id: null, p_shop_id: "shop1", p_status: null });
  });

  it("opens the detail with the package's appointments", async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: { ...soldRow, appointments: [{ id: "a1", price_cents: 8000, professional_id: "b1", professional_name: "Ana", service_id: "s1", service_name: "Corte", starts_at: "2026-12-03T13:00:00Z", status: "completed" }], validity_days: 60 },
      error: null,
    });
    const detail = await getCustomerPackage({ rpc } as never, "cp1");

    expect(detail.validityDays).toBe(60);
    expect([detail.noShowCount, detail.remainingTotal, detail.totalUnits]).toEqual([0, 0, 1]);
    expect(detail.appointments).toEqual([{ id: "a1", priceCents: 8000, professionalId: "b1", professionalName: "Ana", serviceId: "s1", serviceName: "Corte", startsAt: "2026-12-03T13:00:00Z", status: "completed" }]);
    expect(rpc).toHaveBeenCalledWith("get_customer_package", { target_id: "cp1" });
    await getCustomerPackage({ rpc } as never, "cp1", true);
    expect(rpc).toHaveBeenLastCalledWith("get_customer_package", { p_as_customer: true, target_id: "cp1" });
  });

  it("sells, books the next item, marks paid and ends", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [soldRow], error: null });

    await sellPackage({ rpc } as never, { customerId: "c1", notes: " Noiva ", packageId: "p1", professionalServiceId: "ps1", startsAt: "2026-12-03T13:00:00Z" });
    expect(rpc).toHaveBeenLastCalledWith("sell_package", { target_customer_id: "c1", target_notes: "Noiva", target_package_id: "p1", target_professional_service_id: "ps1", target_starts_at: "2026-12-03T13:00:00Z" });
    await bookPackageItem({ rpc } as never, { customerPackageId: "cp1", professionalServiceId: "ps2", startsAt: "2026-12-04T13:00:00Z" });
    expect(rpc).toHaveBeenLastCalledWith("book_package_item", { target_customer_package_id: "cp1", target_notes: null, target_professional_service_id: "ps2", target_starts_at: "2026-12-04T13:00:00Z" });
    await bookPackageItem({ rpc } as never, { asCustomer: true, customerPackageId: "cp1", professionalServiceId: "ps2", startsAt: "2026-12-04T13:00:00Z" });
    expect(rpc).toHaveBeenLastCalledWith("book_package_item", { p_as_customer: true, target_customer_package_id: "cp1", target_notes: null, target_professional_service_id: "ps2", target_starts_at: "2026-12-04T13:00:00Z" });
    await setPackagePaid({ rpc } as never, "cp1", true);
    expect(rpc).toHaveBeenLastCalledWith("set_package_paid", { target_customer_package_id: "cp1", target_paid: true });
    await endPackage({ rpc } as never, "cp1");
    expect(rpc).toHaveBeenLastCalledWith("end_package", { target_customer_package_id: "cp1" });
  });
});

describe("errors", () => {
  it.each([
    ["P0047", "PACKAGE_INVALID"],
    ["P0048", "PACKAGE_NOT_AVAILABLE"],
    ["P0049", "PACKAGE_ITEM_EXHAUSTED"],
    ["P0050", "PACKAGE_EXPIRED"],
    ["P0051", "PACKAGE_FORBIDDEN"],
    ["P0052", "PACKAGE_REQUEST_DUPLICATE"],
  ])("%s maps to %s", (sqlstate, code) => {
    expect(toDomainError({ code: sqlstate }).code).toBe(code);
  });

  it("rejects with the mapped error", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "P0049" } });

    await expect(bookPackageItem({ rpc } as never, { customerPackageId: "cp1", professionalServiceId: "ps1", startsAt: "x" })).rejects.toMatchObject({ code: "PACKAGE_ITEM_EXHAUSTED" });
  });

  it.each(["PACKAGE_INVALID", "PACKAGE_NOT_AVAILABLE", "PACKAGE_ITEM_EXHAUSTED", "PACKAGE_EXPIRED", "PACKAGE_FORBIDDEN", "PACKAGE_REQUEST_DUPLICATE"])("%s has copy in pt, en and es", (code) => {
    for (const resource of [pt, en, es]) expect((resource.errors.codes as Record<string, string>)[code]).toEqual(expect.any(String));
  });
});
