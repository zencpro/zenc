import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

const mockExit = jest.fn();
const mockFocus: Array<() => void> = [];
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  // The screens are tabs that stay mounted: "opening" one is a focus event, as in the app.
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]),
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockExit }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { bookingWindowDays: 30, id: "s" } }), useOptionalCurrentShop: () => null }));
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
import MoveAppointmentScreen from "../../app/(professional)/move-appointment";
import { RescheduleFlow } from "../../src/features/appointments/RescheduleFlow";
import i18n from "../../src/i18n";
import { hardwareBack } from "./hardware-back";

const back = hardwareBack();
const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
const wrap = (element: React.ReactElement) => React.createElement(QueryClientProvider, { client }, element);
const reopen = () => act(async () => mockFocus.forEach((callback) => callback()));
const toReview = async (view: Awaited<ReturnType<typeof render>>) => {
  await fireEvent.press(view.getByTestId("stub-date"));
  await fireEvent.press(view.getByTestId("stub-time"));
};

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  mockFocus.length = 0;
  back.install();
});

describe.each([
  ["the professional's move", MoveAppointmentScreen, { appointmentId: "a1", customerName: "Ana", professionalId: "p1", professionalServiceId: "ps1", serviceName: "Corte" }, { appointmentId: "a2", customerName: "Caio", professionalId: "p1", professionalServiceId: "ps1", serviceName: "Barba" }],
  ["the owner's conflict reschedule", ConflictRescheduleScreen, { conflictId: "c1", customerName: "Ana", occurrenceDate: "2099-12-08", professionalId: "p1", professionalServiceId: "ps1", serviceName: "Corte" }, { conflictId: "c2", customerName: "Caio", occurrenceDate: "2099-12-09", professionalId: "p1", professionalServiceId: "ps1", serviceName: "Barba" }],
])("%s", (_name, Screen, first, second) => {
  it("opens another appointment on the date step, not on Review with the previous time", async () => {
    mockParams = first;
    const view = await render(wrap(React.createElement(Screen)));
    await toReview(view);
    expect(view.getByText("Ana")).toBeTruthy();

    mockParams = second;
    await view.rerender(wrap(React.createElement(Screen)));
    await reopen();

    expect(view.getByTestId("stub-date")).toBeTruthy();
    expect(view.queryByText("Ana")).toBeNull();
  });

  it("opens the same appointment again from the start, too", async () => {
    mockParams = first;
    const view = await render(wrap(React.createElement(Screen)));
    await toReview(view);

    await reopen();

    expect(view.getByTestId("stub-date")).toBeTruthy();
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
