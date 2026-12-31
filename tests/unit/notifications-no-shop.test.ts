import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";
import React from "react";

let mockRole = "owner";
let mockShopId: string | undefined;
let mockStatus = "not-found";
const mockListNotifications = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => "/owner-notifications",
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: mockRole, userId: "u1" }, session: { user: { id: "u1" } }, supabase: {} }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: mockShopId ? { id: mockShopId } : null, status: mockStatus }),
}));
jest.mock("../../src/features/notifications/inbox-api", () => ({
  deleteNotifications: jest.fn(),
  listNotifications: (...args: unknown[]) => mockListNotifications(...args),
  markRead: jest.fn(),
}));

import NotificationsScreen from "../../src/features/notifications/NotificationsScreen";
import i18n from "../../src/i18n";

const show = (props: { audience?: "personal" | "work"; role?: "customer" | "owner" | "professional" } = {}) =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
      React.createElement(NotificationsScreen, props),
    ),
  );

describe("NotificationsScreen without a business", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  beforeEach(() => {
    mockShopId = undefined;
    mockStatus = "not-found";
    mockListNotifications.mockReset().mockResolvedValue([]);
  });

  it.each(["owner", "professional"] as const)("shows common.noShop for %s without a business", async (role) => {
    mockRole = role;
    const view = await show({ audience: "work", role });

    expect(view.getByText(i18n.t("common.noShop"))).toBeTruthy();
    expect(mockListNotifications).not.toHaveBeenCalled();
  });

  it("says nothing while the business is still loading", async () => {
    mockRole = "owner";
    mockStatus = "loading";
    const view = await show({ audience: "work", role: "owner" });

    expect(view.queryByText(i18n.t("common.noShop"))).toBeNull();
  });

  it("does not show common.noShop for a customer without a current business", async () => {
    mockRole = "customer";
    const view = await show({ audience: "personal", role: "customer" });

    await waitFor(() => expect(view.getByText(i18n.t("notifications.empty"))).toBeTruthy());
    expect(view.queryByText(i18n.t("common.noShop"))).toBeNull();
    expect(mockListNotifications).toHaveBeenCalled();
  });
});
