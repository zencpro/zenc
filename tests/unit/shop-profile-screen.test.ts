import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockShop = { address_cep: "01310100", address_city: "Recife", address_city_ibge: null, address_complement: null, address_district: "Boa Viagem", address_number: "10", address_state: "PE", address_street: "Rua A", bookingWindowDays: 30, categories: [] as string[], coverPath: null as string | null, coverThumbPath: null, description: null as string | null, hubVisible: true, id: "s1", logoPath: null, name: "Studio Lua", phone: "11999990000", ready: true, selfBooking: true, slug: "studio-lua", whatsapp: null };
let mockParams: Record<string, string> = {};
const mockReplace = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({ useLocalSearchParams: () => mockParams, useRouter: () => ({ replace: mockReplace }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: { storage: { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn/${path}` } }) }) } } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: mockShop }) }));
jest.mock("../../src/features/shops/api", () => ({ updateShopProfile: jest.fn() }));
jest.mock("../../src/features/shops/cep", () => ({ lookupCep: jest.fn().mockResolvedValue({ status: "not-found" }), mergeCepResult: jest.fn() }));
jest.mock("../../src/features/shops/shop-photos", () => ({ ...jest.requireActual("../../src/features/shops/shop-photos"), uploadShopPhoto: jest.fn() }));
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-image-manipulator", () => ({ manipulateAsync: jest.fn(), SaveFormat: { JPEG: "jpeg" } }));

import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

import ShopProfileScreen from "../../app/(owner)/shop-profile";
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
    expect(view.getByText("Em breve o Zenc terá uma página onde clientes encontram estabelecimentos. Para aparecer nela, falta: foto de capa, categoria.")).toBeTruthy();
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
    const crop = { crop: { height: 2250, originX: 0, originY: 375, width: 4000 } };

    expect(ImageManipulator.manipulateAsync).toHaveBeenNthCalledWith(1, "file://a.jpg", [crop, { resize: { width: 1280 } }], expect.objectContaining({ compress: 0.8, format: "jpeg" }));
    expect(ImageManipulator.manipulateAsync).toHaveBeenNthCalledWith(2, "file://a.jpg", [crop, { resize: { width: 640 } }], expect.anything());
    expect(jest.mocked(uploadShopPhoto).mock.calls[0][2].files.map((file) => [file.column, file.kind])).toEqual([["cover_path", "cover"], ["cover_thumb_path", "cover-thumb"]]);
  });
});
