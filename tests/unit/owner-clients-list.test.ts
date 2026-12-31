import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockSetParams = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
let mockShop: { data: string | null; error: unknown; isLoading: boolean; refetch: jest.Mock };

jest.mock("expo-router", () => {
  const base = (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock();

  return {
    ...base,
    useGlobalSearchParams: () => mockParams,
    useLocalSearchParams: () => mockParams,
    useRouter: () => ({ ...(base.useRouter as () => Record<string, unknown>)(), push: mockPush, setParams: mockSetParams }),
  };
});
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => mockShop }));
jest.mock("../../src/features/customers/api", () => ({
  listOwnerCustomers: jest.fn(),
  setCustomerActive: jest.fn(),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);

import OwnerCustomersScreen from "../../app/(owner)/customers";
import { listOwnerCustomers } from "../../src/features/customers/api";
import type { Customer } from "../../src/features/customers/types";
import i18n from "../../src/i18n";

const activeCustomer: Customer = {
  active: true,
  anonymizedAt: null,
  archivedAt: null,
  email: "ana@x.com",
  fullName: "Ana Souza",
  id: "c1",
  phone: "11988887777",
  shopId: "shop-1",
  userId: null,
};

const archivedCustomer: Customer = {
  active: false,
  anonymizedAt: null,
  archivedAt: "2026-09-01T00:00:00Z",
  email: null,
  fullName: "Caio Lima",
  id: "c2",
  phone: "11977776666",
  shopId: "shop-1",
  userId: null,
};

const removedCustomer: Customer = {
  active: false,
  anonymizedAt: "2026-10-01T00:00:00Z",
  archivedAt: "2026-10-01T00:00:00Z",
  email: null,
  fullName: "Cliente removido",
  id: "c3",
  phone: null,
  shopId: "shop-1",
  userId: null,
};

function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerCustomersScreen)));
}

describe("owner customers list", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockShop = { data: "shop-1", error: null, isLoading: false, refetch: jest.fn() };
    jest.mocked(listOwnerCustomers).mockResolvedValue([activeCustomer, archivedCustomer, removedCustomer]);
  });

  it("uses shared Customers title and Search customers label", async () => {
    const view = await renderList();

    await waitFor(() => expect(view.getByTestId("owner-customer-c1")).toBeTruthy());
    expect(view.getByText("Customers")).toBeTruthy();
    expect(view.getByLabelText("Search customers")).toBeTruthy();
  });

  it("opens /customer-detail?id=... when tapping a row, with no inline edit or deactivate buttons", async () => {
    const view = await renderList();

    await waitFor(() => expect(view.getByTestId("owner-customer-c1")).toBeTruthy());
    expect(view.queryByTestId("customer-edit-c1")).toBeNull();
    expect(view.queryByTestId("customer-toggle-c1")).toBeNull();
    expect(view.queryByTestId("customer-edit-c2")).toBeNull();
    expect(view.queryByTestId("customer-toggle-c2")).toBeNull();

    await fireEvent.press(view.getByTestId("owner-customer-c1"));
    expect(mockPush).toHaveBeenCalledWith({ params: { id: "c1" }, pathname: "/customer-detail" });
  });

  it("shows archived and removed marks correctly", async () => {
    const view = await renderList();

    await waitFor(() => expect(view.getByTestId("owner-customer-c1")).toBeTruthy());
    expect(view.getByTestId("owner-customer-c1")).not.toHaveTextContent(/\(archived\)/);
    expect(view.getByTestId("owner-customer-c1")).not.toHaveTextContent(/\(removed\)/);
    expect(view.getByTestId("owner-customer-c2")).toHaveTextContent(/\(archived\)/);
    expect(view.getByTestId("owner-customer-c2")).not.toHaveTextContent(/\(removed\)/);
    expect(view.getByTestId("owner-customer-c3")).toHaveTextContent(/\(removed\)/);
    expect(view.getByTestId("owner-customer-c3")).not.toHaveTextContent(/\(archived\)/);
  });

  it("shows the three empty states: no shop, no customers, and no search match", async () => {
    mockShop = { data: null, error: null, isLoading: false, refetch: jest.fn() };
    const noShop = await renderList();
    expect(noShop.getByText(i18n.t("common.noShop"))).toBeTruthy();
    expect(noShop.queryByTestId("customers-empty")).toBeNull();
    expect(noShop.queryByTestId("customer-search-empty")).toBeNull();
    await noShop.unmount();

    mockShop = { data: "shop-1", error: null, isLoading: false, refetch: jest.fn() };
    jest.mocked(listOwnerCustomers).mockResolvedValue([]);
    const empty = await renderList();
    await waitFor(() => expect(empty.getByTestId("customers-empty")).toBeTruthy());
    expect(empty.getByText("No customers yet.")).toBeTruthy();
    expect(empty.queryByTestId("customer-search-empty")).toBeNull();
    await empty.unmount();

    jest.mocked(listOwnerCustomers).mockResolvedValue([activeCustomer]);
    const noMatch = await renderList();
    await waitFor(() => expect(noMatch.getByTestId("owner-customer-c1")).toBeTruthy());
    await fireEvent.changeText(noMatch.getByTestId("customer-search"), "nobody");
    expect(noMatch.getByTestId("customer-search-empty")).toBeTruthy();
    expect(noMatch.queryByTestId("customers-empty")).toBeNull();
  });

  it("excludes the signed-in owner's own record from the list", async () => {
    const ownRecord: Customer = { ...activeCustomer, fullName: "Owner Self", id: "c-self", userId: "u1" };
    jest.mocked(listOwnerCustomers).mockResolvedValue([ownRecord, activeCustomer]);
    const view = await renderList();

    await waitFor(() => expect(view.getByTestId("owner-customer-c1")).toBeTruthy());
    expect(view.queryByTestId("owner-customer-c-self")).toBeNull();
  });

  it("shows ErrorRetry on load error and retries the failed query", async () => {
    jest.mocked(listOwnerCustomers).mockRejectedValueOnce(new Error("network"));
    const view = await renderList();

    await waitFor(() => expect(view.getByTestId("customers-retry")).toBeTruthy());
    expect(view.queryByTestId("customers-empty")).toBeNull();

    jest.mocked(listOwnerCustomers).mockResolvedValueOnce([activeCustomer]);
    await fireEvent.press(view.getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(view.getByTestId("owner-customer-c1")).toBeTruthy());
    expect(view.queryByTestId("customers-retry")).toBeNull();
  });
});
