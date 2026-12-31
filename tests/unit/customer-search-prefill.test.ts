import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockNavigate = jest.fn();
const mockSetParams = jest.fn();
const mockFocus: Array<() => void> = [];
let mockParams: Record<string, string> = {};
let mockShop: { data: string | null; error: unknown; isLoading: boolean } = { data: "shop1", error: null, isLoading: false };

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => {
      mockFocus.push(callback);
      callback();

      return () => {
        const index = mockFocus.indexOf(callback);
        if (index >= 0) mockFocus.splice(index, 1);
      };
    }, [callback]);
  },
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/customers",
  useRouter: () => ({ navigate: mockNavigate, push: mockPush, replace: mockReplace, setParams: mockSetParams }),
}));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => mockShop }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1" } }) }));
jest.mock("../../src/features/clients/api", () => ({ listMyClients: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/customers/api", () => ({
  createCustomer: jest.fn(),
  findCustomersByName: jest.fn().mockResolvedValue([]),
  listOwnerCustomers: jest.fn(),
  setCustomerActive: jest.fn(),
  updateCustomer: jest.fn(),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: { role: "owner", userId: "o1" },
    supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
  }),
}));

import OwnerCustomerFormScreen from "../../app/(owner)/customer-form";
import OwnerCustomersScreen from "../../app/(owner)/customers";
import ClientsScreen from "../../app/(professional)/clients/index";
import NewClientScreen from "../../app/(professional)/clients/new";
import { listMyClients } from "../../src/features/clients/api";
import { listOwnerCustomers } from "../../src/features/customers/api";
import { CustomerPicker } from "../../src/features/customers/CustomerPicker";
import i18n from "../../src/i18n";

const ana = { active: true, archivedAt: null, confirmedAt: null, email: "ana@x.com", fullName: "Ana Souza", id: "c1", phone: "81911110000", shopId: "shop1", userId: null };
const pickerTestIDs = { add: "new", back: "back", form: "form", list: "list", search: "search" };

let mockPickerList: unknown[] = [];
let mockLookup: Record<string, unknown> = { status: "none" };
let mockSearchHandler: (() => Promise<unknown[]>) | null = null;

function newClient() {
  return new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
}

function wrap(node: React.ReactElement, strict = false) {
  const tree = React.createElement(QueryClientProvider, { client: newClient() }, node);

  return strict ? React.createElement(React.StrictMode, null, tree) : tree;
}

function PickerHarness() {
  const [adding, setAdding] = React.useState(false);

  return React.createElement(CustomerPicker, {
    adding,
    create: jest.fn(),
    onAddingChange: setAdding,
    onPick: jest.fn(),
    shopId: "shop1",
    testIDs: pickerTestIDs,
  });
}

const rpcCalls = (name: string) => mockRpc.mock.calls.filter(([called]) => called === name);

beforeAll(async () => i18n.changeLanguage("pt"));

beforeEach(() => {
  jest.clearAllMocks();
  mockFocus.length = 0;
  mockParams = {};
  mockShop = { data: "shop1", error: null, isLoading: false };
  mockPickerList = [];
  mockLookup = { status: "none" };
  mockSearchHandler = null;
  jest.mocked(listOwnerCustomers).mockResolvedValue([ana]);
  mockRpc.mockImplementation(async (name: string) => {
    if (name === "search_shop_customers") {
      return { data: mockSearchHandler ? await mockSearchHandler() : mockPickerList, error: null };
    }
    if (name === "lookup_contact") return { data: mockLookup, error: null };

    return { data: [], error: null };
  });
});

