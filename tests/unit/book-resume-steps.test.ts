import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import {
  clearPendingBooking,
  readPendingBooking,
  savePendingBooking,
} from "../../src/features/booking/pending-booking";

const SHOP_ID = "11111111-1111-4111-8111-111111111111";
const PRO_ID = "22222222-2222-4222-8222-222222222222";
const PS_ID = "33333333-3333-4333-8333-333333333333";
const SVC_ID = "44444444-4444-4444-8444-444444444444";
const CAT_ID = "55555555-5555-4555-8555-555555555555";
const DAY = "2099-08-17";
const OTHER_DAY = "2099-08-19";
const SLOT_1 = "2099-08-17T12:00:00Z";
const SLOT_2 = "2099-08-17T13:00:00Z";

let mockParams: Record<string, string> = {};
let mockSession: Record<string, unknown> = { profile: null, session: null, supabase: { rpc: jest.fn() } };
const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockSlots = jest.fn();

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
}));
jest.mock("expo-router", () => ({
  Redirect: () => null,
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual("react") as typeof import("react");
    useEffect(() => callback(), [callback]);
  },
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/",
  useRouter: () => ({
    back: jest.fn(),
    canGoBack: jest.fn(() => false),
    dismissAll: jest.fn(),
    dismissTo: jest.fn(),
    navigate: (...args: unknown[]) => mockNavigate(...args),
    push: (...args: unknown[]) => mockPush(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    setParams: jest.fn(),
  }),
  useSegments: () => [],
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => mockSession,
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "11111111-1111-4111-8111-111111111111", name: "Studio", slug: "studio" }, status: "ready" }),
}));
jest.mock("../../src/features/booking/use-booking-shop-id", () => ({
  useBookingShopId: () => "11111111-1111-4111-8111-111111111111",
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/lib/use-now", () => ({ useNow: () => new Date("2099-08-10T12:00:00Z") }));
jest.mock("../../src/components/domain/StepIndicator", () => ({ StepIndicator: () => null }));
jest.mock("../../src/features/professionals/api", () => ({
  listPublicProfessionals: jest.fn(async () => [{ active: true, archivedAt: null, avatarUrl: null, id: "22222222-2222-4222-8222-222222222222", name: "Ana", shopId: "11111111-1111-4111-8111-111111111111" }]),
}));
jest.mock("../../src/features/services/service-offerings", () => ({
  listShopServiceOfferings: jest.fn(async () => []),
}));
jest.mock("../../src/features/services/use-professional-services", () => ({
  useProfessionalServices: () => ({
    data: [{ durationMinutes: 30, name: "Cut", priceCents: 4000, priceOnRequest: false, professionalServiceId: "33333333-3333-4333-8333-333333333333", serviceId: "44444444-4444-4444-8444-444444444444" }],
    error: null,
    isLoading: false,
  }),
}));
jest.mock("../../src/features/services/use-service-categories", () => ({
  useServiceCategories: () => ({
    data: [{ id: "55555555-5555-4555-8555-555555555555", name: "Hair", position: 1, serviceIds: ["44444444-4444-4444-8444-444444444444"] }],
    pending: false,
  }),
}));
jest.mock("../../src/features/availability/api", () => {
  const actual = jest.requireActual("../../src/features/availability/api");
  return { ...actual, getAvailableSlots: (...args: unknown[]) => mockSlots(...args) };
});
jest.mock("../../src/features/availability/AvailabilityCalendar", () => ({
  AvailabilityCalendar: ({ selection }: { selection: { calendar: { selectedDate: string; onSelectDate: (date: string) => void } } }) => {
    const { Pressable, Text, View } = jest.requireActual("react-native");
    const ReactLib = jest.requireActual("react");

    return ReactLib.createElement(
      View,
      null,
      ReactLib.createElement(Text, { testID: "picked-date" }, selection.calendar.selectedDate),
      ReactLib.createElement(Pressable, { onPress: () => selection.calendar.onSelectDate("2099-08-19"), testID: "pick-other-date" }),
    );
  },
}));

import BookCategoryScreen from "../../app/(customer)/(tabs)/book/category";
import BookDateScreen from "../../app/(customer)/(tabs)/book/date";
import BookProfessionalScreen from "../../app/(customer)/(tabs)/book/professional";
import BookServiceScreen from "../../app/(customer)/(tabs)/book/service";
import BookTimeScreen from "../../app/(customer)/(tabs)/book/time";
import { SignInPrompt } from "../../src/features/auth/SignInPrompt";
import i18n from "../../src/i18n";

const show = (element: React.ReactElement) =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
      element,
    ),
  );

const seedPending = () =>
  savePendingBooking({
    localDate: DAY,
    professionalId: PRO_ID,
    professionalServiceId: PS_ID,
    shopId: SHOP_ID,
    startsAt: SLOT_1,
    step: "review",
  });

describe("booking resume (0.10, R2, R3, R4, P5)", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    clearPendingBooking();
    mockParams = {};
    mockSession = { profile: null, session: null, supabase: { rpc: jest.fn() } };
    mockSlots.mockResolvedValue([
      { endsAt: "2099-08-17T12:30:00Z", localDate: DAY, localTime: "09:00", startsAt: SLOT_1 },
      { endsAt: "2099-08-17T13:30:00Z", localDate: DAY, localTime: "10:00", startsAt: SLOT_2 },
    ]);
  });

  it("professional: tapping band Entrar saves step and optional serviceId", async () => {
    mockParams = { serviceId: SVC_ID, shopId: SHOP_ID };
    const view = await show(React.createElement(BookProfessionalScreen));

    await waitFor(() => expect(view.getByTestId("visitor-sign-in")).toBeTruthy());
    await fireEvent.press(view.getByTestId("visitor-sign-in"));

    expect(readPendingBooking()).toMatchObject({ serviceId: SVC_ID, shopId: SHOP_ID, step: "professional" });
    expect(mockNavigate).toHaveBeenCalledWith("/login");
  });

  it("category: renders band with back and saves step draft on Entrar", async () => {
    mockParams = { professionalId: PRO_ID, shopId: SHOP_ID };
    const view = await show(React.createElement(BookCategoryScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    await fireEvent.press(view.getByTestId("visitor-sign-in"));

    expect(readPendingBooking()).toMatchObject({ professionalId: PRO_ID, shopId: SHOP_ID, step: "category" });
    expect(mockNavigate).toHaveBeenCalledWith("/login");
  });

  it("service: renders band with back and saves step draft with categoryId on Entrar", async () => {
    mockParams = { categoryId: CAT_ID, professionalId: PRO_ID, shopId: SHOP_ID };
    const view = await show(React.createElement(BookServiceScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    await fireEvent.press(view.getByTestId("visitor-sign-in"));

    expect(readPendingBooking()).toMatchObject({ categoryId: CAT_ID, professionalId: PRO_ID, shopId: SHOP_ID, step: "service" });
    expect(mockNavigate).toHaveBeenCalledWith("/login");
  });

  it("date: initializes from URL localDate (clamped to today) and saves live picked date on Entrar", async () => {
    mockParams = { localDate: DAY, professionalId: PRO_ID, professionalServiceId: PS_ID, serviceId: SVC_ID, shopId: SHOP_ID };
    const view = await show(React.createElement(BookDateScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.getByTestId("picked-date").props.children).toBe(DAY);

    await fireEvent.press(view.getByTestId("pick-other-date"));
    expect(view.getByTestId("picked-date").props.children).toBe(OTHER_DAY);
    await fireEvent.press(view.getByTestId("visitor-sign-in"));

    expect(readPendingBooking()).toMatchObject({
      localDate: OTHER_DAY,
      professionalId: PRO_ID,
      professionalServiceId: PS_ID,
      serviceId: SVC_ID,
      shopId: SHOP_ID,
      step: "date",
    });

    await view.unmount();
    mockParams = { localDate: "2020-01-01", professionalId: PRO_ID, professionalServiceId: PS_ID, shopId: SHOP_ID };
    const clamped = await show(React.createElement(BookDateScreen));
    expect(clamped.getByTestId("picked-date").props.children).toBe("2099-08-10");
  });

  it("time: initializes from URL startsAt, keeps free slot selected, drops gone slot, and saves live startsAt on Entrar", async () => {
    mockParams = { localDate: DAY, professionalId: PRO_ID, professionalServiceId: PS_ID, shopId: SHOP_ID, startsAt: SLOT_1 };
    const view = await show(React.createElement(BookTimeScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    await waitFor(() => expect(view.getByTestId("book-time-continue").props.accessibilityState?.disabled).toBe(false));

    await fireEvent.press(view.getByTestId("time-slot-10:00"));
    await fireEvent.press(view.getByTestId("visitor-sign-in"));

    expect(readPendingBooking()).toMatchObject({
      localDate: DAY,
      professionalId: PRO_ID,
      professionalServiceId: PS_ID,
      shopId: SHOP_ID,
      startsAt: SLOT_2,
      step: "time",
    });

    await view.unmount();
    mockParams = { localDate: DAY, professionalId: PRO_ID, professionalServiceId: PS_ID, shopId: SHOP_ID, startsAt: "2099-08-17T18:00:00Z" };
    const gone = await show(React.createElement(BookTimeScreen));
    await waitFor(() => expect(gone.getByTestId("time-slot-09:00")).toBeTruthy());
    expect(gone.getByTestId("book-time-continue").props.accessibilityState?.disabled).toBe(true);
  });

  it("SignInPrompt clears pending booking before opening /login (R4)", async () => {
    seedPending();
    const view = await show(React.createElement(SignInPrompt, { body: "Body", testID: "sign-in-cta", title: "Title" }));

    await fireEvent.press(view.getByTestId("sign-in-cta"));

    expect(readPendingBooking()).toBeNull();
    expect(mockPush).toHaveBeenCalledWith("/login");
  });

  it.each([
    ["professional", BookProfessionalScreen, { shopId: SHOP_ID }],
    ["category", BookCategoryScreen, { professionalId: PRO_ID, shopId: SHOP_ID }],
    ["service", BookServiceScreen, { professionalId: PRO_ID, shopId: SHOP_ID }],
    ["date", BookDateScreen, { professionalId: PRO_ID, professionalServiceId: PS_ID, shopId: SHOP_ID }],
    ["time", BookTimeScreen, { localDate: DAY, professionalId: PRO_ID, professionalServiceId: PS_ID, shopId: SHOP_ID }],
  ])("P5: %s spends pending booking for signed-in customer, keeps it for visitor", async (_step, Component, params) => {
    mockParams = params;
    seedPending();
    mockSession = { profile: null, session: null, supabase: { rpc: jest.fn() } };

    const visitorView = await show(React.createElement(Component));
    expect(readPendingBooking()).not.toBeNull();
    await visitorView.unmount();

    mockSession = { profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } };
    await show(React.createElement(Component));
    expect(readPendingBooking()).toBeNull();
  });
});
