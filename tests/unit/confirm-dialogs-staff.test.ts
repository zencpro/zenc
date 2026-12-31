import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";

const SHOP_ID = "11111111-1111-4111-8111-111111111111";
const PRO_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_PRO_ID = "33333333-3333-4333-8333-333333333333";

let mockParams: Record<string, string> = {};
const mockBack = jest.fn();
const mockShopState = { data: SHOP_ID as string | null, error: null as unknown, isLoading: false, refetch: jest.fn() };
const mockCatalogState = {
  data: {
    professionalServices: [{ active: true, id: "ps1", professionalId: PRO_ID, serviceId: "s1" }],
    professionals: [{ active: true, avatarUrl: null, id: PRO_ID, name: "Ana" }],
    services: [{ active: true, archivedAt: null, description: null, durationMinutes: 30, id: "s1", isStandard: false, name: "Corte", priceCents: 5000, priceOnRequest: false, shopId: SHOP_ID }],
  } as null | { professionalServices: unknown[]; professionals: unknown[]; services: unknown[] },
  error: null as unknown,
  isLoading: false,
  refetch: jest.fn(),
};
const mockProfessionalsState = {
  data: {
    list: [{ active: true, archivedAt: null as string | null, avatarUrl: null, compensationType: "commission", id: PRO_ID, name: "Ana", shopId: SHOP_ID, userId: null }],
    signedIn: {},
  },
  error: null as unknown,
  isLoading: false,
};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/lib/dates/shop-time", () => {
  const actual = jest.requireActual("../../src/lib/dates/shop-time");

  return {
    ...actual,
    formatInstantInShopTime: (date: Date) => actual.formatInstantInShopTime(date, "America/Sao_Paulo"),
  };
});
jest.mock("../../src/features/setup/from-setup", () => ({ useFromSetup: () => ({ carry: (params: object) => params, fromSetup: false, returnToSetup: jest.fn() }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { userId: "u1" }, supabase: {} }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => mockShopState }));
jest.mock("../../src/features/services/use-owner-catalog", () => ({ useOwnerServiceCatalog: () => ({ catalog: mockCatalogState, shop: mockShopState, shopId: mockShopState.data }) }));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: jest.fn().mockResolvedValue([]), setServiceCategories: jest.fn() }));
jest.mock("../../src/features/services/CategoryPicker", () => ({ CategoryPicker: () => null }));
jest.mock("../../src/features/services/ServiceAssignments", () => ({ ServiceAssignments: () => null }));
jest.mock("../../src/features/services/api", () => ({ createService: jest.fn(), setServiceActive: jest.fn(), setServiceStandard: jest.fn(), updateService: jest.fn() }));
jest.mock("../../src/features/packages/api", () => ({ listPackages: jest.fn(), savePackage: jest.fn(), setPackageActive: jest.fn() }));
jest.mock("../../src/features/packages/use-booking-choices", () => ({ useOwnerBookingChoices: () => ({ choices: [] }) }));
jest.mock("../../src/features/recurrence/plans-api", () => ({ listRecurrencePlans: jest.fn(), saveRecurrencePlan: jest.fn() }));
jest.mock("../../src/features/professionals/owner/use-owner-professionals", () => ({ useOwnerProfessionals: () => ({ professionals: mockProfessionalsState, shop: mockShopState }) }));
jest.mock("../../src/features/professionals/owner/ProfessionalServicesEditor", () => ({ ProfessionalServicesEditor: () => null }));
jest.mock("../../src/features/professionals/owner/CompensationEditor", () => ({ CompensationEditor: () => null }));
jest.mock("../../src/features/team/TeamAccess", () => ({ TeamAccess: () => null }));
jest.mock("../../src/features/appointments/agenda-query", () => ({ listOwnerAgenda: jest.fn() }));
jest.mock("../../src/features/appointments/professional-agenda", () => ({ listMyProfessionalAgenda: jest.fn() }));
jest.mock("../../src/features/professionals/api", () => ({
  getMyLunchBreak: jest.fn(),
  getMyProfessionalProfile: jest.fn(),
  inviteProfessional: jest.fn(),
  listMyServiceOptions: jest.fn(),
  listMyWorkingPeriods: jest.fn(),
  listOwnerProfessionals: jest.fn(),
  listShopLunchBreaks: jest.fn(),
  setMyLunchBreak: jest.fn(),
  setMyServiceEnabled: jest.fn(),
  setProfessionalActive: jest.fn(),
  updateProfessional: jest.fn(),
}));
jest.mock("../../src/features/schedule/api", () => ({
  createScheduleOverride: jest.fn(),
  createWorkingPeriod: jest.fn(),
  deleteScheduleOverride: jest.fn(),
  deleteWorkingPeriod: jest.fn(),
  listMyScheduleOverrides: jest.fn(),
  listOwnerScheduleOverrides: jest.fn(),
  listOwnerWorkingPeriods: jest.fn(),
}));