describe("professional clients list prefill", () => {
  it("prefills phone from search via in-memory handover, looks up whole numbers, and blocks when taken", async () => {
    mockLookup = { account_name: "Samuel N.", status: "account" };
    const list = await render(wrap(React.createElement(ClientsScreen)));

    expect(list.getByTestId("shop-hub-band")).toBeTruthy();
    expect(list.queryByTestId("hub-band-back")).toBeNull();
    await fireEvent.changeText(list.getByTestId("client-search"), "81999991234");
    await fireEvent.press(list.getByTestId("fab-add"));
    expect(mockNavigate).toHaveBeenCalledWith("/clients/new");
    await list.unmount();

    const view = await render(wrap(React.createElement(NewClientScreen)));
    expect(view.getByTestId("client-new-phone").props.value).toBe("(81) 99999-1234");
    expect(view.getByTestId("client-new-name").props.value).toBe("");
    expect(view.getByTestId("client-new-email").props.value).toBe("");
    await waitFor(() => expect(view.getByText("Samuel N. · já tem conta")).toBeTruthy(), { timeout: 3000 });
    expect(rpcCalls("lookup_contact")).toEqual([["lookup_contact", { p_shop: null, p_term: "81999991234" }]]);
    await fireEvent.changeText(view.getByTestId("client-new-name"), "Outra");
    expect(view.getByTestId("client-new-customer-continue").props.accessibilityState?.disabled).toBe(true);
  });

  it("prefills email from search", async () => {
    const list = await render(wrap(React.createElement(ClientsScreen)));

    await fireEvent.changeText(list.getByTestId("client-search"), "joana@example.com");
    await fireEvent.press(list.getByTestId("fab-add"));
    expect(mockNavigate).toHaveBeenCalledWith("/clients/new");
    await list.unmount();

    const view = await render(wrap(React.createElement(NewClientScreen)));
    expect(view.getByTestId("client-new-email").props.value).toBe("joana@example.com");
    expect(view.getByTestId("client-new-name").props.value).toBe("");
    expect(view.getByTestId("client-new-phone").props.value).toBe("");
    await waitFor(() => expect(rpcCalls("lookup_contact")).toEqual([["lookup_contact", { p_shop: null, p_term: "joana@example.com" }]]));
  });

  it("prefills name from search and opens empty when search is cleared", async () => {
    const list = await render(wrap(React.createElement(ClientsScreen)));

    await fireEvent.changeText(list.getByTestId("client-search"), "Joana Silva");
    await fireEvent.press(list.getByTestId("fab-add"));
    expect(mockNavigate).toHaveBeenCalledWith("/clients/new");
    await list.unmount();

    const view = await render(wrap(React.createElement(NewClientScreen)));
    expect(view.getByTestId("client-new-name").props.value).toBe("Joana Silva");
    await view.unmount();

    const list2 = await render(wrap(React.createElement(ClientsScreen)));
    await fireEvent.changeText(list2.getByTestId("client-search"), "");
    await fireEvent.press(list2.getByTestId("fab-add"));
    expect(mockNavigate).toHaveBeenLastCalledWith("/clients/new");
    await list2.unmount();

    const view2 = await render(wrap(React.createElement(NewClientScreen)));
    expect(view2.getByTestId("client-new-name").props.value).toBe("");
    expect(view2.getByTestId("client-new-email").props.value).toBe("");
    expect(view2.getByTestId("client-new-phone").props.value).toBe("");
  });

  it("Back then + with a different search (phone, then name) shows the new one only", async () => {
    const list = await render(wrap(React.createElement(ClientsScreen)));

    expect(list.getByTestId("shop-hub-band")).toBeTruthy();
    expect(list.queryByTestId("hub-band-back")).toBeNull();
    await fireEvent.changeText(list.getByTestId("client-search"), "81999991234");
    await fireEvent.press(list.getByTestId("fab-add"));
    await list.unmount();

    const first = await render(wrap(React.createElement(NewClientScreen)));
    expect(first.getByTestId("client-new-phone").props.value).toBe("(81) 99999-1234");
    expect(first.getByTestId("client-new-name").props.value).toBe("");
    await first.unmount();

    const list2 = await render(wrap(React.createElement(ClientsScreen)));
    await fireEvent.changeText(list2.getByTestId("client-search"), "Joana Silva");
    await fireEvent.press(list2.getByTestId("fab-add"));
    await list2.unmount();

    const second = await render(wrap(React.createElement(NewClientScreen)));
    expect(second.getByTestId("client-new-name").props.value).toBe("Joana Silva");
    expect(second.getByTestId("client-new-phone").props.value).toBe("");
    expect(second.getByTestId("client-new-email").props.value).toBe("");
    await second.unmount();
  });

  it("survives StrictMode double render and clears prefill so a direct open starts empty", async () => {
    const list = await render(wrap(React.createElement(ClientsScreen)));

    expect(list.getByTestId("shop-hub-band")).toBeTruthy();
    expect(list.queryByTestId("hub-band-back")).toBeNull();
    await fireEvent.changeText(list.getByTestId("client-search"), "81999991234");
    await fireEvent.press(list.getByTestId("fab-add"));
    await list.unmount();

    const form = await render(wrap(React.createElement(NewClientScreen), true));
    await waitFor(() => expect(form.getByTestId("client-new-phone").props.value).toBe("(81) 99999-1234"));
    await form.unmount();

    const direct = await render(wrap(React.createElement(NewClientScreen)));
    expect(direct.getByTestId("client-new-phone").props.value).toBe("");
    expect(direct.getByTestId("client-new-name").props.value).toBe("");
    expect(direct.getByTestId("client-new-email").props.value).toBe("");
  });

  it("shows ErrorRetry on load error and refetches on retry", async () => {
    jest.mocked(listMyClients).mockRejectedValueOnce(new Error("offline"));
    const view = await render(wrap(React.createElement(ClientsScreen)));

    await waitFor(() => expect(view.getByTestId("clients-retry")).toBeTruthy());
    expect(view.getByText("Não foi possível carregar seus clientes.")).toBeTruthy();

    jest.mocked(listMyClients).mockResolvedValueOnce([
      { customerId: "c1", email: null, fullName: "Ana Souza", hasAccount: false, isLapsed: false, lastVisitAt: null, nextVisitAt: null, phone: null, visits: 1 },
    ]);
    await fireEvent.press(view.getByText("Tentar de novo"));
    await waitFor(() => expect(view.getByTestId("client-row-c1")).toBeTruthy());
    expect(view.queryByTestId("clients-retry")).toBeNull();
  });
});

