import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { Platform } from "react-native";

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockShop: { id: string; slug?: string } | null = { id: "shop-1", slug: "shop-1" };
let mockWorkPlace: { professionalId: string | null; role: "owner" | "partner" | "professional"; shopId: string; shopName: string; slug: string } | null = null;
const mockListCustomers = jest.fn<Promise<Array<{ fullName: string }>>, unknown[]>(async () => [{ fullName: "Shop Name" }]);

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  usePathname: () => "/profile",
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ session: { user: { email: "ana@example.com", id: "u1" } }, supabase: {} }),
}));
jest.mock("../../src/features/account/use-my-profile", () => ({
  useMyProfile: () => ({ data: { avatarUrl: null, fullName: "Ana Zenc", nickname: "" }, isSuccess: true }),
}));
jest.mock("../../src/features/customers/api", () => ({ listMyCustomers: (...args: unknown[]) => mockListCustomers(...args) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => {
  const value = () => ({ shop: mockShop });
  return { useCurrentShop: value, useOptionalCurrentShop: value };
});
jest.mock("../../src/features/shops/my-shop", () => ({ useMyWorkPlace: () => ({ data: mockWorkPlace }) }));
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
    mockReplace.mockReset();
    mockListCustomers.mockClear();
    mockWorkPlace = null;
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("renders all menu items with a shop", async () => {
    mockShop = { id: "shop-1" };
    const view = await show();

    await waitFor(() => expect(view.getByText("Ana Zenc")).toBeTruthy());
    expect(mockListCustomers).toHaveBeenCalledTimes(1);
    expect(mockListCustomers).toHaveBeenCalledWith({}, "shop-1", "u1");
    expect(view.queryByTestId("menu-my-work")).toBeNull();
    for (const key of ["account", "security", "recurrence", "packages", "settings", "privacy", "about"]) {
      expect(view.getByTestId(`menu-${key}`)).toBeTruthy();
    }
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
  });

  it("renders all menu items without a shop and makes zero customers query", async () => {
    mockShop = null;
    const onClose = jest.fn();
    const view = await show({ onClose, showHeader: true });

    await waitFor(() => expect(view.getByText("Ana Zenc")).toBeTruthy());
    expect(mockListCustomers).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("back"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId("menu-hub")).toBeNull();
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    expect(view.getAllByRole("header")).toHaveLength(1);
  });

  it("shows menu-hub only when shop is set and device can leave the business, and opens the hub on press", async () => {
    const mockAssign = jest.fn();
    const originalLocation = globalThis.window?.location;
    const originalBase = process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
    process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = "zencpro.app";
    Object.defineProperty(globalThis.window, "location", {
      configurable: true,
      value: { assign: mockAssign, hostname: "alfa.zencpro.app", port: "", protocol: "https:" },
    });

    try {
      mockShop = { id: "shop-1" };
      jest.replaceProperty(Platform, "OS", "ios");
      const nativeView = await show();
      await waitFor(() => expect(nativeView.getByText("Ana Zenc")).toBeTruthy());
      expect(nativeView.queryByTestId("menu-hub")).toBeNull();

      jest.replaceProperty(Platform, "OS", "web");
      const webView = await show();
      await waitFor(() => expect(webView.getByTestId("menu-hub")).toBeTruthy());
      await fireEvent.press(webView.getByTestId("menu-hub"));
      expect(mockAssign).toHaveBeenCalledTimes(1);
      expect(mockAssign).toHaveBeenCalledWith("https://zencpro.app/");

      mockShop = null;
      const hubView = await show();
      await waitFor(() => expect(hubView.getByText("Ana Zenc")).toBeTruthy());
      expect(hubView.queryByTestId("menu-hub")).toBeNull();
    } finally {
      if (originalBase === undefined) delete process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
      else process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = originalBase;
      if (originalLocation === undefined) delete (globalThis.window as { location?: Location }).location;
      else Object.defineProperty(globalThis.window, "location", { configurable: true, value: originalLocation });
    }
  });

  it("shows top menu-my-work row for staff at own shop and replaces to own panel", async () => {
    mockShop = { id: "shop-alfa", slug: "alfa" };
    mockWorkPlace = { professionalId: "p1", role: "professional", shopId: "shop-alfa", shopName: "Barbearia Alfa", slug: "alfa" };
    const view = await show();

    await waitFor(() => expect(view.getByTestId("menu-my-work")).toBeTruthy());
    expect(view.getByText("Meu trabalho")).toBeTruthy();
    expect(view.getByText("Barbearia Alfa")).toBeTruthy();
    expect(view.getByText("profissional")).toBeTruthy();
    const json = JSON.stringify(view.toJSON());
    expect(json.indexOf("menu-my-work")).toBeLessThan(json.indexOf("menu-account"));

    await fireEvent.press(view.getByTestId("menu-my-work"));
    expect(mockReplace).toHaveBeenCalledWith("/my-agenda");
  });

  it("opens own shop URL on web from hub or other shop and hides menu-my-work on native when at another shop", async () => {
    const mockAssign = jest.fn();
    const originalLocation = globalThis.window?.location;
    const originalBase = process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
    process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = "zencpro.app";
    Object.defineProperty(globalThis.window, "location", {
      configurable: true,
      value: { assign: mockAssign, hostname: "beta.zencpro.app", port: "", protocol: "https:" },
    });

    try {
      mockWorkPlace = { professionalId: null, role: "owner", shopId: "shop-alfa", shopName: "Barbearia Alfa", slug: "alfa" };
      mockShop = { id: "shop-beta", slug: "beta" };
      jest.replaceProperty(Platform, "OS", "web");
      const otherWeb = await show();

      await waitFor(() => expect(otherWeb.getByTestId("menu-my-work")).toBeTruthy());
      await fireEvent.press(otherWeb.getByTestId("menu-my-work"));
      expect(mockAssign).toHaveBeenCalledWith("https://alfa.zencpro.app/");

      mockShop = null;
      const hubWeb = await show();
      await waitFor(() => expect(hubWeb.getByTestId("menu-my-work")).toBeTruthy());
      await fireEvent.press(hubWeb.getByTestId("menu-my-work"));
      expect(mockAssign).toHaveBeenCalledTimes(2);

      mockShop = { id: "shop-beta", slug: "beta" };
      jest.replaceProperty(Platform, "OS", "ios");
      const otherNative = await show();
      await waitFor(() => expect(otherNative.getByText("Ana Zenc")).toBeTruthy());
      expect(otherNative.queryByTestId("menu-my-work")).toBeNull();
    } finally {
      if (originalBase === undefined) delete process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
      else process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = originalBase;
      if (originalLocation === undefined) delete (globalThis.window as { location?: Location }).location;
      else Object.defineProperty(globalThis.window, "location", { configurable: true, value: originalLocation });
    }
  });
});
