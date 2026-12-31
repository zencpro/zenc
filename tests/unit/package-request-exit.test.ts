import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { PackageRequestScreen } from "../../src/features/packages/customer/PackageRequestScreen";
import { requestPackage } from "../../src/features/packages/api";

const mockReplace = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: jest.fn(),
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({ packageId: "p1" }),
  usePathname: () => "/me/package-request",
  useRouter: () => ({ push: jest.fn(), replace: mockReplace }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
// The record is created right before the request (covered in zenc-screens-more).
jest.mock("../../src/features/account/use-book-as-customer", () => ({ useBookAsCustomer: () => (action: (id: string) => unknown) => action("c1") }));
jest.mock("../../src/features/packages/api", () => ({ requestPackage: jest.fn() }));
const mockActivePackages = jest.fn(() => ({ data: [{ id: "p1", items: [{ serviceId: "sA" }], name: "Noiva", priceCents: 100 }], error: null as Error | null, isLoading: false }));
jest.mock("../../src/features/packages/customer/use-my-packages", () => ({ useActivePackages: () => mockActivePackages() }));
jest.mock("../../src/features/packages/customer/use-customer-booking-choices", () => ({ useCustomerBookingChoices: () => ({ data: [{ professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" }], error: null, isLoading: false }) }));
jest.mock("../../src/features/packages/BookingSteps", () => ({
  PackageBookingSteps: ({ onConfirm }: { onConfirm: (booking: unknown) => Promise<void> }) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: () => void onConfirm({ notes: "", professionalServiceId: "ps1", startsAt: "2026-12-10T13:00:00Z" }).catch(() => undefined), testID: "stub-confirm" }),
}));

describe("requesting a package", () => {
  it("leaves the flow for the customer's Packages screen once the request is made", async () => {
    jest.mocked(requestPackage).mockResolvedValue({} as never);
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(PackageRequestScreen)));

    await fireEvent.press(view.getByTestId("stub-confirm"));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ params: { requested: "1" }, pathname: "/me/packages" }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["my-packages"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["available-slots"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["my-appointments"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["owner-agenda"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["owner-sold-packages"] });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ["appointments"] });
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

  it("keeps the band and header visible on error", async () => {
    mockActivePackages.mockReturnValueOnce({ data: undefined as never, error: new Error("boom"), isLoading: false });
    const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(PackageRequestScreen)));

    expect(view.getByTestId("package-request-retry")).toBeTruthy();
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.getByRole("header")).toBeTruthy();
  });
});
