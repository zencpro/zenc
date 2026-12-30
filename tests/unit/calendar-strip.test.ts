import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { Platform, ScrollView } from "react-native";

import { CalendarStrip } from "../../src/components/domain/CalendarStrip";

const days = [
  { date: "2026-08-18", weekdayLabel: "THU", dayNumber: "18", hasAppointment: true },
  { date: "2026-08-19", weekdayLabel: "FRI", dayNumber: "19" },
];

describe("CalendarStrip", () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, "OS", { configurable: true, value: originalOS });
    jest.restoreAllMocks();
  });

  it("renders every day's weekday label and number", async () => {
    const view = await render(
      React.createElement(CalendarStrip, {
        days, selectedDate: "2026-08-18", onSelectDate: jest.fn(),
      }),
    );

    expect(view.getByText("THU")).toBeTruthy();
    expect(view.getByText("18")).toBeTruthy();
    expect(view.getByText("FRI")).toBeTruthy();
    expect(view.getByText("19")).toBeTruthy();
  });

  it("calls onSelectDate with the tapped day's date", async () => {
    const onSelectDate = jest.fn();
    const view = await render(
      React.createElement(CalendarStrip, {
        days, selectedDate: "2026-08-18", onSelectDate,
      }),
    );

    await fireEvent.press(view.getByTestId("calendar-strip-day-2026-08-19"));

    expect(onSelectDate).toHaveBeenCalledWith("2026-08-19");
  });

  it("marks only the selected day as accessibilityState.selected", async () => {
    const view = await render(
      React.createElement(CalendarStrip, {
        days, selectedDate: "2026-08-18", onSelectDate: jest.fn(),
      }),
    );

    expect(view.getByTestId("calendar-strip-day-2026-08-18").props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    expect(view.getByTestId("calendar-strip-day-2026-08-19").props.accessibilityState).toEqual(
      expect.objectContaining({ selected: false }),
    );
  });

  it("renders an appointment-indicator dot only for days that have one", async () => {
    const view = await render(
      React.createElement(CalendarStrip, {
        days, selectedDate: "2026-08-18", onSelectDate: jest.fn(),
      }),
    );

    expect(view.queryByTestId("calendar-strip-day-2026-08-18-dot")).toBeTruthy();
    expect(view.queryByTestId("calendar-strip-day-2026-08-19-dot")).toBeNull();
  });

  it("adds no horizontal padding of its own, so it aligns with the screen's content edge", async () => {
    const view = await render(
      React.createElement(CalendarStrip, {
        days, selectedDate: "2026-08-18", onSelectDate: jest.fn(), testID: "strip",
      }),
    );

    expect(view.getByTestId("strip-row").props.className).not.toMatch(/\bpx-/);
  });

  it("dims disabledDates, hides their dot, and prevents selection", async () => {
    const onSelectDate = jest.fn();
    const view = await render(
      React.createElement(CalendarStrip, {
        days, disabledDates: ["2026-08-18"], selectedDate: "2026-08-19", onSelectDate,
      }),
    );

    const pill = view.getByTestId("calendar-strip-day-2026-08-18");
    expect(pill).toBeDisabled();
    expect(pill.props.className).toContain("opacity-40");
    expect(view.queryByTestId("calendar-strip-day-2026-08-18-dot")).toBeNull();
    await fireEvent.press(pill);
    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it("auto-centers only after onLayout and onContentSizeChange, non-animated on mount and animated on selection change", async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo").mockImplementation(() => undefined);
    scrollTo.mockClear();
    const longDays = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-08-${String(i + 1).padStart(2, "0")}`,
      dayNumber: String(i + 1).padStart(2, "0"),
      weekdayLabel: "DAY",
    }));

    const view = await render(
      React.createElement(CalendarStrip, {
        autoCenter: true, days: longDays, selectedDate: "2026-08-10", onSelectDate: jest.fn(), testID: "strip",
      }),
    );

    const strip = view.getByTestId("strip");
    expect(scrollTo).not.toHaveBeenCalled();

    await fireEvent(strip, "layout", { nativeEvent: { layout: { width: 320 } } });
    expect(scrollTo).not.toHaveBeenCalled();

    await fireEvent(strip, "contentSizeChange", 20 * 64 - 8, 64);
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, x: 9 * 64 + 28 - 160 }));

    await view.rerender(
      React.createElement(CalendarStrip, {
        autoCenter: true, days: longDays, selectedDate: "2026-08-12", onSelectDate: jest.fn(), testID: "strip",
      }),
    );
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ animated: true, x: 11 * 64 + 28 - 160 }));
  });

  it("handles web dragScroll: pans and swallows click over 6px, allows click at 6px or less", async () => {
    Object.defineProperty(Platform, "OS", { configurable: true, value: "web" });
    const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo").mockImplementation(() => undefined);
    scrollTo.mockClear();
    const onSelectDate = jest.fn();

    const view = await render(
      React.createElement(CalendarStrip, {
        days, dragScroll: true, selectedDate: "2026-08-18", onSelectDate, testID: "strip",
      }),
    );

    const strip = view.getByTestId("strip");

    // Drag > 6px swallows press
    await fireEvent(strip, "pointerDown", { clientX: 200, pointerType: "mouse" });
    await fireEvent(strip, "pointerMove", { clientX: 180, pointerType: "mouse" });
    await fireEvent(strip, "pointerUp", { clientX: 180, pointerType: "mouse" });
    await fireEvent.press(view.getByTestId("calendar-strip-day-2026-08-19"));
    expect(scrollTo).toHaveBeenCalledWith({ animated: false, x: 20 });
    expect(onSelectDate).not.toHaveBeenCalled();

    // Small jitter <= 6px still selects
    await fireEvent(strip, "pointerDown", { clientX: 200, pointerType: "mouse" });
    await fireEvent(strip, "pointerMove", { clientX: 195, pointerType: "mouse" });
    await fireEvent(strip, "pointerUp", { clientX: 195, pointerType: "mouse" });
    await fireEvent.press(view.getByTestId("calendar-strip-day-2026-08-19"));
    expect(onSelectDate).toHaveBeenCalledWith("2026-08-19");

    // Touch pointer is ignored by mouse drag handler, and plain scroll never selects a day
    scrollTo.mockClear();
    onSelectDate.mockClear();
    await fireEvent(strip, "pointerDown", { clientX: 200, pointerType: "touch" });
    await fireEvent(strip, "pointerMove", { clientX: 100, pointerType: "touch" });
    await fireEvent(strip, "pointerUp", { clientX: 100, pointerType: "touch" });
    await fireEvent.scroll(strip, { nativeEvent: { contentOffset: { x: 120, y: 0 } } });
    expect(scrollTo).not.toHaveBeenCalled();
    expect(onSelectDate).not.toHaveBeenCalled();
  });
});
