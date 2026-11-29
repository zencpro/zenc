import { render, screen } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import { PackageCard } from "../../src/features/packages/PackageCard";
import type { Package } from "../../src/features/packages/types";

const noiva: Package = {
  active: true, description: "Dia da noiva", id: "p1", items: [{ priceCents: 5000, quantity: 2, serviceId: "s1", serviceName: "Corte" }, { priceCents: 9000, quantity: 1, serviceId: "s2", serviceName: "Coloração" }],
  name: "Noiva", normalCents: 19000, priceCents: 15000, validityDays: 60,
};

describe("PackageCard", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("shows what is in the package, the validity, the total and the discount against the separate prices", async () => {
    await render(React.createElement(PackageCard, { pkg: noiva }));

    expect(screen.getByText("Noiva")).toBeTruthy();
    expect(screen.getByText("2× Corte")).toBeTruthy();
    expect(screen.getByText("1× Coloração")).toBeTruthy();
    expect(screen.getByText("Válido por 60 dias")).toBeTruthy();
    expect(screen.getByTestId("package-price-p1")).toHaveTextContent("R$ 150,00");
    expect(screen.getByText("(-21%)")).toBeTruthy();
    expect(screen.getByText("Serviços separados: R$ 190,00 · pacote: R$ 150,00")).toBeTruthy();
  });

  it("marks an inactive package, says 'no expiry' and shows no discount when it is not cheaper", async () => {
    await render(React.createElement(PackageCard, { pkg: { ...noiva, active: false, normalCents: 15000, validityDays: null } }));

    expect(screen.getByText("Noiva (inativo)")).toBeTruthy();
    expect(screen.getByText("Sem validade")).toBeTruthy();
    expect(screen.queryByText(/-\d+%/)).toBeNull();
  });

  it("shows the edit button only when it can edit", async () => {
    const onEdit = jest.fn();
    const view = await render(React.createElement(PackageCard, { onEdit, pkg: noiva }));

    expect(screen.getByTestId("package-edit-p1")).toBeTruthy();
    await view.unmount();
    await render(React.createElement(PackageCard, { pkg: noiva }));
    expect(screen.queryByTestId("package-edit-p1")).toBeNull();
  });
});
