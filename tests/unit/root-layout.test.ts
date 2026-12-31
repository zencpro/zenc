import React from "react";
import { render } from "@testing-library/react-native";

// The mocked Stack must be created *inside* the jest.mock() factory, not
// captured from an outer `const`. Plain `import` statements (including the
// one below that pulls in app/_layout, which itself requires "expo-router")
// are hoisted above every other top-level statement by the ESM->CJS
// transform, ahead of any `const` in this file, regardless of source order.
// A `const` referenced by the factory would still be uninitialized the
// first time the factory actually runs.
const mockReplace = jest.fn();
let mockSegments: string[] = [];
let mockShopState: { shop: { id: string; ready?: boolean } | null; slug?: string | null; status?: string } = { shop: null, slug: null };
let mockWorkPlace: { data?: { slug: string } | null; isError: boolean } = { data: null, isError: false };
const mockUsePendingLegal = jest.fn(() => ({ isLoading: false, pending: [] }));

jest.mock("expo-font", () => ({ useFonts: jest.fn() }));
jest.mock("expo-status-bar", () => ({ StatusBar: jest.fn(() => null) }));
jest.mock("../../src/lib/monitoring/sentry", () => ({ initMonitoring: () => false, withMonitoring: (component: unknown) => component }));
jest.mock("expo-router", () => ({
  DefaultTheme: { colors: { background: "grey", primary: "blue" } },
  Stack: jest.fn(() => null),
  ThemeProvider: jest.fn(({ children }: { children: unknown }) => children),
  useRouter: () => ({ replace: mockReplace }),
  useSegments: () => mockSegments,
}));
jest.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: jest.fn(({ children }: { children: unknown }) => children),
}));
// The router mounts SafeAreaProvider above the layout; it is mocked here, so the notice host gets its inset from this.
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("../../src/features/auth/session", () => ({
  resolveAuthRedirect: jest.fn(() => null),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  CurrentShopProvider: ({ children }: { children: unknown }) => children,
  useCurrentShop: () => mockShopState,
  useOptionalCurrentShop: () => mockShopState,
}));
jest.mock("../../src/features/legal/use-pending-legal", () => ({ usePendingLegal: (...args: unknown[]) => mockUsePendingLegal(...(args as [])) }));
jest.mock("../../src/features/shops/my-shop", () => ({
  ...jest.requireActual("../../src/features/shops/my-shop"),
  useMyWorkPlace: () => mockWorkPlace,
}));
jest.mock("../../src/features/shops/ShopGate", () => ({
  ShopGate: ({ children }: { children: unknown }) => children,
}));
jest.mock("../../src/features/notifications/NotificationsPromptGate", () => ({ NotificationsPromptGate: () => null }));
jest.mock("../../src/features/shops/ShopThemeProvider", () => ({
  ShopThemeProvider: ({ children }: { children: unknown }) => children,
}));
jest.mock("../../src/providers/AppProviders", () => ({
  AppProviders: ({ children }: { children: unknown }) => children,
  useSupabaseSession: jest.fn(),
}));

import { useFonts } from "expo-font";
import { StatusBar as MockedStatusBar } from "expo-status-bar";
import { Stack as MockedStack, ThemeProvider as MockedThemeProvider } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { DEFAULT_COLORS } from "../../src/lib/design/colors";
import { clearPendingBooking, readPendingBooking, savePendingBooking } from "../../src/features/booking/pending-booking";
import { resolveAuthRedirect } from "../../src/features/auth/session";
import { useSupabaseSession } from "../../src/providers/AppProviders";
import RootLayout, { RootNavigator } from "../../app/_layout";

const mockedUseFonts = jest.mocked(useFonts);
const mockedUseSupabaseSession = jest.mocked(useSupabaseSession);
const mockedStack = jest.mocked(MockedStack);

