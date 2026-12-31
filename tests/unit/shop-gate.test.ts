import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { usePathname } from "expo-router";
import React from "react";
import { Text } from "react-native";

// Screen pads by the safe-area insets; in the app Expo Router provides the provider above every layout.
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
const mockReplace = jest.fn();
jest.mock("expo-router", () => ({ usePathname: jest.fn(() => "/"), useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: jest.fn() }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: jest.fn() }));
jest.mock("../../src/features/shops/my-shop", () => ({
  ...jest.requireActual("../../src/features/shops/my-shop"),
  useMyWorkPlace: jest.fn(),
}));

import { Platform } from "react-native";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";
import { useMyWorkPlace } from "../../src/features/shops/my-shop";
import { ShopGate } from "../../src/features/shops/ShopGate";
import i18n from "../../src/i18n";
import { useSupabaseSession } from "../../src/providers/AppProviders";

const child = () => React.createElement(Text, null, "navigator");

function setup(shop: Record<string, unknown>, session: Record<string, unknown>, mine: unknown = { data: null, isError: false }) {
  jest.mocked(useCurrentShop).mockReturnValue({ retry: jest.fn(), shop: null, slug: "alfa", status: "ready", ...shop } as never);
  jest.mocked(useSupabaseSession).mockReturnValue({ profile: null, session: null, ...session } as never);
  jest.mocked(useMyWorkPlace).mockReturnValue(mine as never);
}

