import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const blurCallbacks: Array<() => void> = [];
let mockCustomers = [{ active: true, email: null, fullName: "Ana Customer", id: "c1" }];

// The customer step's own search (features/customers/staff-api); its states are tested in staff-customer-field.
jest.mock("../../src/features/customers/staff-api", () => ({ lookupContact: async () => ({ status: "none" }), previewRecord: async () => ({ accountName: null, limited: false }), searchShopCustomers: async () => mockCustomers.map((customer) => ({ email: customer.email, fullName: customer.fullName, hasAccount: true, id: customer.id, phone: null })) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => {
  const react = jest.requireActual("react");

  return {
    useFocusEffect: (effect: () => (() => void) | void) => {
      react.useEffect(() => {
        let cleanup = effect();
        const trigger = () => {
          cleanup?.();
          cleanup = effect();
        };
        blurCallbacks.push(trigger);
        return () => {
          cleanup?.();
          const index = blurCallbacks.indexOf(trigger);
          if (index >= 0) blurCallbacks.splice(index, 1);
        };
      }, [effect]);
    },
    useGlobalSearchParams: () => ({}),
    useLocalSearchParams: () => ({}),
    usePathname: () => "/",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn() }),
  };
});
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: { marker: "supabase" } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false }) }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn(async () => [{ active: true, id: "p1", name: "Bruno" }]) }));
jest.mock("../../src/features/customers/api", () => ({
  findCustomersByName: jest.fn(),
  listOwnerCustomers: jest.fn(async () => mockCustomers),
  ownerFindOrCreateCustomer: jest.fn(),
}));
jest.mock("../../src/features/services/api", () => ({
  listOwnerProfessionalServices: jest.fn(async () => [{ active: true, id: "ps1", professionalId: "p1", serviceId: "s1" }]),
  listOwnerServices: jest.fn(async () => [{ active: true, durationMinutes: 30, id: "s1", name: "Haircut", priceCents: 4000, priceOnRequest: false }]),
}));

import OwnerAppointmentFormScreen from "../../app/(owner)/appointment-form";
import { findCustomersByName, ownerFindOrCreateCustomer } from "../../src/features/customers/api";
import i18n from "../../src/i18n";
import { DomainError } from "../../src/lib/errors/domain-errors";

const renderForm = () =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) },
      React.createElement(OwnerAppointmentFormScreen),
    ),
  );

async function openNewCustomer() {
  const view = await renderForm();

  await waitFor(() => expect(view.getByText("Ana Customer")).toBeTruthy());
  await fireEvent.press(view.getByTestId("owner-new-customer"));

  return view;
}

async function typeAndContinue(view: Awaited<ReturnType<typeof renderForm>>, name: string, email = "") {
  await fireEvent.changeText(view.getByTestId("owner-new-customer-name"), name);
  if (email) await fireEvent.changeText(view.getByTestId("owner-new-customer-email"), email);
  await fireEvent.press(view.getByTestId("owner-new-customer-customer-continue"));
}

const creates = ownerFindOrCreateCustomer as jest.Mock;
const lookup = findCustomersByName as jest.Mock;

describe("owner appointment form: new customer", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    blurCallbacks.length = 0;
    mockCustomers = [{ active: true, email: null, fullName: "Ana Customer", id: "c1" }];
    creates.mockReset().mockImplementation(async (_client, input) => {
      mockCustomers = [...mockCustomers, { active: true, email: null, fullName: input.name, id: "c2" }];

      return { fullName: input.name, id: "c2" };
    });
    lookup.mockReset().mockResolvedValue([]);
  });

  it("opens the form in place of the list, and goes back to the list", async () => {
    const view = await openNewCustomer();

    expect(view.getByTestId("owner-new-customer-name")).toBeTruthy();
    expect(view.queryByTestId("owner-customer-search")).toBeNull();
    expect(view.queryByText("Ana Customer")).toBeNull();
    await fireEvent.press(view.getByTestId("owner-new-customer-back"));
    expect(view.getByTestId("owner-customer-search")).toBeTruthy();
    expect(view.getByText("Ana Customer")).toBeTruthy();
  });

  it("creates a customer with only a name and moves on to the service", async () => {
    const view = await openNewCustomer();

    await typeAndContinue(view, "Zeca");
    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    expect(lookup).toHaveBeenCalledWith({ marker: "supabase" }, "Zeca");
    expect(creates).toHaveBeenCalledTimes(1);
    expect(creates).toHaveBeenCalledWith({ marker: "supabase" }, { email: "", name: "Zeca", phone: "", shopId: "shop-1" });
  });

  it("with an e-mail asks no name question: the database matches the e-mail", async () => {
    const view = await openNewCustomer();

    await typeAndContinue(view, "Zeca", "zeca@x.com");
    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    expect(lookup).not.toHaveBeenCalled();
    expect(creates).toHaveBeenCalledWith({ marker: "supabase" }, { email: "zeca@x.com", name: "Zeca", phone: "", shopId: "shop-1" });
  });

  it("uses the existing customer of that name instead of creating one", async () => {
    lookup.mockResolvedValue([{ fullName: "Ana Customer", id: "c1", phone: null }]);
    const view = await openNewCustomer();

    await typeAndContinue(view, "ana customer");
    await fireEvent.press(await view.findByText("Use this customer"));
    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    expect(creates).not.toHaveBeenCalled();
  });

  it("says why when the database refuses, and stays", async () => {
    creates.mockRejectedValue(new DomainError("CUSTOMER_UNAVAILABLE", "That customer is no longer available."));
    const view = await openNewCustomer();

    await typeAndContinue(view, "Zeca", "old@x.com");
    await waitFor(() => expect(view.getByText("That customer is no longer available.")).toBeTruthy());
    expect(view.getByTestId("owner-new-customer-name")).toBeTruthy();
  });

  it("is gone and empty after the screen lost focus", async () => {
    const view = await openNewCustomer();

    await fireEvent.changeText(view.getByTestId("owner-new-customer-name"), "Zeca");
    await act(async () => blurCallbacks.forEach((blur) => blur()));
    expect(view.queryByTestId("owner-new-customer-name")).toBeNull();
    await fireEvent.press(view.getByTestId("owner-new-customer"));
    expect(view.getByTestId("owner-new-customer-name").props.value).toBe("");
  });
});
