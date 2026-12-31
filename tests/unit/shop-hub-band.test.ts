import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Platform, StyleSheet } from "react-native";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockStatusBar = jest.fn<null, [{ style?: string }]>(() => null);
const mockRpc = jest.fn();
let mockInsets = { bottom: 0, left: 0, right: 0, top: 24 };
let mockProfile: { role: string; userId: string } | null = null;
let mockFocusCleanup: (() => void) | void;
let mockFocusCallback: (() => void | (() => void)) | null = null;

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => mockInsets }));
jest.mock("expo-status-bar", () => ({ StatusBar: (props: { style?: string }) => mockStatusBar(props) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    mockFocusCallback = callback;
    jest.requireActual("react").useEffect(() => {
      mockFocusCleanup = callback();
      return () => {
        if (typeof mockFocusCleanup === "function") mockFocusCleanup();
      };
    }, [callback]);
  },
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));
jest.mock("lucide-react-native", () => {
  const icon = (name: string) => (props: Record<string, unknown>) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").View, { ...props, testID: `icon-${name}` });

  return { Bell: icon("bell"), ChevronLeft: icon("chevron-left") };
});
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: mockProfile,
    session: mockProfile ? { user: { id: mockProfile.userId } } : null,
    supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "shop-1" }, status: "ready" }),
}));

import { ShopHubBand } from "../../src/features/shops/ShopHubBand";
import { WORDMARK_COLOR } from "../../src/lib/design/brand";
import { DEFAULT_COLORS } from "../../src/lib/design/colors";
import i18n from "../../src/i18n";

const show = (mode: "customer" | "visitor") =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
      React.createElement(ShopHubBand, { mode }),
    ),
  );

describe("ShopHubBand", () => {
  const originalEnv = process.env.EXPO_PUBLIC_APP_ENV;
  const originalBase = process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
  const originalLocation = globalThis.window?.location;
  const mockAssign = jest.fn();

  beforeAll(async () => i18n.changeLanguage("pt"));

  beforeEach(() => {
    jest.replaceProperty(Platform, "OS", "web");
    process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = "zencpro.app";
    delete process.env.EXPO_PUBLIC_APP_ENV;
    Object.defineProperty(globalThis.window, "location", {
      configurable: true,
      value: { assign: mockAssign, hostname: "alfa.zencpro.app", port: "", protocol: "https:" },
    });
    mockPush.mockReset();
    mockReplace.mockReset();
    mockAssign.mockReset();
    mockStatusBar.mockClear();
    mockRpc.mockReset().mockResolvedValue({ data: 2, error: null });
    mockInsets = { bottom: 0, left: 0, right: 0, top: 24 };
    mockProfile = null;
    mockFocusCleanup = undefined;
    mockFocusCallback = null;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = originalEnv;
    if (originalBase === undefined) delete process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
    else process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = originalBase;
    if (originalLocation === undefined) delete (globalThis.window as { location?: Location }).location;
    else Object.defineProperty(globalThis.window, "location", { configurable: true, value: originalLocation });
  });

  it("renders visitor mode on web with fixed dark background, top inset, distinct arrow and logo links, decorative wordmark, and compact Entrar button", async () => {
    const view = await show("visitor");

    const bandStyle = StyleSheet.flatten(view.getByTestId("shop-hub-band").props.style);
    expect(bandStyle.backgroundColor).toBe(DEFAULT_COLORS.ink);
    expect(bandStyle.paddingTop).toBe(24);
    expect(bandStyle.width).toBe("100%");

    const arrow = view.getByTestId("hub-band-back");
    expect(arrow.props.accessibilityRole).toBe("link");
    expect(arrow.props.accessibilityLabel).toBe(i18n.t("hub.backToHub"));
    expect(view.getByTestId("icon-chevron-left").props.color).toBe(DEFAULT_COLORS.white);
    expect(view.getByTestId("icon-chevron-left").props.size).toBe(24);

    const logo = view.getByTestId("back-to-hub");
    expect(logo.props.accessibilityRole).toBe("link");
    expect(logo.props.accessibilityLabel).toBe(i18n.t("hub.logoLinkLabel"));
    expect(logo.props.accessibilityLabel).not.toBe(arrow.props.accessibilityLabel);
    expect(StyleSheet.flatten(view.getByTestId("wordmark-dot", { includeHiddenElements: true }).props.style).backgroundColor).toBe(WORDMARK_COLOR.dark);

    const wordmark = view.getByTestId("wordmark", { includeHiddenElements: true });
    expect(wordmark.props.accessible).toBe(false);
    expect(wordmark.props.accessibilityElementsHidden).toBe(true);
    expect(wordmark.props.importantForAccessibility).toBe("no-hide-descendants");
    expect(wordmark.props.accessibilityLabel).toBeUndefined();
    expect(wordmark.props.accessibilityRole).toBeUndefined();

    const signIn = view.getByTestId("visitor-sign-in");
    expect(signIn.props.className).toContain("px-4");
    expect(view.getByText(i18n.t("visitor.signIn")).props.className).toContain("text-sm");
    await fireEvent.press(signIn);
    expect(mockPush).toHaveBeenCalledWith("/login");
  });

  it("navigates to the hub from both the arrow and the centered logo", async () => {
    const view = await show("visitor");

    await fireEvent.press(view.getByTestId("hub-band-back"));
    await fireEvent.press(view.getByTestId("back-to-hub"));

    expect(mockAssign).toHaveBeenCalledTimes(2);
    expect(mockAssign).toHaveBeenNthCalledWith(1, "https://zencpro.app/");
    expect(mockAssign).toHaveBeenNthCalledWith(2, "https://zencpro.app/");
  });

  it("renders customer mode on web with white NotificationBell and dark badge border", async () => {
    mockProfile = { role: "customer", userId: "u1" };
    const view = await show("customer");

    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    expect(view.getByTestId("notification-bell")).toBeTruthy();
    expect(view.getByTestId("icon-bell").props.color).toBe(DEFAULT_COLORS.white);

    const badge = await waitFor(() => view.getByTestId("notification-badge"));
    expect(badge.props.className).toContain("border-[#171412]");
  });

  it("hides arrow and logo link on native and renders non-pressable wordmark alone while keeping right slot", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    const view = await show("visitor");

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.queryByTestId("back-to-hub")).toBeNull();
    expect(view.getByTestId("wordmark")).toBeTruthy();
    expect(view.getByTestId("visitor-sign-in")).toBeTruthy();
  });

  it("uses light status bar when focused and non-demo, dark on blur, and dark in demo env", async () => {
    await show("visitor");
    expect(mockStatusBar.mock.calls.at(-1)?.[0]).toEqual({ style: "light" });

    expect(typeof mockFocusCleanup).toBe("function");
    await act(async () => {
      if (typeof mockFocusCleanup === "function") mockFocusCleanup();
    });
    expect(mockStatusBar.mock.calls.at(-1)?.[0]).toEqual({ style: "dark" });

    await act(async () => {
      if (mockFocusCallback) mockFocusCallback();
    });
    expect(mockStatusBar.mock.calls.at(-1)?.[0]).toEqual({ style: "light" });

    mockStatusBar.mockClear();
    process.env.EXPO_PUBLIC_APP_ENV = "dev";
    await show("visitor");
    expect(mockStatusBar.mock.calls.at(-1)?.[0]).toEqual({ style: "dark" });
  });
});
