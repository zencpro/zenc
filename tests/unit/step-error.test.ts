import { render } from "@testing-library/react-native";
import React from "react";

import { StepError } from "../../src/components/domain/StepError";

describe("StepError", () => {
  it("renders nothing without a message", async () => {
    const view = await render(React.createElement(StepError, { message: null, testID: "err" })));

    expect(view.queryByTestId("err")).toBeNull();
  });

  it("shows the message as an alert", async () => {
    const view = await render(React.createElement(StepError, { message: "Horário indisponível", testID: "err" })));

    expect(view.getByTestId("err")).toHaveTextContent("Horário indisponível");
    expect(view.getByTestId("err").props.accessibilityRole).toBe("alert");
  });
});
