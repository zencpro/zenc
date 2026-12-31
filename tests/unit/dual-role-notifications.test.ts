import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockRpc = jest.fn();
const mockListNotifications = jest.fn();
const mockMarkRead = jest.fn();
const mockDeleteNotifications = jest.fn();

let mockPathname = "/agenda";
let mockProfile: { role: "customer" | "owner" | "professional"; userId: string } = { role: "owner", userId: "u1" };
let mockShopId: string | null = "shop-1";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => mockPathname,
  useRouter: () => ({ back: jest.fn(), canGoBack: () => false, dismissTo: jest.fn(), navigate: jest.fn(), push: mockPush, replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: mockProfile,
    session: { user: { id: mockProfile.userId } },
    supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: mockShopId ? { id: mockShopId } : null, status: mockShopId ? "ready" : "no-slug" }),
}));
jest.mock("../../src/features/notifications/inbox-api", () => {
  const actual = jest.requireActual("../../src/features/notifications/inbox-api");
  return {
    ...actual,
    deleteNotifications: (...args: unknown[]) => mockDeleteNotifications(...args),
    listNotifications: (...args: unknown[]) => mockListNotifications(...args),
    markRead: (...args: unknown[]) => mockMarkRead(...args),
  };
});

import OwnerNotificationsScreen from "../../app/(owner)/owner-notifications";
import ProfessionalNotificationsScreen from "../../app/(professional)/professional-notifications";
import CustomerNotificationsScreen from "../../app/(customer)/notifications";
import { NotificationBell } from "../../src/components/domain/NotificationBell";
import NotificationsScreen from "../../src/features/notifications/NotificationsScreen";
import { RecordsFoundNotice } from "../../src/features/notifications/RecordsFoundNotice";
import { useUnreadCount } from "../../src/features/notifications/use-unread";
import i18n from "../../src/i18n";

const makeClient = () => new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 60_000, retry: false } } });
const wrap = (client: QueryClient, node: React.ReactElement) => React.createElement(QueryClientProvider, { client }, node);

const sampleItem = (id: string, kind: "appointment_booked" | "appointment_confirmed" | "records_found", readAt: string | null = null) => ({
  appointmentId: kind === "records_found" ? null : "a1",
  businessName: "Studio A",
  businessTimezone: "America/Sao_Paulo",
  createdAt: "2026-12-30T12:00:00Z",
  id,
  kind,
  params: {
    amountCents: null,
    customerName: "Ana",
    intervalWeeks: null,
    packageName: "",
    paidOn: "",
    priceOnRequest: false,
    professionalName: "Bia",
    professionalNames: "",
    serviceName: "Corte",
    startsAt: "2026-12-31T13:00:00Z",
  },
  readAt,
});

