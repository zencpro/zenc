import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const SHOP_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_USER_ID = "owner-user-1";
const OWNER_PRO_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_PRO_ID = "33333333-3333-4333-8333-333333333333";

let mockSession: { user: { id: string } } | null = { user: { id: OWNER_USER_ID } };

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({}) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ session: mockSession, supabase: { marker: "sb" } }),
}));
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: SHOP_ID, error: null, isLoading: false, refetch: jest.fn() }) }));
jest.mock("../../src/features/appointments/agenda-query", () => ({ listOwnerAgenda: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/features/professionals/api", () => ({
  listOwnerProfessionals: jest.fn(),
  listShopLunchBreaks: jest.fn(),
  setMyLunchBreak: jest.fn(),
}));
jest.mock("../../src/features/schedule/api", () => ({
  createScheduleOverride: jest.fn(),
  createWorkingPeriod: jest.fn(),
  deleteScheduleOverride: jest.fn(),
  deleteWorkingPeriod: jest.fn(),
  listOwnerScheduleOverrides: jest.fn().mockResolvedValue([]),
  listOwnerWorkingPeriods: jest.fn().mockResolvedValue([]),
}));

import OwnerScheduleScreen from "../../app/(owner)/schedule";
import { listOwnerProfessionals, listShopLunchBreaks, setMyLunchBreak } from "../../src/features/professionals/api";
import { LunchBreakCard } from "../../src/features/schedule/LunchBreakCard";
import i18n from "../../src/i18n";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}

function makeClient() {
  return new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
}

describe("LunchBreakCard", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession = { user: { id: OWNER_USER_ID } };
    jest.mocked(setMyLunchBreak).mockResolvedValue(undefined as never);
    jest.mocked(listOwnerProfessionals).mockResolvedValue([]);
    jest.mocked(listShopLunchBreaks).mockResolvedValue([]);
  });

  it("keeps typed start and end when late lunch prop arrives", async () => {
    const client = makeClient();
    const onFeedback = jest.fn();
    const view = await render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(LunchBreakCard, { lunch: null, onFeedback, testID: "lunch-card" }),
      ),
    );

    await fireEvent.changeText(view.getByTestId("lunch-start"), "11:30");
    await fireEvent.changeText(view.getByTestId("lunch-end"), "12:30");
    await view.rerender(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(LunchBreakCard, { lunch: { end: "14:00", start: "13:00" }, onFeedback, testID: "lunch-card" }),
      ),
    );

    expect(view.getByTestId("lunch-start").props.value).toBe("11:30");
    expect(view.getByTestId("lunch-end").props.value).toBe("12:30");
  });

  it("clears typed values only after invalidations settle on save", async () => {
    const client = makeClient();
    const pending = deferred<void>();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries").mockImplementation((filters) => {
      if (Array.isArray(filters?.queryKey) && filters.queryKey[0] === "owner-lunch") return pending.promise;

      return Promise.resolve();
    });
    const onFeedback = jest.fn();
    const view = await render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(LunchBreakCard, { lunch: { end: "13:00", start: "12:00" }, onFeedback }),
      ),
    );

    await fireEvent.changeText(view.getByTestId("lunch-start"), "11:30");
    await fireEvent.changeText(view.getByTestId("lunch-end"), "12:30");
    await fireEvent.press(view.getByTestId("lunch-save"));

    await waitFor(() => expect(onFeedback).toHaveBeenCalledWith(i18n.t("professional.availability.lunchSaved"), "success"));
    expect(view.getByTestId("lunch-start").props.value).toBe("11:30");
    expect(view.getByTestId("lunch-end").props.value).toBe("12:30");

    // Simulate refreshed lunch prop arriving before clearing typed.
    await view.rerender(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(LunchBreakCard, { lunch: { end: "12:30", start: "11:30" }, onFeedback }),
      ),
    );
    pending.resolve();

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-lunch"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-lunch"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["professional-slots"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["available-slots"] });
    });
    expect(view.getByTestId("lunch-start").props.value).toBe("11:30");
    expect(view.getByTestId("lunch-end").props.value).toBe("12:30");

    // After typed is cleared, changing prop directly reflects server data again.
    await view.rerender(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(LunchBreakCard, { lunch: { end: "15:00", start: "14:00" }, onFeedback }),
      ),
    );
    expect(view.getByTestId("lunch-start").props.value).toBe("14:00");
    expect(view.getByTestId("lunch-end").props.value).toBe("15:00");
  });

  it("validates HH:MM and start < end, saves, and invalidates all lunch and slot keys", async () => {
    const client = makeClient();
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    const onFeedback = jest.fn();
    const view = await render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(LunchBreakCard, { lunch: null, onFeedback }),
      ),
    );

    expect(view.getByTestId("lunch-save")).toBeDisabled();
    expect(view.queryByTestId("lunch-remove")).toBeNull();

    await fireEvent.changeText(view.getByTestId("lunch-start"), "12:0");
    await fireEvent.changeText(view.getByTestId("lunch-end"), "13:00");
    expect(view.getByTestId("lunch-save")).toBeDisabled();

    await fireEvent.changeText(view.getByTestId("lunch-start"), "13:00");
    await fireEvent.changeText(view.getByTestId("lunch-end"), "13:00");
    expect(view.getByTestId("lunch-save")).toBeDisabled();

    await fireEvent.changeText(view.getByTestId("lunch-start"), "14:00");
    await fireEvent.changeText(view.getByTestId("lunch-end"), "13:00");
    expect(view.getByTestId("lunch-save")).toBeDisabled();

    await fireEvent.changeText(view.getByTestId("lunch-start"), "12:00");
    await fireEvent.changeText(view.getByTestId("lunch-end"), "13:00");
    expect(view.getByTestId("lunch-save")).not.toBeDisabled();

    await fireEvent.press(view.getByTestId("lunch-save"));
    await waitFor(() => expect(setMyLunchBreak).toHaveBeenCalledWith({ marker: "sb" }, { end: "13:00", start: "12:00" }));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["my-lunch"] }));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["owner-lunch"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["professional-slots"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["available-slots"] });
    expect(onFeedback).toHaveBeenCalledWith(i18n.t("professional.availability.lunchSaved"), "success");
  });

  it("opens ConfirmDialog on remove and clears lunch break on confirm", async () => {
    const client = makeClient();
    const onFeedback = jest.fn();
    const view = await render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(LunchBreakCard, { lunch: { end: "13:00", start: "12:00" }, onFeedback }),
      ),
    );

    await fireEvent.press(view.getByTestId("lunch-remove"));
    expect(view.getByTestId("confirm-dialog")).toBeTruthy();
    expect(view.getByText(i18n.t("confirm.removeLunch.title"))).toBeTruthy();
    expect(view.getByText(i18n.t("confirm.removeLunch.body"))).toBeTruthy();

    await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    expect(setMyLunchBreak).not.toHaveBeenCalled();

    await fireEvent.press(view.getByTestId("lunch-remove"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    await waitFor(() => expect(setMyLunchBreak).toHaveBeenCalledWith({ marker: "sb" }, null));
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
  });
});

