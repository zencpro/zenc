import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

// The customer step's own search (features/customers/staff-api); its states are tested in staff-customer-field.
jest.mock("../../src/features/customers/staff-api", () => ({ lookupContact: async () => ({ status: "none" }), previewRecord: async () => ({ accountName: null, limited: false }), searchShopCustomers: async () => [{ email: null, fullName: "Ana Customer", hasAccount: true, id: "c1", phone: null }] }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock("expo-router", () => require("./book-type-router").routerMock);
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { bookingWindowDays: 30, id: "shop-1" } }), useOptionalCurrentShop: () => null }));
jest.mock("../../src/features/services/categories", () => ({
  listServiceCategories: jest.fn().mockResolvedValue([
    { id: "c1", name: "Hair", position: 1, serviceIds: ["s1"] },
    { id: "c2", name: "Face", position: 2, serviceIds: ["s2"] },
  ]),
}));
jest.mock("../../src/features/professionals/api", () => ({
  listOwnerProfessionals: jest.fn().mockResolvedValue([{ active: true, id: "p1", name: "Bruno" }, { active: true, id: "p2", name: "Caio" }]),
}));
jest.mock("../../src/features/customers/api", () => ({
  findCustomersByName: jest.fn().mockResolvedValue([]),
  listOwnerCustomers: jest.fn().mockResolvedValue([{ active: true, email: null, fullName: "Ana Customer", id: "c1" }]),
  ownerFindOrCreateCustomer: jest.fn(),
}));
jest.mock("../../src/features/services/api", () => ({
  listOwnerProfessionalServices: jest.fn().mockResolvedValue([
    { active: true, id: "ps1", professionalId: "p1", serviceId: "s1" },
    { active: true, id: "ps2", professionalId: "p2", serviceId: "s1" },
    { active: true, id: "ps3", professionalId: "p1", serviceId: "s2" },
  ]),
  listOwnerServices: jest.fn().mockResolvedValue([
    { active: true, durationMinutes: 30, id: "s1", name: "Haircut", priceCents: 4000, priceOnRequest: false },
    { active: true, durationMinutes: 30, id: "s2", name: "Beard", priceCents: null, priceOnRequest: true },
  ]),
}));
// The calendar and the times are covered elsewhere: stubs that continue, and pick a fixed time.
jest.mock("../../src/features/availability/steps", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable, View } = jest.requireActual("react-native");

  return {
    DateStep: ({ onContinue, staff }: { onContinue: () => void; staff?: boolean }) => createElement(Pressable, { onPress: onContinue, testID: staff ? "stub-date-staff" : "stub-date" }),
    TimeStep: ({ onContinue, onSelect, staff }: { onContinue: () => void; onSelect: (value: string, override?: boolean) => void; staff?: boolean }) =>
      createElement(View, { testID: staff ? "time-staff" : "time-customer" },
        createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z", false); onContinue(); }, testID: "pick-free" }),
        createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:30:00Z", true); onContinue(); }, testID: "pick-confirmed" })),
  };
});

jest.mock("../../src/features/appointments/owner-api", () => ({ bookOwnerAppointment: jest.fn() }));

import OwnerAppointmentFormScreen from "../../app/(owner)/appointment-form";
import OwnerBookTypeScreen from "../../app/(owner)/book-type";
import { bookOwnerAppointment } from "../../src/features/appointments/owner-api";
import i18n from "../../src/i18n";
import { BookingConfirmationError } from "../../src/lib/errors/domain-errors";
import { Host, open, startApp } from "./book-type-harness";

const walkToTime = async (view: Awaited<ReturnType<typeof render>>) => {
  await act(async () => open("/book-type"));
  await fireEvent.press(view.getByTestId("booking-type-service"));
  await fireEvent.press(await view.findByText("Ana Customer"));
  await fireEvent.press(await view.findByTestId("category-card-c1"));
  await fireEvent.press(await view.findByTestId("option-s1"));
  await fireEvent.press(await view.findByText("Bruno"));
  await fireEvent.press(await view.findByTestId("stub-date-staff"));
};
const show = () => render(React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(Host))));

describe("OWNER > Agendar > O que agendar? > Serviço comum: a time that is not free", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(bookOwnerAppointment).mockResolvedValue({} as never);
    startApp("(owner)", { "/agenda": () => null, "/appointment-form": OwnerAppointmentFormScreen, "/book-type": OwnerBookTypeScreen }, "/agenda");
  });

  it("uses the staff steps, and books a free time without the override", async () => {
    const view = await show();

    await walkToTime(view);
    expect(view.getByTestId("time-staff")).toBeTruthy();
    await fireEvent.press(view.getByTestId("pick-free"));
    await fireEvent.press(await view.findByTestId("owner-form-create"));
    await waitFor(() => expect(bookOwnerAppointment).toHaveBeenCalledWith({}, expect.objectContaining({ override: false, startsAt: "2099-12-10T13:00:00Z" })));
  });

  it("books a time the owner confirmed with the override", async () => {
    const view = await show();

    await walkToTime(view);
    await fireEvent.press(view.getByTestId("pick-confirmed"));
    await fireEvent.press(await view.findByTestId("owner-form-create"));
    await waitFor(() => expect(bookOwnerAppointment).toHaveBeenCalledWith({}, expect.objectContaining({ override: true, startsAt: "2099-12-10T13:30:00Z" })));
  });

  it("a price-on-request service: the confirmation of the time does not cover a longer duration (the server asks again); the same duration keeps it", async () => {
    for (const [minutes, expected] of [["360", false], ["30", true]] as const) {
      const view = await show();

      await act(async () => open("/book-type"));
      await fireEvent.press(view.getByTestId("booking-type-service"));
      await fireEvent.press(await view.findByText("Ana Customer"));
      await fireEvent.press(await view.findByTestId("category-card-c2"));
      await fireEvent.press(await view.findByTestId("option-s2"));
      await fireEvent.press(await view.findByText("Bruno"));
      await fireEvent.press(await view.findByTestId("stub-date-staff"));
      await fireEvent.press(view.getByTestId("pick-confirmed"));
      await fireEvent.changeText(await view.findByTestId("owner-form-price"), "800");
      await fireEvent.changeText(view.getByTestId("owner-form-duration"), minutes);
      await fireEvent.press(view.getByTestId("owner-form-create"));
      await waitFor(() => expect(bookOwnerAppointment).toHaveBeenLastCalledWith({}, expect.objectContaining({ override: expected })));
      await view.unmount();
    }
  });

  it("when the time was taken meanwhile, it asks (keeping the choice) and books once confirmed", async () => {
    jest.mocked(bookOwnerAppointment).mockRejectedValueOnce(new BookingConfirmationError(["occupied"])).mockRejectedValueOnce(new BookingConfirmationError(["occupied"])).mockResolvedValue({} as never);
    const view = await show();

    await walkToTime(view);
    await fireEvent.press(view.getByTestId("pick-free"));
    await fireEvent.press(await view.findByTestId("owner-form-create"));
    expect(await view.findByText("Este horário já tem um agendamento. Agendar mesmo assim?")).toBeTruthy();

    await fireEvent.press(view.getByTestId("override-cancel"));
    expect(bookOwnerAppointment).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("owner-form-create")).toBeTruthy();

    await fireEvent.press(view.getByTestId("owner-form-create"));
    await fireEvent.press(await view.findByTestId("override-confirm"));
    await waitFor(() => expect(bookOwnerAppointment).toHaveBeenLastCalledWith({}, expect.objectContaining({ override: true, startsAt: "2099-12-10T13:00:00Z" })));
  });
});
