import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockList = jest.fn();
const mockCreate = jest.fn();
const mockSupabase = {};

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: mockSupabase }) }));
jest.mock("../../src/features/services/categories", () => ({
  createServiceCategory: (...args: unknown[]) => mockCreate(...args),
  listServiceCategories: (...args: unknown[]) => mockList(...args),
}));

import { CategoryPicker } from "../../src/features/services/CategoryPicker";
import i18n from "../../src/i18n";

const two = [
  { id: "a", name: "Cabelo", position: 1, serviceIds: [] },
  { id: "b", name: "Barba", position: 4, serviceIds: [] },
];

// The picker is controlled, so the harness holds the selection like the form does.
async function open(initial: string[] = []) {
  const onChange = jest.fn();
  function Form() {
    const [value, setValue] = React.useState(initial);

    return React.createElement(CategoryPicker, { onChange: (ids: string[]) => (onChange(ids), setValue(ids)), saveLabel: "Salvar serviço", shopId: "shop-1", value });
  }
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(Form)));
  await waitFor(() => expect(mockList).toHaveBeenCalled());

  return { onChange, view };
}

const checked = (view: Awaited<ReturnType<typeof open>>["view"], id: string) => view.getByTestId(`option-${id}`).props.accessibilityState.checked;

describe("CategoryPicker", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockList.mockResolvedValue(two);
    mockCreate.mockResolvedValue("new");
  });

  it("shows 'Sem categoria', or the chosen names in the owner's order", async () => {
    const none = await open();
    expect(none.view.getByTestId("service-category")).toHaveTextContent(/Sem categoria/);

    const chosen = await open(["b", "a"]);
    await waitFor(() => expect(chosen.view.getByTestId("service-category")).toHaveTextContent(/Cabelo, Barba/));
  });

  it("says inside the window that the choice is only applied by the form's button", async () => {
    const { view } = await open();
    await fireEvent.press(view.getByTestId("service-category"));

    expect(view.getByTestId("category-picker-hint")).toHaveTextContent("As categorias só são aplicadas ao tocar em Salvar serviço.");
  });

  it("toggles each category on and off and stays open", async () => {
    const { onChange, view } = await open(["b"]);
    await fireEvent.press(view.getByTestId("service-category"));
    await waitFor(() => expect(view.getByTestId("option-a")).toBeTruthy());

    await fireEvent.press(view.getByTestId("option-a"));
    expect(onChange).toHaveBeenLastCalledWith(["b", "a"]);
    expect(checked(view, "a")).toBe(true);
    expect(checked(view, "b")).toBe(true);

    await fireEvent.press(view.getByTestId("option-b"));
    expect(onChange).toHaveBeenLastCalledWith(["a"]);
    expect(checked(view, "b")).toBe(false);
    expect(view.getByTestId("category-picker")).toBeTruthy();
    expect(view.getByTestId("option-a").props.accessibilityRole).toBe("checkbox");
  });

  it("keeps the selection when closed by Concluir, the X or a tap outside", async () => {
    const { view } = await open();

    for (const [id, button] of [["a", "category-picker-done"], ["b", "category-picker-close"], ["a", "category-picker-backdrop"]]) {
      await fireEvent.press(view.getByTestId("service-category"));
      await waitFor(() => expect(view.getByTestId(`option-${id}`)).toBeTruthy());
      await fireEvent.press(view.getByTestId(`option-${id}`));
      await fireEvent.press(view.getByTestId(button));
      expect(view.queryByTestId("category-picker")).toBeNull();
    }
    // a on, b on, a off.
    expect(view.getByTestId("service-category")).toHaveTextContent(/Barba/);
    expect(view.getByTestId("service-category")).not.toHaveTextContent(/Cabelo/);
  });

  it("creates a category after the last one, selected, and stays open", async () => {
    const { onChange, view } = await open(["a"]);

    await fireEvent.press(view.getByTestId("service-category"));
    await waitFor(() => expect(view.getByTestId("option-b")).toBeTruthy());
    expect(view.getByTestId("category-picker-create")).toBeDisabled();
    await fireEvent.changeText(view.getByTestId("category-picker-new-name"), "Unhas");
    await fireEvent.press(view.getByTestId("category-picker-create"));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(mockSupabase, { name: "Unhas", position: 5, shopId: "shop-1" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(["a", "new"]));
    expect(view.getByTestId("category-picker")).toBeTruthy();
    expect(view.getByTestId("category-picker-new-name").props.value).toBe("");
  });

  it("says when the name is taken and changes nothing", async () => {
    mockCreate.mockRejectedValue({ code: "23505" });
    const { onChange, view } = await open();

    await fireEvent.press(view.getByTestId("service-category"));
    await fireEvent.changeText(view.getByTestId("category-picker-new-name"), "Barba");
    await fireEvent.press(view.getByTestId("category-picker-create"));

    await waitFor(() => expect(view.getByTestId("category-picker")).toHaveTextContent(/Já existe uma categoria com esse nome\./));
    expect(onChange).not.toHaveBeenCalled();
  });
});
