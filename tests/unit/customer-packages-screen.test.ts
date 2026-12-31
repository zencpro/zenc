import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockRpc = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => "/me/packages",
  useRouter: () => ({ push: mockPush, setParams: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1" } }) }));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));

import CustomerPackagesScreen from "../../app/(customer)/me/packages";
import i18n from "../../src/i18n";

const catalogue = [
  { active: true, description: "Dia da noiva", id: "p1", items: [{ price_cents: 5000, quantity: 1, service_id: "s1", service_name: "Corte" }, { price_cents: 3000, quantity: 3, service_id: "s2", service_name: "Barba" }], name: "Noiva", normal_cents: 14000, price_cents: 10000, validity_days: 60 },
];
const mine = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  activated_at: status === "pending" ? null : "2026-12-01T10:00:00Z", customer_id: "c1", customer_name: "Ana", expires_on: status === "active" ? "2027-02-15" : null, id, items: [],
  name: `Pacote ${id}`, no_show_count: 0, package_id: "p1", paid_at: null, price_cents: 10000, remaining_total: 3, status, total_units: 4, ...over,
});

const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(CustomerPackagesScreen)));
const answer = (listMine: unknown[], listCatalogue: unknown[] = catalogue) =>
  mockRpc.mockImplementation((name: string) => Promise.resolve({ data: name === "list_active_packages" ? listCatalogue : listMine, error: null }));

describe("customer packages screen", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => { mockRpc.mockReset(); mockPush.mockReset(); });

  it("shows the shop's catalogue and requests a package", async () => {
    answer([]);
    await show();

    expect(await screen.findByText("Noiva")).toBeTruthy();
    expect(screen.getByText("1× Corte")).toBeTruthy();
    expect(screen.getByText("3× Barba")).toBeTruthy();
    expect(screen.getByText("Válido por 60 dias")).toBeTruthy();
    expect(screen.getByTestId("package-price-p1")).toHaveTextContent("R$ 100,00");
    expect(screen.getByText("(-29%)")).toBeTruthy();
    fireEvent.press(screen.getByTestId("package-request-p1"));
    expect(mockPush).toHaveBeenCalledWith("/me/package-request?packageId=p1");
  });

  it("groups my packages: current (active, pending) first, then the history, without any payment information", async () => {
    answer([mine("a", "active"), mine("b", "pending"), mine("c", "completed"), mine("d", "ended"), mine("e", "expired")]);
    await show();

    expect(await screen.findByTestId("sold-package-a")).toBeTruthy();
    expect(screen.getByTestId("sold-status-b")).toHaveTextContent("Aguardando confirmação");
    expect(screen.getByTestId("sold-package-a")).toHaveTextContent(/faltam 3 serviços/);
    expect(screen.getByTestId("sold-package-a")).toHaveTextContent(/Válido até 15\/02\/2027/);
    expect(screen.getByText("Histórico")).toBeTruthy();
    for (const id of ["c", "d", "e"]) expect(screen.getByTestId(`sold-package-${id}`)).toBeTruthy();
    expect(screen.queryByText("Ana")).toBeNull();
    expect(screen.queryByText("A pagar")).toBeNull();
    expect(screen.queryByText("Pago")).toBeNull();
    fireEvent.press(screen.getByTestId("sold-package-a"));
    expect(mockPush).toHaveBeenCalledWith("/me/package?id=a");
  });

  it("explains empty lists", async () => {
    answer([], []);
    await show();

    expect(await screen.findByText("O estabelecimento ainda não tem pacotes.")).toBeTruthy();
    expect(screen.getByText("Você ainda não tem pacotes.")).toBeTruthy();
  });

  it("maps a catalogue load failure to its copy and retries only the catalogue", async () => {
    let offersAttempts = 0;
    let mineAttempts = 0;
    mockRpc.mockImplementation((name: string) => {
      if (name === "list_active_packages") {
        offersAttempts += 1;

        return Promise.resolve(offersAttempts === 1 ? { data: null, error: { code: "P0048" } } : { data: [], error: null });
      }
      mineAttempts += 1;

      return Promise.resolve({ data: [], error: null });
    });
    await show();

    expect(await screen.findByTestId("packages-offers-retry")).toBeTruthy();
    expect(screen.getByText(/Este pacote não está disponível/)).toBeTruthy();
    expect(screen.queryByText("O estabelecimento ainda não tem pacotes.")).toBeNull();

    await fireEvent.press(screen.getByText("Tentar de novo"));
    await waitFor(() => expect(screen.queryByTestId("packages-offers-retry")).toBeNull());
    expect(offersAttempts).toBe(2);
    expect(mineAttempts).toBe(1);
  });

  it("maps a customer packages load failure to its copy and retries only mine", async () => {
    let offersAttempts = 0;
    let mineAttempts = 0;
    mockRpc.mockImplementation((name: string) => {
      if (name === "list_active_packages") {
        offersAttempts += 1;

        return Promise.resolve({ data: [], error: null });
      }
      mineAttempts += 1;

      return Promise.resolve(mineAttempts === 1 ? { data: null, error: { code: "P0048" } } : { data: [], error: null });
    });
    await show();

    expect(await screen.findByTestId("packages-mine-retry")).toBeTruthy();
    expect(screen.getByText(/Este pacote não está disponível/)).toBeTruthy();
    expect(screen.queryByText("Você ainda não tem pacotes.")).toBeNull();

    await fireEvent.press(screen.getByText("Tentar de novo"));
    await waitFor(() => expect(screen.queryByTestId("packages-mine-retry")).toBeNull());
    expect(mineAttempts).toBe(2);
    expect(offersAttempts).toBe(1);
  });

  it("shows one card with loadFailed.several when both queries fail and retries both on one tap", async () => {
    let offersAttempts = 0;
    let mineAttempts = 0;
    mockRpc.mockImplementation((name: string) => {
      if (name === "list_active_packages") {
        offersAttempts += 1;

        return Promise.resolve(offersAttempts === 1 ? { data: null, error: { code: "P0048" } } : { data: [], error: null });
      }
      mineAttempts += 1;

      return Promise.resolve(mineAttempts === 1 ? { data: null, error: { code: "P0048" } } : { data: [], error: null });
    });
    await show();

    await waitFor(() => expect(screen.getAllByTestId(/-retry$/)).toHaveLength(1));
    expect(screen.getByText(i18n.t("loadFailed.several"))).toBeTruthy();
    expect(screen.queryByText(i18n.t("packages.customer.mine"))).toBeNull();
    expect(screen.queryByText(i18n.t("packages.customer.offers"))).toBeNull();
    expect(screen.queryByText("O estabelecimento ainda não tem pacotes.")).toBeNull();
    expect(screen.queryByText("Você ainda não tem pacotes.")).toBeNull();

    await fireEvent.press(screen.getByText("Tentar de novo"));
    await waitFor(() => expect(screen.queryByTestId(/-retry$/)).toBeNull());
    expect(offersAttempts).toBe(2);
    expect(mineAttempts).toBe(2);
  });
});
