import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/availability/staff-api", () => ({ checkStaffBooking: jest.fn(), listStaffDaySlots: jest.fn() }));
jest.mock("../../src/features/availability/api", () => ({ getAvailableSlots: jest.fn().mockResolvedValue([{ endsAt: "2099-01-05T12:30:00Z", localDate: "2099-01-05", localTime: "09:00", startsAt: "2099-01-05T12:00:00Z" }]) }));

import { checkStaffBooking, listStaffDaySlots } from "../../src/features/availability/staff-api";
import { getAvailableSlots } from "../../src/features/availability/api";
import { TimeStep } from "../../src/features/availability/steps";
import i18n from "../../src/i18n";
import { localDateTimeToInstant } from "../../src/lib/dates/shop-time";

const slots = [
  { endsAt: "2099-01-05T12:30:00Z", localDate: "2099-01-05", localTime: "09:00", occupantCount: 0, occupantFirstName: null, occupied: false, startsAt: "2099-01-05T12:00:00Z", touchesAt: null },
  { endsAt: "2099-01-05T13:00:00Z", localDate: "2099-01-05", localTime: "09:30", occupantCount: 1, occupantFirstName: "Ana", occupied: true, startsAt: "2099-01-05T12:30:00Z", touchesAt: null },
  { endsAt: "2099-01-05T13:30:00Z", localDate: "2099-01-05", localTime: "10:00", occupantCount: 2, occupantFirstName: "Bruno", occupied: true, startsAt: "2099-01-05T13:00:00Z", touchesAt: null },
  // Free start, but the service (until 11:15) would run into the appointment at 11:30.
  { endsAt: "2099-01-05T14:15:00Z", localDate: "2099-01-05", localTime: "10:45", occupantCount: 0, occupantFirstName: null, occupied: false, startsAt: "2099-01-05T13:45:00Z", touchesAt: "2099-01-05T14:30:00Z" },
];

function show(props: Record<string, unknown> = {}) {
  const onContinue = jest.fn();
  const onSelect = jest.fn();
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
  const view = render(React.createElement(QueryClientProvider, { client }, React.createElement(TimeStep, { localDate: "2099-01-05", onContinue, onSelect, professionalId: "p1", professionalServiceId: "ps1", startsAt: null, staff: true, testID: "continue", ...props } as never)));

  return { onContinue, onSelect, view };
}

