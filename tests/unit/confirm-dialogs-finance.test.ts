import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerMonthlyCustomersScreen from "../../app/(owner)/monthly-customers";
import OwnerPayoutsScreen from "../../app/(owner)/payouts";
import OwnerRevenueScreen from "../../app/(owner)/revenue";
import ProfessionalRecurrenceScreen from "../../app/(professional)/my-profile/recurrence";
import { listMonthlyCustomers } from "../../src/features/customers/monthly-api";
import { listNotifications, deleteNotifications } from "../../src/features/notifications/inbox-api";
import NotificationsScreen from "../../src/features/notifications/NotificationsScreen";
import { getShopReport } from "../../src/features/owner-reports/api";
import { deleteRentPayment, listRentPayments } from "../../src/features/owner-reports/rent";
import { deleteProfessionalPayout, getPayoutOverview, listProfessionalPayouts } from "../../src/features/payouts/api";
import { getMyProfessionalProfile } from "../../src/features/professionals/api";
import { cancelRecurrenceOccurrence, endRecurrenceSeries, listMyRecurrenceSeries, reactivateRecurrenceSeries, setRecurrenceSeriesActive } from "../../src/features/recurrence/api";
import { CancellationCard } from "../../src/features/recurrence/CancellationCard";
import { RequestCard } from "../../src/features/recurrence/RequestCard";
import { decideRecurrenceRequest, decideSeriesCancellation, listCancellationRequests, listRecurrenceRequests } from "../../src/features/recurrence/requests-api";
import i18n from "../../src/i18n";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  usePathname: () => "/revenue",
  useRouter: () => ({ push: jest.fn(), setParams: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: { role: "customer", userId: "u1" },
    session: { user: { id: "u1" } },
    supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop-1" } }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false, refetch: jest.fn() }) }));
jest.mock("../../src/features/customers/api", () => ({ listOwnerCustomers: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/customers/monthly-api", () => ({ listMonthlyCustomers: jest.fn() }));
jest.mock("../../src/features/professionals/api", () => ({
  getMyProfessionalProfile: jest.fn(),
  listOwnerProfessionals: jest.fn().mockResolvedValue([{ active: true, id: "p1", name: "Ana" }]),
}));
jest.mock("../../src/features/services/api", () => ({
  listOwnerProfessionalServices: jest.fn().mockResolvedValue([{ active: true, id: "ps1", professionalId: "p1", serviceId: "sv1" }]),
  listOwnerServices: jest.fn().mockResolvedValue([{ id: "sv1", name: "Corte" }]),
}));
jest.mock("../../src/features/recurrence/api", () => ({
  cancelRecurrenceOccurrence: jest.fn(),
  endRecurrenceSeries: jest.fn(),
  listMyRecurrenceSeries: jest.fn(),
  reactivateRecurrenceSeries: jest.fn(),
  setRecurrenceSeriesActive: jest.fn(),
}));
jest.mock("../../src/features/recurrence/requests-api", () => ({
  decideRecurrenceRequest: jest.fn(),
  decideSeriesCancellation: jest.fn(),
  listCancellationRequests: jest.fn().mockResolvedValue([]),
  listRecurrenceRequests: jest.fn().mockResolvedValue([]),
}));
jest.mock("../../src/features/payouts/api", () => ({
  deleteProfessionalPayout: jest.fn(),
  getPayoutOverview: jest.fn(),
  listProfessionalPayouts: jest.fn(),
  recordProfessionalPayout: jest.fn(),
}));
jest.mock("../../src/features/owner-reports/api", () => ({ getShopReport: jest.fn() }));
jest.mock("../../src/features/owner-reports/rent", () => ({
  deleteRentPayment: jest.fn(),
  listRentPayments: jest.fn(),
  recordRentPayment: jest.fn(),
}));
jest.mock("../../src/features/notifications/inbox-api", () => ({
  deleteNotifications: jest.fn(),
  listNotifications: jest.fn(),
  markRead: jest.fn(),
}));

const today = formatInstantInShopTime(new Date()).localDate;
const seriesItem = {
  active: true,
  customerId: "c1",
  customerName: "Carlos",
  endedAt: null,
  endsOn: null,
  id: "s1",
  intervalWeeks: 1,
  localStartDate: today,
  localStartTime: "10:00",
  professionalServiceId: "ps1",
  specialPriceCents: 3000,
};
const requestItem = {
  customerName: "Carlos",
  customerPhone: null,
  id: "rq1",
  normalCents: 4500,
  professionalId: "p1",
  professionalName: "Ana",
  recurrenceCents: 4000,
  serviceName: "Corte",
  startDate: "2026-10-22",
  startTime: "14:00",
  weeks: 1,
};
const cancellationItem = {
  customerName: "Ana Souza",
  customerPhone: null,
  professionalName: "Rafael",
  requestedAt: "2026-10-20T10:00:00Z",
  seriesId: "s1",
  serviceName: "Corte",
  weeks: 1,
};
const chairRentalReport = {
  days: [{ cancelled: 0, completed: 1, date: today, grossCents: 5000, noShow: 0, planCents: 0, planCompleted: 0, singleCents: 5000, singleCompleted: 1, upcoming: 0 }],
  packages: { count: 0, items: [], paidCents: 0 },
  professionals: [{ compensationType: "chair_rental" as const, completed: 1, grossCents: 5000, name: "Bruno", packageShareCents: 0, professionalId: "b1", professionalShareCents: 5000, rentEstimateCents: 7000, rentPaidCents: 5000, salaryPaidCents: 0 }],
  services: [],
};

function makeClient() {
  return new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
}

function renderWithQuery(node: React.ReactElement, client = makeClient()) {
  return { client, view: render(React.createElement(QueryClientProvider, { client }, node)) };
}

function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}

async function expectLockedWhilePending(
  view: Awaited<ReturnType<typeof render>>,
  actionMock: jest.Mock,
) {
  await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
  await waitFor(() => expect(view.getByTestId("confirm-dialog-confirm").props.accessibilityState?.disabled).toBe(true));
  expect(view.getByTestId("confirm-dialog-cancel").props.accessibilityState?.disabled).toBe(true);
  await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
  await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
  expect(view.getByTestId("confirm-dialog")).toBeTruthy();
  expect(actionMock).toHaveBeenCalledTimes(1);
}

describe("Part E confirmation dialogs (useConfirmation)", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.clearAllMocks());

  describe("RequestCard & CancellationCard", () => {
    it("RequestCard asks for confirmation before rejecting and locks while busy", async () => {
      const onDecide = jest.fn();
      const view = await render(React.createElement(RequestCard, { busy: false, onDecide, request: requestItem }));

      await fireEvent.press(view.getByTestId("request-reject-rq1"));
      expect(onDecide).not.toHaveBeenCalled();
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();

      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      expect(onDecide).not.toHaveBeenCalled();
      expect(view.queryByTestId("confirm-dialog")).toBeNull();

      await fireEvent.press(view.getByTestId("request-reject-rq1"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      expect(onDecide).toHaveBeenCalledTimes(1);
      expect(onDecide).toHaveBeenCalledWith(false);
    });

    it("CancellationCard asks for confirmation before accepting cancellation", async () => {
      const onDecide = jest.fn();
      const view = await render(React.createElement(CancellationCard, { busy: false, onDecide, request: cancellationItem }));

      await fireEvent.press(view.getByTestId("cancellation-accept-s1"));
      expect(onDecide).not.toHaveBeenCalled();
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();

      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      expect(onDecide).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("cancellation-accept-s1"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      expect(onDecide).toHaveBeenCalledTimes(1);
      expect(onDecide).toHaveBeenCalledWith(true);
    });

    it.each(["success", "error"] as const)("monthly-customers RequestCard reject locks while pending and closes on %s", async (outcome) => {
      const pending = deferred<void>();
      jest.mocked(listMonthlyCustomers).mockResolvedValue([]);
      jest.mocked(listRecurrenceRequests).mockResolvedValue([requestItem]);
      jest.mocked(listCancellationRequests).mockResolvedValue([]);
      jest.mocked(decideRecurrenceRequest).mockReturnValue(pending.promise as never);

      const { client, view } = renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
      const rendered = await view;
      const spy = jest.spyOn(client, "invalidateQueries");
      await waitFor(() => expect(rendered.getByTestId("request-reject-rq1")).toBeTruthy());

      await fireEvent.press(rendered.getByTestId("request-reject-rq1"));
      await expectLockedWhilePending(rendered, jest.mocked(decideRecurrenceRequest));

      if (outcome === "success") pending.resolve();
      else pending.reject(new Error("fail"));
      await waitFor(() => expect(rendered.queryByTestId("confirm-dialog")).toBeNull());
      if (outcome === "success") expect(spy).toHaveBeenCalledWith({ queryKey: ["agenda-dates"] });
    });

    it.each(["success", "error"] as const)("monthly-customers CancellationCard accept locks while pending and closes on %s", async (outcome) => {
      const pending = deferred<void>();
      jest.mocked(listMonthlyCustomers).mockResolvedValue([]);
      jest.mocked(listRecurrenceRequests).mockResolvedValue([]);
      jest.mocked(listCancellationRequests).mockResolvedValue([cancellationItem]);
      jest.mocked(decideSeriesCancellation).mockReturnValue(pending.promise as never);

      const { client, view } = renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
      const rendered = await view;
      const spy = jest.spyOn(client, "invalidateQueries");
      await waitFor(() => expect(rendered.getByTestId("cancellation-accept-s1")).toBeTruthy());

      await fireEvent.press(rendered.getByTestId("cancellation-accept-s1"));
      await expectLockedWhilePending(rendered, jest.mocked(decideSeriesCancellation));

      if (outcome === "success") pending.resolve();
      else pending.reject(new Error("fail"));
      await waitFor(() => expect(rendered.queryByTestId("confirm-dialog")).toBeNull());
      if (outcome === "success") expect(spy).toHaveBeenCalledWith({ queryKey: ["agenda-dates"] });
    });
  });

  describe("owner payouts", () => {
    it.each(["success", "error"] as const)("locks ConfirmDialog while deleting a payout and closes on %s", async (outcome) => {
      const pending = deferred<void>();
      jest.mocked(getPayoutOverview).mockResolvedValue([]);
      jest.mocked(listProfessionalPayouts).mockResolvedValue([{ amountCents: 5000, id: "pay1", note: null, paidOn: today, professionalId: "p1", professionalName: "Ana" }]);
      jest.mocked(deleteProfessionalPayout).mockReturnValue(pending.promise);

      const { view } = renderWithQuery(React.createElement(OwnerPayoutsScreen));
      const rendered = await view;
      await waitFor(() => expect(rendered.getByTestId("payout-delete-pay1")).toBeTruthy());

      await fireEvent.press(rendered.getByTestId("payout-delete-pay1"));
      expect(deleteProfessionalPayout).not.toHaveBeenCalled();
      expect(rendered.getByTestId("confirm-dialog")).toBeTruthy();

      await fireEvent.press(rendered.getByTestId("confirm-dialog-cancel"));
      expect(deleteProfessionalPayout).not.toHaveBeenCalled();

      await fireEvent.press(rendered.getByTestId("payout-delete-pay1"));
      await expectLockedWhilePending(rendered, jest.mocked(deleteProfessionalPayout));
      expect(deleteProfessionalPayout).toHaveBeenCalledWith(expect.anything(), "pay1");

      if (outcome === "success") pending.resolve();
      else pending.reject(new Error("fail"));
      await waitFor(() => expect(rendered.queryByTestId("confirm-dialog")).toBeNull());
      if (outcome === "success") await waitFor(() => expect(rendered.getByText(i18n.t("payouts.removed"))).toBeTruthy());
    });
  });

  describe("owner revenue rent removal", () => {
    it.each(["success", "error"] as const)("locks ConfirmDialog while removing a rent payment and closes on %s", async (outcome) => {
      const pending = deferred<void>();
      jest.mocked(getShopReport).mockResolvedValue(chairRentalReport);
      jest.mocked(listRentPayments).mockResolvedValue([{ amountCents: 5000, id: "rp1", note: null, paidOn: today, professionalId: "b1", professionalName: "Bruno" }]);
      jest.mocked(getPayoutOverview).mockResolvedValue([]);
      jest.mocked(listProfessionalPayouts).mockResolvedValue([]);
      jest.mocked(deleteRentPayment).mockReturnValue(pending.promise);

      const { view } = renderWithQuery(React.createElement(OwnerRevenueScreen));
      const rendered = await view;
      await waitFor(() => expect(rendered.getByTestId("rent-remove-rp1")).toBeTruthy());
      expect(rendered.queryByTestId("visitor-sign-in")).toBeNull();
      expect(rendered.getByTestId("notification-bell")).toBeTruthy();

      await fireEvent.press(rendered.getByTestId("rent-remove-rp1"));
      expect(deleteRentPayment).not.toHaveBeenCalled();
      await fireEvent.press(rendered.getByTestId("confirm-dialog-cancel"));
      expect(deleteRentPayment).not.toHaveBeenCalled();

      await fireEvent.press(rendered.getByTestId("rent-remove-rp1"));
      await expectLockedWhilePending(rendered, jest.mocked(deleteRentPayment));

      if (outcome === "success") pending.resolve();
      else pending.reject(new Error("fail"));
      await waitFor(() => expect(rendered.queryByTestId("confirm-dialog")).toBeNull());
    });

    it("uses payouts.form.dateInvalid when paidOn date is invalid", async () => {
      jest.mocked(getShopReport).mockResolvedValue(chairRentalReport);
      jest.mocked(listRentPayments).mockResolvedValue([]);
      jest.mocked(getPayoutOverview).mockResolvedValue([]);
      jest.mocked(listProfessionalPayouts).mockResolvedValue([]);

      const { view } = renderWithQuery(React.createElement(OwnerRevenueScreen));
      const rendered = await view;
      await waitFor(() => expect(rendered.getByTestId("rent-pay-b1")).toBeTruthy());

      await fireEvent.press(rendered.getByTestId("rent-pay-b1"));
      await fireEvent.changeText(rendered.getByTestId("rent-date"), "2026-1");
      await fireEvent.press(rendered.getByTestId("rent-pay-save"));

      await waitFor(() => expect(rendered.getByText(i18n.t("payouts.form.dateInvalid"))).toBeTruthy());
    });
  });

  describe("owner monthly-customers series actions", () => {
    it.each(["success", "error"] as const)("confirms deactivate, cancel occurrence, and end series, locks while pending, and closes on %s", async (outcome) => {
      const pending = deferred<void>();
      jest.mocked(listMonthlyCustomers).mockResolvedValue([seriesItem]);
      jest.mocked(listRecurrenceRequests).mockResolvedValue([]);
      jest.mocked(listCancellationRequests).mockResolvedValue([]);
      jest.mocked(setRecurrenceSeriesActive).mockReturnValue(pending.promise as never);
      jest.mocked(cancelRecurrenceOccurrence).mockResolvedValue(undefined as never);
      jest.mocked(endRecurrenceSeries).mockResolvedValue(undefined as never);
      jest.mocked(reactivateRecurrenceSeries).mockResolvedValue(undefined as never);

      const { client, view } = renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
      const rendered = await view;
      const spy = jest.spyOn(client, "invalidateQueries");
      await fireEvent.press(rendered.getByTestId("recurring-tab-active"));
      await waitFor(() => expect(rendered.getByTestId("series-s1")).toBeTruthy());

      // Deactivate
      await fireEvent.press(rendered.getByTestId("series-deactivate-s1"));
      expect(setRecurrenceSeriesActive).not.toHaveBeenCalled();
      expect(rendered.getByText(i18n.t("confirm.deactivateSeries.body"))).toBeTruthy();
      await fireEvent.press(rendered.getByTestId("confirm-dialog-cancel"));
      expect(setRecurrenceSeriesActive).not.toHaveBeenCalled();

      await fireEvent.press(rendered.getByTestId("series-deactivate-s1"));
      await expectLockedWhilePending(rendered, jest.mocked(setRecurrenceSeriesActive));
      if (outcome === "success") pending.resolve();
      else pending.reject(new Error("fail"));
      await waitFor(() => expect(rendered.queryByTestId("confirm-dialog")).toBeNull());
      if (outcome === "success") expect(spy).toHaveBeenCalledWith({ queryKey: ["agenda-dates"] });

      // Cancel occurrence: rejects invalid date before opening dialog
      await fireEvent.changeText(rendered.getByTestId("recurrence-occurrence-date"), "31/02/2026");
      await fireEvent.press(rendered.getByTestId("series-cancel-s1"));
      expect(rendered.queryByTestId("confirm-dialog")).toBeNull();
      await waitFor(() => expect(rendered.getByText(i18n.t("payouts.form.dateInvalid"))).toBeTruthy());

      await fireEvent.changeText(rendered.getByTestId("recurrence-occurrence-date"), "12/10/2026");
      await fireEvent.press(rendered.getByTestId("series-cancel-s1"));
      expect(cancelRecurrenceOccurrence).not.toHaveBeenCalled();
      expect(rendered.getByText(i18n.t("confirm.cancelOccurrence.title"))).toBeTruthy();
      // Changing the input while the dialog is open does not change the target date sent.
      await fireEvent.changeText(rendered.getByTestId("recurrence-occurrence-date"), "20/11/2026");
      await fireEvent.press(rendered.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(cancelRecurrenceOccurrence).toHaveBeenCalledWith(expect.anything(), "s1", "2026-10-12"));

      // End series
      await fireEvent.press(rendered.getByTestId("series-end-s1"));
      expect(endRecurrenceSeries).not.toHaveBeenCalled();
      expect(rendered.getByText(i18n.t("recurrence.endPlanBody"))).toBeTruthy();
      await fireEvent.press(rendered.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(endRecurrenceSeries).toHaveBeenCalledTimes(1));
    });
  });

  describe("professional my-profile/recurrence", () => {
    it.each(["success", "error"] as const)("end plan locks while pending, closes on %s, and invalidates agenda effects on success", async (outcome) => {
      const pending = deferred<void>();
      jest.mocked(getMyProfessionalProfile).mockResolvedValue({ avatarUrl: null, bio: null, compensation: { commissionPercent: 40, type: "commission" }, id: "p1", name: "Ana", shopId: "shop-1" });
      jest.mocked(listRecurrenceRequests).mockResolvedValue([]);
      jest.mocked(listCancellationRequests).mockResolvedValue([]);
      jest.mocked(listMyRecurrenceSeries).mockResolvedValue([{ active: true, cancelRequested: false, customerId: "c1", customerName: "Bob", customerPhone: null, endedAt: null, id: "s1", intervalWeeks: 1, localStartDate: today, localStartTime: "09:00", professionalServiceId: "ps1", serviceName: "Cut", specialPriceCents: null }]);
      jest.mocked(endRecurrenceSeries).mockReturnValue(pending.promise as never);

      const { client, view } = renderWithQuery(React.createElement(ProfessionalRecurrenceScreen));
      const rendered = await view;
      const spy = jest.spyOn(client, "invalidateQueries");
      await fireEvent.press(rendered.getByTestId("recurring-tab-active"));
      await waitFor(() => expect(rendered.getByTestId("my-series-end-s1")).toBeTruthy());

      await fireEvent.press(rendered.getByTestId("my-series-end-s1"));
      await expectLockedWhilePending(rendered, jest.mocked(endRecurrenceSeries));

      if (outcome === "success") pending.resolve();
      else pending.reject(new Error("fail"));
      await waitFor(() => expect(rendered.queryByTestId("confirm-dialog")).toBeNull());
      if (outcome === "success") expect(spy).toHaveBeenCalledWith({ queryKey: ["agenda-dates"] });
    });
  });

  describe("NotificationsScreen clear all", () => {
    it("locks while pending and closes after settle", async () => {
      const pending = deferred<number>();
      jest.mocked(listNotifications).mockResolvedValue([{ appointmentId: null, businessName: "Shop", businessTimezone: "America/Sao_Paulo", createdAt: `${today}T12:00:00Z`, id: "n1", kind: "payout_paid", params: { amountCents: 1000, bookedByAccount: undefined, customerName: "", intervalWeeks: null, name: undefined, packageName: "", paidOn: today, priceOnRequest: false, professionalName: "Ana", professionalNames: "", serviceName: "", startsAt: "" }, readAt: null }]);
      jest.mocked(deleteNotifications).mockReturnValue(pending.promise);

      const { view } = renderWithQuery(React.createElement(NotificationsScreen));
      const rendered = await view;
      await waitFor(() => expect(rendered.getByTestId("notifications-clear")).toBeTruthy());

      await fireEvent.press(rendered.getByTestId("notifications-clear"));
      await expectLockedWhilePending(rendered, jest.mocked(deleteNotifications));
      pending.resolve(1);
      await waitFor(() => expect(rendered.queryByTestId("confirm-dialog")).toBeNull());
    });
  });
});
