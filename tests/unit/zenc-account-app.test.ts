import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
let mockProfile: Record<string, unknown> = {};
const mockShop = { id: "shop1", name: "Studio", phone: null, ready: true, selfBooking: true, whatsapp: null };
const mockSupabase = { rpc: (...args: unknown[]) => mockRpc(...args) };
const mockSession = { user: { email: "m@x.com", id: "u1" } };
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Stack = () => require("react").createElement(require("react-native").View, { testID: "stack" });

  Stack.Screen = () => null;

  return { Stack, useFocusEffect: () => undefined, useGlobalSearchParams: () => mockParams, useLocalSearchParams: () => mockParams, usePathname: () => "/customer-form", useRouter: () => ({ push: jest.fn(), setParams: jest.fn() }), useSegments: () => [] };
});
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ manipulateAsync: jest.fn(), SaveFormat: { JPEG: "jpeg" } }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn(), useHardwareBack: () => undefined }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: mockSession, supabase: mockSupabase }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => {
  const value = () => ({ shop: mockShop, status: "ready" });
  return { useCurrentShop: value, useOptionalCurrentShop: value };
});
jest.mock("../../src/features/account/use-my-profile", () => ({ useMyProfile: () => ({ data: mockProfile }) }));
jest.mock("../../src/features/notifications/use-push-registration", () => ({ usePushRegistration: () => undefined }));
jest.mock("../../src/features/install/InstallPrompt", () => ({ InstallPrompt: () => null }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1", isLoading: false }) }));
jest.mock("../../src/features/customers/api", () => ({ createCustomer: jest.fn(), toCustomer: (row: unknown) => row, findCustomersByName: jest.fn().mockResolvedValue([]), listMyCustomers: jest.fn(), listOwnerCustomers: jest.fn(), updateCustomer: jest.fn() }));

import CustomerProfileScreen from "../../app/(customer)/(tabs)/profile";
import CustomerLayout from "../../app/(customer)/_layout";
import AccountScreen from "../../app/(customer)/me/account";
import OwnerCustomerFormScreen from "../../app/(owner)/customer-form";
import { listMyCustomers, listOwnerCustomers, updateCustomer } from "../../src/features/customers/api";
import i18n from "../../src/i18n";
import { toDomainError } from "../../src/lib/errors/domain-errors";

const show = (screen: React.ComponentType) => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, React.createElement(screen)));
const record = { active: true, archivedAt: null, confirmedAt: null, email: "m@x.com", fullName: "Nome digitado pela loja", id: "c1", phone: "8133334444", shopId: "shop1", userId: "u1" };

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockProfile = { fullName: "Marina Alves", nickname: null, phone: "81999991234", role: "customer", userId: "u1" };
  mockRpc.mockResolvedValue({ data: { active: true, full_name: "x", id: "c1", shop_id: "shop1", user_id: "u1" }, error: null });
  jest.mocked(listMyCustomers).mockResolvedValue([record]);
  jest.mocked(listOwnerCustomers).mockResolvedValue([record]);
});

