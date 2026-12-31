import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockShop = { address_cep: "01310100", address_city: "Recife", address_city_ibge: null, address_complement: null, address_district: "Boa Viagem", address_number: "10", address_state: "PE", address_street: "Rua A", bookingWindowDays: 30, categories: [] as string[], coverPath: null as string | null, coverThumbPath: null, description: null as string | null, hubVisible: true, id: "s1", logoPath: null, name: "Studio Lua", phone: "11999990000", ready: true, selfBooking: true, slug: "studio-lua", whatsapp: null };
let mockParams: Record<string, string> = {};
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => {
  const base = (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock();

  return {
    ...base,
    useLocalSearchParams: () => mockParams,
    useRouter: () => ({ ...(base.useRouter as () => Record<string, unknown>)(), replace: (...args: unknown[]) => mockReplace(...args) }),
  };
});
let mockGeneration = 0;
jest.mock("../../src/lib/navigation/use-fresh-on-focus", () => ({ useFreshOnFocus: () => ({ generation: mockGeneration, restart: jest.fn() }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: { storage: { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn/${path}` } }) }) } } }) }));
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: mockShop }) }));
jest.mock("../../src/features/shops/api", () => ({ updateShopProfile: jest.fn() }));
jest.mock("../../src/features/shops/cep", () => ({ lookupCep: jest.fn().mockResolvedValue({ status: "not-found" }), mergeCepResult: jest.fn() }));
jest.mock("../../src/features/shops/shop-photos", () => ({ ...jest.requireActual("../../src/features/shops/shop-photos"), uploadShopPhoto: jest.fn() }));
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ manipulateAsync: jest.fn(), SaveFormat: { JPEG: "jpeg" } }));

import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

import ShopProfileScreen from "../../app/(owner)/shop-profile";
import { lookupCep, mergeCepResult } from "../../src/features/shops/cep";
import { updateShopProfile } from "../../src/features/shops/api";
import { uploadShopPhoto } from "../../src/features/shops/shop-photos";
import i18n from "../../src/i18n";

const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, React.createElement(ShopProfileScreen)));

describe("Perfil do estabelecimento", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    Object.assign(mockShop, { categories: [], coverPath: null, description: null, hubVisible: true });
    jest.mocked(updateShopProfile).mockResolvedValue(undefined);
    jest.mocked(uploadShopPhoto).mockResolvedValue(undefined);
  });

  it("shows what is missing for the hub, without claiming the business is already visible", async () => {
    const view = await show();

    expect(view.getByTestId("hub-missing-notice")).toBeTruthy();
    expect(view.getByText("Em breve o Zenc terá uma página onde clientes encontram estabelecimentos. Para aparecer nela, falta: foto, categoria.")).toBeTruthy();
  });

  it("says the profile is ready when nothing is missing, and nothing at all with the switch off", async () => {
    Object.assign(mockShop, { categories: ["nails"], coverPath: "s1/cover-1.jpg" });
    const ready = await show();

    expect(ready.getByText("Perfil pronto para a página de estabelecimentos.")).toBeTruthy();
    await fireEvent(ready.getByTestId("profile-hub-visible"), "valueChange", false);
    expect(ready.queryByTestId("hub-missing-notice")).toBeNull();
  });

  it("saves name, description, categories, the switch, address and contacts", async () => {
    const view = await show();

    await fireEvent.changeText(view.getByTestId("profile-name"), "Studio Lua Nova");
    await fireEvent.changeText(view.getByTestId("profile-description"), "Unhas em gel");
    expect(view.getByText("12/300")).toBeTruthy();
    await fireEvent.press(view.getByTestId("profile-category-nails"));
    await fireEvent.press(view.getByTestId("profile-category-spa"));
    await fireEvent.press(view.getByTestId("profile-category-spa"));
    expect(view.getByTestId("profile-category-nails").props.accessibilityState.checked).toBe(true);
    await fireEvent.press(view.getByTestId("profile-save"));

    await waitFor(() => expect(updateShopProfile).toHaveBeenCalledWith(expect.anything(), "s1", expect.objectContaining({ categories: ["nails"], description: "Unhas em gel", hubVisible: true, name: "Studio Lua Nova", phone: "11999990000", address: expect.objectContaining({ street: "Rua A" }) })));
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("does not save without a name", async () => {
    const view = await show();

    await fireEvent.changeText(view.getByTestId("profile-name"), "  ");
    await fireEvent.press(view.getByTestId("profile-save"));
    expect(updateShopProfile).not.toHaveBeenCalled();
    expect(view.getByText("Informe o nome do estabelecimento.")).toBeTruthy();
  });

  it("returns to the setup checklist when it was opened from it", async () => {
    mockParams = { from: "setup" };
    const view = await show();

    await fireEvent.press(view.getByTestId("profile-save"));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/setup"));
  });

  it("says the logo is kept for later, not shown to customers yet", async () => {
    const view = await show();

    expect(view.getByText("Guardamos para uso futuro. Os clientes ainda não veem o logo.")).toBeTruthy();
  });

  it("crops the chosen cover to 16:9, makes the thumbnail and uploads both", async () => {
    const big = "A".repeat(4000);

    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ assets: [{ height: 3000, uri: "file://a.jpg", width: 4000 }], canceled: false } as never);
    jest.mocked(ImageManipulator.manipulateAsync).mockResolvedValue({ base64: big } as never);
    const view = await show();

    await act(async () => void fireEvent.press(view.getByTestId("profile-cover-pick")));
    await waitFor(() => expect(uploadShopPhoto).toHaveBeenCalled());
    // iOS only offers a square editor (aspect is Android only): editing there would cut the cover twice.
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(expect.objectContaining({ allowsEditing: false }));
    const crop = { crop: { height: 2250, originX: 0, originY: 375, width: 4000 } };

    expect(ImageManipulator.manipulateAsync).toHaveBeenNthCalledWith(1, "file://a.jpg", [crop, { resize: { width: 1280 } }], expect.objectContaining({ compress: 0.8, format: "jpeg" }));
    expect(ImageManipulator.manipulateAsync).toHaveBeenNthCalledWith(2, "file://a.jpg", [crop, { resize: { width: 640 } }], expect.anything());
    expect(jest.mocked(uploadShopPhoto).mock.calls[0][2].files.map((file) => [file.column, file.kind])).toEqual([["cover_path", "cover"], ["cover_thumb_path", "cover-thumb"]]);
  });

  it("opens with what the business already has", async () => {
    Object.assign(mockShop, { categories: ["braids"], description: "Tranças com hora marcada" });
    const view = await show();

    expect(view.getByTestId("profile-name").props.value).toBe("Studio Lua");
    expect(view.getByTestId("profile-description").props.value).toBe("Tranças com hora marcada");
    expect(view.getByTestId("profile-category-braids").props.accessibilityState.checked).toBe(true);
    expect(view.getByTestId("profile-category-spa").props.accessibilityState.checked).toBe(false);
    expect(view.getByTestId("shop-cep").props.value).toBe("01310-100");
    expect(view.getByTestId("shop-street").props.value).toBe("Rua A");
    expect(view.getByTestId("shop-phone").props.value).toBe("(11) 99999-0000");
  });

  it("a typed CEP fills the address; an unknown one says so and keeps what was typed", async () => {
    jest.mocked(lookupCep).mockResolvedValueOnce({ address: {}, status: "found" } as never);
    jest.mocked(mergeCepResult).mockImplementation((address) => ({ ...address, city: "São Paulo", street: "Avenida Paulista" }));
    const view = await show();

    await fireEvent.changeText(view.getByTestId("shop-cep"), "04000000");
    await waitFor(() => expect(view.getByTestId("shop-street").props.value).toBe("Avenida Paulista"));
    expect(view.getByTestId("shop-city").props.value).toBe("São Paulo");

    jest.mocked(lookupCep).mockResolvedValueOnce({ status: "not-found" });
    await fireEvent.changeText(view.getByTestId("shop-cep"), "99999999");
    expect(await view.findByText("CEP não encontrado, preencha o endereço.")).toBeVisible();
    expect(view.getByTestId("shop-street").props.value).toBe("Avenida Paulista");
  });

  // The screen is a hidden tab: it stays mounted, so coming back must read the business again, not keep what was there.
  it("starts over from the business data each time it is focused again", async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const tree = () => React.createElement(QueryClientProvider, { client }, React.createElement(ShopProfileScreen));
    const view = await render(tree());

    await fireEvent.changeText(view.getByTestId("profile-name"), "digitado e não salvo");
    mockShop.name = "Nome salvo por outro sócio";
    mockGeneration += 1;
    await view.rerender(tree());

    expect(view.getByTestId("profile-name").props.value).toBe("Nome salvo por outro sócio");
    mockShop.name = "Studio Lua";
  });

  it("shows the whole logo, not a crop of it", async () => {
    Object.assign(mockShop, { logoPath: "s1/logo-1.png" });
    const view = await show();

    expect(view.getByTestId("profile-logo").props.resizeMode).toBe("contain");
    Object.assign(mockShop, { logoPath: null });
  });

  it("renders the top band with back arrow", async () => {
    const view = await show();

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    await fireEvent.press(view.getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
