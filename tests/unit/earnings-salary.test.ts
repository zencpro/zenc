import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";

import ProfessionalReportsScreen from "../../app/(professional)/earnings";
import ProfessionalCompensationScreen from "../../app/(professional)/my-profile/compensation";
import { getMyPayoutSummary } from "../../src/features/payouts/api";
import { getMyProfessionalProfile } from "../../src/features/professionals/api";
import type { ProfessionalCompensation } from "../../src/features/professionals/types";
import { getMyProfessionalReport } from "../../src/features/reports/api";
import { professionalReportCsv, type CsvLabels } from "../../src/features/reports/csv";
import i18n from "../../src/i18n";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";

const mockBack = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { userId: "u1" }, supabase: {} }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "s1" } }) }));
jest.mock("../../src/features/professionals/api", () => ({ getMyProfessionalProfile: jest.fn() }));
jest.mock("../../src/features/reports/api", () => ({ getMyProfessionalReport: jest.fn() }));
jest.mock("../../src/features/payouts/api", () => ({ getMyPayoutSummary: jest.fn() }));

const today = formatInstantInShopTime(new Date()).localDate;
const worked = { cancelled: 0, completed: 1, date: today, earningsCents: 1_000, noShow: 0, upcoming: 0 };
const salary: ProfessionalCompensation = { amountCents: 200_000, commissionPercent: 10, config: { day1: null, day2: null, schedule: "monthly" }, type: "salary" };

function renderScreen(Screen: React.ComponentType, compensation: ProfessionalCompensation, salaryCents = 0, days = [worked]) {
  jest.mocked(getMyProfessionalProfile).mockResolvedValue({ avatarUrl: null, bio: null, compensation, id: "p1", name: "Ana", shopId: "s1" });
  jest.mocked(getMyProfessionalReport).mockResolvedValue({ days, salaryCents, services: [] });
  jest.mocked(getMyPayoutSummary).mockResolvedValue({
    balanceCents: 200_000, config: { day1: 5, day2: null, schedule: "monthly" }, nextDueDate: null, pastUnmarkedCount: 0, payouts: [], trackingStart: "2026-12-01",
  });
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(Screen)));
}

describe("a salaried professional", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("earns commission plus the salary of the period, and sees the payments in Ganhos", async () => {
    const view = await renderScreen(ProfessionalReportsScreen, salary, 200_000);

    await waitFor(() => expect(view.getByTestId("stat-salary")).toHaveTextContent(/R\$\s2\.000,00/));
    expect(view.getByTestId("stat-earned")).toHaveTextContent(/R\$\s2\.010,00/);
    await waitFor(() => expect(view.getByTestId("my-payout-balance")).toHaveTextContent(/R\$\s2\.000,00/));
  });

  it("still sees the salary in a period with no appointments", async () => {
    const view = await renderScreen(ProfessionalReportsScreen, salary, 200_000, []);

    await waitFor(() => expect(view.getByTestId("stat-earned")).toHaveTextContent(/R\$\s2\.000,00/));
    expect(view.getByTestId("stat-salary")).toBeTruthy();
  });

  it("leaves a commission professional's Ganhos as it was", async () => {
    const view = await renderScreen(ProfessionalReportsScreen, { commissionPercent: 40, type: "commission" });

    await waitFor(() => expect(view.getByTestId("stat-earned")).toHaveTextContent(/R\$\s10,00/));
    expect(view.queryByTestId("stat-salary")).toBeNull();
    expect(view.queryByTestId("my-payout-balance")).toBeNull();
  });

  it("reads the salary and the commission on top in Remuneração", async () => {
    const view = await renderScreen(ProfessionalCompensationScreen, salary);

    await waitFor(() => expect(view.getByTestId("professional-compensation")).toHaveTextContent(/Salário fixo: R\$\s2\.000,00 \(mensal\)\. Mais 10% de cada serviço concluído\./));
  });

  it("reads only the salary when there is no commission", async () => {
    const view = await renderScreen(ProfessionalCompensationScreen, { ...salary, commissionPercent: 0 });

    await waitFor(() => expect(view.getByTestId("professional-compensation")).toHaveTextContent(/^Salário fixo: R\$\s2\.000,00 \(mensal\)\.$/));
  });

  it("renders the dark band with a single back button on compensation", async () => {
    mockBack.mockClear();
    const view = await renderScreen(ProfessionalCompensationScreen, salary);

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("gets one salary line in the CSV, and no one else does", () => {
    const labels = { cancelled: "C", completed: "D", date: "Date", earnings: "E", noShow: "N", salary: "Fixed salary", service: "S", upcoming: "U" } as CsvLabels;

    expect(professionalReportCsv({ days: [], salaryCents: 200_000, services: [] }, labels)).toContain("\r\n\r\nFixed salary;2000,00\r\n\r\nS;D");
    expect(professionalReportCsv({ days: [], salaryCents: 0, services: [] }, labels)).not.toContain("Fixed salary");
  });
});
