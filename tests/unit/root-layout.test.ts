import React from "react";
import { render } from "@testing-library/react-native";

// The mocked Stack must be created *inside* the jest.mock() factory, not
// captured from an outer `const`. Plain `import` statements (including the
// one below that pulls in app/_layout, which itself requires "expo-router")
// are hoisted above every other top-level statement by the ESM->CJS
// transform, ahead of any `const` in this file, regardless of source order.
// A `const` referenced by the factory would still be uninitialized the
// first time the factory actually runs.
jest.mock("expo-font", () => ({ useFonts: jest.fn() }));
jest.mock("expo-status-bar", () => ({ StatusBar: jest.fn(() => null) }));
jest.mock("../../src/lib/monitoring/sentry", () => ({ initMonitoring: () => false, withMonitoring: (component: unknown) => component }));
jest.mock("expo-router", () => ({
  DefaultTheme: { colors: { background: "grey", primary: "blue" } },
  Stack: jest.fn(() => null),
  ThemeProvider: jest.fn(({ children }: { children: unknown }) => children),
  useRouter: () => ({ replace: jest.fn() }),
  useSegments: () => [],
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
  useCurrentShop: () => ({ shop: null }),
}));
jest.mock("../../src/features/legal/use-pending-legal", () => ({ usePendingLegal: () => ({ isLoading: false, pending: [] }) }));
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
import { useSupabaseSession } from "../../src/providers/AppProviders";
import RootLayout, { RootNavigator } from "../../app/_layout";

const mockedUseFonts = jest.mocked(useFonts);
const mockedUseSupabaseSession = jest.mocked(useSupabaseSession);
const mockedStack = jest.mocked(MockedStack);

describe("RootNavigator font gate", () => {
  beforeEach(() => {
    mockedStack.mockClear();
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
});
