import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import { PackageBookingSteps } from "../../src/features/packages/BookingSteps";
import { hardwareBack } from "./hardware-back";
import { DomainError } from "../../src/lib/errors/domain-errors";

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => (() => void) | undefined) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(callback, [callback]);
  },
}));
jest.mock("../../src/features/availability/steps", () => ({
  DateStep: ({ onContinue }: { onContinue: () => void }) => jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: onContinue, testID: "stub-date" }),
  TimeStep: ({ onContinue, onSelect }: { onContinue: () => void; onSelect: (value: string) => void }) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").Pressable, { onPress: () => { onSelect("2026-12-10T13:00:00Z"); onContinue(); }, testID: "stub-time" }),
}));

const choices = [{ professionalId: "b1", professionalName: "Ana", professionalServiceId: "ps1", serviceId: "sA", serviceName: "Corte" }];

describe("PackageBookingSteps when the request fails", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("goes back to the times and shows why at the top, until the next try (not a toast at the very bottom)", async () => {
    const onConfirm = jest.fn().mockRejectedValue(new DomainError("DAILY_BOOKING_LIMIT", "limit"));
    const view = await render(React.createElement(PackageBookingSteps, { choices, confirmLabel: "Solicitar", errorFallback: "Falhou", onConfirm, onExit: jest.fn(), testIDPrefix: "pk" }));

    await fireEvent.press(view.getByText("Corte"));
    await fireEvent.press(view.getByText("Ana"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    await fireEvent.press(view.getByTestId("pk-confirm"));

    await waitFor(() => expect(view.getByTestId("pk-error")).toHaveTextContent("Você já tem um agendamento nesta data do estabelecimento."));
    expect(view.getByTestId("stub-time")).toBeTruthy();
    // still there after the old toast would be gone
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 3200)); });
    expect(view.getByTestId("pk-error")).toBeTruthy();
    // choosing a time again clears it
    await fireEvent.press(view.getByTestId("stub-time"));
    expect(view.queryByTestId("pk-error")).toBeNull();
  });
});

describe("PackageBookingSteps with a preset time", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("goes service > professional > review and books at the preset time", async () => {
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    const view = await render(React.createElement(PackageBookingSteps, { choices, confirmLabel: "Vender", errorFallback: "Falhou", onConfirm, onExit: jest.fn(), presetStartsAt: "2099-12-10T13:00:00Z", testIDPrefix: "pk" }));

    await fireEvent.press(view.getByText("Corte"));
    await fireEvent.press(view.getByText("Ana"));
    expect(view.queryByTestId("stub-date")).toBeNull();
    expect(view.queryByTestId("stub-time")).toBeNull();
    await fireEvent.press(view.getByTestId("pk-confirm"));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith({ notes: "", override: false, professionalServiceId: "ps1", startsAt: "2099-12-10T13:00:00Z" }));
  });

  it("a refused booking at the preset time shows why and stays on the review", async () => {
    const onConfirm = jest.fn().mockRejectedValue(new DomainError("SLOT_UNAVAILABLE", "taken"));
    const view = await render(React.createElement(PackageBookingSteps, { choices, confirmLabel: "Vender", errorFallback: "Falhou", onConfirm, onExit: jest.fn(), presetStartsAt: "2099-12-10T13:00:00Z", testIDPrefix: "pk" }));

    await fireEvent.press(view.getByText("Corte"));
    await fireEvent.press(view.getByText("Ana"));
    await fireEvent.press(view.getByTestId("pk-confirm"));

    await waitFor(() => expect(view.getByTestId("pk-error")).toBeTruthy());
    expect(view.getByTestId("pk-confirm")).toBeTruthy();
  });
});

describe("PackageBookingSteps and Android's hardware Back", () => {
  const back = hardwareBack();

  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => back.install());

  it("pops one step at a time, and lets the press through on the first step", async () => {
    const onExit = jest.fn();
    const view = await render(React.createElement(PackageBookingSteps, { choices, confirmLabel: "Vender", errorFallback: "Falhou", onConfirm: jest.fn(), onExit, testIDPrefix: "pk" }));

    expect(back.press()).toBe(false);
    await fireEvent.press(view.getByText("Corte"));
    await fireEvent.press(view.getByText("Ana"));
    await fireEvent.press(view.getByTestId("stub-date"));
    await fireEvent.press(view.getByTestId("stub-time"));
    expect(view.getByTestId("pk-confirm")).toBeTruthy();

    await act(async () => { expect(back.press()).toBe(true); });
    expect(view.getByTestId("stub-time")).toBeTruthy();
    await act(async () => { expect(back.press()).toBe(true); });
    await act(async () => { expect(back.press()).toBe(true); });
    await act(async () => { expect(back.press()).toBe(true); });
    expect(view.getByText("Corte")).toBeTruthy();
    expect(back.press()).toBe(false);
    expect(onExit).not.toHaveBeenCalled();
  });
});

describe("PackageBookingSteps button lock", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("calls onConfirm once on two synchronous presses in the same frame and keeps the button disabled until settled", async () => {
    let resolveConfirm!: () => void;
    const onConfirm = jest.fn(() => new Promise<void>((resolve) => { resolveConfirm = resolve; }));
    const view = await render(
      React.createElement(PackageBookingSteps, {
        choices,
        confirmLabel: "Vender",
        errorFallback: "Falhou",
        onConfirm,
        onExit: jest.fn(),
        presetStartsAt: "2099-12-10T13:00:00Z",
        testIDPrefix: "pk",
      }),
    );

    await fireEvent.press(view.getByText("Corte"));
    await fireEvent.press(view.getByText("Ana"));
    const confirmButton = view.getByTestId("pk-confirm");

    await act(async () => {
      fireEvent.press(confirmButton);
      fireEvent.press(confirmButton);
    });

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("pk-confirm").props.accessibilityState?.disabled).toBe(true);
    await act(async () => { resolveConfirm(); });
  });
});

