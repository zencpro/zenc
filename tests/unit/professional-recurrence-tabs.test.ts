import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";

import ProfessionalRecurrenceScreen from "../../app/(professional)/my-profile/recurrence";
import { getMyProfessionalProfile } from "../../src/features/professionals/api";
import { listMyRecurrenceSeries } from "../../src/features/recurrence/api";
import { listCancellationRequests, listRecurrenceRequests } from "../../src/features/recurrence/requests-api";
import i18n from "../../src/i18n";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockSetParams = jest.fn();
let mockParams: { created?: string } = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ push: mockPush, setParams: mockSetParams }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "professional", userId: "u1" }, supabase: {} }) }));
jest.mock("../../src/features/professionals/api", () => ({ getMyProfessionalProfile: jest.fn() }));
jest.mock("../../src/features/recurrence/api", () => ({
  endRecurrenceSeries: jest.fn(),
  listMyRecurrenceSeries: jest.fn(),
}));
jest.mock("../../src/features/recurrence/requests-api", () => ({
  decideRecurrenceRequest: jest.fn(),
  decideSeriesCancellation: jest.fn(),
  listCancellationRequests: jest.fn(),
  listRecurrenceRequests: jest.fn(),
}));

const today = formatInstantInShopTime(new Date()).localDate;
const profile = { avatarUrl: null, bio: null, compensation: { commissionPercent: 40, type: "commission" as const }, id: "p1", name: "Ana", shopId: "shop-1" };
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
  customerName: "Marina",
  customerPhone: null,
  professionalName: "Ana",
  requestedAt: "2026-10-20T10:00:00Z",
  seriesId: "s2",
  serviceName: "Corte",
  weeks: 1,
};
const activePlan = {
  active: true,
  cancelRequested: false,
  customerId: "c1",
  customerName: "Bob",
  customerPhone: null,
  endedAt: null,
  id: "s1",
  intervalWeeks: 1,
  localStartDate: today,
  localStartTime: "09:00",
  professionalServiceId: "ps1",
  serviceName: "Cut",
  specialPriceCents: null,
};

function renderScreen() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(ProfessionalRecurrenceScreen)));
}

