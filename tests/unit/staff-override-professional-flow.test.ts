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
    { active: true, durationMinutes: 60, priceCents: null, professionalServiceId: "ps3", serviceId: "s3", serviceName: "Braids" },
  ]),
}));
jest.mock("../../src/features/services/categories", () => ({
  listServiceCategories: jest.fn().mockResolvedValue([
    { id: "c1", name: "Hair", position: 1, serviceIds: ["s1"] },
    { id: "c2", name: "Face", position: 2, serviceIds: ["s2", "s3"] },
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
  const { Pressable, View } = jest.requireActual("react-native");

  return {
    DateStep: ({ onContinue }: { onContinue: () => void }) => createElement(Pressable, { onPress: onContinue, testID: "stub-date" }),
    TimeStep: ({ onContinue, onSelect }: { onContinue: () => void; onSelect: (value: string, override?: boolean) => void }) =>
      createElement(View, null,
        createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z", false); onContinue(); }, testID: "pick-free" }),
        createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:30:00Z", true); onContinue(); }, testID: "pick-confirmed" })),
  };
});

jest.mock("../../src/features/packages/api", () => ({
  listActivePackages: jest.fn().mockResolvedValue([{ active: true, description: null, id: "pk1", items: [{ priceCents: 5000, quantity: 1, serviceId: "s1", serviceName: "Haircut" }], name: "Noiva", normalCents: 5000, priceCents: 4000, validityDays: null }]),
  sellPackage: jest.fn().mockResolvedValue({ id: "sold1" }),
}));

import ProfessionalBookScreen from "../../app/(professional)/professional-book";
import ProfessionalBookTypeScreen from "../../app/(professional)/professional-book-type";
import ProfessionalPackageSellScreen from "../../app/(professional)/professional-package-sell";
import { bookAsProfessional } from "../../src/features/appointments/professional-booking";
import { sellPackage } from "../../src/features/packages/api";
import i18n from "../../src/i18n";
import { BookingConfirmationError } from "../../src/lib/errors/domain-errors";
import { Host, open, startApp } from "./book-type-harness";

const show = async (type: "package" | "service") => {
  startApp("(professional)", { "/my-agenda": () => null, "/professional-book": ProfessionalBookScreen, "/professional-book-type": ProfessionalBookTypeScreen, "/professional-package-sell": ProfessionalPackageSellScreen }, "/my-agenda");
  const view = await render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(Host)));

  await act(async () => open("/professional-book-type"));
  await fireEvent.press(view.getByTestId(`booking-type-${type}`));

  return view;
};

describe("PROFESSIONAL > Agendar > O que agendar?: a time that is not free", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(bookAsProfessional).mockResolvedValue({} as never);
  });

  it("Serviço comum: a confirmed time is booked with the override, a free one without", async () => {
    for (const [pick, expected] of [["pick-confirmed", true], ["pick-free", false]] as const) {
      const view = await show("service");

      await fireEvent.press(await view.findByTestId("option-c1"));
      await fireEvent.press(await view.findByTestId("category-card-c1"));
      await fireEvent.press(await view.findByTestId("option-ps1"));
      await fireEvent.press(await view.findByTestId("stub-date"));
      await fireEvent.press(await view.findByTestId(pick));
      await fireEvent.press(await view.findByTestId("professional-book-confirm"));
      await waitFor(() => expect(bookAsProfessional).toHaveBeenLastCalledWith({}, expect.objectContaining({ override: expected })));
      await view.unmount();
    }
  });

  it("Serviço comum a combinar: a confirmation of the time does not cover a longer duration; the server asks again, and the same duration keeps it", async () => {
    for (const [minutes, expected] of [["360", false], ["60", true]] as const) {
      const view = await show("service");

      await fireEvent.press(await view.findByTestId("option-c1"));
      await fireEvent.press(await view.findByTestId("category-card-c2"));
      await fireEvent.press(await view.findByTestId("option-ps3"));
      await fireEvent.press(await view.findByTestId("stub-date"));
      await fireEvent.press(await view.findByTestId("pick-confirmed"));
      await fireEvent.changeText(await view.findByTestId("professional-book-price"), "800");
      await fireEvent.changeText(view.getByTestId("professional-book-duration"), minutes);
      await fireEvent.press(view.getByTestId("professional-book-confirm"));
      await waitFor(() => expect(bookAsProfessional).toHaveBeenLastCalledWith({}, expect.objectContaining({ override: expected })));
      await view.unmount();
    }
  });

  it("Serviço comum: when the time was taken meanwhile, it asks and books once confirmed", async () => {
    jest.mocked(bookAsProfessional).mockRejectedValueOnce(new BookingConfirmationError(["occupied", "outside_hours"])).mockResolvedValue({} as never);
    const view = await show("service");

    await fireEvent.press(await view.findByTestId("option-c1"));
    await fireEvent.press(await view.findByTestId("category-card-c1"));
    await fireEvent.press(await view.findByTestId("option-ps1"));
    await fireEvent.press(await view.findByTestId("stub-date"));
    await fireEvent.press(await view.findByTestId("pick-free"));
    await fireEvent.press(await view.findByTestId("professional-book-confirm"));
    expect(await view.findByText("Este horário já tem um agendamento e fica fora do horário de atendimento. Agendar mesmo assim?")).toBeTruthy();
    await fireEvent.press(view.getByTestId("override-confirm"));
    await waitFor(() => expect(bookAsProfessional).toHaveBeenLastCalledWith({}, expect.objectContaining({ override: true })));
  });

  it("Pacote: the sale carries the override of a confirmed time", async () => {
    const view = await show("package");

    await fireEvent.press(await view.findByText("Ana Souza"));
    await fireEvent.press(await view.findByText(/Noiva/));
    await fireEvent.press(await view.findByText("Haircut"));
    await fireEvent.press(await view.findByText("Pro"));
    await fireEvent.press(await view.findByTestId("stub-date"));
    await fireEvent.press(await view.findByTestId("pick-confirmed"));
    await fireEvent.press(await view.findByTestId("package-sell-confirm"));
    await waitFor(() => expect(sellPackage).toHaveBeenCalledWith({}, expect.objectContaining({ override: true })));
  });

  it("Pacote: when the time was taken meanwhile, it asks and sells once confirmed", async () => {
    jest.mocked(sellPackage).mockRejectedValueOnce(new BookingConfirmationError(["occupied"])).mockResolvedValue({ id: "sold1" } as never);
    const view = await show("package");

    await fireEvent.press(await view.findByText("Ana Souza"));
    await fireEvent.press(await view.findByText(/Noiva/));
    await fireEvent.press(await view.findByText("Haircut"));
    await fireEvent.press(await view.findByText("Pro"));
    await fireEvent.press(await view.findByTestId("stub-date"));
    await fireEvent.press(await view.findByTestId("pick-free"));
    await fireEvent.press(await view.findByTestId("package-sell-confirm"));
    expect(await view.findByText("Este horário já tem um agendamento. Agendar mesmo assim?")).toBeTruthy();
    await fireEvent.press(view.getByTestId("override-confirm"));
    await waitFor(() => expect(sellPackage).toHaveBeenLastCalledWith({}, expect.objectContaining({ override: true })));
  });
});
