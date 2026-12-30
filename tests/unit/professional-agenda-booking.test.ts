import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";
import { AppState } from "react-native";

import OwnerProfessionalAgendaScreen from "../../app/(owner)/my-professional-agenda";
import ProfessionalAgendaScreen from "../../app/(professional)/my-agenda";
import { listAgendaDates } from "../../src/features/appointments/agenda-dates";
import { AGENDA_INVALIDATION_KEYS } from "../../src/features/appointments/agenda-query-keys";
import { listMyProfessionalAgenda, setMyAppointmentStatus } from "../../src/features/appointments/professional-agenda";
import { getAvailableSlots } from "../../src/features/availability/api";
import { endPackage, getCustomerPackage, setPackagePaid } from "../../src/features/packages/api";
import { PackageDetailScreen } from "../../src/features/packages/PackageDetailScreen";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

const mockPush = jest.fn();
const mockSetParams = jest.fn();
const mockAgendaDayPicker = jest.fn();
let mockParams: Record<string, string> = {};
let mockProfile: { role: "owner" | "professional"; userId: string } = { role: "professional", userId: "u1" };
let mockShop: { bookingWindowDays?: number; name: string } = { bookingWindowDays: 30, name: "Shop" };

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: jest.fn(), push: (...args: unknown[]) => mockPush(...args), replace: jest.fn(), setParams: (...args: unknown[]) => mockSetParams(...args) }),
  useSegments: () => [],
}));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: mockProfile, supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: mockShop }),
  useOptionalCurrentShop: () => ({ shop: mockShop }),
}));
jest.mock("../../src/features/professionals/api", () => ({ getMyProfessionalProfile: jest.fn(), listMyProfessionalServices: jest.fn() }));
jest.mock("../../src/features/availability/api", () => ({ getAvailableSlots: jest.fn() }));
jest.mock("../../src/features/appointments/agenda-dates", () => ({
  ...jest.requireActual("../../src/features/appointments/agenda-dates"),
  listAgendaDates: jest.fn(),
}));
jest.mock("../../src/features/appointments/professional-agenda", () => ({
  ...jest.requireActual("../../src/features/appointments/professional-agenda"),
  listMyProfessionalAgenda: jest.fn(),
  setMyAppointmentStatus: jest.fn(),
}));
jest.mock("../../src/features/packages/api", () => ({
  ...jest.requireActual("../../src/features/packages/api"),
  endPackage: jest.fn(),
  getCustomerPackage: jest.fn(),
  setPackagePaid: jest.fn(),
}));
jest.mock("../../src/features/reports/api", () => ({ getMyProfessionalReport: jest.fn().mockResolvedValue({ days: [] }) }));
jest.mock("../../src/features/clients/api", () => ({ getMyClient: jest.fn() }));
jest.mock("../../src/components/domain/AgendaDayPicker", () => ({
  AgendaDayPicker: (props: Record<string, unknown>) => {
    mockAgendaDayPicker(props);
    const ReactModule = jest.requireActual<typeof import("react")>("react");
    const { View } = jest.requireActual<typeof import("react-native")>("react-native");
    return ReactModule.createElement(View, { testID: "agenda-day-picker" });
  },
}));

const future = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const slotAt = (startsAt: string) => ({ endsAt: startsAt, localDate: "2099-12-10", localTime: "10:00:00", startsAt });
const appointmentAt = (id: string, startsAt: string, extra: Record<string, unknown> = {}) => ({
  customerId: "c1",
  customerName: "Ana",
  customerPhone: null,
  endsAt: new Date(Date.parse(startsAt) + 30 * 60_000).toISOString(),
  id,
  occupiedUntil: new Date(Date.parse(startsAt) + 30 * 60_000).toISOString(),
  professionalId: "pro1",
  professionalServiceId: "ps1",
  serviceDurationMinutesSnapshot: 30,
  serviceNameSnapshot: "Corte",
  servicePriceCentsSnapshot: 4000,
  startsAt,
  status: "scheduled",
  ...extra,
});
const makeClient = () => new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
const renderAgenda = async (node: React.ReactElement = React.createElement(ProfessionalAgendaScreen), client = makeClient()) => ({
  client,
  ...(await render(React.createElement(QueryClientProvider, { client }, node))),
});
const lastPickerProps = () => mockAgendaDayPicker.mock.calls.at(-1)?.[0] as {
  beyondWindowDates?: string[];
  markedDates?: string[];
  maxDate?: string;
  onChange: (date: string) => void;
  selectedDate: string;
  testID?: string;
  today: string;
};

