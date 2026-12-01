import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import i18n from "../../src/i18n";
import { BookingWindowSection } from "../../src/features/shops/BookingWindowSection";
import { isPreset, parseCustomWindow, shouldWarn, WINDOW_PRESETS } from "../../src/features/shops/booking-window";

describe("booking window helpers", () => {
  it("has the six presets, and 30 is one of them", () => {
    expect(WINDOW_PRESETS).toEqual([7, 15, 30, 60, 90, 180]);
    expect(isPreset(30)).toBe(true);
    expect(isPreset(45)).toBe(false);
  });

  it.each([["45", 45], ["1", 1], ["365", 365], [" 90 ", 90]])("parses %j as %i", (text, days) => {
    expect(parseCustomWindow(text)).toBe(days);
  });

  it.each([[""], ["0"], ["366"], ["abc"], ["1.5"], ["-3"], ["1e2"]])("rejects %j", (text) => {
    expect(parseCustomWindow(text)).toBeNull();
  });

  it("warns only when lowering", () => {
    expect(shouldWarn(30, 7)).toBe(true);
    expect(shouldWarn(30, 30)).toBe(false);
    expect(shouldWarn(30, 90)).toBe(false);
  });
});

describe("BookingWindowSection", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("shows the six chips, the saved one selected, and the helper line", async () => {
    await render(React.createElement(BookingWindowSection, { onChange: jest.fn(), saved: 30 }));

    for (const days of WINDOW_PRESETS) expect(screen.getByTestId(`window-chip-${days}`)).toBeTruthy();
    expect(screen.getByTestId("window-chip-30")).toHaveProp("accessibilityState", expect.objectContaining({ selected: true }));
    expect(screen.getByTestId("window-chip-other")).toBeTruthy();
    expect(screen.getByTestId("window-helper")).toHaveTextContent("Clientes e equipe podem marcar até 30 dias à frente.");
    expect(screen.queryByTestId("window-custom")).toBeNull();
  });

  it("picking a chip reports it and updates the helper line", async () => {
    const onChange = jest.fn();

    await render(React.createElement(BookingWindowSection, { onChange, saved: 30 }));
    await fireEvent.press(screen.getByTestId("window-chip-7"));

    expect(onChange).toHaveBeenLastCalledWith(7);
    expect(screen.getByTestId("window-helper")).toHaveTextContent(/até 7 dias à frente/);
  });

  it("'Outro' opens a numeric field; a valid number is reported, an invalid one reports null and says why", async () => {
    const onChange = jest.fn();

    await render(React.createElement(BookingWindowSection, { onChange, saved: 30 }));
    await fireEvent.press(screen.getByTestId("window-chip-other"));
    await fireEvent.changeText(screen.getByTestId("window-custom"), "45");
    expect(onChange).toHaveBeenLastCalledWith(45);
    expect(screen.getByTestId("window-helper")).toHaveTextContent(/até 45 dias à frente/);
    await fireEvent.changeText(screen.getByTestId("window-custom"), "400");
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(screen.getByText("Use um número de 1 a 365.")).toBeTruthy();
  });

  it("a saved value that is not a preset opens on 'Outro' with the number in the field", async () => {
    await render(React.createElement(BookingWindowSection, { onChange: jest.fn(), saved: 45 }));

    expect(screen.getByTestId("window-custom").props.value).toBe("45");
    expect(screen.getByTestId("window-chip-other")).toHaveProp("accessibilityState", expect.objectContaining({ selected: true }));
  });

  it("says 1 day in the singular", async () => {
    await render(React.createElement(BookingWindowSection, { onChange: jest.fn(), saved: 1 }));

    expect(screen.getByTestId("window-helper")).toHaveTextContent(/até 1 dia à frente/);
  });
});
