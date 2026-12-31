import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockListMyAppointments = jest.fn();
const mockListMyCustomers = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useRouter: () => ({ navigate: mockPush, push: mockPush }),
}));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: null, session: null, supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop-1" }, status: "ready" }) }));
jest.mock("../../src/features/appointments/lifecycle", () => ({
  cancelAppointment: jest.fn(),
  HISTORY_PAGE_SIZE: 20,
  isLifecycleWindowOpen: () => true,
  listMyAppointments: (...args: unknown[]) => mockListMyAppointments(...args),
}));
jest.mock("../../src/features/customers/api", () => ({ listMyCustomers: (...args: unknown[]) => mockListMyCustomers(...args) }));
jest.mock("../../src/features/account/use-my-profile", () => ({ useMyProfile: () => ({ data: null }) }));

import AgendaScreen from "../../app/(customer)/(tabs)/appointments";
import CustomerProfileScreen from "../../app/(customer)/(tabs)/profile";
import i18n from "../../src/i18n";

const show = (el: React.ReactElement) =>
  render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, el));

describe("signed-out Agenda and Perfil tabs", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    mockPush.mockReset();
    mockListMyAppointments.mockReset();
    mockListMyCustomers.mockReset();
  });

  it("Agenda shows a sign-in prompt and makes no appointment queries", async () => {
    const view = await show(React.createElement(AgendaScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("visitor-sign-in")).toBeTruthy();
    expect(view.getByText("Entre para ver sua agenda")).toBeTruthy();
    expect(mockListMyAppointments).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("agenda-sign-in"));
    expect(mockPush).toHaveBeenCalledWith("/login");
  });

  it("Perfil shows a sign-in prompt and makes no customer queries", async () => {
    const view = await show(React.createElement(CustomerProfileScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("visitor-sign-in")).toBeTruthy();
    expect(view.getByText("Entre para ver seu perfil")).toBeTruthy();
    expect(mockListMyCustomers).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("profile-sign-in"));
    expect(mockPush).toHaveBeenCalledWith("/login");
  });
});
