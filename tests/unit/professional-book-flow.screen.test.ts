import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import ProfessionalBookScreen from "../../app/(professional)/professional-book";
import { bookAsProfessional, professionalFindOrCreateCustomer } from "../../src/features/appointments/professional-booking";
import { getMyClient } from "../../src/features/clients/api";
import { findCustomersByName } from "../../src/features/customers/api";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";
import { hardwareBack } from "./hardware-back";
import { DomainError } from "../../src/lib/errors/domain-errors";

const back = hardwareBack();
const mockFocus: Array<() => void> = [];
const mockNavigate = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
const mockCategories = jest.fn().mockResolvedValue([]);
// The customer step's own search (features/customers/staff-api); its states are tested in staff-customer-field.
jest.mock("../../src/features/customers/staff-api", () => ({ lookupContact: async () => ({ status: "none" }), previewRecord: async () => ({ accountName: null, limited: false }), searchShopCustomers: async () => [{ email: null, fullName: "Ana Souza", hasAccount: true, id: "c1", phone: null }] }));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: (...args: unknown[]) => mockCategories(...args) }));

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]);
  },
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/professional-book",
  useRouter: () => ({ navigate: (...args: unknown[]) => mockNavigate(...args) }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { userId: "u1" }, supabase: {} }) }));
jest.mock("../../src/features/professionals/api", () => ({ getMyProfessionalProfile: jest.fn(), listMyProfessionalServices: jest.fn() }));
jest.mock("../../src/features/appointments/professional-booking", () => ({ bookAsProfessional: jest.fn(), professionalFindOrCreateCustomer: jest.fn().mockResolvedValue({ fullName: "Walk In", id: "c-new" }), searchMyCustomers: jest.fn().mockResolvedValue([{ email: null, fullName: "Ana Souza", hasAccount: false, id: "c1", phone: null }]) }));
jest.mock("../../src/features/clients/api", () => ({ getMyClient: jest.fn().mockResolvedValue({ customer: { email: null, fullName: "Bia Client", hasAccount: false, id: "c9", phone: null }, stats: { favoriteService: null } }) }));
jest.mock("../../src/features/customers/api", () => ({ findCustomersByName: jest.fn().mockResolvedValue([]) }));
// The calendar and the times are covered elsewhere: stubs that continue, and pick a fixed time.
jest.mock("../../src/features/availability/steps", () => ({
  DateStep: ({ onContinue }: { onContinue: () => void }) => jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: onContinue, testID: "stub-date" }),
  TimeStep: ({ onContinue, onSelect }: { onContinue: () => void; onSelect: (value: string) => void }) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z"); onContinue(); }, testID: "stub-time" }),
}));

const cut = { active: true, durationMinutes: 30, priceCents: 4000, professionalServiceId: "ps1", serviceId: "s1", serviceName: "Corte" };
const quote = { active: true, durationMinutes: 60, priceCents: null, professionalServiceId: "ps2", serviceId: "s2", serviceName: "Tranças" };

async function renderFlow() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(ProfessionalBookScreen)));
}