describe("dual-role notifications", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = "/agenda";
    mockProfile = { role: "owner", userId: "u1" };
    mockShopId = "shop-1";
    mockRpc.mockResolvedValue({ data: 2, error: null });
    mockListNotifications.mockResolvedValue([]);
    mockMarkRead.mockResolvedValue(1);
    mockDeleteNotifications.mockResolvedValue(1);
  });

  it("owner on /agenda gets work badge and opens /owner-notifications", async () => {
    const client = makeClient();
    const view = await render(wrap(client, React.createElement(NotificationBell)));

    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("count_unread_notifications", { p_audience: "work", p_shop_id: "shop-1" }));
    await waitFor(() => expect(view.getByTestId("notification-badge")).toHaveTextContent("2"));

    await fireEvent.press(view.getByTestId("notification-bell"));
    expect(mockPush).toHaveBeenCalledWith(`/owner-notifications?from=${encodeURIComponent("/agenda")}`);
    await view.unmount();
    client.clear();
  });

  it.each(["/home", "/business"])("owner on %s gets personal badge and opens /notifications", async (path) => {
    mockPathname = path;
    mockRpc.mockResolvedValue({ data: 5, error: null });
    const client = makeClient();
    const view = await render(wrap(client, React.createElement(NotificationBell)));

    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("count_unread_notifications", { p_audience: "personal", p_shop_id: null }));
    await waitFor(() => expect(view.getByTestId("notification-badge")).toHaveTextContent("5"));

    await fireEvent.press(view.getByTestId("notification-bell"));
    expect(mockPush).toHaveBeenCalledWith(`/notifications?from=${encodeURIComponent(path)}`);
    await view.unmount();
    client.clear();
  });

  it("keeps work and personal unread caches separate at the same shop", async () => {
    const client = makeClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children);

    mockPathname = "/agenda";
    mockRpc.mockResolvedValueOnce({ data: 1, error: null });
    const work = await renderHook(() => useUnreadCount(), { wrapper });
    await waitFor(() => expect(work.result.current.data).toBe(1));

    mockPathname = "/home";
    mockRpc.mockResolvedValueOnce({ data: 4, error: null });
    const personal = await renderHook(() => useUnreadCount(), { wrapper });
    await waitFor(() => expect(personal.result.current.data).toBe(4));

    const keys = client.getQueryCache().getAll().map((query) => query.queryKey);
    expect(keys).toContainEqual(["notifications-unread", "u1", "work", "shop-1"]);
    expect(keys).toContainEqual(["notifications-unread", "u1", "personal", null]);

    await work.unmount();
    await personal.unmount();
    client.clear();
  });

  it("professional gets work bell on /my-agenda and personal bell on /home", async () => {
    mockProfile = { role: "professional", userId: "u2" };
    const client = makeClient();

    mockPathname = "/my-agenda";
    const workView = await render(wrap(client, React.createElement(NotificationBell)));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("count_unread_notifications", { p_audience: "work", p_shop_id: "shop-1" }));
    await fireEvent.press(workView.getByTestId("notification-bell"));
    expect(mockPush).toHaveBeenCalledWith(`/professional-notifications?from=${encodeURIComponent("/my-agenda")}`);
    await workView.unmount();

    mockPathname = "/home";
    const personalView = await render(wrap(client, React.createElement(NotificationBell)));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("count_unread_notifications", { p_audience: "personal", p_shop_id: null }));
    await fireEvent.press(personalView.getByTestId("notification-bell"));
    expect(mockPush).toHaveBeenCalledWith(`/notifications?from=${encodeURIComponent("/home")}`);
    await personalView.unmount();
    client.clear();
  });

  it.each(["owner", "professional"] as const)("RecordsFoundNotice runs for signed-in %s with personal audience", async (role) => {
    mockProfile = { role, userId: "u1" };
    mockListNotifications.mockResolvedValue([sampleItem("rf1", "records_found")]);
    const client = makeClient();
    const view = await render(wrap(client, React.createElement(RecordsFoundNotice)));

    await waitFor(() => expect(mockListNotifications).toHaveBeenCalledWith(expect.anything(), null, 50, "personal"));
    await waitFor(() => expect(view.getByText(i18n.t("notifications.records_found.title"))).toBeTruthy());

    await act(async () => {
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    });
    expect(mockMarkRead).toHaveBeenCalledWith(expect.anything(), ["rf1"], undefined, "personal");
    await view.unmount();
    client.clear();
  });

  it("screen wrappers pass the right audience and role", async () => {
    const client = makeClient();

    mockProfile = { role: "owner", userId: "u1" };
    mockPathname = "/owner-notifications";
    mockListNotifications.mockResolvedValue([sampleItem("w1", "appointment_booked")]);
    const ownerView = await render(wrap(client, React.createElement(OwnerNotificationsScreen)));
    await waitFor(() => expect(mockListNotifications).toHaveBeenCalledWith(expect.anything(), "shop-1", 50, "work"));
    await waitFor(() => expect(ownerView.getByTestId("notifications-read-all")).toBeTruthy());
    await fireEvent.press(ownerView.getByTestId("notifications-read-all"));
    await waitFor(() => expect(mockMarkRead).toHaveBeenCalledWith(expect.anything(), undefined, "shop-1", "work"));
    await fireEvent.press(ownerView.getByTestId("notifications-clear"));
    await fireEvent.press(ownerView.getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(mockDeleteNotifications).toHaveBeenCalledWith(expect.anything(), undefined, "shop-1", "work"));
    await ownerView.unmount();

    mockProfile = { role: "professional", userId: "u1" };
    mockPathname = "/professional-notifications";
    mockListNotifications.mockResolvedValue([]);
    const proView = await render(wrap(client, React.createElement(ProfessionalNotificationsScreen)));
    await waitFor(() => expect(mockListNotifications).toHaveBeenCalledWith(expect.anything(), "shop-1", 50, "work"));
    await waitFor(() => expect(proView.getByText(i18n.t("notifications.empty"))).toBeTruthy());
    await proView.unmount();

    mockProfile = { role: "owner", userId: "u1" };
    mockPathname = "/notifications";
    mockListNotifications.mockResolvedValue([sampleItem("p1", "appointment_confirmed")]);
    const personalView = await render(wrap(client, React.createElement(CustomerNotificationsScreen)));
    await waitFor(() => expect(mockListNotifications).toHaveBeenCalledWith(expect.anything(), null, 50, "personal"));
    await waitFor(() => expect(personalView.getByText("Studio A")).toBeTruthy());
    await fireEvent.press(personalView.getByTestId("notifications-read-all"));
    await waitFor(() => expect(mockMarkRead).toHaveBeenCalledWith(expect.anything(), undefined, undefined, "personal"));
    await fireEvent.press(personalView.getByTestId("notifications-clear"));
    await fireEvent.press(personalView.getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(mockDeleteNotifications).toHaveBeenCalledWith(expect.anything(), undefined, undefined, "personal"));
    await personalView.unmount();
    client.clear();
  });

  it("uses personal defaults on NotificationsScreen", async () => {
    mockProfile = { role: "owner", userId: "u1" };
    const client = makeClient();
    const view = await render(wrap(client, React.createElement(NotificationsScreen)));

    await waitFor(() => expect(mockListNotifications).toHaveBeenCalledWith(expect.anything(), null, 50, "personal"));
    await view.unmount();
    client.clear();
  });
});
