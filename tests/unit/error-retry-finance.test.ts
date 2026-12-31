import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor, within } from "@testing-library/react-native";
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
import { useOwnerShopId } from "../../src/features/shops/use-owner-shop-id";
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
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: jest.fn() }));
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
  countUnread: jest.fn().mockResolvedValue(0),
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

function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

describe("Part E ErrorRetry, EmptyState and Toast", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useOwnerShopId).mockReturnValue({ data: "shop-1", error: null, isLoading: false, refetch: jest.fn() } as never);
  });

  it("monthly-customers uses loadFailed.* per section when one fails, shows one card for several, and shows emptyActive", async () => {
    const shopRefetch = jest.fn();
    jest.mocked(useOwnerShopId).mockReturnValue({ data: "shop-1", error: new Error("shop fail"), isLoading: false, refetch: shopRefetch } as never);
    jest.mocked(listMonthlyCustomers).mockResolvedValue([]);
    jest.mocked(listRecurrenceRequests).mockResolvedValue([]);
    jest.mocked(listCancellationRequests).mockResolvedValue([]);

    const shopView = await renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
    await waitFor(() => expect(shopView.getByTestId("recurring-retry")).toBeTruthy());
    expect(within(shopView.getByTestId("recurring-retry")).getByText(i18n.t("owner.recurring.loadError"))).toBeTruthy();
    await fireEvent.press(within(shopView.getByTestId("recurring-retry")).getByText(i18n.t("common.tryAgain")));
    expect(shopRefetch).toHaveBeenCalledTimes(1);
    await shopView.unmount();

    jest.mocked(useOwnerShopId).mockReturnValue({ data: "shop-1", error: null, isLoading: false, refetch: shopRefetch } as never);
    jest.mocked(listMonthlyCustomers).mockClear();
    jest.mocked(listRecurrenceRequests).mockClear();
    jest.mocked(listCancellationRequests).mockClear();
    jest.mocked(listMonthlyCustomers).mockRejectedValueOnce(new Error("boom")).mockResolvedValue([]);
    const dataView = await renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
    await waitFor(() => expect(dataView.getByTestId("recurring-retry")).toBeTruthy());
    expect(within(dataView.getByTestId("recurring-retry")).getByText(i18n.t("owner.recurring.loadError"))).toBeTruthy();
    await fireEvent.press(within(dataView.getByTestId("recurring-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(listMonthlyCustomers).toHaveBeenCalledTimes(2));
    expect(listRecurrenceRequests).toHaveBeenCalledTimes(1);
    expect(listCancellationRequests).toHaveBeenCalledTimes(1);
    await dataView.unmount();

    jest.mocked(listMonthlyCustomers).mockClear();
    jest.mocked(listRecurrenceRequests).mockClear();
    jest.mocked(listCancellationRequests).mockClear();
    jest.mocked(listRecurrenceRequests).mockRejectedValueOnce(new Error("req fail")).mockResolvedValue([]);
    const reqView = await renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
    await waitFor(() => expect(reqView.getByTestId("recurring-requests-retry")).toBeTruthy());
    expect(within(reqView.getByTestId("recurring-requests-retry")).getByText(i18n.t("loadFailed.planRequests"))).toBeTruthy();
    await fireEvent.press(within(reqView.getByTestId("recurring-requests-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(listRecurrenceRequests).toHaveBeenCalledTimes(2));
    expect(listMonthlyCustomers).toHaveBeenCalledTimes(1);
    expect(listCancellationRequests).toHaveBeenCalledTimes(1);
    await reqView.unmount();

    jest.mocked(listMonthlyCustomers).mockClear();
    jest.mocked(listRecurrenceRequests).mockClear();
    jest.mocked(listCancellationRequests).mockClear();
    jest.mocked(listCancellationRequests).mockRejectedValueOnce(new Error("can fail")).mockResolvedValue([]);
    const canView = await renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
    await waitFor(() => expect(canView.getByTestId("recurring-cancellations-retry")).toBeTruthy());
    expect(within(canView.getByTestId("recurring-cancellations-retry")).getByText(i18n.t("loadFailed.planCancellations"))).toBeTruthy();
    await fireEvent.press(within(canView.getByTestId("recurring-cancellations-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(listCancellationRequests).toHaveBeenCalledTimes(2));
    expect(listMonthlyCustomers).toHaveBeenCalledTimes(1);
    expect(listRecurrenceRequests).toHaveBeenCalledTimes(1);
    await canView.unmount();

    jest.mocked(listMonthlyCustomers).mockClear();
    jest.mocked(listRecurrenceRequests).mockClear();
    jest.mocked(listCancellationRequests).mockClear();
    jest.mocked(listMonthlyCustomers).mockRejectedValueOnce(new Error("boom")).mockResolvedValue([]);
    jest.mocked(listRecurrenceRequests).mockRejectedValueOnce(new Error("req fail")).mockResolvedValue([]);
    jest.mocked(listCancellationRequests).mockRejectedValueOnce(new Error("can fail")).mockResolvedValue([]);
    const allView = await renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
    await waitFor(() => expect(allView.getAllByTestId(/-retry$/)).toHaveLength(1));
    await waitFor(() => expect(allView.getByText(i18n.t("loadFailed.several"))).toBeTruthy());
    // No title is left with nothing under it.
    expect(allView.queryByText(i18n.t("recurrence.cancellationTitle"))).toBeNull();
    await fireEvent.press(within(allView.getByTestId(/-retry$/)).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(listMonthlyCustomers).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(listRecurrenceRequests).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(listCancellationRequests).toHaveBeenCalledTimes(2));

    await fireEvent.press(allView.getByTestId("recurring-tab-active"));
    await waitFor(() => expect(allView.getByText(i18n.t("owner.recurring.emptyActive"))).toBeTruthy());
    expect(allView.getByTestId("recurring-tab-requests").props.accessibilityLabel).toBe(i18n.t("recurrence.requestsTab"));
    await allView.unmount();

    jest.mocked(listRecurrenceRequests).mockResolvedValueOnce([{ customerName: "Ana", customerPhone: null, id: "rq1", normalCents: 4500, professionalId: "p1", professionalName: "Bia", recurrenceCents: 4000, serviceName: "Cut", startDate: "2026-10-22", startTime: "14:00", weeks: 1 }]);
    jest.mocked(listCancellationRequests).mockResolvedValueOnce([{ customerName: "Lia", customerPhone: null, professionalName: "Bia", requestedAt: "2026-10-20T10:00:00Z", seriesId: "s2", serviceName: "Cut", weeks: 1 }]);
    const countView = await renderWithQuery(React.createElement(OwnerMonthlyCustomersScreen));
    await waitFor(() => expect(countView.getByTestId("recurring-tab-requests").props.accessibilityLabel).toBe(i18n.t("recurrence.requestsTabCount", { count: 2 })));
  });

  it("my-profile/recurrence surfaces loadFailed.* errors per section, retries only that query, and waits for cancellations before showing empty state", async () => {
    const cancellationsDeferred = deferred<never[]>();
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ avatarUrl: null, bio: null, compensation: { commissionPercent: 40, type: "commission" }, id: "p1", name: "Ana", shopId: "shop-1" });
    jest.mocked(listRecurrenceRequests).mockResolvedValue([]);
    jest.mocked(listCancellationRequests).mockReturnValueOnce(cancellationsDeferred.promise).mockResolvedValue([]);
    jest.mocked(listMyRecurrenceSeries).mockRejectedValueOnce(new Error("plans fail")).mockResolvedValue([]);

    const view = await renderWithQuery(React.createElement(ProfessionalRecurrenceScreen));
    await waitFor(() => expect(listMyRecurrenceSeries).toHaveBeenCalledTimes(1));
    expect(view.queryByText(i18n.t("recurrence.noRequests"))).toBeNull();
    await fireEvent.press(view.getByTestId("recurring-tab-active"));
    await waitFor(() => expect(view.getByTestId("recurrence-plans-retry")).toBeTruthy());
    expect(within(view.getByTestId("recurrence-plans-retry")).getByText(i18n.t("loadFailed.plans"))).toBeTruthy();

    // Even after plans retry succeeds, empty state waits for cancellations to load.
    await fireEvent.press(within(view.getByTestId("recurrence-plans-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(listMyRecurrenceSeries).toHaveBeenCalledTimes(2));
    expect(listRecurrenceRequests).toHaveBeenCalledTimes(1);
    await fireEvent.press(view.getByTestId("recurring-tab-requests"));
    expect(view.queryByText(i18n.t("recurrence.noRequests"))).toBeNull();

    cancellationsDeferred.resolve([]);
    await waitFor(() => expect(view.getByText(i18n.t("recurrence.noRequests"))).toBeTruthy());
  });

  it("payouts uses loadFailed.* per section when one fails, shows one card for both, and hides empty messages while loading or on error", async () => {
    jest.mocked(getPayoutOverview).mockRejectedValueOnce(new Error("ov fail")).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockResolvedValue([]);
    const overviewView = await renderWithQuery(React.createElement(OwnerPayoutsScreen));
    await waitFor(() => expect(overviewView.getByTestId("payouts-retry")).toBeTruthy());
    expect(within(overviewView.getByTestId("payouts-retry")).getByText(i18n.t("loadFailed.payouts"))).toBeTruthy();
    expect(overviewView.queryByText(i18n.t("payouts.empty"))).toBeNull();
    await fireEvent.press(within(overviewView.getByTestId("payouts-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(overviewView.getByText(i18n.t("payouts.empty"))).toBeTruthy());
    expect(getPayoutOverview).toHaveBeenCalledTimes(2);
    expect(listProfessionalPayouts).toHaveBeenCalledTimes(1);
    await overviewView.unmount();

    jest.mocked(getPayoutOverview).mockClear();
    jest.mocked(listProfessionalPayouts).mockClear();
    jest.mocked(getPayoutOverview).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockRejectedValueOnce(new Error("hist fail")).mockResolvedValue([]);
    const historyView = await renderWithQuery(React.createElement(OwnerPayoutsScreen));
    await waitFor(() => expect(historyView.getByTestId("payouts-history-retry")).toBeTruthy());
    expect(within(historyView.getByTestId("payouts-history-retry")).getByText(i18n.t("loadFailed.payoutHistory"))).toBeTruthy();
    expect(historyView.queryByText(i18n.t("payouts.historyEmpty"))).toBeNull();
    await fireEvent.press(within(historyView.getByTestId("payouts-history-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(historyView.getByText(i18n.t("payouts.historyEmpty"))).toBeTruthy());
    expect(listProfessionalPayouts).toHaveBeenCalledTimes(2);
    expect(getPayoutOverview).toHaveBeenCalledTimes(1);
    await historyView.unmount();

    jest.mocked(getPayoutOverview).mockClear();
    jest.mocked(listProfessionalPayouts).mockClear();
    jest.mocked(getPayoutOverview).mockRejectedValueOnce(new Error("ov fail")).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockRejectedValueOnce(new Error("hist fail")).mockResolvedValue([]);
    const bothView = await renderWithQuery(React.createElement(OwnerPayoutsScreen));
    await waitFor(() => expect(bothView.getAllByTestId(/-retry$/)).toHaveLength(1));
    await waitFor(() => expect(bothView.getByText(i18n.t("loadFailed.several"))).toBeTruthy());
    expect(bothView.queryByText(i18n.t("payouts.history"))).toBeNull();
    expect(bothView.queryByText(i18n.t("payouts.empty"))).toBeNull();
    expect(bothView.queryByText(i18n.t("payouts.historyEmpty"))).toBeNull();
    await fireEvent.press(within(bothView.getByTestId(/-retry$/)).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(bothView.getByText(i18n.t("payouts.empty"))).toBeTruthy());
    await waitFor(() => expect(bothView.getByText(i18n.t("payouts.historyEmpty"))).toBeTruthy());
    expect(getPayoutOverview).toHaveBeenCalledTimes(2);
    expect(listProfessionalPayouts).toHaveBeenCalledTimes(2);
  });

  it("compensation shows ErrorRetry with compensation-retry when profile fails", async () => {
    jest.mocked(getMyProfessionalProfile).mockRejectedValueOnce(new Error("fail")).mockResolvedValue({ avatarUrl: null, bio: null, compensation: { commissionPercent: 40, type: "commission" }, id: "p1", name: "Ana", shopId: "shop-1" });
    jest.mocked(getMyPayoutSummary).mockResolvedValue({ balanceCents: 0, config: { day1: 5, day2: null, schedule: "monthly" }, nextDueDate: null, pastUnmarkedCount: 0, payouts: [], trackingStart: today });

    const view = await renderWithQuery(React.createElement(ProfessionalCompensationScreen));
    await waitFor(() => expect(view.getByTestId("compensation-retry")).toBeTruthy());
    await fireEvent.press(within(view.getByTestId("compensation-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(view.getByTestId("professional-compensation")).toBeTruthy());
  });

  it("revenue shows ErrorRetry for current report failure", async () => {
    jest.mocked(getShopReport).mockRejectedValueOnce(new Error("rep fail")).mockResolvedValue(baseReport);
    jest.mocked(listRentPayments).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockResolvedValue([]);
    jest.mocked(getPayoutOverview).mockResolvedValue([]);

    const view = await renderWithQuery(React.createElement(OwnerRevenueScreen));
    await waitFor(() => expect(view.getByTestId("revenue-retry")).toBeTruthy());
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    expect(view.getByTestId("notification-bell")).toBeTruthy();
    await fireEvent.press(within(view.getByTestId("revenue-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(view.getByTestId("stat-revenue")).toBeTruthy());
  });

  it("revenue keeps loaded numbers when non-blocking queries fail, hides noPrevious and R$ 0,00 payouts, keeps chair-rental paidOut line, and shows one card for several failures", async () => {
    const chairReport = {
      ...baseReport,
      professionals: [
        baseReport.professionals[0],
        { compensationType: "chair_rental" as const, completed: 1, grossCents: 5000, name: "Bruno", packageShareCents: 0, professionalId: "b1", professionalShareCents: 5000, rentEstimateCents: 7000, rentPaidCents: 0, salaryPaidCents: 0 },
      ],
    };
    const payoutRow = { amountCents: 2000, id: "po1", note: null, paidOn: today, professionalId: "b1", professionalName: "Bruno" };

    // Previous period fails alone: hides "Sem dados anteriores" and retries only previous.
    let failPrev = true;
    jest.mocked(getShopReport).mockImplementation(async (_sb, _start, end) => {
      if (end === today) return chairReport;
      if (failPrev) throw new Error("prev fail");
      return baseReport;
    });
    jest.mocked(listRentPayments).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockResolvedValue([payoutRow]);
    jest.mocked(getPayoutOverview).mockResolvedValue([]);
    const prevView = await renderWithQuery(React.createElement(OwnerRevenueScreen));
    await waitFor(() => expect(prevView.getByTestId("stat-revenue")).toHaveTextContent(/R\$\s100,00/));
    await waitFor(() => expect(prevView.getByTestId("revenue-previous-retry")).toBeTruthy());
    expect(within(prevView.getByTestId("revenue-previous-retry")).getByText(i18n.t("loadFailed.previousPeriod"))).toBeTruthy();
    expect(prevView.queryByText(new RegExp(i18n.t("professional.reports.noPrevious")))).toBeNull();
    failPrev = false;
    await fireEvent.press(within(prevView.getByTestId("revenue-previous-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(prevView.queryByTestId("revenue-previous-retry")).toBeNull());
    expect(listRentPayments).toHaveBeenCalledTimes(1);
    expect(listProfessionalPayouts).toHaveBeenCalledTimes(1);
    expect(getPayoutOverview).toHaveBeenCalledTimes(1);
    await prevView.unmount();

    // Payouts fails alone: never shows R$ 0,00 payouts line, retries only listProfessionalPayouts.
    jest.mocked(listRentPayments).mockClear();
    jest.mocked(listProfessionalPayouts).mockClear();
    jest.mocked(getPayoutOverview).mockClear();
    jest.mocked(getShopReport).mockResolvedValue(chairReport);
    jest.mocked(listRentPayments).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockRejectedValueOnce(new Error("payouts fail")).mockResolvedValue([payoutRow]);
    jest.mocked(getPayoutOverview).mockResolvedValue([]);
    const payoutsView = await renderWithQuery(React.createElement(OwnerRevenueScreen));
    await waitFor(() => expect(payoutsView.getByTestId("stat-revenue")).toHaveTextContent(/R\$\s100,00/));
    await waitFor(() => expect(payoutsView.getByTestId("revenue-payouts-retry")).toBeTruthy());
    expect(within(payoutsView.getByTestId("revenue-payouts-retry")).getByText(i18n.t("loadFailed.payoutHistory"))).toBeTruthy();
    expect(payoutsView.queryByTestId("revenue-payouts-paid-p1")).toBeNull();
    expect(payoutsView.queryByTestId("revenue-payouts-paid-b1")).toBeNull();
    await fireEvent.press(within(payoutsView.getByTestId("revenue-payouts-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(payoutsView.getByTestId("revenue-payouts-paid-b1")).toHaveTextContent(/R\$\s20,00/));
    expect(listRentPayments).toHaveBeenCalledTimes(1);
    expect(getPayoutOverview).toHaveBeenCalledTimes(1);
    await payoutsView.unmount();

    // Payout overview fails alone: keeps chair-rental paidOut line visible, retries only overview.
    jest.mocked(listRentPayments).mockClear();
    jest.mocked(listProfessionalPayouts).mockClear();
    jest.mocked(getPayoutOverview).mockClear();
    jest.mocked(listProfessionalPayouts).mockResolvedValue([payoutRow]);
    jest.mocked(getPayoutOverview).mockRejectedValueOnce(new Error("overview fail")).mockResolvedValue([]);
    const overviewView = await renderWithQuery(React.createElement(OwnerRevenueScreen));
    await waitFor(() => expect(overviewView.getByTestId("revenue-payout-overview-retry")).toBeTruthy());
    expect(within(overviewView.getByTestId("revenue-payout-overview-retry")).getByText(i18n.t("loadFailed.payouts"))).toBeTruthy();
    expect(overviewView.getByTestId("revenue-payouts-paid-b1")).toHaveTextContent(/R\$\s20,00/);
    await fireEvent.press(within(overviewView.getByTestId("revenue-payout-overview-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(overviewView.queryByTestId("revenue-payout-overview-retry")).toBeNull());
    expect(getPayoutOverview).toHaveBeenCalledTimes(2);
    expect(listRentPayments).toHaveBeenCalledTimes(1);
    expect(listProfessionalPayouts).toHaveBeenCalledTimes(1);
    await overviewView.unmount();

    // Rent payments fails alone: own card, retries only rent payments.
    jest.mocked(listRentPayments).mockClear();
    jest.mocked(listProfessionalPayouts).mockClear();
    jest.mocked(getPayoutOverview).mockClear();
    jest.mocked(listRentPayments).mockRejectedValueOnce(new Error("rent fail")).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockResolvedValue([payoutRow]);
    jest.mocked(getPayoutOverview).mockResolvedValue([]);
    const paymentsView = await renderWithQuery(React.createElement(OwnerRevenueScreen));
    await waitFor(() => expect(paymentsView.getByTestId("revenue-payments-retry")).toBeTruthy());
    expect(within(paymentsView.getByTestId("revenue-payments-retry")).getByText(i18n.t("loadFailed.rentPayments"))).toBeTruthy();
    await fireEvent.press(within(paymentsView.getByTestId("revenue-payments-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(listRentPayments).toHaveBeenCalledTimes(2));
    expect(listProfessionalPayouts).toHaveBeenCalledTimes(1);
    expect(getPayoutOverview).toHaveBeenCalledTimes(1);
    await paymentsView.unmount();

    // All four non-blocking queries fail together: keeps loaded numbers, hides noPrevious and R$ 0,00 payouts,
    // shows one card with loadFailed.several, and one tap retries all four (keeping chair-rental paidOut when overview stays failed).
    jest.mocked(getShopReport).mockClear();
    jest.mocked(listRentPayments).mockClear();
    jest.mocked(listProfessionalPayouts).mockClear();
    jest.mocked(getPayoutOverview).mockClear();
    let prevAttempts = 0;
    jest.mocked(getShopReport).mockImplementation(async (_sb, _start, end) => {
      if (end === today) return chairReport;
      prevAttempts += 1;
      if (prevAttempts === 1) throw new Error("prev fail");
      return baseReport;
    });
    jest.mocked(listRentPayments).mockRejectedValueOnce(new Error("rent fail")).mockResolvedValue([]);
    jest.mocked(listProfessionalPayouts).mockRejectedValueOnce(new Error("payouts fail")).mockResolvedValue([payoutRow]);
    jest.mocked(getPayoutOverview).mockRejectedValue(new Error("overview fail"));

    const allView = await renderWithQuery(React.createElement(OwnerRevenueScreen));
    await waitFor(() => expect(allView.getByTestId("stat-revenue")).toHaveTextContent(/R\$\s100,00/));
    await waitFor(() => expect(allView.getAllByTestId(/-retry$/)).toHaveLength(1));
    await waitFor(() => expect(allView.getByText(i18n.t("loadFailed.several"))).toBeTruthy());
    expect(allView.queryByText(i18n.t("owner.revenue.paymentsTitle"))).toBeNull();
    expect(allView.queryByText(new RegExp(i18n.t("professional.reports.noPrevious")))).toBeNull();
    expect(allView.queryByTestId("revenue-payouts-paid-p1")).toBeNull();
    expect(allView.queryByTestId("revenue-payouts-paid-b1")).toBeNull();

    await fireEvent.press(within(allView.getByTestId(/-retry$/)).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(allView.getByTestId("revenue-payouts-paid-b1")).toHaveTextContent(/R\$\s20,00/));
    await waitFor(() => expect(prevAttempts).toBe(2));
    await waitFor(() => expect(listRentPayments).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(listProfessionalPayouts).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(getPayoutOverview).toHaveBeenCalledTimes(2));
  });

  it("earnings shows ErrorRetry on report error and Toast on CSV export error", async () => {
    jest.mocked(getMyProfessionalProfile).mockResolvedValue({ avatarUrl: null, bio: null, compensation: { commissionPercent: 40, type: "commission" }, id: "p1", name: "Ana", shopId: "shop-1" });
    jest.mocked(getMyProfessionalReport).mockRejectedValueOnce(new Error("earn fail")).mockResolvedValue({ days: [{ cancelled: 0, completed: 1, date: today, earningsCents: 1000, noShow: 0, upcoming: 0 }], salaryCents: 0, services: [] });
    jest.mocked(saveExportFile).mockRejectedValueOnce(new Error("export fail"));

    const view = await renderWithQuery(React.createElement(ProfessionalEarningsScreen));
    await waitFor(() => expect(view.getByTestId("earnings-retry")).toBeTruthy());

    await fireEvent.press(within(view.getByTestId("earnings-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(view.getByTestId("report-export")).toBeTruthy());

    await fireEvent.press(view.getByTestId("report-export"));
    await waitFor(() => expect(view.getByTestId("earnings-export-toast")).toHaveTextContent(i18n.t("csv.exportError")));
  });

  it("NotificationsScreen shows ErrorRetry on load error and hides empty state on error", async () => {
    jest.mocked(listNotifications).mockRejectedValueOnce(new Error("notif fail")).mockResolvedValue([]);

    const view = await renderWithQuery(React.createElement(NotificationsScreen));
    await waitFor(() => expect(view.getByTestId("notifications-retry")).toBeTruthy());
    expect(view.queryByText(i18n.t("notifications.empty"))).toBeNull();

    await fireEvent.press(within(view.getByTestId("notifications-retry")).getByText(i18n.t("common.tryAgain")));
    await waitFor(() => expect(view.getByText(i18n.t("notifications.empty"))).toBeTruthy());
  });
});
