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
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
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

    it("checks all agenda pages for conflicts before adding a block, warns like availability, resets on change, and skips opening", async () => {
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

    it("shows ErrorRetry for schedule and lunch load failures", async () => {
      jest.mocked(listOwnerWorkingPeriods).mockRejectedValueOnce(new Error("fail"));
      jest.mocked(listShopLunchBreaks).mockRejectedValueOnce(new Error("lunch fail"));
      const view = await renderScreen(OwnerScheduleScreen);

      await waitFor(() => expect(view.getByTestId("owner-schedule-retry")).toBeTruthy());
      expect(view.getByTestId("owner-schedule-lunch-retry")).toBeTruthy();

      await fireEvent.press(within(view.getByTestId("owner-schedule-retry")).getByRole("button"));
      await waitFor(() => expect(listOwnerWorkingPeriods).toHaveBeenCalledTimes(2));
    });
  });

  describe("professional/my-profile/availability.tsx", () => {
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

    it("shows separate ErrorRetry blocks for periods, professional, lunch and absences", async () => {
      jest.mocked(listMyWorkingPeriods).mockRejectedValueOnce(new Error("p"));
      jest.mocked(getMyLunchBreak).mockRejectedValueOnce(new Error("l"));
      jest.mocked(listMyScheduleOverrides).mockRejectedValueOnce(new Error("a"));
      const view = await renderScreen(ProfessionalAvailabilityScreen);

      await waitFor(() => expect(view.getByTestId("availability-periods-retry")).toBeTruthy());
      expect(view.getByTestId("availability-lunch-retry")).toBeTruthy();
      expect(view.getByTestId("availability-absences-retry")).toBeTruthy();

      await fireEvent.press(within(view.getByTestId("availability-periods-retry")).getByRole("button"));
      await waitFor(() => expect(listMyWorkingPeriods).toHaveBeenCalledTimes(2));

      await view.unmount();
      jest.mocked(getMyProfessionalProfile).mockRejectedValueOnce(new Error("prof"));
      const view2 = await renderScreen(ProfessionalAvailabilityScreen);
      await waitFor(() => expect(view2.getByTestId("availability-professional-retry")).toBeTruthy());
    });
  });

  describe("services ErrorRetry and EmptyState", () => {
    it("owner/services.tsx shows ErrorRetry on error and EmptyState when no services", async () => {
      mockCatalogState.error = new Error("load failed");
      mockCatalogState.data = null;
      const errView = await renderScreen(OwnerServicesScreen);
      await waitFor(() => expect(errView.getByTestId("services-retry")).toBeTruthy());
      await fireEvent.press(within(errView.getByTestId("services-retry")).getByRole("button"));
      expect(mockCatalogState.refetch).toHaveBeenCalledTimes(1);
      await errView.unmount();

      mockCatalogState.error = null;
      mockCatalogState.data = { professionalServices: [], professionals: [], services: [] };
      const emptyView = await renderScreen(OwnerServicesScreen);
      await waitFor(() => expect(emptyView.getByText(i18n.t("owner.services.empty"))).toBeTruthy());
    });

    it("professional/my-profile/services.tsx shows ErrorRetry on error", async () => {
      jest.mocked(listMyServiceOptions).mockRejectedValueOnce(new Error("load failed"));
      const view = await renderScreen(ProfessionalServicesScreen);
      await waitFor(() => expect(view.getByTestId("my-services-retry")).toBeTruthy());
      await fireEvent.press(within(view.getByTestId("my-services-retry")).getByRole("button"));
      await waitFor(() => expect(listMyServiceOptions).toHaveBeenCalledTimes(2));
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

    it("recurrence-plan-form confirms deactivate and activates directly", async () => {
      mockParams = { id: "pl1" };
      jest.mocked(listRecurrencePlans).mockResolvedValue([{ active: true, id: "pl1", name: "Mensal", priceCents: 4000, serviceId: "s1", weeks: 1 }] as never);
      const view = await renderScreen(OwnerRecurrencePlanFormScreen);
      await waitFor(() => expect(view.getByTestId("plan-toggle")).toBeTruthy());

      await fireEvent.press(view.getByTestId("plan-toggle"));
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
      expect(saveRecurrencePlan).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("plan-toggle"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(saveRecurrencePlan).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ active: false, id: "pl1" })));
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
