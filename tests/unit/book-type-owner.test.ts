import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import OwnerBookTypeScreen from "../../app/(owner)/book-type";
import i18n from "../../src/i18n";

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => {
  const base = (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock();

  return {
    ...base,
    useRouter: () => ({ ...(base.useRouter as () => Record<string, unknown>)(), push: (...args: unknown[]) => mockPush(...args) }),
  };
});
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock() }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);

describe("the owner's type step", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ["service", "/appointment-form"],
    ["package", "/package-sell"],
    ["plan", "/recurrence-manual"],
  ])("%s opens %s marked as coming from the type step", async (type, pathname) => {
    const view = await render(React.createElement(OwnerBookTypeScreen));

    await fireEvent.press(view.getByTestId(`booking-type-${type}`));

    expect(mockPush).toHaveBeenCalledWith({ params: { from: "type" }, pathname });
  });

  it("goes back through the parent map", async () => {
    const view = await render(React.createElement(OwnerBookTypeScreen));

    await fireEvent.press(view.getByTestId("back"));
    expect(mockBack).toHaveBeenCalled();
  });
});
