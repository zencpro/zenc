import React from "react";
import { fireEvent, render } from "@testing-library/react-native";

import { formatPriceBRL, ServiceCard } from "../../src/components/domain/ServiceCard";

describe("formatPriceBRL", () => {
  it("groups thousands with dots and never loses the sign", () => {
    expect(formatPriceBRL(396500)).toBe("R$ 3.965,00");
    expect(formatPriceBRL(123456789)).toBe("R$ 1.234.567,89");
    expect(formatPriceBRL(99999)).toBe("R$ 999,99");
    expect(formatPriceBRL(-396505)).toBe("-R$ 3.965,05");
  });

  it("formats whole reais", () => {
    expect(formatPriceBRL(6500)).toBe("R$ 65,00");
  });

  it("formats reais with cents", () => {
    expect(formatPriceBRL(6599)).toBe("R$ 65,99");
  });

  it("pads a single cent digit", () => {
    expect(formatPriceBRL(100)).toBe("R$ 1,00");
    expect(formatPriceBRL(105)).toBe("R$ 1,05");
  });
});

describe("ServiceCard", () => {
  it("renders name, duration, and formatted price", async () => {
    const view = await render(
      React.createElement(ServiceCard, { name: "Cut + Beard", durationMinutes: 45, priceCents: 6500 }),
    );

    expect(view.getByText("Cut + Beard")).toBeTruthy();
    expect(view.getByText("45 min")).toBeTruthy();
    expect(view.getByText("R$ 65,00")).toBeTruthy();
  });

  it("gives the duration tabular-nums, per the Global Constraints (duration is a number that must not \"jump\")", async () => {
    const view = await render(
      React.createElement(ServiceCard, { name: "Cut + Beard", durationMinutes: 45, priceCents: 6500 }),
    );

    expect(view.getByText("45 min").props.style).toEqual(
      expect.objectContaining({ fontVariant: ["tabular-nums"] }),
    );
  });

  it("fires onPress and sets accessibilityState.selected", async () => {
    const onPress = jest.fn();
    const view = await render(
      React.createElement(ServiceCard, {
        name: "Cut + Beard", durationMinutes: 45, priceCents: 6500,
        selected: true, onPress, testID: "service-card",
      }),
    );

    await fireEvent.press(view.getByTestId("service-card"));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("service-card").props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
  });

  it("shows a custom priceLabel such as 'from R$ 40,00'", async () => {
    const view = await render(React.createElement(ServiceCard, { durationMinutes: 30, name: "Cut", priceCents: 4000, priceLabel: "from R$ 40,00" }));

    expect(view.getByText("from R$ 40,00")).toBeTruthy();
  });

  it("is not a button when onPress is omitted", async () => {
    const view = await render(React.createElement(ServiceCard, { durationMinutes: 30, name: "Cut", priceCents: 4000 }));

    expect(view.queryByRole("button")).toBeNull();
  });

  it("keeps a long price on one line while the name wraps", async () => {
    const longName = "Pacote completo de tratamento e finalização premium";
    const view = await render(
      React.createElement(ServiceCard, {
        durationMinutes: 90,
        name: longName,
        priceCents: 120000,
        priceLabel: "a partir de R$ 1.200,00",
        testID: "service-card",
      }),
    );

    const card = view.getByTestId("service-card");
    const nameNode = view.getByText(longName);
    const priceNode = view.getByText("a partir de R$ 1.200,00");

    expect(card.props.className).toContain("gap-3");
    expect(nameNode.parent?.props.className).toContain("flex-1");
    expect(nameNode.parent?.props.className).toContain("min-w-0");
    expect(priceNode.props.className).toContain("shrink-0");
    expect(priceNode.props.numberOfLines).toBe(1);
    expect(priceNode.props.maxFontSizeMultiplier).toBe(1.3);
  });
});
