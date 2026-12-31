import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockSetParams = jest.fn();
const mockNavigate = jest.fn();
const mockRefetchShop = jest.fn();
const mockInvalidate = jest.fn();
let mockParams: Record<string, string | string[] | undefined> = {};
let mockShopQueryEnabled = false;
let mockShopQueryFn: jest.Mock | null = null;
let mockShopState: { data: string | null; error: Error | null; isLoading: boolean; refetch: jest.Mock } = {
  data: "shop-1",
  error: null,
  isLoading: false,
  refetch: mockRefetchShop,
};
let mockPickerProps: Record<string, unknown> = {};
let mockSheetProps: Record<string, unknown> = {};

const mockListOwnerAgenda = jest.fn();
const mockListOwnerAgendaOverrides = jest.fn();
const mockListAgendaDates = jest.fn();
const mockSetOwnerAppointmentStatus = jest.fn();
const mockCancelAppointment = jest.fn();
const mockSetPackagePaid = jest.fn();
const mockListOwnerRecurrenceConflicts = jest.fn();
const mockResolveRecurrenceConflict = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/agenda",
  useRouter: () => ({ navigate: mockNavigate, push: mockPush, setParams: mockSetParams }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: { role: "owner", userId: "o1" },
    session: { user: { id: "o1" } },
    supabase: {},
  }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({
  useOwnerShopId: () => {
    const { useQuery } = jest.requireActual("@tanstack/react-query") as typeof import("@tanstack/react-query");
    const real = useQuery({
      enabled: mockShopQueryEnabled,
      queryFn: () => (mockShopQueryFn ? mockShopQueryFn() : Promise.resolve(null)),
      queryKey: ["my-shop", "test"],
    });

    return mockShopQueryEnabled ? real : mockShopState;
  },
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => {
  const value = () => ({ shop: { id: "shop-1", name: "Studio Lua" } });
  return { useCurrentShop: value, useOptionalCurrentShop: value };
});
jest.mock("../../src/features/customers/use-link-marks", () => ({ useLinkMarks: () => ({ appointment: () => null, appointmentWarning: () => null }) }));
jest.mock("../../src/features/appointments/agenda-query", () => ({
  listOwnerAgenda: (...args: unknown[]) => mockListOwnerAgenda(...args),
  listOwnerAgendaOverrides: (...args: unknown[]) => mockListOwnerAgendaOverrides(...args),
}));
jest.mock("../../src/features/appointments/agenda-dates", () => ({
  ...jest.requireActual("../../src/features/appointments/agenda-dates"),
  listAgendaDates: (...args: unknown[]) => mockListAgendaDates(...args),
}));
jest.mock("../../src/features/appointments/owner-api", () => ({
  setOwnerAppointmentStatus: (...args: unknown[]) => mockSetOwnerAppointmentStatus(...args),
}));
jest.mock("../../src/features/appointments/lifecycle", () => ({
  cancelAppointment: (...args: unknown[]) => mockCancelAppointment(...args),
}));
jest.mock("../../src/features/packages/api", () => ({
  setPackagePaid: (...args: unknown[]) => mockSetPackagePaid(...args),
}));
jest.mock("../../src/features/recurrence/api", () => ({
  buildWhatsAppRecurrenceConflictUrl: jest.fn(),
  listOwnerRecurrenceConflicts: (...args: unknown[]) => mockListOwnerRecurrenceConflicts(...args),
  resolveRecurrenceConflict: (...args: unknown[]) => mockResolveRecurrenceConflict(...args),
}));
jest.mock("../../src/features/appointments/agenda-query-keys", () => ({
  ...jest.requireActual("../../src/features/appointments/agenda-query-keys"),
  invalidateAgendaEffects: (...args: unknown[]) => mockInvalidate(...args),
}));
jest.mock("../../src/components/domain/AgendaDayPicker", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable, Text, View } = jest.requireActual("react-native");

  return {
    AgendaDayPicker: (props: { markedDates?: readonly string[]; onChange: (date: string) => void; selectedDate: string; testID?: string; today: string }) => {
      mockPickerProps = props;
      return createElement(
        View,
        { testID: "mock-agenda-day-picker" },
        createElement(Text, { testID: "mock-picker-selected" }, props.selectedDate),
        createElement(Text, { testID: "mock-picker-today" }, props.today),
        createElement(Text, { testID: "mock-picker-dots" }, (props.markedDates ?? []).join(",")),
        createElement(Pressable, { onPress: () => props.onChange("2026-10-12"), testID: "mock-picker-pick" }),
      );
    },
  };
});
jest.mock("../../src/components/domain/AppointmentSheet", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable, Text, View } = jest.requireActual("react-native");

  return {
    AppointmentSheet: (props: { appointment: { id: string } | null; onCancel: () => void; onMove?: () => void; remindUrl?: string | null }) => {
      mockSheetProps = props;
      if (!props.appointment) return null;
      return createElement(
        View,
        { testID: "mock-appointment-sheet" },
        createElement(Text, { testID: "mock-sheet-remind" }, props.remindUrl ?? "none"),
        createElement(Pressable, { onPress: props.onCancel, testID: "mock-sheet-cancel" }),
        props.onMove ? createElement(Pressable, { onPress: props.onMove, testID: "mock-sheet-move" }) : null,
      );
    },
  };
});

