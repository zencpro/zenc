import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockCategories = jest.fn();
const mockEnable = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock());
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: (...args: unknown[]) => mockCategories(...args) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false }) }));
jest.mock("../../src/features/packages/api", () => ({ listPackages: jest.fn().mockResolvedValue([]), savePackage: jest.fn(), setPackageActive: jest.fn() }));
jest.mock("../../src/features/packages/use-booking-choices", () => ({ useOwnerBookingChoices: () => ({ choices: [] }) }));
jest.mock("../../src/features/recurrence/plans-api", () => ({ listRecurrencePlans: jest.fn().mockResolvedValue([]), saveRecurrencePlan: jest.fn() }));
jest.mock("../../src/features/services/use-owner-catalog", () => ({
  useOwnerServiceCatalog: () => ({
    catalog: {
      data: {
        professionalServices: [],
        professionals: [],
        services: [
          { active: true, id: "s1", name: "Corte", priceCents: 4000, priceOnRequest: false },
          { active: true, id: "s2", name: "Navalha", priceCents: 3000, priceOnRequest: false },
        ],
      },
      error: null,
      isLoading: false,
    },
  }),
}));
jest.mock("../../src/features/professionals/api", () => ({
  getMyProfessionalProfile: jest.fn().mockResolvedValue({ id: "pro1", shopId: "shop-1" }),
  listMyServiceOptions: jest.fn().mockResolvedValue([
    { durationMinutes: 30, enabled: false, isStandard: false, priceCents: 4000, serviceId: "s1", serviceName: "Corte" },
    { durationMinutes: 20, enabled: false, isStandard: false, priceCents: 3000, serviceId: "s2", serviceName: "Navalha" },
  ]),
  setMyServiceEnabled: (...args: unknown[]) => mockEnable(...args),
}));

import PackageFormScreen from "../../app/(owner)/package-form";
import RecurrencePlanFormScreen from "../../app/(owner)/recurrence-plan-form";
import MyServicesScreen from "../../app/(professional)/my-profile/services";
import i18n from "../../src/i18n";

async function open(Screen: React.ComponentType) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(Screen)));
  await waitFor(() => expect(view.getByTestId("category-c1")).toHaveTextContent("Cabelo"));
  expect(view.getByTestId("category-other")).toHaveTextContent("Outros");
  expect(mockCategories).toHaveBeenCalledWith({}, "shop-1");

  return view;
}

describe("the other service pickers by category", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockCategories.mockResolvedValue([{ id: "c1", name: "Cabelo", position: 1, serviceIds: ["s1"] }]);
    mockEnable.mockResolvedValue(undefined);
  });

  it("the professional's own services: sections, and the switch still works", async () => {
    const view = await open(MyServicesScreen);

    await fireEvent(view.getByTestId("service-switch-s2"), "valueChange", true);
    await waitFor(() => expect(mockEnable).toHaveBeenCalledWith({}, "s2", true));
  });

  it("the package form: a box per section, and the checkbox still works", async () => {
    const view = await open(PackageFormScreen);

    expect(view.getByTestId("package-services-c1")).toHaveTextContent(/Corte/);
    expect(view.getByTestId("package-services-other")).toHaveTextContent(/Navalha/);
    await fireEvent.press(view.getByTestId("package-service-s2"));
    expect(view.getByTestId("package-qty-s2")).toHaveTextContent("1");
  });

  it.each([
    ["the professional's own services", () => MyServicesScreen],
    ["the package form", () => PackageFormScreen],
    ["the plan form", () => RecurrencePlanFormScreen],
  ])("%s: a service with two categories appears once, with both tags", async (_name, screen) => {
    mockCategories.mockResolvedValue([
      { id: "c1", name: "Cabelo", position: 1, serviceIds: ["s1"] },
      { id: "c2", name: "Barba", position: 2, serviceIds: ["s1"] },
    ]);
    const view = await open(screen());

    expect(view.getByTestId("category-tags-s1")).toHaveTextContent("CabeloBarba");
    expect(view.getAllByText("Corte")).toHaveLength(1);
    expect(view.queryByTestId("category-c2")).toBeNull();
    expect(view.queryByTestId("category-tags-s2")).toBeNull();
  });

  it("the plan form: sections, and the choice still works", async () => {
    const view = await open(RecurrencePlanFormScreen);

    await fireEvent.press(view.getByTestId("option-plan-service-s2"));
    expect(view.getByTestId("option-plan-service-s2").props.accessibilityState).toEqual({ checked: true });
  });
});