describe("owner/schedule.tsx own lunch break", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession = { user: { id: OWNER_USER_ID } };
    jest.mocked(setMyLunchBreak).mockResolvedValue(undefined as never);
  });

  it("shows owner-schedule-lunch and hides read-only schedule-lunch when viewing self, and flips when switching to another professional", async () => {
    jest.mocked(listOwnerProfessionals).mockResolvedValue([
      { active: true, id: OWNER_PRO_ID, name: "Dona", userId: OWNER_USER_ID },
      { active: true, id: OTHER_PRO_ID, name: "Bia", userId: "other-user-1" },
    ] as never);
    jest.mocked(listShopLunchBreaks).mockResolvedValue([
      { end: "13:00", professionalId: OWNER_PRO_ID, start: "12:00" },
      { end: "14:00", professionalId: OTHER_PRO_ID, start: "13:00" },
    ]);

    const view = await render(React.createElement(QueryClientProvider, { client: makeClient() }, React.createElement(OwnerScheduleScreen)));
    await waitFor(() => expect(view.getByTestId("owner-schedule-lunch")).toBeTruthy());
    expect(view.queryByTestId("schedule-lunch")).toBeNull();
    expect(view.getByTestId("lunch-start").props.value).toBe("12:00");
    expect(view.getByTestId("lunch-end").props.value).toBe("13:00");

    await fireEvent.press(view.getByTestId(`schedule-professional-${OTHER_PRO_ID}`));
    await waitFor(() => expect(view.queryByTestId("owner-schedule-lunch")).toBeNull());
    expect(view.getByTestId("schedule-lunch")).toHaveTextContent(`${i18n.t("schedule.lunchTitle")}: 13:00–14:00`);
  });

  it("hides editor completely when owner does not serve", async () => {
    jest.mocked(listOwnerProfessionals).mockResolvedValue([
      { active: true, id: OTHER_PRO_ID, name: "Bia", userId: "other-user-1" },
    ] as never);
    jest.mocked(listShopLunchBreaks).mockResolvedValue([
      { end: "14:00", professionalId: OTHER_PRO_ID, start: "13:00" },
    ]);

    const view = await render(React.createElement(QueryClientProvider, { client: makeClient() }, React.createElement(OwnerScheduleScreen)));
    await waitFor(() => expect(view.getByTestId("schedule-lunch")).toBeTruthy());
    expect(view.queryByTestId("owner-schedule-lunch")).toBeNull();
    expect(view.queryByTestId("lunch-start")).toBeNull();
    expect(view.queryByTestId("lunch-save")).toBeNull();
  });
});
