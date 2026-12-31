import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockShop = { categories: [] as string[], coverPath: null as string | null, hubVisible: true, id: "s1", ready: true };

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  usePathname: () => "/manage",
  useRouter: () => ({ push: mockPush }),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: { role: "owner", userId: "o1" },
    session: { user: { id: "o1" } },
    supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => {
  const value = () => ({ shop: mockShop });
  return { useCurrentShop: value, useOptionalCurrentShop: value };
});

import OwnerManageScreen from "../../app/(owner)/manage";
import i18n from "../../src/i18n";

const show = () =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
      React.createElement(OwnerManageScreen),
    ),
  );

describe("Gerenciar: the business profile", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(mockShop, { categories: [], coverPath: null, hubVisible: true, ready: true });
  });

  it("shows what is missing for the hub, with a button to the profile", async () => {
    const view = await show();

    expect(view.getByTestId("hub-missing-notice")).toBeTruthy();
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.getAllByTestId("notification-bell")).toHaveLength(1);
    await fireEvent.press(view.getByTestId("hub-missing-complete"));
    expect(mockPush).toHaveBeenCalledWith("/shop-profile");
  });

  it("shows nothing when the profile is complete or the switch is off", async () => {
    Object.assign(mockShop, { categories: ["spa"], coverPath: "s/cover-1.jpg" });
    expect((await show()).queryByTestId("hub-missing-notice")).toBeNull();

    Object.assign(mockShop, { categories: [], coverPath: null, hubVisible: false });
    expect((await show()).queryByTestId("hub-missing-notice")).toBeNull();
  });

  it("has the profile and the hours entries in the menu", async () => {
    const view = await show();

    await fireEvent.press(view.getByText("Perfil do estabelecimento"));
    expect(mockPush).toHaveBeenCalledWith("/shop-profile");
    await fireEvent.press(view.getByText("Horários e agendamento"));
    expect(mockPush).toHaveBeenCalledWith("/shop");
  });
});
