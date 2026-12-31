import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockDismissTo = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};
const mockRpc = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(() => callback(), [callback]),
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/appointments",
  useRouter: () => ({ dismissTo: mockDismissTo, push: jest.fn(), replace: jest.fn(), setParams: mockSetParams }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1", selfBooking: true } }) }));
jest.mock("../../src/features/shops/open-on-business", () => ({ useOpenOnBusiness: () => jest.fn() }));
jest.mock("../../src/features/appointments/lifecycle", () => ({
  HISTORY_PAGE_SIZE: 20,
  cancelAppointment: jest.fn(),
  isLifecycleWindowOpen: () => true,
  listMyAppointments: jest.fn().mockResolvedValue([]),
  rescheduleAppointment: jest.fn().mockResolvedValue({}),
}));
jest.mock("../../src/features/appointments/use-appointment-cards", () => ({ useAppointmentCards: () => () => null }));
jest.mock("../../src/features/appointments/RescheduleFlow", () => ({
  RescheduleFlow: ({ onMoved }: { onMoved: () => Promise<void> }) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: () => void onMoved(), testID: "stub-moved" }),
}));

import RescheduleRoute from "../../app/(customer)/reschedule";
import AppointmentsScreen from "../../app/(customer)/(tabs)/appointments";
import CustomerPackagesScreen from "../../app/(customer)/me/packages";
import i18n from "../../src/i18n";

function renderScreen(component: React.ComponentType) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(component)));
}

describe("customer return confirmations", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  it("reschedule dismisses to /appointments with rescheduled=1", async () => {
    mockParams = { appointmentId: "a1", professionalId: "p1", professionalServiceId: "ps1" };
    const view = await renderScreen(RescheduleRoute);

    await fireEvent.press(view.getByTestId("stub-moved"));

    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith({ params: { rescheduled: "1" }, pathname: "/appointments" }));
  });

  it("appointments shows reschedule.done toast and clears rescheduled param", async () => {
    mockParams = { rescheduled: "1" };
    const view = await renderScreen(AppointmentsScreen);

    expect(await view.findByText("Agendamento remarcado.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ rescheduled: undefined });
  });

  it("me/packages shows packages.customer.requested toast and clears requested param", async () => {
    mockParams = { requested: "1" };
    const view = await renderScreen(CustomerPackagesScreen);

    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(await view.findByText("Pedido de pacote enviado. Aguardando confirmação.")).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ requested: undefined });
  });
});
