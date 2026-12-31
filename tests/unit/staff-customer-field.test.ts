import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockPick = jest.fn();
const mockCreate = jest.fn();
const mockNavigate = jest.fn();
const mockBack = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("expo-router", () => ({ useFocusEffect: () => undefined, useGlobalSearchParams: () => mockParams, useLocalSearchParams: () => mockParams, usePathname: () => "/customer-form", useRouter: () => ({ navigate: mockNavigate, push: mockPush, replace: mockReplace, setParams: mockSetParams }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1", isLoading: false }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1" } }) }));
jest.mock("../../src/features/customers/api", () => ({ createCustomer: jest.fn(), findCustomersByName: jest.fn().mockResolvedValue([]), listOwnerCustomers: jest.fn(), updateCustomer: jest.fn() }));
const mockGetMyClient = jest.fn();
jest.mock("../../src/features/clients/api", () => ({ CLIENTS_PAGE_SIZE: 50, getMyClient: (...args: unknown[]) => mockGetMyClient(...args), listMyClients: jest.fn().mockResolvedValue([]) }));

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "owner", userId: "o1" }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args), storage: { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x/${path}` } }) }) } } }) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));

import ClientsScreen from "../../app/(professional)/clients/index";
import NewClientScreen from "../../app/(professional)/clients/new";
import OwnerCustomerFormScreen from "../../app/(owner)/customer-form";
import { createCustomer, findCustomersByName, listOwnerCustomers, updateCustomer } from "../../src/features/customers/api";
import { CustomerPicker } from "../../src/features/customers/CustomerPicker";
import { fullContact } from "../../src/features/customers/contact";
import i18n from "../../src/i18n";
import { DomainError, PhoneOwnerError } from "../../src/lib/errors/domain-errors";

const walkIn = { email: null, full_name: "Mario", has_account: false, id: "c1", phone: "81911110000" };
const linked = { email: null, full_name: "Ana Lima", has_account: true, id: "c2", phone: "81922220000" };
let mockList: unknown[] = [];
let mockLookup: Record<string, unknown> = {};
let mockPreview: Record<string, unknown> = {};

const testIDs = { add: "new", back: "back", form: "form", list: "list", search: "search" };
function Harness() {
  const [adding, setAdding] = React.useState(false);

  return React.createElement(CustomerPicker, { adding, create: mockCreate, onAddingChange: setAdding, onPick: mockPick, shopId: "shop1", testIDs });
}
const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, React.createElement(Harness)));
const calls = (name: string) => mockRpc.mock.calls.filter(([called]) => called === name);
const type = async (view: Awaited<ReturnType<typeof show>>, value: string) => fireEvent.changeText(view.getByTestId("search"), value);
const TAKEN = "Este número já pertence a outro cliente. Informe outro número ou salve sem telefone.";
const later = async () => act(() => new Promise((resolve) => setTimeout(resolve, 900)));

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  mockList = [walkIn, linked];
  mockLookup = { status: "none" };
  mockPreview = {};
  mockGetMyClient.mockResolvedValue({ customer: { id: "c9" } });
  mockRpc.mockImplementation((name: string) => Promise.resolve({ data: name === "search_shop_customers" ? mockList : name === "lookup_contact" ? mockLookup : name === "preview_record" ? mockPreview : name === "pick_zenc_match" ? { id: "c9", name: "Samuel N." } : name === "professional_find_or_create_customer" ? [{ full_name: "Joana", has_account: false, id: "c5" }] : [], error: null }));
});

describe("what is a whole contact", () => {
  it.each([
    ["81999991234", "81999991234"],
    ["(81) 99999-1234", "81999991234"],
    ["8133334444", "8133334444"],
    ["a@b.com", "a@b.com"],
  ])("%s", (typed, contact) => expect(fullContact(typed)).toBe(contact));

  // "8199999123" is a mobile still being typed, although the server would read ten digits as an old mobile.
  it.each(["", "8199999", "8199999123", "Mario", "Mario 81999991234", "a@b", "04002"])("not yet: %s", (typed) => expect(fullContact(typed)).toBeNull());
});

describe("the one customer field", () => {
  it("shows the business's recent customers, and filters them by part of a name", async () => {
    const view = await show();

    await waitFor(() => expect(view.getByText("Mario")).toBeTruthy());
    expect(calls("search_shop_customers")[0][1]).toEqual({ p_shop: "shop1", p_term: "" });
    await type(view, "mar");
    await waitFor(() => expect(calls("search_shop_customers").at(-1)?.[1]).toEqual({ p_shop: "shop1", p_term: "mar" }));
    await later();
    expect(calls("lookup_contact")).toHaveLength(0);
  });

  it("asks Zenc only once a number is whole, never per keystroke", async () => {
    const view = await show();

    for (const value of ["819", "81999", "81999991", "8199999123"]) await type(view, value);
    await later();
    expect(calls("lookup_contact")).toHaveLength(0);
    await type(view, "81999991234");
    await waitFor(() => expect(calls("lookup_contact")).toHaveLength(1), { timeout: 3000 });
    expect(calls("lookup_contact")[0][1]).toEqual({ p_shop: "shop1", p_term: "81999991234" });
  });

  it("offers an account by its partial name, and picks it in one tap", async () => {
    mockList = [];
    mockLookup = { account_name: "Samuel N.", status: "account" };
    const view = await show();

    await type(view, "81999991234");
    await waitFor(() => expect(view.getByText("Samuel N. · já tem conta")).toBeTruthy(), { timeout: 3000 });
    await fireEvent.press(view.getByTestId("lookup-account"));
    await waitFor(() => expect(mockPick).toHaveBeenCalledWith({ id: "c9", name: "Samuel N." }));
    expect(calls("pick_zenc_match")[0][1]).toEqual({ p_shop: "shop1", p_term: "81999991234" });
  });

  it("offers the business's own customer with that number, saying whose number it is", async () => {
    mockList = [];
    mockLookup = { account_name: "Samuel N.", record: { has_account: false, id: "c1", name: "Mario" }, status: "record" };
    const view = await show();

    await type(view, "81999991234");
    await waitFor(() => expect(view.getByText("Mario · Conta Zenc: Samuel N.")).toBeTruthy(), { timeout: 3000 });
    await fireEvent.press(view.getByTestId("lookup-record"));
    await waitFor(() => expect(mockPick).toHaveBeenCalledWith({ id: "c1", name: "Mario" }));
    expect(calls("preview_record")).toHaveLength(0);
  });

  it("goes to \"Novo cliente\" with the number already filled in", async () => {
    mockList = [];
    const view = await show();

    await type(view, "81999991234");
    await waitFor(() => expect(view.getByText("Nenhum cliente com este número.")).toBeTruthy(), { timeout: 3000 });
    await fireEvent.press(view.getByTestId("new"));
    expect(view.getByTestId("form-phone").props.value).toBe("(81) 99999-1234");
    expect(view.getByTestId("form-name").props.value).toBe("");
  });

  it("carries a typed name into \"Novo cliente\"", async () => {
    const view = await show();

    await type(view, "Joana");
    await fireEvent.press(view.getByTestId("new"));
    expect(view.getByTestId("form-name").props.value).toBe("Joana");
  });

  it("says when the limit is reached, and still lets the customer be registered", async () => {
    mockList = [];
    mockLookup = { status: "limited" };
    const view = await show();

    await type(view, "81999991234");
    await waitFor(() => expect(view.getByText("Limite de buscas na Zenc atingido. Cadastre o cliente manualmente.")).toBeTruthy(), { timeout: 3000 });
    expect(view.getByTestId("new")).toBeTruthy();
  });

  it("shows whose number a record has before booking it", async () => {
    mockPreview = { account_name: "Samuel N." };
    const view = await show();

    await fireEvent.press(await view.findByText("Mario"));
    await waitFor(() => expect(view.getByText("Conta Zenc: Samuel N.")).toBeTruthy());
    expect(mockPick).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    expect(mockPick).toHaveBeenCalledWith({ id: "c1", name: "Mario" });
  });

  it("goes straight on with a record of no account, or with an account", async () => {
    const view = await show();

    await fireEvent.press(await view.findByText("Mario"));
    await waitFor(() => expect(mockPick).toHaveBeenCalledWith({ id: "c1", name: "Mario" }));
    await fireEvent.press(view.getByText("Ana Lima"));
    expect(mockPick).toHaveBeenCalledWith({ id: "c2", name: "Ana Lima" });
    expect(calls("preview_record")).toHaveLength(1);
  });

  it("does not say a number is taken in the booking search, where finding the customer is the point", async () => {
    mockLookup = { account_name: "Samuel N.", status: "account" };
    const view = await show();

    await type(view, "81999991234");
    await waitFor(() => expect(view.getByText("Samuel N. · já tem conta")).toBeTruthy(), { timeout: 3000 });
    expect(view.queryByText(TAKEN)).toBeNull();
  });

  it("disables continue in Novo cliente while lookup answers record or account, and leaves it enabled for none or limited", async () => {
    mockList = [];
    mockLookup = { account_name: "Samuel N.", status: "account" };
    const view = await show();

    await fireEvent.press(view.getByTestId("new"));
    await fireEvent.changeText(view.getByTestId("form-name"), "Outra");
    await fireEvent.changeText(view.getByTestId("form-phone"), "81999991234");
    await waitFor(() => expect(view.getByText("Samuel N. · já tem conta")).toBeTruthy(), { timeout: 3000 });
    expect(view.getByTestId("form-customer-continue").props.accessibilityState?.disabled).toBe(true);

    mockLookup = { account_name: null, record: { has_account: false, id: "c1", name: "Mario" }, status: "record" };
    await fireEvent.changeText(view.getByTestId("form-phone"), "81999991235");
    await waitFor(() => expect(view.getByTestId("lookup-record")).toBeTruthy(), { timeout: 3000 });
    expect(view.getByTestId("form-customer-continue").props.accessibilityState?.disabled).toBe(true);

    mockLookup = { status: "limited" };
    await fireEvent.changeText(view.getByTestId("form-phone"), "81999991236");
    await waitFor(() => expect(view.getByText("Limite de buscas na Zenc atingido. Cadastre o cliente manualmente.")).toBeTruthy(), { timeout: 3000 });
    expect(view.getByTestId("form-customer-continue").props.accessibilityState?.disabled).toBeFalsy();

    mockLookup = { status: "none" };
    await fireEvent.changeText(view.getByTestId("form-phone"), "81999991237");
    await waitFor(() => expect(view.getByText("Nenhum cliente com este número.")).toBeTruthy(), { timeout: 3000 });
    expect(view.getByTestId("form-customer-continue").props.accessibilityState?.disabled).toBeFalsy();
  });

  it("shows sharedPhone guidance under a phone refusal error", async () => {
    mockList = [];
    mockLookup = { status: "none" };
    mockCreate.mockRejectedValueOnce(new PhoneOwnerError("PHONE_ZENC_ACCOUNT", "Marina A.", "acc"));
    const view = await show();

    await fireEvent.press(view.getByTestId("new"));
    await fireEvent.changeText(view.getByTestId("form-name"), "Filha");
    await fireEvent.press(view.getByTestId("form-customer-continue"));
    await waitFor(() =>
      expect(
        view.getByText("A conta Zenc de Marina A. já usa este número. Para usá-lo, escolha essa conta ao buscar o número, ou cadastre sem telefone."),
      ).toBeTruthy(),
    );
    expect(view.getByTestId("form-shared-phone")).toBeTruthy();
  });
});

describe("Gerenciar > Clientes > Novo", () => {
  const form = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, React.createElement(OwnerCustomerFormScreen)));
  const stored = { active: true, archivedAt: null, confirmedAt: null, email: null, fullName: "Mario", id: "c1", phone: "81911110000", shopId: "shop1", userId: null };

  beforeEach(() => {
    mockParams = {};
    jest.mocked(listOwnerCustomers).mockResolvedValue([stored]);
  });

  it("asks the number first and says whose it is before anything is registered", async () => {
    mockLookup = { account_name: "Samuel N.", status: "account" };
    const view = await form();

    // The number comes before the name.
    const order = JSON.stringify(view.toJSON());
    expect(order.indexOf('"customer-phone"')).toBeLessThan(order.indexOf('"customer-name"'));
    await fireEvent.changeText(view.getByTestId("customer-phone"), "81999991234");
    await waitFor(() => expect(view.getByText("Samuel N. · já tem conta")).toBeTruthy(), { timeout: 3000 });
    await fireEvent.press(view.getByTestId("lookup-account"));
    await waitFor(() => expect(mockSetParams).toHaveBeenCalledWith({ id: "c9" }));
    expect(createCustomer).not.toHaveBeenCalled();
  });

  it("offers the business's own customer with that number", async () => {
    mockLookup = { account_name: null, record: { has_account: false, id: "c1", name: "Mario" }, status: "record" };
    const view = await form();

    await fireEvent.changeText(view.getByTestId("customer-phone"), "81911110000");
    await fireEvent.press(await view.findByTestId("lookup-record", {}, { timeout: 3000 }));
    expect(mockSetParams).toHaveBeenCalledWith({ id: "c1" });
  });

  it("does not look up the customer being edited", async () => {
    mockParams = { id: "c1" };
    const view = await form();

    await waitFor(() => expect(view.getByTestId("customer-phone").props.value).toBe("(81) 91111-0000"));
    await later();
    expect(calls("lookup_contact")).toHaveLength(0);
  });

  it("shows the photo of a confirmed customer's account", async () => {
    mockParams = { id: "c1" };
    jest.mocked(listOwnerCustomers).mockResolvedValue([{ ...stored, avatarPath: "u1/avatar-1.jpg", confirmedAt: "2026-12-01T00:00:00Z", userId: "u1" }]);
    const view = await form();

    await waitFor(() => expect(view.getByTestId("customer-photo")).toBeTruthy());
  });

  it("never overwrites what is being typed when the list is read again", async () => {
    mockParams = { id: "c1" };
    const queryClient = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(OwnerCustomerFormScreen)));

    await waitFor(() => expect(view.getByTestId("customer-name").props.value).toBe("Mario"));
    await fireEvent.changeText(view.getByTestId("customer-name"), "Mario Souza");
    jest.mocked(listOwnerCustomers).mockResolvedValue([{ ...stored, fullName: "Mario (outro aparelho)" }]);
    await act(async () => { await queryClient.refetchQueries(); });
    await later();
    expect(listOwnerCustomers).toHaveBeenCalledTimes(2);
    expect(view.getByTestId("customer-name").props.value).toBe("Mario Souza");
  });

  it("disables save when the typed number matches an account or record, and enables it for limited or none", async () => {
    mockLookup = { account_name: "Samuel N.", status: "account" };
    const view = await form();

    await waitFor(() => expect(view.getByTestId("customer-name")).toBeTruthy());
    await fireEvent.changeText(view.getByTestId("customer-name"), "Outra");
    await fireEvent.changeText(view.getByTestId("customer-phone"), "81999991234");
    await waitFor(() => expect(view.getByText("Samuel N. · já tem conta")).toBeTruthy(), { timeout: 3000 });
    expect(view.getByTestId("customer-save").props.accessibilityState?.disabled).toBe(true);

    mockLookup = { status: "limited" };
    await fireEvent.changeText(view.getByTestId("customer-phone"), "81999991235");
    await waitFor(() => expect(view.getByText("Limite de buscas na Zenc atingido. Cadastre o cliente manualmente.")).toBeTruthy(), { timeout: 3000 });
    expect(view.getByTestId("customer-save").props.accessibilityState?.disabled).toBeFalsy();
  });

  it("shows sharedPhone guidance when create is refused for a phone conflict", async () => {
    mockLookup = { status: "none" };
    jest.mocked(createCustomer).mockRejectedValueOnce(new PhoneOwnerError("CUSTOMER_PHONE_IN_USE", "Mario", "dup"));
    const view = await form();

    await waitFor(() => expect(view.getByTestId("customer-name")).toBeTruthy());
    await fireEvent.changeText(view.getByTestId("customer-name"), "Filho");
    await fireEvent.press(view.getByTestId("customer-save"));
    await waitFor(() => expect(view.getByTestId("customer-shared-phone")).toBeTruthy());
  });

  it("says why a number cannot be used when creating", async () => {
    mockLookup = { account_name: null, record: { has_account: false, id: "c2", name: "Ana Lima" }, status: "record" };
    const view = await form();

    await fireEvent.changeText(view.getByTestId("customer-phone"), "81922220000");
    await waitFor(() => expect(view.getByText(TAKEN)).toBeTruthy(), { timeout: 3000 });
  });

  it("says why a number cannot be used when editing", async () => {
    mockParams = { id: "c1" };
    mockLookup = { account_name: "Samuel N.", status: "account" };
    const view = await form();

    await waitFor(() => expect(view.getByTestId("customer-phone").props.value).toBe("(81) 91111-0000"));
    await fireEvent.changeText(view.getByTestId("customer-phone"), "81999991234");
    await fireEvent.press(view.getByTestId("customer-save"));
    await waitFor(() => expect(view.getByText(TAKEN)).toBeTruthy());
    // Whose it is does not help while editing someone else: no name, nothing to pick.
    expect(view.queryByText(/Samuel N\./)).toBeNull();
    expect(view.queryByTestId("lookup-account")).toBeNull();
    expect(updateCustomer).not.toHaveBeenCalled();
  });

  it("looks up a changed phone on edit submit and refuses to save on account, record, or limited", async () => {
    mockParams = { id: "c1" };
    mockLookup = { account_name: "Samuel N.", status: "account" };
    const view = await form();

    await waitFor(() => expect(view.getByTestId("customer-phone").props.value).toBe("(81) 91111-0000"));
    await fireEvent.changeText(view.getByTestId("customer-phone"), "81999991234");
    await later();
    expect(calls("lookup_contact")).toHaveLength(0);

    await fireEvent.press(view.getByTestId("customer-save"));
    await waitFor(() => expect(view.getByText(TAKEN)).toBeTruthy());
    expect(calls("lookup_contact")).toEqual([["lookup_contact", { p_shop: "shop1", p_term: "81999991234" }]]);
    expect(updateCustomer).not.toHaveBeenCalled();

    mockLookup = { account_name: null, record: { has_account: false, id: "c2", name: "Ana Lima" }, status: "record" };
    await fireEvent.changeText(view.getByTestId("customer-phone"), "81999991235");
    await fireEvent.press(view.getByTestId("customer-save"));
    await waitFor(() => expect(view.getByText(TAKEN)).toBeTruthy());
    expect(view.queryByText(/Ana Lima/)).toBeNull();
    expect(updateCustomer).not.toHaveBeenCalled();

    mockLookup = { status: "limited" };
    await fireEvent.changeText(view.getByTestId("customer-phone"), "81999991236");
    await fireEvent.press(view.getByTestId("customer-save"));
    await waitFor(() => expect(view.getByText("Limite de buscas na Zenc atingido. Cadastre o cliente manualmente.")).toBeTruthy());
    expect(updateCustomer).not.toHaveBeenCalled();
  });
});

describe("the professional's Clientes", () => {
  it("opens /clients/new via navigate, shows one heading, invalidates my-clients and replaces on save", async () => {
    mockList = [];
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const list = await render(React.createElement(QueryClientProvider, { client }, React.createElement(ClientsScreen)));

    await fireEvent.press(list.getByTestId("fab-add"));
    expect(mockNavigate).toHaveBeenCalledWith("/clients/new");
    await list.unmount();

    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(NewClientScreen)));
    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(view.getAllByRole("header")).toHaveLength(1);
    await fireEvent.changeText(view.getByTestId("client-new-name"), "Joana");
    await fireEvent.press(view.getByTestId("client-new-customer-continue"));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/clients/c5"));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["my-clients"] });
    expect(calls("professional_find_or_create_customer")).toHaveLength(1);
  });

  it("submits once on two fast taps and ignores taps after success", async () => {
    let resolveCreate!: (value: { data: unknown; error: null }) => void;
    const other = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((name: string, args: unknown) =>
      name === "professional_find_or_create_customer"
        ? new Promise((resolve) => { resolveCreate = resolve; })
        : other(name, args),
    );
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(NewClientScreen)));

    await fireEvent.changeText(view.getByTestId("client-new-name"), "Joana");
    await fireEvent.changeText(view.getByTestId("client-new-email"), "joana@x.com");
    const continueBtn = view.getByTestId("client-new-customer-continue") as { props?: Record<string, unknown>; unstable_fiber?: unknown };
    let fiber = continueBtn.unstable_fiber as { memoizedProps?: Record<string, unknown>; return?: unknown } | null | undefined;
    let onPress: (() => unknown) | undefined;
    while (fiber) {
      if (typeof fiber.memoizedProps?.onPress === "function") {
        onPress = fiber.memoizedProps.onPress as () => unknown;
        break;
      }
      fiber = fiber.return as typeof fiber;
    }
    expect(onPress).toBeDefined();
    await act(async () => {
      onPress?.();
      onPress?.();
    });
    expect(calls("professional_find_or_create_customer")).toHaveLength(1);

    await act(async () => {
      resolveCreate({ data: [{ full_name: "Joana", has_account: false, id: "c5" }], error: null });
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/clients/c5"));

    // Screen is leaving: another tap must not create a second row.
    await fireEvent.press(view.getByTestId("client-new-customer-continue"));
    expect(calls("professional_find_or_create_customer")).toHaveLength(1);
  });

  it("a name that is not the professional's client yet: one pop-up, which books instead of opening a record", async () => {
    jest.mocked(findCustomersByName).mockResolvedValueOnce([{ fullName: "Joana", id: "c9", phone: "•••• 0001" }]);
    mockGetMyClient.mockRejectedValue(new DomainError("CUSTOMER_UNAVAILABLE", "x"));
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(NewClientScreen)));

    await fireEvent.changeText(view.getByTestId("client-new-name"), "Joana");
    await fireEvent.press(view.getByTestId("client-new-customer-continue"));
    expect(await view.findByTestId("duplicate-use-c9")).toHaveTextContent("Agendar");
    expect(view.getByText(/A ficha abre para você depois/)).toBeTruthy();
    await fireEvent.press(view.getByTestId("duplicate-use-c9"));
    expect(view.queryByTestId("confirm-dialog")).toBeNull();
    expect(mockPush).toHaveBeenCalledWith({ params: { customerId: "c9", from: "new-client" }, pathname: "/professional-book" });
    expect(client.getQueryData(["picked-customer-name", "c9"])).toBe("Joana");
    client.clear();
  });

  it("the same by phone: tapping who was found asks once, and Cancel keeps the form", async () => {
    mockLookup = { account_name: null, record: { has_account: false, id: "c9", name: "Joana" }, status: "record" };
    mockGetMyClient.mockRejectedValue(new DomainError("CUSTOMER_UNAVAILABLE", "x"));
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(NewClientScreen)));

    await fireEvent.changeText(view.getByTestId("client-new-phone"), "81999991234");
    await fireEvent.press(await view.findByTestId("lookup-record", {}, { timeout: 3000 }));
    expect(await view.findByText("Joana ainda não é seu cliente")).toBeTruthy();
    await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
    expect(view.queryByTestId("confirm-dialog")).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("lookup-record"));
    await fireEvent.press(await view.findByTestId("confirm-dialog-confirm"));
    expect(mockPush).toHaveBeenCalledWith({ params: { customerId: "c9", from: "new-client" }, pathname: "/professional-book" });
    client.clear();
  });

  it("opens the record when the check itself fails (the record has its own retry)", async () => {
    jest.mocked(findCustomersByName).mockResolvedValueOnce([{ fullName: "Joana", id: "c9", phone: null }]);
    mockGetMyClient.mockRejectedValue(new Error("offline"));
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(NewClientScreen)));

    await fireEvent.changeText(view.getByTestId("client-new-name"), "Joana");
    await fireEvent.press(view.getByTestId("client-new-customer-continue"));
    await fireEvent.press(await view.findByTestId("duplicate-use-c9"));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/clients/c9"));
  });

  it("opens an existing customer with push (not replace) for duplicate name and found contact", async () => {
    const other = mockRpc.getMockImplementation()!;
    jest.mocked(findCustomersByName).mockResolvedValueOnce([{ fullName: "Joana", id: "c9", phone: "11999990001" }]);
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const dup = await render(React.createElement(QueryClientProvider, { client }, React.createElement(NewClientScreen)));

    await fireEvent.changeText(dup.getByTestId("client-new-name"), "Joana");
    await fireEvent.press(dup.getByTestId("client-new-customer-continue"));
    await fireEvent.press(await dup.findByTestId("duplicate-use-c9"));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/clients/c9"));
    expect(mockReplace).not.toHaveBeenCalled();
    await dup.unmount();

    jest.clearAllMocks();
    mockLookup = { account_name: "Samuel N.", status: "account" };
    mockRpc.mockImplementation(other);
    const lookup = await render(React.createElement(QueryClientProvider, { client }, React.createElement(NewClientScreen)));

    await fireEvent.changeText(lookup.getByTestId("client-new-phone"), "81999991234");
    await fireEvent.press(await lookup.findByTestId("lookup-account", {}, { timeout: 3000 }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/clients/c9"));
    expect(mockReplace).not.toHaveBeenCalled();
    await lookup.unmount();
  });

  it("shows shared-phone guidance and inline error (no replace) on phone refusal", async () => {
    const other = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((name: string, args: unknown) =>
      name === "professional_find_or_create_customer"
        ? Promise.resolve({ data: null, error: { code: "P0072", details: "Marina A.", message: "PHONE_ZENC_ACCOUNT" } })
        : other(name, args),
    );
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(NewClientScreen)));

    await fireEvent.changeText(view.getByTestId("client-new-name"), "Filha");
    await fireEvent.press(view.getByTestId("client-new-customer-continue"));
    await waitFor(() => expect(view.getByTestId("client-new-error")).toBeTruthy());
    expect(view.getByTestId("client-new-shared-phone")).toBeTruthy();
    expect(view.getByText(/A conta Zenc de Marina A\. já usa este número\./)).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows a non-phone error inline, clears it on the next attempt, and allows retrying after error", async () => {
    const other = mockRpc.getMockImplementation()!;
    let attempts = 0;
    mockRpc.mockImplementation((name: string, args: unknown) => {
      if (name === "professional_find_or_create_customer") {
        attempts += 1;
        return attempts === 1
          ? Promise.resolve({ data: null, error: { code: "P0025", message: "CUSTOMER_EMAIL_INVALID" } })
          : Promise.resolve({ data: [{ full_name: "Joana", has_account: false, id: "c5" }], error: null });
      }
      return other(name, args);
    });
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(NewClientScreen)));

    await fireEvent.changeText(view.getByTestId("client-new-name"), "Joana");
    await fireEvent.changeText(view.getByTestId("client-new-email"), "j@x.com");
    await fireEvent.press(view.getByTestId("client-new-customer-continue"));
    await waitFor(() => expect(view.getByTestId("client-new-error")).toBeTruthy());
    expect(view.getByText("Informe um e-mail válido ou deixe em branco.")).toBeTruthy();
    expect(view.queryByTestId("client-new-shared-phone")).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();

    // Retry works after error and replaces with the newly created customer.
    await fireEvent.press(view.getByTestId("client-new-customer-continue"));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/clients/c5"));
    expect(view.queryByTestId("client-new-error")).toBeNull();
    expect(attempts).toBe(2);
  });
});
