import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import React, { type ReactNode } from "react";

const mockPush = jest.fn();
const mockRpc = jest.fn();
const mockFrom = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), useLocalSearchParams: () => mockParams, useRouter: () => ({ push: mockPush, replace: jest.fn() }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: { from: (...args: unknown[]) => mockFrom(...args), rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1" } }) }));

import CustomerPackageRequestScreen from "../../app/(customer)/me/package-request";
import CustomerPackageScreen from "../../app/(customer)/me/package";
import i18n from "../../src/i18n";
import { PackageDetail } from "../../src/features/packages/PackageDetail";
import { useCustomerBookingChoices } from "../../src/features/packages/customer/use-customer-booking-choices";
import type { SoldPackageDetail } from "../../src/features/packages/types";

const client = () => new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
const wrap = ({ children }: { children: ReactNode }) => React.createElement(QueryClientProvider, { client: client() }, children);

const detail = (status: SoldPackageDetail["status"], over: Partial<SoldPackageDetail> = {}): SoldPackageDetail => ({
  activatedAt: "2026-12-01T10:00:00Z", appointments: [{ id: "a1", priceCents: 4546, professionalId: "b1", professionalName: "Ana", serviceId: "sA", serviceName: "Corte", startsAt: "2026-12-03T13:00:00Z", status: "completed" }],
  customerId: "c1", customerName: "Ana Souza", expiresOn: "2027-02-15", id: "cp1",
  items: [
    { booked: 1, completed: 1, itemId: "i1", quantity: 1, remaining: 0, serviceId: "sA", serviceName: "Corte" },
    { booked: 0, completed: 0, itemId: "i2", quantity: 2, remaining: 2, serviceId: "sB", serviceName: "Coloração" },
  ],
  name: "Noiva", noShowCount: 0, packageId: "p1", paidAt: null, priceCents: 10003, remainingTotal: 2, status, totalUnits: 3, validityDays: 60, ...over,
});

describe("PackageDetail as a customer", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("offers 'Marcar' on each item that still has something open, and nothing for payment or ending", async () => {
    const onBookItem = jest.fn();

    await render(React.createElement(PackageDetail, { detail: detail("active"), onBookItem, role: "customer" }));

    expect(screen.getByTestId("progress-count-sA")).toHaveTextContent("1/1");
    expect(screen.getByTestId("progress-count-sB")).toHaveTextContent("0/2");
    expect(screen.queryByTestId("package-book-item-sA")).toBeNull();
    await fireEvent.press(screen.getByTestId("package-book-item-sB"));
    expect(onBookItem).toHaveBeenCalledWith(expect.objectContaining({ serviceId: "sB" }));
    expect(screen.queryByTestId("package-toggle-paid")).toBeNull();
    expect(screen.queryByTestId("package-end")).toBeNull();
    expect(screen.queryByTestId("detail-paid")).toBeNull();
    expect(screen.queryByTestId("package-book-next")).toBeNull();
  });

  it.each(["pending", "completed", "ended", "expired"] as const)("hides 'Marcar' for a %s package", async (status) => {
    await render(React.createElement(PackageDetail, { detail: detail(status), onBookItem: jest.fn(), role: "customer" }));

    expect(screen.queryByTestId("package-book-item-sB")).toBeNull();
  });

  it("shows no 'Marcar' without a handler (owner and professional keep 'Agendar próximo')", async () => {
    await render(React.createElement(PackageDetail, { detail: detail("active"), onBookNext: jest.fn(), role: "owner" }));

    expect(screen.queryByTestId("package-book-item-sB")).toBeNull();
    expect(screen.getByTestId("package-book-next")).toBeTruthy();
  });
});

describe("useCustomerBookingChoices", () => {
  it("lists who does what in the shop, active professionals and services only", async () => {
    const rows = [
      { id: "ps1", professional_id: "b1", professionals: { active: true, archived_at: null, name: "Ana" }, service_id: "sA", services: { active: true, name: "Corte" } },
      { id: "ps2", professional_id: "b2", professionals: { active: false, archived_at: null, name: "Bia" }, service_id: "sA", services: { active: true, name: "Corte" } },
      { id: "ps3", professional_id: "b1", professionals: { active: true, archived_at: null, name: "Ana" }, service_id: "sB", services: { active: false, name: "Barba" } },
      { id: "ps4", professional_id: "b3", professionals: { active: true, archived_at: "2026-01-01", name: "Caio" }, service_id: "sA", services: { active: true, name: "Corte" } },
    ];
    const eqActive = jest.fn().mockResolvedValue({ data: rows, error: null });
    const eq = jest.fn().mockReturnValue({ eq: eqActive });

    mockFrom.mockReturnValue({ select: jest.fn().mockReturnValue({ eq }) });
    const { result } = await renderHook(() => useCustomerBookingChoices(), { wrapper: wrap });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toEqual([{ professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" }]);
    expect(mockFrom).toHaveBeenCalledWith("professional_services");
    expect(eq).toHaveBeenCalledWith("shop_id", "shop1");
    expect(eqActive).toHaveBeenCalledWith("active", true);
  });
});

const catalogue = [{ active: true, description: null, id: "p1", items: [{ price_cents: 5000, quantity: 1, service_id: "sA", service_name: "Corte" }, { price_cents: 3000, quantity: 2, service_id: "sB", service_name: "Coloração" }], name: "Noiva", normal_cents: 11000, price_cents: 10003, validity_days: 60 }];
const structure = [
  { id: "ps1", professional_id: "b1", professionals: { active: true, archived_at: null, name: "Ana" }, service_id: "sA", services: { active: true, name: "Corte" } },
  { id: "ps2", professional_id: "b2", professionals: { active: true, archived_at: null, name: "Bruno" }, service_id: "sB", services: { active: true, name: "Coloração" } },
  { id: "ps3", professional_id: "b2", professionals: { active: true, archived_at: null, name: "Bruno" }, service_id: "sZ", services: { active: true, name: "Fora do pacote" } },
];

describe("request screen", () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
    mockPush.mockReset();
    mockParams = { packageId: "p1" };
    mockRpc.mockResolvedValue({ data: catalogue, error: null });
    mockFrom.mockReturnValue({ select: jest.fn().mockReturnValue({ eq: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ data: structure, error: null }) }) }) });
  });

  it("starts with the services of the package only, then the professionals that do the chosen one", async () => {
    await render(React.createElement(wrap, null, React.createElement(CustomerPackageRequestScreen)));

    expect(await screen.findByText("Corte")).toBeTruthy();
    expect(screen.getByText("Coloração")).toBeTruthy();
    expect(screen.queryByText("Fora do pacote")).toBeNull();
    await fireEvent.press(screen.getByText("Corte"));
    expect(await screen.findByText("Ana")).toBeTruthy();
    expect(screen.queryByText("Bruno")).toBeNull();
  });

  it("explains when the package is not in the catalogue any more", async () => {
    mockParams = { packageId: "gone" };
    await render(React.createElement(wrap, null, React.createElement(CustomerPackageRequestScreen)));

    expect(await screen.findByText("Este pacote não está disponível.")).toBeTruthy();
  });
});

