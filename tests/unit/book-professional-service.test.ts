import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useLocalSearchParams: jest.fn(),
  useRouter: () => ({ push: mockPush }),
}));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop-1", name: "Studio", slug: "studio" }, status: "ready" }) }));
jest.mock("../../src/features/professionals/api", () => ({ listPublicProfessionals: jest.fn() }));
jest.mock("../../src/features/services/service-offerings", () => ({ listShopServiceOfferings: jest.fn() }));
jest.mock("../../src/components/domain/StepIndicator", () => ({ StepIndicator: () => null }));

import { useLocalSearchParams } from "expo-router";
import BookProfessionalScreen from "../../app/(customer)/(tabs)/book/professional";
import { listPublicProfessionals } from "../../src/features/professionals/api";
import { listShopServiceOfferings } from "../../src/features/services/service-offerings";
import i18n from "../../src/i18n";

const pros = [
  { active: true, archivedAt: null, avatarUrl: null, id: "p1", name: "Ana", shopId: "shop-1" },
  { active: true, archivedAt: null, avatarUrl: null, id: "p2", name: "Bia", shopId: "shop-1" },
];
const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(BookProfessionalScreen)));

describe("BookProfessionalScreen with serviceId", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    mockPush.mockReset();
    jest.mocked(listPublicProfessionals).mockResolvedValue(pros);
    jest.mocked(useLocalSearchParams).mockReturnValue({ serviceId: "svc-1", shopId: "shop-1" } as never);
  });

  it("shows only professionals offering the service and jumps straight to /book/date", async () => {
    jest.mocked(listShopServiceOfferings).mockResolvedValue([
      { durationMinutes: 30, priceCents: 4000, priceOnRequest: false, professionalId: "p2", professionalServiceId: "ps-2", serviceId: "svc-1", serviceName: "Cut" },
    ]);
    const view = await show();

    await waitFor(() => expect(view.getByTestId("professional-card-p2")).toBeTruthy());
    expect(view.queryByTestId("professional-card-p1")).toBeNull();
    await fireEvent.press(view.getByTestId("professional-card-p2"));
    expect(mockPush).toHaveBeenCalledWith("/book/date?shopId=shop-1&professionalId=p2&professionalServiceId=ps-2&serviceId=svc-1");
  });

  it("shows the full list with a notice when no professional offers the service", async () => {
    jest.mocked(listShopServiceOfferings).mockResolvedValue([]);
    const view = await show();

    await waitFor(() => expect(view.getByTestId("service-no-match-notice")).toBeTruthy());
    expect(view.getByTestId("professional-card-p1")).toBeTruthy();
    expect(view.getByTestId("professional-card-p2")).toBeTruthy();
    await fireEvent.press(view.getByTestId("professional-card-p1"));
    expect(mockPush).toHaveBeenCalledWith("/book/category?shopId=shop-1&professionalId=p1");
  });
});
