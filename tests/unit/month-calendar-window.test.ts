import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

const mockShop = jest.fn();

jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useOptionalCurrentShop: () => mockShop() }));

import { MonthCalendar } from "../../src/components/domain/MonthCalendar";
import { AvailabilityCalendar } from "../../src/features/availability/AvailabilityCalendar";
import { resolveWindowDays } from "../../src/features/availability/booking-window";

// today = Mon 2026-09-28
const TODAY = "2026-09-28";
const wrap = (child: React.ReactElement) => React.createElement(QueryClientProvider, { client: new QueryClient() }, React.createElement(GestureHandlerRootView, { style: { flex: 1 } }, child));

async function measured(element: React.ReactElement) {
  const view = await render(wrap(element));

  await act(async () => {
    fireEvent(view.getByTestId("month-calendar-viewport"), "layout", { nativeEvent: { layout: { height: 300, width: 300, x: 0, y: 0 } } });
  });

  return view;
}

// Off-screen pages are aria-hidden: count them too.
const HIDDEN = { includeHiddenElements: true };

const cellMonths = (view: Awaited<ReturnType<typeof measured>>) => [...new Set(view.queryAllByTestId(/^month-calendar-day-/, HIDDEN).map((cell) => cell.props.testID.slice(19, 26)))].sort();

describe("MonthCalendar with a wide window", () => {
  it("keeps a page per month but renders day cells only for the visible month and its neighbours", async () => {
    const view = await measured(React.createElement(MonthCalendar, { maxDaysAhead: 365, onSelectDate: jest.fn(), selectedDate: TODAY, today: TODAY }));

    expect(view.queryAllByTestId(/^month-page-/, HIDDEN)).toHaveLength(13);
    expect(cellMonths(view)).toEqual(["2026-09", "2026-10"]);
  });

  it("renders the months around the one it moves to", async () => {
    const view = await measured(React.createElement(MonthCalendar, { maxDaysAhead: 365, onSelectDate: jest.fn(), selectedDate: TODAY, today: TODAY }));

    await fireEvent.press(view.getByTestId("month-calendar-next"));
    await fireEvent.press(view.getByTestId("month-calendar-next"));

    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("November 2026");
    expect(cellMonths(view)).toEqual(["2026-10", "2026-11", "2026-12"]);
  });

  it("reaches the last month of a 365-day window", async () => {
    const view = await measured(React.createElement(MonthCalendar, { maxDaysAhead: 365, onSelectDate: jest.fn(), selectedDate: TODAY, today: TODAY }));

    for (let step = 0; step < 12; step += 1) await fireEvent.press(view.getByTestId("month-calendar-next"));

    expect(view.getByTestId("month-calendar-title")).toHaveTextContent("September 2027");
    expect(view.getByTestId("month-calendar-next")).toBeDisabled();
    expect(view.getByTestId("month-calendar-day-2027-09-28")).not.toBeDisabled();
    expect(view.getByTestId("month-calendar-day-2027-09-29")).toBeDisabled();
  });

  it("honours a short window: day 7 is open and day 8 is not", async () => {
    const view = await measured(React.createElement(MonthCalendar, { maxDaysAhead: 7, onSelectDate: jest.fn(), selectedDate: TODAY, today: TODAY }));

    await fireEvent.press(view.getByTestId("month-calendar-next"));
    expect(view.getByTestId("month-calendar-day-2026-10-05")).not.toBeDisabled();
    expect(view.getByTestId("month-calendar-day-2026-10-06")).toBeDisabled();
  });
});

describe("AvailabilityCalendar", () => {
  const selection = { calendar: { onSelectDate: jest.fn(), onVisibleMonthChange: jest.fn(), selectedDate: TODAY, unavailableDates: [] }, canContinue: true };

  it("uses the shop's window", async () => {
    mockShop.mockReturnValue({ shop: { bookingWindowDays: 7 } });
    const view = await measured(React.createElement(AvailabilityCalendar, { selection, today: TODAY }));

    await fireEvent.press(view.getByTestId("month-calendar-next"));
    expect(view.getByTestId("month-calendar-day-2026-10-05")).not.toBeDisabled();
    expect(view.getByTestId("month-calendar-day-2026-10-06")).toBeDisabled();
  });

  it("falls back to 30 days while the shop is not loaded", async () => {
    mockShop.mockReturnValue({ shop: null });
    const view = await measured(React.createElement(AvailabilityCalendar, { selection, today: TODAY }));

    await fireEvent.press(view.getByTestId("month-calendar-next"));
    expect(view.getByTestId("month-calendar-day-2026-10-28")).not.toBeDisabled();
    expect(view.getByTestId("month-calendar-day-2026-10-29")).toBeDisabled();
  });
});

describe("resolveWindowDays", () => {
  it("takes the shop's value, or 30", () => {
    expect(resolveWindowDays({ bookingWindowDays: 90 })).toBe(90);
    expect(resolveWindowDays(null)).toBe(30);
    expect(resolveWindowDays(undefined)).toBe(30);
  });
});
