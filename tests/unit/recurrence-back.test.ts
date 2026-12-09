import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockExit = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockExit }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop1", ready: true, selfBooking: true }, status: "ready" }) }));
jest.mock("../../src/features/shops/use-shop-info", () => ({ useShopInfo: () => ({ hours: [], shop: null }) }));

import CustomerRecurrenceScreen from "../../app/(customer)/me/recurrence";
import i18n from "../../src/i18n";
import { hardwareBack } from "./hardware-back";

const back = hardwareBack();

describe("Planos (customer)", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    back.install();
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  it("Android Back goes one step back like the arrow, and only leaves from the first step", async () => {
    const view = await render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(CustomerRecurrenceScreen)));

    await fireEvent.press(await view.findByTestId("recurrence-request"));
    expect(view.queryByTestId("recurrence-request")).toBeNull();

    await act(async () => void back.press());
    expect(view.getByTestId("recurrence-request")).toBeTruthy();

    let consumed = true;
    await act(async () => { consumed = back.press(); });
    expect(consumed).toBe(false);
    expect(mockExit).not.toHaveBeenCalled();
  });
});
