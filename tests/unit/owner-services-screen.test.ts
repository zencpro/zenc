import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockList = jest.fn();
const mockCatalog = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/setup/from-setup", () => ({ useFromSetup: () => ({ carry: (params: object) => params }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: (...args: unknown[]) => mockList(...args) }));
jest.mock("../../src/features/services/use-owner-catalog", () => ({ useOwnerServiceCatalog: () => mockCatalog() }));

import OwnerServicesScreen from "../../app/(owner)/services";
import i18n from "../../src/i18n";

const service = (id: string, name: string, over: object = {}) => ({ active: true, archivedAt: null, categoryId: null, description: null, durationMinutes: 30, id, isStandard: false, name, priceCents: 4000, priceOnRequest: false, shopId: "shop-1", ...over });
const professional = (id: string, name: string) => ({ active: true, avatarUrl: null, id, name });
const assignment = (professionalId: string, serviceId: string, active = true) => ({ active, id: `${professionalId}-${serviceId}`, professionalId, serviceId });

function catalogOf(data: object) {
  mockCatalog.mockReturnValue({ catalog: { data, error: null, isLoading: false }, shop: { data: "shop-1", error: null, isLoading: false }, shopId: "shop-1" });
}

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerServicesScreen)));
}

describe("owner services list", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockList.mockResolvedValue([]);
  });

  it("says who does each service, with their pictures", async () => {
    catalogOf({
      professionalServices: [assignment("ana", "s1"), assignment("joao", "s1")],
      professionals: [professional("ana", "Ana"), professional("joao", "João")],
      services: [service("s1", "Corte")],
    });
    const view = await open();

    expect(view.getByTestId("owner-service-s1")).toHaveTextContent(/Feito por: Ana, João/);
    expect(view.getAllByTestId(/^service-by-s1-/)).toHaveLength(2);
    expect(view.queryByTestId("service-no-one-s1")).toBeNull();
  });

  it("warns when nobody does it: an assignment turned off does not count, standard or not", async () => {
    catalogOf({
      professionalServices: [assignment("ana", "s1", false)],
      professionals: [professional("ana", "Ana")],
      services: [service("s1", "Corte", { isStandard: true })],
    });
    const view = await open();

    expect(view.getByTestId("service-no-one-s1")).toHaveTextContent("Nenhum profissional faz este serviço");
    expect(view.getByTestId("owner-service-s1")).not.toHaveTextContent(/Feito por/);
  });

  it("says nothing about an archived service", async () => {
    catalogOf({ professionalServices: [], professionals: [], services: [service("s1", "Corte", { active: false })] });
    const view = await open();

    expect(view.queryByTestId("service-no-one-s1")).toBeNull();
    expect(view.getByTestId("owner-service-s1")).not.toHaveTextContent(/Feito por|Nenhum profissional/);
  });

  it("shows the categories as sections, in their order, with Outros last", async () => {
    mockList.mockResolvedValue([
      { id: "c2", name: "Barba", position: 1, serviceIds: ["s2"] },
      { id: "c1", name: "Cabelo", position: 2, serviceIds: ["s1"] },
    ]);
    catalogOf({ professionalServices: [], professionals: [], services: [service("s1", "Corte"), service("s2", "Navalha"), service("s3", "Pigmentação")] });
    const view = await open();

    await waitFor(() => expect(view.getByTestId("category-c2")).toHaveTextContent("Barba"));
    expect(view.getAllByTestId(/^(category-|owner-service-)/).map((node) => node.props.testID)).toEqual([
      "category-c2", "owner-service-s2", "category-c1", "owner-service-s1", "category-other", "owner-service-s3",
    ]);
    expect(view.getByTestId("category-other")).toHaveTextContent("Outros");
  });
});
