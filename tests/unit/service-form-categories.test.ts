import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockSet = jest.fn();
const mockBack = jest.fn();
const mockNavigate = jest.fn();
let mockId: string | undefined;

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => {
  const base = (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock();

  return {
    ...base,
    useGlobalSearchParams: () => ({ id: mockId }),
    useLocalSearchParams: () => ({ id: mockId }),
    useRouter: () => ({ ...(base.useRouter as () => Record<string, unknown>)(), navigate: mockNavigate }),
  };
});
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/setup/from-setup", () => ({ useFromSetup: () => ({ fromSetup: false, returnToSetup: jest.fn() }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/services/ServiceAssignments", () => ({ ServiceAssignments: () => null }));
jest.mock("../../src/features/services/api", () => ({
  createService: (...args: unknown[]) => mockCreate(...args),
  setServiceActive: jest.fn(),
  setServiceStandard: jest.fn(),
  updateService: (...args: unknown[]) => mockUpdate(...args),
}));
jest.mock("../../src/features/services/categories", () => ({ setServiceCategories: (...args: unknown[]) => mockSet(...args) }));
jest.mock("../../src/features/services/use-service-categories", () => {
  const data = [
    { id: "a", name: "Corte", position: 1, serviceIds: ["s1"] },
    { id: "b", name: "Barba", position: 2, serviceIds: ["s1"] },
  ];

  return { useServiceCategories: () => ({ data }) };
});
// The picker has its own test: here it shows what it receives and picks "b" only.
jest.mock("../../src/features/services/CategoryPicker", () => {
  const { Pressable, Text } = jest.requireActual("react-native");
  const { createElement } = jest.requireActual("react");

  return {
    CategoryPicker: ({ onChange, saveLabel, value }: { onChange: (ids: string[]) => void; saveLabel: string; value: string[] }) =>
      createElement(Pressable, { accessibilityHint: saveLabel, onPress: () => onChange(["b"]), testID: "picker" }, createElement(Text, null, value.join("+"))),
  };
});
jest.mock("../../src/features/services/use-owner-catalog", () => {
  const catalog = {
    data: { professionalServices: [], professionals: [], services: [{ active: true, archivedAt: null, description: null, durationMinutes: 30, id: "s1", isStandard: false, name: "Corte + barba", priceCents: 5000, priceOnRequest: false }] },
    error: null,
    isLoading: false,
  };

  return { useOwnerServiceCatalog: () => ({ catalog, shop: { isLoading: false }, shopId: "shop-1" }) };
});

import OwnerServiceFormScreen from "../../app/(owner)/service-form";
import i18n from "../../src/i18n";

const open = async () => {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerServiceFormScreen)));
  await waitFor(() => expect(view.getByTestId("service-save")).toBeTruthy());

  return view;
};

describe("the service form and its categories", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockId = "s1";
    mockCreate.mockResolvedValue({ id: "s9" });
    mockUpdate.mockResolvedValue({ id: "s1" });
    mockSet.mockResolvedValue(undefined);
  });

  it("shows the service's categories and leaves them alone when they were not touched", async () => {
    const view = await open();

    expect(view.getByTestId("picker")).toHaveTextContent("a+b");
    await fireEvent.press(view.getByTestId("service-save"));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("names the form's own button to the picker: save when editing, add when creating", async () => {
    expect((await open()).getByTestId("picker").props.accessibilityHint).toBe("Salvar serviço");

    mockId = undefined;
    expect((await open()).getByTestId("picker").props.accessibilityHint).toBe("Adicionar serviço");
  });

  it("saves a changed choice together with the form", async () => {
    const view = await open();

    await fireEvent.press(view.getByTestId("picker"));
    expect(view.getByTestId("picker")).toHaveTextContent("b");
    await fireEvent.press(view.getByTestId("service-save"));

    await waitFor(() => expect(mockSet).toHaveBeenCalledWith({}, "s1", ["b"]));
  });

  it("links a new service to the chosen categories", async () => {
    mockId = undefined;
    const view = await open();

    await fireEvent.changeText(view.getByTestId("service-name"), "Combo");
    await fireEvent.press(view.getByTestId("picker"));
    await fireEvent.press(view.getByTestId("service-save"));

    await waitFor(() => expect(mockSet).toHaveBeenCalledWith({}, "s9", ["b"]));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { saved: "1" }, pathname: "/services" }));
  });

  it("says when a new service was created without its categories, and a second tap cannot create it again", async () => {
    mockId = undefined;
    mockSet.mockRejectedValue(new Error("offline"));
    const view = await open();

    await fireEvent.changeText(view.getByTestId("service-name"), "Combo");
    await fireEvent.press(view.getByTestId("picker"));
    await fireEvent.press(view.getByTestId("service-save"));

    await waitFor(() => expect(view.getByTestId("service-toast")).toHaveTextContent(/Serviço criado, mas as categorias não foram salvas/));
    expect(view.getByTestId("service-save")).toBeDisabled();
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
