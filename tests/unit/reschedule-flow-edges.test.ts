import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockScreenEdges: Array<string[] | undefined> = [];
const mockKeyboardScrollProps: Array<Record<string, unknown>> = [];
const mockCardProps: Array<Record<string, unknown>> = [];
let mockParams: Record<string, string | string[] | undefined> = {};

const mockListMyAppointments = jest.fn();
const mockListMyProfessionalAgenda = jest.fn();
const mockListOwnerAgenda = jest.fn();
const mockListOwnerRecurrenceConflicts = jest.fn();

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 34, left: 10, right: 12, top: 44 }),
}));
jest.mock("../../src/components/ui/Screen", () => {
  const actual = jest.requireActual("../../src/components/ui/Screen");
  const { createElement } = jest.requireActual("react");

  return {
    ...actual,
    Screen: (props: Record<string, unknown>) => {
      mockScreenEdges.push(props.edges as string[] | undefined);
      return createElement(actual.Screen, props);
    },
  };
});
jest.mock("../../src/components/ui/Card", () => {
  const actual = jest.requireActual("../../src/components/ui/Card");
  const { createElement } = jest.requireActual("react");

  return {
    ...actual,
    Card: (props: Record<string, unknown>) => {
      mockCardProps.push(props);
      return createElement(actual.Card, props);
    },
  };
});
jest.mock("react-native-keyboard-controller", () => {
  const { createElement } = jest.requireActual("react");
  const { ScrollView } = jest.requireActual("react-native");

  return {
    KeyboardAwareScrollView: (props: Record<string, unknown>) => {
      mockKeyboardScrollProps.push(props);
      return createElement(ScrollView, props);
    },
  };
});
jest.mock("expo-router", () => ({
  useFocusEffect: () => undefined,
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/reschedule",
  useRouter: () => ({ dismissTo: jest.fn(), navigate: jest.fn(), push: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { bookingWindowDays: 30, id: "s", selfBooking: true } }),
  useOptionalCurrentShop: () => null,
}));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({
  useOwnerShopId: () => ({ data: "s", error: null, isLoading: false, refetch: jest.fn() }),
}));
jest.mock("../../src/features/appointments/lifecycle", () => ({
  listMyAppointments: (...args: unknown[]) => mockListMyAppointments(...args),
  rescheduleAppointment: jest.fn().mockResolvedValue({}),
}));
jest.mock("../../src/features/appointments/professional-agenda", () => ({
  listMyProfessionalAgenda: (...args: unknown[]) => mockListMyProfessionalAgenda(...args),
}));
jest.mock("../../src/features/appointments/agenda-query", () => ({
  listOwnerAgenda: (...args: unknown[]) => mockListOwnerAgenda(...args),
}));
jest.mock("../../src/features/recurrence/api", () => ({
  listOwnerRecurrenceConflicts: (...args: unknown[]) => mockListOwnerRecurrenceConflicts(...args),
  resolveRecurrenceConflict: jest.fn().mockResolvedValue(undefined),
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

import CustomerRescheduleRoute from "../../app/(customer)/reschedule";
import ConflictRescheduleScreen from "../../app/(owner)/conflict-reschedule";
import OwnerMoveAppointmentScreen from "../../app/(owner)/owner-move-appointment";
import MoveAppointmentScreen from "../../app/(professional)/move-appointment";
import { RescheduleFlow } from "../../src/features/appointments/RescheduleFlow";
import i18n from "../../src/i18n";

function flatten(style: unknown): Record<string, unknown> {
  return Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : ((style as Record<string, unknown>) ?? {});
}

function rootStyle(view: Awaited<ReturnType<typeof render>>) {
  const tree = view.toJSON() as { props?: { style?: unknown } } | null;
  return flatten(tree?.props?.style);
}

const createClient = () => new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
let client = createClient();
const wrap = (element: React.ReactElement) => React.createElement(QueryClientProvider, { client }, element);

const appt = {
  customerId: "cust-1",
  customerName: "Ana",
  customerPhone: null,
  endsAt: "2099-12-08T13:30:00Z",
  id: "a1",
  notes: null,
  professionalId: "p1",
  professionalName: "Bruno",
  professionalServiceId: "ps1",
  serviceDurationMinutesSnapshot: 30,
  serviceId: "s1",
  serviceNameSnapshot: "Haircut",
  servicePriceCentsSnapshot: 5000,
  shopId: "s",
  startsAt: "2099-12-08T13:00:00Z",
  status: "confirmed",
};

const conflict = {
  customerName: "Ana",
  customerPhone: null,
  id: "c1",
  localStartTime: "10:00",
  occurrenceDate: "2099-12-08",
  professionalId: "p1",
  professionalServiceId: "ps1",
  reason: "SLOT_UNAVAILABLE",
  seriesId: "sr1",
  serviceName: "Haircut",
  status: "open",
};

describe("RescheduleFlow edges, keyboard scroll, and summary card", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    client = createClient();
    mockScreenEdges.length = 0;
    mockKeyboardScrollProps.length = 0;
    mockCardProps.length = 0;
    mockParams = {};
    mockListMyAppointments.mockResolvedValue([]);
    mockListMyProfessionalAgenda.mockResolvedValue([appt]);
    mockListOwnerAgenda.mockResolvedValue([appt]);
    mockListOwnerRecurrenceConflicts.mockResolvedValue([conflict]);
  });

  it("defaults to bottom, left, and right safe-area edges (band owns top)", async () => {
    const view = await render(wrap(React.createElement(RescheduleFlow, {
      current: null, currentCard: null, onExit: jest.fn(), onMoved: jest.fn(), professionalId: "p1", professionalServiceId: "ps1", submit: jest.fn(), summaryRows: [["Service", "Haircut"]], testPrefix: "reschedule",
    })));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(mockScreenEdges[mockScreenEdges.length - 1]).toEqual(["left", "right", "bottom"]);
    expect(rootStyle(view)).toEqual(expect.objectContaining({ paddingBottom: 34, paddingLeft: 10, paddingRight: 12 }));
    expect(rootStyle(view)).not.toHaveProperty("paddingTop");
  });

  it("omits the bottom safe-area inset when passed top, left, and right", async () => {
    const view = await render(wrap(React.createElement(RescheduleFlow, {
      current: null, currentCard: null, edges: ["top", "left", "right"], onExit: jest.fn(), onMoved: jest.fn(), professionalId: "p1", professionalServiceId: "ps1", submit: jest.fn(), summaryRows: [["Service", "Haircut"]], testPrefix: "move",
    })));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(mockScreenEdges[mockScreenEdges.length - 1]).toEqual(["left", "right"]);
    expect(rootStyle(view)).toEqual(expect.objectContaining({ paddingLeft: 10, paddingRight: 12 }));
    expect(rootStyle(view)).not.toHaveProperty("paddingTop");
    expect(rootStyle(view)).not.toHaveProperty("paddingBottom");
  });

  it("uses KeyboardAwareScrollView with bottomOffset and handled taps", async () => {
    await render(wrap(React.createElement(RescheduleFlow, {
      current: null, currentCard: null, onExit: jest.fn(), onMoved: jest.fn(), professionalId: "p1", professionalServiceId: "ps1", submit: jest.fn(), summaryRows: [["Service", "Haircut"]], testPrefix: "move",
    })));

    expect(mockKeyboardScrollProps.length).toBeGreaterThan(0);
    expect(mockKeyboardScrollProps[mockKeyboardScrollProps.length - 1]).toEqual(
      expect.objectContaining({ bottomOffset: 24, className: "flex-1", keyboardShouldPersistTaps: "handled" }),
    );
  });

  it("renders the review summary inside a flat Card", async () => {
    const view = await render(wrap(React.createElement(RescheduleFlow, {
      current: null, currentCard: null, onExit: jest.fn(), onMoved: jest.fn(), professionalId: "p1", professionalServiceId: "ps1", submit: jest.fn(), summaryRows: [["Service", "Haircut"]], testPrefix: "move",
    })));

    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await waitFor(() => expect(view.getByTestId("move-summary")).toBeTruthy());

    const summaryCard = mockCardProps.find((props) => props.testID === "move-summary");
    expect(summaryCard).toEqual(expect.objectContaining({ testID: "move-summary", variant: "flat" }));
    expect(view.getByText("Haircut")).toBeTruthy();
  });

  it("keeps the bottom inset on the customer reschedule screen", async () => {
    mockParams = { appointmentId: "a1", professionalId: "p1", professionalServiceId: "ps1" };
    const view = await render(wrap(React.createElement(CustomerRescheduleRoute)));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(mockScreenEdges[mockScreenEdges.length - 1]).toEqual(["left", "right", "bottom"]);
    expect(rootStyle(view)).toEqual(expect.objectContaining({ paddingBottom: 34 }));
    expect(rootStyle(view)).not.toHaveProperty("paddingTop");
  });

  it.each([
    ["conflict-reschedule", ConflictRescheduleScreen, {}, { conflictId: "c1" }],
    ["owner-move-appointment", OwnerMoveAppointmentScreen, {}, { appointmentId: "a1", date: "2099-12-08", from: "agenda" }],
    ["move-appointment", MoveAppointmentScreen, {}, { appointmentId: "a1", date: "2099-12-08" }],
  ])("%s omits bottom edge on early return and loaded flow", async (_name, Screen, emptyParams, loadedParams) => {
    mockParams = emptyParams;
    const emptyView = await render(wrap(React.createElement(Screen)));
    expect(emptyView.getByTestId("shop-hub-band")).toBeTruthy();
    expect(mockScreenEdges[mockScreenEdges.length - 1]).toEqual(["left", "right"]);
    expect(rootStyle(emptyView)).not.toHaveProperty("paddingTop");
    expect(rootStyle(emptyView)).not.toHaveProperty("paddingBottom");

    mockScreenEdges.length = 0;
    mockParams = loadedParams;
    const loadedView = await render(wrap(React.createElement(Screen)));
    await waitFor(() => expect(loadedView.getByTestId("stub-date")).toBeTruthy());
    expect(mockScreenEdges[mockScreenEdges.length - 1]).toEqual(["left", "right"]);
    expect(rootStyle(loadedView)).not.toHaveProperty("paddingBottom");
  });
});
