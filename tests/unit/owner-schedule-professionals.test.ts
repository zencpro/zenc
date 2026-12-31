import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerScheduleScreen from "../../app/(owner)/schedule";
import { listOwnerProfessionals } from "../../src/features/professionals/api";
import i18n from "../../src/i18n";

let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => {
  const base = (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock();

  return { ...base, useGlobalSearchParams: () => mockParams, useLocalSearchParams: () => mockParams };
});
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop1", error: null, isLoading: false }) }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn(), listShopLunchBreaks: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/schedule/api", () => ({
  createScheduleOverride: jest.fn(), createWorkingPeriod: jest.fn(), deleteScheduleOverride: jest.fn(), deleteWorkingPeriod: jest.fn(),
  listOwnerScheduleOverrides: jest.fn().mockResolvedValue([]), listOwnerWorkingPeriods: jest.fn().mockResolvedValue([]),
}));

const professional = (id: string, name: string, active: boolean) => ({ active, archivedAt: active ? null : "2026-11-01T00:00:00Z", id, name }) as never;
// By name, as the database lists them: the archived one is first.
const all = [professional("p-arch", "Archived Professional", false), professional("p-off", "Bia (deactivated)", false), professional("p-carla", "Carla", true), professional("p-dani", "Dani", true)];

const renderScreen = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, React.createElement(OwnerScheduleScreen)));

describe("Horários lists only active professionals", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => { mockParams = {}; jest.mocked(listOwnerProfessionals).mockResolvedValue(all); });

  it("an archived and a deactivated professional are not in the chips, and the first active one is selected", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("schedule-professional-p-carla")).toBeTruthy());
    expect(view.getByTestId("schedule-professional-p-dani")).toBeTruthy();
    expect(view.queryByTestId("schedule-professional-p-arch")).toBeNull();
    expect(view.queryByTestId("schedule-professional-p-off")).toBeNull();
    await waitFor(() => expect(view.getByText("Profissional selecionado: Carla")).toBeTruthy());
  });

  it("a requested professional is selected when active", async () => {
    mockParams = { professional: "p-dani" };
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Profissional selecionado: Dani")).toBeTruthy());
  });

  it("a stale request for an archived or deactivated professional falls back to the first active one", async () => {
    mockParams = { professional: "p-arch" };
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Profissional selecionado: Carla")).toBeTruthy());
    expect(view.queryByText(/Archived Professional/)).toBeNull();
  });

  it("with no active professional there are no chips and the empty message shows", async () => {
    jest.mocked(listOwnerProfessionals).mockResolvedValue(all.slice(0, 2));
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText(i18n.t("owner.schedule.noProfessional"))).toBeTruthy());
    expect(view.queryByTestId("schedule-professional-p-arch")).toBeNull();
    expect(view.queryByTestId("schedule-summary")).toBeNull();
  });
});
