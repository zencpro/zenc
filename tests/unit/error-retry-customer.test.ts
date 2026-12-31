import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockFrom = jest.fn();
const mockInvoke = jest.fn();
const mockSignOut = jest.fn();
const mockBack = jest.fn();
const mockOpenOnBusiness = jest.fn();
const mockRouter = { push: jest.fn(), replace: jest.fn(), setParams: jest.fn() };
let mockParams: Record<string, string> = {};

const mockSupabase = {
  auth: { signOut: () => mockSignOut() },
  from: (...args: unknown[]) => mockFrom(...args),
  functions: { invoke: (...args: unknown[]) => mockInvoke(...args) },
  rpc: (...args: unknown[]) => mockRpc(...args),
};
const mockSessionValue = {
  profile: { role: "customer", userId: "u1" },
  session: { user: { id: "u1" } },
  supabase: mockSupabase,
};
const mockCurrentShop = {
  shop: { id: "shop1", name: "Espaço 1", ready: true, selfBooking: true, slug: "espaco-1" },
  slug: "espaco-1",
  status: "ready",
};
const mockShopInfo = { hours: [], shop: { id: "shop1", name: "Espaço 1", slug: "espaco-1" } };

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/",
  useRouter: () => mockRouter,
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => mockSessionValue }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => mockCurrentShop,
  useOptionalCurrentShop: () => null,
}));
jest.mock("../../src/features/shops/use-shop-info", () => ({ useShopInfo: () => mockShopInfo }));
jest.mock("../../src/features/shops/open-on-business", () => ({ useOpenOnBusiness: () => mockOpenOnBusiness }));
jest.mock("../../src/features/booking/use-booking-shop-id", () => ({ useBookingShopId: () => "shop1" }));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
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

  for (const method of ["select", "eq", "is", "in", "gte", "lt", "or", "order", "range", "limit", "retry"]) api[method] = () => api;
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
    mockRpc.mockReset();
    mockFrom.mockReset();
    mockInvoke.mockReset();
    mockFrom.mockImplementation(() => queryResult({ data: [], error: null }));
    mockParams = {};
    mockSignOut.mockResolvedValue({});
  });

  describe("appointments cancel confirmation", () => {
    it("opens ConfirmDialog, keeps appointment on cancel, locks while busy, runs once on double tap and closes on success", async () => {
      let resolveCancel!: (value: unknown) => void;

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
      expect(mockRpc).toHaveBeenCalledWith("cancel_appointment", { appointment_id: "a2", p_as_customer: true });
      await waitFor(() => expect(screen.getByTestId("confirm-dialog-confirm").props.accessibilityState?.disabled).toBe(true));
      expect(screen.getByTestId("confirm-dialog-cancel").props.accessibilityState?.disabled).toBe(true);
      await fireEvent.press(screen.getByTestId("confirm-dialog-cancel"));
      expect(screen.getByTestId("confirm-dialog")).toBeTruthy();

      resolveCancel({ data: [{ ...appointmentRow, status: "cancelled" }], error: null });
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
    it("book/service shows ErrorRetry without empty state and retries only services", async () => {
      mockParams = { professionalId: "pro1" };
      let serviceAttempts = 0;
      let categoryAttempts = 0;

      mockFrom.mockImplementation((table: string) => {
        if (table === "professional_services") {
          serviceAttempts += 1;

          return serviceAttempts === 1
            ? queryResult({ data: null, error: { message: "boom" } })
            : queryResult({ data: [{ duration_override_minutes: null, id: "ps1", price_override_cents: null, service_id: "s1", services: { duration_minutes: 30, name: "Corte", price_cents: 4000 } }], error: null });
        }
        categoryAttempts += 1;

        return queryResult({ data: [], error: null });
      });

      await show(React.createElement(BookServiceScreen));
      expect(await screen.findByTestId("book-service-retry")).toBeTruthy();
      expect(screen.queryByText("Nenhum serviço disponível")).toBeNull();
      const categoriesBeforeRetry = categoryAttempts;

      await fireEvent.press(screen.getByText("Tentar de novo"));
      await waitFor(() => expect(screen.getByTestId("service-card-ps1")).toBeTruthy());
      expect(serviceAttempts).toBe(2);
      expect(categoryAttempts).toBe(categoriesBeforeRetry);
    });

    it("book/time shows ErrorRetry without empty state and retries on press", async () => {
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
      expect(screen.queryByText("Nenhum horário disponível neste dia")).toBeNull();

      await fireEvent.press(screen.getByText("Tentar de novo"));
      await waitFor(() => expect(screen.getByText("09:00")).toBeTruthy());
      expect(attempts).toBe(2);
    });
  });

  describe("me/packages errors and pull to refresh", () => {
    it("reports and retries only the failing query when offers or mine fails alone", async () => {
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

      const offersView = await show(React.createElement(CustomerPackagesScreen));
      expect(await screen.findByTestId("packages-offers-retry")).toBeTruthy();
      expect(screen.getByText(/Este pacote não está disponível/)).toBeTruthy();
      expect(screen.queryByText("O estabelecimento ainda não tem pacotes.")).toBeNull();

      await fireEvent.press(screen.getByText("Tentar de novo"));
      await waitFor(() => expect(screen.queryByTestId("packages-offers-retry")).toBeNull());
      expect(offersAttempts).toBe(2);
      expect(mineAttempts).toBe(1);
      await offersView.unmount();

      offersAttempts = 0;
      mineAttempts = 0;
      mockRpc.mockImplementation((name: string) => {
        if (name === "list_active_packages") {
          offersAttempts += 1;

          return Promise.resolve({ data: [], error: null });
        }
        mineAttempts += 1;

        return Promise.resolve(mineAttempts === 1 ? { data: null, error: { code: "P0048" } } : { data: [], error: null });
      });

      await show(React.createElement(CustomerPackagesScreen));
      expect(await screen.findByTestId("packages-mine-retry")).toBeTruthy();
      expect(screen.getByText(/Este pacote não está disponível/)).toBeTruthy();
      expect(screen.queryByText("Você ainda não tem pacotes.")).toBeNull();

      await fireEvent.press(screen.getByText("Tentar de novo"));
      await waitFor(() => expect(screen.queryByTestId("packages-mine-retry")).toBeNull());
      expect(offersAttempts).toBe(1);
      expect(mineAttempts).toBe(2);
    });

    it("shows one card with loadFailed.several when both fail and retries both on one tap", async () => {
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
      await waitFor(() => expect(screen.getAllByTestId(/-retry$/)).toHaveLength(1));
      expect(screen.getByText(i18n.t("loadFailed.several"))).toBeTruthy();
      expect(screen.queryByText("O estabelecimento ainda não tem pacotes.")).toBeNull();
      expect(screen.queryByText("Você ainda não tem pacotes.")).toBeNull();

      await fireEvent.press(screen.getByText("Tentar de novo"));
      await waitFor(() => expect(screen.queryByTestId(/-retry$/)).toBeNull());
      expect(offersAttempts).toBe(2);
      expect(mineAttempts).toBe(2);
    });

    it("never shows empty message together with an error after refetch fails", async () => {
      let shouldFail = false;

      mockRpc.mockImplementation(() =>
        Promise.resolve(shouldFail ? { data: null, error: { code: "P0048" } } : { data: [], error: null }));

      await show(React.createElement(CustomerPackagesScreen));
      expect(await screen.findByText("O estabelecimento ainda não tem pacotes.")).toBeTruthy();
      expect(screen.getByText("Você ainda não tem pacotes.")).toBeTruthy();

      shouldFail = true;
      await fireEvent.press(screen.getByTestId("pull"));

      await waitFor(() => expect(screen.getAllByTestId(/-retry$/)).toHaveLength(1));
      expect(screen.getByText(i18n.t("loadFailed.several"))).toBeTruthy();
      expect(screen.queryByText("O estabelecimento ainda não tem pacotes.")).toBeNull();
      expect(screen.queryByText("Você ainda não tem pacotes.")).toBeNull();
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
    it("shows ErrorRetry when loading requests fails, hides empty message after refetch fails, and retries only requests", async () => {
      let requestAttempts = 0;
      let professionalAttempts = 0;

      mockFrom.mockImplementation((table: string) => {
        if (table === "professionals") professionalAttempts += 1;

        return queryResult({ data: [], error: null });
      });
      mockRpc.mockImplementation((name: string) => {
        if (name === "list_my_recurrence_requests") {
          requestAttempts += 1;

          return Promise.resolve(requestAttempts === 2 ? { data: null, error: { message: "boom" } } : { data: [], error: null });
        }

        return Promise.resolve({ data: [], error: null });
      });

      await show(React.createElement(CustomerRecurrenceScreen));
      expect(await screen.findByText("Você ainda não tem planos.")).toBeTruthy();

      await fireEvent.press(screen.getByTestId("pull"));
      expect(await screen.findByTestId("recurrence-requests-retry")).toBeTruthy();
      expect(screen.getByText("Não foi possível carregar os pedidos de plano.")).toBeTruthy();
      expect(screen.queryByText("Você ainda não tem planos.")).toBeNull();

      const prosBeforeRetry = professionalAttempts;
      await fireEvent.press(screen.getByText("Tentar de novo"));
      await waitFor(() => expect(screen.queryByTestId("recurrence-requests-retry")).toBeNull());
      expect(requestAttempts).toBe(3);
      expect(professionalAttempts).toBe(prosBeforeRetry);
    });

    it("shows ErrorRetry on plan step when loading professionals fails, hides empty text, and retries only professionals", async () => {
      let professionalAttempts = 0;
      let requestAttempts = 0;

      mockFrom.mockImplementation((table: string) => {
        if (table === "professionals") {
          professionalAttempts += 1;

          return professionalAttempts === 1
            ? queryResult({ data: null, error: { message: "boom" } })
            : queryResult({ data: [], error: null });
        }

        return queryResult({ data: [], error: null });
      });
      mockRpc.mockImplementation((name: string) => {
        if (name === "list_my_recurrence_requests") requestAttempts += 1;

        return Promise.resolve({ data: [], error: null });
      });

      await show(React.createElement(CustomerRecurrenceScreen));
      await fireEvent.press(await screen.findByTestId("recurrence-request"));

      expect(await screen.findByTestId("recurrence-plans-retry")).toBeTruthy();
      expect(screen.getByText("Não foi possível carregar os planos.")).toBeTruthy();
      expect(screen.queryByText("O estabelecimento ainda não tem planos de recorrência.")).toBeNull();
      const requestsBeforeRetry = requestAttempts;

      await fireEvent.press(screen.getByText("Tentar de novo"));
      await waitFor(() => expect(screen.queryByTestId("recurrence-plans-retry")).toBeNull());
      expect(professionalAttempts).toBe(2);
      expect(requestAttempts).toBe(requestsBeforeRetry);
    });

    it("confirms cancelling a pending request, keeps on cancel, locks while busy, runs once on double tap and closes on success and error", async () => {
      let resolveCancel!: (value: unknown) => void;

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
      await waitFor(() => expect(screen.getByTestId("confirm-dialog-confirm").props.accessibilityState?.disabled).toBe(true));
      expect(screen.getByTestId("confirm-dialog-cancel").props.accessibilityState?.disabled).toBe(true);
      await fireEvent.press(screen.getByTestId("confirm-dialog-cancel"));
      expect(screen.getByTestId("confirm-dialog")).toBeTruthy();

      resolveCancel({ data: null, error: { message: "boom" } });
      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());

      await fireEvent.press(screen.getByTestId("my-request-cancel-rq1"));
      await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(mockRpc.mock.calls.filter(([name]) => name === "cancel_my_recurrence_request")).toHaveLength(2));

      resolveCancel({ data: null, error: null });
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
    it("opens ConfirmDialog, keeps account on cancel, locks while busy, runs once on double tap and closes on error and success", async () => {
      let resolveDelete!: (value: unknown) => void;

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
      await waitFor(() => expect(screen.getByTestId("confirm-dialog-confirm").props.accessibilityState?.disabled).toBe(true));
      expect(screen.getByTestId("confirm-dialog-cancel").props.accessibilityState?.disabled).toBe(true);
      await fireEvent.press(screen.getByTestId("confirm-dialog-cancel"));
      expect(screen.getByTestId("confirm-dialog")).toBeTruthy();

      resolveDelete({ data: null, error: { context: { json: () => Promise.resolve({ code: "ACCOUNT_DELETION_BLOCKED" }) } } });
      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());

      await fireEvent.press(screen.getByTestId("profile-delete"));
      await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(mockInvoke).toHaveBeenCalledTimes(2));

      resolveDelete({ data: {}, error: null });
      await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
    });
  });
});
