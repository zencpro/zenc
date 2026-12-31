import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerRecurrenceManualScreen from "../../app/(owner)/recurrence-manual";

const mockFocus: Array<() => void> = [];
const mockNavigate = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]);
  },
  useGlobalSearchParams: () => mockParams,
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/recurrence-manual",
  useRouter: () => ({ navigate: (...args: unknown[]) => mockNavigate(...args) }),
}));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1" }) }));
jest.mock("../../src/features/customers/api", () => ({ listOwnerCustomers: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn().mockResolvedValue([]) }));
// The flow is covered elsewhere: a stub with a step of its own and the two exits.
jest.mock("../../src/features/recurrence/ManualRecurrenceFlow", () => ({
  ManualRecurrenceFlow: ({ onCreated, onExit }: { onCreated: () => void; onExit: () => void }) => {
    const react = jest.requireActual("react");
    const native = jest.requireActual("react-native");
    const [step, setStep] = react.useState("customer");

    return react.createElement(native.View, null,
      react.createElement(native.Text, { testID: "stub-step" }, step),
      react.createElement(native.Pressable, { onPress: () => setStep("review"), testID: "stub-next" }),
      react.createElement(native.Pressable, { onPress: onCreated, testID: "stub-created" }),
      react.createElement(native.Pressable, { onPress: onExit, testID: "stub-exit" }));
  },
}));

const renderScreen = () => {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerRecurrenceManualScreen)));
};

describe("the owner's manual plan flow", () => {
  beforeEach(() => { jest.clearAllMocks(); mockFocus.length = 0; mockParams = {}; });

  it("starts over when the screen is focused again and after a plan is created", async () => {
    const view = await renderScreen();

    await fireEvent.press(view.getByTestId("stub-next"));
    expect(view.getByTestId("stub-step")).toHaveTextContent("review");
    await act(async () => { mockFocus.forEach((callback) => callback()); });
    await waitFor(() => expect(view.getByTestId("stub-step")).toHaveTextContent("customer"));

    await fireEvent.press(view.getByTestId("stub-next"));
    await fireEvent.press(view.getByTestId("stub-created"));
    await waitFor(() => expect(view.getByTestId("stub-step")).toHaveTextContent("customer"));
  });

  it("leaves to Clientes mensais, or to the type step when it was opened from there", async () => {
    let view = await renderScreen();

    await fireEvent.press(view.getByTestId("stub-exit"));
    expect(mockNavigate).toHaveBeenLastCalledWith("/monthly-customers");
    await view.unmount();

    mockParams = { from: "type" };
    view = await renderScreen();
    await fireEvent.press(view.getByTestId("stub-exit"));
    expect(mockNavigate).toHaveBeenLastCalledWith("/book-type");
  });
});
