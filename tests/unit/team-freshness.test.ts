import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockFocus: Array<() => void> = [];
const mockProfessionals = jest.fn().mockResolvedValue({ list: [], signedIn: {} });
let mockUnread: number | undefined = 0;

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]),
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => "/",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: mockUnread }) }));
jest.mock("../../src/features/professionals/owner/use-owner-professionals", () => {
  const { useQuery } = jest.requireActual("@tanstack/react-query");

  return { useOwnerProfessionals: () => ({ professionals: useQuery({ queryFn: () => mockProfessionals(), queryKey: ["owner-professionals"] }), shop: { data: "shop-1" } }) };
});
// A pressable stands in for the pull gesture, which Jest cannot perform.
jest.mock("../../src/components/ui/RefreshableScrollView", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable, View } = jest.requireActual("react-native");

  return {
    RefreshableScrollView: ({ children, onRefresh }: { children: React.ReactNode; onRefresh: () => void }) =>
      createElement(View, null, createElement(Pressable, { onPress: onRefresh, testID: "pull" }), children),
  };
});

import OwnerProfessionalsScreen from "../../app/(owner)/professionals";
import i18n from "../../src/i18n";

const me = { email: "eu@x.com", full_name: "Eu", is_me: true, signed_in: true, user_id: "me" };
const bia = { email: "bia@x.com", full_name: "Bia", is_me: false, signed_in: true, user_id: "bia" };
const invite = { created_at: "2026-12-09T12:00:00Z", email: "bia@x.com", expired: false, id: "i1", kind: "invite", level: "partner", professional_id: null };
let accepted = false;

// The screen is a hidden tab: it stays mounted, so only these three events can bring news.
async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false, staleTime: 0 } } });
  const element = () => React.createElement(QueryClientProvider, { client }, React.createElement(OwnerProfessionalsScreen));
  const view = await render(element());
  await waitFor(() => expect(view.getByTestId("pending-i1")).toBeTruthy());
  accepted = true;

  return { again: () => view.rerender(element()), view };
}
async function fresh(view: Awaited<ReturnType<typeof open>>["view"]) {
  await waitFor(() => expect(view.getByTestId("partner-bia")).toBeTruthy());
  await waitFor(() => expect(view.queryByTestId("pending-i1")).toBeNull());
}

describe("Equipe after someone accepted", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockFocus.length = 0;
    mockUnread = 0;
    accepted = false;
    mockRpc.mockImplementation((name: string) =>
      Promise.resolve({ data: name === "list_shop_partners" ? (accepted ? [me, bia] : [me]) : accepted ? [] : [invite], error: null }));
  });

  it("shows it when the screen is opened again", async () => {
    const { view } = await open();

    await act(async () => mockFocus.forEach((callback) => callback()));

    await fresh(view);
    expect(mockProfessionals.mock.calls.length).toBeGreaterThan(1);
  });

  it("shows it on pull", async () => {
    const { view } = await open();

    await fireEvent.press(view.getByTestId("pull"));

    await fresh(view);
  });

  it("shows it when the notice arrives", async () => {
    const { again, view } = await open();

    mockUnread = 1;
    await again();

    await fresh(view);
  });
});
