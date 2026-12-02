import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { InfoHint } from "../../src/components/domain/InfoHint";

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
});
