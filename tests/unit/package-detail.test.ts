import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import { PackageDetail } from "../../src/features/packages/PackageDetail";
import { SoldPackageCard } from "../../src/features/packages/SoldPackageCard";
import type { SoldPackage, SoldPackageDetail } from "../../src/features/packages/types";

const sold: SoldPackage = {
  activatedAt: "2026-12-01T10:00:00Z", customerId: "c1", customerName: "Ana Souza", expiresOn: "2027-01-30", id: "cp1",
  items: [
    { booked: 1, completed: 1, itemId: "i1", quantity: 1, remaining: 0, serviceId: "sA", serviceName: "Corte" },
    { booked: 0, completed: 0, itemId: "i2", quantity: 2, remaining: 2, serviceId: "sB", serviceName: "Coloração" },
  ],
  name: "Noiva", noShowCount: 1, packageId: "p1", paidAt: null, priceCents: 15000, remainingTotal: 2, status: "active", totalUnits: 3,
};

const detail: SoldPackageDetail = {
  ...sold,
  appointments: [{ id: "a1", priceCents: 5000, professionalId: "b1", professionalName: "Ana", serviceId: "sA", serviceName: "Corte", startsAt: "2026-12-03T13:00:00Z", status: "completed" }],
  validityDays: 60,
};

describe("SoldPackageCard", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("shows customer, package, status, 'a pagar', what is left, the expiry and the no-show count", async () => {
    const onPress = jest.fn();

    await render(React.createElement(SoldPackageCard, { onPress, sold }));

    expect(screen.getByText("Noiva")).toBeTruthy();
    expect(screen.getByText("Ana Souza")).toBeTruthy();
    expect(screen.getByTestId("sold-status-cp1")).toHaveTextContent("Ativo");
    expect(screen.getByTestId("sold-paid-cp1")).toHaveTextContent("A pagar");
    expect(screen.getByText("faltam 2 serviços")).toBeTruthy();
    expect(screen.getByText("Válido até 30/01/2027")).toBeTruthy();
    expect(screen.getByTestId("sold-noshows-cp1")).toHaveTextContent("1 falta");
    await fireEvent.press(screen.getByTestId("sold-package-cp1"));
    expect(onPress).toHaveBeenCalled();
  });

  it("shows 'Pago' once paid, and no payment badge to a customer", async () => {
    const view = await render(React.createElement(SoldPackageCard, { onPress: jest.fn(), sold: { ...sold, paidAt: "2026-12-02T10:00:00Z" } }));

    expect(screen.getByTestId("sold-paid-cp1")).toHaveTextContent("Pago");
    await view.unmount();
    await render(React.createElement(SoldPackageCard, { onPress: jest.fn(), showPayment: false, sold }));
    expect(screen.queryByTestId("sold-paid-cp1")).toBeNull();
  });

  it("has no remaining line once the package is not running", async () => {
    await render(React.createElement(SoldPackageCard, { onPress: jest.fn(), sold: { ...sold, status: "ended" } }));

    expect(screen.queryByText(/faltam/)).toBeNull();
    expect(screen.queryByTestId("sold-paid-cp1")).toBeNull();
  });
});

describe("PackageDetail", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  const handlers = () => ({ onBookNext: jest.fn(), onEnd: jest.fn(), onTogglePaid: jest.fn() });

  it("shows the progress per item (done/total) and the package's appointments", async () => {
    await render(React.createElement(PackageDetail, { detail, role: "owner", ...handlers() }));

    expect(screen.getByTestId("progress-count-sA")).toHaveTextContent("1/1");
    expect(screen.getByTestId("progress-count-sB")).toHaveTextContent("0/2");
    expect(screen.getByTestId("package-appointment-a1")).toHaveTextContent(/Corte · Ana/);
  });

  it("gives the owner every action: book next, mark paid and end", async () => {
    const calls = handlers();

    await render(React.createElement(PackageDetail, { detail, role: "owner", ...calls }));
    await fireEvent.press(screen.getByTestId("package-book-next"));
    await fireEvent.press(screen.getByTestId("package-toggle-paid"));
    await fireEvent.press(screen.getByTestId("package-end"));

    expect(calls.onBookNext).toHaveBeenCalled();
    expect(calls.onTogglePaid).toHaveBeenCalled();
    expect(calls.onEnd).toHaveBeenCalled();
    expect(screen.getByTestId("package-toggle-paid")).toHaveTextContent("Marcar como pago");
  });

  it("offers 'Desmarcar pago' once paid", async () => {
    await render(React.createElement(PackageDetail, { detail: { ...detail, paidAt: "2026-12-02T10:00:00Z" }, role: "owner", ...handlers() }));

    expect(screen.getByTestId("package-toggle-paid")).toHaveTextContent("Desmarcar pago");
  });

  it("lets a professional book the next item and read the paid state, never change it or end the package", async () => {
    await render(React.createElement(PackageDetail, { detail, role: "professional", ...handlers() }));

    expect(screen.getByTestId("package-book-next")).toBeTruthy();
    expect(screen.getByTestId("detail-paid")).toHaveTextContent("A pagar");
    expect(screen.queryByTestId("package-toggle-paid")).toBeNull();
    expect(screen.queryByTestId("package-end")).toBeNull();
  });

  it("hides payment from a customer and the customer's name", async () => {
    await render(React.createElement(PackageDetail, { detail, role: "customer", ...handlers() }));

    expect(screen.queryByTestId("detail-paid")).toBeNull();
    expect(screen.queryByText(/Ana Souza/)).toBeNull();
    expect(screen.queryByTestId("package-end")).toBeNull();
  });

  it("books nothing once the package is not active or nothing is left", async () => {
    const view = await render(React.createElement(PackageDetail, { detail: { ...detail, status: "pending" }, role: "owner", ...handlers() }));

    expect(screen.queryByTestId("package-book-next")).toBeNull();
    await view.unmount();
    await render(React.createElement(PackageDetail, { detail: { ...detail, remainingTotal: 0 }, role: "owner", ...handlers() }));
    expect(screen.queryByTestId("package-book-next")).toBeNull();
  });

  it("an ended package has no actions at all", async () => {
    await render(React.createElement(PackageDetail, { detail: { ...detail, status: "ended" }, role: "owner", ...handlers() }));

    expect(screen.queryByTestId("package-end")).toBeNull();
    expect(screen.queryByTestId("package-toggle-paid")).toBeNull();
    expect(screen.queryByTestId("package-book-next")).toBeNull();
  });
});
