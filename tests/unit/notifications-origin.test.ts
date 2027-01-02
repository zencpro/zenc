import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Platform } from "react-native";

import { hardwareBack } from "./hardware-back";

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockDismissTo = jest.fn();
const mockNavigate = jest.fn();
const mockCanGoBack = jest.fn(() => false);
const mockParentBack = jest.fn();
const mockListNotifications = jest.fn();
const mockFocus: Array<() => void | (() => void)> = [];
const mockScreenEdges: Array<string[] | undefined> = [];

let mockPathname = "/revenue";
let mockGlobalParams: Record<string, string | string[] | undefined> = {};
let mockLocalParams: Record<string, string | string[] | undefined> = {};
let mockProfile: { role: "customer" | "owner" | "professional"; userId: string } = { role: "owner", userId: "u1" };

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("../../src/components/ui/Screen", () => {
  const actual = jest.requireActual("../../src/components/ui/Screen");
  const { createElement } = jest.requireActual("react");

  return {
    ...actual,
    Screen: (props: Record<string, unknown>) => {
      mockScreenEdges.push(props.edges as string[] | undefined);
      return createElement(actual.Screen, props);
    },
  };
});
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual("react") as typeof import("react");
    useEffect(() => {
      mockFocus.push(callback);
      return callback();
    }, [callback]);
  },
  useGlobalSearchParams: () => mockGlobalParams,
  useLocalSearchParams: () => mockLocalParams,
  usePathname: () => mockPathname,
  useRouter: () => ({
    back: mockBack,
    canGoBack: mockCanGoBack,
    dismissTo: mockDismissTo,
    navigate: mockNavigate,
    push: mockPush,
    replace: jest.fn(),
    setParams: jest.fn(),
  }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockParentBack }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: mockProfile,
    session: { user: { id: "u1" } },
    supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop-1" }, status: "ready" }) }));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 1 }) }));
jest.mock("../../src/features/notifications/inbox-api", () => ({
  deleteNotifications: jest.fn(),
  listNotifications: (...args: unknown[]) => mockListNotifications(...args),
  markRead: jest.fn(),
}));
jest.mock("lucide-react-native", () => {
  const actual = jest.requireActual("lucide-react-native");
  const { createElement } = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");

  return {
    ...actual,
    Trash2: (props: Record<string, unknown>) => createElement(View, { ...props, testID: "icon-trash2" }),
    X: (props: Record<string, unknown>) => createElement(View, { ...props, testID: "icon-x" }),
  };
});

import { NotificationBell } from "../../src/components/domain/NotificationBell";
import NotificationsScreen from "../../src/features/notifications/NotificationsScreen";
import i18n from "../../src/i18n";
import { clearKeepFreshFlow, useFreshOnFocus } from "../../src/lib/navigation/use-fresh-on-focus";

const item = {
  appointmentId: null,
  businessName: "Espaço Marina",
  businessTimezone: "America/Sao_Paulo",
  createdAt: "2026-12-30T12:00:00Z",
  id: "n1",
  kind: "appointment_confirmed" as const,
  params: {
    amountCents: null,
    bookedByAccount: undefined,
    customerName: "Ana",
    intervalWeeks: null,
    name: undefined,
    packageName: "",
    paidOn: "",
    priceOnRequest: false,
    professionalName: "Bia",
    professionalNames: "",
    serviceName: "Corte",
    startsAt: "2026-12-31T13:00:00Z",
  },
  readAt: null,
};

const wrap = (element: React.ReactElement) =>
  React.createElement(
    QueryClientProvider,
    { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
    element,
  );

describe("NotificationBell origin param", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = "/revenue";
    mockGlobalParams = {};
    mockLocalParams = {};
    mockProfile = { role: "owner", userId: "u1" };
    clearKeepFreshFlow();
  });

  it("pushes role notifications path with encoded current origin and drops ephemeral params", async () => {
    mockProfile = { role: "customer", userId: "u1" };
    mockPathname = "/book/date";
    mockGlobalParams = { booked: "1", professionalId: "p1", shopId: "s1", slotLost: "1" };

    const view = await render(React.createElement(NotificationBell));
    await fireEvent.press(view.getByTestId("notification-bell"));

    expect(mockPush).toHaveBeenCalledWith(
      `/notifications?from=${encodeURIComponent("/book/date?professionalId=p1&shopId=s1")}`,
    );
  });

  it.each([
    ["owner", "/owner-notifications", "/revenue"],
    ["professional", "/professional-notifications", "/earnings"],
  ] as const)("passes ?from= for %s", async (role, path, origin) => {
    mockProfile = { role, userId: "u1" };
    mockPathname = origin;
    mockGlobalParams = {};

    const view = await render(React.createElement(NotificationBell));
    await fireEvent.press(view.getByTestId("notification-bell"));

    expect(mockPush).toHaveBeenCalledWith(`${path}?from=${encodeURIComponent(origin)}`);
  });
});

