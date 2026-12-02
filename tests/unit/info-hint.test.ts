import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { InfoHint } from "../../src/components/domain/InfoHint";
import { HEADER_ICON_SIZE } from "../../src/components/domain/ScreenHeader";

// The icons as plain views that keep their props, to read the size and colour they get.
jest.mock("lucide-react-native", () => {
  const icon = (name: string) => (props: Record<string, unknown>) => jest.requireActual("react").createElement(jest.requireActual("react-native").View, { ...props, testID: `icon-${name}` });

  return { Info: icon("info"), X: icon("x") };
});
jest.mock("../../src/lib/design/theme/ThemeProvider", () => ({ useColors: () => ({ ink: "#000", neutral: { 500: "#777" } }) }));

const hint = () => React.createElement(InfoHint, { accessibilityLabel: "Entenda o ticket", body: "Faturamento ÷ vendas.", testID: "ticket", title: "Ticket médio" });

describe("InfoHint", () => {
  it("is a small button with an accessible label, and the pop-up is closed", async () => {
    const view = await render(hint());

    expect(view.getByTestId("ticket-info").props.accessibilityLabel).toBe("Entenda o ticket");
    expect(view.getByTestId("ticket-info").props.accessibilityRole).toBe("button");
    expect(view.queryByTestId("ticket-popup")).toBeNull();
  });

  it("opens the floating pop-up with the title and the text, and the X closes it", async () => {
    const view = await render(hint());

    await fireEvent.press(view.getByTestId("ticket-info"));
    expect(view.getByTestId("ticket-popup")).toHaveTextContent(/Ticket médio/);
    expect(view.getByTestId("ticket-popup")).toHaveTextContent(/Faturamento ÷ vendas\./);
    await fireEvent.press(view.getByTestId("ticket-popup-close"));
    expect(view.queryByTestId("ticket-popup")).toBeNull();
  });

  it("a tap outside closes it too", async () => {
    const view = await render(hint());

    await fireEvent.press(view.getByTestId("ticket-info"));
    await fireEvent.press(view.getByTestId("ticket-popup-backdrop"));
    expect(view.queryByTestId("ticket-popup")).toBeNull();
  });

  it("has a 44 x 44 touch target in the line and in the corner", async () => {
    const inline = await render(hint());

    expect(inline.getByTestId("ticket-info").props.className).not.toMatch(/absolute/);
    expect(inline.getByTestId("ticket-info").props.className).toMatch(/h-6 w-6/);
    expect(inline.getByTestId("ticket-info").props.hitSlop).toBe(10);
  });

  it("the corner variant is pinned to the top-right corner of its container, with the same hit area", async () => {
    const view = await render(React.createElement(InfoHint, { accessibilityLabel: "Entenda o ticket", body: "x", corner: true, testID: "ticket", title: "Ticket médio" }));

    expect(view.getByTestId("ticket-info").props.className).toMatch(/absolute right-3 top-3/);
    expect(view.getByTestId("ticket-info").props.className).toMatch(/h-6 w-6/);
    expect(view.getByTestId("ticket-info").props.hitSlop).toBe(10);
    expect(view.getByTestId("ticket-info").props.accessibilityLabel).toBe("Entenda o ticket");
  });

  it("the header variant matches the header's back chevron: same size and colour, a 44 x 44 box, centred", async () => {
    const view = await render(React.createElement(InfoHint, { accessibilityLabel: "Mais informações", body: "x", header: true, testID: "page", title: "Horários" }));
    const button = view.getByTestId("page-info");
    const icon = view.getByTestId("icon-info");

    expect(icon.props.size).toBe(HEADER_ICON_SIZE);
    expect(HEADER_ICON_SIZE).toBe(26);
    expect(icon.props.color).toBe("#000");
    expect(button.props.className).toMatch(/min-h-\[44px\] min-w-\[44px\] items-center justify-center/);
    expect(button.props.className).not.toMatch(/absolute/);
    expect(button.props.hitSlop).toBe(8);
  });

  it("the other variants keep the small icon", async () => {
    const view = await render(hint());

    expect(view.getByTestId("icon-info").props.size).toBe(14);
  });
});

