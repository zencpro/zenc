import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockFrom = jest.fn();
const mockInvoke = jest.fn();
const mockSignOut = jest.fn();
let mockParams: Record<string, string> = {};

const mockSupabase = {
  auth: { signOut: () => mockSignOut() },
  from: (...args: unknown[]) => mockFrom(...args),
  functions: { invoke: (...args: unknown[]) => mockInvoke(...args) },
  rpc: (...args: unknown[]) => mockRpc(...args),
};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: { role: "customer", userId: "u1" },
    session: { user: { id: "u1" } },
    supabase: mockSupabase,
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "shop1", name: "Espaço 1", ready: true, selfBooking: true, slug: "espaco-1" }, slug: "espaco-1", status: "ready" }),
  useOptionalCurrentShop: () => null,
}));
jest.mock("../../src/features/shops/use-shop-info", () => ({ useShopInfo: () => ({ hours: [], shop: { id: "shop1", name: "Espaço 1", slug: "espaco-1" } }) }));
jest.mock("../../src/features/shops/open-on-business", () => ({ useOpenOnBusiness: () => jest.fn() }));
jest.mock("../../src/features/booking/use-booking-shop-id", () => ({ useBookingShopId: () => "shop1" }));
jest.mock("../../src/components/ui/RefreshableScrollView", () => {
  const { Pressable, View } = jest.requireActual("react-native");

  return {
    RefreshableScrollView: ({ children, onRefresh }: { children: React.ReactNode; onRefresh: () => void }) =>
      jest.requireActual("react").createElement(View, null, jest.requireActual("react").createElement(Pressable, { onPress: onRefresh, testID: "pull" }), children),
  };
});

import AgendaScreen from "../../app/(customer)/(tabs)/appointments";
import BookServiceScreen from "../../app/(customer)/(tabs)/book/service";
import BookTimeScreen from "../../app/(customer)/(tabs)/book/time";
import CustomerPackagesScreen from "../../app/(customer)/me/packages";
import CustomerRecurrenceScreen from "../../app/(customer)/me/recurrence";
import { PrivacyDataScreen } from "../../src/features/account/PrivacyDataScreen";
import i18n from "../../src/i18n";

const makeClient = () => new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
const show = async (node: React.ReactElement, client = makeClient()) => {
  const result = await render(React.createElement(QueryClientProvider, { client }, node));

  return { client, ...result };
};

function queryResult(result: { data: unknown; error: unknown }) {
  const api: Record<string, unknown> = {};

  for (const method of ["select", "eq", "in", "gte", "lt", "or", "order", "range", "limit"]) api[method] = () => api;
  api.then = (resolve: (value: unknown) => void) => resolve(result);

  return api;
}

const appointmentRow = {
  created_at: "2099-01-01T00:00:00Z",
  customer_id: "c1",
  ends_at: "2099-01-02T13:30:00Z",
  id: "a2",
  notes: null,
  occupied_until: "2099-01-02T13:30:00Z",
  professional_buffer_minutes_snapshot: 0,
  professional_id: "p2",
  professional_service_id: "ps2",
  professionals: { name: "Pro 2" },
  service_duration_minutes_snapshot: 30,
  service_id: "s1",
  service_name_snapshot: "Corte",
  service_price_cents_snapshot: 5000,
  shop_id: "shop1",
  shops: { address_cep: null, address_city: "Recife", address_city_ibge: null, address_complement: null, address_district: null, address_number: null, address_state: null, address_street: "Rua 1", id: "shop1", name: "Espaço 1", phone: null, self_booking_enabled: true, slug: "espaco-1", timezone: "America/Sao_Paulo", whatsapp: null },
  source: "customer",
  starts_at: "2099-01-02T13:00:00Z",
  status: "scheduled",
  updated_at: "2099-01-01T00:00:00Z",
};

const pendingRequest = {
  cancel_requested_at: null,
  id: "rq1",
  interval_weeks: 1,
  local_start_date: "2099-01-04",
  local_start_time: "09:00:00",
  plan_name: "Plano mensal",
  professional_name: "Pro 1",
  recurrence_cents: 2500,
  series_active: null,
  series_ended_at: null,
  series_id: null,
  service_name: "Corte",
  shop_id: "shop1",
  shop_name: "Espaço 1",
  shop_slug: "espaco-1",
  status: "pending",
};

