import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { PackageBookScreen } from "../../src/features/packages/PackageBookScreen";
import { bookPackageItem, getCustomerPackage } from "../../src/features/packages/api";

const mockFocus: Array<() => void> = [];
const mockReplace = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]);
  },
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({ id: "cp1" }),
  usePathname: () => "/package-book",
  useRouter: () => ({ push: jest.fn(), replace: mockReplace }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/packages/api", () => ({ bookPackageItem: jest.fn(), getCustomerPackage: jest.fn() }));
// The steps are covered elsewhere: a stub with a step of its own (it starts at "start") and a button that confirms.
jest.mock("../../src/features/packages/BookingSteps", () => ({
  PackageBookingSteps: ({ onConfirm }: { onConfirm: (booking: unknown) => Promise<void> }) => {
    const react = jest.requireActual("react");
    const native = jest.requireActual("react-native");
    const [step, setStep] = react.useState("start");

    return react.createElement(native.View, null,
      react.createElement(native.Text, { testID: "stub-step" }, step),
      react.createElement(native.Pressable, { onPress: () => setStep("review"), testID: "stub-next" }),
      react.createElement(native.Pressable, { onPress: () => void onConfirm({ notes: "", professionalServiceId: "ps1", startsAt: "2026-12-10T13:00:00Z" }), testID: "stub-confirm" }));
  },
}));

const detail = {
  activatedAt: null, appointments: [], customerId: "c1", customerName: "Ana", expiresOn: null, id: "cp1",
  items: [{ booked: 0, completed: 0, itemId: "i1", quantity: 2, remaining: 2, serviceId: "sA", serviceName: "Corte" }],
  name: "Noiva", noShowCount: 0, packageId: "p1", paidAt: null, priceCents: 100, remainingTotal: 2, status: "active", totalUnits: 2, validityDays: null,
};
const choices = [{ professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" }];

async function renderScreen() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(PackageBookScreen, { choices, choicesError: null, choicesLoading: false, detailPath: "/package-detail" })));
}

describe("PackageBookScreen starts fresh", () => {
  beforeEach(() => { jest.clearAllMocks(); mockFocus.length = 0; jest.mocked(getCustomerPackage).mockResolvedValue(detail as never); });

  it("restarts at the first step when the screen is focused again", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("stub-step")).toHaveTextContent("start"));
    await fireEvent.press(view.getByTestId("stub-next"));
    expect(view.getByTestId("stub-step")).toHaveTextContent("review");
    await act(async () => { mockFocus.forEach((callback) => callback()); });

    await waitFor(() => expect(view.getByTestId("stub-step")).toHaveTextContent("start"));
  });

  it("restarts after a booking, and still goes to the package", async () => {
    jest.mocked(bookPackageItem).mockResolvedValue(undefined as never);
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("stub-next")).toBeTruthy());
    await fireEvent.press(view.getByTestId("stub-next"));
    await fireEvent.press(view.getByTestId("stub-confirm"));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ params: { id: "cp1" }, pathname: "/package-detail" }));
    await waitFor(() => expect(view.getByTestId("stub-step")).toHaveTextContent("start"));
  });
});
