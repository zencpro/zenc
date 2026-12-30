import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerMonthlyCustomersScreen from "../../app/(owner)/monthly-customers";
import OwnerPayoutsScreen from "../../app/(owner)/payouts";
import OwnerRevenueScreen from "../../app/(owner)/revenue";
import ProfessionalEarningsScreen from "../../app/(professional)/earnings";
import ProfessionalCompensationScreen from "../../app/(professional)/my-profile/compensation";
import ProfessionalRecurrenceScreen from "../../app/(professional)/my-profile/recurrence";
import { saveExportFile } from "../../src/features/account/export-file";
import { listMonthlyCustomers } from "../../src/features/customers/monthly-api";
import { listNotifications } from "../../src/features/notifications/inbox-api";
import NotificationsScreen from "../../src/features/notifications/NotificationsScreen";
import { getShopReport } from "../../src/features/owner-reports/api";
import { listRentPayments } from "../../src/features/owner-reports/rent";
import { getMyPayoutSummary, getPayoutOverview, listProfessionalPayouts } from "../../src/features/payouts/api";
import { getMyProfessionalProfile } from "../../src/features/professionals/api";
import { listMyRecurrenceSeries } from "../../src/features/recurrence/api";
import { listCancellationRequests, listRecurrenceRequests } from "../../src/features/recurrence/requests-api";
import { getMyProfessionalReport } from "../../src/features/reports/api";
import i18n from "../../src/i18n";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({}), useRouter: () => ({ push: jest.fn(), setParams: jest.fn() }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "shop-1" } }) }));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false, refetch: jest.fn() }) }));
jest.mock("../../src/features/customers/api", () => ({ listOwnerCustomers: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/customers/monthly-api", () => ({ listMonthlyCustomers: jest.fn() }));
jest.mock("../../src/features/services/api", () => ({
  listOwnerProfessionalServices: jest.fn().mockResolvedValue([]),
  listOwnerServices: jest.fn().mockResolvedValue([]),
}));
jest.mock("../../src/features/professionals/api", () => ({
  getMyProfessionalProfile: jest.fn(),
  listOwnerProfessionals: jest.fn().mockResolvedValue([]),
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
  listCancellationRequests: jest.fn(),
  listRecurrenceRequests: jest.fn(),
}));
jest.mock("../../src/features/payouts/api", () => ({
  deleteProfessionalPayout: jest.fn(),
  getMyPayoutSummary: jest.fn(),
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
jest.mock("../../src/features/reports/api", () => ({ getMyProfessionalReport: jest.fn() }));
jest.mock("../../src/features/account/export-file", () => ({ saveExportFile: jest.fn() }));
jest.mock("../../src/features/notifications/inbox-api", () => ({
  deleteNotifications: jest.fn(),
  listNotifications: jest.fn(),
  markRead: jest.fn(),
}));

const today = formatInstantInShopTime(new Date()).localDate;
const baseReport = {
  days: [{ cancelled: 0, completed: 1, date: today, grossCents: 10_000, noShow: 0, planCents: 0, planCompleted: 0, singleCents: 10_000, singleCompleted: 1, upcoming: 0 }],
  packages: { count: 0, items: [], paidCents: 0 },
  professionals: [{ compensationType: "commission" as const, completed: 1, grossCents: 10_000, name: "Ana", packageShareCents: 0, professionalId: "p1", professionalShareCents: 4000, rentEstimateCents: 0, rentPaidCents: 0, salaryPaidCents: 0 }],
  services: [],
};

function renderWithQuery(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, node));
}

describe("Part E ErrorRetry, EmptyState and Toast", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.clearAllMocks());

  it("monthly-customers shows ErrorRetry on load error and EmptyState on empty Active tab", async () => {
    jest.mocked(listMonthlyCustomers).mockRejectedValueOnce(new Error("boom")).mockResolvedValue([]);
    jest.mocked(listRecurrenceRequests).mockResolvedValue([]);
    jest.mocked(listCancellationRequests).mockResolvedValue([]);

    const view = await renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
    await waitFor(() => expect(view.getByTestId("recurring-retry")).toBeTruthy());

    await fireEvent.press(view.getByText(i18n.t("common.tryAgain")));
    await fireEvent.press(view.getByTestId("recurring-tab-active"));
    await waitFor(() => expect(view.getByText(i18n.t("owner.recurring.emptyActive"))).toBeTruthy());
  });

  it("my-profile/recurrence surfaces errors for requests, cancellations, and plans, and hides empty state when plans exist", async () => {
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ avatarUrl: null, bio: null, compensation: { commissionPercent: 40, type: "commission" }, id: "p1", name: "Ana", shopId: "shop-1" });
    jest.mocked(listRecurrenceRequests).mockResolvedValue([]);
    jest.mocked(listCancellationRequests).mockRejectedValue(new Error("cancel fail"));
    jest.mocked(listMyRecurrenceSeries).mockResolvedValue([{ active: true, cancelRequested: false, customerId: "c1", customerName: "Bob", customerPhone: null, endedAt: null, id: "s1", intervalWeeks: 1, localStartDate: today, localStartTime: "09:00", professionalServiceId: "ps1", serviceName: "Cut", specialPriceCents: null }]);

    const view = await renderWithQuery(React.createElement(ProfessionalRecurrenceScreen));
    await waitFor(() => expect(view.getByTestId("my-series-s1")).toBeTruthy());
    expect(view.queryByText(i18n.t("recurrence.noRequests"))).toBeNull();
    expect(view.getAllByText(i18n.t("common.tryAgain")).length).toBeGreaterThanOrEqual(1);
  });

  it("payouts shows ErrorRetry for overview and history errors and EmptyState for empty overview", async () => {
    jest.mocked(getPayoutOverview).mockRejectedValueOnce(new Error("ov fail")).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockRejectedValueOnce(new Error("hist fail")).mockResolvedValue([]);

    const view = await renderWithQuery(React.createElement(OwnerPayoutsScreen));
    await waitFor(() => expect(view.getByTestId("payouts-retry")).toBeTruthy());
    await waitFor(() => expect(view.getByTestId("payouts-history-retry")).toBeTruthy());

    await fireEvent.press(view.getAllByText(i18n.t("common.tryAgain"))[0]);
    await waitFor(() => expect(view.getByText(i18n.t("payouts.empty"))).toBeTruthy());
    await fireEvent.press(view.getAllByText(i18n.t("common.tryAgain"))[0]);
    await waitFor(() => expect(view.getByText(i18n.t("payouts.historyEmpty"))).toBeTruthy());
  });

  it("compensation shows ErrorRetry when profile fails", async () => {
    jest.mocked(getMyProfessionalProfile).mockRejectedValueOnce(new Error("fail")).mockResolvedValue({ avatarUrl: null, bio: null, compensation: { commissionPercent: 40, type: "commission" }, id: "p1", name: "Ana", shopId: "shop-1" });
    jest.mocked(getMyPayoutSummary).mockResolvedValue({ balanceCents: 0, config: { day1: 5, day2: null, schedule: "monthly" }, nextDueDate: null, pastUnmarkedCount: 0, payouts: [], trackingStart: today });

    const view = await renderWithQuery(React.createElement(ProfessionalCompensationScreen));
    await waitFor(() => expect(view.getByText(i18n.t("common.tryAgain"))).toBeTruthy());
    await fireEvent.press(view.getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(view.getByTestId("professional-compensation")).toBeTruthy());
  });

  it("revenue shows ErrorRetry for current report failure", async () => {
    jest.mocked(getShopReport).mockRejectedValueOnce(new Error("rep fail")).mockResolvedValue(baseReport);
    jest.mocked(listRentPayments).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockResolvedValue([]);
    jest.mocked(getPayoutOverview).mockResolvedValue([]);

    const view = await renderWithQuery(React.createElement(OwnerRevenueScreen));
    await waitFor(() => expect(view.getByTestId("revenue-retry")).toBeTruthy());
    await fireEvent.press(view.getAllByText(i18n.t("common.tryAgain"))[0]);
    await waitFor(() => expect(view.getByTestId("stat-revenue")).toBeTruthy());
  });

  it("revenue keeps loaded numbers when non-blocking queries fail and shows inline retry", async () => {
    jest.mocked(getShopReport).mockImplementation(async (_sb, _start, end) => {
      if (end === today) return baseReport;
      throw new Error("prev fail");
    });
    jest.mocked(listRentPayments).mockRejectedValue(new Error("rent fail"));
    jest.mocked(listProfessionalPayouts).mockRejectedValue(new Error("payouts fail"));
    jest.mocked(getPayoutOverview).mockRejectedValue(new Error("overview fail"));

    const view = await renderWithQuery(React.createElement(OwnerRevenueScreen));
    await waitFor(() => expect(view.getByTestId("stat-revenue")).toHaveTextContent(/R\$\s100,00/));
    await waitFor(() => expect(view.getByTestId("revenue-payments-retry")).toBeTruthy());
    expect(view.getByTestId("professional-row-p1")).toBeTruthy();
    expect(view.getAllByText(i18n.t("common.tryAgain")).length).toBeGreaterThanOrEqual(2);
  });

  it("earnings shows ErrorRetry on report error and Toast on CSV export error", async () => {
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ avatarUrl: null, bio: null, compensation: { commissionPercent: 40, type: "commission" }, id: "p1", name: "Ana", shopId: "shop-1" });
    jest.mocked(getMyProfessionalReport).mockRejectedValueOnce(new Error("earn fail")).mockResolvedValue({ days: [{ cancelled: 0, completed: 1, date: today, earningsCents: 1000, noShow: 0, upcoming: 0 }], salaryCents: 0, services: [] });
    jest.mocked(saveExportFile).mockRejectedValueOnce(new Error("export fail"));

    const view = await renderWithQuery(React.createElement(ProfessionalEarningsScreen));
    await waitFor(() => expect(view.getByTestId("earnings-retry")).toBeTruthy());

    await fireEvent.press(view.getAllByText(i18n.t("common.tryAgain"))[0]);
    await waitFor(() => expect(view.getByTestId("report-export")).toBeTruthy());

    await fireEvent.press(view.getByTestId("report-export"));
    await waitFor(() => expect(view.getByTestId("earnings-export-toast")).toHaveTextContent(i18n.t("csv.exportError")));
  });

  it("NotificationsScreen shows ErrorRetry on load error", async () => {
    jest.mocked(listNotifications).mockRejectedValueOnce(new Error("notif fail")).mockResolvedValue([]);

    const view = await renderWithQuery(React.createElement(NotificationsScreen));
    await waitFor(() => expect(view.getByTestId("notifications-retry")).toBeTruthy());

    await fireEvent.press(view.getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(view.getByText(i18n.t("notifications.empty"))).toBeTruthy());
  });
});
