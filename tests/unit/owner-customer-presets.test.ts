import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockSetParams = jest.fn();
const mockBack = jest.fn();
const blurCallbacks: Array<() => void> = [];
let mockParams: Record<string, string | undefined> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => {
  const react = jest.requireActual("react");

  return {
    useFocusEffect: (effect: () => (() => void) | void) => {
      react.useEffect(() => {
        const cleanup = effect();
        if (cleanup) blurCallbacks.push(cleanup);
      }, []);
    },
    useLocalSearchParams: () => mockParams,
    useRouter: () => ({
      back: mockBack,
      navigate: mockNavigate,
      push: mockPush,
      replace: mockReplace,
      setParams: (next: Record<string, string | undefined>) => {
        mockSetParams(next);
        for (const [key, value] of Object.entries(next)) {
          if (value === undefined) delete mockParams[key];
          else mockParams[key] = value;
        }
      },
    }),
  };
});
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false }) }));
jest.mock("../../src/features/customers/staff-api", () => ({
  lookupContact: async () => ({ status: "none" }),
  previewRecord: async () => ({ accountName: null, limited: false }),
  searchShopCustomers: async () => [
    { email: "ana@x.com", fullName: "Ana Customer", hasAccount: true, id: "c1", phone: null },
    { email: "bia@x.com", fullName: "Bia Customer", hasAccount: false, id: "c2", phone: null },
  ],
}));
jest.mock("../../src/features/customers/api", () => ({
  findCustomersByName: jest.fn().mockResolvedValue([]),
  listOwnerCustomers: jest.fn().mockResolvedValue([
    { active: true, anonymizedAt: null, archivedAt: null, email: "ana@x.com", fullName: "Ana Customer", id: "c1", phone: null, shopId: "shop-1", userId: null },
    { active: true, anonymizedAt: null, archivedAt: null, email: "bia@x.com", fullName: "Bia Customer", id: "c2", phone: null, shopId: "shop-1", userId: null },
  ]),
  ownerFindOrCreateCustomer: jest.fn(),
}));
jest.mock("../../src/features/professionals/api", () => ({
  listOwnerProfessionals: jest.fn().mockResolvedValue([{ active: true, id: "p1", name: "Bruno" }]),
}));
jest.mock("../../src/features/services/api", () => ({
  listOwnerProfessionalServices: jest.fn().mockResolvedValue([{ active: true, id: "ps1", professionalId: "p1", serviceId: "s1" }]),
  listOwnerServices: jest.fn().mockResolvedValue([
    { active: true, id: "s1", name: "Haircut" },
    { active: true, id: "s2", name: "Style" },
  ]),
}));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/packages/api", () => ({
  listPackages: jest.fn().mockResolvedValue([
    { active: true, description: null, id: "pk1", items: [{ priceCents: 5000, quantity: 1, serviceId: "s1", serviceName: "Haircut" }], name: "Combo", normalCents: 5000, priceCents: 4000, validityDays: null },
  ]),
  sellPackage: jest.fn(),
}));
jest.mock("../../src/features/packages/use-booking-choices", () => ({
  useOwnerBookingChoices: () => ({
    choices: [{ durationMinutes: 30, professionalId: "p1", professionalName: "Bruno", professionalServiceId: "ps1", serviceId: "s1", serviceName: "Haircut" }],
    error: null,
    isLoading: false,
  }),
}));
jest.mock("../../src/features/availability/steps", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable } = jest.requireActual("react-native");

  return {
    DateStep: ({ onContinue }: { onContinue: () => void }) => createElement(Pressable, { onPress: onContinue, testID: "stub-date" }),
    TimeStep: ({ onContinue, onSelect }: { onContinue: () => void; onSelect: (value: string) => void }) =>
      createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z"); onContinue(); }, testID: "stub-time" }),
  };
});

import OwnerAppointmentFormScreen from "../../app/(owner)/appointment-form";
import OwnerPackageSellScreen from "../../app/(owner)/package-sell";
import i18n from "../../src/i18n";

