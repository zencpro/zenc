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
    { active: true, durationMinutes: 20, id: "s2", name: "Beard", priceCents: 2500, priceOnRequest: false },
  ]),
}));
// The calendar and the times are covered elsewhere: stubs that continue, and pick a fixed time.
jest.mock("../../src/features/availability/steps", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable } = jest.requireActual("react-native");

  return {
    DateStep: ({ onContinue }: { onContinue: () => void }) => createElement(Pressable, { onPress: onContinue, testID: "stub-date" }),
    TimeStep: ({ onContinue, onSelect }: { onContinue: () => void; onSelect: (value: string) => void }) =>
      createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z"); onContinue(); }, testID: "stub-time" }),
  };
});

import OwnerAppointmentFormScreen from "../../app/(owner)/appointment-form";
import OwnerBookTypeScreen from "../../app/(owner)/book-type";
import i18n from "../../src/i18n";
import { Host, open, startApp } from "./book-type-harness";
import { hardwareBack } from "./hardware-back";

const back = hardwareBack();
const client = () => new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
const Agenda = () => null;

type View = Awaited<ReturnType<typeof render>>;
const label = (view: View) => view.getByTestId("step-label").props.children as string;
// Steps load their data: wait for the one expected instead of reading it at once.
const atStep = (view: View, step: string) => waitFor(() => expect(label(view)).toContain(step));

// Back, the two ways the user has: the arrow on the screen and Android's button/gesture.
const ways = {
  arrow: (view: View) => fireEvent.press(view.getByLabelText("Voltar")),
  android: () => act(async () => void back.press()),
};

describe.each(Object.keys(ways) as Array<keyof typeof ways>)("OWNER > Agendar > O que agendar? > Serviço comum, Back by the %s", (way) => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    back.install();
    startApp("(owner)", { "/agenda": Agenda, "/appointment-form": OwnerAppointmentFormScreen, "/book-type": OwnerBookTypeScreen }, "/agenda");
  });

  it("goes exactly one step back from every step, and only the first step returns to the type step", async () => {
    const view = await render(React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client: client() }, React.createElement(Host))));
    const press = () => (way === "arrow" ? ways.arrow(view) : ways.android());

    // The owner taps "Agendar" on the agenda: the type step is the screen in front.
    await act(async () => open("/book-type"));
    await fireEvent.press(view.getByTestId("booking-type-service"));

    await waitFor(() => expect(view.getByTestId("owner-customer-search")).toBeTruthy());
    // The category step is counted once the categories have loaded.
    await atStep(view, "Passo 1 de 7 · Cliente");

    // The new-customer form is part of step 1: Back closes only it.
    await fireEvent.press(view.getByTestId("owner-new-customer"));
    expect(view.queryByTestId("owner-customer-search")).toBeNull();
    await press();
    expect(view.getByTestId("owner-customer-search")).toBeTruthy();
    await atStep(view, "Passo 1 de 7 · Cliente");

    await fireEvent.press(await view.findByText("Ana Customer"));
    await waitFor(() => expect(view.getByTestId("category-card-c1")).toBeTruthy());
    await atStep(view, "Passo 2 de 7 · Categoria");
    await fireEvent.press(await view.findByTestId("category-card-c1"));
    await atStep(view, "Passo 3 de 7 · Serviço");
    await fireEvent.press(await view.findByTestId("option-s1"));
    await atStep(view, "Passo 4 de 7 · Profissional");
    await fireEvent.press(await view.findByText("Bruno"));
    await atStep(view, "Passo 5 de 7 · Data");
    await fireEvent.press(view.getByTestId("stub-date"));
    await atStep(view, "Passo 6 de 7 · Horário");
    await fireEvent.press(view.getByTestId("stub-time"));
    await atStep(view, "Passo 7 de 7 · Revisão");

    // Back, one step at a time, down to the first step.
    for (const expected of ["Passo 6 de 7 · Horário", "Passo 5 de 7 · Data", "Passo 4 de 7 · Profissional", "Passo 3 de 7 · Serviço", "Passo 2 de 7 · Categoria", "Passo 1 de 7 · Cliente"]) {
      await press();
      await atStep(view, expected);
    }
    // The category cards were shown again (the list of the category closed first), and the type step is still behind.
    expect(view.getByTestId("owner-customer-search")).toBeTruthy();

    // Only the first step returns to "O que agendar?".
    await press();
    expect(view.getByTestId("booking-type-service")).toBeTruthy();
    expect(view.queryByTestId("owner-customer-search")).toBeNull();
  });
});
