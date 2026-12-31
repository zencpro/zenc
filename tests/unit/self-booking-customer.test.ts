import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockShop = { id: "shop1", name: "Studio", phone: "1133334444", ready: true, selfBooking: false, whatsapp: "11912345678" };

// The invite card has its own tests (it reads the database and refreshes on focus).
jest.mock("../../src/features/team/InviteCard", () => ({ InviteCard: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  // Planos listens for Android Back while focused.
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => "/home",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: mockShop, status: "ready" }) }));
jest.mock("../../src/features/shops/use-shop-info", () => ({ useShopInfo: () => ({ hours: [], shop: mockShop }) }));
jest.mock("../../src/features/appointments/lifecycle", () => ({
  cancelAppointment: jest.fn(), HISTORY_PAGE_SIZE: 20, isLifecycleWindowOpen: () => true,
  listMyAppointments: jest.fn(async (_supabase, _shop, past) => (past ? [] : [{ business: { phone: mockShop.phone, selfBooking: mockShop.selfBooking, slug: "studio", whatsapp: mockShop.whatsapp }, id: "a1", professionalId: "p", professionalServiceId: "ps", shopId: "shop1", startsAt: "2099-01-05T13:00:00Z", status: "scheduled" }])),
}));
jest.mock("../../src/features/appointments/use-appointment-cards", () => ({
  useAppointmentCards: () => () => ({ professionalName: "Ana", serviceName: "Corte", shopName: "Studio", startsAt: "2099-01-05T13:00:00Z", status: "scheduled" }),
}));
jest.mock("../../src/features/account/use-my-profile", () => ({ useMyProfile: () => ({ data: { nickname: "Bia" } }) }));
jest.mock("../../src/features/customers/api", () => ({ listMyCustomers: jest.fn().mockResolvedValue([]) }));

import AppointmentsScreen from "../../app/(customer)/(tabs)/appointments";
import CustomerHomeScreen from "../../app/(customer)/(tabs)/home";
import CustomerPackagesScreen from "../../app/(customer)/me/packages";
import CustomerRecurrenceScreen from "../../app/(customer)/me/recurrence";
import LoginScreen from "../../app/(auth)/login";
import { SelfBookingGate } from "../../src/features/shops/SelfBookingOff";
import i18n from "../../src/i18n";

const show = (element: React.ReactElement) =>
  render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, element));
const catalogue = [{ active: true, description: null, id: "p1", items: [], name: "Noiva", normal_cents: 14000, price_cents: 10000, validity_days: null }];
const MESSAGE = "Os agendamentos são feitos pelo estabelecimento";

describe("a business with self-booking off", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    mockShop.selfBooking = false;
    mockRpc.mockReset().mockImplementation((name: string) => Promise.resolve({ data: name === "list_active_packages" ? catalogue : [], error: null }));
  });

  it("home: says who books, with the contact buttons, instead of 'Agendar'", async () => {
    await show(React.createElement(CustomerHomeScreen));

    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(screen.getAllByTestId("shop-whatsapp")).toHaveLength(1);
    expect(screen.queryByText(i18n.t("home.bookCta"))).toBeNull();
  });

  it("home: unchanged when on", async () => {
    mockShop.selfBooking = true;
    await show(React.createElement(CustomerHomeScreen));

    expect(screen.queryByText(MESSAGE)).toBeNull();
    expect(screen.getByText(i18n.t("home.bookCta"))).toBeTruthy();
  });

  it("the booking screens show the message instead of their content", async () => {
    const { Text } = jest.requireActual("react-native");
    await show(React.createElement(SelfBookingGate, null, React.createElement(Text, null, "form")));

    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(screen.queryByText("form")).toBeNull();
    expect(screen.getByTestId("shop-hub-band")).toBeTruthy();
    expect(screen.getByTestId("back")).toBeTruthy();
  });

  it("the booking tab shows the band and plain title without a back arrow", async () => {
    const { Text } = jest.requireActual("react-native");
    await show(React.createElement(SelfBookingGate, { tab: true }, React.createElement(Text, null, "form")));

    expect(screen.getByTestId("shop-hub-band")).toBeTruthy();
    expect(screen.getByRole("header")).toHaveTextContent(i18n.t("tabs.book"));
    expect(screen.queryByTestId("back")).toBeNull();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(screen.queryByText("form")).toBeNull();
  });

  it("appointments: cancel stays, reschedule goes", async () => {
    await show(React.createElement(AppointmentsScreen));

    await fireEvent.press(await screen.findByTestId("appointment-card-a1"));
    expect(screen.getByTestId("appointment-cancel-a1")).toBeTruthy();
    expect(screen.queryByTestId("appointment-reschedule-a1")).toBeNull();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
  });

  it("packages: the catalogue shows without 'Solicitar'", async () => {
    await show(React.createElement(CustomerPackagesScreen));

    expect(await screen.findByText("Noiva")).toBeTruthy();
    expect(screen.queryByTestId("package-request-p1")).toBeNull();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
  });

  it("plans: nothing to request", async () => {
    await show(React.createElement(CustomerRecurrenceScreen));

    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(screen.queryByTestId("recurrence-request")).toBeNull();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
  });

  it("the link page: the message and the business, and sign-in stays", async () => {
    await show(React.createElement(LoginScreen));

    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(screen.getByTestId("shop-info-card")).toHaveTextContent(/Studio/);
    expect(screen.getByTestId("login-email")).toBeTruthy();
  });

  it("the link page: unchanged when on", async () => {
    mockShop.selfBooking = true;
    await show(React.createElement(LoginScreen));

    expect(screen.queryByText(MESSAGE)).toBeNull();
    expect(screen.queryByTestId("shop-info-card")).toBeNull();
  });
});
