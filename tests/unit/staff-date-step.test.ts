import { fireEvent, render } from "@testing-library/react-native";
import React, { useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

jest.mock("../../src/features/availability/use-unavailable-dates", () => ({ useUnavailableDates: jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));

import { DateStep } from "../../src/features/availability/steps";
import { useUnavailableDates } from "../../src/features/availability/use-unavailable-dates";
import i18n from "../../src/i18n";

// today = Mon 2026-09-28; the staff may pick any day inside the booking window, closed or blocked ones included.
function Step({ onContinue, staff }: { onContinue: () => void; staff: boolean }) {
  const [localDate, setLocalDate] = useState("2026-09-28");

  return React.createElement(DateStep, { localDate, onChange: setLocalDate, onContinue, professionalId: "p1", staff, testID: "continue", today: "2026-09-28" });
}
const show = (staff: boolean, onContinue = jest.fn()) => render(React.createElement(GestureHandlerRootView, { style: { flex: 1 } }, React.createElement(Step, { onContinue, staff })));

describe("DateStep for the staff", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  afterEach(() => jest.clearAllMocks());

  it("a closed or blocked day is marked but can be picked, and Continue stays enabled even when today is closed", async () => {
    jest.mocked(useUnavailableDates).mockReturnValue(["2026-09-28", "2026-09-29"]);
    const onContinue = jest.fn();
    const view = await show(true, onContinue);

    expect(view.getByTestId("continue")).not.toBeDisabled();
    expect(view.getByTestId("month-calendar-day-2026-09-28").props.className).toContain("bg-ink");
    // Faded like the customer's dimmed days (no dot), but still pressable; the day picked stays solid.
    expect(view.getByTestId("month-calendar-day-2026-09-29").props.className).toContain("opacity-40");
    expect(view.queryByTestId("month-calendar-marked-2026-09-29")).toBeNull();
    expect(view.getByTestId("month-calendar-day-2026-09-28").props.className).not.toContain("opacity-40");
    expect(view.getByTestId("month-calendar-day-2026-09-29").props.accessibilityLabel).toContain("Closed day");
    expect(view.getByTestId("month-calendar-day-2026-09-29").props.accessibilityState.disabled).toBe(false);

    await fireEvent.press(view.getByTestId("month-calendar-day-2026-09-29"));
    expect(view.getByTestId("month-calendar-day-2026-09-29").props.className).toContain("bg-ink");
    expect(view.getByTestId("month-calendar-day-2026-09-29").props.className).not.toContain("opacity-40");
    expect(view.queryByText("Unavailable on this date")).toBeNull();
    await fireEvent.press(view.getByTestId("continue"));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it("the customer's calendar still dims and refuses the same days", async () => {
    jest.mocked(useUnavailableDates).mockReturnValue(["2026-09-28", "2026-09-29"]);
    const view = await show(false);

    expect(view.getByTestId("continue")).toBeDisabled();
    expect(view.getByTestId("month-calendar-day-2026-09-29").props.className).toContain("opacity-40");
    expect(view.getByTestId("month-calendar-day-2026-09-29").props.accessibilityLabel).not.toContain("Closed day");
  });
});
