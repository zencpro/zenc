import { fireEvent, render, within } from "@testing-library/react-native";
import React from "react";

import { BookingTypeStep } from "../../src/features/booking-type/BookingTypeStep";
import i18n from "../../src/i18n";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => jest.requireActual("./band-mocks").createBandRouterMock());
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => jest.requireActual("./band-mocks").createSessionMock(),
}));

describe("BookingTypeStep", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("offers service, plan and package to the owner, each with its hint", async () => {
    const onChoose = jest.fn();
    const view = await render(React.createElement(BookingTypeStep, { onBack: jest.fn(), onChoose, role: "owner" }));

    expect(view.getByText("O que agendar?")).toBeTruthy();
    expect(view.getByText("Um atendimento avulso.")).toBeTruthy();
    expect(view.getByText("Atendimentos que se repetem toda semana.")).toBeTruthy();
    expect(view.getByText("Vários serviços vendidos juntos.")).toBeTruthy();
    await fireEvent.press(view.getByTestId("booking-type-plan"));
    expect(onChoose).toHaveBeenCalledWith("plan");
  });

  it("offers service, plan and package to a professional too", async () => {
    const onChoose = jest.fn();
    const view = await render(React.createElement(BookingTypeStep, { onBack: jest.fn(), onChoose, role: "professional" }));

    await fireEvent.press(view.getByTestId("booking-type-plan"));
    expect(onChoose).toHaveBeenCalledWith("plan");
    await fireEvent.press(view.getByTestId("booking-type-service"));
    expect(onChoose).toHaveBeenCalledWith("service");
    await fireEvent.press(view.getByTestId("booking-type-package"));
    expect(onChoose).toHaveBeenCalledWith("package");
  });

  it("goes back from the header", async () => {
    const onBack = jest.fn();
    const view = await render(React.createElement(BookingTypeStep, { onBack, onChoose: jest.fn(), role: "owner" }));

    const band = view.getByTestId("shop-hub-band");
    expect(view.getAllByTestId("back")).toHaveLength(1);
    await fireEvent.press(within(band).getByTestId("back"));
    expect(onBack).toHaveBeenCalled();
  });
});
