import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Platform } from "react-native";

import { SearchInput } from "../../src/components/ui/SearchInput";
import i18n from "../../src/i18n";

beforeAll(async () => i18n.changeLanguage("pt"));

describe("SearchInput", () => {
  it("renders the rounded pill box with focus border, magnifier, hidden label by default, and accessibilityLabel", async () => {
    const view = await render(
      React.createElement(SearchInput, {
        label: "Buscar clientes",
        onChangeText: jest.fn(),
        placeholder: "Nome, telefone ou e-mail",
        testID: "customer-search",
        value: "",
      }),
    );

    expect(view.queryByText("Buscar clientes")).toBeNull();
    const input = view.getByTestId("customer-search");
    expect(input.props.accessibilityLabel).toBe("Buscar clientes");
    expect(input.props.className).toContain("min-w-0");
    expect(input.props.className).toContain("flex-1");
    expect(input.props.autoCapitalize).toBe("none");
    expect(input.props.autoCorrect).toBe(false);
    expect(input.props.returnKeyType).toBe("search");
    expect(view.queryByTestId("customer-search-clear")).toBeNull();
    expect(view.queryByTestId("customer-search-back")).toBeNull();

    const box = () => view.getByTestId("customer-search-box").props.className as string;
    expect(box()).toContain("rounded-full");
    expect(box()).not.toContain("border-primary-400");
    await fireEvent(input, "focus");
    expect(box()).toContain("border-primary-400");
    await fireEvent(input, "blur");
    expect(box()).not.toContain("border-primary-400");
  });

  it("shows the visible label when showLabel is true", async () => {
    const view = await render(
      React.createElement(SearchInput, {
        label: "Telefone do cliente",
        onChangeText: jest.fn(),
        placeholder: "(81) 99999-9999, nome ou e-mail",
        showLabel: true,
        testID: "owner-customer-search",
        value: "",
      }),
    );

    expect(view.getByText("Telefone do cliente")).toBeTruthy();
  });

  it("turns off the browser outline on web", async () => {
    const original = Platform.OS;
    Object.defineProperty(Platform, "OS", { configurable: true, value: "web" });
    try {
      const view = await render(
        React.createElement(SearchInput, {
          label: "Buscar",
          onChangeText: jest.fn(),
          placeholder: "Nome",
          testID: "web-search",
          value: "",
        }),
      );

      expect(view.getByTestId("web-search").props.style).toMatchObject({ outlineStyle: "none" });
    } finally {
      Object.defineProperty(Platform, "OS", { configurable: true, value: original });
    }
  });

  it("shows the clear button only when non-empty and clears the text", async () => {
    const onChangeText = jest.fn();
    const view = await render(
      React.createElement(SearchInput, {
        label: "Buscar",
        onChangeText,
        placeholder: "Nome",
        testID: "s",
        value: "ana",
      }),
    );

    await fireEvent.press(view.getByTestId("s-clear"));
    expect(onChangeText).toHaveBeenCalledWith("");
  });

  it("renders a back arrow when onBack is passed and supports custom testID overrides", async () => {
    const onBack = jest.fn();
    const view = await render(
      React.createElement(SearchInput, {
        backTestID: "hub-search-back",
        boxTestID: "hub-search-box",
        clearTestID: "hub-search-clear",
        label: "Buscar",
        onBack,
        onChangeText: jest.fn(),
        placeholder: "Busque",
        testID: "hub-search-input",
        value: "unha",
      }),
    );

    expect(view.getByTestId("hub-search-box")).toBeTruthy();
    expect(view.getByTestId("hub-search-input")).toBeTruthy();
    expect(view.getByTestId("hub-search-clear")).toBeTruthy();
    await fireEvent.press(view.getByTestId("hub-search-back"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
