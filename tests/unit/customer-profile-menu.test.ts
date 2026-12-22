import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
let mockShop: { id: string } | null = { id: "shop-1" };
const mockListCustomers = jest.fn<Promise<Array<{ fullName: string }>>, unknown[]>(async () => [{ fullName: "Shop Name" }]);

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ session: { user: { email: "ana@example.com", id: "u1" } }, supabase: {} }),
}));
jest.mock("../../src/features/account/use-my-profile", () => ({
  useMyProfile: () => ({ data: { avatarUrl: null, fullName: "Ana Zenc", nickname: "" }, isSuccess: true }),
}));
jest.mock("../../src/features/customers/api", () => ({ listMyCustomers: (...args: unknown[]) => mockListCustomers(...args) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: mockShop }) }));
jest.mock("../../src/features/install/InstallPrompt", () => ({ InstallPrompt: () => null }));

import { CustomerProfileMenu } from "../../src/features/account/CustomerProfileMenu";
import i18n from "../../src/i18n";

const show = (props: React.ComponentProps<typeof CustomerProfileMenu> = {}) =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
      React.createElement(CustomerProfileMenu, props),
    ),
  );

describe("CustomerProfileMenu", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    mockPush.mockReset();
    mockListCustomers.mockClear();
  });

  it("renders all menu items with a shop", async () => {
    mockShop = { id: "shop-1" };
    const view = await show();

    await waitFor(() => expect(view.getByText("Ana Zenc")).toBeTruthy());
    expect(mockListCustomers).toHaveBeenCalledTimes(1);
    for (const key of ["account", "security", "recurrence", "packages", "settings", "privacy", "about"]) {
      expect(view.getByTestId(`menu-${key}`)).toBeTruthy();
    }
  });

  it("renders all menu items without a shop and makes zero customers query", async () => {
    mockShop = null;
    const onClose = jest.fn();
    const view = await show({ onClose, showHeader: true });

    await waitFor(() => expect(view.getByText("Ana Zenc")).toBeTruthy());
    expect(mockListCustomers).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("back"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
