import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockParams = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual("react").useEffect(callback, [callback]),
  useLocalSearchParams: () => mockParams(),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: { rpc: mockRpc } }) }));
jest.mock("../../src/features/booking/use-booking-shop-id", () => ({ useBookingShopId: () => "shop-1" }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/components/domain/StepIndicator", () => ({ StepIndicator: () => null }));

import BookTimeScreen from "../../app/(customer)/(tabs)/book/time";
import { getAvailableSlots } from "../../src/features/availability/api";
import { TimeStep } from "../../src/features/availability/steps";
import i18n from "../../src/i18n";

// What the database really answers: every free time of the day, the ones already behind us included (get_available_slots has no clock filter).
const row = (date: string, time: string) => ({ ends_at: `${date}T${time}:00-03:00`, local_date: date, local_time: `${time}:00`, starts_at: `${date}T${time}:00-03:00` });
const DAY = "2099-01-05";
const TIMES = ["09:00", "12:00", "17:30"];
const PASSED = "Today's times have passed";
const GENERIC = "No times available this day";

const answer = (date: string) => (name: string) => Promise.resolve({
  data: name === "get_available_slots" ? TIMES.map((time) => row(date, time)) : TIMES.map((time) => ({ ...row(date, time), occupant_count: 0, occupant_first_name: null, occupied: false, touches_at: null })),
  error: null,
});

function show(element: React.ReactElement) {
  return render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, element));
}

const screens = {
  customer: (date: string) => {
    mockParams.mockReturnValue({ localDate: date, professionalId: "p1", professionalServiceId: "ps1" });

    return React.createElement(BookTimeScreen);
  },
  staff: (date: string) => React.createElement(TimeStep, { localDate: date, onContinue: jest.fn(), onSelect: jest.fn(), professionalId: "p1", professionalServiceId: "ps1", staff: true, startsAt: null, testID: "continue" }),
};

beforeAll(async () => i18n.changeLanguage("en"));
beforeEach(() => mockRpc.mockReset().mockImplementation(answer(DAY)));
afterEach(() => jest.useRealTimers());

const clock = (now: string) => jest.useFakeTimers({ advanceTimers: true, now: new Date(now) });

describe("past times of today", () => {
  it("getAvailableSlots keeps only starts after now", async () => {
    clock(`${DAY}T12:00:00-03:00`);
    const slots = await getAvailableSlots({ rpc: mockRpc }, { localDate: DAY, professionalId: "p1", professionalServiceId: "ps1" });

    expect(slots.map((slot) => slot.localTime)).toEqual(["17:30"]);
  });

  describe.each(Object.keys(screens) as Array<keyof typeof screens>)("%s time step", (who) => {
    it("shows only the times still ahead", async () => {
      clock(`${DAY}T10:00:00-03:00`);
      const view = await show(screens[who](DAY));

      expect(await view.findByTestId("time-slot-12:00")).toBeTruthy();
      expect(view.getByTestId("time-slot-17:30")).toBeTruthy();
      expect(view.queryByTestId("time-slot-09:00")).toBeNull();
    });

    it("says today's times have passed when all of them did", async () => {
      clock(`${DAY}T23:00:00-03:00`);
      const view = await show(screens[who](DAY));

      expect(await view.findByText(PASSED)).toBeTruthy();
      expect(view.queryByText(GENERIC)).toBeNull();
      expect(view.queryByTestId("time-slot-09:00")).toBeNull();
      if (who === "staff") {
        expect(view.queryByTestId("show-busy-toggle")).toBeNull();
        expect(view.queryByTestId("other-time-input")).toBeNull();
      }
    });

    it("another day keeps its times", async () => {
      clock("2099-01-04T23:00:00-03:00");
      const view = await show(screens[who](DAY));

      expect(await view.findByTestId("time-slot-09:00")).toBeTruthy();
      expect(view.queryByText(PASSED)).toBeNull();
    });
  });
});
