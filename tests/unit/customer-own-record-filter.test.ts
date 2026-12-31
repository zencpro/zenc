import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

let mockSessionUserId = "u1";

jest.mock("expo-router", () => {
  const base = (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock();

  return {
    ...base,
    useGlobalSearchParams: () => ({}),
    useLocalSearchParams: () => ({}),
    useRouter: () => ({ ...(base.useRouter as () => Record<string, unknown>)(), push: jest.fn(), setParams: jest.fn() }),
  };
});
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({
  useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false, refetch: jest.fn() }),
}));
jest.mock("../../src/features/customers/api", () => ({
  listOwnerCustomers: jest.fn(),
  setCustomerActive: jest.fn(),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () =>
    (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({
      profile: { role: "owner", userId: mockSessionUserId },
      session: { user: { id: mockSessionUserId } },
      supabase: {},
    }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);

import OwnerCustomersScreen from "../../app/(owner)/customers";
import { listOwnerCustomers } from "../../src/features/customers/api";
import type { Customer } from "../../src/features/customers/types";
import i18n from "../../src/i18n";

const makeCustomer = (id: string, fullName: string, userId: string | null): Customer => ({
  active: true,
  anonymizedAt: null,
  archivedAt: null,
  email: null,
  fullName,
  id,
  phone: null,
  shopId: "shop-1",
  userId,
});

function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerCustomersScreen)));
}

describe("owner customers own-record filter", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockSessionUserId = "u1";
  });

  it("hides the owner's own customer record while keeping colleagues and unlinked records", async () => {
    jest.mocked(listOwnerCustomers).mockResolvedValue([
      makeCustomer("self", "Owner Self", "u1"),
      makeCustomer("colleague", "Colleague Bob", "u2"),
      makeCustomer("walkin", "Walkin Ana", null),
    ]);

    const view = await renderList();
    await waitFor(() => expect(view.getByTestId("owner-customer-colleague")).toBeTruthy());

    expect(view.queryByTestId("owner-customer-self")).toBeNull();
    expect(view.getByTestId("owner-customer-walkin")).toBeTruthy();
  });

  it("shows empty state when the only customer record is the owner's own", async () => {
    jest.mocked(listOwnerCustomers).mockResolvedValue([
      makeCustomer("self", "Owner Self", "u1"),
    ]);

    const view = await renderList();
    await waitFor(() => expect(view.getByTestId("customers-empty")).toBeTruthy());
    expect(view.queryByTestId("owner-customer-self")).toBeNull();
  });

  it("shows no-match state when searching for the owner's own name", async () => {
    jest.mocked(listOwnerCustomers).mockResolvedValue([
      makeCustomer("self", "Owner Self", "u1"),
      makeCustomer("other", "Maria", "u2"),
    ]);

    const view = await renderList();
    await waitFor(() => expect(view.getByTestId("owner-customer-other")).toBeTruthy());

    await fireEvent.changeText(view.getByTestId("customer-search"), "Owner Self");
    expect(view.queryByTestId("owner-customer-self")).toBeNull();
    expect(view.getByTestId("customer-search-empty")).toBeTruthy();
  });
});
