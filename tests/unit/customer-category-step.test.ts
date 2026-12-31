import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockRedirect = jest.fn();
const mockCategories = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => (mockRedirect(href), null),
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ dismissTo: jest.fn(), push: mockPush }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/booking/use-booking-shop-id", () => ({ useBookingShopId: () => "shop-1" }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: (...args: unknown[]) => mockCategories(...args) }));
jest.mock("../../src/features/services/use-professional-services", () => {
  const service = (n: number, name: string) => ({ durationMinutes: 30, name, priceCents: 4000, priceOnRequest: false, professionalServiceId: `ps${n}`, serviceId: `s${n}` });
  const data = [service(1, "Corte"), service(2, "Navalha"), service(3, "Barba completa")];

  return { useProfessionalServices: () => ({ data, error: null, isLoading: false }) };
});

import BookCategoryScreen from "../../app/(customer)/(tabs)/book/category";
import BookServiceScreen from "../../app/(customer)/(tabs)/book/service";
import i18n from "../../src/i18n";

const categories = [
  { id: "c2", name: "Barba", position: 1, serviceIds: ["s3", "s1"] },
  { id: "c1", name: "Cabelo", position: 2, serviceIds: ["s1"] },
  { id: "c9", name: "Vazia", position: 3, serviceIds: [] },
];
const open = (screen: React.ComponentType) =>
  render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(screen)));
const ids = (view: Awaited<ReturnType<typeof open>>, prefix: RegExp) =>
  view.queryAllByTestId(prefix).map((node) => node.props.testID).filter((id, i, all) => all.indexOf(id) === i);

describe("the customer's Category step", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = { professionalId: "pro1" };
    mockCategories.mockResolvedValue(categories);
  });

  it("shows a card per category with its count, in the owner's order, then Outros and Ver todos", async () => {
    const view = await open(BookCategoryScreen);

    await waitFor(() => expect(view.getByTestId("category-card-c2")).toHaveTextContent("Barba · 2 serviços"));
    expect(ids(view, /^category-card-/)).toEqual(["category-card-c2", "category-card-c1", "category-card-other", "category-card-all"]);
    expect(view.getByTestId("category-card-c1")).toHaveTextContent("Cabelo · 1 serviço");
    expect(view.getByTestId("category-card-other")).toHaveTextContent("Outros · 1 serviço");
    expect(view.getByTestId("category-card-all")).toHaveTextContent("Ver todos os serviços");
    expect(view.getByTestId("step-label").props.children).toContain("Passo 2 de 7");

    await fireEvent.press(view.getByTestId("category-card-c1"));
    expect(mockPush).toHaveBeenCalledWith("/book/service?shopId=shop-1&professionalId=pro1&categoryId=c1");
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it.each([
    ["nothing is categorised", () => mockCategories.mockResolvedValue([])],
    ["the categories cannot be loaded", () => mockCategories.mockRejectedValue(new Error("offline"))],
  ])("is replaced by the service step when %s", async (_name, arrange) => {
    arrange();
    await open(BookCategoryScreen);

    await waitFor(() => expect(mockRedirect).toHaveBeenCalledWith("/book/service?shopId=shop-1&professionalId=pro1"));
  });

  it("does not wait for the read's retries: after the first failure the booking goes on without categories", async () => {
    mockCategories.mockRejectedValue(new Error("offline"));
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: 3, retryDelay: 60_000 } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(BookCategoryScreen)));

    await waitFor(() => expect(mockRedirect).toHaveBeenCalledWith("/book/service?shopId=shop-1&professionalId=pro1"));
    await view.unmount();
    client.clear();
  });

  it("the service step then lists that category flat and alphabetical, and keeps it in the address", async () => {
    mockParams = { categoryId: "c2", professionalId: "pro1" };
    const view = await open(BookServiceScreen);

    await waitFor(() => expect(ids(view, /^service-card-/)).toEqual(["service-card-ps3", "service-card-ps1"]));
    expect(view.queryAllByTestId(/^category-c/)).toHaveLength(0);
    expect(view.getByTestId("step-label").props.children).toContain("Passo 3 de 7");
    await fireEvent.press(view.getByTestId("service-card-ps1"));
    expect(mockPush).toHaveBeenCalledWith("/book/date?shopId=shop-1&professionalId=pro1&professionalServiceId=ps1&categoryId=c2");
  });

  it("Ver todos lists every service once", async () => {
    mockParams = { categoryId: "all", professionalId: "pro1" };
    const view = await open(BookServiceScreen);

    await waitFor(() => expect(ids(view, /^service-card-/)).toEqual(["service-card-ps3", "service-card-ps1", "service-card-ps2"]));
  });

  it("without categories the service step is as before, with one step fewer", async () => {
    mockCategories.mockResolvedValue([]);
    const view = await open(BookServiceScreen);

    await waitFor(() => expect(mockCategories).toHaveBeenCalled());
    await waitFor(() => expect(ids(view, /^service-card-/)).toEqual(["service-card-ps1", "service-card-ps2", "service-card-ps3"]));
    expect(view.getByTestId("step-label").props.children).toContain("Passo 2 de 6");
  });
});
