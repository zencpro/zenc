import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerCustomerFormScreen from "../../app/(owner)/customer-form";
import { createCustomer, findCustomersByName, listOwnerCustomers, updateCustomer } from "../../src/features/customers/api";
import i18n from "../../src/i18n";
import { PhoneOwnerError } from "../../src/lib/errors/domain-errors";

const mockRpc = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};
const mockFocus: Array<() => void> = [];

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]);
  },
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/",
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), setParams: (...args: unknown[]) => mockSetParams(...args) }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1", error: null, isLoading: false }) }));
jest.mock("../../src/features/customers/api", () => ({ createCustomer: jest.fn(), findCustomersByName: jest.fn(), listOwnerCustomers: jest.fn(), updateCustomer: jest.fn() }));

const joao = { fullName: "João da Silva", id: "c1", phone: null };

async function renderForm() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerCustomerFormScreen)));

  await waitFor(() => expect(view.getByTestId("customer-name")).toBeTruthy());

  return view;
}

describe("owner customer form: a name that already exists", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    jest.mocked(listOwnerCustomers).mockResolvedValue([]);
    jest.mocked(findCustomersByName).mockResolvedValue([joao]);
    jest.mocked(createCustomer).mockResolvedValue({} as never);
    jest.mocked(updateCustomer).mockResolvedValue({} as never);
    mockRpc.mockImplementation((name: string) => Promise.resolve({ data: name === "lookup_contact" ? { status: "none" } : [], error: null }));
  });

  const typeName = async (view: Awaited<ReturnType<typeof renderForm>>) => {
    await fireEvent.changeText(view.getByTestId("customer-name"), "joao da silva");
    await waitFor(() => expect(view.getByTestId("customer-save").props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(view.getByTestId("customer-save"));
  };

  it("warns before creating a name-only customer; 'Usar este cliente' opens the existing one and creates nothing", async () => {
    const view = await renderForm();

    await typeName(view);
    await fireEvent.press(await view.findByTestId("duplicate-use-c1"));

    expect(mockSetParams).toHaveBeenCalledWith({ id: "c1" });
    expect(createCustomer).not.toHaveBeenCalled();
  });

  it("'Criar outro mesmo assim' creates the customer", async () => {
    const view = await renderForm();

    await typeName(view);
    await fireEvent.press(await view.findByTestId("duplicate-create"));

    await waitFor(() => expect(createCustomer).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ email: null, fullName: "joao da silva", shopId: "shop1" })));
  });

  it("creates at once when nobody has the name, and does not ask with an e-mail", async () => {
    jest.mocked(findCustomersByName).mockResolvedValue([]);
    let view = await renderForm();

    await typeName(view);
    await waitFor(() => expect(createCustomer).toHaveBeenCalledTimes(1));
    await view.unmount();

    jest.clearAllMocks();
    jest.mocked(listOwnerCustomers).mockResolvedValue([]);
    view = await renderForm();
    await fireEvent.changeText(view.getByTestId("customer-email"), "j@x.com");
    await typeName(view);
    await waitFor(() => expect(createCustomer).toHaveBeenCalledTimes(1));
    expect(findCustomersByName).not.toHaveBeenCalled();
  });

  it("does not ask when editing a customer", async () => {
    mockParams = { id: "c5" };
    jest.mocked(listOwnerCustomers).mockResolvedValue([{ active: true, archivedAt: null, email: null, fullName: "Bia", id: "c5", phone: null, shopId: "shop1", userId: null }]);
    const view = await renderForm();

    await fireEvent.press(view.getByTestId("customer-save"));

    await waitFor(() => expect(updateCustomer).toHaveBeenCalled());
    expect(findCustomersByName).not.toHaveBeenCalled();
  });

  it("says what a customer without an e-mail misses, and stops saying it once there is one", async () => {
    const view = await renderForm();

    expect(view.queryByTestId("customer-no-email")).toBeNull();
    await fireEvent.changeText(view.getByTestId("customer-name"), "Zeca");
    expect(view.getByText("Sem e-mail, o cliente só vê os agendamentos no app se a conta dele tiver o mesmo celular.")).toBeTruthy();
    await fireEvent.changeText(view.getByTestId("customer-email"), "z@x.com");
    expect(view.queryByTestId("customer-no-email")).toBeNull();
  });

  it("starts empty again each time the screen is opened", async () => {
    mockFocus.length = 0;
    const view = await renderForm();

    await typeName(view);
    await view.findByTestId("duplicate-customer");
    await act(async () => mockFocus[mockFocus.length - 1]());

    expect(view.getByTestId("customer-name").props.value).toBe("");
    expect(view.queryByTestId("duplicate-customer")).toBeNull();
  });

  it("ignores a second press on customer-save in the same frame (with email and name-only) and on duplicate-create", async () => {
    let resolveLookup!: (value: typeof joao[]) => void;
    jest.mocked(findCustomersByName).mockReturnValue(new Promise((resolve) => { resolveLookup = resolve; }));
    const view = await renderForm();

    await fireEvent.changeText(view.getByTestId("customer-name"), "joao da silva");
    await waitFor(() => expect(view.getByTestId("customer-save").props.accessibilityState?.disabled).toBeFalsy());
    const saveButton = view.getByTestId("customer-save");

    await act(async () => {
      fireEvent.press(saveButton);
      fireEvent.press(saveButton);
    });
    expect(findCustomersByName).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("customer-save").props.accessibilityState?.disabled).toBe(true);

    await act(async () => { resolveLookup([joao]); });
    const createAnyway = await view.findByTestId("duplicate-create");

    await act(async () => {
      fireEvent.press(createAnyway);
      fireEvent.press(createAnyway);
    });
    await waitFor(() => expect(createCustomer).toHaveBeenCalledTimes(1));
    await view.unmount();

    jest.clearAllMocks();
    jest.mocked(listOwnerCustomers).mockResolvedValue([]);
    const emailView = await renderForm();
    await fireEvent.changeText(emailView.getByTestId("customer-email"), "j@x.com");
    await fireEvent.changeText(emailView.getByTestId("customer-name"), "joao da silva");
    await waitFor(() => expect(emailView.getByTestId("customer-save").props.accessibilityState?.disabled).toBeFalsy());
    const emailSave = emailView.getByTestId("customer-save");

    await act(async () => {
      fireEvent.press(emailSave);
      fireEvent.press(emailSave);
    });
    await waitFor(() => expect(createCustomer).toHaveBeenCalledTimes(1));
  });

  it("looks up a changed phone on submit and, when the server still refuses it, says so without naming whose it is", async () => {
    mockParams = { id: "c5" };
    jest.mocked(listOwnerCustomers).mockResolvedValue([{ active: true, archivedAt: null, email: null, fullName: "Bia", id: "c5", phone: null, shopId: "shop1", userId: null }]);
    jest.mocked(updateCustomer).mockRejectedValueOnce(new PhoneOwnerError("CUSTOMER_PHONE_IN_USE", "Ana Souza", "dup"));
    const view = await renderForm();

    await fireEvent.changeText(view.getByTestId("customer-phone"), "81911112222");
    await fireEvent.press(view.getByTestId("customer-save"));

    await waitFor(() => expect(view.getByText("Este número já pertence a outro cliente. Informe outro número ou salve sem telefone.")).toBeTruthy());
    expect(view.queryByText(/Ana Souza/)).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith("lookup_contact", { p_shop: "shop1", p_term: "81911112222" });
  });
});