import OwnerAgendaScreen from "../../app/(owner)/agenda";
import RecurrenceConflictsScreen from "../../app/(owner)/recurrence-conflicts";
import i18n from "../../src/i18n";

const makeAppointment = (overrides: Record<string, unknown> = {}) => {
  const start = Date.now() + 60 * 60 * 1000;

  return {
    customerId: "cust-1",
    customerName: "Ana Customer",
    customerPackageId: null,
    customerPhone: "11988887777",
    endsAt: new Date(start + 30 * 60 * 1000).toISOString(),
    id: "appt-1",
    notes: null,
    packageName: null,
    priceOnRequest: false,
    professionalId: "pro-1",
    professionalName: "Bruno Pro",
    professionalServiceId: "ps-1",
    serviceDurationMinutesSnapshot: 30,
    serviceId: "svc-1",
    serviceNameSnapshot: "Corte",
    servicePriceCentsSnapshot: 5000,
    shopId: "shop-1",
    startsAt: new Date(start).toISOString(),
    status: "scheduled",
    ...overrides,
  };
};

function createClient() {
  return new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
}

const wrap = (element: React.ReactElement, client = createClient()) => ({
  client,
  node: React.createElement(QueryClientProvider, { client }, element),
});

beforeAll(async () => i18n.changeLanguage("pt"));

it("renders AppBand without hub arrow and with a single notification bell on owner agenda", async () => {
  mockListOwnerAgenda.mockResolvedValue([]);
  mockListOwnerAgendaOverrides.mockResolvedValue([]);
  mockListAgendaDates.mockResolvedValue([]);
  const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);

  expect(view.getByTestId("shop-hub-band")).toBeTruthy();
  expect(view.queryByTestId("hub-band-back")).toBeNull();
  expect(view.getAllByTestId("notification-bell")).toHaveLength(1);
});

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockPickerProps = {};
  mockSheetProps = {};
  mockShopQueryEnabled = false;
  mockShopQueryFn = null;
  mockShopState = { data: "shop-1", error: null, isLoading: false, refetch: mockRefetchShop };
  mockListOwnerAgenda.mockResolvedValue([makeAppointment()]);
  mockListOwnerAgendaOverrides.mockResolvedValue([]);
  mockListAgendaDates.mockResolvedValue(["2026-12-30", "2026-12-31"]);
  mockSetOwnerAppointmentStatus.mockResolvedValue(makeAppointment({ status: "confirmed" }));
  mockCancelAppointment.mockResolvedValue(makeAppointment({ status: "cancelled" }));
  mockSetPackagePaid.mockResolvedValue(undefined);
  mockListOwnerRecurrenceConflicts.mockResolvedValue([]);
});

