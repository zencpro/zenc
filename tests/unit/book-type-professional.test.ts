import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import ProfessionalBookTypeScreen from "../../app/(professional)/professional-book-type";
import i18n from "../../src/i18n";

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => ({ useLocalSearchParams: () => mockParams, useRouter: () => ({ push: (...args: unknown[]) => mockPush(...args) }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));

describe("the professional's type step", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => { jest.clearAllMocks(); mockParams = {}; });

  it("offers a service and a package, never a plan", async () => {
    const view = await render(React.createElement(ProfessionalBookTypeScreen));

    expect(view.getByTestId("booking-type-service")).toBeTruthy();
    expect(view.getByTestId("booking-type-package")).toBeTruthy();
    expect(view.queryByTestId("booking-type-plan")).toBeNull();
  });

  it("forwards the tapped slot to the flow it opens, marked as coming from the type step", async () => {
    mockParams = { localDate: "2099-12-10", localTime: "10:00:00", startsAt: "2099-12-10T13:00:00Z", until: "2099-12-10T13:45:00Z" };
    const view = await render(React.createElement(ProfessionalBookTypeScreen));

    await fireEvent.press(view.getByTestId("booking-type-service"));
    expect(mockPush).toHaveBeenLastCalledWith({ params: { ...mockParams, from: "type" }, pathname: "/professional-book" });
    await fireEvent.press(view.getByTestId("booking-type-package"));
    expect(mockPush).toHaveBeenLastCalledWith({ params: { ...mockParams, from: "type" }, pathname: "/professional-package-sell" });
  });

  it("opens the flows without a slot from the button", async () => {
    const view = await render(React.createElement(ProfessionalBookTypeScreen));

    await fireEvent.press(view.getByTestId("booking-type-service"));
    expect(mockPush).toHaveBeenLastCalledWith({ params: { from: "type" }, pathname: "/professional-book" });
  });
});
