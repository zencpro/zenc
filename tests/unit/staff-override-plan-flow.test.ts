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
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ ...(jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock, useOptionalCurrentShop: () => null }));
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false }) }));
jest.mock("../../src/features/professionals/api", () => ({
  listOwnerProfessionals: jest.fn().mockResolvedValue([{ active: true, id: "p1", name: "Bruno" }, { active: true, id: "p2", name: "Caio" }]),
}));
jest.mock("../../src/features/customers/api", () => ({
  findCustomersByName: jest.fn().mockResolvedValue([]),
  listOwnerCustomers: jest.fn().mockResolvedValue([{ active: true, email: null, fullName: "Ana Customer", id: "c1" }]),
  ownerFindOrCreateCustomer: jest.fn().mockResolvedValue({ fullName: "Nova Pessoa", id: "c2" }),
}));
jest.mock("../../src/features/recurrence/plans-api", () => ({
  listPlansForProfessional: jest.fn(async () => [{ name: "Monthly cut", normalCents: 5000, planId: "pl1", priceCents: 4000, professionalServiceId: "ps1", serviceName: "Haircut", weeks: 4 }]),
}));
jest.mock("../../src/features/availability/query", () => ({
  getAvailableSlotsQueryOptions: (_supabase: unknown, input: { localDate: string; professionalId: string }) => ({
    queryFn: async () => [{ endsAt: `${input.localDate}T12:30:00Z`, localDate: input.localDate, localTime: "09:00", startsAt: `${input.localDate}T12:00:00Z` }],
    queryKey: ["available-slots", input.professionalId, input.localDate],
  }),
}));

jest.mock("../../src/features/availability/steps", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable, View } = jest.requireActual("react-native");

  return {
    TimeStep: ({ onContinue, onSelect, staff }: { onContinue: () => void; onSelect: (value: string, override?: boolean) => void; staff?: boolean }) =>
      createElement(View, { testID: staff ? "time-staff" : "time-customer" },
        createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z", false); onContinue(); }, testID: "pick-free" }),
        createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:30:00Z", true); onContinue(); }, testID: "pick-confirmed" })),
  };
});
jest.mock("../../src/features/recurrence/requests-api", () => ({ createRecurrenceForCustomer: jest.fn() }));

import OwnerBookTypeScreen from "../../app/(owner)/book-type";
import OwnerRecurrenceManualScreen from "../../app/(owner)/recurrence-manual";
import { createRecurrenceForCustomer } from "../../src/features/recurrence/requests-api";
import i18n from "../../src/i18n";
import { BookingConfirmationError } from "../../src/lib/errors/domain-errors";
import { Host, open, startApp } from "./book-type-harness";

const show = async () => {
  startApp("(owner)", { "/agenda": () => null, "/book-type": OwnerBookTypeScreen, "/recurrence-manual": OwnerRecurrenceManualScreen }, "/agenda");
  const view = await render(React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(Host))));

  await act(async () => open("/book-type"));
  await fireEvent.press(view.getByTestId("booking-type-plan"));
  await fireEvent.press(await view.findByText("Ana Customer"));
  await fireEvent.press(await view.findByTestId("offer-pl1"));
  await fireEvent.press(await view.findByTestId("offer-professional-p1"));

  return view;
};

describe("OWNER > Agendar > O que agendar? > Plano: a time that is not free", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(createRecurrenceForCustomer).mockResolvedValue(undefined as never);
  });

  it("every weekday can be picked, even one the professional does not work", async () => {
    const view = await show();

    for (const day of [1, 2, 3, 4, 5, 6, 7]) expect(view.getByTestId(`weekday-${day}`).props.accessibilityState?.disabled).not.toBe(true);
  });

  it("the plan is created without the flag for a free first time, and with it for a confirmed one", async () => {
    for (const [pick, expected] of [["pick-free", false], ["pick-confirmed", true]] as const) {
      const view = await show();

      await fireEvent.press(await view.findByTestId("weekday-1"));
      await fireEvent.press(await view.findByTestId(pick));
      await fireEvent.press(view.getByTestId("manual-recurrence-save"));
      await waitFor(() => expect(createRecurrenceForCustomer).toHaveBeenLastCalledWith({}, expect.objectContaining({ override: expected })));
      await view.unmount();
    }
  });

  it("when the first time was taken meanwhile, it asks and creates once confirmed", async () => {
    jest.mocked(createRecurrenceForCustomer).mockRejectedValueOnce(new BookingConfirmationError(["outside_hours"])).mockResolvedValue(undefined as never);
    const view = await show();

    await fireEvent.press(await view.findByTestId("weekday-1"));
    await fireEvent.press(await view.findByTestId("pick-free"));
    await fireEvent.press(view.getByTestId("manual-recurrence-save"));
    expect(await view.findByText("Fora do horário de atendimento. Agendar mesmo assim?")).toBeTruthy();
    await fireEvent.press(view.getByTestId("override-confirm"));
    await waitFor(() => expect(createRecurrenceForCustomer).toHaveBeenLastCalledWith({}, expect.objectContaining({ override: true })));
  });
});
