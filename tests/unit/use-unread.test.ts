import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockMarkRead = jest.fn();
const mockDeleteNotifications = jest.fn();
const mockListNotifications = jest.fn();
let mockProfile = { role: "customer", userId: "u1" };

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => "/notifications",
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: mockProfile, session: { user: { id: "u1" } }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop-1" } }) }));
jest.mock("../../src/features/notifications/inbox-api", () => {
  const actual = jest.requireActual("../../src/features/notifications/inbox-api");
  return {
    ...actual,
    deleteNotifications: (...args: unknown[]) => mockDeleteNotifications(...args),
    listNotifications: (...args: unknown[]) => mockListNotifications(...args),
    markRead: (...args: unknown[]) => mockMarkRead(...args),
  };
});

import NotificationsScreen from "../../src/features/notifications/NotificationsScreen";
import { useUnreadCount } from "../../src/features/notifications/use-unread";
import i18n from "../../src/i18n";

const makeClient = () => new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 60_000, retry: false } } });
const wrap = (client: QueryClient) => ({ children }: { children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client }, children);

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

describe("useUnreadCount", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  beforeEach(() => {
    focusManager.setFocused(true);
    mockProfile = { role: "customer", userId: "u1" };
    mockRpc.mockReset().mockResolvedValue({ data: 2, error: null });
    mockListNotifications.mockReset().mockResolvedValue([item]);
    mockMarkRead.mockReset().mockResolvedValue(1);
    mockDeleteNotifications.mockReset().mockResolvedValue(1);
  });

  afterEach(() => {
    focusManager.setFocused(undefined);
    jest.useRealTimers();
  });

  it("does not ask again when another tab mounts within 20 seconds", async () => {
    jest.useFakeTimers();
    const client = makeClient();
    const first = await renderHook(() => useUnreadCount(), { wrapper: wrap(client) });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(first.result.current.data).toBe(2);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith("count_unread_notifications", { p_audience: "personal", p_shop_id: null });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5_000);
    });
    const second = await renderHook(() => useUnreadCount(), { wrapper: wrap(client) });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(second.result.current.data).toBe(2);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    await first.unmount();
    await second.unmount();
    client.clear();
  });

  it("still polls every 30 seconds", async () => {
    jest.useFakeTimers();
    const client = makeClient();
    const hook = await renderHook(() => useUnreadCount(), { wrapper: wrap(client) });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(hook.result.current.data).toBe(2);
    expect(mockRpc).toHaveBeenCalledTimes(1);

    mockRpc.mockResolvedValue({ data: 3, error: null });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
      await Promise.resolve();
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(50);
    });
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(hook.result.current.data).toBe(3);
    await hook.unmount();
    client.clear();
  });

  it("still refetches when returning to the app after the count is stale", async () => {
    jest.useFakeTimers();
    const client = makeClient();
    const hook = await renderHook(() => useUnreadCount(), { wrapper: wrap(client) });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(hook.result.current.data).toBe(2);
    expect(mockRpc).toHaveBeenCalledTimes(1);

    await act(async () => {
      focusManager.setFocused(false);
      await jest.advanceTimersByTimeAsync(21_000);
      focusManager.setFocused(true);
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockRpc).toHaveBeenCalledTimes(2);
    await hook.unmount();
    client.clear();
  });

  it("refreshes immediately when notifications are read or deleted", async () => {
    const client = makeClient();
    function ScreenWithBell() {
      useUnreadCount();
      return React.createElement(NotificationsScreen);
    }
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(ScreenWithBell)));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.getByTestId("notifications-read-all")).toBeTruthy());

    await fireEvent.press(view.getByTestId("notifications-read-all"));
    await waitFor(() => expect(mockMarkRead).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(2));

    await fireEvent.press(view.getByTestId("notifications-clear"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(mockDeleteNotifications).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(3));
    await view.unmount();
    client.clear();
  });
});
