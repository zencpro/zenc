import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockNavigate = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => {
  const base = (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock();

  return {
    ...base,
    useGlobalSearchParams: () => mockParams,
    useLocalSearchParams: () => mockParams,
    useRouter: () => ({ ...(base.useRouter as () => Record<string, unknown>)(), navigate: mockNavigate, setParams: mockSetParams }),
  };
});
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/setup/from-setup", () => ({ useFromSetup: () => ({ carry: (params: object) => params, fromSetup: false, returnToSetup: jest.fn() }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1", error: null, isLoading: false }) }));
jest.mock("../../src/features/customers/api", () => ({ createCustomer: jest.fn(), findCustomersByName: jest.fn(), listOwnerCustomers: jest.fn(), setCustomerActive: jest.fn(), updateCustomer: jest.fn() }));
jest.mock("../../src/features/services/api", () => ({ createService: jest.fn(), setServiceActive: jest.fn(), setServiceStandard: jest.fn(), updateService: jest.fn() }));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: jest.fn(), setServiceCategories: jest.fn() }));
jest.mock("../../src/features/services/CategoryPicker", () => ({ CategoryPicker: () => null }));
jest.mock("../../src/features/services/ServiceAssignments", () => ({ ServiceAssignments: () => null }));
jest.mock("../../src/features/services/use-owner-catalog", () => ({
  useOwnerServiceCatalog: () => ({
    catalog: {
      data: {
        professionalServices: [{ active: true, id: "ps1", professionalId: "p1", serviceId: "s1" }],
        professionals: [{ active: true, avatarUrl: null, id: "p1", name: "Ana" }],
        services: [{ active: true, archivedAt: null, description: null, durationMinutes: 30, id: "s1", isStandard: false, name: "Corte", priceCents: 5000, priceOnRequest: false, shopId: "shop1" }],
      },
      error: null,
      isLoading: false,
    },
    shop: { data: "shop1", error: null, isLoading: false },
    shopId: "shop1",
  }),
}));
jest.mock("../../src/features/packages/api", () => ({ listCustomerPackages: jest.fn(), listPackages: jest.fn(), savePackage: jest.fn(), setPackageActive: jest.fn() }));
jest.mock("../../src/features/packages/use-booking-choices", () => ({ useOwnerBookingChoices: () => ({ choices: [] }) }));
jest.mock("../../src/features/recurrence/plans-api", () => ({ listRecurrencePlans: jest.fn(), planTitle: (p: { name: string }) => p.name, saveRecurrencePlan: jest.fn() }));
jest.mock("../../src/features/professionals/api", () => ({ createProfessional: jest.fn(), inviteProfessional: jest.fn(), setProfessionalActive: jest.fn() }));
jest.mock("../../src/features/professionals/owner/use-owner-professionals", () => ({
  useOwnerProfessionals: () => ({ professionals: { data: { list: [], signedIn: {} }, error: null, isLoading: false }, shop: { data: "shop1", error: null, isLoading: false } }),
}));
jest.mock("../../src/features/team/PartnersSection", () => ({ PartnersSection: () => null }));
jest.mock("../../src/features/team/PendingInvites", () => ({ PendingInvites: () => null }));
jest.mock("../../src/features/team/use-fresh-team", () => ({ useFreshTeam: () => undefined }));

import OwnerCustomerFormScreen from "../../app/(owner)/customer-form";
import OwnerCustomersScreen from "../../app/(owner)/customers";
import OwnerServiceFormScreen from "../../app/(owner)/service-form";
import OwnerServicesScreen from "../../app/(owner)/services";
import PackageFormScreen from "../../app/(owner)/package-form";
import PackagesScreen from "../../app/(owner)/packages";
import RecurrencePlanFormScreen from "../../app/(owner)/recurrence-plan-form";
import RecurrencePlansScreen from "../../app/(owner)/recurrence-plans";
import OwnerProfessionalNewScreen from "../../app/(owner)/professional-new";
import OwnerProfessionalsScreen from "../../app/(owner)/professionals";
import { createCustomer, listOwnerCustomers } from "../../src/features/customers/api";
import { createService } from "../../src/features/services/api";
import { listServiceCategories } from "../../src/features/services/categories";
import { listPackages, savePackage, setPackageActive } from "../../src/features/packages/api";
import { listRecurrencePlans, saveRecurrencePlan } from "../../src/features/recurrence/plans-api";
import { createProfessional } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

function renderScreen(component: React.ComponentType) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(component)));
}

