import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { PackageRequestScreen } from "../../src/features/packages/customer/PackageRequestScreen";
import { requestPackage } from "../../src/features/packages/api";

const mockReplace = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({ useFocusEffect: jest.fn(), useLocalSearchParams: () => ({ packageId: "p1" }), useRouter: () => ({ replace: mockReplace }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
// The record is created right before the request (covered in zenc-screens-more).
jest.mock("../../src/features/account/use-book-as-customer", () => ({ useBookAsCustomer: () => (action: (id: string) => unknown) => action("c1") }));
jest.mock("../../src/features/packages/api", () => ({ requestPackage: jest.fn() }));
jest.mock("../../src/features/packages/customer/use-my-packages", () => ({ useActivePackages: () => ({ data: [{ id: "p1", items: [{ serviceId: "sA" }], name: "Noiva", priceCents: 100 }], error: null, isLoading: false }) }));
jest.mock("../../src/features/packages/customer/use-customer-booking-choices", () => ({ useCustomerBookingChoices: () => ({ data: [{ professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" }], error: null, isLoading: false }) }));
jest.mock("../../src/features/packages/BookingSteps", () => ({
  PackageBookingSteps: ({ onConfirm }: { onConfirm: (booking: unknown) => Promise<void> }) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: () => void onConfirm({ notes: "", professionalServiceId: "ps1", startsAt: "2026-12-10T13:00:00Z" }).catch(() => undefined), testID: "stub-confirm" }),
}));

describe("requesting a package", () => {
  it("leaves the flow for the customer's Packages screen once the request is made", async () => {
    jest.mocked(requestPackage).mockResolvedValue({} as never);
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(PackageRequestScreen)));

    await fireEvent.press(view.getByTestId("stub-confirm"));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ params: { requested: "1" }, pathname: "/me/packages" }));
  });

  it("stays in the flow when the request is refused", async () => {
    jest.mocked(requestPackage).mockRejectedValue(new Error("no"));
    mockReplace.mockClear();
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(PackageRequestScreen)));

    await fireEvent.press(view.getByTestId("stub-confirm"));

    await waitFor(() => expect(requestPackage).toHaveBeenCalled());
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
