import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Platform, StyleSheet, Text } from "react-native";

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockRpc = jest.fn();
const mockStatusBar = jest.fn<null, [{ style?: string }]>(() => null);
let mockInsets = { bottom: 0, left: 0, right: 0, top: 24 };
let mockProfile: { role: string; userId: string } | null = null;
let mockSession: { user: { id: string } } | null = null;
let mockFocusCleanup: (() => void) | void;
let mockFocusCallback: (() => void | (() => void)) | null = null;
let mockRunFocusEffect = true;

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => mockInsets,
}));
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
    session: mockSession,
    supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "shop-1" }, status: "ready" }),
}));

import { AppBand } from "../../src/components/domain/AppBand";
import { TabScreen } from "../../src/components/domain/TabScreen";
import { useBandStatusLight } from "../../src/components/domain/band-status-bar";
import { WORDMARK_COLOR } from "../../src/lib/design/brand";
import { DEFAULT_COLORS } from "../../src/lib/design/colors";
import i18n from "../../src/i18n";

function StatusProbe() {
  const light = useBandStatusLight();
  return React.createElement(Text, { testID: "status-probe" }, light ? "light" : "dark");
}

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

const show = (node: React.ReactElement = React.createElement(AppBand)) =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
      React.createElement(React.Fragment, null, React.createElement(StatusProbe), node),
    ),
  );

