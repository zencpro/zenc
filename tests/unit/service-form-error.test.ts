import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockMaybeSingle = jest.fn();
const mockUpdate = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({ id: "22222222-2222-4222-8222-222222222222" }), useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/setup/from-setup", () => ({ useFromSetup: () => ({ fromSetup: false, returnToSetup: jest.fn() }) }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ supabase: { from: () => ({ update: (values: unknown) => (mockUpdate(values), { eq: () => ({ select: () => ({ maybeSingle: mockMaybeSingle }) }) }) }) } }),
}));
jest.mock("../../src/features/services/ServiceAssignments", () => ({ ServiceAssignments: () => null }));
jest.mock("../../src/features/services/CategoryPicker", () => ({ CategoryPicker: () => null }));
jest.mock("../../src/features/services/use-owner-catalog", () => ({
  useOwnerServiceCatalog: () => ({
    catalog: {
      data: { professionalServices: [], professionals: [], services: [{ active: true, archivedAt: null, description: null, categoryId: "44444444-4444-4444-8444-444444444444", durationMinutes: 30, id: "22222222-2222-4222-8222-222222222222", isStandard: false, name: "Corte + barba", priceCents: 5000, priceOnRequest: false }] },
      error: null,
      isLoading: false,
    },
    shop: { isLoading: false },
    shopId: "11111111-1111-4111-8111-111111111111",
  }),
}));

import OwnerServiceFormScreen from "../../app/(owner)/service-form";
import i18n from "../../src/i18n";

type Node = { children?: Array<Node | string> | null; props?: { testID?: string } };
const order = (node: Node | string | null, out: string[] = []): string[] => {
  if (!node || typeof node === "string") return out;
  if (node.props?.testID) out.push(node.props.testID);
  for (const child of node.children ?? []) order(child, out);

  return out;
};

describe("saving a service that is refused", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("tells the owner why when a service in a package or plan is turned to 'A combinar', above the form where it is seen", async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: { code: "P0056", message: "SERVICE_PRICE_LOCKED" } });
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerServiceFormScreen)));

    await waitFor(() => expect(view.getByTestId("service-save")).toBeTruthy());
    await fireEvent.press(view.getByTestId("service-price-on-request"));
    await fireEvent.press(view.getByTestId("service-save"));

    await waitFor(() => expect(view.getByTestId("service-toast")).toHaveTextContent("Este serviço está em um plano ou pacote e não pode ficar com preço a combinar."));
    const ids = order(view.toJSON() as unknown as Node);

    expect(ids.indexOf("service-toast")).toBeLessThan(ids.indexOf("service-save"));
  });

  it("saving an edited service sends its category", async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: { code: "42501" } });
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerServiceFormScreen)));

    await waitFor(() => expect(view.getByTestId("service-save")).toBeTruthy());
    await fireEvent.press(view.getByTestId("service-save"));

    await waitFor(() => expect(mockUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ category_id: "44444444-4444-4444-8444-444444444444" })));
  });

  it("falls back to the generic message for any other failure", async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: { code: "42501", message: "permission denied" } });
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerServiceFormScreen)));

    await waitFor(() => expect(view.getByTestId("service-save")).toBeTruthy());
    await fireEvent.press(view.getByTestId("service-save"));

    await waitFor(() => expect(view.getByTestId("service-toast")).toHaveTextContent(i18n.t("owner.services.saveError")));
  });
});