describe("OwnerAgendaScreen feedback, dots, reminders, move and errors", () => {
  it("shows updated toast and calls invalidateAgendaEffects on confirm, complete and no-show", async () => {
    const client = createClient();
    const { node } = wrap(React.createElement(OwnerAgendaScreen), client);
    const view = await render(node);

    await waitFor(() => expect(view.getByTestId("owner-confirm-appt-1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("owner-confirm-appt-1"));

    await waitFor(() => expect(view.getByText("Agendamento atualizado.")).toBeTruthy());
    expect(mockInvalidate).toHaveBeenCalledWith(client, "cust-1");

    mockInvalidate.mockClear();
    await fireEvent.press(view.getByTestId("owner-complete-appt-1"));
    await waitFor(() => expect(mockSetOwnerAppointmentStatus).toHaveBeenCalledWith({}, "appt-1", "completed"));
    await waitFor(() => expect(mockInvalidate).toHaveBeenCalledWith(client, "cust-1"));

    mockInvalidate.mockClear();
    await fireEvent.press(view.getByTestId("owner-noshow-appt-1"));
    await waitFor(() => expect(mockSetOwnerAppointmentStatus).toHaveBeenCalledWith({}, "appt-1", "no_show"));
    await waitFor(() => expect(mockInvalidate).toHaveBeenCalledWith(client, "cust-1"));
  });

  it("shows cancelled toast and calls invalidateAgendaEffects on cancel", async () => {
    const client = createClient();
    const { node } = wrap(React.createElement(OwnerAgendaScreen), client);
    const view = await render(node);

    await waitFor(() => expect(view.getByTestId("owner-appointment-card-appt-1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("owner-appointment-card-appt-1"));
    await waitFor(() => expect(view.getByTestId("mock-sheet-cancel")).toBeTruthy());
    await fireEvent.press(view.getByTestId("mock-sheet-cancel"));

    await waitFor(() => expect(view.getByText("Agendamento cancelado.")).toBeTruthy());
    expect(mockCancelAppointment).toHaveBeenCalledWith({}, "appt-1");
    expect(mockInvalidate).toHaveBeenCalledWith(client, "cust-1");
  });

  it("shows moved toast once when returning with ?moved=1 and clears the param", async () => {
    mockParams = { moved: "1" };
    const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);

    await waitFor(() => expect(view.getByText("Agendamento remarcado.")).toBeTruthy());
    expect(mockSetParams).toHaveBeenCalledWith({ moved: undefined });
  });

  it("shows ErrorRetry when list fails and retries on press", async () => {
    mockListOwnerAgenda.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce([makeAppointment()]);
    const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);

    await waitFor(() => expect(view.getByTestId("owner-agenda-retry")).toBeTruthy());
    await fireEvent.press(view.getByText("Tentar de novo"));

    await waitFor(() => expect(view.getByTestId("owner-appointment-card-appt-1")).toBeTruthy());
    expect(mockListOwnerAgenda).toHaveBeenCalledTimes(2);
  });

  it("shows ErrorRetry when shop fails, calls shop.refetch, and does not show noShop alongside the error", async () => {
    mockShopState = { data: null, error: new Error("shop fail"), isLoading: false, refetch: mockRefetchShop };
    const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);

    await waitFor(() => expect(view.getByTestId("owner-agenda-retry")).toBeTruthy());
    expect(view.queryByText("Nenhum estabelecimento encontrado.")).toBeNull();
    await fireEvent.press(view.getByText("Tentar de novo"));

    expect(mockRefetchShop).toHaveBeenCalledTimes(1);
  });

  it("refetches both shop and agenda when both failed", async () => {
    const client = createClient();
    mockShopQueryEnabled = true;
    mockShopQueryFn = jest.fn().mockRejectedValueOnce(new Error("shop fail")).mockResolvedValueOnce("shop-1");
    client.setQueryData(["my-shop", "test"], "shop-1");
    mockListOwnerAgenda.mockRejectedValueOnce(new Error("agenda fail")).mockResolvedValueOnce([makeAppointment()]);
    const view = await render(wrap(React.createElement(OwnerAgendaScreen), client).node);

    await waitFor(() => expect(view.getByTestId("owner-agenda-retry")).toBeTruthy());
    await waitFor(() => expect(client.getQueryState(["my-shop", "test"])?.status).toBe("error"));
    expect(view.getAllByTestId(/-retry$/)).toHaveLength(1);
    await fireEvent.press(view.getByText("Tentar de novo"));

    await waitFor(() => expect(mockListOwnerAgenda).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockShopQueryFn).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view.getByTestId("owner-appointment-card-appt-1")).toBeTruthy());
  });

  it("hides dot query errors silently and still renders the agenda list", async () => {
    mockListAgendaDates.mockRejectedValue(new Error("dots fail"));
    const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);

    await waitFor(() => expect(view.getByTestId("owner-appointment-card-appt-1")).toBeTruthy());
    await waitFor(() => expect(mockListAgendaDates).toHaveBeenCalled());
    expect(view.queryByTestId("owner-agenda-retry")).toBeNull();
    expect(view.getByTestId("mock-picker-dots").props.children).toBe("");
  });

  it("passes remindUrl for future appointments and opens /owner-move-appointment without PII", async () => {
    const futureStart = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 2.5 * 60 * 60 * 1000).toISOString();
    mockListOwnerAgenda.mockResolvedValue([makeAppointment({ endsAt: futureEnd, startsAt: futureStart })]);

    const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);
    await waitFor(() => expect(view.getByTestId("owner-appointment-card-appt-1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("owner-appointment-card-appt-1"));

    await waitFor(() => expect(view.getByTestId("mock-appointment-sheet")).toBeTruthy());
    expect(mockSheetProps.remindUrl).toEqual(expect.stringContaining("https://wa.me/5511988887777?text="));

    await fireEvent.press(view.getByTestId("mock-sheet-move"));
    expect(mockPush).toHaveBeenCalledWith({
      params: {
        appointmentId: "appt-1",
        date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        from: "agenda",
      },
      pathname: "/owner-move-appointment",
    });
  });

  it("omits remindUrl for past appointments", async () => {
    const pastStart = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const pastEnd = new Date(Date.now() - 1.5 * 60 * 60 * 1000).toISOString();
    mockListOwnerAgenda.mockResolvedValue([makeAppointment({ endsAt: pastEnd, startsAt: pastStart })]);

    const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);
    await waitFor(() => expect(view.getByTestId("owner-appointment-card-appt-1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("owner-appointment-card-appt-1"));

    await waitFor(() => expect(view.getByTestId("mock-appointment-sheet")).toBeTruthy());
    expect(mockSheetProps.remindUrl).toBeNull();
  });

  it("omits remindUrl for a future cancelled appointment", async () => {
    const futureStart = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 2.5 * 60 * 60 * 1000).toISOString();
    mockListOwnerAgenda.mockResolvedValue([makeAppointment({ endsAt: futureEnd, startsAt: futureStart, status: "cancelled" })]);

    const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);
    await waitFor(() => expect(view.getByTestId("owner-appointment-card-appt-1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("owner-appointment-card-appt-1"));

    await waitFor(() => expect(view.getByTestId("mock-appointment-sheet")).toBeTruthy());
    expect(mockSheetProps.remindUrl).toBeNull();
  });

  it("keeps DateField with hidden label and range line in Semana and Mês, resets page on view change, and paginates", async () => {
    const page = Array.from({ length: 100 }, (_, i) => makeAppointment({ id: `appt-${i}` }));
    mockListOwnerAgenda.mockResolvedValue(page);

    const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);
    await waitFor(() => expect(view.getByText("Próxima página")).toBeTruthy());

    await fireEvent.press(view.getByText("Próxima página"));
    await waitFor(() => expect(mockListOwnerAgenda).toHaveBeenCalledWith({}, expect.objectContaining({ limit: 100, offset: 100 })));

    await fireEvent.press(view.getByTestId("owner-view-week"));
    await waitFor(() => expect(view.getByTestId("owner-agenda-date")).toBeTruthy());
    await waitFor(() => expect(mockListOwnerAgenda).toHaveBeenLastCalledWith({}, expect.objectContaining({ offset: 0 })));
    expect(view.queryByTestId("mock-agenda-day-picker")).toBeNull();
    expect(view.queryByText("Data local")).toBeNull();
    expect(view.getByText(/Semana:/)).toBeTruthy();

    await fireEvent.press(view.getByTestId("owner-view-month"));
    await waitFor(() => expect(view.getByText(/Mês:/)).toBeTruthy());
    expect(view.queryByText("Data local")).toBeNull();
  });

  it("updates today, selectedDate, and resets page to 0 after midnight when following today", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-31T02:59:30Z")); // 2026-12-30 23:59:30 in America/Sao_Paulo
    mockListOwnerAgenda.mockResolvedValue(Array.from({ length: 100 }, (_, i) => makeAppointment({ id: `appt-${i}` })));

    try {
      const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);
      await waitFor(() => expect(view.getByText("Próxima página")).toBeTruthy());
      await fireEvent.press(view.getByText("Próxima página"));
      await waitFor(() => expect(mockListOwnerAgenda).toHaveBeenCalledWith({}, expect.objectContaining({ offset: 100, rangeStart: "2026-12-30" })));

      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });

      await waitFor(() => expect(view.getByTestId("mock-picker-today").props.children).toBe("2026-12-31"));
      expect(view.getByTestId("mock-picker-selected").props.children).toBe("2026-12-31");
      await waitFor(() => expect(mockListOwnerAgenda).toHaveBeenCalledWith({}, expect.objectContaining({ offset: 0, rangeStart: "2026-12-31" })));
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps the day from ?date=<today>&open= pinned past midnight", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-31T02:59:30Z")); // 2026-12-30 23:59:30 in America/Sao_Paulo
    mockParams = { date: "2026-12-30", open: "appt-1" };

    try {
      const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);
      await waitFor(() => expect(view.getByTestId("mock-picker-today").props.children).toBe("2026-12-30"));
      await waitFor(() => expect(mockSetParams).toHaveBeenCalledWith({ date: undefined, open: undefined }));
      mockParams = {};

      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });

      await waitFor(() => expect(view.getByTestId("mock-picker-today").props.children).toBe("2026-12-31"));
      expect(view.getByTestId("mock-picker-selected").props.children).toBe("2026-12-30");
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps a stable markedDates reference across rerenders when dots do not change", async () => {
    mockListAgendaDates.mockImplementation((_sb: unknown, input: { year: number }) =>
      Promise.resolve(input.year === 2026 ? ["2026-12-30"] : ["2027-01-05"]),
    );
    const view = await render(wrap(React.createElement(OwnerAgendaScreen)).node);
    await waitFor(() => expect(view.getByTestId("mock-picker-dots").props.children).toBe("2026-12-30,2027-01-05"));
    const firstRef = mockPickerProps.markedDates;

    await fireEvent.press(view.getByTestId("owner-appointment-card-appt-1"));
    await waitFor(() => expect(view.getByTestId("mock-appointment-sheet")).toBeTruthy());

    expect(mockPickerProps.markedDates).toBe(firstRef);
  });
});