describe("ShopGate", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.mocked(usePathname).mockReturnValue("/");
    mockReplace.mockClear();
  });

  it("renders the navigator for a ready shop", async () => {
    setup({}, {});
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("navigator")).toBeTruthy();
  });

  it("shows the not-found page for an unknown shop", async () => {
    setup({ status: "not-found" }, {});
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("Business not found")).toBeTruthy();
    expect(view.queryByText("navigator")).toBeNull();
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
  });

  it("lets a customer on the bare domain open the hub", async () => {
    setup({ slug: null, status: "no-slug" }, { profile: { role: "customer" }, session: { user: { id: "u" } } });
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("navigator")).toBeTruthy();
  });

  it("shows the open-your-link page to staff without a redirect on the bare domain on native", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    setup({ slug: null, status: "no-slug" }, { profile: { role: "owner" }, session: { user: { id: "u" } } }, { data: null, isError: false, isPending: false });
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("Open the link your business sent you")).toBeTruthy();
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.queryByTestId("back-to-hub")).toBeNull();
    expect(view.getByTestId("wordmark")).toBeTruthy();
    jest.restoreAllMocks();
  });

  it("lets staff open the hub on the bare domain on web", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    setup({ slug: null, status: "no-slug" }, { profile: { role: "owner" }, session: { user: { id: "u" } } }, { data: { slug: "alfa" }, isError: false, isPending: false });
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("navigator")).toBeTruthy();
    jest.restoreAllMocks();
  });

  it("redirects a work path opened on another business to the own shop preserving path and query without ?shop=", async () => {
    const replace = jest.fn();
    const originalLocation = globalThis.window.location;
    const originalBase = process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
    process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = "zencpro.app";
    Object.defineProperty(globalThis.window, "location", {
      configurable: true,
      value: { hostname: "zenc-dev.example.workers.dev", port: "", protocol: "https:", replace, search: "?shop=beta&date=2027-01-05" },
    });
    jest.replaceProperty(Platform, "OS", "web");
    jest.mocked(usePathname).mockReturnValue("/agenda");
    setup({ slug: "beta", status: "ready" }, { profile: { role: "owner" }, session: { user: { id: "u" } } }, { data: { slug: "alfa" }, isError: false, isPending: false });

    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.queryByText("navigator")).toBeNull();
    expect(replace).toHaveBeenCalledWith("https://zenc-dev.example.workers.dev/agenda?date=2027-01-05&shop=alfa");

    jest.restoreAllMocks();
    if (originalBase === undefined) delete process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
    else process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = originalBase;
    Object.defineProperty(globalThis.window, "location", { configurable: true, value: originalLocation });
  });

  it("keeps staff inside their panel when get_my_work_place fails offline", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    jest.mocked(usePathname).mockReturnValue("/agenda");
    setup({ shop: { id: "s", name: "Alfa", ready: false, slug: "alfa" }, slug: "alfa", status: "ready" }, { profile: { role: "owner" }, session: { user: { id: "u" } } }, { data: undefined, isError: true, isPending: false });

    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("navigator")).toBeTruthy();
    jest.restoreAllMocks();
  });

  it("lets a signed-out visitor on the bare domain reach the login", async () => {
    setup({ slug: null, status: "no-slug" }, {});
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("navigator")).toBeTruthy();
  });

  it("shows a connection error title and retry button (never 'Business not found') when the lookup failed", async () => {
    const retry = jest.fn();
    setup({ retry, status: "error" }, {});
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("Connection error")).toBeTruthy();
    expect(view.queryByText("Business not found")).toBeNull();
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    await fireEvent.press(view.getByText("Try again"));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("shows no band while waiting or redirecting", async () => {
    setup({ status: "loading" }, {});
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.queryByTestId("shop-hub-band")).toBeNull();
  });

  it("uses HubLogo on web and non-pressable wordmark on native for not-found", async () => {
    const { Platform } = jest.requireActual("react-native") as typeof import("react-native");
    setup({ status: "not-found" }, {});

    jest.replaceProperty(Platform, "OS", "web");
    const webView = await render(React.createElement(ShopGate, null, child()));
    expect(webView.getByTestId("back-to-hub")).toBeTruthy();

    jest.replaceProperty(Platform, "OS", "ios");
    const nativeView = await render(React.createElement(ShopGate, null, child()));
    expect(nativeView.queryByTestId("back-to-hub")).toBeNull();
    expect(nativeView.getByTestId("wordmark")).toBeTruthy();
    jest.restoreAllMocks();
  });

  it("links the logo to the hub on web for staff too on not-found, error and coming-soon", async () => {
    jest.replaceProperty(Platform, "OS", "web");

    setup({ status: "not-found" }, { profile: { role: "owner" }, session: { user: { id: "u" } } });
    const notFound = await render(React.createElement(ShopGate, null, child()));
    expect(notFound.getByTestId("back-to-hub")).toBeTruthy();
    await notFound.unmount();

    setup({ status: "error" }, { profile: { role: "owner" }, session: { user: { id: "u" } } });
    const errorView = await render(React.createElement(ShopGate, null, child()));
    expect(errorView.getByTestId("back-to-hub")).toBeTruthy();
    await errorView.unmount();

    setup({ shop: { id: "s", name: "Studio Aurora", ready: false, slug: "alfa" } }, { profile: { role: "owner" }, session: { user: { id: "u" } } }, { data: { slug: "beta" }, isError: false });
    const closed = await render(React.createElement(ShopGate, null, child()));
    expect(closed.getByTestId("back-to-hub")).toBeTruthy();
    await closed.unmount();

    jest.restoreAllMocks();
  });

  it("shows the closed page for a shop that is not open, without a login or signup action", async () => {
    setup({ shop: { id: "s", name: "Studio Aurora", ready: false, slug: "alfa" } }, {});
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("Coming soon")).toBeTruthy();
    expect(view.getByText("Studio Aurora is getting its agenda ready.")).toBeTruthy();
    expect(view.queryByText("navigator")).toBeNull();
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("legal-footer")).toBeTruthy();
  });

  it("lets the legal documents through on a closed shop", async () => {
    jest.mocked(usePathname).mockReturnValue("/privacidade");
    setup({ shop: { id: "s", name: "Studio Aurora", ready: false, slug: "alfa" } }, {});
    const view = await render(React.createElement(ShopGate, null, child()));

    expect(view.getByText("navigator")).toBeTruthy();
  });

  describe("closed shop access for staff", () => {
    const closed = { shop: { id: "s", name: "Studio Aurora", ready: false, slug: "alfa" } };

    it("a signed-out visitor sees a discreet staff sign-in button and no create-account action", async () => {
      setup(closed, {});
      const view = await render(React.createElement(ShopGate, null, child()));

      expect(view.getByText("I'm staff, sign in")).toBeTruthy();
      expect(view.queryByText("Sign out")).toBeNull();
      expect(view.queryByText("Create account")).toBeNull();
    });

    it("tapping the staff button renders the navigator for one visit and moves to the login", async () => {
      setup(closed, {});
      const view = await render(React.createElement(ShopGate, null, child()));

      await fireEvent.press(view.getByText("I'm staff, sign in"));

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/login"));
      expect(view.getByText("navigator")).toBeTruthy();
    });

    it("a signed-in person who is not staff of this business gets a sign-out button instead", async () => {
      setup(closed, { profile: { role: "customer" }, session: { user: { id: "u" } } });
      const view = await render(React.createElement(ShopGate, null, child()));

      expect(view.getByText("Sign out")).toBeTruthy();
      expect(view.queryByText("I'm staff, sign in")).toBeNull();
    });

    it("lets the password-reset landing through for everyone (an invited owner opens it from the e-mail)", async () => {
      jest.mocked(usePathname).mockReturnValue("/reset-password");
      setup(closed, {});
      const view = await render(React.createElement(ShopGate, null, child()));

      expect(view.getByText("navigator")).toBeTruthy();
    });

    it("an ordinary visitor sent to /login still sees the closed page", async () => {
      jest.mocked(usePathname).mockReturnValue("/login");
      setup(closed, {});
      const view = await render(React.createElement(ShopGate, null, child()));

      expect(view.queryByText("navigator")).toBeNull();
      expect(view.getByText("Coming soon")).toBeTruthy();
    });

    it("after tapping the staff button the login is reachable and stays reachable", async () => {
      setup(closed, {});
      const view = await render(React.createElement(ShopGate, null, child()));

      await fireEvent.press(view.getByText("I'm staff, sign in"));
      jest.mocked(usePathname).mockReturnValue("/login");
      await view.rerender(React.createElement(ShopGate, null, child()));

      expect(view.getByText("navigator")).toBeTruthy();
    });

    it("keeps /signup blocked on a closed business", async () => {
      jest.mocked(usePathname).mockReturnValue("/signup");
      setup(closed, {});
      const view = await render(React.createElement(ShopGate, null, child()));

      expect(view.queryByText("navigator")).toBeNull();
      expect(view.getByText("Coming soon")).toBeTruthy();
    });
  });
});
