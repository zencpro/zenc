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
jest.mock("../../src/features/customers/api", () => ({
  findCustomersByName: jest.fn().mockResolvedValue([]),
  listOwnerCustomers: jest.fn().mockResolvedValue([{ active: true, email: null, fullName: "Ana Customer", id: "c1" }]),
  ownerFindOrCreateCustomer: jest.fn().mockResolvedValue({ fullName: "Nova Pessoa", id: "c2" }),
}));
jest.mock("../../src/features/packages/api", () => ({
  listPackages: jest.fn().mockResolvedValue([{ active: true, description: null, id: "pk1", items: [{ priceCents: 5000, quantity: 1, serviceId: "s1", serviceName: "Haircut" }], name: "Noiva", normalCents: 5000, priceCents: 4000, validityDays: null }]),
  sellPackage: jest.fn(),
}));
jest.mock("../../src/features/packages/use-booking-choices", () => ({
  useOwnerBookingChoices: () => ({ choices: [{ durationMinutes: 30, professionalId: "p1", professionalName: "Bruno", professionalServiceId: "ps1", serviceId: "s1", serviceName: "Haircut" }], error: null, isLoading: false }),
}));
jest.mock("../../src/features/availability/steps", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable } = jest.requireActual("react-native");

  return {
    DateStep: ({ onContinue }: { onContinue: () => void }) => createElement(Pressable, { onPress: onContinue, testID: "stub-date" }),
    TimeStep: ({ onContinue, onSelect }: { onContinue: () => void; onSelect: (value: string) => void }) =>
      createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z"); onContinue(); }, testID: "stub-time" }),
  };
});

import OwnerBookTypeScreen from "../../app/(owner)/book-type";
import OwnerPackageSellScreen from "../../app/(owner)/package-sell";
import i18n from "../../src/i18n";
import { Host, open, startApp } from "./book-type-harness";
import { hardwareBack } from "./hardware-back";

const back = hardwareBack();
type View = Awaited<ReturnType<typeof render>>;
const label = (view: View) => view.getByTestId("step-label").props.children as string;
// Steps load their data: wait for the one expected instead of reading it at once.
const atStep = (view: View, step: string) => waitFor(() => expect(label(view)).toContain(step));
const ways = { android: () => act(async () => void back.press()), arrow: (view: View) => fireEvent.press(view.getByLabelText("Voltar")) };

describe.each(Object.keys(ways) as Array<keyof typeof ways>)("OWNER > Agendar > O que agendar? > Pacote (sell), Back by the %s", (way) => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    back.install();
    startApp("(owner)", { "/agenda": () => null, "/book-type": OwnerBookTypeScreen, "/package-sell": OwnerPackageSellScreen }, "/agenda");
  });

  it("goes exactly one step back from every step, and only the first step returns to the type step", async () => {
    const view = await render(React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(Host))));
    const press = () => (way === "arrow" ? ways.arrow(view) : ways.android());

    await act(async () => open("/book-type"));
    await fireEvent.press(view.getByTestId("booking-type-package"));

    await waitFor(() => expect(view.getByTestId("sell-customer-search")).toBeTruthy());
    await atStep(view, "Passo 1 de 7 · Cliente");
    await fireEvent.press(await view.findByText("Ana Customer"));
    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
    await atStep(view, "Passo 2 de 7 · Pacote");
    await fireEvent.press(await view.findByText(/Noiva/));
    await atStep(view, "Passo 3 de 7 · Serviço");
    await fireEvent.press(await view.findByText("Haircut"));
    await atStep(view, "Passo 4 de 7 · Profissional");
    await fireEvent.press(await view.findByText("Bruno"));
    await atStep(view, "Passo 5 de 7 · Data");
    await fireEvent.press(view.getByTestId("stub-date"));
    await atStep(view, "Passo 6 de 7 · Horário");
    await fireEvent.press(view.getByTestId("stub-time"));
    await atStep(view, "Passo 7 de 7 · Revisão");

    for (const expected of ["Passo 6 de 7 · Horário", "Passo 5 de 7 · Data", "Passo 4 de 7 · Profissional", "Passo 3 de 7 · Serviço", "Passo 2 de 7 · Pacote", "Passo 1 de 7 · Cliente"]) {
      await press();
      await atStep(view, expected);
    }

    await press();
    expect(view.getByTestId("booking-type-package")).toBeTruthy();
    expect(view.queryByTestId("sell-customer-search")).toBeNull();
  });

  it("Novo cliente: Back closes only the form, and the saved customer comes back selected", async () => {
    const view = await render(React.createElement(GestureHandlerRootView, null, React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(Host))));
    const press = () => (way === "arrow" ? ways.arrow(view) : ways.android());

    await act(async () => open("/book-type"));
    await fireEvent.press(view.getByTestId("booking-type-package"));
    await fireEvent.press(await view.findByTestId("sell-new-customer"));
    expect(view.getByTestId("sell-new-customer-name")).toBeTruthy();

    await press();
    expect(view.queryByTestId("sell-new-customer-name")).toBeNull();
    expect(view.getByTestId("sell-customer-search")).toBeTruthy();
    expect(view.queryByTestId("booking-type-package")).toBeNull();

    await fireEvent.press(view.getByTestId("sell-new-customer"));
    await fireEvent.changeText(view.getByTestId("sell-new-customer-name"), "Nova Pessoa");
    await fireEvent.press(view.getByTestId("sell-new-customer-customer-continue"));
    await atStep(view, "Passo 2 de 7 · Pacote");

    await fireEvent.press(await view.findByText(/Noiva/));
    await fireEvent.press(await view.findByText("Haircut"));
    await fireEvent.press(await view.findByText("Bruno"));
    await fireEvent.press(await view.findByTestId("stub-date"));
    await fireEvent.press(await view.findByTestId("stub-time"));
    await atStep(view, "Passo 7 de 7 · Revisão");
    expect(view.getByText("Nova Pessoa")).toBeTruthy();
  });
});
