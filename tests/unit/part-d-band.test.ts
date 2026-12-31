import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, within } from "@testing-library/react-native";
import React from "react";

const mockBack = jest.fn();
const mockNavigate = jest.fn();
let mockSession: { user: { id: string } } | null = null;

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () =>
  jest.requireActual("./band-mocks").createBandRouterMock({
    router: { navigate: (...args: unknown[]) => mockNavigate(...args) },
  }),
);
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "professional", userId: "u1" }, session: mockSession, supabase: {} }),
}));
jest.mock("../../src/features/shops/ShopLinkCard", () => ({ ShopLinkCard: () => null }));

import MoveAppointmentScreen from "../../app/(professional)/move-appointment";
import ProfessionalShopLinkScreen from "../../app/(professional)/my-profile/shop-link";
import { PrivacyDataScreen } from "../../src/features/account/PrivacyDataScreen";
import { SecurityScreen } from "../../src/features/account/SecurityScreen";
import i18n from "../../src/i18n";

function wrap(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return React.createElement(QueryClientProvider, { client }, element);
}

describe("Part D dark band coverage", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession = null;
  });

  it("PrivacyDataScreen renders dark band with single back button, no sign-in, and keeps InfoHint beside title", async () => {
    const view = await render(wrap(React.createElement(PrivacyDataScreen, { allowDelete: false, note: "Nota" })));

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    expect(within(band).queryByTestId("visitor-sign-in")).toBeNull();
    expect(within(band).queryByTestId("owner-privacy-hint-info")).toBeNull();
    expect(view.getByTestId("owner-privacy-hint-info")).toBeTruthy();
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("SecurityScreen renders dark band with single back button and never shows sign-in", async () => {
    const view = await render(wrap(React.createElement(SecurityScreen, { passwordHref: "/my-profile/security/password" as never })));

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    expect(within(band).queryByTestId("visitor-sign-in")).toBeNull();
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("professional shop-link renders dark band with single back button", async () => {
    mockSession = { user: { id: "u1" } };
    const view = await render(wrap(React.createElement(ProfessionalShopLinkScreen)));

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("move-appointment early empty branch renders dark band with single back button navigating to /my-agenda", async () => {
    mockSession = { user: { id: "u1" } };
    const view = await render(wrap(React.createElement(MoveAppointmentScreen)));

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockNavigate).toHaveBeenCalledWith("/my-agenda");
  });
});
