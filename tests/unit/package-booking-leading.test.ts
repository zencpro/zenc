import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import { PackageBookingSteps } from "../../src/features/packages/BookingSteps";

jest.mock("expo-router", () => ({ useFocusEffect: (callback: () => (() => void) | undefined) => jest.requireActual("react").useEffect(callback, [callback]) }));

const choices = [{ professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" }];
const steps = (extra: Record<string, unknown> = {}) =>
  React.createElement(PackageBookingSteps, { choices, confirmLabel: "Vender", errorFallback: "x", onConfirm: jest.fn(), onExit: jest.fn(), testIDPrefix: "pk", ...extra });

describe("the booking steps of a package sale, after the steps before them", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("carry on the count instead of restarting at 1", async () => {
    const view = await render(steps({ leading: ["customer", "package"], onLeadingSelect: jest.fn() }));

    expect(view.getByTestId("step-label")).toHaveTextContent("Passo 3 de 7 · Serviço");
    expect(view.getAllByTestId(/^step-(customer|package|service|professional|date|time|review)$/)).toHaveLength(7);
  });

  it("alone (a package booked later, a request) keep their own five", async () => {
    const view = await render(steps());

    expect(view.getByTestId("step-label")).toHaveTextContent("Passo 1 de 5 · Serviço");
  });

  it("lead back to an earlier step of the sale from the bar", async () => {
    const onLeadingSelect = jest.fn();
    const view = await render(steps({ leading: ["customer", "package"], onLeadingSelect }));

    await fireEvent.press(view.getByTestId("step-package"));

    expect(onLeadingSelect).toHaveBeenCalledWith("package");
  });
});
