import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockCategories = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({ professionalId: "pro1" }), useRouter: () => ({ push: mockPush }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/booking/use-booking-shop-id", () => ({ useBookingShopId: () => "shop-1" }));
jest.mock("../../src/components/domain/StepIndicator", () => ({ StepIndicator: () => null }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: (...args: unknown[]) => mockCategories(...args) }));
jest.mock("../../src/features/services/use-professional-services", () => ({
  useProfessionalServices: () => ({
    data: [
      { durationMinutes: 30, name: "Corte", priceCents: 4000, priceOnRequest: false, professionalServiceId: "ps1", serviceId: "s1" },
      { durationMinutes: 20, name: "Navalha", priceCents: 3000, priceOnRequest: false, professionalServiceId: "ps2", serviceId: "s2" },
      { durationMinutes: 15, name: "Pezinho", priceCents: 1000, priceOnRequest: false, professionalServiceId: "ps3", serviceId: "s3" },
    ],
    error: null,
    isLoading: false,
  }),
}));

import BookServiceScreen from "../../app/(customer)/(tabs)/book/service";
import i18n from "../../src/i18n";

const open = () =>
  render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(BookServiceScreen)));

describe("the customer's service step by category", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("shows the sections in the categories' order, Outros last, and a pick in any of them advances", async () => {
    mockCategories.mockResolvedValue([
      { id: "c2", name: "Barba", position: 1, serviceIds: ["s2"] },
      { id: "c1", name: "Cabelo", position: 2, serviceIds: ["s1"] },
    ]);
    const view = await open();

    await waitFor(() => expect(view.getByTestId("category-c2")).toHaveTextContent("Barba"));
    expect(view.getAllByTestId(/^(category-|service-card-)/).map((node) => node.props.testID).filter((id, i, all) => all.indexOf(id) === i)).toEqual([
      "category-c2", "service-card-ps2", "category-c1", "service-card-ps1", "category-other", "service-card-ps3",
    ]);
    expect(mockCategories).toHaveBeenCalledWith({}, "shop-1");
    await fireEvent.press(view.getByTestId("service-card-ps1"));
    expect(mockPush).toHaveBeenCalledWith("/book/date?shopId=shop-1&professionalId=pro1&professionalServiceId=ps1");
  });

  it("offers a service with two categories in both sections", async () => {
    mockCategories.mockResolvedValue([
      { id: "c1", name: "Cabelo", position: 1, serviceIds: ["s1"] },
      { id: "c2", name: "Barba", position: 2, serviceIds: ["s1", "s2"] },
    ]);
    const view = await open();

    await waitFor(() => expect(view.getByTestId("category-c2")).toBeTruthy());
    expect(view.getAllByTestId("service-card-ps1").length).toBeGreaterThanOrEqual(2);
    expect(view.queryByTestId("category-tags-s1")).toBeNull();
  });
});