describe("the account is the source on the customer's own screens", () => {
  it("shows name and phone from the account, not from the shop's record", async () => {
    const view = await show(AccountScreen);

    await waitFor(() => expect(view.getByTestId("profile-name").props.value).toBe("Marina Alves"));
    expect(view.getByTestId("profile-phone").props.value).toBe("(81) 99999-1234");
  });

  it("falls back to the record's phone only when the account has none", async () => {
    mockProfile = { ...mockProfile, phone: null };
    const view = await show(AccountScreen);

    await waitFor(() => expect(view.getByTestId("profile-phone").props.value).toBe("(81) 3333-4444"));
  });

  it("saves without any record in the shop", async () => {
    jest.mocked(listMyCustomers).mockResolvedValue([]);
    const view = await show(AccountScreen);

    await fireEvent.press(view.getByTestId("profile-save"));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("update_my_profile", { p_full_name: "Marina Alves", p_nickname: null, p_phone: "81999991234" }));
  });

  it("says on the field that a number is not one, and saves nothing", async () => {
    const view = await show(AccountScreen);

    await waitFor(() => expect(view.getByTestId("profile-name").props.value).toBe("Marina Alves"));
    await fireEvent.changeText(view.getByTestId("profile-phone"), "81000000");
    await fireEvent.press(view.getByTestId("profile-save"));
    expect(view.getByText("Informe DDD + número")).toBeTruthy();
    expect(mockRpc).not.toHaveBeenCalledWith("update_my_profile", expect.anything());
    await fireEvent.changeText(view.getByTestId("profile-phone"), "8133334444");
    expect(view.queryByText("Informe DDD + número")).toBeNull();
  });

  it("keeps what is being typed when the shop's record arrives later", async () => {
    let arrive: (rows: never[]) => void = () => undefined;
    jest.mocked(listMyCustomers).mockReturnValue(new Promise((resolve) => { arrive = resolve as never; }));
    const view = await show(AccountScreen);

    await waitFor(() => expect(view.getByTestId("profile-name").props.value).toBe("Marina Alves"));
    await fireEvent.changeText(view.getByTestId("profile-name"), "Marina Souza");
    await fireEvent.changeText(view.getByTestId("profile-phone"), "81000000");
    await act(async () => { arrive([record] as never[]); await new Promise((resolve) => setTimeout(resolve, 20)); });

    expect(view.getByTestId("profile-name").props.value).toBe("Marina Souza");
    expect(view.getByTestId("profile-phone").props.value).not.toBe("(81) 99999-1234");
  });

  it("still saves a number stored before the rule, sent back unchanged", async () => {
    mockProfile = { ...mockProfile, phone: "14155550100" };
    const view = await show(AccountScreen);

    await waitFor(() => expect(view.getByTestId("profile-name").props.value).toBe("Marina Alves"));
    await fireEvent.press(view.getByTestId("profile-save"));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("update_my_profile", expect.objectContaining({ p_phone: "14155550100" })));
  });

  it("names the person by the account in the profile menu", async () => {
    const view = await show(CustomerProfileScreen);

    // Long enough for the shop's record to arrive, if the screen still reads it.
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(view.getByText("Marina Alves")).toBeTruthy();
    expect(view.queryByText("Nome digitado pela loja")).toBeNull();
  });

  it("explains a taken phone and a field the account owns", () => {
    expect(toDomainError({ code: "P0066" }).code).toBe("PHONE_TAKEN");
    expect(toDomainError({ code: "P0067" }).code).toBe("ACCOUNT_OWNED");
    expect(i18n.t("errors.codes.PHONE_TAKEN")).toBe("Este número já está em outra conta. Se ele é seu, fale com a Zenc (contato@zencpro.com.br).");
    expect(i18n.t("errors.codes.ACCOUNT_OWNED")).toBe("O cliente altera esses dados na conta Zenc.");
  });

  it.each([
    ["P0068", "LINK_UNCONFIRMED", "Isto foi marcado pelo estabelecimento. Para mudar, fale com o estabelecimento."],
    ["P0069", "PHONE_CHANGE_LIMIT", "Limite atingido: até 3 números recusados por dia e 1 troca por dia (3 em 30 dias). Tente mais tarde ou fale com a Zenc (contato@zencpro.com.br)."],
  ])("explains %s", (sql, code, text) => {
    expect(toDomainError({ code: sql }).code).toBe(code);
    expect(i18n.t(`errors.codes.${code}` as never)).toBe(text);
  });

  it("claims the walk-in history once when the customer area opens", async () => {
    const view = await show(CustomerLayout);

    await view.findByTestId("stack");
    expect(mockRpc.mock.calls.filter(([name]) => name === "claim_my_records")).toHaveLength(1);
  });

  it("opens the customer area even when the claim fails", async () => {
    mockRpc.mockImplementation((name: string) => Promise.resolve(name === "claim_my_records" ? { data: null, error: { code: "XX000" } } : { data: { id: "c1", shop_id: "shop1" }, error: null }));
    const view = await show(CustomerLayout);

    expect(await view.findByTestId("stack")).toBeTruthy();
  });
});

describe("the owner's customer form", () => {
  it("locks name, e-mail and phone of a confirmed customer and says who changes them", async () => {
    mockParams = { id: "c1" };
    jest.mocked(listOwnerCustomers).mockResolvedValue([{ ...record, confirmedAt: "2026-12-01T00:00:00Z" }]);
    const view = await show(OwnerCustomerFormScreen);

    await waitFor(() => expect(view.getByTestId("customer-name").props.value).toBe("Nome digitado pela loja"));
    for (const field of ["customer-name", "customer-email", "customer-phone"]) expect(view.getByTestId(field).props.editable).toBe(false);
    expect(view.getByText("O cliente altera esses dados na conta Zenc.")).toBeTruthy();
    // Above the fields: it is read before trying to type in them.
    const tree = JSON.stringify(view.toJSON());

    expect(tree.indexOf("customer-account-owned")).toBeLessThan(tree.indexOf("customer-name"));
    expect(view.queryByTestId("customer-save")).toBeNull();
    expect(updateCustomer).not.toHaveBeenCalled();
  });

  it("leaves an unconfirmed one editable", async () => {
    mockParams = { id: "c1" };
    const view = await show(OwnerCustomerFormScreen);

    await waitFor(() => expect(view.getByTestId("customer-name").props.value).toBe("Nome digitado pela loja"));
    expect(view.getByTestId("customer-name").props.editable).not.toBe(false);
    expect(view.getByTestId("customer-save")).toBeTruthy();
  });
});