describe("TimeStep for the staff", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getAvailableSlots).mockReset().mockResolvedValue([{ endsAt: "2099-01-05T12:30:00Z", localDate: "2099-01-05", localTime: "09:00", startsAt: "2099-01-05T12:00:00Z" }]);
    jest.mocked(listStaffDaySlots).mockResolvedValue(slots);
    jest.mocked(checkStaffBooking).mockResolvedValue([]);
  });

  it("a free slot selects with no override", async () => {
    const { onContinue, onSelect, view } = show();

    await fireEvent.press(await (await view).findByTestId("time-slot-09:00"));
    expect(onSelect).toHaveBeenCalledWith("2099-01-05T12:00:00Z", false);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("the busy times start hidden: the grid is the customer grid, with no names and no legend, and the staff list is not read", async () => {
    const { view } = show();
    const screen = await view;

    expect(await screen.findByTestId("time-slot-09:00")).toBeTruthy();
    expect(screen.queryByTestId("time-slot-09:30")).toBeNull();
    expect(screen.queryByText("Ana")).toBeNull();
    expect(screen.queryByTestId("staff-busy-legend")).toBeNull();
    expect(listStaffDaySlots).not.toHaveBeenCalled();
  });

  it("a free start that only runs into the next appointment looks free, and asks with the specific message", async () => {
    const { onContinue, onSelect, view } = show();
    const screen = await view;

    await fireEvent(await screen.findByTestId("show-busy-toggle"), "valueChange", true);
    await fireEvent.press(await screen.findByTestId("time-slot-10:45"));
    expect(screen.getByText("This service runs until 11:15 and touches the appointment at 11:30. Book anyway?")).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("override-confirm"));
    expect(onSelect).toHaveBeenCalledWith("2099-01-05T13:45:00Z", true);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it("an occupied slot shows who is there, and asks before it is selected", async () => {
    const { onContinue, onSelect, view } = show();
    const screen = await view;

    await fireEvent(await screen.findByTestId("show-busy-toggle"), "valueChange", true);
    expect(await screen.findByText("Ana")).toBeTruthy();
    expect(screen.getByText("2 customers")).toBeTruthy();
    expect(screen.getByTestId("staff-busy-legend")).toBeTruthy();
    expect(screen.getByText("Busy — tap to book anyway")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("time-slot-09:30"));
    expect(screen.getByText("This time already has an appointment. Book anyway?")).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("override-cancel"));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onContinue).not.toHaveBeenCalled();
    expect(screen.queryByText("This time already has an appointment. Book anyway?")).toBeNull();

    await fireEvent.press(screen.getByTestId("time-slot-09:30"));
    await fireEvent.press(screen.getByTestId("override-confirm"));
    expect(onSelect).toHaveBeenCalledWith("2099-01-05T12:30:00Z", true);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it("Another time: a 5-minute start outside the hours is confirmed first, a free one is selected at once", async () => {
    const { onContinue, onSelect, view } = show();
    const screen = await view;

    await fireEvent.press(await screen.findByTestId("other-time-open"));
    expect(screen.getByTestId("other-time-use")).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId("other-time-input"), "0733");
    expect(screen.getByTestId("other-time-use")).toBeDisabled();
    expect(screen.getByText("Use 5-minute steps, for example 07:35.")).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId("other-time-input"), "0735");
    jest.mocked(checkStaffBooking).mockResolvedValueOnce(["outside_hours"]);
    await fireEvent.press(screen.getByTestId("other-time-use"));
    expect(await screen.findByText("Outside opening hours. Book anyway?")).toBeTruthy();
    expect(checkStaffBooking).toHaveBeenCalledWith({}, expect.objectContaining({ professionalId: "p1", professionalServiceId: "ps1", startsAt: expect.any(String) }));
    await fireEvent.press(screen.getByTestId("override-confirm"));
    expect(onSelect).toHaveBeenCalledWith(localDateTimeToInstant("2099-01-05", "07:35").toISOString(), true);
    expect(onContinue).toHaveBeenCalledTimes(1);

    jest.mocked(checkStaffBooking).mockResolvedValueOnce([]);
    await fireEvent.changeText(screen.getByTestId("other-time-input"), "0840");
    await fireEvent.press(screen.getByTestId("other-time-use"));
    await waitFor(() => expect(onSelect).toHaveBeenLastCalledWith(localDateTimeToInstant("2099-01-05", "08:40").toISOString(), false));
  });

  it("occupied and outside the hours together say both in one question", async () => {
    const { view } = show();
    const screen = await view;

    await fireEvent.press(await screen.findByTestId("other-time-open"));
    await fireEvent.changeText(screen.getByTestId("other-time-input"), "0735");
    jest.mocked(checkStaffBooking).mockResolvedValueOnce(["occupied", "outside_hours"]);
    await fireEvent.press(screen.getByTestId("other-time-use"));
    expect(await screen.findByText("This time already has an appointment and is outside opening hours. Book anyway?")).toBeTruthy();
  });

  it("the customer's step never reads the staff list and has no Another time", async () => {
    const { view } = show({ staff: false });
    const screen = await view;

    expect(await screen.findByTestId("time-slot-09:00")).toBeTruthy();
    expect(listStaffDaySlots).not.toHaveBeenCalled();
    expect(screen.queryByTestId("other-time-open")).toBeNull();
    expect(screen.queryByTestId("staff-busy-legend")).toBeNull();
  });

  it("a day with no times at all (closed or blocked) opens with Another time already open; a day with times does not", async () => {
    jest.mocked(getAvailableSlots).mockResolvedValueOnce([]);
    const closed = await show().view;

    expect(await closed.findByTestId("other-time-input")).toBeTruthy();

    const open = await show().view;

    expect(await open.findByTestId("time-slot-09:00")).toBeTruthy();
    expect(open.queryByTestId("other-time-input")).toBeNull();
  });

  it("today, with every time already past: it says so, opens nothing by itself and offers no busy toggle; another day keeps the generic state", async () => {
    jest.useFakeTimers({ advanceTimers: true, now: new Date("2099-01-05T23:50:00-03:00") });
    try {
      jest.mocked(getAvailableSlots).mockResolvedValue([]);
      const past = [{ ...slots[0], touchesAt: null }];
      jest.mocked(listStaffDaySlots).mockResolvedValue(past);
      const today = await show().view;

      expect(await today.findByText("Today's times have passed")).toBeTruthy();
      expect(today.getByText("Pick another day.")).toBeTruthy();
      expect(today.queryByTestId("other-time-input")).toBeNull();
      expect(today.queryByTestId("show-busy-toggle")).toBeNull();

      jest.setSystemTime(new Date("2099-01-04T23:50:00-03:00"));
      const other = await show().view;

      expect(await other.findByText("No times available this day")).toBeTruthy();
      expect(other.queryByText("Today's times have passed")).toBeNull();
      expect(await other.findByTestId("other-time-input")).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it("today with times left (all busy) keeps the current behaviour", async () => {
    jest.useFakeTimers({ advanceTimers: true, now: new Date("2099-01-05T08:00:00-03:00") });
    try {
      jest.mocked(getAvailableSlots).mockResolvedValue([]);
      const screen = await show().view;

      expect(await screen.findByText("No times available this day")).toBeTruthy();
      expect(screen.queryByText("Today's times have passed")).toBeNull();
      expect(screen.getByTestId("show-busy-toggle")).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it("the legend only shows when at least one time is busy", async () => {
    jest.mocked(listStaffDaySlots).mockResolvedValue([slots[0]]);
    const { view } = show();
    const screen = await view;

    expect(await screen.findByTestId("time-slot-09:00")).toBeTruthy();
    expect(screen.queryByTestId("staff-busy-legend")).toBeNull();
  });
});
