import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({ id: "cp1" }),
  usePathname: () => "/me/package",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/packages/api", () => ({ getCustomerPackage: jest.fn().mockResolvedValue(null) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: null }) }));
// A pressable stands in for the pull gesture, which Jest cannot perform.
jest.mock("../../src/components/ui/RefreshableScrollView", () => {
  const { Pressable, View } = jest.requireActual("react-native");

  return {
    RefreshableScrollView: ({ children, onRefresh }: { children: React.ReactNode; onRefresh: () => void }) =>
      jest.requireActual("react").createElement(View, null, jest.requireActual("react").createElement(Pressable, { onPress: onRefresh, testID: "pull" }), children),
  };
});

import { CustomerPackageScreen } from "../../src/features/packages/customer/CustomerPackageScreen";

const read = (file: string) => readFileSync(join(__dirname, "..", "..", file), "utf8");

// Pull-to-refresh stays only where other people change the data; web draws its own through RefreshableScrollView.
const KEEP = [
  "src/features/notifications/NotificationsScreen.tsx",
  "app/(owner)/revenue.tsx",
  "app/(owner)/payouts.tsx",
  "app/(owner)/customers.tsx",
  "app/(owner)/packages.tsx",
  "app/(owner)/recurrence-conflicts.tsx",
  "app/(professional)/earnings.tsx",
  "app/(professional)/my-profile/compensation.tsx",
  "app/(professional)/clients/index.tsx",
  "src/features/packages/PackageDetailScreen.tsx",
  "src/features/packages/customer/CustomerPackageScreen.tsx",
  // Equipe: partners and invites change when other people accept, decline or leave.
  "app/(owner)/professionals.tsx",
];
const REMOVED = [
  "app/(owner)/shop.tsx",
  "app/(owner)/schedule.tsx",
  "app/(owner)/services.tsx",
  "app/(owner)/professional-profile.tsx",
  "app/(owner)/recurrence-plans.tsx",
  "app/(owner)/monthly-customers.tsx",
  "app/(professional)/my-profile/index.tsx",
  "app/(professional)/my-profile/availability.tsx",
  "app/(professional)/my-profile/recurrence.tsx",
  "app/(professional)/my-profile/services.tsx",
  "app/(professional)/clients/[id].tsx",
];

describe("pull-to-refresh", () => {
  it.each(KEEP)("%s refreshes through RefreshableScrollView (so it also works on web)", (file) => {
    const source = read(file);

    expect(source).toContain("<RefreshableScrollView");
    expect(source).not.toContain("refreshControl");
    expect(source).not.toContain("pullToRefresh");
  });

  it.each(REMOVED)("%s has no pull-to-refresh", (file) => {
    const source = read(file);

    expect(source).not.toContain("refreshControl");
    expect(source).not.toContain("useRefreshAll");
    expect(source).not.toContain("RefreshableScrollView");
  });

  it("a kept screen refetches its queries on a pull", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
    const spy = jest.spyOn(client, "invalidateQueries");

    await render(React.createElement(QueryClientProvider, { client }, React.createElement(CustomerPackageScreen)));
    await fireEvent.press(screen.getByTestId("pull"));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  });
});
