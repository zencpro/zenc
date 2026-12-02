import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";
import React from "react";

import OwnerRevenueScreen from "../../app/(owner)/revenue";
import { getShopReport } from "../../src/features/owner-reports/api";
import type { ShopReport } from "../../src/features/owner-reports/build";
import i18n from "../../src/i18n";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/owner-reports/api", () => ({ getShopReport: jest.fn() }));
jest.mock("../../src/features/owner-reports/rent", () => ({ deleteRentPayment: jest.fn(), listRentPayments: jest.fn().mockResolvedValue([]), recordRentPayment: jest.fn() }));
jest.mock("../../src/features/payouts/api", () => ({ getPayoutOverview: jest.fn().mockResolvedValue([]), listProfessionalPayouts: jest.fn().mockResolvedValue([]) }));

const today = formatInstantInShopTime(new Date()).localDate;
const day = (over: Partial<ShopReport["days"][number]>) => ({ cancelled: 0, completed: 0, date: today, grossCents: 0, noShow: 0, planCents: 0, planCompleted: 0, singleCents: 0, singleCompleted: 0, upcoming: 0, ...over });
const report = (days: ShopReport["days"], packages: { count: number; paidCents: number }, services: ShopReport["services"] = []): ShopReport => ({ days, packages: { ...packages, items: [] }, professionals: [], services });

// The spec's example: 40 single (R$ 2.000) + 10 plan visits (R$ 400) + 2 packages (R$ 600) = R$ 3.000 over 52 sales.
const current = report([day({ completed: 60, grossCents: 240_000, planCents: 40_000, planCompleted: 10, singleCents: 200_000, singleCompleted: 40 })], { count: 2, paidCents: 60_000 }, [{ completed: 40, grossCents: 200_000, name: "Corte", serviceId: "s1" }]);
const before = report([day({ completed: 30, grossCents: 140_000, planCents: 40_000, planCompleted: 10, singleCents: 100_000, singleCompleted: 20 })], { count: 0, paidCents: 0 });

function renderScreen(now: ShopReport, previous: ShopReport) {
  jest.mocked(getShopReport).mockImplementation(async (_supabase, _start, end) => (end === today ? now : previous));
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(OwnerRevenueScreen)));
}

describe("the owner revenue screen", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("shows where the money came from, with value, share and change against the previous period", async () => {
    const view = await renderScreen(current, before);

    await waitFor(() => expect(view.getByTestId("breakdown-card")).toBeTruthy());
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/R\$\s2\.000,00/);
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/67%/);
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/↑ 100%/);
    expect(view.getByTestId("breakdown-row-plan")).toHaveTextContent(/R\$\s400,00/);
    expect(view.getByTestId("breakdown-row-plan")).toHaveTextContent(/13%/);
    expect(view.getByTestId("breakdown-row-packages")).toHaveTextContent(/R\$\s600,00/);
    expect(view.getByTestId("breakdown-row-packages")).toHaveTextContent(/2 pagos/);
  });

  it("shows the average ticket (R$ 57,69 in the spec's example) and the change of the revenue", async () => {
    const view = await renderScreen(current, before);

    await waitFor(() => expect(view.getByTestId("stat-average-ticket")).toBeTruthy());
    expect(view.getByTestId("stat-average-ticket")).toHaveTextContent(/R\$\s57,69/);
    expect(view.getByTestId("stat-average-ticket")).toHaveTextContent(/por atendimento ou pacote vendido/);
    expect(view.getByTestId("stat-revenue")).toHaveTextContent(/R\$\s3\.000,00/);
    expect(view.getByTestId("stat-revenue")).toHaveTextContent(/\+114%/);
  });

  it("no longer has a separate Pacotes tile, nor a Pacotes slice in the services chart", async () => {
    const view = await renderScreen(current, before);

    await waitFor(() => expect(view.getByTestId("breakdown-card")).toBeTruthy());
    expect(view.queryByTestId("stat-packages")).toBeNull();
    expect(view.getByTestId("donut-services")).toHaveTextContent(/Corte/);
    expect(view.getByTestId("donut-services")).not.toHaveTextContent(/Pacotes/);
  });

  it("keeps the row of a type with no money", async () => {
    const view = await renderScreen(report([day({ completed: 2, grossCents: 10_000, singleCents: 10_000, singleCompleted: 2 })], { count: 0, paidCents: 0 }), before);

    await waitFor(() => expect(view.getByTestId("breakdown-row-plan")).toBeTruthy());
    expect(view.getByTestId("breakdown-row-plan")).toHaveTextContent(/R\$\s0,00/);
    expect(view.getByTestId("breakdown-row-packages")).toHaveTextContent(/R\$\s0,00/);
  });

  it("an empty period still shows the card (nothing sold) and the ticket as a dash, with the empty state below", async () => {
    const view = await renderScreen(report([], { count: 0, paidCents: 0 }), before);

    await waitFor(() => expect(view.getByText(i18n.t("professional.reports.empty"))).toBeTruthy());
    expect(view.getByTestId("breakdown-card")).toHaveTextContent(/Nenhuma venda neste período/);
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/R\$\s0,00/);
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/↓ 100%/);
    expect(view.getByTestId("stat-average-ticket")).toHaveTextContent(/—/);
  });

  it("says how much of the shop income is the payout of package visits (a package paid in another period leaves the income negative)", async () => {
    const withShare = { ...current, professionals: [{ compensationType: "commission" as const, completed: 1, grossCents: 8_000, name: "Ana", packageShareCents: 3_428, professionalId: "b1", professionalShareCents: 3_428, rentEstimateCents: 0, rentPaidCents: 0 }] };
    const view = await renderScreen(withShare, before);

    await waitFor(() => expect(view.getByTestId("stat-shop-income")).toBeTruthy());
    expect(view.getByTestId("stat-shop-income")).toHaveTextContent(/Inclui R\$\s34,28 de repasse de visitas de pacotes/);
  });

  it("has no such caption when no package visit was paid out", async () => {
    const view = await renderScreen(current, before);

    await waitFor(() => expect(view.getByTestId("stat-shop-income")).toBeTruthy());
    expect(view.getByTestId("stat-shop-income")).not.toHaveTextContent(/Inclui/);
  });
});

