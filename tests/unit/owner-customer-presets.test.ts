import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string | undefined> = {};

type FocusEntry = { callback: () => (() => void) | void; cleanup: (() => void) | void };
const focusEntries: FocusEntry[] = [];

async function refocus() {
  await act(async () => {
    for (const entry of [...focusEntries]) {
      entry.cleanup?.();
      entry.cleanup = entry.callback();
    }
  });
}

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => {
  const react = jest.requireActual("react");

  return {
    useFocusEffect: (effect: () => (() => void) | void) => {
      react.useEffect(() => {
        const entry: FocusEntry = { callback: effect, cleanup: undefined };
        entry.cleanup = effect();
        focusEntries.push(entry);

        return () => {
          entry.cleanup?.();
          const index = focusEntries.indexOf(entry);
          if (index >= 0) focusEntries.splice(index, 1);
        };
      }, [effect]);
    },
    useGlobalSearchParams: () => mockParams,
    useLocalSearchParams: () => mockParams,
    usePathname: () => "/",
    useRouter: () => ({ back: mockBack, navigate: mockNavigate, push: mockPush, replace: mockReplace }),
  };
});
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false, refetch: jest.fn() }) }));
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
  listOwnerCustomers: jest.fn(),
  ownerFindOrCreateCustomer: jest.fn(),
}));
jest.mock("../../src/features/professionals/api", () => ({
  listOwnerProfessionals: jest.fn().mockResolvedValue([{ active: true, id: "p1", name: "Bruno" }]),
}));
jest.mock("../../src/features/services/api", () => ({
  listOwnerProfessionalServices: jest.fn().mockResolvedValue([{ active: true, id: "ps1", professionalId: "p1", serviceId: "s1" }]),
  listOwnerServices: jest.fn(),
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
import { listOwnerCustomers } from "../../src/features/customers/api";
import type { Customer } from "../../src/features/customers/types";
import { listOwnerServices } from "../../src/features/services/api";
import i18n from "../../src/i18n";

const baseCustomers: Customer[] = [
  { active: true, anonymizedAt: null, archivedAt: null, email: "ana@x.com", fullName: "Ana Customer", id: "c1", phone: null, shopId: "shop-1", userId: null },
  { active: true, anonymizedAt: null, archivedAt: null, email: "bia@x.com", fullName: "Bia Customer", id: "c2", phone: null, shopId: "shop-1", userId: null },
  { active: false, anonymizedAt: null, archivedAt: "2026-09-01T00:00:00Z", email: null, fullName: "Caio Archived", id: "c-archived", phone: null, shopId: "shop-1", userId: null },
  { active: false, anonymizedAt: "2026-10-01T00:00:00Z", archivedAt: "2026-10-01T00:00:00Z", email: null, fullName: "Cliente removido", id: "c-removed", phone: null, shopId: "shop-1", userId: null },
];

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
}

function wrap(node: React.ReactElement, client = makeClient()) {
  return React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client }, node));
}