describe("RecurrenceConflictsScreen ErrorRetry and no PII in URL", () => {
  it("hides noShop on shop error and calls shop.refetch", async () => {
    mockShopState = { data: null, error: new Error("shop fail"), isLoading: false, refetch: mockRefetchShop };
    const view = await render(wrap(React.createElement(RecurrenceConflictsScreen)).node);

    await waitFor(() => expect(view.getByTestId("recurrence-conflicts-retry")).toBeTruthy());
    expect(view.queryByText("Nenhum estabelecimento encontrado.")).toBeNull();
    await fireEvent.press(view.getByText("Tentar de novo"));

    expect(mockRefetchShop).toHaveBeenCalledTimes(1);
  });

  it("shows ErrorRetry on load error and retries on press", async () => {
    mockListOwnerRecurrenceConflicts.mockRejectedValueOnce(new Error("fail")).mockResolvedValueOnce([
      {
        customerName: "Ana Souza",
        customerPhone: "11999999999",
        id: "c1",
        localStartTime: "10:00",
        occurrenceDate: "2026-12-30",
        professionalId: "p1",
        professionalServiceId: "ps1",
        reason: "SLOT_UNAVAILABLE",
        seriesId: "s1",
        serviceName: "Corte",
        status: "open",
      },
    ]);

    const view = await render(wrap(React.createElement(RecurrenceConflictsScreen)).node);
    await waitFor(() => expect(view.getByTestId("recurrence-conflicts-retry")).toBeTruthy());
    await fireEvent.press(view.getByText("Tentar de novo"));

    await waitFor(() => expect(view.getByTestId("conflict-c1")).toBeTruthy());
    await fireEvent.press(view.getByTestId("conflict-reschedule-c1"));
    expect(mockPush).toHaveBeenCalledWith({
      params: { conflictId: "c1" },
      pathname: "/conflict-reschedule",
    });
  });
});
