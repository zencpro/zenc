import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { hardwareBack } from "./hardware-back";

const mockBackToParent = jest.fn();

// The customer step's own search (features/customers/staff-api); its states are tested in staff-customer-field.
jest.mock("../../src/features/customers/staff-api", () => ({ lookupContact: async () => ({ status: "none" }), previewRecord: async () => ({ accountName: null, limited: false }), searchShopCustomers: async () => [{ email: null, fullName: "Ana Customer", hasAccount: true, id: "c1", phone: null }] }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  // A focused screen: the effect runs on mount and cleans up on unmount.
  useFocusEffect: (callback: () => (() => void) | undefined) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(callback, [callback]);
  },
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => "/appointment-form",
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBackToParent }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false }) }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn().mockResolvedValue([{ active: true, id: "p1", name: "Bruno" }]) }));
jest.mock("../../src/features/customers/api", () => ({ listOwnerCustomers: jest.fn().mockResolvedValue([{ active: true, email: null, fullName: "Ana Customer", id: "c1" }]) }));
jest.mock("../../src/features/services/api", () => ({
  listOwnerProfessionalServices: jest.fn().mockResolvedValue([{ active: true, id: "ps1", professionalId: "p1", serviceId: "s1" }]),
  listOwnerServices: jest.fn().mockResolvedValue([{ active: true, durationMinutes: 30, id: "s1", name: "Haircut", priceCents: 4000, priceOnRequest: false }]),
}));
jest.mock("../../src/features/recurrence/plans-api", () => ({
  listPlansForProfessional: jest.fn().mockResolvedValue([{ name: "Monthly cut", normalCents: 5000, planId: "pl1", priceCents: 4000, professionalServiceId: "ps1", serviceName: "Haircut", weeks: 4 }]),
}));
jest.mock("../../src/features/packages/api", () => ({ sellPackage: jest.fn() }));

import OwnerAppointmentFormScreen from "../../app/(owner)/appointment-form";
import { ManualRecurrenceFlow } from "../../src/features/recurrence/ManualRecurrenceFlow";
import { PackageSellFlow } from "../../src/features/packages/PackageSellFlow";
import i18n from "../../src/i18n";

const back = hardwareBack();
const client = () => new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
const wrap = (child: React.ReactElement) => React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client: client() }, child));

describe("Android's hardware Back in the stepped flows", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => { jest.clearAllMocks(); back.install(); });

  it("the owner's appointment form pops one step and only the first step lets it through", async () => {
    const view = await render(wrap(React.createElement(OwnerAppointmentFormScreen)));

    await waitFor(() => expect(view.getByText("Ana Customer")).toBeTruthy());
    expect(back.press()).toBe(false);
    await fireEvent.press(view.getByText("Ana Customer"));
    await fireEvent.press(await view.findByTestId("option-s1"));
    expect(view.getByTestId("owner-professional-list")).toBeTruthy();

    await act(async () => { expect(back.press()).toBe(true); });
    expect(view.getByTestId("owner-service-list")).toBeTruthy();
    await act(async () => { expect(back.press()).toBe(true); });
    expect(view.getByTestId("owner-customer-list")).toBeTruthy();
    expect(back.press()).toBe(false);
  });

  it("the manual plan flow pops one step and only the first step lets it through", async () => {
    const onExit = jest.fn();
    const view = await render(wrap(React.createElement(ManualRecurrenceFlow, { createCustomer: jest.fn(), shopId: "shop1", onCreated: jest.fn(), onExit, professionals: [{ avatarUrl: null, id: "p1", name: "Bruno" }], today: "2099-12-01" })));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(back.press()).toBe(false);
    await fireEvent.press(await view.findByText("Ana Customer"));
    await waitFor(() => expect(view.getByText(/Monthly cut/)).toBeTruthy());

    await act(async () => { expect(back.press()).toBe(true); });
    expect(await view.findByText("Ana Customer")).toBeTruthy();
    expect(back.press()).toBe(false);
    expect(onExit).not.toHaveBeenCalled();
  });

  describe("the package sale", () => {
    const packages = [{ active: true, description: null, id: "p1", items: [{ priceCents: 5000, quantity: 1, serviceId: "s1", serviceName: "Haircut" }], name: "Noiva", normalCents: 5000, priceCents: 4000, validityDays: null }];
    const choices = [{ durationMinutes: 30, professionalId: "p1", professionalName: "Bruno", professionalServiceId: "ps1", serviceId: "s1", serviceName: "Haircut" }];
    const flow = (extra: Record<string, unknown> = {}) => wrap(React.createElement(PackageSellFlow, { createCustomer: jest.fn(), choices, shopId: "shop1", detailPath: "/package-detail", loading: false, packages, ...extra }));

    it("walks back through its steps and phases: booking steps, package, customer, then lets the press through", async () => {
      const view = await render(flow());

      await fireEvent.press(await view.findByText("Ana Customer"));
      await fireEvent.press(view.getByText(/Noiva/));
      await fireEvent.press(view.getByText("Haircut"));
      expect(view.getByTestId("option-ps1")).toBeTruthy();

      await act(async () => { expect(back.press()).toBe(true); });
      expect(view.getByTestId("package-sell-service-list")).toBeTruthy();
      await act(async () => { expect(back.press()).toBe(true); });
      expect(view.getByTestId("sell-package-list")).toBeTruthy();
      await act(async () => { expect(back.press()).toBe(true); });
      expect(await view.findByTestId("sell-customer-list")).toBeTruthy();
      expect(back.press()).toBe(false);
    });

    it("with the customer fixed, the package list is the first step and lets the press through", async () => {
      const view = await render(flow({ fixedCustomer: { fullName: "Ana Customer", id: "c1" } }));

      expect(view.getByTestId("sell-package-list")).toBeTruthy();
      expect(back.press()).toBe(false);
    });
  });
});
