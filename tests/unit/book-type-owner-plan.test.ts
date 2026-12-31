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

import OwnerBookTypeScreen from "../../app/(owner)/book-type";
import OwnerRecurrenceManualScreen from "../../app/(owner)/recurrence-manual";
import i18n from "../../src/i18n";
import { Host, open, startApp } from "./book-type-harness";
import { hardwareBack } from "./hardware-back";

const back = hardwareBack();
type View = Awaited<ReturnType<typeof render>>;
const label = (view: View) => view.getByTestId("step-label").props.children as string;
// Steps load their data: wait for the one expected instead of reading it at once.
const atStep = (view: View, step: string) => waitFor(() => expect(label(view)).toContain(step));
const ways = { android: () => act(async () => void back.press()), arrow: (view: View) => fireEvent.press(view.getByLabelText("Voltar")) };

describe.each(Object.keys(ways) as Array<keyof typeof ways>)("OWNER > Agendar > O que agendar? > Plano, Back by the %s", (way) => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    back.install();
    startApp("(owner)", { "/agenda": () => null, "/book-type": OwnerBookTypeScreen, "/recurrence-manual": OwnerRecurrenceManualScreen }, "/agenda");
  });

  it("goes exactly one step back from every step, and only the first step returns to the type step", async () => {
    const view = await render(React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(Host))));
    const press = () => (way === "arrow" ? ways.arrow(view) : ways.android());

    await act(async () => open("/book-type"));
    await fireEvent.press(view.getByTestId("booking-type-plan"));

    await waitFor(() => expect(view.getByTestId("manual-customer-search")).toBeTruthy());
    // The professional step is counted once the professionals have loaded.
    await atStep(view, "Passo 1 de 7 · Cliente");
    await fireEvent.press(await view.findByText("Ana Customer"));
    await waitFor(() => expect(view.getByTestId("offer-pl1")).toBeTruthy());
    await atStep(view, "Passo 2 de 7 · Plano");
    await fireEvent.press(await view.findByTestId("offer-pl1"));
    await atStep(view, "Passo 3 de 7 · Profissional");
    await fireEvent.press(await view.findByTestId("offer-professional-p1"));
    await atStep(view, "Passo 4 de 7 · Dia");
    await waitFor(() => expect(view.getByTestId("weekday-1")).toBeTruthy());
    await fireEvent.press(await view.findByTestId("weekday-1"));
    await atStep(view, "Passo 5 de 7 · Horário");
    await fireEvent.press(await view.findByText("09:00"));
    await fireEvent.press(view.getByTestId("manual-continue"));
    await atStep(view, "Passo 6 de 7 · Revisão");

    for (const expected of ["Passo 5 de 7 · Horário", "Passo 4 de 7 · Dia", "Passo 3 de 7 · Profissional", "Passo 2 de 7 · Plano", "Passo 1 de 7 · Cliente"]) {
      await press();
      await atStep(view, expected);
    }

    await press();
    expect(view.getByTestId("booking-type-plan")).toBeTruthy();
    expect(view.queryByTestId("manual-customer-search")).toBeNull();
  });

  it("Novo cliente: Back closes only the form, and the saved customer comes back selected", async () => {
    const view = await render(React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(Host))));
    const press = () => (way === "arrow" ? ways.arrow(view) : ways.android());

    await act(async () => open("/book-type"));
    await fireEvent.press(view.getByTestId("booking-type-plan"));
    await fireEvent.press(await view.findByTestId("manual-new-customer"));
    expect(view.getByTestId("manual-new-customer-name")).toBeTruthy();

    await press();
    expect(view.queryByTestId("manual-new-customer-name")).toBeNull();
    expect(view.getByTestId("manual-customer-search")).toBeTruthy();
    expect(view.queryByTestId("booking-type-plan")).toBeNull();

    await fireEvent.press(view.getByTestId("manual-new-customer"));
    await fireEvent.changeText(view.getByTestId("manual-new-customer-name"), "Nova Pessoa");
    await fireEvent.press(view.getByTestId("manual-new-customer-customer-continue"));
    await atStep(view, "Passo 2 de 7 · Plano");

    await fireEvent.press(await view.findByTestId("offer-pl1"));
    await fireEvent.press(await view.findByTestId("offer-professional-p1"));
    await fireEvent.press(await view.findByTestId("weekday-1"));
    await fireEvent.press(await view.findByText("09:00"));
    await fireEvent.press(view.getByTestId("manual-continue"));
    await atStep(view, "Passo 6 de 7 · Revisão");
    expect(view.getByText("Nova Pessoa")).toBeTruthy();
  });
});
