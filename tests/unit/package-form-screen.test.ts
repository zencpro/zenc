import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import PackageFormScreen from "../../app/(owner)/package-form";
import { listPackages } from "../../src/features/packages/api";
import { useOwnerServiceCatalog } from "../../src/features/services/use-owner-catalog";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock());
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1", error: null, isLoading: false }) }));
jest.mock("../../src/features/packages/api", () => ({ listPackages: jest.fn(), savePackage: jest.fn(), setPackageActive: jest.fn() }));
jest.mock("../../src/features/services/use-owner-catalog", () => ({ useOwnerServiceCatalog: jest.fn() }));

const service = (id: string, name: string) => ({ active: true, description: null, durationMinutes: 30, id, isStandard: false, name, priceCents: 5000 });

describe("package form warns about a service nobody performs", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("shows the hint on a chosen service without a professional, not on the others, and does not block", async () => {
    jest.mocked(listPackages).mockResolvedValue([]);
    jest.mocked(useOwnerServiceCatalog).mockReturnValue({
      catalog: {
        data: {
          professionalServices: [{ active: true, id: "ps1", professionalId: "b1", serviceId: "sA" }],
          professionals: [{ active: true, id: "b1", name: "Ana" }],
          services: [service("sA", "Corte"), service("sB", "Corte + barba")],
        },
        error: null,
        isLoading: false,
      },
      shop: { data: "shop1", isLoading: false },
      shopId: "shop1",
    } as never);
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(PackageFormScreen)));

    await waitFor(() => expect(view.getByTestId("package-service-sB")).toBeTruthy());
    expect(view.queryByTestId("package-unserved-sB")).toBeNull();
    await fireEvent.press(view.getByTestId("package-service-sB"));
    await fireEvent.press(view.getByTestId("package-service-sA"));

    expect(view.getByTestId("package-unserved-sB")).toHaveTextContent("Nenhum profissional faz Corte + barba. Ative o serviço para um profissional ou torne-o padrão.");
    expect(view.queryByTestId("package-unserved-sA")).toBeNull();
    expect(view.getByTestId("package-save").props.accessibilityState?.disabled ?? false).toBe(false);
  });
});