import OwnerPackageFormScreen from "../../app/(owner)/package-form";
import OwnerProfessionalProfileScreen from "../../app/(owner)/professional-profile";
import OwnerRecurrencePlanFormScreen from "../../app/(owner)/recurrence-plan-form";
import OwnerScheduleScreen from "../../app/(owner)/schedule";
import OwnerServiceFormScreen from "../../app/(owner)/service-form";
import OwnerServicesScreen from "../../app/(owner)/services";
import ProfessionalAvailabilityScreen from "../../app/(professional)/my-profile/availability";
import ProfessionalServicesScreen from "../../app/(professional)/my-profile/services";
import { listOwnerAgenda } from "../../src/features/appointments/agenda-query";
import { listPackages, setPackageActive } from "../../src/features/packages/api";
import {
  getMyLunchBreak,
  getMyProfessionalProfile,
  listMyServiceOptions,
  listMyWorkingPeriods,
  listOwnerProfessionals,
  listShopLunchBreaks,
  setMyLunchBreak,
  setProfessionalActive,
} from "../../src/features/professionals/api";
import { listRecurrencePlans, saveRecurrencePlan } from "../../src/features/recurrence/plans-api";
import {
  createScheduleOverride,
  deleteScheduleOverride,
  deleteWorkingPeriod,
  listMyScheduleOverrides,
  listOwnerScheduleOverrides,
  listOwnerWorkingPeriods,
} from "../../src/features/schedule/api";
import { setServiceActive } from "../../src/features/services/api";
import i18n from "../../src/i18n";

function renderScreen(component: React.ComponentType) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(component)));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}

