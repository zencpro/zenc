import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import { PackageBookScreen } from "../../src/features/packages/PackageBookScreen";
import { getCustomerPackage } from "../../src/features/packages/api";
import type { SoldPackageDetail } from "../../src/features/packages/types";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: jest.fn(),
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({ id: "cp1" }),
  usePathname: () => "/package-book",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) } }),
}));
jest.mock("../../src/features/notifications/use-unread", () => ({ useUnreadCount: () => ({ data: 0 }) }));
jest.mock("../../src/features/packages/api", () => ({ bookPackageItem: jest.fn(), getCustomerPackage: jest.fn() }));

const detail = (remaining: [number, number]): SoldPackageDetail => ({
  activatedAt: null, appointments: [], customerId: "c1", customerName: "Ana", expiresOn: null, id: "cp1",
  items: [
    { booked: 0, completed: 0, itemId: "i1", quantity: 1, remaining: remaining[0], serviceId: "sA", serviceName: "Corte" },
    { booked: 0, completed: 0, itemId: "i2", quantity: 1, remaining: remaining[1], serviceId: "sB", serviceName: "Corte + barba" },
  ],
  name: "Noiva", noShowCount: 0, packageId: "p1", paidAt: null, priceCents: 100, remainingTotal: remaining[0] + remaining[1], status: "active", totalUnits: 2, validityDays: null,
});
const corte = { professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" };

function renderScreen(choices: typeof corte[]) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(PackageBookScreen, { choices, choicesError: null, choicesLoading: false, detailPath: "/package-detail" })));
}

describe("PackageBookScreen when a service has no professional", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("says which service nobody performs instead of 'nada em aberto'", async () => {
    jest.mocked(getCustomerPackage).mockResolvedValue(detail([0, 1]));
    const view = await renderScreen([corte]);

    await waitFor(() => expect(view.getByTestId("package-book-unserved-sB")).toBeTruthy());
    expect(view.getByTestId("package-book-unserved-sB")).toHaveTextContent("Nenhum profissional faz Corte + barba. Ative o serviço para um profissional ou torne-o padrão.");
    expect(view.queryByText("nada em aberto")).toBeNull();
  });

  it("keeps 'nada em aberto' when nothing is left", async () => {
    jest.mocked(getCustomerPackage).mockResolvedValue(detail([0, 0]));
    const view = await renderScreen([corte]);

    await waitFor(() => expect(view.getByText("nada em aberto")).toBeTruthy());
    expect(view.queryByTestId("package-book-unserved-sB")).toBeNull();
  });

  it("still offers the bookable items, with the hint above for the others", async () => {
    jest.mocked(getCustomerPackage).mockResolvedValue(detail([1, 1]));
    const view = await renderScreen([corte]);

    await waitFor(() => expect(view.getByTestId("package-book-service-list")).toBeTruthy());
    expect(view.getByTestId("package-book-unserved-sB")).toBeTruthy();
    expect(view.queryByTestId("package-book-unserved-sA")).toBeNull();
  });

  it("puts the hint below the title, never between the band and it", async () => {
    jest.mocked(getCustomerPackage).mockResolvedValue(detail([1, 1]));
    const view = await renderScreen([corte]);

    await waitFor(() => expect(view.getByTestId("package-book-unserved-sB")).toBeTruthy());
    const page = JSON.stringify(view.toJSON());

    expect(page.indexOf('"accessibilityRole":"header"')).toBeGreaterThan(-1);
    expect(page.indexOf('"accessibilityRole":"header"')).toBeLessThan(page.indexOf("package-book-unserved-sB"));
  });

  it("keeps the band and header visible on error", async () => {
    jest.mocked(getCustomerPackage).mockRejectedValueOnce(new Error("boom"));
    const view = await renderScreen([corte]);

    await waitFor(() => expect(view.getByTestId("package-book-retry")).toBeTruthy());
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.getByRole("header")).toBeTruthy();
  });
});
