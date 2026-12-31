import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";

import OwnerRevenueScreen from "../../app/(owner)/revenue";
import { getShopReport } from "../../src/features/owner-reports/api";
import type { ShopReport } from "../../src/features/owner-reports/build";
import i18n from "../../src/i18n";
import { formatInstantInShopTime } from "../../src/lib/dates/shop-time";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => ({}),
  usePathname: () => "/revenue",
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    profile: { role: "owner", userId: "o1" },
    session: { user: { id: "o1" } },
    supabase: { rpc: jest.fn().mockResolvedValue({ data: 0, error: null }) },
  }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => {
  const value = () => ({ shop: { id: "s1" } });
  return { useCurrentShop: value, useOptionalCurrentShop: value };
});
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
    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.getAllByTestId("notification-bell")).toHaveLength(1);
  });

  it("shows the average ticket (R$ 57,69 in the spec's example) and the change of the revenue", async () => {
    const view = await renderScreen(current, before);

    await waitFor(() => expect(view.getByTestId("stat-average-ticket")).toBeTruthy());
    expect(view.getByTestId("stat-average-ticket")).toHaveTextContent(/R\$\s57,69/);
    expect(view.getByTestId("stat-average-ticket")).toHaveTextContent(/por venda/);
    expect(view.getByTestId("stat-average-ticket")).not.toHaveTextContent(/atendimento ou pacote/);
    expect(view.getByTestId("stat-shop-income")).toHaveTextContent(/após repasses/);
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

  describe("the package payout caption", () => {
    const withShare = { ...current, professionals: [{ compensationType: "commission" as const, completed: 1, grossCents: 8_000, name: "Ana", packageShareCents: 3_428, professionalId: "b1", professionalShareCents: 3_428, rentEstimateCents: 0, rentPaidCents: 0, salaryPaidCents: 0 }] };

    it("is one short line under the shop income, with an info button", async () => {
      const view = await renderScreen(withShare, before);

      await waitFor(() => expect(view.getByTestId("package-share-caption")).toBeTruthy());
      expect(view.getByTestId("package-share-caption")).toHaveTextContent(/^−\sR\$\s34,28 repasse de pacotes$/);
      expect(view.getByTestId("package-share-hint-info").props.accessibilityLabel).toBe("Entenda o repasse de pacotes");
      expect(view.queryByTestId("package-share-hint-popup")).toBeNull();
    });

    it("the info button opens a pop-up that explains it, and the X closes it", async () => {
      const view = await renderScreen(withShare, before);

      await waitFor(() => expect(view.getByTestId("package-share-hint-info")).toBeTruthy());
      await fireEvent.press(view.getByTestId("package-share-hint-info"));
      expect(view.getByTestId("package-share-hint-popup")).toHaveTextContent(/Repasse de pacotes/);
      expect(view.getByTestId("package-share-hint-popup")).toHaveTextContent(/Comissão das visitas de pacote deste período\. O valor do pacote entra no faturamento no dia em que foi pago\./);
      await fireEvent.press(view.getByTestId("package-share-hint-popup-close"));
      expect(view.queryByTestId("package-share-hint-popup")).toBeNull();
    });

    it("a tap outside the pop-up closes it too", async () => {
      const view = await renderScreen(withShare, before);

      await waitFor(() => expect(view.getByTestId("package-share-hint-info")).toBeTruthy());
      await fireEvent.press(view.getByTestId("package-share-hint-info"));
      await fireEvent.press(view.getByTestId("package-share-hint-popup-backdrop"));
      expect(view.queryByTestId("package-share-hint-popup")).toBeNull();
    });
  });

  it("has no such caption when no package visit was paid out", async () => {
    const view = await renderScreen(current, before);

    await waitFor(() => expect(view.getByTestId("stat-shop-income")).toBeTruthy());
    expect(view.queryByTestId("package-share-caption")).toBeNull();
    expect(view.queryByTestId("package-share-hint-info")).toBeNull();
  });

  describe("the info hints sit in the top-right corner of their tile or card", () => {
    const withShare = { ...current, professionals: [{ compensationType: "chair_rental" as const, completed: 1, grossCents: 5_000, name: "Bruno", packageShareCents: 3_428, professionalId: "b2", professionalShareCents: 5_000, rentEstimateCents: 7_000, rentPaidCents: 0, salaryPaidCents: 0 }] };
    const corner = (view: Awaited<ReturnType<typeof renderScreen>>, id: string) => view.getByTestId(id).props.className as string;

    it("the ticket's ⓘ is pinned in its tile, and the tile's title leaves room for it", async () => {
      const view = await renderScreen(current, before);

      await waitFor(() => expect(view.getByTestId("ticket-hint-info")).toBeTruthy());
      expect(corner(view, "ticket-hint-info")).toMatch(/absolute right-3 top-3/);
      expect(within(view.getByTestId("stat-average-ticket")).getByTestId("ticket-hint-info")).toBeTruthy();
      expect(within(view.getByTestId("stat-average-ticket")).getByText("Ticket médio").props.className).toMatch(/pr-8/);
    });

    it("with a package payout the shop income tile has a single ⓘ in its corner and the caption stays as text", async () => {
      const view = await renderScreen(withShare, before);

      await waitFor(() => expect(view.getByTestId("package-share-hint-info")).toBeTruthy());
      expect(corner(view, "package-share-hint-info")).toMatch(/absolute right-3 top-3/);
      expect(within(view.getByTestId("stat-shop-income")).getByTestId("package-share-hint-info")).toBeTruthy();
      expect(within(view.getByTestId("stat-shop-income")).getByTestId("package-share-caption")).toHaveTextContent(/repasse de pacotes/);
      expect(within(view.getByTestId("stat-shop-income")).getByText("Receita do estabelecimento").props.className).toMatch(/pr-8/);
    });

    it("without a payout the shop income tile has no ⓘ at all", async () => {
      const view = await renderScreen(current, before);

      await waitFor(() => expect(view.getByTestId("stat-shop-income")).toBeTruthy());
      expect(within(view.getByTestId("stat-shop-income")).queryByTestId("package-share-hint-info")).toBeNull();
    });

    it("the rent ⓘ is pinned to the top-right corner of that professional's card", async () => {
      const view = await renderScreen(withShare, before);

      await waitFor(() => expect(view.getByTestId("rent-hint-b2-info")).toBeTruthy());
      expect(corner(view, "rent-hint-b2-info")).toMatch(/absolute right-3 top-3/);
      expect(within(view.getByTestId("professional-row-b2")).getByTestId("rent-hint-b2-info")).toBeTruthy();
    });
  });

  describe("the info hints", () => {
    it("the ticket has its own ⓘ with the formula", async () => {
      const view = await renderScreen(current, before);

      await waitFor(() => expect(view.getByTestId("ticket-hint-info")).toBeTruthy());
      expect(view.getByTestId("ticket-hint-info").props.accessibilityLabel).toBe("Entenda o ticket médio");
      await fireEvent.press(view.getByTestId("ticket-hint-info"));
      expect(view.getByTestId("ticket-hint-popup")).toHaveTextContent(/Ticket médio/);
      expect(view.getByTestId("ticket-hint-popup")).toHaveTextContent(/Faturamento ÷ atendimentos e pacotes vendidos\./);
      await fireEvent.press(view.getByTestId("ticket-hint-popup-close"));
      expect(view.queryByTestId("ticket-hint-popup")).toBeNull();
    });

    it("the rent estimate is explained by an ⓘ next to its label, not by a note on the page", async () => {
      const withRent = { ...current, professionals: [{ compensationType: "chair_rental" as const, completed: 1, grossCents: 5_000, name: "Bruno", packageShareCents: 0, professionalId: "b2", professionalShareCents: 5_000, rentEstimateCents: 7_000, rentPaidCents: 0, salaryPaidCents: 0 }] };
      const view = await renderScreen(withRent, before);

      await waitFor(() => expect(view.getByTestId("rent-hint-b2-info")).toBeTruthy());
      expect(view.queryByText(/O aluguel de cadeira é uma estimativa/)).toBeNull();
      await fireEvent.press(view.getByTestId("rent-hint-b2-info"));
      expect(view.getByTestId("rent-hint-b2-popup")).toHaveTextContent(/Aluguel \(estimativa\)/);
      expect(view.getByTestId("rent-hint-b2-popup")).toHaveTextContent(/Estimativa: semanal × dias ÷ 7, mensal × dias ÷ 30\. Só o aluguel registrado como pago entra na receita\./);
    });
  });

  describe("a salaried professional", () => {
    const person = { completed: 1, grossCents: 10_000, name: "Ana", packageShareCents: 0, professionalId: "b3", professionalShareCents: 1_000, rentEstimateCents: 0 };
    const base = report([day({ completed: 1, grossCents: 10_000, singleCents: 10_000, singleCompleted: 1 })], { count: 0, paidCents: 0 });

    it("shows the salary paid and the payouts, and takes the salary out of the shop income", async () => {
      const view = await renderScreen({ ...base, professionals: [{ ...person, compensationType: "salary", rentPaidCents: 0, salaryPaidCents: 3_000 }] }, before);

      await waitFor(() => expect(view.getByTestId("professional-row-b3")).toBeTruthy());
      expect(view.getByTestId("revenue-salary-paid-b3")).toHaveTextContent(/R\$\s30,00/);
      await waitFor(() => expect(view.getByTestId("revenue-payouts-paid-b3")).toBeTruthy());
      expect(view.getByTestId("stat-shop-income")).toHaveTextContent(/R\$\s60,00/);
      expect(view.queryByText("Aluguel pago")).toBeNull();
      // The payouts total contains the salary above: the label says so, or the two read as two payments.
      expect(view.getByText("Repasses pagos no período (inclui o salário)")).toBeTruthy();
    });

    it("keeps the rent already paid in sight after the professional left the chair rental", async () => {
      const view = await renderScreen({ ...base, professionals: [{ ...person, compensationType: "salary", rentPaidCents: 500, salaryPaidCents: 0 }] }, before);

      await waitFor(() => expect(view.getByTestId("professional-row-b3")).toBeTruthy());
      expect(view.getByText("Aluguel pago")).toBeTruthy();
    });

    it("adds nothing to a commission row", async () => {
      const view = await renderScreen({ ...base, professionals: [{ ...person, compensationType: "commission", rentPaidCents: 0, salaryPaidCents: 0 }] }, before);

      await waitFor(() => expect(view.getByTestId("professional-row-b3")).toBeTruthy());
      expect(view.queryByTestId("revenue-salary-paid-b3")).toBeNull();
      expect(view.queryByText("Salário pago")).toBeNull();
      expect(await view.findByText("Repasses pagos no período")).toBeTruthy();
    });
  });
});
