import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";
import { Platform, StyleSheet, Text } from "react-native";

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockRpc = jest.fn();
const mockStatusBar = jest.fn<null, [{ style?: string }]>(() => null);
let mockInsets = { bottom: 0, left: 0, right: 0, top: 24 };
let mockProfile: { role: string; userId: string } | null = null;
let mockSession: { user: { id: string } } | null = null;
let mockSegments: string[] = ["(customer)", "(tabs)", "home"];
let mockPathname = "/home";
let mockShopSlug: string | null = "alfa";
let mockMySlug: string | null = null;
let mockFocusCleanup: (() => void) | void;
let mockFocusCallback: (() => void | (() => void)) | null = null;
let mockFocusCallbacks: Array<() => void | (() => void)> = [];
let mockRunFocusEffect = true;
const mockSeenStatuses: string[] = [];

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => mockInsets,
}));
jest.mock("expo-status-bar", () => ({ StatusBar: (props: { style?: string }) => mockStatusBar(props) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect, useRef } = jest.requireActual("react");
    const indexRef = useRef(null as number | null);
    if (indexRef.current === null) indexRef.current = mockFocusCallbacks.length;
    mockFocusCallbacks[indexRef.current] = callback;
    mockFocusCallback = callback;
    useEffect(() => {
      if (!mockRunFocusEffect) return undefined;
      mockFocusCleanup = callback();
      return () => {
        if (typeof mockFocusCleanup === "function") mockFocusCleanup();
      };
    }, [callback]);
  },
  useGlobalSearchParams: () => ({}),
  usePathname: () => mockPathname,
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, dismissTo: mockNavigate, navigate: mockNavigate, push: mockPush, replace: mockNavigate }),
  useSegments: () => mockSegments,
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
  useCurrentShop: () => ({ shop: { id: "shop-1" }, slug: mockShopSlug, status: "ready" }),
  useOptionalCurrentShop: () => ({ shop: { id: "shop-1" }, slug: mockShopSlug, status: "ready" }),
}));
jest.mock("../../src/features/shops/my-shop", () => ({
  useMyWorkPlace: () => ({ data: mockMySlug ? { slug: mockMySlug } : null }),
}));

import { AppBand, AppBandFrame } from "../../src/components/domain/AppBand";
import { BandScreen } from "../../src/components/domain/BandScreen";
import { TabScreen } from "../../src/components/domain/TabScreen";
import { clearPendingBooking, readPendingBooking, savePendingBooking } from "../../src/features/booking/pending-booking";
import { useBandStatusLight } from "../../src/components/domain/band-status-bar";
import { WORDMARK_COLOR } from "../../src/lib/design/brand";
import { DEFAULT_COLORS } from "../../src/lib/design/colors";
import i18n from "../../src/i18n";