describe("post-save confirmations across owner forms and list screens", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    jest.mocked(listOwnerCustomers).mockResolvedValue([]);
    jest.mocked(listServiceCategories).mockResolvedValue([]);
    jest.mocked(listPackages).mockResolvedValue([]);
    jest.mocked(listRecurrencePlans).mockResolvedValue([]);
    jest.mocked(createCustomer).mockResolvedValue({ id: "c1" } as never);
    jest.mocked(createService).mockResolvedValue({ id: "s2" } as never);
    jest.mocked(savePackage).mockResolvedValue({ id: "pk1" } as never);
    jest.mocked(setPackageActive).mockResolvedValue(undefined as never);
    jest.mocked(saveRecurrencePlan).mockResolvedValue({ id: "pl1" } as never);
    jest.mocked(createProfessional).mockResolvedValue({ id: "p2" } as never);
  });

  it("customer-form navigates to /customers?saved=1 and customers shows toast then clears param", async () => {
    const form = await renderScreen(OwnerCustomerFormScreen);
    await waitFor(() => expect(listOwnerCustomers).toHaveBeenCalled());
    await fireEvent.changeText(form.getByTestId("customer-email"), "a@x.com");
    await fireEvent.changeText(form.getByTestId("customer-name"), "Ana");
    await fireEvent.press(form.getByTestId("customer-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/customers" }));
    await form.unmount();

    mockParams = { saved: "1" };
    jest.mocked(listOwnerCustomers).mockClear();
    const list = await renderScreen(OwnerCustomersScreen);
    await waitFor(() => expect(listOwnerCustomers).toHaveBeenCalledTimes(1));
    expect(await list.findByText("Cliente salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
  });

  it("service-form create navigates to /services?saved=1 and services shows toast then clears param", async () => {
    const form = await renderScreen(OwnerServiceFormScreen);
    await waitFor(() => expect(listServiceCategories).toHaveBeenCalled());
    await fireEvent.changeText(form.getByTestId("service-name"), "Barba");
    await fireEvent.press(form.getByTestId("service-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/services" }));
    await form.unmount();

    mockParams = { saved: "1" };
    jest.mocked(listServiceCategories).mockClear();
    const list = await renderScreen(OwnerServicesScreen);
    await waitFor(() => expect(listServiceCategories).toHaveBeenCalledTimes(1));
    expect(await list.findByText("Serviço salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
  });

  it("package-form create navigates to /packages?saved=1, packages shows toast, and toggle shows toast", async () => {
    const form = await renderScreen(PackageFormScreen);
    await waitFor(() => expect(listPackages).toHaveBeenCalled());
    await fireEvent.changeText(form.getByTestId("package-name"), "Combo");
    await fireEvent.press(form.getByTestId("package-service-s1"));
    await fireEvent.changeText(form.getByTestId("package-price"), "40,00");
    await fireEvent.press(form.getByTestId("package-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/packages" }));
    await form.unmount();

    mockParams = { saved: "1" };
    jest.mocked(listPackages).mockClear();
    const list = await renderScreen(PackagesScreen);
    await waitFor(() => expect(listPackages).toHaveBeenCalledTimes(1));
    expect(await list.findByText("Pacote salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
    await list.unmount();

    mockParams = { id: "pk1" };
    jest.mocked(listPackages).mockResolvedValue([{ active: true, description: null, id: "pk1", items: [{ quantity: 1, serviceId: "s1", serviceName: "Corte" }], name: "Combo", priceCents: 4000, validityDays: 60 }] as never);
    const edit = await renderScreen(PackageFormScreen);
    await fireEvent.press(await edit.findByTestId("package-toggle"));
    await fireEvent.press(await edit.findByTestId("confirm-dialog-confirm"));
    expect(await edit.findByText("Pacote salvo.")).toBeTruthy();
  });

  it("recurrence-plan-form create navigates to /recurrence-plans?saved=1 and list shows toast", async () => {
    const form = await renderScreen(RecurrencePlanFormScreen);
    await waitFor(() => expect(listRecurrencePlans).toHaveBeenCalled());
    await fireEvent.press(form.getByTestId("option-plan-service-s1"));
    await fireEvent.changeText(form.getByTestId("plan-name"), "Mensal");
    await fireEvent.changeText(form.getByTestId("plan-price"), "40,00");
    await fireEvent.press(form.getByTestId("plan-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/recurrence-plans" }));
    await form.unmount();

    mockParams = { saved: "1" };
    jest.mocked(listRecurrencePlans).mockClear();
    const list = await renderScreen(RecurrencePlansScreen);
    await waitFor(() => expect(listRecurrencePlans).toHaveBeenCalledTimes(1));
    expect(await list.findByText("Plano salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
  });

  it("professional-new without email navigates to /professionals?saved=1 and list shows toast", async () => {
    const form = await renderScreen(OwnerProfessionalNewScreen);
    await fireEvent.changeText(form.getByTestId("professional-name-input"), "Bruno");
    await fireEvent.press(form.getByTestId("professional-save"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/professionals" }));
    await form.unmount();

    mockParams = { saved: "1" };
    const list = await renderScreen(OwnerProfessionalsScreen);
    expect(await list.findByText("Salvo.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ saved: undefined });
  });
});
