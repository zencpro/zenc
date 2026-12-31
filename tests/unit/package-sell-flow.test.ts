import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import { PackageSellFlow } from "../../src/features/packages/PackageSellFlow";
import { sellPackage } from "../../src/features/packages/api";

const mockFocus: Array<() => void> = [];
const mockReplace = jest.fn();

// The customer step's own search (features/customers/staff-api); its states are tested in staff-customer-field.
jest.mock("../../src/features/customers/staff-api", () => ({ lookupContact: async () => ({ status: "none" }), previewRecord: async () => ({ accountName: null, limited: false }), searchShopCustomers: async () => [{ email: null, fullName: "Ana Souza", hasAccount: true, id: "c1", phone: null }] }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]);
  },
  useGlobalSearchParams: () => ({}),
  usePathname: () => "/package-sell",
  useRouter: () => ({ push: jest.fn(), replace: mockReplace }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/packages/api", () => ({ sellPackage: jest.fn() }));
// The steps are covered elsewhere: a stub that confirms a fixed booking and draws its own band as the real component does.
jest.mock("../../src/features/packages/BookingSteps", () => ({
  PackageBookingSteps: ({ choices, onConfirm, presetStartsAt }: { choices: Array<{ professionalServiceId: string }>; onConfirm: (booking: unknown) => Promise<void>; presetStartsAt?: string }) => {
    const react = jest.requireActual("react");
    const native = jest.requireActual("react-native");

    return react.createElement(native.View, { testID: "shop-hub-band" },
      react.createElement(native.Pressable, { onPress: () => void onConfirm({ notes: "", professionalServiceId: "ps1", startsAt: "2026-12-10T13:00:00Z" }), testID: "stub-confirm" }),
      react.createElement(native.Text, { testID: "stub-info" }, `${presetStartsAt ?? "none"}|${choices.map((choice) => choice.professionalServiceId).join(",")}`));
  },
}));

const packages = [{ active: true, description: null, id: "p1", items: [{ priceCents: 5000, quantity: 1, serviceId: "sA", serviceName: "Corte" }, { priceCents: 5000, quantity: 1, serviceId: "sB", serviceName: "Coloração" }], name: "Noiva", normalCents: 5000, priceCents: 4000, validityDays: null }];
const choices = [
  { durationMinutes: 30, professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" },
  { durationMinutes: 60, professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps2", serviceId: "sB", serviceName: "Coloração" },
];

async function renderFlow(extra: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(PackageSellFlow, { createCustomer: jest.fn(), choices, shopId: "shop1", detailPath: "/package-detail", loading: false, packages, ...extra })));
}

describe("PackageSellFlow starts fresh", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => { jest.clearAllMocks(); mockFocus.length = 0; });

  it("goes back to the customer step after a sale", async () => {
    jest.mocked(sellPackage).mockResolvedValue({ id: "cp9" } as never);
    const view = await renderFlow();

    await fireEvent.press(await view.findByText("Ana Souza"));
    await fireEvent.press(view.getByText(/Noiva/));
    await fireEvent.press(view.getByTestId("stub-confirm"));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ params: { id: "cp9" }, pathname: "/package-detail" }));
    await waitFor(() => expect(view.getByTestId("sell-customer-list")).toBeTruthy());
    expect(view.queryByTestId("stub-confirm")).toBeNull();
  });

  it("restarts when the screen is focused again", async () => {
    const view = await renderFlow();

    await fireEvent.press(await view.findByText("Ana Souza"));
    expect(view.getByTestId("sell-package-list")).toBeTruthy();
    await act(async () => { mockFocus.forEach((callback) => callback()); });

    await waitFor(() => expect(view.getByTestId("sell-customer-list")).toBeTruthy());
    expect(view.queryByTestId("sell-package-list")).toBeNull();
  });
});

describe("PackageSellFlow into a free slot", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => { jest.clearAllMocks(); mockFocus.length = 0; });

  it("books the first item at the slot, offering only the services that fit before the next appointment", async () => {
    const view = await renderFlow({ preset: { startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:45:00Z" } });

    await fireEvent.press(await view.findByText("Ana Souza"));
    await fireEvent.press(view.getByText(/Noiva/));

    expect(view.getByTestId("stub-info")).toHaveTextContent("2099-12-10T13:00:00Z|ps1");
  });

  it("says that no service fits and offers another time", async () => {
    const onChooseAnotherTime = jest.fn();
    const view = await renderFlow({ onChooseAnotherTime, preset: { startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:10:00Z" } });

    await fireEvent.press(await view.findByText("Ana Souza"));
    await fireEvent.press(view.getByText(/Noiva/));

    expect(view.getByText("Nenhum serviço deste pacote cabe neste horário.")).toBeTruthy();
    expect(view.queryByTestId("stub-info")).toBeNull();
    await fireEvent.press(view.getByTestId("sell-choose-other-time"));
    expect(onChooseAnotherTime).toHaveBeenCalled();
  });

  it("without a slot it books as before (no preset reaches the steps)", async () => {
    const view = await renderFlow();

    await fireEvent.press(await view.findByText("Ana Souza"));
    await fireEvent.press(view.getByText(/Noiva/));

    expect(view.getByTestId("stub-info")).toHaveTextContent("none|ps1,ps2");
  });

  it("renders exactly one band across customer, package, and booking phases", async () => {
    const view = await renderFlow();

    expect(view.getAllByTestId("shop-hub-band")).toHaveLength(1);
    await fireEvent.press(await view.findByText("Ana Souza"));
    expect(view.getAllByTestId("shop-hub-band")).toHaveLength(1);
    await fireEvent.press(view.getByText(/Noiva/));
    expect(view.getAllByTestId("shop-hub-band")).toHaveLength(1);
  });
});