describe("NotificationsScreen band, icon, and back origin", () => {
  const hwBack = hardwareBack();
  const originalOS = Platform.OS;

  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockFocus.length = 0;
    mockScreenEdges.length = 0;
    mockCanGoBack.mockReturnValue(false);
    mockListNotifications.mockResolvedValue([item]);
    mockProfile = { role: "owner", userId: "u1" };
    mockPathname = "/owner-notifications";
    mockGlobalParams = {};
    mockLocalParams = {};
    clearKeepFreshFlow();
    hwBack.install();
  });

  afterEach(() => {
    Object.defineProperty(Platform, "OS", { configurable: true, value: originalOS });
  });

  it("renders BandScreen without bell or Entrar and uses Trash2 for clear-all", async () => {
    const view = await render(wrap(React.createElement(NotificationsScreen, { audience: "work", role: "owner" })));
    await waitFor(() => expect(view.getByTestId("notifications-clear")).toBeTruthy());

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.queryByTestId("notification-bell")).toBeNull();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    expect(view.getByTestId("icon-trash2")).toBeTruthy();
    expect(view.queryByTestId("icon-x")).toBeNull();
    expect(view.getByTestId("notifications-clear").props.accessibilityLabel).toBe(i18n.t("notifications.clearAll"));
  });

  it("pads bottom inset for customer only and never pads top", async () => {
    mockProfile = { role: "customer", userId: "u1" };
    mockPathname = "/notifications";
    await render(wrap(React.createElement(NotificationsScreen, { audience: "personal", role: "customer" })));
    expect(mockScreenEdges[mockScreenEdges.length - 1]).toEqual(["left", "right", "bottom"]);

    mockProfile = { role: "owner", userId: "u1" };
    mockPathname = "/owner-notifications";
    await render(wrap(React.createElement(NotificationsScreen, { audience: "work", role: "owner" })));
    expect(mockScreenEdges[mockScreenEdges.length - 1]).toEqual(["left", "right"]);
  });

  it("customer with from and history calls router.back()", async () => {
    mockProfile = { role: "customer", userId: "u1" };
    mockLocalParams = { from: "/book/date?shopId=s1" };
    mockCanGoBack.mockReturnValue(true);

    const view = await render(wrap(React.createElement(NotificationsScreen, { audience: "personal", role: "customer" })));
    await fireEvent.press(view.getByTestId("back"));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it("customer with from and no history (reload) calls router.dismissTo(from)", async () => {
    mockProfile = { role: "customer", userId: "u1" };
    mockLocalParams = { from: "/book/date?shopId=s1" };
    mockCanGoBack.mockReturnValue(false);

    const view = await render(wrap(React.createElement(NotificationsScreen, { audience: "personal", role: "customer" })));
    await fireEvent.press(view.getByTestId("back"));

    expect(mockDismissTo).toHaveBeenCalledWith("/book/date?shopId=s1");
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("staff with from calls router.navigate(from) and preserves the matching flow on next focus", async () => {
    let flowGen = -1;
    function FakeFlow() {
      flowGen = useFreshOnFocus().generation;
      return null;
    }

    mockPathname = "/package-sell";
    const flowView = await render(React.createElement(FakeFlow));
    expect(flowGen).toBe(0);

    mockProfile = { role: "owner", userId: "u1" };
    mockPathname = "/owner-notifications";
    mockLocalParams = { from: "/package-sell" };
    const notifView = await render(wrap(React.createElement(NotificationsScreen, { audience: "work", role: "owner" })));

    await fireEvent.press(notifView.getByTestId("back"));
    expect(mockNavigate).toHaveBeenCalledWith("/package-sell");

    // Returning to /package-sell keeps the flow at generation 0.
    await act(async () => { mockFocus[0]?.(); });
    expect(flowGen).toBe(0);

    // Next focus without Notifications arrow restarts.
    await act(async () => { mockFocus[0]?.(); });
    expect(flowGen).toBe(1);

    await flowView.unmount();
    await notifView.unmount();
  });

  it("staff Android hardware back with from returns to origin and keeps the flow", async () => {
    Object.defineProperty(Platform, "OS", { configurable: true, value: "android" });
    mockProfile = { role: "professional", userId: "u1" };
    mockLocalParams = { from: "/earnings" };

    await render(wrap(React.createElement(NotificationsScreen, { audience: "work", role: "professional" })));
    await act(async () => { expect(hwBack.press()).toBe(true); });

    expect(mockNavigate).toHaveBeenCalledWith("/earnings");
  });

  it.each([undefined, "//evil.com", "https://evil.com", "/notifications", "/owner-notifications?from=/a"])(
    "falls back to fixed parent when from is %s",
    async (raw) => {
      mockLocalParams = raw ? { from: raw } : {};
      const view = await render(wrap(React.createElement(NotificationsScreen, { audience: "work", role: "owner" })));

      await fireEvent.press(view.getByTestId("back"));

      expect(mockParentBack).toHaveBeenCalledTimes(1);
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockBack).not.toHaveBeenCalled();
      expect(mockDismissTo).not.toHaveBeenCalled();
    },
  );
});
