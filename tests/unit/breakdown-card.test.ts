import { render } from "@testing-library/react-native";
import React from "react";

import { BreakdownCard } from "../../src/features/owner-reports/BreakdownCard";
import i18n from "../../src/i18n";

const rows = [
  { cents: 50_000, change: 12, key: "single", share: 0.5 },
  { cents: 30_000, change: -5, key: "plan", share: 0.3 },
  { cents: 20_000, change: null, key: "packages", share: 0.2 },
] as const;

describe("BreakdownCard", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("lists the three types with value, share of the total and change against the previous period", async () => {
    const view = await render(React.createElement(BreakdownCard, { packagesCount: 2, rows: [...rows] }));

    expect(view.getByText("De onde veio o dinheiro")).toBeTruthy();
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/Serviços avulsos/);
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/R\$\s500,00/);
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/50%/);
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/↑ 12%/);
    expect(view.getByTestId("breakdown-row-plan")).toHaveTextContent(/↓ 5%/);
    expect(view.getByTestId("breakdown-row-plan")).toHaveTextContent(/30%/);
  });

  it("shows a dash when the previous period has nothing to compare, and how many packages were paid", async () => {
    const view = await render(React.createElement(BreakdownCard, { packagesCount: 2, rows: [...rows] }));

    expect(view.getByTestId("breakdown-row-packages")).toHaveTextContent(/—/);
    expect(view.getByTestId("breakdown-row-packages")).toHaveTextContent(/2 pagos/);
  });

  it("keeps a type with no money, at R$ 0,00 and with no part of the bar", async () => {
    const view = await render(React.createElement(BreakdownCard, { packagesCount: 0, rows: [{ cents: 10_000, change: null, key: "single", share: 1 }, { cents: 0, change: null, key: "plan", share: 0 }, { cents: 0, change: null, key: "packages", share: 0 }] }));

    expect(view.getByTestId("breakdown-row-plan")).toHaveTextContent(/R\$\s0,00/);
    expect(view.getByTestId("breakdown-row-packages")).toHaveTextContent(/Pacotes/);
    expect(view.getByTestId("breakdown-bar-single")).toBeTruthy();
    expect(view.queryByTestId("breakdown-bar-plan")).toBeNull();
    expect(view.queryByTestId("breakdown-bar-packages")).toBeNull();
  });

  it("with no money at all, shows a neutral bar, 'Nenhuma venda neste período' and the three types at R$ 0,00 and 0%, still with the change", async () => {
    const zero = [{ cents: 0, change: -100, key: "single", share: 0 }, { cents: 0, change: null, key: "plan", share: 0 }, { cents: 0, change: null, key: "packages", share: 0 }] as const;
    const view = await render(React.createElement(BreakdownCard, { packagesCount: 0, rows: [...zero] }));

    expect(view.getByTestId("breakdown-card")).toHaveTextContent(/Nenhuma venda neste período/);
    expect(view.getByTestId("breakdown-bar-empty")).toBeTruthy();
    expect(view.queryByTestId("breakdown-bar-single")).toBeNull();
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/R\$\s0,00/);
    expect(view.getByTestId("breakdown-row-single")).toHaveTextContent(/0% · ↓ 100%/);
    expect(view.getByTestId("breakdown-row-plan")).toHaveTextContent(/0%/);
  });

  it("has no empty message and no neutral bar when there is money", async () => {
    const view = await render(React.createElement(BreakdownCard, { packagesCount: 2, rows: [...rows] }));

    expect(view.queryByText("Nenhuma venda neste período")).toBeNull();
    expect(view.queryByTestId("breakdown-bar-empty")).toBeNull();
  });
});

