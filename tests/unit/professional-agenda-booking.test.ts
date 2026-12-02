import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import ProfessionalAgendaScreen from "../../app/(professional)/my-agenda";
import { listMyProfessionalAgenda } from "../../src/features/appointments/professional-agenda";
import { getAvailableSlots } from "../../src/features/availability/api";
import { getMyProfessionalProfile, listMyProfessionalServices } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

const mockPush = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ push: (...args: unknown[]) => mockPush(...args), setParams: (...args: unknown[]) => mockSetParams(...args) }),
}));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "professional", userId: "u1" }, supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { name: "Shop" } }) }));
jest.mock("../../src/features/professionals/api", () => ({ getMyProfessionalProfile: jest.fn(), listMyProfessionalServices: jest.fn() }));
jest.mock("../../src/features/availability/api", () => ({ getAvailableSlots: jest.fn() }));
jest.mock("../../src/features/appointments/professional-agenda", () => ({ ...jest.requireActual("../../src/features/appointments/professional-agenda"), listMyProfessionalAgenda: jest.fn(), setMyAppointmentStatus: jest.fn() }));
jest.mock("../../src/features/reports/api", () => ({ getMyProfessionalReport: jest.fn().mockResolvedValue({ days: [] }) }));
jest.mock("../../src/features/clients/api", () => ({ getMyClient: jest.fn() }));

const future = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const slotAt = (startsAt: string) => ({ endsAt: startsAt, localDate: "2099-12-10", localTime: "10:00:00", startsAt });
const renderAgenda = () => {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(ProfessionalAgendaScreen)));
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
    mockParams = {};
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ id: "pro1", name: "Pro" } as never);
    jest.mocked(listMyProfessionalServices).mockResolvedValue([{ active: true, durationMinutes: 30, priceCents: 4000, professionalServiceId: "ps1", serviceId: "s1", serviceName: "Corte" }] as never);
    jest.mocked(listMyProfessionalAgenda).mockResolvedValue([]);
    jest.mocked(getAvailableSlots).mockResolvedValue([slotAt(future(3))] as never);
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
});
