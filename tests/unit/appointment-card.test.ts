import React from "react";
import { fireEvent, render } from "@testing-library/react-native";

import { AppointmentCard } from "../../src/components/domain/AppointmentCard";
import { shadows } from "../../src/lib/design/shadows";

const baseProps = {
  serviceName: "Cut + Beard",
  professionalName: "João Silva",
  dateLabel: "Thu, Aug 18",
  timeLabel: "14:30",
  shopName: "Barbearia Alfa",
  shopAddress: "R. das Flores, 123",
};

describe("AppointmentCard", () => {
  it("renders the service, professional, date/time, shop, and status", async () => {
    const view = await render(
      React.createElement(AppointmentCard, { ...baseProps, status: "confirmed", testID: "card" }),
    );

    expect(view.getByText("Cut + Beard · João Silva")).toBeTruthy();
    expect(view.getByText("Thu, Aug 18 · 14:30")).toBeTruthy();
    expect(view.getByText("Barbearia Alfa · R. das Flores, 123")).toBeTruthy();
    expect(view.getByText("Confirmed")).toBeTruthy();
  });

  it("shows the price label when given, and nothing without it", async () => {
    const view = await render(React.createElement(AppointmentCard, { ...baseProps, priceLabel: "R$ 40,00", status: "confirmed", testID: "card" }));

    expect(view.getByTestId("card-price")).toHaveTextContent("R$ 40,00");
    await view.unmount();
    const bare = await render(React.createElement(AppointmentCard, { ...baseProps, status: "confirmed", testID: "card" }));

    expect(bare.queryByTestId("card-price")).toBeNull();
  });

  it("describes the card to screen readers in the device language", async () => {
    const i18n = jest.requireActual("../../src/i18n").default;

    await i18n.changeLanguage("pt");
    try {
      const view = await render(
        React.createElement(AppointmentCard, { ...baseProps, status: "confirmed", testID: "card" }),
      );

      expect(view.getByTestId("card").props.accessibilityLabel).toBe(
        "Cut + Beard com João Silva, Thu, Aug 18 às 14:30, Barbearia Alfa",
      );
      view.unmount();
    } finally {
      await i18n.changeLanguage("en");
    }
  });

  it("shows only the shop name when shopAddress is not provided", async () => {
    const view = await render(
      React.createElement(AppointmentCard, { ...baseProps, shopAddress: undefined, status: "confirmed" }),
    );

    expect(view.getByText("Barbearia Alfa")).toBeTruthy();
    expect(view.queryByText(/·\s*$/)).toBeNull();
  });

  it("fires onPress when tapped", async () => {
    const onPress = jest.fn();
    const view = await render(
      React.createElement(AppointmentCard, { ...baseProps, status: "confirmed", onPress, testID: "card" }),
    );

    await fireEvent.press(view.getByTestId("card"));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("dims the content to 60% opacity when cancelled", async () => {
    const view = await render(
      React.createElement(AppointmentCard, { ...baseProps, status: "cancelled", testID: "card" }),
    );

    const style = view.getByTestId("card").props.style;
    const flattened = Array.isArray(style) ? Object.assign({}, ...style) : (style ?? {});

    expect(flattened.opacity).toBe(0.6);
  });

  it("does not dim the content for a non-cancelled status", async () => {
    const view = await render(
      React.createElement(AppointmentCard, { ...baseProps, status: "confirmed", testID: "card" }),
    );

    const style = view.getByTestId("card").props.style;
    const flattened = Array.isArray(style) ? Object.assign({}, ...style) : (style ?? {});

    expect(flattened.opacity).toBeUndefined();
  });

  it("applies the level-1 shadow, per DESIGN_SYSTEM.md §12.4 (Card elevated)", async () => {
    const view = await render(
      React.createElement(AppointmentCard, { ...baseProps, status: "confirmed", testID: "card" }),
    );

    const style = view.getByTestId("card").props.style;
    const flattened = Array.isArray(style) ? Object.assign({}, ...style) : (style ?? {});

    expect(flattened).toEqual(expect.objectContaining(shadows.level1));
  });

  it("exposes an accessible button role and label", async () => {
    const view = await render(
      React.createElement(AppointmentCard, { ...baseProps, status: "confirmed", testID: "card" }),
    );

    const card = view.getByTestId("card");

    expect(card.props.accessibilityRole).toBe("button");
    expect(card.props.accessibilityLabel).toBe(
      "Cut + Beard with João Silva, Thu, Aug 18 at 14:30, Barbearia Alfa",
    );
  });
});