function StatusProbe() {
  const light = useBandStatusLight();
  const status = light ? "light" : "dark";
  mockSeenStatuses.push(status);
  return React.createElement(Text, { testID: "status-probe" }, status);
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
    mockSegments = ["(customer)", "(tabs)", "home"];
    mockPathname = "/home";
    mockShopSlug = "alfa";
    mockMySlug = null;
    mockFocusCleanup = undefined;
    mockFocusCallback = null;
    mockFocusCallbacks = [];
    mockSeenStatuses.length = 0;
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

    const band = view.getByTestId("shop-hub-band");
    const bandStyle = StyleSheet.flatten(band.props.style);
    expect(bandStyle.backgroundColor).toBe(DEFAULT_COLORS.ink);
    expect(bandStyle.paddingTop).toBe(24);
    expect(bandStyle.width).toBe("100%");

    const row = band.children[0] as unknown as { children: unknown[]; props: { className: string } };
    expect(row.props.className).toContain("min-h-14");
    const [leftSlot, centerSlot, rightSlot] = row.children as Array<{ props: { className: string; testID?: string } }>;
    expect(leftSlot.props.className).toContain("z-10");
    expect(centerSlot.props.className).toContain("z-0");
    expect(rightSlot.props.className).toContain("z-10");
    expect(within(leftSlot as never).getByTestId("hub-band-back")).toBeTruthy();
    expect(within(centerSlot as never).getByTestId("back-to-hub")).toBeTruthy();
    expect(within(rightSlot as never).getByTestId("visitor-sign-in")).toBeTruthy();

    const arrow = view.getByTestId("hub-band-back");
    expect(arrow.props.accessibilityRole).toBe("link");
    expect(arrow.props.accessibilityLabel).toBe(i18n.t("hub.backToHub"));
    const chevronWrap = arrow.children[0] as unknown as { props: { style: { marginLeft?: number } } };
    expect(StyleSheet.flatten(chevronWrap.props.style)?.marginLeft).toBe(-8);
    expect(view.getByTestId("icon-chevron-left").props.color).toBe(DEFAULT_COLORS.white);

    const logo = view.getByTestId("back-to-hub");
    expect(logo.props.accessibilityRole).toBe("link");
    expect(logo.props.accessibilityLabel).toBe(i18n.t("hub.logoLinkLabel"));
    expect(logo.props.hitSlop).toBeUndefined();
    expect(StyleSheet.flatten(view.getByTestId("wordmark-dot", { includeHiddenElements: true }).props.style).backgroundColor).toBe(WORDMARK_COLOR.dark);
    expect(view.getByText("ZENC", { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(1.3);

    const wordmark = view.getByTestId("wordmark", { includeHiddenElements: true });
    expect(wordmark.props.accessible).toBe(false);
    expect(wordmark.props.importantForAccessibility).toBe("no-hide-descendants");

    const signIn = view.getByTestId("visitor-sign-in");
    expect(signIn.props.className).toContain("min-h-[44px]");
    expect(StyleSheet.flatten(signIn.props.style).opacity).toBe(1);
    const target = { measure: jest.fn() };
    const pressEvent = { currentTarget: target, nativeEvent: { identifier: 1, locationX: 0, locationY: 0, pageX: 0, pageY: 0, target: 1, timestamp: 0, touches: [] }, persist: jest.fn(), target, timeStamp: 0 };
    await act(async () => {
      signIn.props.onResponderGrant(pressEvent);
    });
    expect(StyleSheet.flatten(signIn.props.style).opacity).toBe(0.7);
    await act(async () => {
      signIn.props.onResponderRelease(pressEvent);
    });
    await waitFor(() => expect(StyleSheet.flatten(signIn.props.style).opacity).toBe(1));
    expect(within(signIn).getByText(i18n.t("visitor.signIn")).props.maxFontSizeMultiplier).toBe(1.3);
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

  it.each(["owner", "professional"] as const)("%s on own panel main tab on web sees HubLogo link, no arrow, and NotificationBell", async (role) => {
    mockProfile = { role, userId: `${role}-1` };
    mockSession = { user: { id: `${role}-1` } };
    mockMySlug = "alfa";
    mockSegments = [role === "owner" ? "(owner)" : "(professional)", role === "owner" ? "agenda" : "my-agenda"];
    const view = await show(React.createElement(AppBand, { left: "none" }));

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.queryByTestId("back")).toBeNull();
    expect(view.getByTestId("back-to-hub")).toBeTruthy();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    expect(view.getByTestId("notification-bell")).toBeTruthy();
    await waitFor(() => expect(view.getByTestId("notification-badge")).toBeTruthy());
  });

  it.each([
    ["owner", "/settings"],
    ["professional", "/my-profile"],
  ] as const)("%s on own customer tab shows back arrow returning to panel and HubLogo on web", async (role, panelHref) => {
    mockProfile = { role, userId: `${role}-1` };
    mockSession = { user: { id: `${role}-1` } };
    mockMySlug = "alfa";
    mockShopSlug = "alfa";
    mockSegments = ["(customer)", "(tabs)", "home"];
    const view = await show();

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.getByTestId("back-to-hub")).toBeTruthy();
    expect(view.getByTestId("notification-bell")).toBeTruthy();
    await fireEvent.press(view.getByTestId("back"));
    expect(mockNavigate).toHaveBeenCalledWith(panelHref);
  });

  it("staff at another business sees hub arrow, HubLogo on web, and NotificationBell", async () => {
    mockProfile = { role: "owner", userId: "o1" };
    mockSession = { user: { id: "o1" } };
    mockMySlug = "alfa";
    mockShopSlug = "beta";
    mockSegments = ["(customer)", "(tabs)", "home"];
    const view = await show();

    expect(view.getByTestId("hub-band-back")).toBeTruthy();
    expect(view.queryByTestId("back")).toBeNull();
    expect(view.getByTestId("back-to-hub")).toBeTruthy();
    expect(view.getByTestId("notification-bell")).toBeTruthy();
  });

  it.each([
    ["owner", "(owner)", "/agenda"],
    ["professional", "(professional)", "/my-agenda"],
  ] as const)("%s on own panel main tab via TabScreen (default left='hub') shows no arrow", async (role, group, path) => {
    mockProfile = { role, userId: `${role}-1` };
    mockSession = { user: { id: `${role}-1` } };
    mockMySlug = "alfa";
    mockShopSlug = "alfa";
    mockSegments = [group, path.slice(1)];
    mockPathname = path;
    const view = await show(React.createElement(TabScreen, null, React.createElement(Text, null, "Panel")));

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.queryByTestId("back")).toBeNull();
    expect(view.getByTestId("back-to-hub")).toBeTruthy();
    expect(view.getByTestId("notification-bell")).toBeTruthy();
  });

  it("staff on native hides hub logo link on main tabs", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    mockProfile = { role: "owner", userId: "o1" };
    mockSession = { user: { id: "o1" } };
    mockMySlug = "alfa";
    mockSegments = ["(owner)", "agenda"];
    const view = await show(React.createElement(AppBand, { left: "none" }));

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.queryByTestId("back-to-hub")).toBeNull();
    expect(view.getByTestId("wordmark")).toBeTruthy();
    expect(view.getByTestId("notification-bell")).toBeTruthy();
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
    const visitorWordmark = visitor.getByTestId("wordmark");
    expect(visitorWordmark.props.accessibilityRole).toBe("image");
    expect(visitorWordmark.props.accessibilityLabel).toBe(i18n.t("common.appName"));
    expect(visitorWordmark.props.onPress).toBeUndefined();
    expect(visitor.queryAllByRole("link")).toHaveLength(0);
    expect(visitor.getByTestId("visitor-sign-in")).toBeTruthy();
    await visitor.unmount();

    mockProfile = { role: "customer", userId: "u1" };
    mockSession = { user: { id: "u1" } };
    const customer = await show();
    expect(customer.queryByTestId("hub-band-back")).toBeNull();
    expect(customer.queryByTestId("back-to-hub")).toBeNull();
    const customerWordmark = customer.getByTestId("wordmark");
    expect(customerWordmark.props.accessibilityRole).toBe("image");
    expect(customerWordmark.props.accessibilityLabel).toBe(i18n.t("common.appName"));
    expect(customerWordmark.props.onPress).toBeUndefined();
    expect(customer.queryAllByRole("link")).toHaveLength(0);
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

  it("mounted without focus never enters the status bar store", async () => {
    mockRunFocusEffect = false;
    const view = await show();

    expect(view.getByTestId("status-probe").props.children).toBe("dark");
    await view.unmount();
  });

  it("unmounted while focused leaves the status bar store", async () => {
    const view = await show();
    expect(view.getByTestId("status-probe").props.children).toBe("light");

    await view.unmount();
    await act(async () => {
      await flushMicrotasks();
    });

    const probe = await render(React.createElement(StatusProbe));
    expect(probe.getByTestId("status-probe").props.children).toBe("dark");
  });

  it("follows insets.top going 0, 24, 0 while focused", async () => {
    mockInsets = { bottom: 0, left: 0, right: 0, top: 0 };
    const view = await show();
    expect(view.getByTestId("status-probe").props.children).toBe("dark");

    mockInsets = { bottom: 0, left: 0, right: 0, top: 24 };
    await view.rerender(
      React.createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
        React.createElement(React.Fragment, null, React.createElement(StatusProbe), React.createElement(AppBand)),
      ),
    );
    expect(view.getByTestId("status-probe").props.children).toBe("light");

    mockInsets = { bottom: 0, left: 0, right: 0, top: 0 };
    await view.rerender(
      React.createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
        React.createElement(React.Fragment, null, React.createElement(StatusProbe), React.createElement(AppBand)),
      ),
    );
    await act(async () => {
      await flushMicrotasks();
    });
    expect(view.getByTestId("status-probe").props.children).toBe("dark");
  });

  it("hands over focus between two bands without flashing dark", async () => {
    mockRunFocusEffect = false;
    const view = await show(
      React.createElement(React.Fragment, null, React.createElement(AppBand), React.createElement(AppBand)),
    );
    expect(mockFocusCallbacks).toHaveLength(2);
    expect(view.getByTestId("status-probe").props.children).toBe("dark");

    let releaseA: (() => void) | void;
    let releaseB: (() => void) | void;
    await act(async () => {
      releaseA = mockFocusCallbacks[0]();
    });
    expect(view.getByTestId("status-probe").props.children).toBe("light");
    mockSeenStatuses.length = 0;

    await act(async () => {
      if (typeof releaseA === "function") releaseA();
      releaseB = mockFocusCallbacks[1]();
      await flushMicrotasks();
    });
    expect(view.getByTestId("status-probe").props.children).toBe("light");
    expect(mockSeenStatuses).not.toContain("dark");

    await act(async () => {
      if (typeof releaseB === "function") releaseB();
      await flushMicrotasks();
    });
    expect(view.getByTestId("status-probe").props.children).toBe("dark");
  });

  it("stays dark in the demo environment even while focused behind the status bar", async () => {
    process.env.EXPO_PUBLIC_APP_ENV = "dev";
    const view = await show();

    expect(view.getByTestId("status-probe").props.children).toBe("dark");
  });

  it("hides the bell and skips unread polling when bell is false", async () => {
    mockProfile = { role: "professional", userId: "pro-1" };
    mockSession = { user: { id: "pro-1" } };
    const view = await show(
      React.createElement(TabScreen, { bell: false }, React.createElement(Text, null, "Gate")),
    );

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back-to-hub")).toBeTruthy();
    expect(view.queryByTestId("notification-bell")).toBeNull();
    expect(view.getByText("Gate")).toBeTruthy();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("renders left='back' with testID='back', custom backLabel, and calls onBack", async () => {
    const onBack = jest.fn();
    const view = await show(
      React.createElement(AppBand, { backLabel: "Back to agenda", left: "back", onBack }),
    );

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    const back = view.getByTestId("back");
    expect(back.props.accessibilityRole).toBe("button");
    expect(back.props.accessibilityLabel).toBe("Back to agenda");
    await fireEvent.press(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("keeps the empty place of the arrow on the panel's tabs, or the bell would move to the left", async () => {
    mockProfile = { role: "owner", userId: "u1" };
    mockSession = { user: { id: "u1" } };
    mockMySlug = "alfa";
    mockSegments = ["(owner)", "agenda"];
    mockPathname = "/agenda";
    const view = await show();

    expect(view.queryByTestId("back")).toBeNull();
    expect(view.getByTestId("band-left").props.className).toContain("w-11");
  });

  it("renders left='none' without arrow", async () => {
    const view = await show(React.createElement(AppBand, { left: "none" }));

    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.queryByTestId("back")).toBeNull();
  });

  it("hides centered logo when logo={false}", async () => {
    const view = await show(React.createElement(AppBand, { left: "back", logo: false, onBack: jest.fn() }));

    expect(view.queryByTestId("back-to-hub")).toBeNull();
    expect(view.queryByTestId("wordmark", { includeHiddenElements: true })).toBeNull();
  });

  it("renders non-pressable Wordmark when logoLink={false}", async () => {
    const view = await show(React.createElement(AppBand, { logoLink: false }));

    expect(view.queryByTestId("back-to-hub")).toBeNull();
    const wordmark = view.getByTestId("wordmark");
    expect(wordmark.props.accessibilityRole).toBe("image");
    expect(wordmark.props.onPress).toBeUndefined();
  });

  it("hides Entrar when signIn={false} for visitors", async () => {
    const view = await show(React.createElement(AppBand, { signIn: false }));

    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
  });

  it("calls onSignIn instead of clearing pending booking when onSignIn is provided", async () => {
    const saved = {
      localDate: "2099-08-17",
      professionalId: "22222222-2222-4222-8222-222222222222",
      professionalServiceId: "33333333-3333-4333-8333-333333333333",
      shopId: "11111111-1111-4111-8111-111111111111",
      startsAt: "2099-08-17T12:00:00Z",
    };
    savePendingBooking(saved);
    const onSignIn = jest.fn();
    const view = await show(React.createElement(AppBand, { onSignIn }));

    await fireEvent.press(view.getByTestId("visitor-sign-in"));
    expect(onSignIn).toHaveBeenCalledTimes(1);
    expect(readPendingBooking()).not.toBeNull();
    expect(mockNavigate).toHaveBeenCalledWith("/login");
    clearPendingBooking();
  });

  it("clears pending booking when visitor taps Entrar without onSignIn", async () => {
    savePendingBooking({
      localDate: "2099-08-17",
      professionalId: "22222222-2222-4222-8222-222222222222",
      professionalServiceId: "33333333-3333-4333-8333-333333333333",
      shopId: "11111111-1111-4111-8111-111111111111",
      startsAt: "2099-08-17T12:00:00Z",
    });
    const view = await show(React.createElement(AppBand));

    await fireEvent.press(view.getByTestId("visitor-sign-in"));
    expect(readPendingBooking()).toBeNull();
    expect(mockNavigate).toHaveBeenCalledWith("/login");
  });

  it("clears pending booking when leaving to hub", async () => {
    savePendingBooking({
      localDate: "2099-08-17",
      professionalId: "22222222-2222-4222-8222-222222222222",
      professionalServiceId: "33333333-3333-4333-8333-333333333333",
      shopId: "11111111-1111-4111-8111-111111111111",
      startsAt: "2099-08-17T12:00:00Z",
    });
    const view = await show(React.createElement(AppBand));

    await fireEvent.press(view.getByTestId("hub-band-back"));
    expect(readPendingBooking()).toBeNull();
    expect(mockAssign).toHaveBeenCalledWith("https://zencpro.app/");
  });

  it("AppBandFrame renders standalone without focus effect and registers status bar via useEffect", async () => {
    mockRunFocusEffect = false;
    const view = await render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(StatusProbe),
        React.createElement(AppBandFrame, { center: React.createElement(Text, null, "Logo"), standalone: true }),
      ),
    );

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByText("Logo")).toBeTruthy();
    expect(view.getByTestId("status-probe").props.children).toBe("light");

    await view.unmount();
    await act(async () => {
      await flushMicrotasks();
    });
    const probe = await render(React.createElement(StatusProbe));
    expect(probe.getByTestId("status-probe").props.children).toBe("dark");
  });

  it("BandScreen omits top edge and includes bottom edge only when bottomInset={true}", async () => {
    mockInsets = { bottom: 18, left: 12, right: 14, top: 24 };
    const withoutBottom = await show(
      React.createElement(BandScreen, { left: "back", onBack: jest.fn(), testID: "band-root" }, React.createElement(Text, null, "Body")),
    );
    const styleA = StyleSheet.flatten(withoutBottom.getByTestId("band-root").props.style);
    expect(styleA.paddingTop).toBeUndefined();
    expect(styleA.paddingBottom).toBeUndefined();
    expect(styleA.paddingLeft).toBe(12);
    expect(styleA.paddingRight).toBe(14);
    await withoutBottom.unmount();

    const withBottom = await show(
      React.createElement(BandScreen, { bottomInset: true, left: "back", onBack: jest.fn(), testID: "band-root" }, React.createElement(Text, null, "Body")),
    );
    const styleB = StyleSheet.flatten(withBottom.getByTestId("band-root").props.style);
    expect(styleB.paddingTop).toBeUndefined();
    expect(styleB.paddingBottom).toBe(18);
  });
});