describe("AppBand and TabScreen", () => {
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
    mockSession = null;
    mockFocusCleanup = undefined;
    mockFocusCallback = null;
    mockRunFocusEffect = true;
  });

  afterEach(async () => {
    await act(async () => {
      await flushMicrotasks();
    });
    jest.restoreAllMocks();
    if (originalEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = originalEnv;
    if (originalBase === undefined) delete process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
    else process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = originalBase;
    if (originalLocation === undefined) delete (globalThis.window as { location?: Location }).location;
    else Object.defineProperty(globalThis.window, "location", { configurable: true, value: originalLocation });
  });

  it("visitor on web sees arrow, logo link, decorative wordmark, Entrar button, fixed #171412 bg, and top inset", async () => {
    const view = await show();

    const bandStyle = StyleSheet.flatten(view.getByTestId("shop-hub-band").props.style);
    expect(bandStyle.backgroundColor).toBe(DEFAULT_COLORS.ink);
    expect(bandStyle.paddingTop).toBe(24);
    expect(bandStyle.width).toBe("100%");

    const arrow = view.getByTestId("hub-band-back");
    expect(arrow.props.accessibilityRole).toBe("link");
    expect(arrow.props.accessibilityLabel).toBe(i18n.t("hub.backToHub"));
    expect(view.getByTestId("icon-chevron-left").props.color).toBe(DEFAULT_COLORS.white);

    const logo = view.getByTestId("back-to-hub");
    expect(logo.props.accessibilityRole).toBe("link");
    expect(logo.props.accessibilityLabel).toBe(i18n.t("hub.logoLinkLabel"));
    expect(StyleSheet.flatten(view.getByTestId("wordmark-dot", { includeHiddenElements: true }).props.style).backgroundColor).toBe(WORDMARK_COLOR.dark);

    const wordmark = view.getByTestId("wordmark", { includeHiddenElements: true });
    expect(wordmark.props.accessible).toBe(false);
    expect(wordmark.props.importantForAccessibility).toBe("no-hide-descendants");

    const signIn = view.getByTestId("visitor-sign-in");
    await fireEvent.press(signIn);
    expect(mockNavigate).toHaveBeenCalledWith("/login");
    expect(mockPush).not.toHaveBeenCalled();

    await fireEvent.press(arrow);
    await fireEvent.press(logo);
    expect(mockAssign).toHaveBeenCalledTimes(2);
    expect(mockAssign).toHaveBeenNthCalledWith(1, "https://zencpro.app/");
    expect(mockAssign).toHaveBeenNthCalledWith(2, "https://zencpro.app/");
  });

  it("signed-in customer on web sees arrow, logo link, and white NotificationBell with dark badge border", async () => {
    mockProfile = { role: "customer", userId: "u1" };
    mockSession = { user: { id: "u1" } };
    const view = await show();

    expect(view.getByTestId("hub-band-back")).toBeTruthy();
    expect(view.getByTestId("back-to-hub")).toBeTruthy();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    expect(view.getByTestId("notification-bell")).toBeTruthy();
    expect(view.getByTestId("icon-bell").props.color).toBe(DEFAULT_COLORS.white);

    const badge = await waitFor(() => view.getByTestId("notification-badge"));
    expect(StyleSheet.flatten(badge.props.style).borderColor).toBe(DEFAULT_COLORS.ink);
    expect(view.getByText("2").props.maxFontSizeMultiplier).toBe(1.3);
  });

  it.each(["owner", "professional"] as const)("%s on web sees non-pressable wordmark alone and NotificationBell", async (role) => {
    mockProfile = { role, userId: `${role}-1` };
    mockSession = { user: { id: `${role}-1` } };
    const view = await show();

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.queryByTestId("back-to-hub")).toBeNull();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    expect(view.getByTestId("wordmark")).toBeTruthy();
    expect(view.getByTestId("notification-bell")).toBeTruthy();
    await waitFor(() => expect(view.getByTestId("notification-badge")).toBeTruthy());
  });

  it("signed-in session with profile still null hides hub link and omits Entrar", async () => {
    mockProfile = null;
    mockSession = { user: { id: "pending-1" } };
    const view = await show();

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.queryByTestId("back-to-hub")).toBeNull();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    expect(view.queryByTestId("notification-bell")).toBeNull();
    expect(view.getByTestId("wordmark")).toBeTruthy();
  });

  it("native (ios) hides arrow and logo link even for visitor or customer while keeping right slot", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    const visitor = await show();
    expect(visitor.queryByTestId("hub-band-back")).toBeNull();
    expect(visitor.queryByTestId("back-to-hub")).toBeNull();
    expect(visitor.getByTestId("wordmark")).toBeTruthy();
    expect(visitor.getByTestId("visitor-sign-in")).toBeTruthy();
    await visitor.unmount();

    mockProfile = { role: "customer", userId: "u1" };
    mockSession = { user: { id: "u1" } };
    const customer = await show();
    expect(customer.queryByTestId("hub-band-back")).toBeNull();
    expect(customer.queryByTestId("back-to-hub")).toBeNull();
    expect(customer.getByTestId("wordmark")).toBeTruthy();
    expect(customer.getByTestId("notification-bell")).toBeTruthy();
    await waitFor(() => expect(customer.getByTestId("notification-badge")).toBeTruthy());
    await customer.unmount();
  });

  it("TabScreen renders AppBand above children with left/right edges only", async () => {
    mockInsets = { bottom: 10, left: 12, right: 14, top: 24 };
    const view = await show(
      React.createElement(TabScreen, { testID: "tab-root" }, React.createElement(Text, null, "Body")),
    );

    const root = view.getByTestId("tab-root");
    const rootStyle = StyleSheet.flatten(root.props.style);
    expect(rootStyle.paddingLeft).toBe(12);
    expect(rootStyle.paddingRight).toBe(14);
    expect(rootStyle.paddingTop).toBeUndefined();
    expect(rootStyle.paddingBottom).toBeUndefined();
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByText("Body")).toBeTruthy();
  });

  it("focus effect registers and releases band status bar entry without rendering its own StatusBar", async () => {
    const view = await show();

    expect(mockStatusBar).not.toHaveBeenCalled();
    expect(view.getByTestId("status-probe").props.children).toBe("light");

    await act(async () => {
      if (typeof mockFocusCleanup === "function") mockFocusCleanup();
      await flushMicrotasks();
    });
    expect(view.getByTestId("status-probe").props.children).toBe("dark");

    await act(async () => {
      mockFocusCleanup = mockFocusCallback?.();
    });
    expect(view.getByTestId("status-probe").props.children).toBe("light");
    await act(async () => {
      if (typeof mockFocusCleanup === "function") mockFocusCleanup();
      await flushMicrotasks();
    });
    expect(view.getByTestId("status-probe").props.children).toBe("dark");
  });

  // Expo Go on Android keeps the app below the status bar (all insets 0): the strip there is the system's, white, and white icons vanish.
  it("keeps dark icons when the band does not reach behind the status bar", async () => {
    mockInsets.top = 0;
    const view = await show();

    expect(view.getByTestId("status-probe").props.children).toBe("dark");
  });
});