describe("package screen", () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockPush.mockReset();
    mockParams = { id: "cp1" };
  });

  it("shows my package without payment and opens the booking of an open item", async () => {
    mockRpc.mockResolvedValue({
      data: { ...detail("active"), activated_at: "2026-12-01T10:00:00Z", appointments: [], customer_id: "c1", customer_name: "Ana Souza", expires_on: "2027-02-15", package_id: "p1", paid_at: null, price_cents: 10003, validity_days: 60,
        items: [{ booked: 0, completed: 0, item_id: "i2", quantity: 2, remaining: 2, service_id: "sB", service_name: "Coloração" }] },
      error: null,
    });
    const queryClient = client();
    await render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(CustomerPackageScreen)));

    expect(await screen.findByTestId("package-book-item-sB")).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledWith("get_customer_package", { p_as_customer: true, target_id: "cp1" });
    expect(queryClient.getQueryData(["package-detail", "customer", "cp1"])).toBeDefined();
    expect(screen.queryByTestId("detail-paid")).toBeNull();
    await fireEvent.press(screen.getByTestId("package-book-item-sB"));
    expect(mockPush).toHaveBeenCalledWith("/me/package-book?id=cp1&serviceId=sB");
  });

  it("maps the expiry error to its copy", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { code: "P0048" } });
    await render(React.createElement(wrap, null, React.createElement(CustomerPackageScreen)));

    expect(await screen.findByText("Este pacote não está disponível.")).toBeTruthy();
  });
});
