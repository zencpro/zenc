import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Platform, ScrollView } from "react-native";

import { AgendaDayPicker } from "../../src/components/domain/AgendaDayPicker";
import i18n from "../../src/i18n";
import { addLocalDays } from "../../src/lib/dates/calendar-strip-days";

const TODAY = "2026-10-15";

function getStripDays(view: Awaited<ReturnType<typeof render>>): string[] {
  const row = view.getByTestId("agenda-date-strip-row");
  const children = React.Children.toArray(row.props.children) as React.ReactElement[];
  return children.map((child) => String(child.key).replace(/^\.\$/, ""));
}

describe("AgendaDayPicker", () => {
  const originalOS = Platform.OS;

  beforeAll(async () => i18n.changeLanguage("en"));

  afterEach(() => {
    Object.defineProperty(Platform, "OS", { configurable: true, value: originalOS });
    jest.restoreAllMocks();
  });

  it("renders the strip above the DateField and hides 'Back to today' on today", async () => {
    const view = await render(
      React.createElement(AgendaDayPicker, {
        onChange: jest.fn(),
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    const container = view.getByTestId("agenda-day-picker");
    const json = JSON.stringify(container.toJSON());
    expect(json.indexOf('"testID":"agenda-date-strip"')).toBeGreaterThan(-1);
    expect(json.indexOf('"testID":"agenda-date-box"')).toBeGreaterThan(json.indexOf('"testID":"agenda-date-strip"'));
    expect(view.queryByTestId("agenda-today")).toBeNull();
    expect(view.queryByText("Agenda date")).toBeNull();
    expect(view.getByTestId("agenda-date").props.accessibilityLabel).toContain("Agenda date");
  });

  it("shows 'Back to today' when another day is selected and jumps back on press", async () => {
    const onChange = jest.fn();
    const view = await render(
      React.createElement(AgendaDayPicker, {
        onChange,
        selectedDate: "2026-10-10",
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    const backButton = view.getByTestId("agenda-today");
    expect(view.getByText("Back to today")).toBeTruthy();

    await fireEvent.press(backButton);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(TODAY));
  });

  it("keeps strip, DateField arrows, and CalendarPopup in sync", async () => {
    const onChange = jest.fn();
    const view = await render(
      React.createElement(AgendaDayPicker, {
        markedDates: ["2026-10-18"],
        onChange,
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    // Strip dot and tap
    expect(view.getByTestId("calendar-strip-day-2026-10-18-dot")).toBeTruthy();
    await fireEvent.press(view.getByTestId("calendar-strip-day-2026-10-18"));
    expect(onChange).toHaveBeenLastCalledWith("2026-10-18");

    // DateField arrow
    await fireEvent.press(view.getByTestId("agenda-date-next"));
    expect(onChange).toHaveBeenLastCalledWith("2026-10-16");

    // CalendarPopup dot and tap
    await fireEvent.press(view.getByTestId("agenda-date"));
    expect(view.getByTestId("date-picker-day-2026-10-18-dot")).toBeTruthy();
    await fireEvent.press(view.getByTestId("date-picker-day-2026-10-20"));
    expect(onChange).toHaveBeenLastCalledWith("2026-10-20");
  });

  it("allows past days freely when minDate is omitted", async () => {
    const onChange = jest.fn();
    const view = await render(
      React.createElement(AgendaDayPicker, {
        onChange,
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    expect(view.getByTestId("agenda-date-prev")).not.toBeDisabled();
    await fireEvent.press(view.getByTestId("agenda-date-prev"));
    expect(onChange).toHaveBeenCalledWith("2026-10-14");

    await fireEvent.press(view.getByTestId("agenda-date"));
    expect(view.getByTestId("date-picker-day-2026-10-01")).not.toBeDisabled();
  });

  it("handles windowDays = 1 and windowDays = 365", async () => {
    const oneDayMax = addLocalDays(TODAY, 1);
    const shortView = await render(
      React.createElement(AgendaDayPicker, {
        maxDate: oneDayMax,
        onChange: jest.fn(),
        selectedDate: oneDayMax,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    expect(shortView.getByTestId("agenda-date-next")).toBeDisabled();
    const shortDays = getStripDays(shortView);
    expect(shortDays[shortDays.length - 1]).toBe(oneDayMax);

    const longMax = addLocalDays(TODAY, 365);
    const longView = await render(
      React.createElement(AgendaDayPicker, {
        maxDate: longMax,
        onChange: jest.fn(),
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    expect(longView.getByTestId("agenda-date-next")).not.toBeDisabled();
    const longDays = getStripDays(longView);
    expect(longDays[longDays.length - 1]).toBe(addLocalDays(TODAY, 45));
  });

  it("allows beyondWindowDates while disabling gap days in strip and popup, and jumps over gaps with arrows", async () => {
    const maxDate = "2026-10-18";
    const beyond1 = "2026-10-25";
    const beyond2 = "2026-11-02";
    const onChange = jest.fn();

    const view = await render(
      React.createElement(AgendaDayPicker, {
        beyondWindowDates: [beyond1, beyond2],
        markedDates: [beyond1, beyond2],
        maxDate,
        onChange,
        selectedDate: maxDate,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    // Strip disables gap day and enables booked beyond-window day with dot
    const gapPill = view.getByTestId("calendar-strip-day-2026-10-19");
    expect(gapPill).toBeDisabled();
    expect(gapPill.props.className).toContain("opacity-40");
    expect(view.queryByTestId("calendar-strip-day-2026-10-19-dot")).toBeNull();
    expect(view.getByTestId(`calendar-strip-day-${beyond1}`)).not.toBeDisabled();
    expect(view.getByTestId(`calendar-strip-day-${beyond1}-dot`)).toBeTruthy();

    // Forward arrow from maxDate jumps directly to beyond1
    await fireEvent.press(view.getByTestId("agenda-date-next"));
    expect(onChange).toHaveBeenLastCalledWith(beyond1);

    // Rerender at beyond1: forward arrow jumps to beyond2, back arrow jumps to maxDate
    await view.rerender(
      React.createElement(AgendaDayPicker, {
        beyondWindowDates: [beyond1, beyond2],
        markedDates: [beyond1, beyond2],
        maxDate,
        onChange,
        selectedDate: beyond1,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    await fireEvent.press(view.getByTestId("agenda-date-next"));
    expect(onChange).toHaveBeenLastCalledWith(beyond2);
    await fireEvent.press(view.getByTestId("agenda-date-prev"));
    expect(onChange).toHaveBeenLastCalledWith(maxDate);

    // Rerender at beyond2: forward arrow disabled, back arrow jumps to beyond1
    await view.rerender(
      React.createElement(AgendaDayPicker, {
        beyondWindowDates: [beyond1, beyond2],
        markedDates: [beyond1, beyond2],
        maxDate,
        onChange,
        selectedDate: beyond2,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    expect(view.getByTestId("agenda-date-next")).toBeDisabled();
    await fireEvent.press(view.getByTestId("agenda-date-prev"));
    expect(onChange).toHaveBeenLastCalledWith(beyond1);

    // CalendarPopup disables gap days and enables beyondWindowDates (currently on November -> go back to October)
    await fireEvent.press(view.getByTestId("agenda-date"));
    await fireEvent.press(view.getByTestId("date-picker-prev"));
    expect(view.getByTestId("date-picker-day-2026-10-19")).toBeDisabled();
    expect(view.getByTestId(`date-picker-day-${beyond1}`)).not.toBeDisabled();
  });

  it("renders no dots when markedDates is empty (loading or error)", async () => {
    const view = await render(
      React.createElement(AgendaDayPicker, {
        markedDates: [],
        onChange: jest.fn(),
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    expect(view.queryByTestId(`calendar-strip-day-${TODAY}-dot`)).toBeNull();
    expect(view.queryByTestId("calendar-strip-day-2026-10-16-dot")).toBeNull();
  });

  it("keeps a stable 91-day anchor list, scrolls smoothly inside it, and re-anchors without animation outside or near a growable edge", async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo").mockImplementation(() => undefined);
    scrollTo.mockClear();
    const onChange = jest.fn();

    const view = await render(
      React.createElement(AgendaDayPicker, {
        onChange,
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    const strip = view.getByTestId("agenda-date-strip");
    const initialDays = getStripDays(view);
    expect(initialDays).toHaveLength(91);
    expect(initialDays[0]).toBe(addLocalDays(TODAY, -45));
    expect(initialDays[90]).toBe(addLocalDays(TODAY, 45));

    // Layout not known yet -> no scrollTo
    expect(scrollTo).not.toHaveBeenCalled();

    // Provide layout + content size -> initial center is NOT animated
    await fireEvent(strip, "layout", { nativeEvent: { layout: { width: 320 } } });
    expect(scrollTo).not.toHaveBeenCalled();
    await fireEvent(strip, "contentSizeChange", 91 * 64 - 8, 64);

    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
    expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, x: 45 * 64 + 28 - 160 });

    // Select a day inside the stable window -> same list, animated scroll
    const insideDate = addLocalDays(TODAY, 10);
    await view.rerender(
      React.createElement(AgendaDayPicker, {
        onChange,
        selectedDate: insideDate,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    expect(getStripDays(view)).toEqual(initialDays);
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ animated: true, x: 55 * 64 + 28 - 160 }));

    // Select a day < 7 days from the growable right edge -> re-anchors without animation
    const nearEdge = addLocalDays(TODAY, 40);
    await view.rerender(
      React.createElement(AgendaDayPicker, {
        onChange,
        selectedDate: nearEdge,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    const reanchoredDays = getStripDays(view);
    expect(reanchoredDays[0]).toBe(addLocalDays(nearEdge, -45));
    expect(reanchoredDays[90]).toBe(addLocalDays(nearEdge, 45));
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, x: 45 * 64 + 28 - 160 }));

    // Jump completely outside -> re-anchors without animation
    const farDate = addLocalDays(TODAY, 200);
    await view.rerender(
      React.createElement(AgendaDayPicker, {
        onChange,
        selectedDate: farDate,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    const farDays = getStripDays(view);
    expect(farDays[0]).toBe(addLocalDays(farDate, -45));
    expect(farDays[90]).toBe(addLocalDays(farDate, 45));
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, x: 45 * 64 + 28 - 160 }));
  });

  it("does not re-anchor near a clipped edge that cannot grow", async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo").mockImplementation(() => undefined);
    scrollTo.mockClear();
    const maxDate = addLocalDays(TODAY, 10);
    const view = await render(
      React.createElement(AgendaDayPicker, {
        maxDate,
        onChange: jest.fn(),
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    const strip = view.getByTestId("agenda-date-strip");
    const initialDays = getStripDays(view);
    expect(initialDays[initialDays.length - 1]).toBe(maxDate);

    await fireEvent(strip, "layout", { nativeEvent: { layout: { width: 320 } } });
    await fireEvent(strip, "contentSizeChange", initialDays.length * 64 - 8, 64);
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));

    await view.rerender(
      React.createElement(AgendaDayPicker, {
        maxDate,
        onChange: jest.fn(),
        selectedDate: maxDate,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    expect(getStripDays(view)).toEqual(initialDays);
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ animated: true })));
  });

  it("re-anchors on the left edge when < 7 days away, stays at exactly 7 days, and does not re-anchor at clipped minDate", async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, "scrollTo").mockImplementation(() => undefined);
    scrollTo.mockClear();
    const view = await render(
      React.createElement(AgendaDayPicker, {
        onChange: jest.fn(),
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );

    const strip = view.getByTestId("agenda-date-strip");
    const initialDays = getStripDays(view);
    await fireEvent(strip, "layout", { nativeEvent: { layout: { width: 320 } } });
    await fireEvent(strip, "contentSizeChange", initialDays.length * 64 - 8, 64);
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));

    // Exactly 7 days from left edge does NOT re-anchor
    const exactlySevenLeft = addLocalDays(initialDays[0], 7);
    await view.rerender(
      React.createElement(AgendaDayPicker, {
        onChange: jest.fn(),
        selectedDate: exactlySevenLeft,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    expect(getStripDays(view)).toEqual(initialDays);
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ animated: true })));

    // Exactly 7 days from right edge does NOT re-anchor
    const exactlySevenRight = addLocalDays(initialDays[initialDays.length - 1], -7);
    await view.rerender(
      React.createElement(AgendaDayPicker, {
        onChange: jest.fn(),
        selectedDate: exactlySevenRight,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    expect(getStripDays(view)).toEqual(initialDays);
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ animated: true })));

    // 6 days from left edge (< 7) re-anchors without animation
    const sixLeft = addLocalDays(initialDays[0], 6);
    await view.rerender(
      React.createElement(AgendaDayPicker, {
        onChange: jest.fn(),
        selectedDate: sixLeft,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    const reanchoredLeft = getStripDays(view);
    expect(reanchoredLeft[0]).toBe(addLocalDays(sixLeft, -45));
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ animated: false, x: 45 * 64 + 28 - 160 }));

    // Clipped minDate left edge does NOT re-anchor
    const minDate = addLocalDays(TODAY, -10);
    const clippedView = await render(
      React.createElement(AgendaDayPicker, {
        minDate,
        onChange: jest.fn(),
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    const clippedInitial = getStripDays(clippedView);
    expect(clippedInitial[0]).toBe(minDate);
    await clippedView.rerender(
      React.createElement(AgendaDayPicker, {
        minDate,
        onChange: jest.fn(),
        selectedDate: minDate,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    expect(getStripDays(clippedView)).toEqual(clippedInitial);
  });

  it("updates 'Back to today' visibility when today changes with selectedDate fixed", async () => {
    const view = await render(
      React.createElement(AgendaDayPicker, {
        onChange: jest.fn(),
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    expect(view.queryByTestId("agenda-today")).toBeNull();

    await view.rerender(
      React.createElement(AgendaDayPicker, {
        onChange: jest.fn(),
        selectedDate: TODAY,
        testID: "agenda-date",
        today: addLocalDays(TODAY, 1),
      }),
    );
    expect(view.getByTestId("agenda-today")).toBeTruthy();

    await view.rerender(
      React.createElement(AgendaDayPicker, {
        onChange: jest.fn(),
        selectedDate: TODAY,
        testID: "agenda-date",
        today: TODAY,
      }),
    );
    expect(view.queryByTestId("agenda-today")).toBeNull();
  });

  it("supports web mouse drag panning without selecting a day when moved more than 6px", async () => {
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
      const onChange = jest.fn();

      const view = await render(
        React.createElement(AgendaDayPicker, {
          onChange,
          selectedDate: TODAY,
          testID: "agenda-date",
          today: TODAY,
        }),
      );

      const strip = view.getByTestId("agenda-date-strip");
      await fireEvent(strip, "pointerDown", { button: 0, clientX: 200, pointerType: "mouse" });
      emitWindow("pointermove", { clientX: 160 });
      emitWindow("pointerup", { clientX: 160 });
      await fireEvent.press(view.getByTestId("calendar-strip-day-2026-10-16"));

      expect(scrollTo).toHaveBeenCalledWith({ animated: false, x: 40 });
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
      if (hadWindow) {
        Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow, writable: true });
      } else {
        delete (globalThis as { window?: unknown }).window;
      }
    }
  });
});