describe("Part D confirmation dialogs, conflict warnings, errors and empty states", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockShopState.data = SHOP_ID;
    mockShopState.error = null;
    mockShopState.isLoading = false;
    mockCatalogState.error = null;
    mockCatalogState.isLoading = false;
    mockCatalogState.data = {
      professionalServices: [{ active: true, id: "ps1", professionalId: PRO_ID, serviceId: "s1" }],
      professionals: [{ active: true, avatarUrl: null, id: PRO_ID, name: "Ana" }],
      services: [{ active: true, archivedAt: null, description: null, durationMinutes: 30, id: "s1", isStandard: false, name: "Corte", priceCents: 5000, priceOnRequest: false, shopId: SHOP_ID }],
    };
    mockProfessionalsState.data = {
      list: [{ active: true, archivedAt: null as string | null, avatarUrl: null, compensationType: "commission", id: PRO_ID, name: "Ana", shopId: SHOP_ID, userId: null }],
      signedIn: {},
    };
    jest.mocked(listOwnerProfessionals).mockResolvedValue([{ active: true, id: PRO_ID, name: "Ana" }] as never);
    jest.mocked(listShopLunchBreaks).mockResolvedValue([]);
    jest.mocked(listOwnerWorkingPeriods).mockResolvedValue([{ endTime: "18:00", id: "wp1", professionalId: PRO_ID, shopId: SHOP_ID, startTime: "09:00", weekday: 1 }] as never);
    jest.mocked(listOwnerScheduleOverrides).mockResolvedValue([{ endTime: null, id: "ov1", kind: "block", localDate: "2026-12-25", professionalId: PRO_ID, shopId: SHOP_ID, startTime: null }] as never);
    jest.mocked(listOwnerAgenda).mockResolvedValue([]);
    jest.mocked(deleteWorkingPeriod).mockResolvedValue(undefined);
    jest.mocked(deleteScheduleOverride).mockResolvedValue(undefined);
    jest.mocked(createScheduleOverride).mockResolvedValue({ id: "ov2" } as never);
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ id: PRO_ID, shopId: SHOP_ID } as never);
    jest.mocked(listMyWorkingPeriods).mockResolvedValue([{ endTime: "18:00", id: "wp1", professionalId: PRO_ID, shopId: SHOP_ID, startTime: "09:00", weekday: 1 }] as never);
    jest.mocked(getMyLunchBreak).mockResolvedValue({ end: "13:00", start: "12:00" });
    jest.mocked(listMyScheduleOverrides).mockResolvedValue([{ endTime: null, id: "ab1", kind: "block", localDate: "2099-12-25", professionalId: PRO_ID, shopId: SHOP_ID, startTime: null }] as never);
    jest.mocked(setMyLunchBreak).mockResolvedValue(undefined as never);
    jest.mocked(listMyServiceOptions).mockResolvedValue([]);
    jest.mocked(setServiceActive).mockResolvedValue(undefined as never);
    jest.mocked(setPackageActive).mockResolvedValue(undefined as never);
    jest.mocked(saveRecurrencePlan).mockResolvedValue({ id: "pl1" } as never);
    jest.mocked(setProfessionalActive).mockResolvedValue(undefined as never);
  });

  describe("owner/schedule.tsx", () => {
    it("confirms before removing period and override; locks while pending and closes on error", async () => {
      const pending = deferred<void>();
      jest.mocked(deleteWorkingPeriod).mockReturnValueOnce(pending.promise);
      const view = await renderScreen(OwnerScheduleScreen);
      await waitFor(() => expect(view.getByTestId("period-remove-wp1")).toBeTruthy());

      await fireEvent.press(view.getByTestId("period-remove-wp1"));
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();
      expect(deleteWorkingPeriod).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      expect(deleteWorkingPeriod).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("period-remove-wp1"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(deleteWorkingPeriod).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(view.getByTestId("confirm-dialog-confirm")).toBeDisabled());
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      expect(deleteWorkingPeriod).toHaveBeenCalledTimes(1);

      pending.reject(new Error("boom"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());

      await fireEvent.press(view.getByTestId("override-remove-ov1"));
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(deleteScheduleOverride).toHaveBeenCalledWith(expect.anything(), "ov1"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    });

    it("checks all agenda pages for conflicts before adding a block, warns like availability with live region, resets on change, and skips opening", async () => {
      const page1 = Array.from({ length: 100 }, (_, i) => ({
        endsAt: "2026-08-24T13:30:00Z",
        id: `other-${i}`,
        professionalId: OTHER_PRO_ID,
        startsAt: "2026-08-24T13:00:00Z",
        status: "confirmed",
      }));
      const page2 = [{
        endsAt: "2026-08-24T13:30:00Z",
        id: "mine-1",
        professionalId: PRO_ID,
        startsAt: "2026-08-24T13:00:00Z",
        status: "confirmed",
      }];
      jest.mocked(listOwnerAgenda).mockImplementation(async (_sb, input) => (input.offset === 0 ? page1 : page2) as never);

      const view = await renderScreen(OwnerScheduleScreen);
      await waitFor(() => expect(view.getByTestId("override-add")).toBeTruthy());

      await fireEvent.changeText(view.getByTestId("override-date"), "24/08/2026");
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(view.getByTestId("owner-override-conflict")).toBeTruthy());
      expect(view.getByTestId("owner-override-conflict")).toHaveTextContent(i18n.t("professional.availability.absenceConflict", { count: 1 }));
      expect(view.getByTestId("owner-override-conflict").props.accessibilityLiveRegion).toBe("polite");
      expect(view.getByTestId("owner-override-confirm")).toHaveTextContent(i18n.t("professional.availability.absenceConfirm"));
      expect(createScheduleOverride).not.toHaveBeenCalled();

      // Changing date resets the warning.
      await fireEvent.changeText(view.getByTestId("override-date"), "25/08/2026");
      await waitFor(() => expect(view.queryByTestId("owner-override-conflict")).toBeNull());

      // Switching back warns again, then confirming creates the override.
      await fireEvent.changeText(view.getByTestId("override-date"), "24/08/2026");
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(view.getByTestId("owner-override-confirm")).toBeTruthy());
      await fireEvent.press(view.getByTestId("owner-override-confirm"));
      await waitFor(() => expect(createScheduleOverride).toHaveBeenCalledTimes(1));

      // Opening skips conflict check.
      jest.mocked(listOwnerAgenda).mockClear();
      await fireEvent.press(view.getByTestId("override-kind-opening"));
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(createScheduleOverride).toHaveBeenCalledTimes(2));
      expect(listOwnerAgenda).not.toHaveBeenCalled();
    });

    it("validates inputs before calling listOwnerAgenda, handles failed check, ignores closed statuses, checks timed overlap, and blocks double tap", async () => {
      const view = await renderScreen(OwnerScheduleScreen);
      await waitFor(() => expect(view.getByTestId("override-add")).toBeTruthy());

      // Incomplete date never calls listOwnerAgenda.
      await fireEvent.changeText(view.getByTestId("override-date"), "24/08");
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(view.getByText(i18n.t("owner.schedule.addOverrideError"))).toBeTruthy());
      expect(listOwnerAgenda).not.toHaveBeenCalled();

      // Reversed times on timed block never call listOwnerAgenda.
      await fireEvent.changeText(view.getByTestId("override-date"), "24/08/2026");
      await fireEvent.press(view.getByTestId("override-timed"));
      await fireEvent.changeText(view.getByTestId("override-start"), "18:00");
      await fireEvent.changeText(view.getByTestId("override-end"), "16:00");
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(listOwnerAgenda).not.toHaveBeenCalled());

      // Network failure on conflict check creates nothing and can be retried.
      await fireEvent.press(view.getByTestId("override-allday"));
      jest.mocked(listOwnerAgenda).mockRejectedValueOnce(new Error("network"));
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(listOwnerAgenda).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(view.getByTestId("override-add")).not.toBeDisabled());
      expect(createScheduleOverride).not.toHaveBeenCalled();

      // Cancelled, completed and no_show appointments do not count as conflicts.
      jest.mocked(listOwnerAgenda).mockResolvedValueOnce([
        { endsAt: "2026-08-24T13:30:00Z", id: "c1", professionalId: PRO_ID, startsAt: "2026-08-24T13:00:00Z", status: "cancelled" },
        { endsAt: "2026-08-24T14:30:00Z", id: "c2", professionalId: PRO_ID, startsAt: "2026-08-24T14:00:00Z", status: "completed" },
        { endsAt: "2026-08-24T15:30:00Z", id: "c3", professionalId: PRO_ID, startsAt: "2026-08-24T15:00:00Z", status: "no_show" },
      ] as never);
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(createScheduleOverride).toHaveBeenCalledTimes(1));

      // Timed block non-overlapping passes directly; overlapping warns.
      // 13:00Z–13:30Z is 10:00–10:30 in America/Sao_Paulo.
      jest.mocked(listOwnerAgenda).mockResolvedValue([
        { endsAt: "2026-08-24T13:30:00Z", id: "m1", professionalId: PRO_ID, startsAt: "2026-08-24T13:00:00Z", status: "confirmed" },
      ] as never);
      await fireEvent.press(view.getByTestId("override-timed"));
      await fireEvent.changeText(view.getByTestId("override-start"), "11:00");
      await fireEvent.changeText(view.getByTestId("override-end"), "12:00");
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(createScheduleOverride).toHaveBeenCalledTimes(2));

      await fireEvent.changeText(view.getByTestId("override-start"), "09:30");
      await fireEvent.changeText(view.getByTestId("override-end"), "10:15");
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(view.getByTestId("owner-override-conflict")).toBeTruthy());

      // Double tap while check is pending sends only one request and disables inputs.
      const pending = deferred<never>();
      jest.mocked(listOwnerAgenda).mockClear();
      jest.mocked(listOwnerAgenda).mockReturnValueOnce(pending.promise);
      await fireEvent.changeText(view.getByTestId("override-date"), "26/08/2026");
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(view.getByTestId("override-add")).toBeDisabled());
      expect(view.getByTestId("override-date").props.editable).toBe(false);
      await fireEvent.press(view.getByTestId("override-add"));
      expect(listOwnerAgenda).toHaveBeenCalledTimes(1);
      pending.resolve([] as never);
      await waitFor(() => expect(createScheduleOverride).toHaveBeenCalledTimes(3));
    });

    it("disables inputs while checking, ignores late responses when the professional list refreshes underneath, and clears warning if professional disappears", async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
      jest.mocked(listOwnerProfessionals).mockResolvedValue([
        { active: true, id: PRO_ID, name: "Ana" },
        { active: true, id: OTHER_PRO_ID, name: "Bia" },
      ] as never);
      const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerScheduleScreen)));
      await waitFor(() => expect(view.getByTestId(`schedule-professional-${OTHER_PRO_ID}`)).toBeTruthy());

      // While checking for Ana, inputs and professional chips are disabled.
      const pending = deferred<never>();
      jest.mocked(listOwnerAgenda).mockReturnValueOnce(pending.promise);
      await fireEvent.changeText(view.getByTestId("override-date"), "24/08/2026");
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(view.getByTestId("override-add")).toBeDisabled());
      expect(view.getByTestId("override-date").props.editable).toBe(false);
      expect(view.getByTestId(`schedule-professional-${OTHER_PRO_ID}`)).toBeDisabled();

      // If Ana disappears from the refreshed professional list while checking, the late warning for Ana is ignored.
      jest.mocked(listOwnerProfessionals).mockResolvedValue([{ active: true, id: OTHER_PRO_ID, name: "Bia" }] as never);
      await client.invalidateQueries({ queryKey: ["owner-schedule"] });
      await waitFor(() => expect(view.queryByTestId(`schedule-professional-${PRO_ID}`)).toBeNull());
      pending.resolve([{ endsAt: "2026-08-24T13:30:00Z", id: "m1", professionalId: PRO_ID, startsAt: "2026-08-24T13:00:00Z", status: "confirmed" }] as never);
      await waitFor(() => expect(view.getByTestId("override-add")).not.toBeDisabled());
      expect(view.queryByTestId("owner-override-conflict")).toBeNull();

      // A confirmed warning for Bia also clears if Bia disappears on a list refresh underneath.
      jest.mocked(listOwnerAgenda).mockResolvedValueOnce([{ endsAt: "2026-08-24T13:30:00Z", id: "m2", professionalId: OTHER_PRO_ID, startsAt: "2026-08-24T13:00:00Z", status: "confirmed" }] as never);
      await fireEvent.press(view.getByTestId("override-add"));
      await waitFor(() => expect(view.getByTestId("owner-override-confirm")).toBeTruthy());

      jest.mocked(listOwnerProfessionals).mockResolvedValue([{ active: true, id: PRO_ID, name: "Ana" }] as never);
      await client.invalidateQueries({ queryKey: ["owner-schedule"] });
      await waitFor(() => expect(view.queryByTestId(`schedule-professional-${OTHER_PRO_ID}`)).toBeNull());
      await waitFor(() => expect(view.queryByTestId("owner-override-conflict")).toBeNull());
      expect(view.getByTestId("override-add")).toBeTruthy();
    });

    it("shows ErrorRetry for schedule and lunch load failures, retries one card for several failures, and never shows empty with error", async () => {
      // Shop fails alone: own message and testID, retries shop only.
      mockShopState.error = new Error("shop fail");
      const shopErr = await renderScreen(OwnerScheduleScreen);
      await waitFor(() => expect(shopErr.getByTestId("owner-schedule-retry")).toBeTruthy());
      expect(within(shopErr.getByTestId("owner-schedule-retry")).getByText(i18n.t("owner.schedule.loadError"))).toBeTruthy();
      await fireEvent.press(within(shopErr.getByTestId("owner-schedule-retry")).getByRole("button"));
      expect(mockShopState.refetch).toHaveBeenCalledTimes(1);
      await shopErr.unmount();

      // Working periods fail alone: own card, retries periods only.
      mockShopState.error = null;
      jest.mocked(listOwnerWorkingPeriods).mockClear();
      jest.mocked(listShopLunchBreaks).mockClear();
      jest.mocked(listOwnerWorkingPeriods).mockRejectedValueOnce(new Error("fail"));
      const periodsErr = await renderScreen(OwnerScheduleScreen);
      await waitFor(() => expect(periodsErr.getByTestId("owner-schedule-retry")).toBeTruthy());
      expect(within(periodsErr.getByTestId("owner-schedule-retry")).getByText(i18n.t("owner.schedule.loadError"))).toBeTruthy();
      await fireEvent.press(within(periodsErr.getByTestId("owner-schedule-retry")).getByRole("button"));
      await waitFor(() => expect(listOwnerWorkingPeriods).toHaveBeenCalledTimes(2));
      expect(listShopLunchBreaks).toHaveBeenCalledTimes(1);
      await periodsErr.unmount();

      // Lunch fails alone: own card, retries lunch only.
      jest.mocked(listOwnerWorkingPeriods).mockClear();
      jest.mocked(listShopLunchBreaks).mockClear();
      jest.mocked(listShopLunchBreaks).mockRejectedValueOnce(new Error("lunch fail"));
      const lunchErr = await renderScreen(OwnerScheduleScreen);
      await waitFor(() => expect(lunchErr.getByTestId("owner-schedule-lunch-retry")).toBeTruthy());
      expect(within(lunchErr.getByTestId("owner-schedule-lunch-retry")).getByText(i18n.t("owner.schedule.loadError"))).toBeTruthy();
      await fireEvent.press(within(lunchErr.getByTestId("owner-schedule-lunch-retry")).getByRole("button"));
      await waitFor(() => expect(listShopLunchBreaks).toHaveBeenCalledTimes(2));
      expect(listOwnerWorkingPeriods).toHaveBeenCalledTimes(1);
      await lunchErr.unmount();

      // Periods and lunch fail together: one card with loadFailed.several, one tap retries both.
      jest.mocked(listOwnerWorkingPeriods).mockClear();
      jest.mocked(listShopLunchBreaks).mockClear();
      jest.mocked(listOwnerWorkingPeriods).mockRejectedValueOnce(new Error("fail"));
      jest.mocked(listShopLunchBreaks).mockRejectedValueOnce(new Error("lunch fail"));
      const bothErr = await renderScreen(OwnerScheduleScreen);
      await waitFor(() => expect(bothErr.getAllByTestId(/-retry$/)).toHaveLength(1));
      expect(bothErr.getByText(i18n.t("loadFailed.several"))).toBeTruthy();
      await fireEvent.press(within(bothErr.getByTestId(/-retry$/)).getByRole("button"));
      await waitFor(() => expect(listOwnerWorkingPeriods).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(listShopLunchBreaks).toHaveBeenCalledTimes(2));
      await bothErr.unmount();

      // Empty professional list, then refetch fails: empty message hides when error shows.
      mockShopState.error = null;
      const scheduleClient = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
      jest.mocked(listOwnerProfessionals).mockResolvedValueOnce([]);
      const emptyThenFail = await render(React.createElement(QueryClientProvider, { client: scheduleClient }, React.createElement(OwnerScheduleScreen)));
      await waitFor(() => expect(emptyThenFail.getByText(i18n.t("owner.schedule.noProfessional"))).toBeTruthy());
      jest.mocked(listOwnerProfessionals).mockRejectedValueOnce(new Error("boom"));
      await scheduleClient.invalidateQueries({ queryKey: ["owner-schedule"] });
      await waitFor(() => expect(emptyThenFail.getByTestId("owner-schedule-retry")).toBeTruthy());
      expect(emptyThenFail.queryByText(i18n.t("owner.schedule.noProfessional"))).toBeNull();
      await emptyThenFail.unmount();

      mockShopState.data = null;
      mockShopState.error = new Error("shop err");
      const noShopErr = await renderScreen(OwnerScheduleScreen);
      await waitFor(() => expect(noShopErr.getByTestId("owner-schedule-retry")).toBeTruthy());
      expect(noShopErr.queryByText(i18n.t("common.noShop"))).toBeNull();
    });
  });

  describe("professional/my-profile/availability.tsx", () => {
    it("renders the dark band with a single back button", async () => {
      const view = await renderScreen(ProfessionalAvailabilityScreen);

      const band = view.getByTestId("shop-hub-band");
      expect(view.getAllByTestId("back")).toHaveLength(1);
      await fireEvent.press(within(band).getByTestId("back"));
      expect(mockBack).toHaveBeenCalledTimes(1);
    });

    it("confirms before removing lunch or absence and cancels cleanly", async () => {
      const view = await renderScreen(ProfessionalAvailabilityScreen);
      await waitFor(() => expect(view.getByTestId("lunch-remove")).toBeTruthy());

      await fireEvent.press(view.getByTestId("lunch-remove"));
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      expect(setMyLunchBreak).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("lunch-remove"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(setMyLunchBreak).toHaveBeenCalledWith(expect.anything(), null));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());

      await waitFor(() => expect(view.getByTestId("absence-remove-ab1")).toBeTruthy());
      await fireEvent.press(view.getByTestId("absence-remove-ab1"));
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      expect(deleteScheduleOverride).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("absence-remove-ab1"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(deleteScheduleOverride).toHaveBeenCalledWith(expect.anything(), "ab1"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    });

    it("reports each ErrorRetry alone, shows one loadFailed.several card when several fail, and sets polite live region on conflict warning", async () => {
      // Periods fails alone.
      jest.mocked(listMyWorkingPeriods).mockRejectedValueOnce(new Error("p"));
      const periodsView = await renderScreen(ProfessionalAvailabilityScreen);
      await waitFor(() => expect(periodsView.getByTestId("availability-periods-retry")).toBeTruthy());
      expect(within(periodsView.getByTestId("availability-periods-retry")).getByText(i18n.t("professional.availability.loadError"))).toBeTruthy();
      await fireEvent.press(within(periodsView.getByTestId("availability-periods-retry")).getByRole("button"));
      await waitFor(() => expect(listMyWorkingPeriods).toHaveBeenCalledTimes(2));
      expect(getMyLunchBreak).toHaveBeenCalledTimes(1);
      expect(listMyScheduleOverrides).toHaveBeenCalledTimes(1);
      await periodsView.unmount();

      // Lunch fails alone: retry shows between heading and card, fields are not editable, retries lunch only.
      jest.mocked(listMyWorkingPeriods).mockClear();
      jest.mocked(getMyLunchBreak).mockClear();
      jest.mocked(listMyScheduleOverrides).mockClear();
      jest.mocked(getMyLunchBreak).mockRejectedValueOnce(new Error("l"));
      const lunchView = await renderScreen(ProfessionalAvailabilityScreen);
      await waitFor(() => expect(lunchView.getByTestId("availability-lunch-retry")).toBeTruthy());
      expect(within(lunchView.getByTestId("availability-lunch-retry")).getByText(i18n.t("professional.availability.loadError"))).toBeTruthy();
      expect(lunchView.getByTestId("lunch-start").props.editable).toBe(false);
      expect(lunchView.getByTestId("lunch-end").props.editable).toBe(false);
      expect(lunchView.getByTestId("lunch-save")).toBeDisabled();
      const lunchJson = JSON.stringify(lunchView.toJSON());
      expect(lunchJson.indexOf(i18n.t("schedule.lunchTitle"))).toBeLessThan(lunchJson.indexOf("availability-lunch-retry"));
      expect(lunchJson.indexOf("availability-lunch-retry")).toBeLessThan(lunchJson.indexOf("lunch-start"));
      await fireEvent.press(within(lunchView.getByTestId("availability-lunch-retry")).getByRole("button"));
      await waitFor(() => expect(getMyLunchBreak).toHaveBeenCalledTimes(2));
      expect(listMyWorkingPeriods).toHaveBeenCalledTimes(1);
      expect(listMyScheduleOverrides).toHaveBeenCalledTimes(1);
      await lunchView.unmount();

      // Absences fails alone.
      jest.mocked(listMyWorkingPeriods).mockClear();
      jest.mocked(getMyLunchBreak).mockClear();
      jest.mocked(listMyScheduleOverrides).mockClear();
      jest.mocked(listMyScheduleOverrides).mockRejectedValueOnce(new Error("a"));
      const absencesView = await renderScreen(ProfessionalAvailabilityScreen);
      await waitFor(() => expect(absencesView.getByTestId("availability-absences-retry")).toBeTruthy());
      expect(within(absencesView.getByTestId("availability-absences-retry")).getByText(i18n.t("professional.availability.loadError"))).toBeTruthy();
      expect(absencesView.queryByText(i18n.t("professional.availability.absencesNone"))).toBeNull();
      await fireEvent.press(within(absencesView.getByTestId("availability-absences-retry")).getByRole("button"));
      await waitFor(() => expect(listMyScheduleOverrides).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(absencesView.getByTestId("absence-ab1")).toBeTruthy());
      expect(listMyWorkingPeriods).toHaveBeenCalledTimes(1);
      expect(getMyLunchBreak).toHaveBeenCalledTimes(1);
      await absencesView.unmount();

      // Professional fails alone.
      jest.mocked(getMyProfessionalProfile).mockClear();
      jest.mocked(getMyProfessionalProfile).mockRejectedValueOnce(new Error("prof"));
      const view2 = await renderScreen(ProfessionalAvailabilityScreen);
      await waitFor(() => expect(view2.getByTestId("availability-professional-retry")).toBeTruthy());
      expect(within(view2.getByTestId("availability-professional-retry")).getByText(i18n.t("professional.availability.loadError"))).toBeTruthy();
      await fireEvent.press(within(view2.getByTestId("availability-professional-retry")).getByRole("button"));
      await waitFor(() => expect(getMyProfessionalProfile).toHaveBeenCalledTimes(2));
      await view2.unmount();

      // Periods, lunch and absences fail together: one card with loadFailed.several, one tap retries all three.
      jest.mocked(getMyProfessionalProfile).mockClear();
      jest.mocked(listMyWorkingPeriods).mockClear();
      jest.mocked(getMyLunchBreak).mockClear();
      jest.mocked(listMyScheduleOverrides).mockClear();
      jest.mocked(listMyWorkingPeriods).mockRejectedValueOnce(new Error("p"));
      jest.mocked(getMyLunchBreak).mockRejectedValueOnce(new Error("l"));
      jest.mocked(listMyScheduleOverrides).mockRejectedValueOnce(new Error("a"));
      const allView = await renderScreen(ProfessionalAvailabilityScreen);
      await waitFor(() => expect(allView.getAllByTestId(/-retry$/)).toHaveLength(1));
      await waitFor(() => expect(allView.getByText(i18n.t("loadFailed.several"))).toBeTruthy());
      expect(allView.queryByText(i18n.t("professional.availability.absencesNone"))).toBeNull();
      await fireEvent.press(within(allView.getByTestId(/-retry$/)).getByRole("button"));
      await waitFor(() => expect(listMyWorkingPeriods).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(getMyLunchBreak).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(listMyScheduleOverrides).toHaveBeenCalledTimes(2));
      expect(getMyProfessionalProfile).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(allView.getByTestId("absence-ab1")).toBeTruthy());
      await allView.unmount();

      // Empty absences list, then refetch fails: empty message hides when error shows.
      const absencesClient = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
      jest.mocked(listMyScheduleOverrides).mockResolvedValueOnce([]);
      const emptyAbsences = await render(React.createElement(QueryClientProvider, { client: absencesClient }, React.createElement(ProfessionalAvailabilityScreen)));
      await waitFor(() => expect(emptyAbsences.getByText(i18n.t("professional.availability.absencesNone"))).toBeTruthy());
      jest.mocked(listMyScheduleOverrides).mockRejectedValueOnce(new Error("abs fail"));
      await absencesClient.invalidateQueries({ queryKey: ["professional-blocks"] });
      await waitFor(() => expect(emptyAbsences.getByTestId("availability-absences-retry")).toBeTruthy());
      expect(emptyAbsences.queryByText(i18n.t("professional.availability.absencesNone"))).toBeNull();
      await emptyAbsences.unmount();

      // Conflict warning has accessibilityLiveRegion="polite".
      jest.mocked(listMyScheduleOverrides).mockResolvedValue([]);
      const { listMyProfessionalAgenda } = jest.requireMock("../../src/features/appointments/professional-agenda") as { listMyProfessionalAgenda: jest.Mock };
      listMyProfessionalAgenda.mockResolvedValueOnce([{ endsAt: "2099-12-25T13:30:00Z", id: "ap1", startsAt: "2099-12-25T13:00:00Z", status: "confirmed" }]);
      const conflictView = await renderScreen(ProfessionalAvailabilityScreen);
      await waitFor(() => expect(conflictView.getByTestId("absence-add")).toBeTruthy());
      await fireEvent.changeText(conflictView.getByTestId("absence-from"), "25/12/2099");
      await fireEvent.press(conflictView.getByTestId("absence-add"));
      await waitFor(() => expect(conflictView.getByTestId("absence-conflict")).toBeTruthy());
      expect(conflictView.getByTestId("absence-conflict").props.accessibilityLiveRegion).toBe("polite");
    });
  });

  describe("services ErrorRetry and EmptyState", () => {
    it("owner/services.tsx retries every failed query and never shows empty with error or two empties", async () => {
      mockShopState.error = new Error("shop failed");
      mockCatalogState.error = new Error("catalog failed");
      mockCatalogState.data = { professionalServices: [], professionals: [], services: [] };
      const errView = await renderScreen(OwnerServicesScreen);
      await waitFor(() => expect(errView.getByTestId("services-retry")).toBeTruthy());
      expect(errView.queryByText(i18n.t("owner.services.empty"))).toBeNull();
      await fireEvent.press(within(errView.getByTestId("services-retry")).getByRole("button"));
      expect(mockShopState.refetch).toHaveBeenCalledTimes(1);
      expect(mockCatalogState.refetch).toHaveBeenCalledTimes(1);
      await errView.unmount();

      // When shop is null, only noShop shows (never owner.services.empty).
      mockShopState.error = null;
      mockShopState.data = null;
      mockCatalogState.error = null;
      mockCatalogState.data = { professionalServices: [], professionals: [], services: [] };
      const noShopView = await renderScreen(OwnerServicesScreen);
      await waitFor(() => expect(noShopView.getByText(i18n.t("common.noShop"))).toBeTruthy());
      expect(noShopView.queryByText(i18n.t("owner.services.empty"))).toBeNull();
      await noShopView.unmount();

      // Loaded shop with empty services shows owner.services.empty.
      mockShopState.data = SHOP_ID;
      mockCatalogState.error = null;
      mockCatalogState.data = { professionalServices: [], professionals: [], services: [] };
      const emptyView = await renderScreen(OwnerServicesScreen);
      await waitFor(() => expect(emptyView.getByText(i18n.t("owner.services.empty"))).toBeTruthy());
    });

    it("professional/my-profile/services.tsx shows ErrorRetry on failed refetch without empty state", async () => {
      const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
      jest.mocked(listMyServiceOptions).mockResolvedValueOnce([]);
      const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(ProfessionalServicesScreen)));
      const band = view.getByTestId("shop-hub-band");
      expect(view.getAllByTestId("back")).toHaveLength(1);
      await fireEvent.press(within(band).getByTestId("back"));
      expect(mockBack).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(view.getByText(i18n.t("professional.myServices.empty"))).toBeTruthy());

      jest.mocked(listMyServiceOptions).mockRejectedValueOnce(new Error("load failed"));
      await client.invalidateQueries({ queryKey: ["my-service-options"] });
      await waitFor(() => expect(view.getByTestId("my-services-retry")).toBeTruthy());
      expect(view.queryByText(i18n.t("professional.myServices.empty"))).toBeNull();

      jest.mocked(listMyServiceOptions).mockResolvedValueOnce([]);
      await fireEvent.press(within(view.getByTestId("my-services-retry")).getByRole("button"));
      await waitFor(() => expect(listMyServiceOptions).toHaveBeenCalledTimes(3));
      await waitFor(() => expect(view.getByText(i18n.t("professional.myServices.empty"))).toBeTruthy());
    });
  });

  describe("deactivate confirmations across the four forms", () => {
    it("service-form confirms deactivate, closes on error, and activates directly", async () => {
      mockParams = { id: "s1" };
      jest.mocked(setServiceActive).mockRejectedValueOnce(new Error("boom"));
      const view = await renderScreen(OwnerServiceFormScreen);
      await waitFor(() => expect(view.getByTestId("service-toggle-s1")).toBeTruthy());

      await fireEvent.press(view.getByTestId("service-toggle-s1"));
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      expect(setServiceActive).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("service-toggle-s1"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(setServiceActive).toHaveBeenCalledWith(expect.anything(), "s1", false));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      await view.unmount();

      mockCatalogState.data = {
        professionalServices: [],
        professionals: [],
        services: [{ active: false, archivedAt: "2026-01-01", description: null, durationMinutes: 30, id: "s1", isStandard: false, name: "Corte", priceCents: 5000, priceOnRequest: false, shopId: SHOP_ID }],
      };
      const inactiveView = await renderScreen(OwnerServiceFormScreen);
      await waitFor(() => expect(inactiveView.getByTestId("service-toggle-s1")).toBeTruthy());
      await fireEvent.press(inactiveView.getByTestId("service-toggle-s1"));
      expect(inactiveView.queryByTestId("confirm-dialog")).toBeNull();
      await waitFor(() => expect(setServiceActive).toHaveBeenCalledWith(expect.anything(), "s1", true));
    });

    it("package-form confirms deactivate and activates directly", async () => {
      mockParams = { id: "pk1" };
      jest.mocked(listPackages).mockResolvedValue([{ active: true, description: null, id: "pk1", items: [{ quantity: 1, serviceId: "s1", serviceName: "Corte" }], name: "Combo", priceCents: 4000, validityDays: 60 }] as never);
      const view = await renderScreen(OwnerPackageFormScreen);
      await waitFor(() => expect(view.getByTestId("package-toggle")).toBeTruthy());

      await fireEvent.press(view.getByTestId("package-toggle"));
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      expect(setPackageActive).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("package-toggle"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(setPackageActive).toHaveBeenCalledWith(expect.anything(), "pk1", false));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      await view.unmount();

      jest.mocked(listPackages).mockResolvedValue([{ active: false, description: null, id: "pk1", items: [{ quantity: 1, serviceId: "s1", serviceName: "Corte" }], name: "Combo", priceCents: 4000, validityDays: 60 }] as never);
      const inactiveView = await renderScreen(OwnerPackageFormScreen);
      await waitFor(() => expect(inactiveView.getByTestId("package-toggle")).toBeTruthy());
      await fireEvent.press(inactiveView.getByTestId("package-toggle"));
      expect(inactiveView.queryByTestId("confirm-dialog")).toBeNull();
      await waitFor(() => expect(setPackageActive).toHaveBeenCalledWith(expect.anything(), "pk1", true));
    });

    it("recurrence-plan-form confirms deactivate sending SAVED plan fields (ignoring unsaved edits), and activates directly", async () => {
      mockParams = { id: "pl1" };
      jest.mocked(listRecurrencePlans).mockResolvedValue([{ active: true, id: "pl1", name: "Mensal", priceCents: 4000, serviceId: "s1", weeks: 1 }] as never);
      const view = await renderScreen(OwnerRecurrencePlanFormScreen);
      await waitFor(() => expect(view.getByTestId("plan-toggle")).toBeTruthy());

      // Edit fields without saving, then deactivate.
      await fireEvent.changeText(view.getByTestId("plan-name"), "Editado");
      await fireEvent.changeText(view.getByTestId("plan-price"), "99,00");
      await fireEvent.changeText(view.getByTestId("plan-weeks"), "4");

      await fireEvent.press(view.getByTestId("plan-toggle"));
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      expect(saveRecurrencePlan).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("plan-toggle"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() =>
        expect(saveRecurrencePlan).toHaveBeenCalledWith(expect.anything(), {
          active: false,
          id: "pl1",
          name: "Mensal",
          priceCents: 4000,
          serviceId: "s1",
          weeks: 1,
        }),
      );
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      await view.unmount();

      jest.mocked(listRecurrencePlans).mockResolvedValue([{ active: false, id: "pl1", name: "Mensal", priceCents: 4000, serviceId: "s1", weeks: 1 }] as never);
      const inactiveView = await renderScreen(OwnerRecurrencePlanFormScreen);
      await waitFor(() => expect(inactiveView.getByTestId("plan-toggle")).toBeTruthy());
      await fireEvent.press(inactiveView.getByTestId("plan-toggle"));
      expect(inactiveView.queryByTestId("confirm-dialog")).toBeNull();
      await waitFor(() => expect(saveRecurrencePlan).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ active: true, id: "pl1" })));
    });

    it("professional-profile confirms deactivate and activates directly", async () => {
      mockParams = { id: PRO_ID };
      const view = await renderScreen(OwnerProfessionalProfileScreen);
      await waitFor(() => expect(view.getByTestId("professional-toggle")).toBeTruthy());

      await fireEvent.press(view.getByTestId("professional-toggle"));
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      expect(setProfessionalActive).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("professional-toggle"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(setProfessionalActive).toHaveBeenCalledWith(expect.anything(), PRO_ID, false));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      await view.unmount();

      mockProfessionalsState.data = {
        list: [{ active: false, archivedAt: "2026-01-01", avatarUrl: null, compensationType: "commission", id: PRO_ID, name: "Ana", shopId: SHOP_ID, userId: null }],
        signedIn: {},
      };
      const inactiveView = await renderScreen(OwnerProfessionalProfileScreen);
      await waitFor(() => expect(inactiveView.getByTestId("professional-toggle")).toBeTruthy());
      await fireEvent.press(inactiveView.getByTestId("professional-toggle"));
      expect(inactiveView.queryByTestId("confirm-dialog")).toBeNull();
      await waitFor(() => expect(setProfessionalActive).toHaveBeenCalledWith(expect.anything(), PRO_ID, true));
    });
  });
});
