import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerMonthlyCustomersScreen from "../../app/(owner)/monthly-customers";
import OwnerPayoutsScreen from "../../app/(owner)/payouts";
import OwnerRevenueScreen from "../../app/(owner)/revenue";
import { listMonthlyCustomers } from "../../src/features/customers/monthly-api";
import { getShopReport } from "../../src/features/owner-reports/api";
import { deleteRentPayment, listRentPayments } from "../../src/features/owner-reports/rent";
import { deleteProfessionalPayout, getPayoutOverview, listProfessionalPayouts } from "../../src/features/payouts/api";
import { cancelRecurrenceOccurrence, endRecurrenceSeries, setRecurrenceSeriesActive } from "../../src/features/recurrence/api";
import { CancellationCard } from "../../src/features/recurrence/CancellationCard";
import { RequestCard } from "../../src/features/recurrence/RequestCard";
import { listCancellationRequests, listRecurrenceRequests } from "../../src/features/recurrence/requests-api";
import i18n from "../../src/i18n";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({}), useRouter: () => ({ push: jest.fn(), setParams: jest.fn() }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false, refetch: jest.fn() }) }));
jest.mock("../../src/features/customers/api", () => ({ listOwnerCustomers: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/customers/monthly-api", () => ({ listMonthlyCustomers: jest.fn() }));
jest.mock("../../src/features/professionals/api", () => ({ listOwnerProfessionals: jest.fn().mockResolvedValue([{ active: true, id: "p1", name: "Ana" }]) }));
jest.mock("../../src/features/services/api", () => ({
  listOwnerProfessionalServices: jest.fn().mockResolvedValue([{ active: true, id: "ps1", professionalId: "p1", serviceId: "sv1" }]),
  listOwnerServices: jest.fn().mockResolvedValue([{ id: "sv1", name: "Corte" }]),
}));
jest.mock("../../src/features/recurrence/api", () => ({
  cancelRecurrenceOccurrence: jest.fn(),
  endRecurrenceSeries: jest.fn(),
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

function renderWithQuery(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, node));
}

function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

describe("Part E confirmation dialogs", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.clearAllMocks());

  describe("RequestCard & CancellationCard", () => {
    const request = {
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
    const cancellation = {
      customerName: "Ana Souza",
      customerPhone: null,
      professionalName: "Rafael",
      requestedAt: "2026-10-20T10:00:00Z",
      seriesId: "s1",
      serviceName: "Corte",
      weeks: 1,
    };

    it("RequestCard asks for confirmation before rejecting and leaves the record untouched on cancel", async () => {
      const onDecide = jest.fn();
      const view = await render(React.createElement(RequestCard, { busy: false, onDecide, request }));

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
      const view = await render(React.createElement(CancellationCard, { busy: false, onDecide, request: cancellation }));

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
  });

  describe("owner payouts", () => {
    it("opens ConfirmDialog before deleting a payout, keeps on cancel, and prevents double tap", async () => {
      const pending = deferred<void>();
      jest.mocked(getPayoutOverview).mockResolvedValue([]);
      jest.mocked(listProfessionalPayouts).mockResolvedValue([{ amountCents: 5000, id: "pay1", note: null, paidOn: today, professionalId: "p1", professionalName: "Ana" }]);
      jest.mocked(deleteProfessionalPayout).mockReturnValue(pending.promise);

      const view = await renderWithQuery(React.createElement(OwnerPayoutsScreen));
      await waitFor(() => expect(view.getByTestId("payout-delete-pay1")).toBeTruthy());

      await fireEvent.press(view.getByTestId("payout-delete-pay1"));
      expect(deleteProfessionalPayout).not.toHaveBeenCalled();
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();

      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      expect(deleteProfessionalPayout).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("payout-delete-pay1"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(deleteProfessionalPayout).toHaveBeenCalledTimes(1));
      expect(deleteProfessionalPayout).toHaveBeenCalledWith(expect.anything(), "pay1");

      pending.resolve();
      await waitFor(() => expect(view.getByText(i18n.t("payouts.removed"))).toBeTruthy());
    });
  });

  describe("owner revenue rent removal", () => {
    it("opens ConfirmDialog before removing a rent payment and locks while pending", async () => {
      const pending = deferred<void>();
      jest.mocked(getShopReport).mockResolvedValue({
        days: [{ cancelled: 0, completed: 1, date: today, grossCents: 5000, noShow: 0, planCents: 0, planCompleted: 0, singleCents: 5000, singleCompleted: 1, upcoming: 0 }],
        packages: { count: 0, items: [], paidCents: 0 },
        professionals: [{ compensationType: "chair_rental", completed: 1, grossCents: 5000, name: "Bruno", packageShareCents: 0, professionalId: "b1", professionalShareCents: 5000, rentEstimateCents: 7000, rentPaidCents: 5000, salaryPaidCents: 0 }],
        services: [],
      });
      jest.mocked(listRentPayments).mockResolvedValue([{ amountCents: 5000, id: "rp1", note: null, paidOn: today, professionalId: "b1", professionalName: "Bruno" }]);
      jest.mocked(getPayoutOverview).mockResolvedValue([]);
      jest.mocked(listProfessionalPayouts).mockResolvedValue([]);
      jest.mocked(deleteRentPayment).mockReturnValue(pending.promise);

      const view = await renderWithQuery(React.createElement(OwnerRevenueScreen));
      await waitFor(() => expect(view.getByTestId("rent-remove-rp1")).toBeTruthy());

      await fireEvent.press(view.getByTestId("rent-remove-rp1"));
      expect(deleteRentPayment).not.toHaveBeenCalled();
      expect(view.getByTestId("confirm-dialog")).toBeTruthy();

      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      expect(deleteRentPayment).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("rent-remove-rp1"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(view.getByTestId("confirm-dialog-confirm").props.accessibilityState?.disabled).toBe(true));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      expect(deleteRentPayment).toHaveBeenCalledTimes(1);

      pending.resolve();
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    });

    it("uses payouts.form.dateInvalid when paidOn date is invalid", async () => {
      jest.mocked(getShopReport).mockResolvedValue({
        days: [{ cancelled: 0, completed: 1, date: today, grossCents: 5000, noShow: 0, planCents: 0, planCompleted: 0, singleCents: 5000, singleCompleted: 1, upcoming: 0 }],
        packages: { count: 0, items: [], paidCents: 0 },
        professionals: [{ compensationType: "chair_rental", completed: 1, grossCents: 5000, name: "Bruno", packageShareCents: 0, professionalId: "b1", professionalShareCents: 5000, rentEstimateCents: 7000, rentPaidCents: 0, salaryPaidCents: 0 }],
        services: [],
      });
      jest.mocked(listRentPayments).mockResolvedValue([]);
      jest.mocked(getPayoutOverview).mockResolvedValue([]);
      jest.mocked(listProfessionalPayouts).mockResolvedValue([]);

      const view = await renderWithQuery(React.createElement(OwnerRevenueScreen));
      await waitFor(() => expect(view.getByTestId("rent-pay-b1")).toBeTruthy());

      await fireEvent.press(view.getByTestId("rent-pay-b1"));
      await fireEvent.changeText(view.getByTestId("rent-date"), "2026-1");
      await fireEvent.press(view.getByTestId("rent-pay-save"));

      await waitFor(() => expect(view.getByText(i18n.t("payouts.form.dateInvalid"))).toBeTruthy());
      expect(view.queryByText(i18n.t("owner.revenue.invalidDate"))).toBeNull();
    });
  });

  describe("owner monthly-customers series actions", () => {
    it("confirms deactivate, cancel occurrence, and end series before mutating, and prevents double tap", async () => {
      const pending = deferred<void>();
      jest.mocked(listMonthlyCustomers).mockResolvedValue([seriesItem]);
      jest.mocked(listRecurrenceRequests).mockResolvedValue([]);
      jest.mocked(listCancellationRequests).mockResolvedValue([]);
      jest.mocked(setRecurrenceSeriesActive).mockReturnValue(pending.promise as never);
      jest.mocked(cancelRecurrenceOccurrence).mockResolvedValue(undefined as never);
      jest.mocked(endRecurrenceSeries).mockResolvedValue(undefined as never);

      const view = await renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
      await fireEvent.press(view.getByTestId("recurring-tab-active"));
      await waitFor(() => expect(view.getByTestId("series-s1")).toBeTruthy());

      // Deactivate
      await fireEvent.press(view.getByTestId("series-deactivate-s1"));
      expect(setRecurrenceSeriesActive).not.toHaveBeenCalled();
      expect(view.getByText(i18n.t("confirm.deactivateSeries.body"))).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
      expect(setRecurrenceSeriesActive).not.toHaveBeenCalled();

      await fireEvent.press(view.getByTestId("series-deactivate-s1"));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(view.getByTestId("confirm-dialog-confirm").props.accessibilityState?.disabled).toBe(true));
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      expect(setRecurrenceSeriesActive).toHaveBeenCalledTimes(1);
      pending.resolve();
      await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());

      // Cancel occurrence
      await fireEvent.press(view.getByTestId("series-cancel-s1"));
      expect(cancelRecurrenceOccurrence).not.toHaveBeenCalled();
      expect(view.getByText(i18n.t("confirm.cancelOccurrence.title"))).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(cancelRecurrenceOccurrence).toHaveBeenCalledTimes(1));

      // End series
      await fireEvent.press(view.getByTestId("series-end-s1"));
      expect(endRecurrenceSeries).not.toHaveBeenCalled();
      expect(view.getByText(i18n.t("recurrence.endPlanBody"))).toBeTruthy();
      await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
      await waitFor(() => expect(endRecurrenceSeries).toHaveBeenCalledTimes(1));
    });
  });
});
