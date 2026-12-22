import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import i18n from "../../src/i18n";

import { requestPackage } from "../../src/features/packages/api";
import { isCurrentPackage, openItems, packageSummary } from "../../src/features/packages/customer/summary";
import { useActivePackages, useMyPackages } from "../../src/features/packages/customer/use-my-packages";
import type { SoldPackage } from "../../src/features/packages/types";

const mockRpc = jest.fn();

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1" } }) }));

const sold = (over: Partial<SoldPackage> = {}): SoldPackage => ({
  activatedAt: "2026-12-01T10:00:00Z", customerId: "c1", customerName: "Ana", expiresOn: "2027-02-15", id: "cp1",
  items: [
    { booked: 1, completed: 1, itemId: "i1", quantity: 1, remaining: 0, serviceId: "s1", serviceName: "Corte" },
    { booked: 0, completed: 0, itemId: "i2", quantity: 3, remaining: 3, serviceId: "s2", serviceName: "Barba" },
  ],
  name: "Noiva", noShowCount: 0, packageId: "p1", paidAt: null, priceCents: 8000, remainingTotal: 3, status: "active", totalUnits: 4, ...over,
});

const t = i18n.getFixedT("pt");

beforeAll(async () => i18n.changeLanguage("pt"));

describe("requestPackage", () => {
  it("calls request_package with the first booking and returns the pending package", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ ...sold({ status: "pending" }), customer_id: "c1", customer_name: "Ana", items: [], status: "pending", price_cents: 8000 }], error: null });

    await requestPackage({ rpc } as never, { notes: " ", packageId: "p1", professionalServiceId: "ps1", startsAt: "2026-12-03T13:00:00Z" });
    expect(rpc).toHaveBeenCalledWith("request_package", { target_notes: null, target_package_id: "p1", target_professional_service_id: "ps1", target_starts_at: "2026-12-03T13:00:00Z" });
  });

  it("maps the duplicate request to its error", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "P0052" } });

    await expect(requestPackage({ rpc } as never, { packageId: "p1", professionalServiceId: "ps1", startsAt: "x" })).rejects.toMatchObject({ code: "PACKAGE_REQUEST_DUPLICATE" });
  });
});

describe("summary helpers", () => {
  it("openItems keeps the items with something left", () => {
    expect(openItems(sold()).map((item) => item.serviceName)).toEqual(["Barba"]);
  });

  it("isCurrentPackage is true for active and pending only", () => {
    expect(["pending", "active", "completed", "ended", "expired"].map((status) => isCurrentPackage({ status } as SoldPackage))).toEqual([true, true, false, false, false]);
  });

  it("writes the one-line summary: remaining and expiry, or 'Aguardando confirmação'", () => {
    expect(packageSummary(t, "pt", sold())).toBe("Noiva · faltam 3 serviços · válido até 15/02/2027");
    expect(packageSummary(t, "pt", sold({ expiresOn: null, remainingTotal: 1 }))).toBe("Noiva · falta 1 serviço");
    expect(packageSummary(t, "pt", sold({ status: "pending" }))).toBe("Noiva · Aguardando confirmação");
  });
});

describe("hooks", () => {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, children);

  beforeEach(() => mockRpc.mockReset());

  it("useMyPackages lists the signed-in customer's packages of every business", async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    const { result } = await renderHook(() => useMyPackages(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockRpc).toHaveBeenCalledWith("list_customer_packages", { p_customer_id: null, p_shop_id: null, p_status: null });
  });

  it("useActivePackages lists the shop's catalogue", async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    const { result } = await renderHook(() => useActivePackages(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockRpc).toHaveBeenCalledWith("list_active_packages", { p_shop_id: "shop1" });
  });
});
