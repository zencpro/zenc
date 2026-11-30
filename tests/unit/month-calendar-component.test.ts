import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView, State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";

import { MonthCalendar } from "../../src/components/domain/MonthCalendar";

// today = Mon 2026-09-28, so the bookable window ends on 2026-10-28.
// Gesture Handler 3 requires the detector to sit under the root view, as it does in the app (app/_layout.tsx).
function calendar(props: { onSelectDate: () => void; selectedDate: string; today: string }) {
  return React.createElement(GestureHandlerRootView, { style: { flex: 1 } }, React.createElement(MonthCalendar, props));
}

function renderCalendar(onSelectDate = jest.fn(), selectedDate = "2026-09-28") {
  return render(calendar({ onSelectDate, selectedDate, today: "2026-09-28" }));
}

describe("MonthCalendar", () => {
  it("opens on the month of today with weekday columns", async () => {
    const view = await renderCalendar();

    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("September 2026");
    expect(view.getByTestId("month-calendar-day-2026-09-30")).toBeTruthy();
    expect(view.queryByTestId("month-calendar-day-2026-10-01")).toBeNull();
  });

  it("selects a bookable day", async () => {
    const onSelectDate = jest.fn();
    const view = await renderCalendar(onSelectDate);

    await fireEvent.press(view.getByTestId("month-calendar-day-2026-09-30"));

    expect(onSelectDate).toHaveBeenCalledWith("2026-09-30");
  });

  it("does not let a past day be selected", async () => {
    const onSelectDate = jest.fn();
    const view = await renderCalendar(onSelectDate);

    expect(view.getByTestId("month-calendar-day-2026-09-27")).toBeDisabled();
    await fireEvent.press(view.getByTestId("month-calendar-day-2026-09-27"));

    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it("cannot go before the current month", async () => {
    const view = await renderCalendar();

    expect(view.getByTestId("month-calendar-prev")).toBeDisabled();
  });

  it("moves to the next month, dims days past the window, and stops there", async () => {
    const view = await renderCalendar();

    await fireEvent.press(view.getByTestId("month-calendar-next"));

    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("October 2026");
    expect(view.getByTestId("month-calendar-day-2026-10-28")).not.toBeDisabled();
    expect(view.getByTestId("month-calendar-day-2026-10-29")).toBeDisabled();
    expect(view.getByTestId("month-calendar-next")).toBeDisabled();
    expect(view.getByTestId("month-calendar-prev")).not.toBeDisabled();

    await fireEvent.press(view.getByTestId("month-calendar-prev"));

    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("September 2026");
  });

  it("moves off a month that became past when today rolls over", async () => {
    const view = await renderCalendar();

    await view.rerender(calendar({ onSelectDate: jest.fn(), selectedDate: "2026-10-01", today: "2026-10-01" }));

    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("October 2026");
    expect(view.getByTestId("month-calendar-prev")).toBeDisabled();
  });

  it("marks the selected day for assistive technology", async () => {
    const view = await renderCalendar(jest.fn(), "2026-09-30");

    expect(view.getByTestId("month-calendar-day-2026-09-30").props.accessibilityState).toMatchObject({ selected: true });
    expect(view.getByTestId("month-calendar-day-2026-09-29").props.accessibilityState).toMatchObject({ selected: false });
  });

  it("labels the title and month buttons in the device language", async () => {
    const i18n = jest.requireActual("../../src/i18n").default;

    await i18n.changeLanguage("pt");
    try {
      const view = await renderCalendar();

      expect(view.getByTestId("month-calendar-title")).toHaveTextContent("Setembro de 2026");
      expect(view.getByTestId("month-calendar-next").props.accessibilityLabel).toBe("Próximo mês");
      expect(view.getByTestId("month-calendar-prev").props.accessibilityLabel).toBe("Mês anterior");
      view.unmount();
    } finally {
      await i18n.changeLanguage("en");
    }
  });
});

// The swipe is a native pan (inside the Android pager a JS responder is cancelled after ~8 dp) that moves a strip of
// month pages with the finger. The strip's translateX is 0 on the first month and -PAGE on the second.
const PAGE = 300;

async function renderMeasured(onSelectDate = jest.fn()) {
  const view = await renderCalendar(onSelectDate);

  await act(async () => {
    fireEvent(view.getByTestId("month-calendar-viewport"), "layout", { nativeEvent: { layout: { height: 300, width: PAGE, x: 0, y: 0 } } });
  });

  return view;
}

function stripX(view: Awaited<ReturnType<typeof renderMeasured>>) {
  const style = StyleSheet.flatten(view.getByTestId("month-pages").props.style) as { transform: { translateX: number }[] };

  return style.transform[0].translateX;
}

// Plays a whole pan the way gesture-handler reports it; `end` is how it finishes.
async function drag(translationX: number, options: { end?: "end" | "cancel"; velocityX?: number } = {}) {
  const { end = "end", velocityX = 0 } = options;

  await act(async () => {
    fireGestureHandler(getByGestureTestId("month-swipe"), [
      { state: State.BEGAN },
      { state: State.ACTIVE, translationX: 0, translationY: 0, velocityX: 0 },
      { state: State.ACTIVE, translationX, translationY: 4, velocityX },
      { state: end === "end" ? State.END : State.CANCELLED, translationX, translationY: 4, velocityX },
    ]);
  });
}

// fireGestureHandler always closes the gesture, so the middle of a drag is reached through the gesture's own callbacks.
// `claimed` is how far the finger had already moved when the pan took over (the claim distance).
async function dragMidway(translationX: number, claimed = 0) {
  const { handlers } = getByGestureTestId("month-swipe") as unknown as {
    handlers: { onStart: (event: unknown) => void; onUpdate: (event: unknown) => void };
  };

  await act(async () => {
    handlers.onStart({ translationX: claimed });
    handlers.onUpdate({ translationX });
  });
}

describe("MonthCalendar swipe", () => {
  it("lays the months side by side once it is measured", async () => {
    const view = await renderMeasured();

    expect(view.getByTestId("month-calendar-day-2026-09-30")).toBeTruthy();
    // The next month is already there, off screen and hidden from assistive technology.
    expect(view.getByTestId("month-calendar-day-2026-10-05", { includeHiddenElements: true })).toBeTruthy();
    expect(view.queryByTestId("month-calendar-day-2026-10-05")).toBeNull();
    expect(stripX(view)).toBe(0);
  });

  it("follows the finger while dragging", async () => {
    const view = await renderMeasured();

    await dragMidway(-100);

    expect(stripX(view)).toBe(-100);
    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("September 2026");
  });

  it("does not jump by the distance the finger moved before the pan took over", async () => {
    const view = await renderMeasured();

    await fireEvent.press(view.getByTestId("month-calendar-next"));

    // The finger had moved 12 px when the pan took over, then 50 px more to the right: the strip moves by those 50 only.
    await dragMidway(62, 12);

    expect(stripX(view)).toBe(-PAGE + 50);
  });

  it("hides the neighbouring months from assistive technology with aria-hidden", async () => {
    const view = await renderMeasured();
    const hidden = (month: string) => view.getByTestId(`month-page-${month}`, { includeHiddenElements: true }).props["aria-hidden"];

    expect(hidden("2026-09")).toBe(false);
    expect(hidden("2026-10")).toBe(true);

    await fireEvent.press(view.getByTestId("month-calendar-next"));

    expect(hidden("2026-09")).toBe(true);
    expect(hidden("2026-10")).toBe(false);
  });

  it("finishes the change to the next month past 30% of a page", async () => {
    const view = await renderMeasured();

    await drag(-120);

    expect(stripX(view)).toBe(-PAGE);
    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("October 2026");
    expect(view.getByTestId("month-calendar-next")).toBeDisabled();
  });

  it("snaps back from a short drag", async () => {
    const view = await renderMeasured();

    await drag(-40);

    expect(stripX(view)).toBe(0);
    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("September 2026");
  });

  it("changes month on a quick flick even when the drag is short", async () => {
    const view = await renderMeasured();

    await drag(-30, { velocityX: -900 });

    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("October 2026");
  });

  it("goes back to the previous month when dragged right", async () => {
    const view = await renderMeasured();

    await fireEvent.press(view.getByTestId("month-calendar-next"));
    await drag(130);

    expect(stripX(view)).toBe(0);
    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("September 2026");
  });

  it("resists past the first month and stays there", async () => {
    const view = await renderMeasured();

    await dragMidway(100);
    expect(stripX(view)).toBe(25);

    await drag(100);
    expect(stripX(view)).toBe(0);
    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("September 2026");
  });

  it("resists past the last month and stays there", async () => {
    const view = await renderMeasured();

    await fireEvent.press(view.getByTestId("month-calendar-next"));
    await dragMidway(-100);
    expect(stripX(view)).toBe(-PAGE - 25);

    await drag(-100);
    expect(stripX(view)).toBe(-PAGE);
    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("October 2026");
  });

  it("snaps back when the gesture is cancelled", async () => {
    const view = await renderMeasured();

    await drag(-120, { end: "cancel" });

    expect(stripX(view)).toBe(0);
    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("September 2026");
  });

  it("slides the strip when a month arrow is pressed", async () => {
    const view = await renderMeasured();

    await fireEvent.press(view.getByTestId("month-calendar-next"));
    expect(stripX(view)).toBe(-PAGE);

    await fireEvent.press(view.getByTestId("month-calendar-prev"));
    expect(stripX(view)).toBe(0);
  });

  it("still selects a day of the month in view", async () => {
    const onSelectDate = jest.fn();
    const view = await (async () => {
      const rendered = await renderCalendar(onSelectDate);

      await act(async () => {
        fireEvent(rendered.getByTestId("month-calendar-viewport"), "layout", { nativeEvent: { layout: { height: 300, width: PAGE, x: 0, y: 0 } } });
      });

      return rendered;
    })();

    await fireEvent.press(view.getByTestId("month-calendar-day-2026-09-30"));

    expect(onSelectDate).toHaveBeenCalledWith("2026-09-30");
  });
});

// With a mouse the browser sends a click whenever the button goes down and up on the same element, and the strip follows the pointer, so a day that was
// under the pointer when the drag started is under it again when it ends: the swipe would select that day.
describe("a swipe that starts on a day", () => {
  it("does not select a day when the pointer comes back up on it", async () => {
    const onSelectDate = jest.fn();
    const view = await renderMeasured(onSelectDate);

    await drag(-120);
    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("October 2026");
    // the click the browser sends after the drag
    await fireEvent.press(view.getByTestId("month-calendar-day-2026-10-05"));

    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it("does not explain an unavailable day either", async () => {
    const view = await render(React.createElement(GestureHandlerRootView, { style: { flex: 1 } }, React.createElement(MonthCalendar, { onSelectDate: jest.fn(), selectedDate: "2026-09-28", today: "2026-09-28", unavailableDates: ["2026-10-05"] })));

    await act(async () => {
      fireEvent(view.getByTestId("month-calendar-viewport"), "layout", { nativeEvent: { layout: { height: 300, width: PAGE, x: 0, y: 0 } } });
    });
    await drag(-120);
    await fireEvent.press(view.getByTestId("month-calendar-day-2026-10-05"));

    expect(view.queryByTestId("month-calendar-unavailable-message")).toBeNull();
  });

  it("selects again on the next plain tap", async () => {
    const onSelectDate = jest.fn();
    const view = await renderMeasured(onSelectDate);

    await drag(-120);
    await fireEvent.press(view.getByTestId("month-calendar-day-2026-10-05"));
    // the next touch begins and never becomes a pan
    await act(async () => {
      (getByGestureTestId("month-swipe") as unknown as { handlers: { onBegin: (event: unknown) => void } }).handlers.onBegin({});
    });
    await fireEvent.press(view.getByTestId("month-calendar-day-2026-10-05"));

    expect(onSelectDate).toHaveBeenCalledWith("2026-10-05");
  });

  it("a tap that never became a swipe selects", async () => {
    const onSelectDate = jest.fn();
    const view = await renderMeasured(onSelectDate);

    await fireEvent.press(view.getByTestId("month-calendar-day-2026-09-30"));

    expect(onSelectDate).toHaveBeenCalledWith("2026-09-30");
  });
});
