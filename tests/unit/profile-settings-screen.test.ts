import { fireEvent, render, waitFor, within } from "@testing-library/react-native";
import React from "react";

const mockBack = jest.fn();

// The staff switch (only with a customer record) reads the database; it has its own test.
jest.mock("../../src/features/account/CustomerEmailReminders", () => ({ CustomerEmailReminders: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => jest.requireActual("./band-mocks").createBandRouterMock());
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: { id: "client" } }) }));
jest.mock("../../src/features/auth/api", () => ({ signOut: jest.fn() }));
jest.mock("../../src/features/account/EmailRemindersSwitch", () => ({
  EmailRemindersSwitch: () => jest.requireActual("react").createElement(jest.requireActual("react-native").Text, { testID: "email-reminders-row" }, "row"),
}));
jest.mock("../../src/features/notifications/NotificationsSwitch", () => ({
  NotificationsSwitch: () => jest.requireActual("react").createElement(jest.requireActual("react-native").Text, { testID: "notifications-switch-row" }, "row"),
}));

import { signOut } from "../../src/features/auth/api";
import { ProfileSettingsScreen } from "../../src/features/account/ProfileSettingsScreen";
import i18n from "../../src/i18n";

describe("ProfileSettingsScreen sign out", () => {
  beforeAll(async () => i18n.changeLanguage("en"));
  afterEach(() => jest.clearAllMocks());

  it("shows the notifications switch for every role", async () => {
    const view = await render(React.createElement(ProfileSettingsScreen, { languageHref: "/language" }));

    expect(view.getByTestId("notifications-switch-row")).toBeTruthy();
  });

  it("shows the e-mail reminders row only where asked (the customer's settings), below notifications", async () => {
    const without = await render(React.createElement(ProfileSettingsScreen, { languageHref: "/language" }));

    expect(without.queryByTestId("email-reminders-row")).toBeNull();
    await without.unmount();

    const withIt = await render(React.createElement(ProfileSettingsScreen, { emailReminders: true, languageHref: "/me/language" }));

    expect(withIt.getByTestId("email-reminders-row")).toBeTruthy();
    expect(withIt.getByTestId("notifications-switch-row")).toBeTruthy();
  });

  it.each(["/language", "/me/language", "/my-profile/language"])("shows the sign-out button on every role's Settings (%s)", async (languageHref) => {
    const view = await render(React.createElement(ProfileSettingsScreen, { languageHref }));

    expect(view.getByTestId("profile-signout")).toBeTruthy();
  });

  it("signs out through the shared auth helper", async () => {
    jest.mocked(signOut).mockResolvedValue(undefined);
    const view = await render(React.createElement(ProfileSettingsScreen, { languageHref: "/me/language" }));

    await fireEvent.press(view.getByTestId("profile-signout"));

    expect(signOut).toHaveBeenCalledWith({ id: "client" });
  });

  it("shows the sign-out error", async () => {
    jest.mocked(signOut).mockRejectedValue(new Error("offline"));
    const view = await render(React.createElement(ProfileSettingsScreen, { languageHref: "/me/language" }));

    await fireEvent.press(view.getByTestId("profile-signout"));

    await waitFor(() => expect(view.getByText("Unable to sign out.")).toBeTruthy());
  });

  it("renders the dark band with a single back button and never shows sign-in", async () => {
    const view = await render(React.createElement(ProfileSettingsScreen, { languageHref: "/me/language" }));

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    expect(within(band).queryByTestId("visitor-sign-in")).toBeNull();
    await fireEvent.press(within(band).getByTestId("back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