function wrap(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });

  return React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client }, node));
}

describe("owner booking form ?customerId preset", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    blurCallbacks.length = 0;
    mockParams = {};
  });

  it("starts at the customer step when no customerId is given", async () => {
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen)));

    await waitFor(() => expect(view.getByTestId("owner-customer-list")).toBeTruthy());
    expect(view.queryByTestId("owner-service-list")).toBeNull();
  });

  it("starts at the service step with that customer chosen when opened with ?customerId", async () => {
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen)));

    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    expect(view.queryByTestId("owner-customer-list")).toBeNull();

    await fireEvent.press(view.getByText("Haircut"));
    await fireEvent.press(view.getByText("Bruno"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));

    await waitFor(() => expect(view.getByTestId("owner-summary")).toBeTruthy());
    expect(view.getByTestId("owner-summary")).toHaveTextContent(/Ana Customer/);
  });

  it("does not leak the first customer's choices to a second customer", async () => {
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen)));

    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    await fireEvent.press(view.getByText("Haircut"));
    await waitFor(() => expect(view.getByTestId("owner-professional-list")).toBeTruthy());

    mockParams = { customerId: "c2" };
    await view.rerender(wrap(React.createElement(OwnerAppointmentFormScreen)));

    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    expect(view.queryByTestId("owner-professional-list")).toBeNull();

    await fireEvent.press(view.getByText("Haircut"));
    await fireEvent.press(view.getByText("Bruno"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await waitFor(() => expect(view.getByTestId("owner-summary")).toBeTruthy());
    expect(view.getByTestId("owner-summary")).toHaveTextContent(/Bia Customer/);
    expect(view.getByTestId("owner-summary")).not.toHaveTextContent(/Ana Customer/);
  });

  it("forgets the preset customer when leaving the booking form so the next booking from the agenda starts at the customer step", async () => {
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen)));

    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Back"));
    expect(mockSetParams).toHaveBeenCalledWith({ customerId: undefined });
    expect(mockParams.customerId).toBeUndefined();

    await act(async () => { blurCallbacks.forEach((cleanup) => cleanup()); });
    await view.rerender(wrap(React.createElement(OwnerAppointmentFormScreen)));

    await waitFor(() => expect(view.getByTestId("owner-customer-list")).toBeTruthy());
    expect(view.queryByTestId("owner-service-list")).toBeNull();
  });
});

describe("owner package sell ?customerId preset", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    blurCallbacks.length = 0;
    mockParams = {};
  });

  it("starts at the customer step when no customerId is given", async () => {
    const view = await render(wrap(React.createElement(OwnerPackageSellScreen)));

    await waitFor(() => expect(view.getByTestId("sell-customer-list")).toBeTruthy());
    expect(view.queryByTestId("sell-package-list")).toBeNull();
  });

  it("starts at the package step with that customer chosen when opened with ?customerId", async () => {
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerPackageSellScreen)));

    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
    expect(view.queryByTestId("sell-customer-list")).toBeNull();

    await fireEvent.press(view.getByText(/Combo/));
    await fireEvent.press(view.getByText("Haircut"));
    await fireEvent.press(view.getByText("Bruno"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));

    await waitFor(() => expect(view.getByText("Ana Customer")).toBeTruthy());
  });

  it("does not leak the first customer's package choice to a second customer", async () => {
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerPackageSellScreen)));

    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
    await fireEvent.press(view.getByText(/Combo/));
    await waitFor(() => expect(view.getByText("Haircut")).toBeTruthy());

    mockParams = { customerId: "c2" };
    await view.rerender(wrap(React.createElement(OwnerPackageSellScreen)));

    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
    expect(view.queryByText("Haircut")).toBeNull();

    await fireEvent.press(view.getByText(/Combo/));
    await fireEvent.press(view.getByText("Haircut"));
    await fireEvent.press(view.getByText("Bruno"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));

    await waitFor(() => expect(view.getByText("Bia Customer")).toBeTruthy());
    expect(view.queryByText("Ana Customer")).toBeNull();
  });
});
