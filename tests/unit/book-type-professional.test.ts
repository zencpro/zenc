import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

// The customer step's own search (features/customers/staff-api); its states are tested in staff-customer-field.
jest.mock("../../src/features/customers/staff-api", () => ({ lookupContact: async () => ({ status: "none" }), previewRecord: async () => ({ accountName: null, limited: false }), searchShopCustomers: async () => [{ email: null, fullName: "Ana Souza", hasAccount: true, id: "c1", phone: null }] }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock("expo-router", () => require("./book-type-router").routerMock);
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { userId: "u1" }, supabase: {} }) }));
jest.mock("../../src/features/professionals/api", () => ({
  getMyProfessionalProfile: jest.fn().mockResolvedValue({ id: "pro1", name: "Pro", shopId: "shop-1" }),
  listMyProfessionalServices: jest.fn().mockResolvedValue([
    { active: true, durationMinutes: 30, priceCents: 4000, professionalServiceId: "ps1", serviceId: "s1", serviceName: "Haircut" },
    { active: true, durationMinutes: 30, priceCents: 3000, professionalServiceId: "ps2", serviceId: "s2", serviceName: "Beard" },
  ]),
}));
jest.mock("../../src/features/services/categories", () => ({
  listServiceCategories: jest.fn().mockResolvedValue([
    { id: "c1", name: "Hair", position: 1, serviceIds: ["s1"] },
    { id: "c2", name: "Face", position: 2, serviceIds: ["s2"] },
  ]),
}));
jest.mock("../../src/features/appointments/professional-booking", () => ({
  bookAsProfessional: jest.fn(),
  professionalFindOrCreateCustomer: jest.fn().mockResolvedValue({ fullName: "Nova Pessoa", id: "c9n" }),
  searchMyCustomers: jest.fn().mockResolvedValue([{ email: null, fullName: "Ana Souza", hasAccount: false, id: "c1", phone: null }]),
}));
jest.mock("../../src/features/customers/api", () => ({ findCustomersByName: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/clients/api", () => ({ getMyClient: jest.fn().mockResolvedValue({ customer: { email: null, fullName: "Bia Client", hasAccount: false, id: "c9", phone: null }, stats: { favoriteService: null } }) }));
jest.mock("../../src/features/shops/my-shop", () => ({
  useMyShop: () => ({ data: { shopId: "shop-1" }, error: null, isLoading: false }),
  useMyWorkPlace: () => ({ data: { shopId: "shop-1" }, error: null, isLoading: false }),
}));
jest.mock("../../src/features/packages/api", () => ({
  listActivePackages: jest.fn().mockResolvedValue([{ active: true, description: null, id: "pk1", items: [{ priceCents: 5000, quantity: 1, serviceId: "s1", serviceName: "Haircut" }], name: "Noiva", normalCents: 5000, priceCents: 4000, validityDays: null }]),
  sellPackage: jest.fn(),
}));
jest.mock("../../src/features/packages/use-my-booking-choices", () => ({
  useMyBookingChoices: () => ({ choices: [{ durationMinutes: 30, professionalId: "pro1", professionalName: "Pro", professionalServiceId: "ps1", serviceId: "s1", serviceName: "Haircut" }], error: null, isLoading: false }),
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

import ProfessionalBookScreen from "../../app/(professional)/professional-book";
import ProfessionalBookTypeScreen from "../../app/(professional)/professional-book-type";
import ProfessionalRecurrenceManualScreen from "../../app/(professional)/professional-recurrence-manual";
import ProfessionalPackageSellScreen from "../../app/(professional)/professional-package-sell";
import i18n from "../../src/i18n";
import { Host, open, startApp, where } from "./book-type-harness";
import { hardwareBack } from "./hardware-back";

const back = hardwareBack();
type View = Awaited<ReturnType<typeof render>>;
const label = (view: View) => view.getByTestId("step-label").props.children as string;
// Steps load their data: wait for the one expected instead of reading it at once.
const atStep = (view: View, step: string) => waitFor(() => expect(label(view)).toContain(step));
const ways = { android: () => act(async () => void back.press()), arrow: (view: View) => fireEvent.press(view.getByLabelText("Voltar")) };
const slot = { localDate: "2099-12-10", localTime: "10:00", startsAt: "2099-12-10T13:00:00Z" };

async function show(way: keyof typeof ways, type: "package" | "plan" | "service", params: Record<string, string> = {}) {
  startApp("(professional)", { "/my-agenda": () => null, "/professional-book": ProfessionalBookScreen, "/professional-book-type": ProfessionalBookTypeScreen, "/professional-package-sell": ProfessionalPackageSellScreen, "/professional-recurrence-manual": ProfessionalRecurrenceManualScreen }, "/my-agenda");
  const view = await render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(Host)));

  // "Agendar" on the agenda (or a tapped free slot, which passes the slot on) opens the type step; the option opens the flow.
  await act(async () => open({ params, pathname: "/professional-book-type" }));
  await fireEvent.press(view.getByTestId(`booking-type-${type}`));

  return { press: () => (way === "arrow" ? ways.arrow(view) : ways.android()), view };
}

describe.each(Object.keys(ways) as Array<keyof typeof ways>)("PROFESSIONAL > Agendar > O que agendar?, Back by the %s", (way) => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    back.install();
  });

  it("Serviço comum: one step back from every step; only the first step returns to the type step", async () => {
    const { press, view } = await show(way, "service");

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await atStep(view, "Passo 1 de 6 · Cliente");
    await fireEvent.press(await view.findByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("category-card-c1")).toBeTruthy());
    await atStep(view, "Passo 2 de 6 · Categoria");
    await fireEvent.press(await view.findByTestId("category-card-c1"));
    await atStep(view, "Passo 3 de 6 · Serviço");
    await fireEvent.press(await view.findByTestId("option-ps1"));
    await atStep(view, "Passo 4 de 6 · Data");
    await fireEvent.press(view.getByTestId("stub-date"));
    await atStep(view, "Passo 5 de 6 · Horário");
    await fireEvent.press(view.getByTestId("stub-time"));
    await atStep(view, "Passo 6 de 6 · Revisão");

    for (const expected of ["Passo 5 de 6 · Horário", "Passo 4 de 6 · Data", "Passo 3 de 6 · Serviço", "Passo 2 de 6 · Categoria", "Passo 1 de 6 · Cliente"]) {
      await press();
      await atStep(view, expected);
    }

    await press();
    expect(view.getByTestId("booking-type-service")).toBeTruthy();
    expect(view.queryByTestId("option-c1")).toBeNull();
  });

  it("Serviço comum from a tapped free slot: date and time are skipped, and Back still goes one step at a time", async () => {
    const { press, view } = await show(way, "service", slot);

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await atStep(view, "Passo 1 de 4 · Cliente");
    await fireEvent.press(await view.findByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("category-card-c1")).toBeTruthy());
    await fireEvent.press(await view.findByTestId("category-card-c1"));
    await atStep(view, "Passo 3 de 4 · Serviço");
    await fireEvent.press(await view.findByTestId("option-ps1"));
    await atStep(view, "Passo 4 de 4 · Revisão");

    for (const expected of ["Passo 3 de 4 · Serviço", "Passo 2 de 4 · Categoria", "Passo 1 de 4 · Cliente"]) {
      await press();
      await atStep(view, expected);
    }

    await press();
    expect(view.getByTestId("booking-type-service")).toBeTruthy();
  });

  it("Pacote (sell): one step back from every step; only the first step returns to the type step", async () => {
    const { press, view } = await show(way, "package");

    await waitFor(() => expect(view.getByTestId("sell-customer-search")).toBeTruthy());
    await atStep(view, "Passo 1 de 7 · Cliente");
    await fireEvent.press(await view.findByText("Ana Souza"));
    await waitFor(() => expect(view.getByTestId("sell-package-list")).toBeTruthy());
    await atStep(view, "Passo 2 de 7 · Pacote");
    await fireEvent.press(await view.findByText(/Noiva/));
    await atStep(view, "Passo 3 de 7 · Serviço");
    await fireEvent.press(await view.findByText("Haircut"));
    await atStep(view, "Passo 4 de 7 · Profissional");
    await fireEvent.press(await view.findByText("Pro"));
    await atStep(view, "Passo 5 de 7 · Data");
    await fireEvent.press(view.getByTestId("stub-date"));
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

  it("Serviço comum, Novo cliente: Back closes only the form, and the saved customer comes back selected", async () => {
    const { press, view } = await show(way, "service");

    await fireEvent.press(await view.findByTestId("professional-book-new-customer"));
    expect(view.getByTestId("professional-book-name")).toBeTruthy();

    await press();
    expect(view.queryByTestId("professional-book-name")).toBeNull();
    expect(view.getByTestId("professional-book-search")).toBeTruthy();
    expect(view.queryByTestId("booking-type-service")).toBeNull();

    await fireEvent.press(view.getByTestId("professional-book-new-customer"));
    await fireEvent.changeText(view.getByTestId("professional-book-name"), "Nova Pessoa");
    await fireEvent.press(view.getByTestId("professional-book-customer-continue"));
    await atStep(view, "Passo 2 de 6 · Categoria");
    await fireEvent.press(await view.findByTestId("category-card-c1"));
    await fireEvent.press(await view.findByTestId("option-ps1"));
    await fireEvent.press(await view.findByTestId("stub-date"));
    await fireEvent.press(await view.findByTestId("stub-time"));
    await atStep(view, "Passo 6 de 6 · Revisão");
    expect(view.getByText("Nova Pessoa")).toBeTruthy();
  });

  it("Pacote, Novo cliente: Back closes only the form, and the saved customer comes back selected", async () => {
    const { press, view } = await show(way, "package");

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
    await fireEvent.press(await view.findByText("Pro"));
    await fireEvent.press(await view.findByTestId("stub-date"));
    await fireEvent.press(await view.findByTestId("stub-time"));
    await atStep(view, "Passo 7 de 7 · Revisão");
    expect(view.getByText("Nova Pessoa")).toBeTruthy();
  });

  it("Plano: opens the professional's manual plan flow, and its first step returns to the type step with the tapped slot", async () => {
    const { press, view } = await show(way, "plan", slot);

    await waitFor(() => expect(view.getByTestId("manual-customer-search")).toBeTruthy());
    // A route of its own: nothing is pushed into the Perfil tab's stack (that left the tab stuck on the plan flow).
    expect(where().pathname).toBe("/professional-recurrence-manual");
    expect(where().pathname.startsWith("/my-profile")).toBe(false);
    await press();
    expect(view.getByTestId("booking-type-plan")).toBeTruthy();
    expect(where().pathname).toBe("/professional-book-type");
    expect(where().params).toMatchObject(slot);
  });
});