describe("owner booking form ?customerId preset", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    focusEntries.length = 0;
    mockParams = {};
    jest.mocked(listOwnerCustomers).mockResolvedValue(baseCustomers);
    jest.mocked(listOwnerServices).mockResolvedValue([
      { active: true, id: "s1", name: "Haircut", priceCents: 4000, priceOnRequest: false, durationMinutes: 30 } as never,
      { active: true, id: "s2", name: "Style", priceCents: 5000, priceOnRequest: false, durationMinutes: 30 } as never,
    ]);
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

    await fireEvent.press(view.getByTestId("option-s1"));
    await fireEvent.press(view.getByText("Bruno"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));

    await waitFor(() => expect(view.getByTestId("owner-summary")).toBeTruthy());
    expect(view.getByTestId("owner-summary")).toHaveTextContent(/Ana Customer/);
  });

  it("does not leak the first customer's choices to a second customer", async () => {
    const client = makeClient();
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen), client));

    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-s1"));
    await waitFor(() => expect(view.getByTestId("owner-professional-list")).toBeTruthy());

    mockParams = { customerId: "c2" };
    await view.rerender(wrap(React.createElement(OwnerAppointmentFormScreen), client));
    await refocus();

    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    expect(view.queryByTestId("owner-professional-list")).toBeNull();

    await fireEvent.press(view.getByTestId("option-s1"));
    await fireEvent.press(view.getByText("Bruno"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await waitFor(() => expect(view.getByTestId("owner-summary")).toBeTruthy());
    expect(view.getByTestId("owner-summary")).toHaveTextContent(/Bia Customer/);
    expect(view.getByTestId("owner-summary")).not.toHaveTextContent(/Ana Customer/);
  });

  it("c1, leave, open without customerId starts at the customer step", async () => {
    const client = makeClient();
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen), client));

    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());

    mockParams = {};
    await view.rerender(wrap(React.createElement(OwnerAppointmentFormScreen), client));
    await refocus();

    await waitFor(() => expect(view.getByTestId("owner-customer-list")).toBeTruthy());
    expect(view.queryByTestId("owner-service-list")).toBeNull();
  });

  it("forgets an agreed price typed in one opening on the next opening", async () => {
    jest.mocked(listOwnerServices).mockResolvedValue([
      { active: true, id: "s1", name: "Consult", priceCents: null, priceOnRequest: true, durationMinutes: 30 } as never,
    ]);
    const client = makeClient();
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen), client));

    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-s1"));
    await fireEvent.press(view.getByText("Bruno"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await waitFor(() => expect(view.getByTestId("owner-form-price")).toBeTruthy());
    await fireEvent.changeText(view.getByTestId("owner-form-price"), "120,00");
    expect(view.getByTestId("owner-form-price").props.value).toBe("R$ 120,00");

    await refocus();
    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-s1"));
    await fireEvent.press(view.getByText("Bruno"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await waitFor(() => expect(view.getByTestId("owner-form-price")).toBeTruthy());
    expect(view.getByTestId("owner-form-price").props.value).toBe("");
  });

  it.each(["c-archived", "c-removed", "c-unknown"])("shows not found with back arrow (never picker) for %s", async (customerId) => {
    mockParams = { customerId };
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen)));

    await waitFor(() => expect(view.getByTestId("appointment-customer-not-found")).toBeTruthy());
    expect(view.getByText("Customer not found.")).toBeTruthy();
    expect(view.queryByTestId("owner-customer-list")).toBeNull();
    await fireEvent.press(view.getByLabelText("Back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("shows loading skeleton (never picker) while loading with customerId", async () => {
    jest.mocked(listOwnerCustomers).mockReturnValue(new Promise(() => undefined));
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen)));

    expect(view.getByTestId("appointment-form-loading")).toBeTruthy();
    expect(view.queryByTestId("owner-customer-list")).toBeNull();
  });

  it("shows ErrorRetry (never picker) on load error with customerId", async () => {
    jest.mocked(listOwnerCustomers).mockRejectedValueOnce(new Error("boom"));
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen)));

    await waitFor(() => expect(view.getByTestId("appointment-form-retry")).toBeTruthy());
    expect(view.queryByTestId("owner-customer-list")).toBeNull();

    jest.mocked(listOwnerCustomers).mockResolvedValueOnce(baseCustomers);
    await fireEvent.press(view.getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(view.getByTestId("owner-service-list")).toBeTruthy());
  });
});

describe("owner package sell ?customerId preset", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    focusEntries.length = 0;
    mockParams = {};
    jest.mocked(listOwnerCustomers).mockResolvedValue(baseCustomers);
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
    const client = makeClient();
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerPackageSellScreen), client));

    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
    await fireEvent.press(view.getByText(/Combo/));
    await waitFor(() => expect(view.getByText("Haircut")).toBeTruthy());

    mockParams = { customerId: "c2" };
    await view.rerender(wrap(React.createElement(OwnerPackageSellScreen), client));
    await refocus();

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

  it("keeps an in-progress sale if customers refetch returns without that customer", async () => {
    const client = makeClient();
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerPackageSellScreen), client));

    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
    await fireEvent.press(view.getByText(/Combo/));
    await waitFor(() => expect(view.getByText("Haircut")).toBeTruthy());

    jest.mocked(listOwnerCustomers).mockResolvedValue([]);
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["owner-customers"] });
    });

    expect(view.getByText("Haircut")).toBeTruthy();
    expect(view.queryByTestId("package-sell-customer-not-found")).toBeNull();
  });

  it.each(["c-archived", "c-removed", "c-unknown"])("shows not found with back arrow (never picker) for %s", async (customerId) => {
    mockParams = { customerId };
    const view = await render(wrap(React.createElement(OwnerPackageSellScreen)));

    await waitFor(() => expect(view.getByTestId("package-sell-customer-not-found")).toBeTruthy());
    expect(view.getByText("Customer not found.")).toBeTruthy();
    expect(view.queryByTestId("sell-customer-list")).toBeNull();
    await fireEvent.press(view.getByLabelText("Back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("shows loading skeleton (never picker) while loading with customerId", async () => {
    jest.mocked(listOwnerCustomers).mockReturnValue(new Promise(() => undefined));
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerPackageSellScreen)));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.getByTestId("package-sell-loading")).toBeTruthy();
    expect(view.queryByTestId("sell-customer-list")).toBeNull();
  });

  it("shows ErrorRetry (never picker) on load error with customerId", async () => {
    jest.mocked(listOwnerCustomers).mockRejectedValueOnce(new Error("boom"));
    mockParams = { customerId: "c1" };
    const view = await render(wrap(React.createElement(OwnerPackageSellScreen)));

    await waitFor(() => expect(view.getByTestId("package-sell-retry")).toBeTruthy());
    expect(view.queryByTestId("sell-customer-list")).toBeNull();

    jest.mocked(listOwnerCustomers).mockResolvedValueOnce(baseCustomers);
    await fireEvent.press(view.getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
  });
});