describe("professional recurrence tabs", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    jest.mocked(getMyProfessionalProfile).mockResolvedValue(profile);
    jest.mocked(listRecurrenceRequests).mockResolvedValue([]);
    jest.mocked(listCancellationRequests).mockResolvedValue([]);
    jest.mocked(listMyRecurrenceSeries).mockResolvedValue([]);
  });

  it("defaults to requests tab, shows requests and cancellations, and hides active plans and manual button", async () => {
    jest.mocked(listRecurrenceRequests).mockResolvedValue([requestItem]);
    jest.mocked(listCancellationRequests).mockResolvedValue([cancellationItem]);
    jest.mocked(listMyRecurrenceSeries).mockResolvedValue([activePlan]);

    const view = await renderScreen();
    await waitFor(() => expect(view.getByTestId("request-reject-rq1")).toBeTruthy());
    expect(view.getByTestId("recurring-tab-requests").props.className).toContain("bg-ink");
    expect(view.getByTestId("recurring-tab-active").props.className).toContain("bg-transparent");
    expect(view.getByTestId("recurring-tab-requests").props.accessibilityLabel).toBe(i18n.t("recurrence.requestsTabCount", { count: 2 }));
    expect(view.getByTestId("recurring-tab-active").props.accessibilityLabel).toBe(i18n.t("recurrence.activeTab"));

    expect(view.getByTestId("cancellation-accept-s2")).toBeTruthy();
    expect(view.queryByTestId("my-series-s1")).toBeNull();
    expect(view.queryByTestId("recurring-manual")).toBeNull();
  });

  it("switching to active tab shows recurring-manual above active plans and hides requests", async () => {
    jest.mocked(listRecurrenceRequests).mockResolvedValue([requestItem]);
    jest.mocked(listCancellationRequests).mockResolvedValue([cancellationItem]);
    jest.mocked(listMyRecurrenceSeries).mockResolvedValue([activePlan]);

    const view = await renderScreen();
    await waitFor(() => expect(view.getByTestId("request-reject-rq1")).toBeTruthy());

    await fireEvent.press(view.getByTestId("recurring-tab-active"));
    await waitFor(() => expect(view.getByTestId("my-series-s1")).toBeTruthy());
    expect(view.getByTestId("recurring-tab-active").props.className).toContain("bg-ink");
    expect(view.queryByTestId("request-reject-rq1")).toBeNull();
    expect(view.queryByTestId("cancellation-accept-s2")).toBeNull();

    const ordered = view.getAllByTestId(/^(recurring-manual|my-series-s1)$/);
    expect(ordered.map((node) => node.props.testID)).toEqual(["recurring-manual", "my-series-s1"]);
  });

  it("shows emptyActive state in active tab when there are no active plans", async () => {
    const view = await renderScreen();
    await fireEvent.press(view.getByTestId("recurring-tab-active"));
    await waitFor(() => expect(view.getByText(i18n.t("recurrence.emptyActive"))).toBeTruthy());
    expect(view.getByTestId("recurring-tab-requests").props.accessibilityLabel).toBe(i18n.t("recurrence.requestsTab"));
    expect(view.getByTestId("recurring-manual")).toBeTruthy();
  });

  it("shows a load error of any of the three lists above the tabs on both tabs", async () => {
    jest.mocked(listMyRecurrenceSeries).mockRejectedValueOnce(new Error("plans fail"));
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("recurrence-plans-retry")).toBeTruthy());
    const jsonRequests = JSON.stringify(view.toJSON());
    expect(jsonRequests.indexOf("recurrence-plans-retry")).toBeLessThan(jsonRequests.indexOf("recurring-tab-requests"));

    await fireEvent.press(view.getByTestId("recurring-tab-active"));
    expect(view.getByTestId("recurrence-plans-retry")).toBeTruthy();
    const jsonActive = JSON.stringify(view.toJSON());
    expect(jsonActive.indexOf("recurrence-plans-retry")).toBeLessThan(jsonActive.indexOf("recurring-tab-requests"));
    await view.unmount();

    jest.mocked(listRecurrenceRequests).mockRejectedValueOnce(new Error("req fail"));
    jest.mocked(listCancellationRequests).mockRejectedValueOnce(new Error("cancel fail"));
    const twoErr = await renderScreen();
    await waitFor(() => expect(twoErr.getAllByTestId(/-retry$/)).toHaveLength(1));
    expect(twoErr.getByText(i18n.t("loadFailed.several"))).toBeTruthy();
    const jsonBoth = JSON.stringify(twoErr.toJSON());
    expect(jsonBoth.indexOf(i18n.t("loadFailed.several"))).toBeLessThan(jsonBoth.indexOf("recurring-tab-requests"));

    await fireEvent.press(twoErr.getByTestId("recurring-tab-active"));
    expect(twoErr.getAllByTestId(/-retry$/)).toHaveLength(1);
    expect(twoErr.getByText(i18n.t("loadFailed.several"))).toBeTruthy();
  });

  it("shows empty state in requests tab even if active plans exist", async () => {
    jest.mocked(listMyRecurrenceSeries).mockResolvedValue([activePlan]);

    const view = await renderScreen();
    await waitFor(() => expect(view.getByText(i18n.t("recurrence.noRequests"))).toBeTruthy());
    expect(view.queryByTestId("my-series-s1")).toBeNull();
  });

  it("switches to active tab and shows saved toast once when returning with created param", async () => {
    mockParams = { created: "1" };
    jest.mocked(listMyRecurrenceSeries).mockResolvedValue([activePlan]);

    const view = await renderScreen();
    await waitFor(() => expect(view.getByTestId("my-series-s1")).toBeTruthy());
    expect(view.getByTestId("recurring-tab-active").props.className).toContain("bg-ink");
    expect(view.getByTestId("recurring-manual")).toBeTruthy();
    expect(view.getByText(i18n.t("owner.recurring.saved"))).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ created: undefined });
  });

  it("renders the dark band with a single back button", async () => {
    const view = await renderScreen();

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
