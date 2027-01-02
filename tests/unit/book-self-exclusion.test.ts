import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, renderHook, waitFor } from "@testing-library/react-native";
import React, { type ReactNode } from "react";

const mockPush = jest.fn();
const mockFrom = jest.fn();
let mockParams: Record<string, string> = {};
let mockWorkPlace: { professionalId: string | null; role: "owner" | "partner" | "professional"; shopId: string; shopName: string; slug: string } | null = null;
const mockOfferings = jest.fn();
const mockProfessionals = jest.fn();
const mockServices = jest.fn();
const mockPlans = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/book/professional",
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: { role: "owner", userId: "u1" },
    session: { user: { id: "u1" } },
    supabase: { from: (...args: unknown[]) => mockFrom(...args), rpc: jest.fn().mockResolvedValue({ data: [], error: null }) },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => {
  const value = () => ({ shop: { categories: [], id: "shop-1", name: "Studio", selfBooking: true, slug: "studio" }, status: "ready" });
  return { useCurrentShop: value, useOptionalCurrentShop: value };
});
jest.mock("../../src/features/shops/use-shop-info", () => ({
  useShopInfo: () => ({ hours: [], shop: { categories: [], id: "shop-1", name: "Studio", selfBooking: true, slug: "studio" } }),
}));
jest.mock("../../src/features/shops/shop-photos", () => ({ shopPhotoUrl: () => null }));
jest.mock("../../src/features/shops/my-shop", () => ({ useMyWorkPlace: () => ({ data: mockWorkPlace }) }));
jest.mock("../../src/features/shops/open-on-business", () => ({ useOpenOnBusiness: () => jest.fn() }));
jest.mock("../../src/features/shops/SelfBookingOff", () => ({
  SelfBookingOffNotice: () => null,
  useSelfBookingOff: () => false,
}));
jest.mock("../../src/features/professionals/api", () => ({ listPublicProfessionals: (...args: unknown[]) => mockProfessionals(...args) }));
jest.mock("../../src/features/services/api", () => ({ listPublicServices: (...args: unknown[]) => mockServices(...args) }));
jest.mock("../../src/features/services/service-offerings", () => {
  const actual = jest.requireActual("../../src/features/services/service-offerings");
  return { ...actual, listShopServiceOfferings: (...args: unknown[]) => mockOfferings(...args) };
});
jest.mock("../../src/features/recurrence/plans-api", () => ({ listPlansForProfessional: (...args: unknown[]) => mockPlans(...args) }));
jest.mock("../../src/features/recurrence/requests-api", () => ({
  ...jest.requireActual("../../src/features/recurrence/requests-api"),
  listMyRecurrenceRequests: jest.fn().mockResolvedValue([]),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/components/domain/StepIndicator", () => ({ StepIndicator: () => null }));

import BookProfessionalScreen from "../../app/(customer)/(tabs)/book/professional";
import CustomerRecurrenceScreen from "../../app/(customer)/me/recurrence";
import { useCustomerBookingChoices } from "../../src/features/packages/customer/use-customer-booking-choices";
import { ShopProfileView } from "../../src/features/shops/ShopProfileView";
import i18n from "../../src/i18n";

const proSelf = { active: true, archivedAt: null, avatarUrl: null, id: "pro-me", name: "Me", shopId: "shop-1" };
const proOther = { active: true, archivedAt: null, avatarUrl: null, id: "pro-colleague", name: "Bia", shopId: "shop-1" };

const makeWrapper = () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
  return ({ children }: { children: ReactNode }) => React.createElement(QueryClientProvider, { client }, children);
};

describe("self-exclusion in customer booking flows", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockWorkPlace = { professionalId: "pro-me", role: "owner", shopId: "shop-1", shopName: "Studio", slug: "studio" };
    mockProfessionals.mockResolvedValue([proSelf, proOther]);
    mockServices.mockResolvedValue([]);
    mockOfferings.mockResolvedValue([]);
    mockPlans.mockResolvedValue([]);
  });

  it("hides the caller from /book/professional", async () => {
    const view = await render(React.createElement(BookProfessionalScreen), { wrapper: makeWrapper() });

    await waitFor(() => expect(view.getByTestId("professional-card-pro-colleague")).toBeTruthy());
    expect(view.queryByTestId("professional-card-pro-me")).toBeNull();
  });

  it("keeps the caller out of the no-match fallback when they are the only one offering the service", async () => {
    mockParams = { serviceId: "svc-only-me" };
    mockOfferings.mockResolvedValue([
      { durationMinutes: 30, priceCents: 4000, priceOnRequest: false, professionalId: "pro-me", professionalServiceId: "ps-me", serviceId: "svc-only-me", serviceName: "Cut" },
    ]);
    const view = await render(React.createElement(BookProfessionalScreen), { wrapper: makeWrapper() });

    await waitFor(() => expect(view.getByTestId("service-no-match-notice")).toBeTruthy());
    expect(view.getByTestId("professional-card-pro-colleague")).toBeTruthy();
    expect(view.queryByTestId("professional-card-pro-me")).toBeNull();
  });

  it("excludes the caller from recurrence plan offers and never loads their plans", async () => {
    mockPlans.mockImplementation(async (_sb: unknown, id: string) => [
      { name: "Monthly", normalCents: 4000, planId: "plan-1", priceCents: 3500, professionalServiceId: `ps-${id}`, serviceName: "Cut", weeks: 4 },
    ]);
    const view = await render(React.createElement(CustomerRecurrenceScreen), { wrapper: makeWrapper() });

    await fireEvent.press(await view.findByTestId("recurrence-request"));
    await fireEvent.press(await view.findByTestId("offer-plan-1"));

    await waitFor(() => expect(view.getByTestId("offer-professional-pro-colleague")).toBeTruthy());
    expect(view.queryByTestId("offer-professional-pro-me")).toBeNull();
    expect(mockPlans).not.toHaveBeenCalledWith(expect.anything(), "pro-me");
  });

  it("excludes the caller and inactive rows from useCustomerBookingChoices", async () => {
    const calls: Array<[string, ...unknown[]]> = [];
    const rows = [
      { active: true, id: "ps-me", professional_id: "pro-me", professionals: { active: true, archived_at: null, name: "Me" }, service_id: "s1", services: { active: true, name: "Cut" } },
      { active: true, id: "ps-bia", professional_id: "pro-colleague", professionals: { active: true, archived_at: null, name: "Bia" }, service_id: "s1", services: { active: true, name: "Cut" } },
      { active: false, id: "ps-off", professional_id: "pro-colleague", professionals: { active: true, archived_at: null, name: "Bia" }, service_id: "s2", services: { active: true, name: "Beard" } },
    ];
    const chain = {
      eq: (...args: unknown[]) => {
        calls.push(["eq", ...args]);
        return calls.filter(([name]) => name === "eq").length >= 2 ? Promise.resolve({ data: rows, error: null }) : chain;
      },
      select: (...args: unknown[]) => (calls.push(["select", ...args]), chain),
    };
    mockFrom.mockReturnValue(chain);

    const { result } = await renderHook(() => useCustomerBookingChoices(), { wrapper: makeWrapper() });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(calls).toContainEqual(["eq", "shop_id", "shop-1"]);
    expect(calls).toContainEqual(["eq", "active", true]);
    expect(result.current.data?.map((item) => item.professionalServiceId)).toEqual(["ps-bia"]);
  });

  it("keeps the caller visible on ShopProfileView but makes their card non-pressable", async () => {
    const view = await render(React.createElement(ShopProfileView, { mode: "business" }), { wrapper: makeWrapper() });

    const selfCard = await view.findByTestId("visitor-professional-pro-me");
    const colleagueCard = await view.findByTestId("visitor-professional-pro-colleague");

    expect(selfCard).toBeTruthy();
    await fireEvent.press(selfCard);
    expect(mockPush).not.toHaveBeenCalled();

    await fireEvent.press(colleagueCard);
    expect(mockPush).toHaveBeenCalledWith("/book/category?shopId=shop-1&professionalId=pro-colleague");
  });
});