describe("RootNavigator font gate", () => {
  beforeEach(() => {
    mockedStack.mockClear();
    mockReplace.mockClear();
    mockSegments = [];
    jest.mocked(resolveAuthRedirect).mockReturnValue(null);
    mockShopState = { shop: null, slug: null };
    mockWorkPlace = { data: null, isError: false };
    mockUsePendingLegal.mockClear();
    clearPendingBooking();
  });

  it("marks the window as booted when the root layout module loads", () => {
    expect((window as Window & { __zencBooted?: boolean }).__zencBooted).toBe(true);
  });

  it("shows the loading view when fonts have not finished loading", async () => {
    mockedUseFonts.mockReturnValue([false, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: null, refreshProfile: jest.fn(), session: null, sessionEnded: false, supabase: {} as never,
    });

    await render(React.createElement(RootNavigator));

    expect(mockedStack).not.toHaveBeenCalled();
  });

  it("shows the loading view when auth is loading, even if fonts are ready", async () => {
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: true, profile: null, refreshProfile: jest.fn(), session: null, sessionEnded: false, supabase: {} as never,
    });

    await render(React.createElement(RootNavigator));

    expect(mockedStack).not.toHaveBeenCalled();
  });

  it("renders the stack once both auth and fonts are ready", async () => {
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: null, refreshProfile: jest.fn(), session: null, sessionEnded: false, supabase: {} as never,
    });

    await render(React.createElement(RootNavigator));

    expect(mockedStack).toHaveBeenCalled();
  });

  it("wraps the app in a gesture root so native gestures work inside the pager", async () => {
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: null, refreshProfile: jest.fn(), session: null, sessionEnded: false, supabase: {} as never,
    });

    await render(React.createElement(RootLayout));

    expect(GestureHandlerRootView).toHaveBeenCalled();
    expect(jest.mocked(GestureHandlerRootView).mock.calls[0][0]).toMatchObject({ style: { flex: 1 } });
  });

  it("renders a base dark StatusBar so leaving screens with light icons restores dark icons", async () => {
    jest.mocked(MockedStatusBar).mockClear();
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: null, refreshProfile: jest.fn(), session: null, sessionEnded: false, supabase: {} as never,
    });

    await render(React.createElement(RootLayout));

    expect(jest.mocked(MockedStatusBar)).toHaveBeenCalled();
    expect(jest.mocked(MockedStatusBar).mock.calls[0][0]).toMatchObject({ style: "dark" });
  });

  it("paints navigator scenes with the app canvas instead of the default grey", async () => {
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: null, refreshProfile: jest.fn(), session: null, sessionEnded: false, supabase: {} as never,
    });

    await render(React.createElement(RootNavigator));

    const theme = jest.mocked(MockedThemeProvider).mock.calls[0][0] as unknown as { value: { colors: Record<string, string> } };

    expect(theme.value.colors.background).toBe(DEFAULT_COLORS.canvas);
    expect(theme.value.colors.primary).toBe("blue");
  });

  it("holds redirect while shopStatus is loading and there is a pending booking, then checks shopId once ready", async () => {
    savePendingBooking({
      localDate: "2099-08-17",
      professionalId: "22222222-2222-4222-8222-222222222222",
      professionalServiceId: "33333333-3333-4333-8333-333333333333",
      shopId: "11111111-1111-4111-8111-111111111111",
      startsAt: "2099-08-17T12:00:00Z",
    });
    jest.mocked(resolveAuthRedirect).mockReturnValue("/home");
    mockShopState = { shop: null, status: "loading" };
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: { role: "customer" } as never, refreshProfile: jest.fn(), session: { user: { id: "u1" } } as never, sessionEnded: false, supabase: {} as never,
    });

    const view = await render(React.createElement(RootNavigator));
    expect(mockReplace).not.toHaveBeenCalled();

    mockShopState = { shop: { id: "99999999-9999-4999-8999-999999999999" }, status: "ready" };
    await view.rerender(React.createElement(RootNavigator));
    expect(readPendingBooking()).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith("/home");
  });

  it("on the bare address nobody is sent into the booking of a business", async () => {
    savePendingBooking({ professionalId: "22222222-2222-4222-8222-222222222222", shopId: "11111111-1111-4111-8111-111111111111", step: "service" });
    jest.mocked(resolveAuthRedirect).mockClear().mockReturnValue(null as never);
    mockShopState = { shop: null, status: "no-slug" };
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: { role: "customer" } as never, refreshProfile: jest.fn(), session: { user: { id: "u1" } } as never, sessionEnded: false, supabase: {} as never,
    });

    await render(React.createElement(RootNavigator));
    expect(jest.mocked(resolveAuthRedirect).mock.calls.at(-1)?.[0].pendingBookingHref).toBeNull();
  });

  it("keeps the loading spinner without a band", async () => {
    mockedUseFonts.mockReturnValue([false, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: null, refreshProfile: jest.fn(), session: null, sessionEnded: false, supabase: {} as never,
    });

    const view = await render(React.createElement(RootNavigator));
    expect(view.queryByTestId("shop-hub-band")).toBeNull();
  });

  it("keeps pending booking for staff and waits for shop loading before redirecting", async () => {
    savePendingBooking({
      localDate: "2099-08-17",
      professionalId: "22222222-2222-4222-8222-222222222222",
      professionalServiceId: "33333333-3333-4333-8333-333333333333",
      shopId: "11111111-1111-4111-8111-111111111111",
      startsAt: "2099-08-17T12:00:00Z",
    });
    jest.mocked(resolveAuthRedirect).mockReturnValue("/book/review");
    mockShopState = { shop: null, slug: "beta", status: "loading" };
    mockWorkPlace = { data: { slug: "alfa" }, isError: false };
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: { role: "owner" } as never, refreshProfile: jest.fn(), session: { user: { id: "u1" } } as never, sessionEnded: false, supabase: {} as never,
    });

    const view = await render(React.createElement(RootNavigator));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(readPendingBooking()).not.toBeNull();

    mockShopState = { shop: { id: "11111111-1111-4111-8111-111111111111", ready: true }, slug: "beta", status: "ready" };
    await view.rerender(React.createElement(RootNavigator));
    expect(jest.mocked(resolveAuthRedirect).mock.calls.at(-1)?.[0].pendingBookingHref).toContain("/book/review");
    expect(mockReplace).toHaveBeenCalledWith("/book/review");
  });

  it("holds redirect while a staff member's work place is still loading, and passes workPlaceError when offline", async () => {
    jest.mocked(resolveAuthRedirect).mockReturnValue("/");
    mockShopState = { shop: { id: "s1", ready: true }, slug: "alfa", status: "ready" };
    mockWorkPlace = { data: undefined, isError: false };
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: { role: "owner" } as never, refreshProfile: jest.fn(), session: { user: { id: "u1" } } as never, sessionEnded: false, supabase: {} as never,
    });

    const view = await render(React.createElement(RootNavigator));
    expect(mockReplace).not.toHaveBeenCalled();

    mockWorkPlace = { data: undefined, isError: true };
    await view.rerender(React.createElement(RootNavigator));
    expect(jest.mocked(resolveAuthRedirect).mock.calls.at(-1)?.[0]).toMatchObject({ isOwnShop: false, workPlaceError: true });
    expect(mockReplace).toHaveBeenCalledWith("/");
  });

  it("asks for the business agreement only when an owner is at their own open shop (D1)", async () => {
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: { role: "owner" } as never, refreshProfile: jest.fn(), session: { user: { id: "u1" } } as never, sessionEnded: false, supabase: {} as never,
    });
    mockWorkPlace = { data: { slug: "alfa" }, isError: false };

    mockShopState = { shop: { id: "s2", ready: true }, slug: "beta", status: "ready" };
    const otherView = await render(React.createElement(RootNavigator));
    expect(mockUsePendingLegal).toHaveBeenLastCalledWith(false);
    await otherView.unmount();

    mockShopState = { shop: { id: "s1", ready: false }, slug: "alfa", status: "ready" };
    const setupView = await render(React.createElement(RootNavigator));
    expect(mockUsePendingLegal).toHaveBeenLastCalledWith(false);
    await setupView.unmount();

    mockShopState = { shop: { id: "s1", ready: true }, slug: "alfa", status: "ready" };
    const ownView = await render(React.createElement(RootNavigator));
    expect(mockUsePendingLegal).toHaveBeenLastCalledWith(true);
    await ownView.unmount();
  });

  it("does not call router.replace while ShopGate is redirecting staff from a work path at another address on web", async () => {
    const { Platform } = jest.requireActual("react-native") as typeof import("react-native");
    jest.replaceProperty(Platform, "OS", "web");
    jest.mocked(resolveAuthRedirect).mockReturnValue("/");
    mockSegments = ["(owner)", "agenda"];
    mockShopState = { shop: { id: "s2", ready: true }, slug: "beta", status: "ready" };
    mockWorkPlace = { data: { slug: "alfa" }, isError: false };
    mockedUseFonts.mockReturnValue([true, null] as never);
    mockedUseSupabaseSession.mockReturnValue({
      isLoading: false, profile: { role: "owner" } as never, refreshProfile: jest.fn(), session: { user: { id: "u1" } } as never, sessionEnded: false, supabase: {} as never,
    });

    const view = await render(React.createElement(RootNavigator));
    expect(mockReplace).not.toHaveBeenCalled();

    jest.replaceProperty(Platform, "OS", "ios");
    await view.rerender(React.createElement(RootNavigator));
    expect(mockReplace).toHaveBeenCalledWith("/");
    jest.restoreAllMocks();
  });
});
