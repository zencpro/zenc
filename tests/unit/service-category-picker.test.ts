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

async function open(value: string | null = null) {
  const onChange = jest.fn();
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(CategoryPicker, { onChange, shopId: "shop-1", value })));
  await waitFor(() => expect(mockList).toHaveBeenCalled());

  return { onChange, view };
}

describe("CategoryPicker", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockList.mockResolvedValue(two);
    mockCreate.mockResolvedValue("new");
  });

  it("shows 'Sem categoria' or the current name", async () => {
    const none = await open(null);
    expect(none.view.getByTestId("service-category")).toHaveTextContent(/Sem categoria/);

    const chosen = await open("b");
    await waitFor(() => expect(chosen.view.getByTestId("service-category")).toHaveTextContent(/Barba/));
  });

  it("chooses one, or none, and closes", async () => {
    const { onChange, view } = await open("b");
    await waitFor(() => expect(view.getByTestId("service-category")).toHaveTextContent(/Barba/));

    await fireEvent.press(view.getByTestId("service-category"));
    await fireEvent.press(view.getByTestId("option-a"));
    expect(onChange).toHaveBeenLastCalledWith("a");
    expect(view.queryByTestId("category-picker")).toBeNull();

    await fireEvent.press(view.getByTestId("service-category"));
    await fireEvent.press(view.getByTestId("option-none"));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("creates a category after the last one, chooses it and closes", async () => {
    const { onChange, view } = await open();

    await fireEvent.press(view.getByTestId("service-category"));
    await waitFor(() => expect(view.getByTestId("option-b")).toBeTruthy());
    expect(view.getByTestId("category-picker-create")).toBeDisabled();
    await fireEvent.changeText(view.getByTestId("category-picker-new-name"), "Unhas");
    await fireEvent.press(view.getByTestId("category-picker-create"));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(mockSupabase, { name: "Unhas", position: 5, shopId: "shop-1" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("new"));
    expect(view.queryByTestId("category-picker")).toBeNull();
  });

  it("says when the name is taken and stays open", async () => {
    mockCreate.mockRejectedValue({ code: "23505" });
    const { onChange, view } = await open();

    await fireEvent.press(view.getByTestId("service-category"));
    await fireEvent.changeText(view.getByTestId("category-picker-new-name"), "Barba");
    await fireEvent.press(view.getByTestId("category-picker-create"));

    await waitFor(() => expect(view.getByTestId("category-picker")).toHaveTextContent(/Já existe uma categoria com esse nome\./));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("closes with the X or a tap outside, changing nothing", async () => {
    const { onChange, view } = await open();

    await fireEvent.press(view.getByTestId("service-category"));
    await fireEvent.press(view.getByTestId("category-picker-close"));
    expect(view.queryByTestId("category-picker")).toBeNull();

    await fireEvent.press(view.getByTestId("service-category"));
    await fireEvent.press(view.getByTestId("category-picker-backdrop"));
    expect(view.queryByTestId("category-picker")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});
