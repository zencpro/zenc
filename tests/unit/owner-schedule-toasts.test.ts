import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const SHOP_ID = "11111111-1111-4111-8111-111111111111";
const PRO_ID = "22222222-2222-4222-8222-222222222222";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock());
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: SHOP_ID, error: null, isLoading: false }) }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn(), listShopLunchBreaks: jest.fn() }));
jest.mock("../../src/features/schedule/copy-shop-hours", () => ({ copyShopHoursToProfessional: jest.fn() }));
jest.mock("../../src/features/appointments/agenda-query", () => ({ listOwnerAgenda: jest.fn() }));
jest.mock("../../src/features/schedule/api", () => ({
  createScheduleOverride: jest.fn(),
  createWorkingPeriod: jest.fn(),
  deleteScheduleOverride: jest.fn(),
  deleteWorkingPeriod: jest.fn(),
  listOwnerScheduleOverrides: jest.fn(),
  listOwnerWorkingPeriods: jest.fn(),
}));

import OwnerScheduleScreen from "../../app/(owner)/schedule";
import { listOwnerAgenda } from "../../src/features/appointments/agenda-query";
import { listOwnerProfessionals, listShopLunchBreaks } from "../../src/features/professionals/api";
import { createScheduleOverride, createWorkingPeriod, deleteScheduleOverride, deleteWorkingPeriod, listOwnerScheduleOverrides, listOwnerWorkingPeriods } from "../../src/features/schedule/api";
import { copyShopHoursToProfessional } from "../../src/features/schedule/copy-shop-hours";
import i18n from "../../src/i18n";

async function open() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerScheduleScreen)));
  await waitFor(() => expect(view.getByTestId("period-add")).toBeTruthy());

  return view;
}

describe("owner schedule confirmation toasts", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(listOwnerProfessionals).mockResolvedValue([{ active: true, id: PRO_ID, name: "Ana" }] as never);
    jest.mocked(listShopLunchBreaks).mockResolvedValue([]);
    jest.mocked(listOwnerWorkingPeriods).mockResolvedValue([]);
    jest.mocked(listOwnerScheduleOverrides).mockResolvedValue([]);
    jest.mocked(listOwnerAgenda).mockResolvedValue([]);
    jest.mocked(copyShopHoursToProfessional).mockResolvedValue(undefined as never);
    jest.mocked(createWorkingPeriod).mockResolvedValue({ id: "wp1" } as never);
    jest.mocked(deleteWorkingPeriod).mockResolvedValue(undefined);
    jest.mocked(createScheduleOverride).mockResolvedValue({ id: "ov1" } as never);
    jest.mocked(deleteScheduleOverride).mockResolvedValue(undefined);
  });

  it("shows success toasts for copy shop hours, add/remove period, and add/remove override", async () => {
    jest.mocked(listOwnerWorkingPeriods).mockResolvedValue([]);
    const emptyView = await open();
    await fireEvent.press(await emptyView.findByTestId("schedule-copy-shop-hours"));
    expect(await emptyView.findByText("Horário salvo.")).toBeTruthy();
    await emptyView.unmount();

    jest.mocked(listOwnerWorkingPeriods).mockResolvedValue([{ endTime: "18:00", id: "wp1", professionalId: PRO_ID, shopId: SHOP_ID, startTime: "09:00", weekday: 1 }] as never);
    jest.mocked(listOwnerScheduleOverrides).mockResolvedValue([{ endTime: null, id: "ov1", kind: "block", localDate: "2026-12-25", professionalId: PRO_ID, shopId: SHOP_ID, startTime: null }] as never);
    const view = await open();

    await fireEvent.press(view.getByTestId("weekday-2"));
    await fireEvent.press(view.getByTestId("period-add"));
    expect(await view.findByText("Horário salvo.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("period-remove-wp1"));
    await fireEvent.press(await view.findByTestId("confirm-dialog-confirm"));
    expect(await view.findByText("Item removido.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("override-add"));
    expect(await view.findByText("Horário salvo.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("override-remove-ov1"));
    await fireEvent.press(await view.findByTestId("confirm-dialog-confirm"));
    expect(await view.findByText("Item removido.")).toBeTruthy();
  });
});
