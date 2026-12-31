import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import ProfessionalPackageSellScreen from "../../app/(professional)/professional-package-sell";
import i18n from "../../src/i18n";

const mockNavigate = jest.fn();
let mockParams: Record<string, string> = {};

// The customer step's own search (features/customers/staff-api); its states are tested in staff-customer-field.
const mockSearch = jest.fn();
jest.mock("../../src/features/customers/staff-api", () => ({ lookupContact: async () => ({ status: "none" }), previewRecord: async () => ({ accountName: null, limited: false }), searchShopCustomers: (...args: unknown[]) => mockSearch(...args) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: jest.fn(),
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/professional-package-sell",
  useRouter: () => ({ navigate: (...args: unknown[]) => mockNavigate(...args), replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/shops/my-shop", () => ({ useMyWorkPlace: () => ({ data: { shopId: "shop1" }, error: null, isLoading: false }) }));
jest.mock("../../src/features/clients/api", () => ({ getMyClient: jest.fn().mockResolvedValue({ customer: { fullName: "Bia Client" } }) }));
jest.mock("../../src/features/appointments/professional-booking", () => ({ professionalFindOrCreateCustomer: jest.fn() }));
jest.mock("../../src/features/packages/api", () => ({ listActivePackages: jest.fn().mockResolvedValue([{ active: true, description: null, id: "p1", items: [{ priceCents: 5000, quantity: 1, serviceId: "sA", serviceName: "Corte" }], name: "Noiva", normalCents: 5000, priceCents: 4000, validityDays: null }]), sellPackage: jest.fn() }));
jest.mock("../../src/features/packages/use-my-booking-choices", () => ({ useMyBookingChoices: () => ({ choices: [{ durationMinutes: 60, professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" }], error: null, isLoading: false }) }));

const renderScreen = () => {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(ProfessionalPackageSellScreen)));
};

describe("the professional's package sale", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockSearch.mockResolvedValue([{ email: null, fullName: "Ana Souza", hasAccount: true, id: "c1", phone: null }]);
  });

  it("from the type step it starts at the customer, found by the search", async () => {
    mockParams = { from: "type" };
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Ana Souza")).toBeTruthy());
    await fireEvent.changeText(view.getByTestId("sell-customer-search"), "ana");
    await waitFor(() => expect(mockSearch).toHaveBeenCalledWith({}, null, "ana"));
  });

  it("from a client it keeps skipping the customer step", async () => {
    mockParams = { customerId: "c9" };
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
    expect(view.queryByTestId("sell-customer-list")).toBeNull();
  });

  it("with a tapped slot where nothing fits, offers another time (the agenda)", async () => {
    mockParams = { customerId: "c9", from: "type", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:30:00Z" };
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
    await fireEvent.press(view.getByText(/Noiva/));
    await fireEvent.press(await view.findByTestId("sell-choose-other-time"));
    expect(mockNavigate).toHaveBeenCalledWith("/my-agenda");
  });
});
