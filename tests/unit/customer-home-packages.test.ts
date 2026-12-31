import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockRpc = jest.fn();

// The invite card has its own tests; this one counts the package calls.
jest.mock("../../src/features/team/InviteCard", () => ({ InviteCard: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => "/home",
  useRouter: () => ({ push: mockPush }),
}));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1" } }) }));
jest.mock("../../src/features/appointments/lifecycle", () => ({ listMyAppointments: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/appointments/use-appointment-cards", () => ({ useAppointmentCards: () => () => ({}) }));
jest.mock("../../src/features/account/use-my-profile", () => ({ useMyProfile: () => ({ data: { nickname: "Ana" } }) }));
jest.mock("../../src/features/customers/api", () => ({ listMyCustomers: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/shops/use-shop-info", () => ({ useShopInfo: () => ({ hours: [], shop: null }) }));
jest.mock("../../src/components/ui/RefreshableScrollView", () => {
  const { Pressable, View } = jest.requireActual("react-native");

  return {
    RefreshableScrollView: ({ children, onRefresh }: { children: React.ReactNode; onRefresh: () => void }) =>
      jest.requireActual("react").createElement(View, null, jest.requireActual("react").createElement(Pressable, { onPress: onRefresh, testID: "pull" }), children),
  };
});

import CustomerHomeScreen from "../../app/(customer)/(tabs)/home";
import i18n from "../../src/i18n";

const mine = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  activated_at: null, customer_id: "c1", customer_name: "Ana", expires_on: null, id, items: [], name: `Pacote ${id}`, no_show_count: 0, package_id: "p1", paid_at: null, price_cents: 1, remaining_total: 3, status, total_units: 4, ...over,
});
const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(CustomerHomeScreen)));
const answer = (list: unknown[]) =>
  mockRpc.mockImplementation((name: string) =>
    Promise.resolve({ data: name === "count_unread_notifications" ? 0 : list, error: null }),
  );
const packageCalls = () => mockRpc.mock.calls.filter(([name]) => name === "list_customer_packages");

describe("customer home: package cards", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => { mockRpc.mockReset(); mockPush.mockReset(); });

  it("shows a card per active or pending package, in that wording, and opens the package", async () => {
    answer([mine("a", "active", { expires_on: "2027-02-15" }), mine("b", "pending"), mine("c", "completed"), mine("d", "ended"), mine("e", "expired")]);
    await show();

    expect(await screen.findByTestId("home-package-a")).toHaveTextContent("Pacote a · faltam 3 serviços · válido até 15/02/2027");
    expect(screen.getByTestId("home-package-b")).toHaveTextContent("Pacote b · Aguardando confirmação");
    for (const id of ["c", "d", "e"]) expect(screen.queryByTestId(`home-package-${id}`)).toBeNull();
    fireEvent.press(screen.getByTestId("home-package-a"));
    expect(mockPush).toHaveBeenCalledWith("/me/package?id=a");
  });

  it("shows no card when there is no current package", async () => {
    answer([mine("c", "completed")]);
    await show();

    await waitFor(() => expect(packageCalls().length).toBeGreaterThan(0));
    expect(screen.queryByTestId(/home-package-/)).toBeNull();
  });

  it("pull-to-refresh refetches the packages too", async () => {
    answer([]);
    await show();
    await waitFor(() => expect(packageCalls()).toHaveLength(1));
    await fireEvent.press(screen.getByTestId("pull"));

    await waitFor(() => expect(packageCalls()).toHaveLength(2));
  });
});