describe("the professional's stepped booking", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    back.install();
    mockFocus.length = 0;
    mockParams = {};
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ id: "pro1", name: "Pro" } as never);
    jest.mocked(listMyProfessionalServices).mockResolvedValue([cut, quote] as never);
    jest.mocked(bookAsProfessional).mockResolvedValue({} as never);
  });

  it("books an existing customer: customer > service > date > time > review", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    expect(view.getByTestId("option-ps2")).toHaveTextContent("Tranças · 60 min · A combinar");
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    expect(view.getByText("Ana Souza")).toBeTruthy();
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledTimes(1));
    expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ customer: { id: "c1" }, professionalServiceId: "ps1", startsAt: "2099-12-10T13:00:00Z" }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { booked: "1", date: "2099-12-10" }, pathname: "/my-agenda" }));
  });

  describe("with categories", () => {
    const braids = { id: "c2", name: "Tranças e penteados", position: 1, serviceIds: ["s2"] };
    const hair = { id: "c1", name: "Cabelo", position: 2, serviceIds: ["s1"] };
    beforeEach(() => {
      jest.mocked(getMyProfessionalProfile).mockResolvedValue({ id: "pro1", name: "Pro", shopId: "shop-1" } as never);
      mockCategories.mockResolvedValue([braids, hair]);
    });
    afterAll(() => mockCategories.mockResolvedValue([]));
    const label = (view: Awaited<ReturnType<typeof renderFlow>>) => view.getByTestId("step-label").props.children;
    async function toCards() {
      const view = await renderFlow();
      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("category-card-c1")).toBeTruthy());

      return view;
    }

    it("asks for the category first, then lists only its services", async () => {
      const view = await toCards();

      expect(mockCategories).toHaveBeenCalledWith({}, "shop-1");
      expect(view.getByTestId("category-card-c1")).toHaveTextContent("Cabelo · 1 serviço");
      expect(view.queryByTestId("option-ps1")).toBeNull();
      expect(label(view)).toContain("Passo 2 de 6");

      await fireEvent.press(view.getByTestId("category-card-c1"));
      expect(view.getByTestId("professional-book-services")).toHaveTextContent(/Corte/);
      expect(view.queryByTestId("option-ps2")).toBeNull();
      expect(label(view)).toContain("Passo 3 de 6");
    });

    it("goes back to the cards from the list, with the screen's Back, Android's and the step bar", async () => {
      const view = await toCards();

      await fireEvent.press(view.getByTestId("category-card-c1"));
      await fireEvent.press(view.getByLabelText("Voltar"));
      expect(view.getByTestId("category-card-c1")).toBeTruthy();

      await fireEvent.press(view.getByTestId("category-card-c1"));
      await act(async () => void back.press());
      expect(view.getByTestId("category-card-c1")).toBeTruthy();

      await fireEvent.press(view.getByTestId("category-card-c1"));
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByLabelText("Categoria"));
      await fireEvent.press(view.getByTestId("category-card-c2"));
      await fireEvent.press(view.getByLabelText("Voltar"));
      await fireEvent.press(view.getByTestId("category-card-all"));
      // The pick from "Cabelo" was not in "Tranças e penteados", so it is forgotten.
      expect(view.getByTestId("option-ps1").props.accessibilityState.checked).toBe(false);
    });

    it("starts at the cards for a preset client, and Back there leaves the flow", async () => {
      mockParams = { customerId: "c9" };
      const view = await renderFlow();

      await waitFor(() => expect(view.getByTestId("category-card-c1")).toBeTruthy());
      expect(label(view)).toContain("Passo 1 de 5");
      await fireEvent.press(view.getByLabelText("Voltar"));
      expect(mockBack).toHaveBeenCalled();
    });

    it("at a tapped slot counts only what fits there", async () => {
      mockParams = { customerId: "c9", localDate: "2099-12-10", localTime: "10:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:30:00Z" };
      const view = await renderFlow();

      await waitFor(() => expect(view.getByTestId("category-card-c1")).toBeTruthy());
      expect(view.queryByTestId("category-card-c2")).toBeNull();
      expect(view.queryByTestId("category-card-other")).toBeNull();
    });
  });

  it("books a new customer typed inline", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("professional-book-new-customer")).toBeTruthy());
    await fireEvent.press(view.getByTestId("professional-book-new-customer"));
    await fireEvent.changeText(view.getByTestId("professional-book-name"), "Walk In");
    await fireEvent.press(view.getByTestId("professional-book-customer-continue"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ customer: { id: "c-new" } })));
    expect(professionalFindOrCreateCustomer).toHaveBeenCalledWith({}, { email: "", name: "Walk In", phone: "" });
  });

  it("warns about a customer of the shop with the same name, and books the existing one when chosen", async () => {
    jest.mocked(findCustomersByName).mockResolvedValueOnce([{ fullName: "João da Silva", id: "c7", phone: null }]);
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("professional-book-new-customer")).toBeTruthy());
    await fireEvent.press(view.getByTestId("professional-book-new-customer"));
    await fireEvent.changeText(view.getByTestId("professional-book-name"), "joao da silva");
    await fireEvent.press(view.getByTestId("professional-book-customer-continue"));
    await fireEvent.press(await view.findByTestId("duplicate-use-c7"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ customer: { id: "c7" } })));
    expect(findCustomersByName).toHaveBeenCalledWith({}, "joao da silva");
  });

  it("asks for the agreed price of a price-on-request service before booking", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps2")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps2"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));

    expect(view.getByTestId("professional-book-confirm").props.accessibilityState?.disabled).toBe(true);
    await fireEvent.changeText(view.getByTestId("professional-book-price"), "15000");
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ agreedPriceCents: 15000, durationMinutes: null, professionalServiceId: "ps2" })));
  });

  it("books once even when Agendar is tapped twice", async () => {
    let finish: (value: never) => void = () => undefined;
    jest.mocked(bookAsProfessional).mockImplementation(() => new Promise((resolve) => { finish = resolve as never; }));
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await fireEvent.press(view.getByTestId("professional-book-confirm"));
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    expect(bookAsProfessional).toHaveBeenCalledTimes(1);
    await act(async () => { finish({} as never); });
  });

  it("a refused booking says why at the top and returns to the times", async () => {
    jest.mocked(bookAsProfessional).mockRejectedValue(new DomainError("SLOT_UNAVAILABLE", "taken"));
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await fireEvent.press(view.getByTestId("professional-book-confirm"));

    await waitFor(() => expect(view.getByTestId("professional-book-error")).toBeTruthy());
    expect(view.getByTestId("stub-time")).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("starts over when the screen is focused again", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await act(async () => { mockFocus.forEach((callback) => callback()); });

    await waitFor(() => expect(view.getByTestId("professional-book-new-customer")).toBeTruthy());
    expect(view.queryByTestId("option-ps1")).toBeNull();
  });

  it("Android's hardware Back pops one step like the on-screen Back, and only the first step lets it through", async () => {
    const view = await renderFlow();

    expect(back.press()).toBe(false);
    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-ps1"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    expect(view.getByTestId("professional-book-confirm")).toBeTruthy();

    await act(async () => { expect(back.press()).toBe(true); });
    expect(view.getByTestId("stub-time")).toBeTruthy();
    await act(async () => { expect(back.press()).toBe(true); });
    expect(view.getByTestId("stub-date")).toBeTruthy();
    await act(async () => { expect(back.press()).toBe(true); });
    expect(view.getByTestId("option-ps1")).toBeTruthy();
    await act(async () => { expect(back.press()).toBe(true); });
    await waitFor(() => expect(view.getByTestId("professional-book-new-customer")).toBeTruthy());
    expect(back.press()).toBe(false);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("goes back one step, and leaves from the first one", async () => {
    const view = await renderFlow();

    await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("option-c1"));
    await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("back"));
    await waitFor(() => expect(view.getByTestId("professional-book-new-customer")).toBeTruthy());
    await fireEvent.press(view.getByTestId("back"));
    expect(mockBack).toHaveBeenCalled();
  });

  describe("with presets", () => {
    const slot = { localDate: "2099-12-10", localTime: "10:00:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:45:00Z" };

    it("from a free slot: customer > service > review, only the services that fit, at the slot's time", async () => {
      mockParams = { ...slot, from: "type" };
      const view = await renderFlow();

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      // 30 min fits in the 45 free minutes, the 60 min one does not
      expect(view.queryByTestId("option-ps2")).toBeNull();
      await fireEvent.press(view.getByTestId("option-ps1"));
      expect(view.queryByTestId("stub-date")).toBeNull();
      expect(view.getByTestId("professional-book-summary")).toHaveTextContent(/10:00/);
      await fireEvent.press(view.getByTestId("professional-book-confirm"));

      await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ customer: { id: "c1" }, professionalServiceId: "ps1", startsAt: slot.startsAt })));
    });

    it("'Alterar data e hora' reopens date and time and lists every service again", async () => {
      mockParams = { ...slot, from: "type" };
      const view = await renderFlow();

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("professional-book-change-time"));
      await fireEvent.press(view.getByTestId("stub-date"));
      await fireEvent.press(view.getByTestId("stub-time"));
      await fireEvent.press(view.getByTestId("professional-book-confirm"));

      await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ startsAt: "2099-12-10T13:00:00Z", professionalServiceId: "ps1" })));
    });

    it("from a client: the customer step is skipped and the client is booked", async () => {
      mockParams = { customerId: "c9" };
      const view = await renderFlow();

      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      expect(view.queryByTestId("professional-book-name")).toBeNull();
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("stub-date"));
      await fireEvent.press(view.getByTestId("stub-time"));
      await waitFor(() => expect(view.getByText("Bia Client")).toBeTruthy());
      await fireEvent.press(view.getByTestId("professional-book-confirm"));

      await waitFor(() => expect(bookAsProfessional).toHaveBeenCalledWith({}, expect.objectContaining({ customer: { id: "c9" } })));
    });

    it("somebody who is not a client yet: the review shows the name handed over in memory, without asking for the record", async () => {
      mockParams = { customerId: "c8", from: "new-client" };
      jest.mocked(getMyClient).mockClear();
      const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { retry: false } } });
      client.setQueryData(["picked-customer-name", "c8"], "Joana Colega");
      const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(ProfessionalBookScreen)));

      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("stub-date"));
      await fireEvent.press(view.getByTestId("stub-time"));
      await waitFor(() => expect(view.getByText("Joana Colega")).toBeTruthy());
      expect(getMyClient).not.toHaveBeenCalled();
      client.clear();
    });

    it("remounts when from=new-client changes for the same customerId", async () => {
      mockParams = { customerId: "c8" };
      jest.mocked(getMyClient).mockRejectedValueOnce(new DomainError("CUSTOMER_UNAVAILABLE", "gone"));
      const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { retry: false } } });
      client.setQueryData(["picked-customer-name", "c8"], "Joana Colega");
      const tree = () => React.createElement(QueryClientProvider, { client }, React.createElement(ProfessionalBookScreen));
      const view = await render(tree());

      await waitFor(() => expect(view.getByTestId("professional-book-customer-not-found")).toBeTruthy());

      mockParams = { customerId: "c8", from: "new-client" };
      await view.rerender(tree());
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      client.clear();
    });

    it("a conflict on the tapped slot shows why and opens the date step", async () => {
      mockParams = { ...slot, from: "type" };
      jest.mocked(bookAsProfessional).mockRejectedValue(new DomainError("SLOT_UNAVAILABLE", "taken"));
      const view = await renderFlow();

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByTestId("option-ps1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-ps1"));
      await fireEvent.press(view.getByTestId("professional-book-confirm"));

      await waitFor(() => expect(view.getByTestId("professional-book-error")).toBeTruthy());
      expect(view.getByTestId("stub-date")).toBeTruthy();
    });
  });

  describe("with nothing to book", () => {
    const slot = { from: "type", localDate: "2099-12-10", localTime: "10:00:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:10:00Z" };

    it("says so at the start, before asking for a customer, when no service is assigned", async () => {
      jest.mocked(listMyProfessionalServices).mockResolvedValue([{ ...cut, active: false }] as never);
      const view = await renderFlow();

      await waitFor(() => expect(view.getByText("Você ainda não tem serviços para agendar.")).toBeTruthy());
      expect(view.getByText("Peça ao responsável pelo estabelecimento para atribuir seus serviços.")).toBeTruthy();
      expect(view.queryByTestId("professional-book-name")).toBeNull();
      expect(view.queryByTestId("professional-book-search")).toBeNull();
      await fireEvent.press(view.getByTestId("back"));
      expect(mockBack).toHaveBeenCalled();
    });

    it("when no service fits the tapped slot, says why and lets another time be chosen", async () => {
      mockParams = slot;
      const view = await renderFlow();

      await waitFor(() => expect(view.getByTestId("option-c1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("option-c1"));
      await waitFor(() => expect(view.getByText("Nenhum serviço cabe neste horário antes do próximo agendamento.")).toBeTruthy());
      await fireEvent.press(view.getByTestId("professional-book-other-time"));
      // Without the slot every service is offered again, and the date and time steps follow.
      await fireEvent.press(view.getByTestId("option-ps2"));
      expect(view.getByTestId("stub-date")).toBeTruthy();
    });
  });
});

