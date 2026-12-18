import { render } from "@testing-library/react-native";
import React from "react";

import { Input } from "../../src/components/ui/Input";

const show = (editable?: boolean) => render(React.createElement(Input, { editable, label: "Nome", onChangeText: jest.fn(), placeholder: "Ex.", testID: "field", value: "Marina" }));

describe("a read-only field", () => {
  it("looks different: muted background and text", async () => {
    const view = await show(false);
    const className = view.getByTestId("field").props.className as string;

    expect(className).toContain("bg-neutral-100");
    expect(className).toContain("text-neutral-600");
    expect(className).not.toContain("bg-surface");
  });

  it("an editable one is as before", async () => {
    const className = (await show()).getByTestId("field").props.className as string;

    expect(className).toContain("bg-surface");
    expect(className).toContain("text-ink");
  });
});
