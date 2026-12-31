import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Platform, StyleSheet } from "react-native";

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockStatusBar = jest.fn<null, [{ style?: string }]>(() => null);
const mockRpc = jest.fn();
let mockInsets = { bottom: 0, left: 0, right: 0, top: 24 };
let mockProfile: { role: string; userId: string } | null = null;
let mockFocusCleanup: (() => void) | void;
let mockFocusCallback: (() => void | (() => void)) | null = null;
let mockRunFocusEffect = true;

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => mockInsets }));
jest.mock("expo-status-bar", () => ({ StatusBar: (props: { style?: string }) => mockStatusBar(props) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    mockFocusCallback = callback;
    jest.requireActual("react").useEffect(() => {
      if (!mockRunFocusEffect) return undefined;
      mockFocusCleanup = callback();
      return () => {
        if (typeof mockFocusCleanup === "function") mockFocusCleanup();
      };
    }, [callback]);
  },
  useRouter: () => ({ navigate: mockNavigate, push: mockPush }),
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
    mockNavigate.mockReset();
    mockPush.mockReset();
    mockAssign.mockReset();
    mockStatusBar.mockClear();
    mockRpc.mockReset().mockResolvedValue({ data: 2, error: null });
    mockInsets = { bottom: 0, left: 0, right: 0, top: 24 };
    mockProfile = null;
    mockFocusCleanup = undefined;
    mockFocusCallback = null;
    mockRunFocusEffect = true;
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
    expect(signIn.props.className).toContain("min-h-[44px]");
    expect(StyleSheet.flatten(signIn.props.style).opacity).toBe(1);
    jest.useFakeTimers();
    try {
      const responderEvent = {
        currentTarget: { measure: () => undefined },
        nativeEvent: { identifier: 1, locationX: 1, locationY: 1, pageX: 1, pageY: 1, timestamp: 1, touches: [] },
        persist: () => undefined,
        touchHistory: { touchBank: [] },
      };
      await fireEvent(signIn, "responderGrant", responderEvent);
      expect(StyleSheet.flatten(view.getByTestId("visitor-sign-in").props.style).opacity).toBe(0.7);
      await fireEvent(signIn, "responderRelease", responderEvent);
      await act(async () => {
        jest.advanceTimersByTime(200);
      });
      expect(StyleSheet.flatten(view.getByTestId("visitor-sign-in").props.style).opacity).toBe(1);
    } finally {
      jest.useRealTimers();
    }
    mockNavigate.mockReset();
    expect(view.getByText(i18n.t("visitor.signIn")).props.className).toContain("text-sm");
    expect(view.getByText(i18n.t("visitor.signIn")).props.maxFontSizeMultiplier).toBe(1.3);
    await fireEvent.press(signIn);
    expect(mockNavigate).toHaveBeenCalledWith("/login");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("renders arrow, logo, right slot in order with slots above logo, grows with text, and aligns chevron", async () => {
    const view = await show("visitor");
    type ElementNode = { children: ElementNode[]; props: { className?: string; testID?: string } };
    const row = view.getByTestId("shop-hub-band").children[0] as ElementNode;
    expect(row.props.className).toContain("min-h-14");
    expect(row.props.className).not.toMatch(/(^|\s)h-14(\s|$)/);

    const [leftSlot, logoLayer, rightSlot] = row.children;
    expect(leftSlot.props.testID).toBe("hub-band-back");
    expect(leftSlot.props.className).toContain("z-10");
    expect(leftSlot.props.className).toContain("h-11");
    expect(leftSlot.props.className).toContain("w-11");
    expect(logoLayer.props.className).toContain("absolute");
    expect(logoLayer.props.className).not.toContain("z-10");
    expect(logoLayer.children[0].props.testID).toBe("back-to-hub");
    expect(rightSlot.props.className).toContain("z-10");
    expect(rightSlot.children[0].props.testID).toBe("visitor-sign-in");

    const logo = view.getByTestId("back-to-hub");
    expect(logo.props.hitSlop).toBeUndefined();

    const wordmarkText = view.getByText("ZENC", { includeHiddenElements: true });
    expect(wordmarkText.props.maxFontSizeMultiplier).toBe(1.3);

    const icon = view.getByTestId("icon-chevron-left");
    const iconWrapperStyle = StyleSheet.flatten(icon.parent?.props.style);
    expect(iconWrapperStyle?.marginLeft ?? StyleSheet.flatten(icon.props.style)?.marginLeft).toBe(-8);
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
    expect(badge.props.className).toContain("border");
    expect(badge.props.className).not.toContain("#171412");
    expect(StyleSheet.flatten(badge.props.style).borderColor).toBe(DEFAULT_COLORS.ink);
    expect(view.getByText("2").props.maxFontSizeMultiplier).toBe(1.3);
  });

  it("keeps status bar dark when the focus effect never runs and cleans up when unmounted while focused", async () => {
    mockRunFocusEffect = false;
    const unfocused = await show("visitor");
    expect(mockStatusBar.mock.calls.at(-1)?.[0]).toEqual({ style: "dark" });
    await act(async () => {
      unfocused.unmount();
    });

    mockRunFocusEffect = true;
    const focusedView = await show("visitor");
    expect(mockStatusBar.mock.calls.at(-1)?.[0]).toEqual({ style: "light" });
    await act(async () => {
      focusedView.unmount();
    });
    expect(mockStatusBar.mock.calls.at(-1)?.[0]).toEqual({ style: "light" });
    expect(typeof mockFocusCleanup).toBe("function");
  });

  it("hides arrow and logo link on native and renders non-pressable wordmark alone while keeping right slot", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    const view = await show("visitor");

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.queryByTestId("back-to-hub")).toBeNull();
    expect(view.getByTestId("wordmark")).toBeTruthy();
    expect(view.getByTestId("visitor-sign-in")).toBeTruthy();
  });

  // Expo Go on Android keeps the app below the status bar (all insets 0): the strip there is the system's, white, and white icons vanish.
  it("keeps dark icons when the band does not reach behind the status bar", async () => {
    mockInsets.top = 0;
    await show("visitor");
    expect(mockStatusBar.mock.calls.at(-1)?.[0]).toEqual({ style: "dark" });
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