describe("customer screens — confirmations, errors and refresh", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockSignOut.mockResolvedValue({});
  });

  describe("appointments cancel confirmation", () => {
    it("opens ConfirmDialog, keeps appointment on cancel, runs once on double tap and closes after success", async () => {
      let resolveCancel: ((value: unknown) => void) | null = null;

      mockFrom.mockImplementation(() => queryResult({ data: [appointmentRow], error: null }));
      mockRpc.mockImplementation(() => new Promise((resolve) => { resolveCancel = resolve; }));

      await show(React.createElement(AgendaScreen));
      await fireEvent.press(await screen.findByTestId("appointment-card-a2"));
      await fireEvent.press(screen.getByTestId("appointment-cancel-a2"));

      expect(screen.getByTestId("confirm-dialog")).toBeTruthy();
      expect(screen.getByText("Cancelar este agendamento?")).toBeTruthy();
      expect(screen.getByText("O horário será liberado e o estabelecimento será avisado.")).toBeTruthy();
      expect(mockRpc).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
      expect(mockRpc).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId("appointment-cancel-a2"));
      await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));
      await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));

      await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1));
      expect(mockRpc).toHaveBeenCalledWith("cancel_appointment", { appointment_id: "a2" });

      resolveCancel?.({ data: [{ ...appointmentRow, status: "cancelled" }], error: null });
      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
    });

    it("closes ConfirmDialog when cancel fails", async () => {
      mockFrom.mockImplementation(() => queryResult({ data: [appointmentRow], error: null }));
      mockRpc.mockResolvedValue({ data: null, error: { code: "P0010" } });

      await show(React.createElement(AgendaScreen));
      await fireEvent.press(await screen.findByTestId("appointment-card-a2"));
      await fireEvent.press(screen.getByTestId("appointment-cancel-a2"));
      await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));

      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
      expect(mockRpc).toHaveBeenCalledTimes(1);
    });
  });

  describe("booking errors use ErrorRetry", () => {
    it("book/service shows ErrorRetry and retries on press", async () => {
      mockParams = { professionalId: "pro1" };
      let attempts = 0;

      mockFrom.mockImplementation((table: string) => {
        if (table === "professional_services") {
          attempts += 1;

          return attempts === 1
            ? queryResult({ data: null, error: { message: "boom" } })
            : queryResult({ data: [{ duration_override_minutes: null, id: "ps1", price_override_cents: null, service_id: "s1", services: { duration_minutes: 30, name: "Corte", price_cents: 4000 } }], error: null });
        }

        return queryResult({ data: [], error: null });
      });

      await show(React.createElement(BookServiceScreen));
      expect(await screen.findByTestId("book-service-retry")).toBeTruthy();

      await fireEvent.press(screen.getByText("Tentar novamente"));
      await waitFor(() => expect(screen.getByTestId("service-card-ps1")).toBeTruthy());
      expect(attempts).toBe(2);
    });

    it("book/time shows ErrorRetry and retries on press", async () => {
      mockParams = { localDate: "2099-01-04", professionalId: "pro1", professionalServiceId: "ps1" };
      let attempts = 0;

      mockRpc.mockImplementation(() => {
        attempts += 1;

        return attempts === 1
          ? Promise.resolve({ data: null, error: { message: "boom" } })
          : Promise.resolve({ data: [{ ends_at: "2099-01-04T12:30:00Z", local_date: "2099-01-04", local_time: "09:00:00", starts_at: "2099-01-04T12:00:00Z" }], error: null });
      });

      await show(React.createElement(BookTimeScreen));
      expect(await screen.findByTestId("book-time-retry")).toBeTruthy();

      await fireEvent.press(screen.getByText("Tentar novamente"));
      await waitFor(() => expect(screen.getByText("09:00")).toBeTruthy());
      expect(attempts).toBe(2);
    });
  });

  describe("me/packages errors and pull to refresh", () => {
    it("shows ErrorRetry for offers and mine and retries each", async () => {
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

      await show(React.createElement(CustomerPackagesScreen));
      const offersRetry = await screen.findByTestId("packages-offers-retry");
      const mineRetry = await screen.findByTestId("packages-mine-retry");

      expect(offersRetry).toBeTruthy();
      expect(mineRetry).toBeTruthy();

      const retryButtons = screen.getAllByText("Tentar novamente");
      await fireEvent.press(retryButtons[0]);
      await waitFor(() => expect(screen.queryByTestId("packages-offers-retry")).toBeNull());
      expect(offersAttempts).toBe(2);

      await fireEvent.press(screen.getByText("Tentar novamente"));
      await waitFor(() => expect(screen.queryByTestId("packages-mine-retry")).toBeNull());
      expect(mineAttempts).toBe(2);
    });

    it("refetches on pull to refresh", async () => {
      mockRpc.mockResolvedValue({ data: [], error: null });
      const { client } = await show(React.createElement(CustomerPackagesScreen));
      const spy = jest.spyOn(client, "invalidateQueries");

      await fireEvent.press(await screen.findByTestId("pull"));
      await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    });
  });

  describe("me/recurrence errors, confirmation and pull to refresh", () => {
    it("shows ErrorRetry when loading requests fails and retries", async () => {
      let attempts = 0;

      mockRpc.mockImplementation((name: string) => {
        if (name === "list_my_recurrence_requests") {
          attempts += 1;

          return Promise.resolve(attempts === 1 ? { data: null, error: { message: "boom" } } : { data: [], error: null });
        }

        return Promise.resolve({ data: [], error: null });
      });

      await show(React.createElement(CustomerRecurrenceScreen));
      expect(await screen.findByTestId("recurrence-requests-retry")).toBeTruthy();

      await fireEvent.press(screen.getByText("Tentar novamente"));
      await waitFor(() => expect(screen.queryByTestId("recurrence-requests-retry")).toBeNull());
      expect(attempts).toBe(2);
    });

    it("shows ErrorRetry on plan step when loading professionals fails, hides empty text, and retries", async () => {
      let attempts = 0;

      mockRpc.mockImplementation((name: string) => {
        if (name === "list_public_professionals") {
          attempts += 1;

          return Promise.resolve(attempts === 1 ? { data: null, error: { message: "boom" } } : { data: [], error: null });
        }

        return Promise.resolve({ data: [], error: null });
      });

      await show(React.createElement(CustomerRecurrenceScreen));
      await fireEvent.press(await screen.findByTestId("recurrence-request"));

      expect(await screen.findByTestId("recurrence-plans-retry")).toBeTruthy();
      expect(screen.queryByText("A loja ainda não tem planos de recorrência.")).toBeNull();

      await fireEvent.press(screen.getByText("Tentar novamente"));
      await waitFor(() => expect(screen.queryByTestId("recurrence-plans-retry")).toBeNull());
      expect(attempts).toBe(2);
    });

    it("confirms cancelling a pending request, keeps on cancel, runs once on double tap and closes on error", async () => {
      let resolveCancel: ((value: unknown) => void) | null = null;

      mockRpc.mockImplementation((name: string) => {
        if (name === "list_my_recurrence_requests") return Promise.resolve({ data: [pendingRequest], error: null });
        if (name === "cancel_my_recurrence_request") return new Promise((resolve) => { resolveCancel = resolve; });

        return Promise.resolve({ data: [], error: null });
      });

      await show(React.createElement(CustomerRecurrenceScreen));
      await fireEvent.press(await screen.findByTestId("my-request-cancel-rq1"));

      expect(screen.getByTestId("confirm-dialog")).toBeTruthy();
      expect(screen.getByText("Cancelar pedido de plano?")).toBeTruthy();
      expect(mockRpc.mock.calls.filter(([name]) => name === "cancel_my_recurrence_request")).toHaveLength(0);

      await fireEvent.press(screen.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
      expect(mockRpc.mock.calls.filter(([name]) => name === "cancel_my_recurrence_request")).toHaveLength(0);

      await fireEvent.press(screen.getByTestId("my-request-cancel-rq1"));
      await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));
      await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));

      await waitFor(() => expect(mockRpc.mock.calls.filter(([name]) => name === "cancel_my_recurrence_request")).toHaveLength(1));
      resolveCancel?.({ data: null, error: { message: "boom" } });
      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
    });

    it("refetches on pull to refresh", async () => {
      mockRpc.mockResolvedValue({ data: [], error: null });
      const { client } = await show(React.createElement(CustomerRecurrenceScreen));
      const spy = jest.spyOn(client, "invalidateQueries");

      await fireEvent.press(await screen.findByTestId("pull"));
      await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    });
  });

  describe("PrivacyDataScreen delete confirmation", () => {
    it("opens ConfirmDialog, keeps account on cancel, runs once on double tap and closes after settling", async () => {
      let resolveDelete: ((value: unknown) => void) | null = null;

      mockInvoke.mockImplementation(() => new Promise((resolve) => { resolveDelete = resolve; }));

      await show(React.createElement(PrivacyDataScreen, { allowDelete: true }));
      await fireEvent.press(screen.getByTestId("profile-delete"));

      expect(screen.getByTestId("confirm-dialog")).toBeTruthy();
      expect(screen.getByText("Excluir sua conta?")).toBeTruthy();
      expect(mockInvoke).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
      expect(mockInvoke).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId("profile-delete"));
      await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));
      await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));

      await waitFor(() => expect(mockInvoke).toHaveBeenCalledTimes(1));
      resolveDelete?.({ data: {}, error: null });
      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
    });
  });
});
