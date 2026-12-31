import { fireEvent, render } from "@testing-library/react-native";
import { User } from "lucide-react-native";
import React from "react";

import { Avatar } from "../../src/components/domain/Avatar";
import { MenuBlock } from "../../src/components/domain/MenuBlock";
import { RadioBlock } from "../../src/components/domain/RadioBlock";
import { Text } from "react-native";

import { ScreenHeader } from "../../src/components/domain/ScreenHeader";

describe("Avatar", () => {
  it("shows the initial when there is no photo", async () => {
    const view = await render(React.createElement(Avatar, { name: "samuel" }));

    expect(view.getByText("S")).toBeTruthy();
  });

  it("shows the photo when there is a uri", async () => {
    const view = await render(React.createElement(Avatar, { name: "samuel", testID: "av", uri: "http://x/a.jpg" }));

    expect(view.queryByText("S")).toBeNull();
    expect(view.getByTestId("av-image")).toBeTruthy();
  });

  it("falls back to the initial when the photo fails to load", async () => {
    const view = await render(React.createElement(Avatar, { name: "samuel", testID: "av", uri: "http://x/broken.jpg" }));

    await fireEvent(view.getByTestId("av-image"), "error");

    expect(view.queryByTestId("av-image")).toBeNull();
    expect(view.getByText("S")).toBeTruthy();
  });

  it("is a button only when onPress is given", async () => {
    const onPress = jest.fn();
    const view = await render(React.createElement(Avatar, { accessibilityLabel: "Change photo", name: "s", onPress }));

    fireEvent.press(view.getByLabelText("Change photo"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("MenuBlock", () => {
  it("renders a row per item and fires its onPress", async () => {
    const onPress = jest.fn();
    const view = await render(React.createElement(MenuBlock, {
      items: [{ icon: User, key: "account", label: "My details", onPress }, { icon: User, key: "security", label: "Security", onPress: jest.fn() }],
    }));

    expect(view.getByText("Security")).toBeTruthy();
    fireEvent.press(view.getByTestId("menu-account"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("RadioBlock", () => {
  const items = (onPress = jest.fn()) => [
    { key: "device", label: "Follow device", onPress, selected: false },
    { key: "pt", label: "Português", onPress: jest.fn(), selected: true },
  ];

  it("renders a radio row per item and marks the selected one", async () => {
    const view = await render(React.createElement(RadioBlock, { items: items() }));

    expect(view.getByText("Follow device")).toBeTruthy();
    expect(view.getByTestId("option-pt").props.accessibilityState).toMatchObject({ checked: true });
    expect(view.getByTestId("option-device").props.accessibilityState).toMatchObject({ checked: false });
    expect(view.getAllByRole("radio")).toHaveLength(2);
  });

  it("fires the onPress of the row that was pressed", async () => {
    const onPress = jest.fn();
    const view = await render(React.createElement(RadioBlock, { items: items(onPress) }));

    fireEvent.press(view.getByTestId("option-device"));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("ScreenHeader", () => {
  it("renders title as header at text-3xl leading-[44px] with no back button and preserves right slot", async () => {
    const view = await render(
      React.createElement(ScreenHeader, { right: React.createElement(Text, { testID: "right-slot" }, "Info"), title: "Security" }),
    );

    const header = view.getByRole("header");
    expect(header.props.className).toContain("text-3xl");
    expect(header.props.className).toContain("leading-[44px]");
    expect(header.props.className).toContain("font-display-bold");
    expect(header.props.className).toContain("flex-1");
    expect(view.queryByTestId("back")).toBeNull();
    expect(view.getByTestId("right-slot")).toBeTruthy();
  });

  it("keeps the transitional back button when onBack is given (P1)", async () => {
    const onBack = jest.fn();
    const view = await render(React.createElement(ScreenHeader, { backLabel: "Back", onBack, title: "Security" }));

    const header = view.getByRole("header");
    expect(header.props.className).toContain("text-3xl");
    expect(header.props.className).toContain("leading-[44px]");
    fireEvent.press(view.getByLabelText("Back"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
