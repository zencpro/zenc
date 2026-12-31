import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockExit = jest.fn();
const mockNavigate = jest.fn();
const mockFocus: Array<() => void | (() => void)> = [];
const mockBlur: Array<() => void> = [];
let mockParams: Record<string, string | string[] | undefined> = {};
const mockRefetchShop = jest.fn();
let mockShopState: { data: string | null; error: Error | null; isLoading: boolean; refetch: jest.Mock } = {
  data: "s",
  error: null,
  isLoading: false,
  refetch: mockRefetchShop,
};

const mockListMyProfessionalAgenda = jest.fn();
const mockListOwnerAgenda = jest.fn();
const mockListOwnerRecurrenceConflicts = jest.fn();
const mockRescheduleAppointment = jest.fn();
const mockResolveRecurrenceConflict = jest.fn();
const mockInvalidateAgendaEffects = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  // The screens are tabs that stay mounted: "opening" one is a focus event, as in the app.
  useFocusEffect: (callback: () => void | (() => void)) =>
    jest.requireActual("react").useEffect(() => {
      mockFocus.push(callback);
      const cleanup = callback();
      if (typeof cleanup === "function") mockBlur.push(cleanup);
      return cleanup;
    }, [callback]),
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/owner-move-appointment",
  useRouter: () => ({ navigate: mockNavigate, push: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockExit }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { bookingWindowDays: 30, id: "s" } }), useOptionalCurrentShop: () => null }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => mockShopState }));
jest.mock("../../src/features/appointments/professional-agenda", () => ({
  listMyProfessionalAgenda: (...args: unknown[]) => mockListMyProfessionalAgenda(...args),
}));
jest.mock("../../src/features/appointments/agenda-query", () => ({
  listOwnerAgenda: (...args: unknown[]) => mockListOwnerAgenda(...args),
}));
jest.mock("../../src/features/recurrence/api", () => ({
  listOwnerRecurrenceConflicts: (...args: unknown[]) => mockListOwnerRecurrenceConflicts(...args),
  resolveRecurrenceConflict: (...args: unknown[]) => mockResolveRecurrenceConflict(...args),
}));
jest.mock("../../src/features/appointments/lifecycle", () => ({
  rescheduleAppointment: (...args: unknown[]) => mockRescheduleAppointment(...args),
}));
jest.mock("../../src/features/appointments/agenda-query-keys", () => ({
  ...jest.requireActual("../../src/features/appointments/agenda-query-keys"),
  invalidateAgendaEffects: (...args: unknown[]) => mockInvalidateAgendaEffects(...args),
}));
jest.mock("../../src/features/availability/steps", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable } = jest.requireActual("react-native");

  return {
    DateStep: ({ onContinue }: { onContinue: () => void }) => createElement(Pressable, { onPress: onContinue, testID: "stub-date" }),
    TimeStep: ({ onContinue, onSelect }: { onContinue: () => void; onSelect: (value: string) => void }) =>
      createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z"); onContinue(); }, testID: "stub-time" }),
  };
});

import ConflictRescheduleScreen from "../../app/(owner)/conflict-reschedule";
import OwnerMoveAppointmentScreen from "../../app/(owner)/owner-move-appointment";
import MoveAppointmentScreen from "../../app/(professional)/move-appointment";
import { RescheduleFlow } from "../../src/features/appointments/RescheduleFlow";
import i18n from "../../src/i18n";
import { hardwareBack } from "./hardware-back";

const back = hardwareBack();
const createClient = () => new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
let client = createClient();
const wrap = (element: React.ReactElement) => React.createElement(QueryClientProvider, { client }, element);
const reopen = () => act(async () => mockFocus.forEach((callback) => callback()));
const blur = () => act(async () => mockBlur.forEach((cleanup) => cleanup()));
const toReview = async (view: Awaited<ReturnType<typeof render>>) => {
  await waitFor(() => expect(view.getByTestId("stub-date")).toBeTruthy());
  await fireEvent.press(view.getByTestId("stub-date"));
  await fireEvent.press(view.getByTestId("stub-time"));
};

