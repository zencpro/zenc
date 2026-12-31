import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Linking, Platform } from "react-native";

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string | string[]> = {};
const defaultShop = {
  address_cep: null, address_city: "Recife", address_city_ibge: null, address_complement: null,
  address_district: "Boa Viagem", address_number: "10", address_state: "PE", address_street: "Rua A",
  bookingWindowDays: 30, categories: ["barber"], coverPath: "s1/cover.jpg" as string | null, coverThumbPath: null,
  description: "Cortes clássicos" as string | null, hubVisible: true, id: "shop-1", logoPath: null, name: "Studio Alfa",
  phone: "8130000000" as string | null, ready: true, selfBooking: true, slug: "alfa", whatsapp: "81999990000" as string | null,
};
let mockShop: typeof defaultShop | null = defaultShop;
const mockHours = [{ end: "18:00", start: "09:00", weekday: 1 }];
const defaultServices = [
  { active: true, archivedAt: null, description: null, durationMinutes: 30, id: "svc-1", isStandard: false, name: "Cut", priceCents: 4000, priceOnRequest: false, shopId: "shop-1" },
  { active: true, archivedAt: null, description: null, durationMinutes: 60, id: "svc-2", isStandard: false, name: "Treatment", priceCents: null, priceOnRequest: true, shopId: "shop-1" },
];
let mockServices = defaultServices;
const mockOfferings = [
  { durationMinutes: 30, priceCents: 4000, priceOnRequest: false, professionalId: "p1", professionalServiceId: "ps-1", serviceId: "svc-1", serviceName: "Cut" },
  { durationMinutes: 30, priceCents: 5500, priceOnRequest: false, professionalId: "p2", professionalServiceId: "ps-2", serviceId: "svc-1", serviceName: "Cut" },
];
const mockPros = [
  { active: true, archivedAt: null, avatarUrl: null, id: "p1", name: "Ana", shopId: "shop-1" },
  { active: true, archivedAt: null, avatarUrl: null, id: "p2", name: "Bia", shopId: "shop-1" },
];
const mockListMyAppointments = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ navigate: mockNavigate, push: mockPush }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: null,
    session: null,
    supabase: { storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.test/${p}` } }) }) } },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: mockShop, status: "ready" }) }));
jest.mock("../../src/features/shops/use-shop-info", () => ({ useShopInfo: () => ({ hours: mockHours, shop: mockShop }) }));
jest.mock("../../src/features/services/api", () => ({ listPublicServices: jest.fn(async () => mockServices) }));
jest.mock("../../src/features/services/service-offerings", () => {
  const actual = jest.requireActual("../../src/features/services/service-offerings");
  return { ...actual, listShopServiceOfferings: jest.fn(async () => mockOfferings) };
});
jest.mock("../../src/features/professionals/api", () => ({ listPublicProfessionals: jest.fn(async () => mockPros) }));
jest.mock("../../src/features/appointments/lifecycle", () => ({ listMyAppointments: (...args: unknown[]) => mockListMyAppointments(...args) }));

import CustomerHomeScreen from "../../app/(customer)/(tabs)/home";
import { ShopProfileView } from "../../src/features/shops/ShopProfileView";
import i18n from "../../src/i18n";

const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(CustomerHomeScreen)));

describe("visitor home (signed out)", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    mockNavigate.mockReset();
    mockPush.mockReset();
    mockListMyAppointments.mockReset();
    mockParams = {};
    mockServices = defaultServices;
    mockShop = { ...defaultShop };
  });

  it("renders header Entrar, cover, categories, description, price range, price on request, and team with no auth calls", async () => {
    const view = await show();

    await waitFor(() => expect(view.getByText("Cut")).toBeTruthy());
    expect(view.getByTestId("visitor-sign-in")).toBeTruthy();
    expect(view.getByTestId("shop-profile-cover")).toBeTruthy();
    expect(view.getByText("Studio Alfa")).toBeTruthy();
    expect(view.getByText("Cortes clássicos")).toBeTruthy();
    expect(view.getByText("Endereço e horários")).toBeTruthy();
    expect(view.getByText("a partir de R$ 40,00")).toBeTruthy();
    expect(view.getByText("A combinar")).toBeTruthy();
    expect(mockListMyAppointments).not.toHaveBeenCalled();
    expect(view.queryByTestId("notification-bell")).toBeNull();

    await fireEvent.press(view.getByTestId("visitor-service-svc-1"));
    expect(mockPush).toHaveBeenCalledWith("/book/professional?shopId=shop-1&serviceId=svc-1");

    await fireEvent.press(view.getByTestId("visitor-professional-p1"));
    expect(mockPush).toHaveBeenCalledWith("/book/category?shopId=shop-1&professionalId=p1");

    await fireEvent.press(view.getByTestId("visitor-sign-in"));
    expect(mockNavigate).toHaveBeenCalledWith("/login");
  });

  it("hides cover, categories and description when absent", async () => {
    mockShop = { ...defaultShop, categories: [], coverPath: null, description: null };
    const view = await show();

    await waitFor(() => expect(view.getByText("Cut")).toBeTruthy());
    expect(view.queryByTestId("shop-profile-cover")).toBeNull();
    expect(view.queryByTestId("shop-profile-categories")).toBeNull();
    expect(view.queryByTestId("shop-profile-description")).toBeNull();
  });

  it("self-booking off replaces CTA with WhatsApp and makes service and team cards non-tappable", async () => {
    mockShop = { ...defaultShop, selfBooking: false };
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const view = await show();

    await waitFor(() => expect(view.getByText("Cut")).toBeTruthy());
    expect(view.queryByText("Agendar um horário")).toBeNull();
    await fireEvent.press(view.getByText("Agende pelo WhatsApp"));
    expect(open).toHaveBeenCalledWith("https://wa.me/5581999990000");
    expect(view.getByTestId("visitor-service-svc-1").props.accessibilityRole).not.toBe("button");
    expect(view.getByTestId("visitor-professional-p1").props.accessibilityRole).not.toBe("button");
    open.mockRestore();
  });

  it("self-booking off with neither WhatsApp nor phone renders SelfBookingOffNotice", async () => {
    mockShop = { ...defaultShop, phone: null, selfBooking: false, whatsapp: null };
    const view = await show();

    await waitFor(() => expect(view.getByText("Cut")).toBeTruthy());
    expect(view.getByTestId("self-booking-off")).toBeTruthy();
    expect(view.queryByTestId("visitor-whatsapp-cta")).toBeNull();
    expect(view.queryByTestId("visitor-call-cta")).toBeNull();
  });

  it("shows the Zenc back-to-hub link and highlights the service from a valid UUID ?service=<id>", async () => {
    const mockAssign = jest.fn();
    const originalLocation = globalThis.window?.location;
    const originalBase = process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
    process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = "zencpro.app";
    jest.replaceProperty(Platform, "OS", "web");
    Object.defineProperty(globalThis.window, "location", {
      configurable: true,
      value: { assign: mockAssign, hostname: "alfa.zencpro.app", port: "", protocol: "https:" },
    });
    const serviceId = "11111111-1111-4111-8111-111111111111";
    mockServices = [{ ...defaultServices[0], id: serviceId }, defaultServices[1]];
    mockParams = { service: serviceId };

    try {
      const view = await show();

      await waitFor(() => expect(view.getByTestId(`visitor-service-${serviceId}`)).toBeTruthy());
      expect(view.getByTestId("back-to-hub")).toBeTruthy();
      // The official wordmark on the dark band, with its light wine period.
      expect(view.getByTestId("wordmark-dot", { includeHiddenElements: true }).props.style).toEqual(expect.objectContaining({ backgroundColor: "#C4455A" }));
      expect(view.getByTestId(`visitor-service-${serviceId}`).props.accessibilityState?.selected).toBe(true);
      expect(view.getByTestId("visitor-service-svc-2").props.accessibilityState?.selected).toBe(false);

      await fireEvent.press(view.getByTestId("back-to-hub"));
      expect(mockAssign).toHaveBeenCalledTimes(1);
      expect(mockAssign).toHaveBeenCalledWith("https://zencpro.app/");
    } finally {
      jest.restoreAllMocks();
      if (originalBase === undefined) delete process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
      else process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = originalBase;
      if (originalLocation === undefined) delete (globalThis.window as { location?: Location }).location;
      else Object.defineProperty(globalThis.window, "location", { configurable: true, value: originalLocation });
    }
  });

  it("keeps the band visible while the business is loading in both visitor and business modes", async () => {
    mockShop = null;
    const visitor = await render(
      React.createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
        React.createElement(ShopProfileView, { mode: "visitor" }),
      ),
    );
    expect(visitor.getByTestId("shop-hub-band")).toBeTruthy();

    const business = await render(
      React.createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
        React.createElement(ShopProfileView, { mode: "business" }),
      ),
    );
    expect(business.getByTestId("shop-hub-band")).toBeTruthy();
    expect(business.getByTestId("back")).toBeTruthy();
  });

  it.each([
    ["non-UUID matching an id", "svc-1"],
    ["external URL", "https://evil.example/steal"],
    ["path traversal", "../admin"],
  ])("ignores invalid ?service= parameter (%s)", async (_label, value) => {
    mockParams = { service: value };
    const view = await show();

    await waitFor(() => expect(view.getByTestId("visitor-service-svc-1")).toBeTruthy());
    expect(view.getByTestId("visitor-service-svc-1").props.accessibilityState?.selected).toBe(false);
    expect(view.getByTestId("visitor-service-svc-2").props.accessibilityState?.selected).toBe(false);
  });
});