describe("the professional agenda and the booking flow", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("pt");
    // Only the clock is fixed (midday in the shop's time zone): the day of the free slot and of the next appointment must not depend on the hour the suite runs.
    jest.useFakeTimers({ doNotFake: ["clearImmediate", "clearInterval", "clearTimeout", "hrtime", "nextTick", "performance", "queueMicrotask", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback", "setImmediate", "setInterval", "setTimeout"], now: new Date("2099-12-10T15:00:00Z") });
  });
  afterAll(() => jest.useRealTimers());
  beforeEach(() => {
    jest.clearAllMocks();
    jest.setSystemTime(new Date("2099-12-10T15:00:00Z"));
    mockParams = {};
    mockProfile = { role: "professional", userId: "u1" };
    mockShop = { bookingWindowDays: 30, name: "Shop" };
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ id: "pro1", name: "Pro" } as never);
    jest.mocked(listMyProfessionalServices).mockResolvedValue([{ active: true, durationMinutes: 30, priceCents: 4000, professionalServiceId: "ps1", serviceId: "s1", serviceName: "Corte" }] as never);
    jest.mocked(listMyProfessionalAgenda).mockResolvedValue([]);
    jest.mocked(getAvailableSlots).mockResolvedValue([slotAt(future(3))] as never);
    jest.mocked(listAgendaDates).mockResolvedValue([]);
  });

  it("has an 'Agendar' button that opens the type step with no slot", async () => {
    const view = await renderAgenda();

    await fireEvent.press(await view.findByTestId("professional-new-booking"));
    expect(mockPush).toHaveBeenCalledWith("/professional-book-type");
  });

  it("a free slot opens the type step with its date, time and the free minutes", async () => {
    const start = future(3);
    const next = future(4);

    jest.mocked(getAvailableSlots).mockResolvedValue([slotAt(start)] as never);
    jest.mocked(listMyProfessionalAgenda).mockResolvedValue([{ customerName: "Ana", endsAt: next, id: "a1", occupiedUntil: next, startsAt: next, status: "scheduled" }] as never);
    const view = await renderAgenda();

    // The next appointment must be on the screen before the tap: its start is where the free time ends.
    await view.findByTestId("professional-appointment-a1");
    await fireEvent.press(await view.findByTestId("professional-free-slot"));
    expect(mockPush).toHaveBeenCalledWith({ params: { localDate: "2099-12-10", localTime: "10:00:00", startsAt: start, until: next }, pathname: "/professional-book-type" });
  });

  it("confirms a booking once when it comes back from the flow", async () => {
    mockParams = { booked: "1" };
    const view = await renderAgenda();

    await waitFor(() => expect(view.getByText("Atendimento agendado.")).toBeTruthy());
    expect(mockSetParams).toHaveBeenCalledWith({ booked: undefined });
  });

  it("confirms a move once when it comes back with moved=1", async () => {
    mockParams = { moved: "1" };
    const view = await renderAgenda();

    await waitFor(() => expect(view.getByText("Agendamento remarcado.")).toBeTruthy());
    expect(mockSetParams).toHaveBeenCalledWith({ moved: undefined });
  });

  it("uses bookingWindowDays=1 and exposes appointments beyond it", async () => {
    mockShop = { bookingWindowDays: 1, name: "Shop" };
    jest.mocked(listAgendaDates).mockImplementation(async (_sb, { year }) => (year === 2099 ? ["2099-12-10", "2099-12-15"] : ["2100-01-10"]));
    const view = await renderAgenda();

    await waitFor(() => expect(lastPickerProps()?.beyondWindowDates).toEqual(["2099-12-15", "2100-01-10"]));
    expect(lastPickerProps()).toMatchObject({
      markedDates: ["2099-12-10", "2099-12-15", "2100-01-10"],
      maxDate: "2099-12-11",
      selectedDate: "2099-12-10",
      testID: "professional-agenda-date",
      today: "2099-12-10",
    });
    expect(view.getByTestId("agenda-day-picker")).toBeTruthy();
  });

  it("uses bookingWindowDays=365 and loads current and next year dots", async () => {
    mockShop = { bookingWindowDays: 365, name: "Shop" };
    jest.mocked(listAgendaDates).mockImplementation(async (_sb, { year }) => (year === 2100 ? ["2100-08-20"] : ["2099-12-10"]));
    await renderAgenda();

    await waitFor(() => expect(lastPickerProps()?.markedDates).toEqual(["2099-12-10", "2100-08-20"]));
    expect(lastPickerProps().maxDate).toBe("2100-12-10");
    expect(listAgendaDates).toHaveBeenCalledWith(expect.anything(), { targetShop: null, year: 2099 });
    expect(listAgendaDates).toHaveBeenCalledWith(expect.anything(), { targetShop: null, year: 2100 });
  });

  it("shows hint and skips free slots on a beyond-window appointment day", async () => {
    mockShop = { bookingWindowDays: 7, name: "Shop" };
    jest.mocked(listAgendaDates).mockImplementation(async (_sb, { year }) => (year === 2100 ? ["2100-01-20"] : []));
    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => (
      input.rangeStart === "2100-01-01" ? [appointmentAt("beyond-1", "2100-01-20T15:00:00Z")] as never : []
    ));
    const view = await renderAgenda();

    await waitFor(() => expect(lastPickerProps()?.beyondWindowDates).toEqual(["2100-01-20"]));
    jest.mocked(getAvailableSlots).mockClear();
    await act(() => lastPickerProps().onChange("2100-01-20"));

    await waitFor(() => expect(view.getByText("Fora da janela de agendamento — apenas horários já marcados.")).toBeTruthy());
    await view.findByTestId("professional-appointment-beyond-1");
    expect(getAvailableSlots).not.toHaveBeenCalled();
    expect(view.queryByTestId("professional-free-slot")).toBeNull();
  });

  it("skips free slots and shows empty message on a past day", async () => {
    const view = await renderAgenda();

    await view.findByTestId("professional-free-slot");
    jest.mocked(getAvailableSlots).mockClear();
    await act(() => lastPickerProps().onChange("2099-12-09"));

    await waitFor(() => expect(view.getByText("Nenhum agendamento neste dia.")).toBeTruthy());
    expect(getAvailableSlots).not.toHaveBeenCalled();
  });

  it("loads every page for the full month and pending list when there are over 100 rows", async () => {
    const page100 = Array.from({ length: 100 }, (_, i) => appointmentAt(`p-${i}`, "2099-12-10T15:00:00Z"));
    const page2 = [appointmentAt("p-100", "2099-12-10T16:00:00Z"), appointmentAt("p-101", "2099-12-10T17:00:00Z")];
    const pending100 = Array.from({ length: 100 }, (_, i) => appointmentAt(`old-${i}`, "2099-11-20T12:00:00Z"));
    const pendingLast = [appointmentAt("old-100", "2099-11-21T12:00:00Z")];

    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => {
      if (input.rangeStart === "2099-12-01" && input.rangeEnd === "2099-12-31") {
        return (input.offset === 0 ? page100 : page2) as never;
      }
      if (input.rangeStart === "2099-11-10" && input.rangeEnd === "2099-12-10") {
        return (input.offset === 0 ? pending100 : pendingLast) as never;
      }
      return [];
    });

    const view = await renderAgenda();

    await view.findByTestId("professional-appointment-p-101");
    await view.findByTestId("professional-appointment-old-100");
    expect(listMyProfessionalAgenda).toHaveBeenCalledWith(expect.anything(), { limit: 100, offset: 0, rangeEnd: "2099-12-31", rangeStart: "2099-12-01" });
    expect(listMyProfessionalAgenda).toHaveBeenCalledWith(expect.anything(), { limit: 100, offset: 100, rangeEnd: "2099-12-31", rangeStart: "2099-12-01" });
    expect(listMyProfessionalAgenda).toHaveBeenCalledWith(expect.anything(), { limit: 100, offset: 0, rangeEnd: "2099-12-10", rangeStart: "2099-11-10" });
    expect(listMyProfessionalAgenda).toHaveBeenCalledWith(expect.anything(), { limit: 100, offset: 100, rangeEnd: "2099-12-10", rangeStart: "2099-11-10" });
  });

  it("hides dot errors without hiding the agenda or picker", async () => {
    jest.mocked(listAgendaDates).mockRejectedValue(new Error("dots failed"));
    jest.mocked(listMyProfessionalAgenda).mockResolvedValue([appointmentAt("a1", future(2))] as never);
    const view = await renderAgenda();

    await view.findByTestId("professional-appointment-a1");
    expect(view.getByTestId("agenda-day-picker")).toBeTruthy();
    expect(lastPickerProps().markedDates).toEqual([]);
    expect(view.queryByTestId("professional-agenda-retry")).toBeNull();
    expect(view.queryByTestId("professional-pending-retry")).toBeNull();
    expect(view.queryByTestId("professional-slots-retry")).toBeNull();
  });

  it("shows independent ErrorRetry for agenda, pending, and slots without hiding the others", async () => {
    let failMonth = true;
    let failPending = true;
    let failSlots = true;

    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => {
      if (input.rangeStart === "2099-12-01") {
        if (failMonth) throw new Error("month boom");
        return [appointmentAt("a-ok", future(2))] as never;
      }
      if (input.rangeStart === "2099-11-10") {
        if (failPending) throw new Error("pending boom");
        return [appointmentAt("old-ok", "2099-12-09T12:00:00Z")] as never;
      }
      return [];
    });
    jest.mocked(getAvailableSlots).mockImplementation(async () => {
      if (failSlots) throw new Error("slots boom");
      return [slotAt(future(3))] as never;
    });

    const view = await renderAgenda();

    await view.findByTestId("professional-agenda-retry");
    await view.findByTestId("professional-pending-retry");
    await view.findByTestId("professional-slots-retry");
    expect(view.getByTestId("agenda-day-picker")).toBeTruthy();
    expect(view.getByTestId("professional-day-summary")).toBeTruthy();

    failMonth = false;
    await fireEvent.press(within(view.getByTestId("professional-agenda-retry")).getByRole("button"));
    await view.findByTestId("professional-appointment-a-ok");
    expect(view.getByTestId("professional-pending-retry")).toBeTruthy();
    expect(view.getByTestId("professional-slots-retry")).toBeTruthy();

    failPending = false;
    await fireEvent.press(within(view.getByTestId("professional-pending-retry")).getByRole("button"));
    await view.findByTestId("professional-appointment-old-ok");
    expect(view.getByTestId("professional-slots-retry")).toBeTruthy();

    failSlots = false;
    await fireEvent.press(within(view.getByTestId("professional-slots-retry")).getByRole("button"));
    await view.findByTestId("professional-free-slot");
    expect(view.queryByTestId("professional-agenda-retry")).toBeNull();
    expect(view.queryByTestId("professional-pending-retry")).toBeNull();
    expect(view.queryByTestId("professional-slots-retry")).toBeNull();
  });

  it("keeps the picker and summary visible while the month agenda is still loading", async () => {
    jest.mocked(listMyProfessionalAgenda).mockImplementation(() => new Promise(() => undefined));
    const view = await renderAgenda();

    await view.findByTestId("agenda-day-picker");
    expect(view.getByTestId("professional-day-summary")).toBeTruthy();
    await act(() => lastPickerProps().onChange("2099-12-12"));
    await waitFor(() => expect(lastPickerProps().selectedDate).toBe("2099-12-12"));
  });

  it("shows 'Agendar' and routes move to owner-move-appointment with from=mine in owner mode", async () => {
    mockProfile = { role: "owner", userId: "u1" };
    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => (
      input.rangeStart === "2099-12-01" ? [appointmentAt("a1", future(2), { customerPhone: "11999990000" })] as never : []
    ));
    const view = await renderAgenda(React.createElement(OwnerProfessionalAgendaScreen));

    await fireEvent.press(await view.findByTestId("professional-new-booking"));
    expect(mockPush).toHaveBeenCalledWith("/book-type");

    await fireEvent.press(await view.findByTestId("professional-appointment-card-a1"));
    expect(await view.findByTestId("professional-remind-a1")).toBeTruthy();
    await fireEvent.press(await view.findByTestId("professional-move-a1"));
    expect(mockPush).toHaveBeenCalledWith({
      params: { appointmentId: "a1", date: "2099-12-10", from: "mine" },
      pathname: "/owner-move-appointment",
    });
  });

  it("does not include customerName in /move-appointment URL params", async () => {
    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => (
      input.rangeStart === "2099-12-01" ? [appointmentAt("a1", future(2))] as never : []
    ));
    const view = await renderAgenda();

    await fireEvent.press(await view.findByTestId("professional-appointment-card-a1"));
    await fireEvent.press(await view.findByTestId("professional-move-a1"));
    expect(mockPush).toHaveBeenCalledWith({
      params: { appointmentId: "a1", date: "2099-12-10" },
      pathname: "/move-appointment",
    });
  });

  it("invalidates shared agenda keys, earnings, sold packages, and customer records on status update", async () => {
    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => (
      input.rangeStart === "2099-12-01" ? [appointmentAt("a1", "2099-12-10T14:00:00Z", { customerId: "cust-9" })] as never : []
    ));
    jest.mocked(setMyAppointmentStatus).mockResolvedValue({} as never);
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await renderAgenda(React.createElement(ProfessionalAgendaScreen), client);

    await fireEvent.press(await view.findByTestId("professional-complete-a1"));
    await waitFor(() => expect(view.getByText("Agendamento atualizado.")).toBeTruthy());

    for (const key of AGENDA_INVALIDATION_KEYS) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [...key] });
    }
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-customer", "cust-9"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-client", "cust-9"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["professional-earnings"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-sold-packages"] });
  });

  it("advances today and selectedDate automatically after midnight when no date was picked", async () => {
    let onAppState: ((state: string) => void) | undefined;
    const listenerSpy = jest.spyOn(AppState, "addEventListener").mockImplementation((_event, handler) => {
      onAppState = handler as (state: string) => void;
      return { remove: jest.fn() } as never;
    });
    try {
      await renderAgenda();
      await waitFor(() => expect(lastPickerProps()?.today).toBe("2099-12-10"));

      await act(async () => {
        jest.setSystemTime(new Date("2099-12-11T04:00:00Z"));
        onAppState?.("active");
      });
      await waitFor(() => expect(lastPickerProps()?.today).toBe("2099-12-11"));
      expect(lastPickerProps()?.selectedDate).toBe("2099-12-11");
    } finally {
      listenerSpy.mockRestore();
    }
  });

  it("invalidates shared agenda keys when PackageDetailScreen marks a package paid or ends it", async () => {
    mockParams = { id: "cp1" };
    jest.mocked(getCustomerPackage).mockResolvedValue({
      appointments: [],
      customerId: "c1",
      customerName: "Ana",
      expiresOn: null,
      id: "cp1",
      items: [],
      name: "Pack",
      noShowCount: 0,
      paidAt: null,
      priceCents: 10000,
      remainingTotal: 2,
      shopTimezone: "America/Sao_Paulo",
      status: "active",
    } as never);
    jest.mocked(setPackagePaid).mockResolvedValue({} as never);
    jest.mocked(endPackage).mockResolvedValue({} as never);

    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await renderAgenda(React.createElement(PackageDetailScreen, { bookPath: "/package-book", role: "owner" }), client);

    await fireEvent.press(await view.findByTestId("package-toggle-paid"));
    await waitFor(() => expect(setPackagePaid).toHaveBeenCalledWith(expect.anything(), "cp1", true));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["agenda-dates"] }));
    for (const key of AGENDA_INVALIDATION_KEYS) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [...key] });
    }
  });
});