describe("owner customers list to customer-form prefill", () => {
  it("passes phone in memory with nothing personal in the URL, looks it up, and blocks save if taken", async () => {
    mockLookup = { account_name: "Samuel N.", status: "account" };
    const list = await render(wrap(React.createElement(OwnerCustomersScreen)));

    await fireEvent.changeText(list.getByTestId("customer-search"), "81999991234");
    await fireEvent.press(list.getByTestId("fab-add"));
    expect(mockPush).toHaveBeenCalledWith("/customer-form");
    await list.unmount();

    const form = await render(wrap(React.createElement(OwnerCustomerFormScreen)));
    await waitFor(() => expect(form.getByTestId("customer-phone").props.value).toBe("(81) 99999-1234"));
    expect(form.getByTestId("customer-name").props.value).toBe("");
    expect(form.getByTestId("customer-email").props.value).toBe("");
    await waitFor(() => expect(form.getByText("Samuel N. · já tem conta")).toBeTruthy(), { timeout: 3000 });
    expect(rpcCalls("lookup_contact")).toEqual([["lookup_contact", { p_shop: "shop1", p_term: "81999991234" }]]);
    await fireEvent.changeText(form.getByTestId("customer-name"), "Outra");
    expect(form.getByTestId("customer-save").props.accessibilityState?.disabled).toBe(true);
  });

  it("passes email and name in memory without touching the router call", async () => {
    const list = await render(wrap(React.createElement(OwnerCustomersScreen)));

    await fireEvent.changeText(list.getByTestId("customer-search"), "bia@example.com");
    await fireEvent.press(list.getByTestId("fab-add"));
    expect(mockPush).toHaveBeenLastCalledWith("/customer-form");
    await list.unmount();

    let form = await render(wrap(React.createElement(OwnerCustomerFormScreen)));
    await waitFor(() => expect(form.getByTestId("customer-email").props.value).toBe("bia@example.com"));
    expect(form.getByTestId("customer-name").props.value).toBe("");
    expect(form.getByTestId("customer-phone").props.value).toBe("");
    await form.unmount();

    const list2 = await render(wrap(React.createElement(OwnerCustomersScreen)));
    await fireEvent.changeText(list2.getByTestId("customer-search"), "Bia Costa");
    await fireEvent.press(list2.getByTestId("fab-add"));
    expect(mockPush).toHaveBeenLastCalledWith("/customer-form");
    await list2.unmount();

    form = await render(wrap(React.createElement(OwnerCustomerFormScreen)));
    await waitFor(() => expect(form.getByTestId("customer-name").props.value).toBe("Bia Costa"));
    expect(form.getByTestId("customer-email").props.value).toBe("");
    expect(form.getByTestId("customer-phone").props.value).toBe("");
  });

  it("uses prefill once and shows empty on next open or empty search", async () => {
    const list = await render(wrap(React.createElement(OwnerCustomersScreen)));

    await fireEvent.changeText(list.getByTestId("customer-search"), "Bia Costa");
    await fireEvent.press(list.getByTestId("fab-add"));
    await list.unmount();

    const form = await render(wrap(React.createElement(OwnerCustomerFormScreen)));
    await waitFor(() => expect(form.getByTestId("customer-name").props.value).toBe("Bia Costa"));

    // Simulates returning to the hidden tab later without a new search handover.
    await act(async () => { for (const callback of [...mockFocus]) callback(); });
    await waitFor(() => expect(form.getByTestId("customer-name").props.value).toBe(""));
    await form.unmount();

    // Opening from an empty search also clears any leftover handover.
    const list2 = await render(wrap(React.createElement(OwnerCustomersScreen)));
    await fireEvent.changeText(list2.getByTestId("customer-search"), "Leftover");
    await fireEvent.press(list2.getByTestId("fab-add"));
    await fireEvent.changeText(list2.getByTestId("customer-search"), "");
    await fireEvent.press(list2.getByTestId("fab-add"));
    await list2.unmount();

    const form2 = await render(wrap(React.createElement(OwnerCustomerFormScreen)));
    await waitFor(() => expect(form2.getByTestId("customer-name").props.value).toBe(""));
  });

  it("survives React StrictMode double render and useFreshOnFocus remount", async () => {
    const list = await render(wrap(React.createElement(OwnerCustomersScreen)));

    await fireEvent.changeText(list.getByTestId("customer-search"), "81999991234");
    await fireEvent.press(list.getByTestId("fab-add"));
    await list.unmount();

    const form = await render(wrap(React.createElement(OwnerCustomerFormScreen), true));
    await waitFor(() => expect(form.getByTestId("customer-phone").props.value).toBe("(81) 99999-1234"));

    // Still used only once on a later visit.
    await act(async () => { for (const callback of [...mockFocus]) callback(); });
    await waitFor(() => expect(form.getByTestId("customer-phone").props.value).toBe(""));
  });

  it("never touches the edit form when an id param is present", async () => {
    const list = await render(wrap(React.createElement(OwnerCustomersScreen)));

    await fireEvent.changeText(list.getByTestId("customer-search"), "81999991234");
    await fireEvent.press(list.getByTestId("fab-add"));
    await list.unmount();

    mockParams = { id: "c1" };
    const form = await render(wrap(React.createElement(OwnerCustomerFormScreen)));
    await waitFor(() => expect(form.getByTestId("customer-name").props.value).toBe("Ana Souza"));
    expect(form.getByTestId("customer-phone").props.value).toBe("(81) 91111-0000");
    expect(form.getByTestId("customer-email").props.value).toBe("ana@x.com");
    await form.unmount();

    // Clear the pending handover after the test.
    mockParams = {};
    const list2 = await render(wrap(React.createElement(OwnerCustomersScreen)));
    await fireEvent.press(list2.getByTestId("fab-add"));
    await list2.unmount();
  });
});