const makeAppt = (id: string, customerName: string, serviceName: string, date: string) => ({
  customerId: `cust-${id}`,
  customerName,
  customerPhone: null,
  endsAt: `${date}T13:30:00Z`,
  id,
  notes: null,
  professionalId: "p1",
  professionalName: "Bruno",
  professionalServiceId: "ps1",
  serviceDurationMinutesSnapshot: 30,
  serviceId: "s1",
  serviceNameSnapshot: serviceName,
  servicePriceCentsSnapshot: 5000,
  shopId: "s",
  startsAt: `${date}T13:00:00Z`,
  status: "confirmed",
});

const makeConflict = (id: string, customerName: string, serviceName: string, occurrenceDate: string) => ({
  customerName,
  customerPhone: null,
  id,
  localStartTime: "10:00",
  occurrenceDate,
  professionalId: "p1",
  professionalServiceId: "ps1",
  reason: "SLOT_UNAVAILABLE",
  seriesId: "sr1",
  serviceName,
  status: "open",
});

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  client = createClient();
  mockFocus.length = 0;
  mockBlur.length = 0;
  mockShopState = { data: "s", error: null, isLoading: false, refetch: mockRefetchShop };
  back.install();
  mockListMyProfessionalAgenda.mockImplementation((_sb: unknown, input: { rangeStart: string }) => {
    if (input.rangeStart === "2099-12-08") return Promise.resolve([makeAppt("a1", "Ana", "Corte", "2099-12-08")]);
    if (input.rangeStart === "2099-12-09") return Promise.resolve([makeAppt("a2", "Caio", "Barba", "2099-12-09")]);
    return Promise.resolve([]);
  });
  mockListOwnerAgenda.mockImplementation((_sb: unknown, input: { rangeStart: string }) => {
    if (input.rangeStart === "2099-12-08") return Promise.resolve([makeAppt("a1", "Ana", "Corte", "2099-12-08")]);
    if (input.rangeStart === "2099-12-09") return Promise.resolve([makeAppt("a2", "Caio", "Barba", "2099-12-09")]);
    return Promise.resolve([]);
  });
  mockListOwnerRecurrenceConflicts.mockResolvedValue([
    makeConflict("c1", "Ana", "Corte", "2099-12-08"),
    makeConflict("c2", "Caio", "Barba", "2099-12-09"),
  ]);
  mockRescheduleAppointment.mockResolvedValue(makeAppt("a1", "Ana", "Corte", "2099-12-10"));
  mockResolveRecurrenceConflict.mockResolvedValue(undefined);
});

describe.each([
  ["the professional's move", MoveAppointmentScreen, { appointmentId: "a1", date: "2099-12-08" }, { appointmentId: "a2", date: "2099-12-09" }],
  ["the owner's move (agenda)", OwnerMoveAppointmentScreen, { appointmentId: "a1", date: "2099-12-08", from: "agenda" }, { appointmentId: "a2", date: "2099-12-09", from: "agenda" }],
  ["the owner's move (mine)", OwnerMoveAppointmentScreen, { appointmentId: "a1", date: "2099-12-08", from: "mine" }, { appointmentId: "a2", date: "2099-12-09", from: "mine" }],
  ["the owner's conflict reschedule", ConflictRescheduleScreen, { conflictId: "c1" }, { conflictId: "c2" }],
])("%s", (_name, Screen, first, second) => {
  it("opens another appointment on the date step, not on Review with the previous time", async () => {
    mockParams = first;
    const view = await render(wrap(React.createElement(Screen)));
    await toReview(view);
    await waitFor(() => expect(view.getByText("Ana")).toBeTruthy());

    mockParams = second;
    await view.rerender(wrap(React.createElement(Screen)));
    await reopen();

    await waitFor(() => expect(view.getByTestId("stub-date")).toBeTruthy());
    expect(view.queryByText("Ana")).toBeNull();
  });

  it("opens the same appointment again from the start, too", async () => {
    mockParams = first;
    const view = await render(wrap(React.createElement(Screen)));
    await toReview(view);

    await reopen();

    await waitFor(() => expect(view.getByTestId("stub-date")).toBeTruthy());
  });

  it("Android Back goes one step back, and lets the press through on the first step", async () => {
    mockParams = first;
    const view = await render(wrap(React.createElement(Screen)));
    await toReview(view);

    await act(async () => void back.press());
    expect(view.getByTestId("stub-time")).toBeTruthy();
    await act(async () => void back.press());
    expect(view.getByTestId("stub-date")).toBeTruthy();
    let consumed = true;
    await act(async () => { consumed = back.press(); });
    expect(consumed).toBe(false);
  });
});

