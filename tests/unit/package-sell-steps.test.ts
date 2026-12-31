import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import { PackageSellFlow } from "../../src/features/packages/PackageSellFlow";
import { sellSteps } from "../../src/features/packages/sell-steps";

// The customer step's own search (features/customers/staff-api); its states are tested in staff-customer-field.
jest.mock("../../src/features/customers/staff-api", () => ({ lookupContact: async () => ({ status: "none" }), previewRecord: async () => ({ accountName: null, limited: false }), searchShopCustomers: async () => [{ email: null, fullName: "Ana Souza", hasAccount: true, id: "c1", phone: null }] }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => (() => void) | undefined) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  usePathname: () => "/package-sell",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
// The booking steps have their own tests: a stub that shows what it was told about the steps before it.
jest.mock("../../src/features/packages/BookingSteps", () => ({
  PackageBookingSteps: ({ leading }: { leading?: string[] }) => jest.requireActual("react").createElement(jest.requireActual("react-native").Text, { testID: "stub-leading" }, (leading ?? []).join(",")),
}));

const packages = [{ active: true, description: null, id: "p1", items: [{ priceCents: 5000, quantity: 1, serviceId: "sA", serviceName: "Corte" }], name: "Combo", priceCents: 5000, validityDays: null }];
const show = (extra: Record<string, unknown> = {}) =>
  render(React.createElement(QueryClientProvider, { client: new QueryClient() }, React.createElement(PackageSellFlow, { choices: [], shopId: "shop1", detailPath: "/package-detail", loading: false, packages, ...extra } as never)));

describe("the steps of a package sale", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("are customer, package, then the booking steps; without the customer when it is fixed, without date and time at a tapped slot", () => {
    expect(sellSteps({ fixedCustomer: false, slotPreset: false })).toEqual(["customer", "package", "service", "professional", "date", "time", "review"]);
    expect(sellSteps({ fixedCustomer: true, slotPreset: false })).toEqual(["package", "service", "professional", "date", "time", "review"]);
    expect(sellSteps({ fixedCustomer: true, slotPreset: true })).toEqual(["package", "service", "professional", "review"]);
  });

  it("show the same bar on the customer and package screens, counting every step", async () => {
    const view = await show();

    expect(view.getByTestId("step-label")).toHaveTextContent("Passo 1 de 7 · Cliente");
    await fireEvent.press(await view.findByText("Ana Souza"));
    expect(view.getByTestId("step-label")).toHaveTextContent("Passo 2 de 7 · Pacote");
    await fireEvent.press(view.getByTestId("step-customer"));
    expect(view.getByTestId("step-label")).toHaveTextContent("Passo 1 de 7 · Cliente");
  });

  it("count one fewer with the customer fixed, and tell the booking steps what came before", async () => {
    const view = await show({ fixedCustomer: { fullName: "Ana Souza", id: "c1" } });

    expect(view.getByTestId("step-label")).toHaveTextContent("Passo 1 de 6 · Pacote");
    await fireEvent.press(view.getByText(/Combo/));
    expect(view.getByTestId("stub-leading")).toHaveTextContent("package");
  });
});
