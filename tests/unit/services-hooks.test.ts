import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import React, { type ReactNode } from "react";

import { listOwnerProfessionals } from "../../src/features/professionals/api";
import { listOwnerProfessionalServices, listOwnerServices } from "../../src/features/services/api";
import { useOwnerServiceCatalog } from "../../src/features/services/use-owner-catalog";
import { useProfessionalServices } from "../../src/features/services/use-professional-services";

const mockFrom = jest.fn();
let mockShopId: string | undefined = "shop-1";

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: { from: (...args: unknown[]) => mockFrom(...args) } }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: mockShopId }) }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn() }));
jest.mock("../../src/features/services/api", () => ({ listOwnerProfessionalServices: jest.fn(), listOwnerServices: jest.fn() }));

function wrapper({ children }: { children: ReactNode }) {
  const [client] = React.useState(() => new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }));

  return React.createElement(QueryClientProvider, { client }, children);
}

describe("useOwnerServiceCatalog", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockShopId = "shop-1";
  });

  it("loads services, the shop's active professionals and the assignments together", async () => {
    jest.mocked(listOwnerServices).mockResolvedValue([{ id: "s1" }] as never);
    jest.mocked(listOwnerProfessionals).mockResolvedValue([{ active: true, id: "p1" }, { active: false, id: "p2" }] as never);
    jest.mocked(listOwnerProfessionalServices).mockResolvedValue([{ id: "ps1" }] as never);
    const { result } = await renderHook(() => useOwnerServiceCatalog(), { wrapper });

    await waitFor(() => expect(result.current.catalog.data).toBeDefined());
    // An archived professional is not offered the service.
    expect(result.current.catalog.data).toEqual({ professionalServices: [{ id: "ps1" }], professionals: [{ active: true, id: "p1" }], services: [{ id: "s1" }] });
    expect(result.current.shopId).toBe("shop-1");
    expect(listOwnerServices).toHaveBeenCalledWith(expect.anything(), "shop-1");
    expect(listOwnerProfessionals).toHaveBeenCalledWith(expect.anything(), "shop-1");
    expect(listOwnerProfessionalServices).toHaveBeenCalledWith(expect.anything(), "shop-1");
  });

  it("waits for the shop: nothing is requested without it", async () => {
    mockShopId = undefined;
    const { result } = await renderHook(() => useOwnerServiceCatalog(), { wrapper });

    expect(result.current.shopId).toBeNull();
    expect(result.current.catalog.fetchStatus).toBe("idle");
    expect(listOwnerServices).not.toHaveBeenCalled();
  });
});

describe("useProfessionalServices", () => {
  beforeEach(() => jest.resetAllMocks());

  function table(result: { data: unknown; error: unknown }) {
    const calls: Array<[string, ...unknown[]]> = [];
    const chain = {
      eq: (...args: unknown[]) => (calls.push(["eq", ...args]), chain),
      order: async (...args: unknown[]) => (calls.push(["order", ...args]), result),
      select: (...args: unknown[]) => (calls.push(["select", ...args]), chain),
    };

    mockFrom.mockReturnValue(chain);

    return calls;
  }

  it("reads the professional's assignments with the service, and resolves the effective price and minutes", async () => {
    const calls = table({
      data: [
        { duration_override_minutes: 45, id: "ps1", price_override_cents: 5500, service_id: "s1", services: { duration_minutes: 30, name: "Corte", price_cents: 4000 } },
        { duration_override_minutes: null, id: "ps2", price_override_cents: null, services: { duration_minutes: 60, name: "Tranças", price_cents: null, price_on_request: true } },
      ],
      error: null,
    });
    const { result } = await renderHook(() => useProfessionalServices("pro-1"), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(mockFrom).toHaveBeenCalledWith("professional_services");
    expect(calls).toContainEqual(["eq", "professional_id", "pro-1"]);
    expect(calls).toContainEqual(["eq", "active", true]);
    expect(result.current.data).toEqual([
      expect.objectContaining({ durationMinutes: 45, name: "Corte", priceCents: 5500, priceOnRequest: false, professionalServiceId: "ps1", serviceId: "s1" }),
      expect.objectContaining({ durationMinutes: 60, name: "Tranças", priceCents: null, priceOnRequest: true, professionalServiceId: "ps2" }),
    ]);
  });

  it("omits inactive assignments and inactive services returned to an owner", async () => {
    table({
      data: [
        { active: true, duration_override_minutes: null, id: "ps-ok", price_override_cents: null, service_id: "s1", services: { active: true, duration_minutes: 30, name: "Corte", price_cents: 4000 } },
        { active: false, duration_override_minutes: null, id: "ps-off", price_override_cents: null, service_id: "s2", services: { active: true, duration_minutes: 30, name: "Barba", price_cents: 3000 } },
        { active: true, duration_override_minutes: null, id: "ps-svc-off", price_override_cents: null, service_id: "s3", services: { active: false, duration_minutes: 30, name: "Antigo", price_cents: 2000 } },
      ],
      error: null,
    });
    const { result } = await renderHook(() => useProfessionalServices("pro-1"), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data?.map((item) => item.professionalServiceId)).toEqual(["ps-ok"]);
  });

  it("an assignment whose service cannot be read gets no name and the neutral defaults", async () => {
    table({ data: [{ duration_override_minutes: null, id: "ps1", price_override_cents: null, services: null }], error: null });
    const { result } = await renderHook(() => useProfessionalServices("pro-1"), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data?.[0]).toMatchObject({ durationMinutes: 0, name: null, priceCents: null, priceOnRequest: false });
  });

  it("is an empty list for no data", async () => {
    table({ data: null, error: null });
    const { result } = await renderHook(() => useProfessionalServices("pro-1"), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual([]));
  });

  it("surfaces a database error", async () => {
    const error = { code: "42501", message: "denied" };

    table({ data: null, error });
    const { result } = await renderHook(() => useProfessionalServices("pro-1"), { wrapper });

    await waitFor(() => expect(result.current.error).toBe(error));
  });

  it("does not query without a professional id", async () => {
    const { result } = await renderHook(() => useProfessionalServices(""), { wrapper });

    expect(result.current.fetchStatus).toBe("idle");
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
