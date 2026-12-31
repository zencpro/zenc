import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";
import { AppState } from "react-native";

import OwnerProfessionalAgendaScreen from "../../app/(owner)/my-professional-agenda";
import ProfessionalAgendaScreen from "../../app/(professional)/my-agenda";
import { listAgendaDates } from "../../src/features/appointments/agenda-dates";
import { AGENDA_INVALIDATION_KEYS } from "../../src/features/appointments/agenda-query-keys";
import { cancelAppointment } from "../../src/features/appointments/lifecycle";
import { listMyProfessionalAgenda, setMyAppointmentStatus } from "../../src/features/appointments/professional-agenda";
import { getAvailableSlots } from "../../src/features/availability/api";
import { endPackage, getCustomerPackage, setPackagePaid } from "../../src/features/packages/api";
import { PackageDetailScreen } from "../../src/features/packages/PackageDetailScreen";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

const mockPush = jest.fn();
const mockSetParams = jest.fn();
const mockAgendaDayPicker = jest.fn();
const mockAppointmentSheet = jest.fn();
let mockParams: Record<string, string> = {};
let mockProfile: { role: "owner" | "professional"; userId: string } = { role: "professional", userId: "u1" };
let mockShop: { bookingWindowDays?: number; name: string } = { bookingWindowDays: 30, name: "Shop" };

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/my-agenda",
  useRouter: () => ({ back: jest.fn(), push: (...args: unknown[]) => mockPush(...args), replace: jest.fn(), setParams: (...args: unknown[]) => mockSetParams(...args) }),
  useSegments: () => [],
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: mockProfile,
    session: { user: { id: mockProfile.userId } },
    supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: mockShop }),
  useOptionalCurrentShop: () => ({ shop: mockShop }),
}));
jest.mock("../../src/features/professionals/api", () => ({ getMyProfessionalProfile: jest.fn(), listMyProfessionalServices: jest.fn() }));
jest.mock("../../src/features/availability/api", () => ({ getAvailableSlots: jest.fn() }));
jest.mock("../../src/features/appointments/lifecycle", () => ({ cancelAppointment: jest.fn() }));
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
jest.mock("../../src/components/domain/AppointmentSheet", () => ({
  AppointmentSheet: (props: { appointment: { id: string } | null; onCancel: () => void; onMove?: () => void; remindUrl?: string | null; testPrefix: string }) => {
    mockAppointmentSheet(props);
    if (!props.appointment) return null;
    const ReactModule = jest.requireActual<typeof import("react")>("react");
    const { Pressable, View } = jest.requireActual<typeof import("react-native")>("react-native");
    const id = props.appointment.id;
    return ReactModule.createElement(
      View,
      { testID: `${props.testPrefix}-sheet` },
      props.remindUrl ? ReactModule.createElement(View, { testID: `${props.testPrefix}-remind-${id}` }) : null,
      props.onMove ? ReactModule.createElement(Pressable, { onPress: props.onMove, testID: `${props.testPrefix}-move-${id}` }) : null,
      ReactModule.createElement(Pressable, { onPress: props.onCancel, testID: `${props.testPrefix}-cancel-${id}` }),
    );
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

  it("renders AppBand without hub arrow and with a single notification bell on both professional and owner own agendas", async () => {
    const proView = await renderAgenda(React.createElement(ProfessionalAgendaScreen));
    expect(proView.getByTestId("shop-hub-band")).toBeTruthy();
    expect(proView.queryByTestId("hub-band-back")).toBeNull();
    expect(proView.getAllByTestId("notification-bell")).toHaveLength(1);
    await proView.unmount();

    mockProfile = { role: "owner", userId: "o1" };
    const ownerView = await renderAgenda(React.createElement(OwnerProfessionalAgendaScreen));
    expect(ownerView.getByTestId("shop-hub-band")).toBeTruthy();
    expect(ownerView.queryByTestId("hub-band-back")).toBeNull();
    expect(ownerView.getAllByTestId("notification-bell")).toHaveLength(1);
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

    await waitFor(() => expect(view.getByText("Agendamento criado.")).toBeTruthy());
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
    let dotCalls = 0;
    jest.mocked(listAgendaDates).mockImplementation(() => {
      dotCalls += 1;
      return Promise.reject(new Error("dots failed"));
    });
    jest.mocked(listMyProfessionalAgenda).mockResolvedValue([appointmentAt("a1", future(2))] as never);
    const view = await renderAgenda();

    await view.findByTestId("professional-appointment-a1");
    await waitFor(() => expect(dotCalls).toBe(2));
    await act(async () => {
      await Promise.resolve();
    });
    expect(view.getByTestId("agenda-day-picker")).toBeTruthy();
    expect(lastPickerProps().markedDates).toEqual([]);
    expect(view.queryByTestId("professional-agenda-retry")).toBeNull();
    expect(view.queryByTestId("professional-pending-retry")).toBeNull();
    expect(view.queryByTestId("professional-slots-retry")).toBeNull();
  });

  it("hides free slots while the day list failed so unknown gaps are never offered", async () => {
    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => {
      if (input.rangeStart === "2099-12-01") throw new Error("month boom");
      return [];
    });
    jest.mocked(getAvailableSlots).mockResolvedValue([slotAt(future(3))] as never);
    const view = await renderAgenda();

    await view.findByTestId("professional-agenda-retry");
    await waitFor(() => expect(getAvailableSlots).toHaveBeenCalled());
    expect(view.queryByTestId("professional-free-slot")).toBeNull();
    expect(view.queryByTestId("professional-slots-retry")).toBeNull();
  });

  it("shows professional.error once with retry, hides dependent sections, and retries everything on one tap", async () => {
    let failProfile = true;
    jest.mocked(getMyProfessionalProfile).mockImplementation(async () => {
      if (failProfile) throw new Error("profile boom");
      return { id: "pro1", name: "Pro" } as never;
    });
    jest.mocked(listMyProfessionalAgenda).mockRejectedValue(new Error("agenda boom"));
    const view = await renderAgenda();

    await view.findByTestId("professional-profile-retry");
    expect(within(view.getByTestId("professional-profile-retry")).getByText(i18n.t("professional.agenda.loadError"))).toBeTruthy();
    expect(view.getAllByTestId(/-retry$/)).toHaveLength(1);
    expect(view.queryByTestId("professional-day-summary")).toBeNull();
    expect(view.queryByTestId("professional-pending-closure")).toBeNull();
    expect(view.queryByTestId("professional-agenda-retry")).toBeNull();
    expect(view.queryByTestId("professional-slots-retry")).toBeNull();

    await waitFor(() => expect(listMyProfessionalAgenda).toHaveBeenCalledTimes(2));
    failProfile = false;
    jest.mocked(listMyProfessionalAgenda).mockResolvedValue([]);
    await fireEvent.press(within(view.getByTestId("professional-profile-retry")).getByRole("button"));
    await view.findByTestId("professional-day-summary");
    expect(view.queryByTestId("professional-profile-retry")).toBeNull();
    expect(view.queryByTestId("professional-agenda-retry")).toBeNull();
    expect(listMyProfessionalAgenda).toHaveBeenCalledTimes(4);
    await view.unmount();

    // Profile fails alone: own message and testID, hides dependent sections.
    failProfile = true;
    jest.mocked(getMyProfessionalProfile).mockClear();
    jest.mocked(listMyProfessionalAgenda).mockClear();
    const solo = await renderAgenda();
    await solo.findByTestId("professional-profile-retry");
    expect(within(solo.getByTestId("professional-profile-retry")).getByText(i18n.t("professional.agenda.loadError"))).toBeTruthy();
    expect(solo.queryByTestId("professional-day-summary")).toBeNull();
    expect(solo.queryByTestId("professional-pending-closure")).toBeNull();

    failProfile = false;
    await fireEvent.press(within(solo.getByTestId("professional-profile-retry")).getByRole("button"));
    await solo.findByTestId("professional-day-summary");
    expect(solo.queryByTestId("professional-profile-retry")).toBeNull();
    expect(getMyProfessionalProfile).toHaveBeenCalledTimes(2);
  });

  it("shows services retry with loadFailed.services instead of empty slots when services fail", async () => {
    let failServices = true;
    jest.mocked(listMyProfessionalServices).mockImplementation(async () => {
      if (failServices) throw new Error("services boom");
      return [{ active: true, durationMinutes: 30, priceCents: 4000, professionalServiceId: "ps1", serviceId: "s1", serviceName: "Corte" }] as never;
    });
    const view = await renderAgenda();

    await view.findByTestId("professional-services-retry");
    expect(view.getByText("Não foi possível carregar os serviços.")).toBeTruthy();
    expect(view.queryByText("Sem horários livres")).toBeNull();

    failServices = false;
    await fireEvent.press(within(view.getByTestId("professional-services-retry")).getByRole("button"));
    await view.findByTestId("professional-free-slot");
    expect(view.queryByTestId("professional-services-retry")).toBeNull();
  });

  it("reports each agenda, pending, and slots failure alone, and shows one card retrying all three together", async () => {
    // Month agenda fails alone: hides summary zeros, retries only month.
    let failMonth = true;
    let failPending = false;
    let failSlots = false;
    let monthCalls = 0;
    let pendingCalls = 0;
    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => {
      if (input.rangeStart === "2099-12-01") {
        monthCalls += 1;
        if (failMonth) throw new Error("month boom");
        return [appointmentAt("a-ok", future(2))] as never;
      }
      if (input.rangeStart === "2099-11-10") {
        pendingCalls += 1;
        if (failPending) throw new Error("pending boom");
        return [appointmentAt("old-ok", "2099-12-09T12:00:00Z")] as never;
      }
      return [];
    });
    jest.mocked(getAvailableSlots).mockImplementation(async () => {
      if (failSlots) throw new Error("slots boom");
      return [slotAt(future(3))] as never;
    });

    const monthView = await renderAgenda();
    await monthView.findByTestId("professional-agenda-retry");
    expect(within(monthView.getByTestId("professional-agenda-retry")).getByText(i18n.t("professional.agenda.loadError"))).toBeTruthy();
    expect(monthView.getByTestId("agenda-day-picker")).toBeTruthy();
    expect(monthView.queryByTestId("professional-day-summary")).toBeNull();
    failMonth = false;
    await fireEvent.press(within(monthView.getByTestId("professional-agenda-retry")).getByRole("button"));
    await monthView.findByTestId("professional-appointment-a-ok");
    expect(monthView.getByTestId("professional-day-summary")).toBeTruthy();
    expect(monthCalls).toBe(2);
    expect(pendingCalls).toBe(1);
    expect(getAvailableSlots).toHaveBeenCalledTimes(1);
    await monthView.unmount();

    // Pending fails alone.
    monthCalls = 0;
    pendingCalls = 0;
    failPending = true;
    jest.mocked(getAvailableSlots).mockClear();
    const pendingView = await renderAgenda();
    await pendingView.findByTestId("professional-pending-retry");
    expect(within(pendingView.getByTestId("professional-pending-retry")).getByText(i18n.t("professional.agenda.loadError"))).toBeTruthy();
    expect(pendingView.getByTestId("agenda-day-picker")).toBeTruthy();
    failPending = false;
    await fireEvent.press(within(pendingView.getByTestId("professional-pending-retry")).getByRole("button"));
    await pendingView.findByTestId("professional-appointment-old-ok");
    expect(pendingCalls).toBe(2);
    expect(monthCalls).toBe(1);
    expect(getAvailableSlots).toHaveBeenCalledTimes(1);
    await pendingView.unmount();

    // Slots fails alone.
    monthCalls = 0;
    pendingCalls = 0;
    failSlots = true;
    jest.mocked(getAvailableSlots).mockClear();
    const slotsView = await renderAgenda();
    await slotsView.findByTestId("professional-slots-retry");
    expect(within(slotsView.getByTestId("professional-slots-retry")).getByText(i18n.t("professional.agenda.loadError"))).toBeTruthy();
    expect(slotsView.getByTestId("agenda-day-picker")).toBeTruthy();
    failSlots = false;
    await fireEvent.press(within(slotsView.getByTestId("professional-slots-retry")).getByRole("button"));
    await slotsView.findByTestId("professional-free-slot");
    expect(getAvailableSlots).toHaveBeenCalledTimes(2);
    expect(monthCalls).toBe(1);
    expect(pendingCalls).toBe(1);
    await slotsView.unmount();

    // All three fail together: one card with loadFailed.several, hides summary zeros, one tap retries all three.
    monthCalls = 0;
    pendingCalls = 0;
    failMonth = true;
    failPending = true;
    failSlots = true;
    jest.mocked(getAvailableSlots).mockClear();
    const allView = await renderAgenda();
    await waitFor(() => expect(allView.getAllByTestId(/-retry$/)).toHaveLength(1));
    await waitFor(() => expect(allView.getByText(i18n.t("loadFailed.several"))).toBeTruthy());
    expect(allView.queryByText(i18n.t("professional.agenda.slotsTitle"))).toBeNull();
    expect(allView.getByTestId("agenda-day-picker")).toBeTruthy();
    // Its zeros would be a wrong answer while the day did not load.
    expect(allView.queryByTestId("professional-day-summary")).toBeNull();

    failMonth = false;
    failPending = false;
    failSlots = false;
    await fireEvent.press(within(allView.getByTestId(/-retry$/)).getByRole("button"));
    await allView.findByTestId("professional-appointment-a-ok");
    await allView.findByTestId("professional-appointment-old-ok");
    await allView.findByTestId("professional-free-slot");
    expect(allView.queryByTestId(/-retry$/)).toBeNull();
    expect(monthCalls).toBe(2);
    expect(pendingCalls).toBe(2);
    expect(getAvailableSlots).toHaveBeenCalledTimes(2);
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
    const original = AppState.addEventListener;
    let onAppState: ((state: string) => void) | undefined;
    AppState.addEventListener = ((_event: string, handler: (state: string) => void) => {
      onAppState = handler;
      return { remove: jest.fn() };
    }) as typeof AppState.addEventListener;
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
      AppState.addEventListener = original;
    }
  });

  it("keeps a manually picked date past midnight while today advances", async () => {
    const original = AppState.addEventListener;
    let onAppState: ((state: string) => void) | undefined;
    AppState.addEventListener = ((_event: string, handler: (state: string) => void) => {
      onAppState = handler;
      return { remove: jest.fn() };
    }) as typeof AppState.addEventListener;
    try {
      await renderAgenda();
      await waitFor(() => expect(lastPickerProps()?.today).toBe("2099-12-10"));
      await act(() => lastPickerProps().onChange("2099-12-15"));
      await waitFor(() => expect(lastPickerProps()?.selectedDate).toBe("2099-12-15"));

      await act(async () => {
        jest.setSystemTime(new Date("2099-12-11T04:00:00Z"));
        onAppState?.("active");
      });
      await waitFor(() => expect(lastPickerProps()?.today).toBe("2099-12-11"));
      expect(lastPickerProps()?.selectedDate).toBe("2099-12-15");
    } finally {
      AppState.addEventListener = original;
    }
  });

  it("invalidates shared agenda keys and customer record after cancelling from AppointmentSheet", async () => {
    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => (
      input.rangeStart === "2099-12-01" ? [appointmentAt("a1", future(2), { customerId: "cust-cancel" })] as never : []
    ));
    jest.mocked(cancelAppointment).mockResolvedValue({} as never);
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await renderAgenda(React.createElement(ProfessionalAgendaScreen), client);

    await fireEvent.press(await view.findByTestId("professional-appointment-card-a1"));
    await fireEvent.press(await view.findByTestId("professional-cancel-a1"));
    await waitFor(() => expect(cancelAppointment).toHaveBeenCalledWith(expect.anything(), "a1"));
    await waitFor(() => expect(view.getByText("Agendamento cancelado.")).toBeTruthy());

    for (const key of AGENDA_INVALIDATION_KEYS) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [...key] });
    }
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-customer", "cust-cancel"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-client", "cust-cancel"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["professional-earnings"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-sold-packages"] });
  });

  it("markPaid invalidates the customer captured in askPaid, not the open sheet customer", async () => {
    mockProfile = { role: "owner", userId: "u1" };
    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => (
      input.rangeStart === "2099-12-01"
        ? [
          appointmentAt("a-pack", "2099-12-10T14:00:00Z", {
            customerId: "cust-pack",
            customerPackageId: "pkg-1",
            packageCompletedBefore: 0,
            packageName: "Plano Corte",
            packagePaid: false,
          }),
          appointmentAt("a-other", future(2), { customerId: "cust-other" }),
        ] as never
        : []
    ));
    jest.mocked(setMyAppointmentStatus).mockResolvedValue({} as never);
    jest.mocked(setPackagePaid).mockResolvedValue({} as never);
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await renderAgenda(React.createElement(OwnerProfessionalAgendaScreen), client);

    await fireEvent.press(await view.findByTestId("professional-appointment-card-a-other"));
    await fireEvent.press(await view.findByTestId("professional-complete-a-pack"));
    await fireEvent.press(await view.findByTestId("package-paid-yes"));
    await waitFor(() => expect(setPackagePaid).toHaveBeenCalledWith(expect.anything(), "pkg-1", true));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-customer", "cust-pack"] }));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-client", "cust-pack"] });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["owner-customer", "cust-other"] });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["my-client", "cust-other"] });
  });

  it("forgets a missing ?open= id after lists load and forgets openId when another day is picked", async () => {
    mockParams = { open: "missing-1" };
    let includeMissing = false;
    jest.mocked(listMyProfessionalAgenda).mockImplementation(async (_sb, input) => (
      input.rangeStart === "2099-12-01"
        ? (includeMissing ? [appointmentAt("missing-1", future(2))] : [appointmentAt("a1", future(2))]) as never
        : []
    ));
    const client = makeClient();
    const view = await renderAgenda(React.createElement(ProfessionalAgendaScreen), client);

    await view.findByTestId("professional-appointment-a1");
    await waitFor(() => expect(view.queryByTestId("professional-sheet")).toBeNull());

    includeMissing = true;
    await act(async () => {
      await client.refetchQueries({ queryKey: ["professional-agenda"] });
    });
    await view.findByTestId("professional-appointment-missing-1");
    expect(view.queryByTestId("professional-sheet")).toBeNull();

    await fireEvent.press(await view.findByTestId("professional-appointment-card-missing-1"));
    await view.findByTestId("professional-sheet");
    await act(() => lastPickerProps().onChange("2099-12-12"));
    await waitFor(() => expect(view.queryByTestId("professional-sheet")).toBeNull());
  });

  it("invalidates shared agenda keys and customer record when PackageDetailScreen marks paid and ends the package", async () => {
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
    let resolveEnd: (() => void) | undefined;
    jest.mocked(endPackage).mockImplementation(() => new Promise((resolve) => {
      resolveEnd = () => resolve({} as never);
    }));

    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const view = await renderAgenda(React.createElement(PackageDetailScreen, { bookPath: "/package-book", role: "owner" }), client);

    await fireEvent.press(await view.findByTestId("package-toggle-paid"));
    await waitFor(() => expect(setPackagePaid).toHaveBeenCalledWith(expect.anything(), "cp1", true));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-customer", "c1"] }));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-client", "c1"] });
    for (const key of AGENDA_INVALIDATION_KEYS) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [...key] });
    }

    invalidateSpy.mockClear();
    await fireEvent.press(await view.findByTestId("package-end"));
    await view.findByTestId("confirm-dialog");
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    expect(endPackage).toHaveBeenCalledTimes(1);
    expect(endPackage).toHaveBeenCalledWith(expect.anything(), "cp1");
    expect(view.getByTestId("confirm-dialog")).toBeTruthy();
    await waitFor(() => expect(view.getByTestId("confirm-dialog-confirm").props.accessibilityState?.disabled).toBe(true));

    await act(async () => {
      resolveEnd?.();
    });
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-customer", "c1"] }));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-client", "c1"] });
    for (const key of AGENDA_INVALIDATION_KEYS) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [...key] });
    }
  });
});