describe("nobody found states", () => {
  it("owner list shows EmptyState only when a search matches nobody after loading without error", async () => {
    const view = await render(wrap(React.createElement(OwnerCustomersScreen)));

    await waitFor(() => expect(view.getByTestId("owner-customer-c1")).toBeTruthy());
    expect(view.queryByTestId("customer-search-empty")).toBeNull();

    await fireEvent.changeText(view.getByTestId("customer-search"), "Ninguém");
    expect(view.getByTestId("customer-search-empty")).toBeTruthy();
    expect(view.getByText("Nenhum cliente encontrado.")).toBeTruthy();

    await fireEvent.changeText(view.getByTestId("customer-search"), "");
    expect(view.queryByTestId("customer-search-empty")).toBeNull();
  });

  it("owner list does not show search EmptyState with no customers and no search, while loading, on error, or without shop", async () => {
    jest.mocked(listOwnerCustomers).mockResolvedValue([]);
    const empty = await render(wrap(React.createElement(OwnerCustomersScreen)));
    await waitFor(() => expect(listOwnerCustomers).toHaveBeenCalled());
    expect(empty.queryByTestId("customer-search-empty")).toBeNull();
    await empty.unmount();

    jest.mocked(listOwnerCustomers).mockReturnValue(new Promise(() => undefined));
    const loading = await render(wrap(React.createElement(OwnerCustomersScreen)));
    await fireEvent.changeText(loading.getByTestId("customer-search"), "Ninguém");
    expect(loading.queryByTestId("customer-search-empty")).toBeNull();
    await loading.unmount();

    jest.mocked(listOwnerCustomers).mockRejectedValue(new Error("boom"));
    const errored = await render(wrap(React.createElement(OwnerCustomersScreen)));
    await fireEvent.changeText(errored.getByTestId("customer-search"), "Ninguém");
    await waitFor(() => expect(errored.getByText("Não foi possível carregar os clientes.")).toBeTruthy());
    expect(errored.queryByTestId("customer-search-empty")).toBeNull();
    await errored.unmount();

    mockShop = { data: null, error: null, isLoading: false };
    const noShop = await render(wrap(React.createElement(OwnerCustomersScreen)));
    await fireEvent.changeText(noShop.getByTestId("customer-search"), "Ninguém");
    expect(noShop.queryByTestId("customer-search-empty")).toBeNull();
  });

  it("CustomerPicker shows nobody found for a settled non-contact term, and hides it when empty, refetching, errored, or lookup already speaks", async () => {
    mockPickerList = [{ email: null, full_name: "Mario", has_account: false, id: "c1", phone: "81911110000" }];
    const view = await render(wrap(React.createElement(PickerHarness)));

    await waitFor(() => expect(view.getByText("Mario")).toBeTruthy());
    expect(view.queryByTestId("list-empty")).toBeNull();

    // While refetching with placeholderData, must not show nobody found.
    let resolveSearch!: (rows: unknown[]) => void;
    mockSearchHandler = () => new Promise((resolve) => { resolveSearch = resolve; });
    await fireEvent.changeText(view.getByTestId("search"), "Zeca");
    await waitFor(() => expect(rpcCalls("search_shop_customers").at(-1)?.[1]).toEqual({ p_shop: "shop1", p_term: "Zeca" }));
    expect(view.queryByTestId("list-empty")).toBeNull();

    // After refetch settles empty, shows one line.
    await act(async () => { resolveSearch([]); });
    await waitFor(() => expect(view.getByTestId("list-empty")).toBeTruthy());
    expect(view.getByText("Nenhum cliente encontrado.")).toBeTruthy();

    // Clearing the term hides it.
    mockSearchHandler = null;
    mockPickerList = [];
    await fireEvent.changeText(view.getByTestId("search"), "");
    await waitFor(() => expect(view.queryByTestId("list-empty")).toBeNull());

    // Whole number where ContactLookupResult already speaks must not duplicate the message.
    mockLookup = { status: "none" };
    await fireEvent.changeText(view.getByTestId("search"), "81999991234");
    await waitFor(() => expect(view.getByText("Nenhum cliente com este número.")).toBeTruthy(), { timeout: 3000 });
    expect(view.queryByTestId("list-empty")).toBeNull();

    // Error hides it.
    mockRpc.mockImplementation(async (name: string) => {
      if (name === "search_shop_customers") throw new Error("boom");
      if (name === "lookup_contact") return { data: { status: "none" }, error: null };

      return { data: [], error: null };
    });
    await fireEvent.changeText(view.getByTestId("search"), "Outro");
    await waitFor(() => expect(view.getByText("Não foi possível carregar os clientes.")).toBeTruthy());
    expect(view.queryByTestId("list-empty")).toBeNull();
  });

  it("CustomerPicker leaves a whole number to the lookup: no flash of the other text while it is asked", async () => {
    const other = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((name: string, args: unknown) => (name === "lookup_contact" ? new Promise(() => undefined) : other(name, args)));
    const view = await render(wrap(React.createElement(PickerHarness)));

    await fireEvent.changeText(view.getByTestId("search"), "81999991234");
    await waitFor(() => expect(rpcCalls("lookup_contact")).toHaveLength(1), { timeout: 3000 });
    expect(rpcCalls("search_shop_customers").length).toBeGreaterThan(1);
    expect(view.queryByTestId("list-empty")).toBeNull();
    // Nobody to list: the empty block draws no border (it showed as a loose line).
    expect(view.getByTestId("list").props.className ?? "").not.toMatch(/border/);
  });
});