describe("hard refresh lookup, pagination, errors and return params", () => {
  it("loads page 2 via allPages for the owner move and returns to /agenda?moved=1&date=...", async () => {
    mockListOwnerAgenda.mockImplementation((_sb: unknown, input: { offset: number }) => {
      if (input.offset === 0) return Promise.resolve(Array.from({ length: 100 }, (_, i) => makeAppt(`x-${i}`, `X${i}`, "Corte", "2099-12-08")));
      return Promise.resolve([makeAppt("a101", "Dora", "Barba", "2099-12-08")]);
    });
    mockParams = { appointmentId: "a101", date: "2099-12-08", from: "agenda" };

    const view = await render(wrap(React.createElement(OwnerMoveAppointmentScreen)));
    await toReview(view);
    await waitFor(() => expect(view.getByText("Dora")).toBeTruthy());
    expect(mockListOwnerAgenda).toHaveBeenCalledTimes(2);

    await fireEvent.press(view.getByTestId("move-confirm"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { date: "2099-12-10", moved: "1" }, pathname: "/agenda" }));
    expect(mockInvalidateAgendaEffects).toHaveBeenCalledWith(client, "cust-a101");
  });

  it("loads page 2 via allPages for the owner move (from=mine) and returns to /my-professional-agenda?moved=1&date=...", async () => {
    mockListMyProfessionalAgenda.mockImplementation((_sb: unknown, input: { offset: number }) => {
      if (input.offset === 0) return Promise.resolve(Array.from({ length: 100 }, (_, i) => makeAppt(`x-${i}`, `X${i}`, "Corte", "2099-12-08")));
      return Promise.resolve([makeAppt("a101", "Dora", "Barba", "2099-12-08")]);
    });
    mockParams = { appointmentId: "a101", date: "2099-12-08", from: "mine" };

    const view = await render(wrap(React.createElement(OwnerMoveAppointmentScreen)));
    await toReview(view);
    await waitFor(() => expect(view.getByText("Dora")).toBeTruthy());

    await fireEvent.press(view.getByTestId("move-confirm"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { date: "2099-12-10", moved: "1" }, pathname: "/my-professional-agenda" }));
    expect(mockInvalidateAgendaEffects).toHaveBeenCalledWith(client, "cust-a101");
  });

  it("loads page 2 via allPages for the professional move and returns to /my-agenda?moved=1&date=...", async () => {
    mockListMyProfessionalAgenda.mockImplementation((_sb: unknown, input: { offset: number }) => {
      if (input.offset === 0) return Promise.resolve(Array.from({ length: 100 }, (_, i) => makeAppt(`x-${i}`, `X${i}`, "Corte", "2099-12-08")));
      return Promise.resolve([makeAppt("a101", "Dora", "Barba", "2099-12-08")]);
    });
    mockParams = { appointmentId: "a101", date: "2099-12-08" };

    const view = await render(wrap(React.createElement(MoveAppointmentScreen)));
    await toReview(view);
    await waitFor(() => expect(view.getByText("Dora")).toBeTruthy());

    await fireEvent.press(view.getByTestId("move-confirm"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { date: "2099-12-10", moved: "1" }, pathname: "/my-agenda" }));
    expect(mockInvalidateAgendaEffects).toHaveBeenCalledWith(client, "cust-a101");
  });

  it("shows ErrorRetry on load failure and EmptyState when missing", async () => {
    mockListOwnerAgenda.mockRejectedValueOnce(new Error("fail")).mockResolvedValueOnce([]);
    mockParams = { appointmentId: "missing", date: "2099-12-08", from: "agenda" };

    const view = await render(wrap(React.createElement(OwnerMoveAppointmentScreen)));
    await waitFor(() => expect(view.getByTestId("owner-move-retry")).toBeTruthy());
    await fireEvent.press(view.getByText("Tentar de novo"));
    await waitFor(() => expect(view.getByTestId("owner-move-empty")).toBeTruthy());
  });

  it("shows ErrorRetry on conflict load failure and EmptyState when missing", async () => {
    mockListOwnerRecurrenceConflicts.mockRejectedValueOnce(new Error("fail")).mockResolvedValueOnce([]);
    mockParams = { conflictId: "missing" };

    const view = await render(wrap(React.createElement(ConflictRescheduleScreen)));
    await waitFor(() => expect(view.getByTestId("conflict-reschedule-retry")).toBeTruthy());
    await fireEvent.press(view.getByText("Tentar de novo"));
    await waitFor(() => expect(view.getByTestId("conflict-reschedule-empty")).toBeTruthy());
  });

  it("hides the previous appointment while the next loads", async () => {
    let resolveNext: (value: unknown) => void = () => undefined;
    mockListOwnerAgenda.mockImplementation((_sb: unknown, input: { rangeStart: string }) => {
      if (input.rangeStart === "2099-12-08") return Promise.resolve([makeAppt("a1", "Ana", "Corte", "2099-12-08")]);
      return new Promise((resolve) => { resolveNext = resolve; });
    });
    mockParams = { appointmentId: "a1", date: "2099-12-08", from: "agenda" };
    const view = await render(wrap(React.createElement(OwnerMoveAppointmentScreen)));
    await toReview(view);
    await waitFor(() => expect(view.getByText("Ana")).toBeTruthy());

    mockParams = { appointmentId: "a2", date: "2099-12-09", from: "agenda" };
    await view.rerender(wrap(React.createElement(OwnerMoveAppointmentScreen)));

    expect(view.queryByText("Ana")).toBeNull();
    expect(view.queryByTestId("stub-date")).toBeNull();

    await act(async () => resolveNext([makeAppt("a2", "Caio", "Barba", "2099-12-09")]));
    await toReview(view);
    await waitFor(() => expect(view.getByText("Caio")).toBeTruthy());
  });

  it.each(["cancelled", "completed", "no_show"] as const)("shows EmptyState for a %s appointment", async (status) => {
    mockListOwnerAgenda.mockResolvedValue([{ ...makeAppt("a1", "Ana", "Corte", "2099-12-08"), status }]);
    mockListMyProfessionalAgenda.mockResolvedValue([{ ...makeAppt("a1", "Ana", "Corte", "2099-12-08"), status }]);

    mockParams = { appointmentId: "a1", date: "2099-12-08", from: "agenda" };
    const owner = await render(wrap(React.createElement(OwnerMoveAppointmentScreen)));
    await waitFor(() => expect(owner.getByTestId("owner-move-empty")).toBeTruthy());

    mockParams = { appointmentId: "a1", date: "2099-12-08" };
    const pro = await render(wrap(React.createElement(MoveAppointmentScreen)));
    await waitFor(() => expect(pro.getByTestId("move-appointment-empty")).toBeTruthy());
  });

  it("shows EmptyState for a resolved conflict", async () => {
    mockListOwnerRecurrenceConflicts.mockResolvedValue([{ ...makeConflict("c1", "Ana", "Corte", "2099-12-08"), status: "resolved" }]);
    mockParams = { conflictId: "c1" };

    const view = await render(wrap(React.createElement(ConflictRescheduleScreen)));
    await waitFor(() => expect(view.getByTestId("conflict-reschedule-empty")).toBeTruthy());
  });

  it.each([
    ["missing date", { appointmentId: "a1" }],
    ["array appointmentId", { appointmentId: ["a1"], date: "2099-12-08" }],
    ["array date", { appointmentId: "a1", date: ["2099-12-08"] }],
    ["impossible date", { appointmentId: "a1", date: "2026-02-31" }],
    ["malformed date", { appointmentId: "a1", date: "not-a-date" }],
  ])("shows EmptyState without requesting on %s", async (_label, params) => {
    mockParams = params;
    const owner = await render(wrap(React.createElement(OwnerMoveAppointmentScreen)));
    await waitFor(() => expect(owner.getByTestId("owner-move-empty")).toBeTruthy());
    expect(mockListOwnerAgenda).not.toHaveBeenCalled();

    const pro = await render(wrap(React.createElement(MoveAppointmentScreen)));
    await waitFor(() => expect(pro.getByTestId("move-appointment-empty")).toBeTruthy());
    expect(mockListMyProfessionalAgenda).not.toHaveBeenCalled();
  });

  it("shows EmptyState without requesting on missing or array conflictId", async () => {
    mockParams = { conflictId: ["c1"] };
    const view = await render(wrap(React.createElement(ConflictRescheduleScreen)));
    await waitFor(() => expect(view.getByTestId("conflict-reschedule-empty")).toBeTruthy());
    expect(mockListOwnerRecurrenceConflicts).not.toHaveBeenCalled();
  });

  it("shows common.noShop when owner has no shop", async () => {
    mockShopState = { data: null, error: null, isLoading: false, refetch: mockRefetchShop };
    mockParams = { appointmentId: "a1", date: "2099-12-08", from: "agenda" };
    const owner = await render(wrap(React.createElement(OwnerMoveAppointmentScreen)));
    await waitFor(() => expect(owner.getByText("Nenhum estabelecimento encontrado.")).toBeTruthy());

    mockParams = { conflictId: "c1" };
    const conflict = await render(wrap(React.createElement(ConflictRescheduleScreen)));
    await waitFor(() => expect(conflict.getByText("Nenhum estabelecimento encontrado.")).toBeTruthy());
  });

  it("does not navigate when a move finishes after losing focus, and keeps the item on screen without flashing not found", async () => {
    let finish: (value: unknown) => void = () => undefined;
    mockRescheduleAppointment.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    mockParams = { appointmentId: "a1", date: "2099-12-08", from: "agenda" };

    const view = await render(wrap(React.createElement(OwnerMoveAppointmentScreen)));
    await toReview(view);
    await fireEvent.press(view.getByTestId("move-confirm"));

    await blur();
    mockListOwnerAgenda.mockResolvedValue([]);
    await act(async () => finish(makeAppt("a1", "Ana", "Corte", "2099-12-10")));

    await waitFor(() => expect(mockInvalidateAgendaEffects).toHaveBeenCalledTimes(1));
    expect(mockInvalidateAgendaEffects).toHaveBeenCalledWith(client, "cust-a1");
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(view.queryByTestId("owner-move-empty")).toBeNull();
  });

  it("refreshes conflict reschedule via invalidateAgendaEffects and does not navigate after losing focus", async () => {
    let finish: (value: unknown) => void = () => undefined;
    mockResolveRecurrenceConflict.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    mockParams = { conflictId: "c1" };

    const view = await render(wrap(React.createElement(ConflictRescheduleScreen)));
    await toReview(view);
    await fireEvent.press(view.getByTestId("conflict-confirm"));

    await blur();
    mockListOwnerRecurrenceConflicts.mockResolvedValue([]);
    await act(async () => finish(undefined));

    await waitFor(() => expect(mockInvalidateAgendaEffects).toHaveBeenCalledWith(client));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(view.queryByTestId("conflict-reschedule-empty")).toBeNull();
  });

  it("keeps chosen steps when a background refetch on refocus fails", async () => {
    mockParams = { appointmentId: "a1", date: "2099-12-08", from: "agenda" };
    const view = await render(wrap(React.createElement(OwnerMoveAppointmentScreen)));
    await toReview(view);
    await waitFor(() => expect(view.getByText("Ana")).toBeTruthy());

    mockListOwnerAgenda.mockRejectedValueOnce(new Error("network blip"));
    await reopen();

    await waitFor(() => expect(mockListOwnerAgenda).toHaveBeenCalledTimes(2));
    expect(view.queryByTestId("owner-move-retry")).toBeNull();
    expect(view.getByTestId("stub-date")).toBeTruthy();
  });

  it("calls invalidateAgendaEffects once on conflict reschedule and navigates to /recurrence-conflicts?done=rescheduled", async () => {
    mockParams = { conflictId: "c1" };
    const view = await render(wrap(React.createElement(ConflictRescheduleScreen)));
    await toReview(view);
    await fireEvent.press(view.getByTestId("conflict-confirm"));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ params: { done: "rescheduled" }, pathname: "/recurrence-conflicts" }));
    expect(mockInvalidateAgendaEffects).toHaveBeenCalledTimes(1);
    expect(mockInvalidateAgendaEffects).toHaveBeenCalledWith(client);
  });
});

describe("the customer's reschedule (the shared flow)", () => {
  it("Android Back matches the arrow: one step back", async () => {
    const view = await render(wrap(React.createElement(RescheduleFlow, {
      current: null, currentCard: null, onExit: mockExit, onMoved: jest.fn(), professionalId: "p1", professionalServiceId: "ps1", submit: jest.fn(), summaryRows: [["Serviço", "Corte"]], testPrefix: "reschedule",
    })));
    await fireEvent.press(view.getByTestId("stub-date"));

    await act(async () => void back.press());

    expect(view.getByTestId("stub-date")).toBeTruthy();
  });
});
