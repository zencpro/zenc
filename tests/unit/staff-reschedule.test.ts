import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useGlobalSearchParams: () => ({}),
  usePathname: () => "/move-appointment",
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn() }),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { bookingWindowDays: 30, id: "s" } }), useOptionalCurrentShop: () => null }));
// The steps stand in for the real ones here (their own tests cover them): the time step reports an instant, with or without the confirmation.
jest.mock("../../src/features/availability/steps", () => {
  const { createElement } = jest.requireActual("react");
  const { Pressable, View } = jest.requireActual("react-native");

  return {
    DateStep: ({ onContinue, staff }: { onContinue: () => void; staff?: boolean }) => createElement(Pressable, { onPress: onContinue, testID: staff ? "stub-date-staff" : "stub-date" }),
    TimeStep: ({ excludeAppointmentId, onContinue, onSelect, staff }: { excludeAppointmentId?: string; onContinue: () => void; onSelect: (value: string, override?: boolean) => void; staff?: boolean }) =>
      createElement(View, { testID: `time-${staff ? "staff" : "customer"}-${excludeAppointmentId ?? "none"}` },
        createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:00:00Z", false); onContinue(); }, testID: "pick-free" }),
        createElement(Pressable, { onPress: () => { onSelect("2099-12-10T13:30:00Z", true); onContinue(); }, testID: "pick-confirmed" })),
  };
});

import { RescheduleFlow } from "../../src/features/appointments/RescheduleFlow";
import i18n from "../../src/i18n";
import { BookingConfirmationError } from "../../src/lib/errors/domain-errors";

const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
const show = (props: Record<string, unknown>) => render(React.createElement(QueryClientProvider, { client }, React.createElement(RescheduleFlow, { current: null, currentCard: null, onExit: jest.fn(), onMoved: jest.fn(), professionalId: "p1", professionalServiceId: "ps1", summaryRows: [], testPrefix: "move", ...props } as never)));

describe("RescheduleFlow for the staff", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => jest.clearAllMocks());

  it("sends the override only for a time the staff confirmed", async () => {
    const submit = jest.fn().mockResolvedValue({});
    const view = await show({ excludeAppointmentId: "a1", staff: true, submit });

    await fireEvent.press(view.getByTestId("stub-date-staff"));
    expect(view.getByTestId("time-staff-a1")).toBeTruthy();
    await fireEvent.press(view.getByTestId("pick-free"));
    await fireEvent.press(view.getByTestId("move-confirm"));
    await waitFor(() => expect(submit).toHaveBeenCalledWith("2099-12-10T13:00:00Z", false));
  });

  it("a confirmed time goes with the override", async () => {
    const submit = jest.fn().mockResolvedValue({});
    const view = await show({ staff: true, submit });

    await fireEvent.press(view.getByTestId("stub-date-staff"));
    await fireEvent.press(view.getByTestId("pick-confirmed"));
    await fireEvent.press(view.getByTestId("move-confirm"));
    await waitFor(() => expect(submit).toHaveBeenCalledWith("2099-12-10T13:30:00Z", true));
  });

  it("when the time stopped being free meanwhile, it asks, and retries confirmed", async () => {
    const submit = jest.fn().mockRejectedValueOnce(new BookingConfirmationError(["occupied"])).mockResolvedValue({});
    const view = await show({ staff: true, submit });

    await fireEvent.press(view.getByTestId("stub-date-staff"));
    await fireEvent.press(view.getByTestId("pick-free"));
    await fireEvent.press(view.getByTestId("move-confirm"));
    expect(await view.findByText("This time already has an appointment. Book anyway?")).toBeTruthy();
    expect(view.getByTestId("move-confirm")).toBeTruthy();

    await fireEvent.press(view.getByTestId("override-confirm"));
    await waitFor(() => expect(submit).toHaveBeenLastCalledWith("2099-12-10T13:00:00Z", true));
  });

  it("the customer's flow is unchanged: no staff steps, never an override", async () => {
    const submit = jest.fn().mockResolvedValue({});
    const view = await show({ submit });

    await fireEvent.press(view.getByTestId("stub-date"));
    expect(view.getByTestId("time-customer-none")).toBeTruthy();
    await fireEvent.press(view.getByTestId("pick-free"));
    await fireEvent.press(view.getByTestId("move-confirm"));
    await waitFor(() => expect(submit).toHaveBeenCalledWith("2099-12-10T13:00:00Z", false));
  });
});
