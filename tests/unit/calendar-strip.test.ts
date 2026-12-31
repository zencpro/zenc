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
    jest.useRealTimers();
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

  it("centres the day on a phone, where the pills are narrower than on the web", async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo").mockImplementation(() => undefined);
    scrollTo.mockClear();
    const list = Array.from({ length: 28 }, (_, i) => ({ date: `2026-02-${String(i + 1).padStart(2, "0")}`, dayNumber: String(i + 1), weekdayLabel: "DAY" }));
    const strip = (selectedDate: string) => React.createElement(CalendarStrip, { autoCenter: true, days: list, selectedDate, onSelectDate: jest.fn(), testID: "strip" });
    const view = await render(strip("2026-02-15"));

    await fireEvent(view.getByTestId("strip"), "layout", { nativeEvent: { layout: { width: 320 } } });
    await fireEvent(view.getByTestId("strip"), "contentSizeChange", 28 * 56 - 7, 56);
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, x: 14 * 56 + 24.5 - 160 }));
    await view.rerender(strip("2026-02-16"));
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ animated: true, x: 15 * 56 + 24.5 - 160 }));
  });

  it("handles web dragScroll via window listeners: main button only, swallows click after drag, clears on setTimeout(0), ignores right button", async () => {
    Object.defineProperty(Platform, "OS", { configurable: true, value: "web" });
    jest.useFakeTimers();
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const hadWindow = typeof globalThis.window !== "undefined";
    const mockWindow = {
      addEventListener: jest.fn((type: string, handler: (event: unknown) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(handler);
      }),
      removeEventListener: jest.fn((type: string, handler: (event: unknown) => void) => {
        listeners.get(type)?.delete(handler);
      }),
    };
    const emitWindow = (type: string, event: unknown) => {
      for (const handler of [...(listeners.get(type) ?? [])]) handler(event);
    };
    const prevWindow = (globalThis as { window?: unknown }).window;
    Object.defineProperty(globalThis, "window", { configurable: true, value: mockWindow, writable: true });

    try {
      const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo").mockImplementation(() => undefined);
      scrollTo.mockClear();
      const onSelectDate = jest.fn();
      const longDays = Array.from({ length: 10 }, (_, i) => ({
        date: `2026-08-${String(i + 18).padStart(2, "0")}`,
        dayNumber: String(i + 18).padStart(2, "0"),
        weekdayLabel: "DAY",
      }));

      const view = await render(
        React.createElement(CalendarStrip, {
          days: longDays, dragScroll: true, selectedDate: "2026-08-18", onSelectDate, testID: "strip",
        }),
      );

      const strip = view.getByTestId("strip");
      await fireEvent(strip, "layout", { nativeEvent: { layout: { width: 320 } } });
      await fireEvent(strip, "contentSizeChange", longDays.length * 64 - 8, 64);

      // Right button does not drag or attach listeners
      await fireEvent(strip, "pointerDown", { button: 2, clientX: 200, pointerType: "mouse" });
      expect(mockWindow.addEventListener).not.toHaveBeenCalled();
      emitWindow("pointermove", { clientX: 120 });
      emitWindow("pointerup", { clientX: 120 });
      expect(scrollTo).not.toHaveBeenCalled();

      // Main button drag followed on window (ends outside strip) pans and swallows immediate click
      await fireEvent(strip, "pointerDown", { button: 0, clientX: 200, pointerType: "mouse" });
      emitWindow("pointermove", { clientX: 180 });
      emitWindow("pointerup", { clientX: 180 });
      expect(scrollTo).toHaveBeenCalledWith({ animated: false, x: 20 });
      expect(mockWindow.removeEventListener).toHaveBeenCalledWith("pointermove", expect.any(Function));
      expect(mockWindow.removeEventListener).toHaveBeenCalledWith("pointerup", expect.any(Function));
      expect(mockWindow.removeEventListener).toHaveBeenCalledWith("pointercancel", expect.any(Function));

      // Drag ended outside: no click happened, setTimeout(0) clears suppression so next tap works
      jest.runOnlyPendingTimers();
      await fireEvent.press(view.getByTestId("calendar-strip-day-2026-08-19"));
      expect(onSelectDate).toHaveBeenCalledWith("2026-08-19");
      onSelectDate.mockClear();

      // Drag followed by immediate click (before setTimeout(0)) swallows the click
      await fireEvent(strip, "pointerDown", { button: 0, clientX: 200, pointerType: "mouse" });
      emitWindow("pointermove", { clientX: 170 });
      emitWindow("pointerup", { clientX: 170 });
      await fireEvent.press(view.getByTestId("calendar-strip-day-2026-08-19"));
      expect(onSelectDate).not.toHaveBeenCalled();

      // Clamps drag offset to max scroll
      scrollTo.mockClear();
      await fireEvent(strip, "pointerDown", { button: 0, clientX: 500, pointerType: "mouse" });
      emitWindow("pointermove", { clientX: -500 });
      emitWindow("pointerup", { clientX: -500 });
      expect(scrollTo).toHaveBeenCalledWith({ animated: false, x: longDays.length * 64 - 8 - 320 });

      // Small jitter <= 6px still selects
      jest.runOnlyPendingTimers();
      await fireEvent(strip, "pointerDown", { button: 0, clientX: 200, pointerType: "mouse" });
      emitWindow("pointermove", { clientX: 195 });
      emitWindow("pointerup", { clientX: 195 });
      await fireEvent.press(view.getByTestId("calendar-strip-day-2026-08-19"));
      expect(onSelectDate).toHaveBeenCalledWith("2026-08-19");

      // Touch pointer is ignored, and plain scroll never selects a day
      scrollTo.mockClear();
      onSelectDate.mockClear();
      await fireEvent(strip, "pointerDown", { button: 0, clientX: 200, pointerType: "touch" });
      emitWindow("pointermove", { clientX: 100 });
      emitWindow("pointerup", { clientX: 100 });
      await fireEvent.scroll(strip, { nativeEvent: { contentOffset: { x: 9999, y: 0 } } });
      expect(scrollTo).not.toHaveBeenCalled();
      expect(onSelectDate).not.toHaveBeenCalled();

      // Clamped scrollXRef starts subsequent drag from real max, not 9999
      await fireEvent(strip, "pointerDown", { button: 0, clientX: 200, pointerType: "mouse" });
      emitWindow("pointermove", { clientX: 220 });
      emitWindow("pointerup", { clientX: 220 });
      expect(scrollTo).toHaveBeenCalledWith({ animated: false, x: longDays.length * 64 - 8 - 320 - 20 });

      // Unmount while dragging cleans up window listeners
      await fireEvent(strip, "pointerDown", { button: 0, clientX: 200, pointerType: "mouse" });
      expect(listeners.get("pointermove")?.size).toBe(1);
      await view.unmount();
      expect(listeners.get("pointermove")?.size).toBe(0);
      expect(listeners.get("pointerup")?.size).toBe(0);
      expect(listeners.get("pointercancel")?.size).toBe(0);
    } finally {
      if (hadWindow) {
        Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow, writable: true });
      } else {
        delete (globalThis as { window?: unknown }).window;
      }
    }
  });

  it("uses day count for content width when the list changes from 91 days to a clipped list", async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo").mockImplementation(() => undefined);
    scrollTo.mockClear();
    const makeDays = (count: number) =>
      Array.from({ length: count }, (_, i) => {
        const date = new Date(Date.UTC(2026, 7, 1 + i, 12)).toISOString().slice(0, 10);
        return { date, dayNumber: date.slice(8, 10), weekdayLabel: "DAY" };
      });

    const days91 = makeDays(91);
    const view = await render(
      React.createElement(CalendarStrip, {
        autoCenter: true, days: days91, selectedDate: days91[45].date, onSelectDate: jest.fn(), testID: "strip",
      }),
    );

    const strip = view.getByTestId("strip");
    await fireEvent(strip, "layout", { nativeEvent: { layout: { width: 320 } } });
    await fireEvent(strip, "contentSizeChange", 91 * 64 - 8, 64);
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));

    scrollTo.mockClear();
    const days30 = makeDays(30);
    await view.rerender(
      React.createElement(CalendarStrip, {
        autoCenter: true, days: days30, selectedDate: days30[29].date, onSelectDate: jest.fn(), testID: "strip",
      }),
    );
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
    expect(scrollTo).toHaveBeenCalledWith({ animated: false, x: 30 * 64 - 8 - 320 });

    // Late onContentSizeChange with matching width does not trigger a second scrollTo
    await fireEvent(strip, "contentSizeChange", 30 * 64 - 8, 64);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("waits for onLayout when onContentSizeChange fires first", async () => {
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
    await fireEvent(strip, "contentSizeChange", 20 * 64 - 8, 64);
    expect(scrollTo).not.toHaveBeenCalled();

    await fireEvent(strip, "layout", { nativeEvent: { layout: { width: 320 } } });
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
    expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, x: 9 * 64 + 28 - 160 });
  });
});
