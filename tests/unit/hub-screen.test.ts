import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Linking } from "react-native";

const mockNavigate = jest.fn();
const mockPush = jest.fn();
let mockSession: { user: { id: string } } | null = null;
let mockProfile: { role: string } | null = null;
let mockWorkPlace: { data: { professionalId: string | null; role: "owner" | "partner" | "professional"; shopId: string; shopName: string; slug: string } | null } = { data: null };
const mockListHubShops = jest.fn();
const mockListMyRecentShops = jest.fn();
const mockFrom = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ useRouter: () => ({ navigate: mockNavigate, push: mockPush }) }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: mockProfile,
    session: mockSession,
    supabase: {
      from: mockFrom,
      rpc: jest.fn(),
      storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.test/${p}` } }) }) },
    },
  }),
}));
jest.mock("../../src/features/account/use-my-profile", () => ({ useMyProfile: () => ({ data: { avatarUrl: null, fullName: "Sofia" } }) }));
jest.mock("../../src/features/account/PhoneTakenNotice", () => {
  const { View } = jest.requireActual("react-native");
  return { PhoneTakenNotice: () => jest.requireActual("react").createElement(View, { testID: "phone-taken-notice" }) };
});
jest.mock("../../src/features/shops/my-shop", () => ({ useMyWorkPlace: () => mockWorkPlace }));
const mockRecordsNotice = jest.fn<React.ReactElement | null, [{ target?: string }]>(() => null);
jest.mock("../../src/features/notifications/RecordsFoundNotice", () => ({
  RecordsFoundNotice: (props: { target?: string }) => mockRecordsNotice(props),
}));
jest.mock("../../src/features/hub/api", () => {
  const actual = jest.requireActual("../../src/features/hub/api");
  return {
    ...actual,
    listHubShops: (...args: unknown[]) => mockListHubShops(...args),
    listMyRecentShops: (...args: unknown[]) => mockListMyRecentShops(...args),
  };
});

import { View } from "react-native";
import { clearPendingBooking, readPendingBooking, savePendingBooking } from "../../src/features/booking/pending-booking";
import { HubScreen } from "../../src/features/hub/HubScreen";
import i18n from "../../src/i18n";

const SHOPS = [
  {
    categories: ["salon"],
    city: "Jaboatão",
    district: "Candeias",
    id: "s1",
    name: "Espaço Marina",
    services: [{ from: false, id: "sv1", name: "Progressiva", priceCents: 15000, priceOnRequest: false }],
    slug: "espaco-marina",
    state: "PE",
    thumbPath: "s1/t.jpg",
  },
  {
    categories: ["nails"],
    city: "Recife",
    district: "Boa Viagem",
    id: "s2",
    name: "Studio Lua",
    services: [{ from: false, id: "sv2", name: "Manicure", priceCents: 4000, priceOnRequest: false }],
    slug: "studio-lua",
    state: "PE",
    thumbPath: "s2/t.jpg",
  },
];

const show = () =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
      React.createElement(HubScreen),
    ),
  );

describe("HubScreen", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    mockNavigate.mockReset();
    mockPush.mockReset();
    mockFrom.mockReset();
    mockListHubShops.mockResolvedValue(SHOPS);
    mockListMyRecentShops.mockReset().mockResolvedValue(["s2"]);
    mockSession = null;
    mockProfile = null;
    mockWorkPlace = { data: null };
    mockRecordsNotice.mockClear();
    mockRecordsNotice.mockImplementation(({ target }: { target?: string }) =>
      React.createElement(View, { accessibilityLabel: target, testID: "records-notice" }),
    );
  });

  it("renders signed-out hub with Entrar, only active category chips, cards, footer, and never calls .from()", async () => {
    const view = await show();

    await waitFor(() => expect(view.getByText("Espaço Marina")).toBeTruthy());
    expect(view.getByText("Studio Lua")).toBeTruthy();
    expect(view.getByTestId("hub-sign-in")).toBeTruthy();
    expect(view.getByTestId("hub-chip-all")).toBeTruthy();
    expect(view.getByTestId("hub-chip-salon")).toBeTruthy();
    expect(view.getByTestId("hub-chip-nails")).toBeTruthy();
    expect(view.queryByTestId("hub-chip-barber")).toBeNull();
    expect(view.queryByTestId("hub-recents")).toBeNull();
    expect(view.getByTestId("hub-footer")).toBeTruthy();
    expect(mockListMyRecentShops).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("hub-sign-in"));
    expect(mockNavigate).toHaveBeenCalledWith("/login");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("clears pending booking when tapping Entrar on the hub", async () => {
    savePendingBooking({
      localDate: "2099-08-17",
      professionalId: "22222222-2222-4222-8222-222222222222",
      professionalServiceId: "33333333-3333-4333-8333-333333333333",
      shopId: "11111111-1111-4111-8111-111111111111",
      startsAt: "2099-08-17T12:00:00Z",
    });
    const view = await show();
    await waitFor(() => expect(view.getByTestId("hub-sign-in")).toBeTruthy());

    await fireEvent.press(view.getByTestId("hub-sign-in"));

    expect(readPendingBooking()).toBeNull();
    expect(mockNavigate).toHaveBeenCalledWith("/login");
    clearPendingBooking();
  });

  it("filters cards by category chip", async () => {
    const view = await show();

    await waitFor(() => expect(view.getByText("Espaço Marina")).toBeTruthy());
    await fireEvent.press(view.getByTestId("hub-chip-nails"));

    expect(view.getByText("Studio Lua")).toBeTruthy();
    expect(view.queryByText("Espaço Marina")).toBeNull();
  });

  it("shows avatar, recents, and RecordsFoundNotice targeting /me for signed-in customers", async () => {
    mockSession = { user: { id: "u1" } };
    mockProfile = { role: "customer" };
    const view = await show();

    await waitFor(() => expect(view.getByTestId("hub-recents")).toBeTruthy());
    expect(view.getByTestId("hub-avatar")).toBeTruthy();
    expect(view.getByTestId("hub-recent-studio-lua")).toBeTruthy();
    expect(view.queryByTestId("hub-my-work")).toBeNull();
    expect(view.getByTestId("phone-taken-notice")).toBeTruthy();
    expect(view.getByTestId("records-notice").props.accessibilityLabel).toBe("/me");
  });

  it("shows MyWorkCard, recents, PhoneTakenNotice, and RecordsFoundNotice for signed-in staff", async () => {
    mockSession = { user: { id: "u-owner" } };
    mockProfile = { role: "owner" };
    mockWorkPlace = { data: { professionalId: "p1", role: "owner", shopId: "s1", shopName: "Espaço Marina", slug: "espaco-marina" } };
    const view = await show();

    await waitFor(() => expect(view.getByTestId("hub-recents")).toBeTruthy());
    expect(view.getByTestId("hub-my-work")).toBeTruthy();
    expect(view.getByText("Meu trabalho")).toBeTruthy();
    expect(view.getByText("dono")).toBeTruthy();
    expect(mockListMyRecentShops).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("phone-taken-notice")).toBeTruthy();
    expect(view.getByTestId("records-notice").props.accessibilityLabel).toBe("/me");
  });

  it("shows typo correction and matched service on search", async () => {
    const view = await show();

    await waitFor(() => expect(view.getByText("Espaço Marina")).toBeTruthy());
    await fireEvent.changeText(view.getByTestId("hub-search-input"), "progresiva");

    await waitFor(() => expect(view.getByTestId("hub-search-corrected")).toBeTruthy());
    expect(view.getByText("Mostrando resultados para progressiva")).toBeTruthy();
    expect(view.getByText("Progressiva · R$ 150,00")).toBeTruthy();
  });

  it("opens a matched service on the shop's /business page, which shows it signed in or out and is never redirected", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const view = await show();

    await waitFor(() => expect(view.getByText("Espaço Marina")).toBeTruthy());
    await fireEvent.changeText(view.getByTestId("hub-search-input"), "progressiva");
    await fireEvent.press(await view.findByTestId("hub-result-shop-espaco-marina"));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toMatch(/^https:\/\/espaco-marina\.[^/]+\/business\?service=sv1$/);
    open.mockRestore();
  });

  it("keeps the shops of the day on screen when a search finds nothing", async () => {
    const view = await show();

    await waitFor(() => expect(view.getByText("Espaço Marina")).toBeTruthy());
    await fireEvent.changeText(view.getByTestId("hub-search-input"), "xyzw");

    await waitFor(() => expect(view.getByText("Nenhum resultado para esta busca.")).toBeTruthy());
    expect(view.getByText("Espaço Marina")).toBeTruthy();
    expect(view.getByText("Studio Lua")).toBeTruthy();
  });

  it("shows the focus on the whole rounded search bar, as the other fields do", async () => {
    const view = await show();
    const box = () => view.getByTestId("hub-search-box").props.className as string;

    await waitFor(() => expect(view.getByText("Espaço Marina")).toBeTruthy());
    expect(box()).not.toContain("border-primary-400");
    await fireEvent(view.getByTestId("hub-search-input"), "focus");
    expect(box()).toContain("border-primary-400");
    await fireEvent(view.getByTestId("hub-search-input"), "blur");
    expect(box()).not.toContain("border-primary-400");
  });
});
