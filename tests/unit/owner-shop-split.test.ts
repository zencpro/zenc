import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock());
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
// One object, as the real provider keeps: a new one per render would re-run the screen's effects for ever.
const mockShop = { bookingWindowDays: 30, id: "s1", name: "A", selfBooking: true };
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: mockShop }) }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/schedule/api", () => ({ createScheduleOverride: jest.fn(), deleteScheduleOverride: jest.fn(), listOwnerScheduleOverrides: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/shops/use-booking-window", () => ({ useBookingWindow: () => ({ check: jest.fn().mockResolvedValue("ok"), dismiss: jest.fn(), reset: jest.fn(), setValue: jest.fn(), value: 30, warning: null }) }));
jest.mock("../../src/features/shops/api", () => ({
  DEFAULT_BOOKING_WINDOW_DAYS: 30,
  listShopHours: jest.fn().mockResolvedValue([{ end: "18:00", start: "09:00", weekday: 1 }]),
  saveShopHours: jest.fn(),
  updateShopBooking: jest.fn(),
  updateShopProfile: jest.fn(),
}));

import OwnerShopScreen from "../../app/(owner)/shop";
import { saveShopHours, updateShopBooking, updateShopProfile } from "../../src/features/shops/api";
import i18n from "../../src/i18n";

const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, React.createElement(OwnerShopScreen)));

describe("Horários e agendamento", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("has no address or contact field, and saving writes only hours and booking settings", async () => {
    const view = await show();

    expect(view.getByText("Horários e agendamento")).toBeTruthy();
    for (const field of ["shop-cep", "shop-street", "shop-phone", "shop-whatsapp"]) expect(view.queryByTestId(field)).toBeNull();
    await view.findByTestId("shop-day-1");
    await fireEvent.press(view.getByTestId("shop-save"));

    await waitFor(() => expect(updateShopBooking).toHaveBeenCalledWith({}, "s1", { bookingWindowDays: 30, selfBooking: true }));
    expect(saveShopHours).toHaveBeenCalled();
    expect(updateShopProfile).not.toHaveBeenCalled();
  });
});
