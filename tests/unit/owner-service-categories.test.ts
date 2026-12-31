import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockList = jest.fn();
const mockCreate = jest.fn();
const mockRename = jest.fn();
const mockDelete = jest.fn();
const mockReorder = jest.fn();
const mockSupabase = {};

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ ...(jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createBandRouterMock(), useFocusEffect: () => undefined }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).createSessionMock({ supabase: mockSupabase }) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultShopMock);
jest.mock("../../src/features/notifications/use-unread", () => (jest.requireActual("./band-mocks") as typeof import("./band-mocks")).defaultUnreadMock);
jest.mock("../../src/features/shops/use-owner-shop-id", () => ({ useOwnerShopId: () => ({ data: "shop-1", error: null, isLoading: false }) }));
jest.mock("../../src/features/services/categories", () => ({
  createServiceCategory: (...args: unknown[]) => mockCreate(...args),
  deleteServiceCategory: (...args: unknown[]) => mockDelete(...args),
  listServiceCategories: (...args: unknown[]) => mockList(...args),
  renameServiceCategory: (...args: unknown[]) => mockRename(...args),
  reorderServiceCategories: (...args: unknown[]) => mockReorder(...args),
}));

import ServiceCategoriesScreen from "../../app/(owner)/service-categories";
import i18n from "../../src/i18n";

const three = [
  { id: "a", name: "Cabelo", position: 1, serviceIds: ["s1", "s2"] },
  { id: "b", name: "Barba", position: 2, serviceIds: ["s3"] },
  { id: "c", name: "Unhas", position: 5, serviceIds: [] },
];

async function open() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(ServiceCategoriesScreen)));
  await waitFor(() => expect(view.getByTestId("category-new-name")).toBeTruthy());

  return view;
}

describe("service categories screen", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockList.mockResolvedValue(three);
    mockCreate.mockResolvedValue("new");
    mockRename.mockResolvedValue(undefined);
    mockDelete.mockResolvedValue(undefined);
    mockReorder.mockResolvedValue(undefined);
  });

  it("lists the categories in order, each with its number of services", async () => {
    const view = await open();

    await waitFor(() => expect(view.getByTestId("category-row-a")).toHaveTextContent(/Cabelo.*2 serviços/));
    expect(view.getByTestId("category-row-b")).toHaveTextContent(/Barba.*1 serviço/);
    expect(view.getByTestId("category-row-c")).toHaveTextContent(/Unhas.*Nenhum serviço/);
    expect(view.getAllByTestId(/^category-row-/).map((row) => row.props.testID)).toEqual(["category-row-a", "category-row-b", "category-row-c"]);
    expect(mockList).toHaveBeenCalledWith(mockSupabase, "shop-1");
  });

  it("says when there is none", async () => {
    mockList.mockResolvedValue([]);
    const view = await open();

    await waitFor(() => expect(view.getByText("Nenhuma categoria ainda.")).toBeTruthy());
  });

  it("adds after the last one and clears the field; a blank name cannot be added", async () => {
    const view = await open();
    await waitFor(() => expect(view.getByTestId("category-row-a")).toBeTruthy());

    expect(view.getByTestId("category-add")).toBeDisabled();
    await fireEvent.changeText(view.getByTestId("category-new-name"), "   ");
    expect(view.getByTestId("category-add")).toBeDisabled();
    await fireEvent.changeText(view.getByTestId("category-new-name"), "Barba");
    await fireEvent.press(view.getByTestId("category-add"));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(mockSupabase, { name: "Barba", position: 6, shopId: "shop-1" }));
    await waitFor(() => expect(view.getByTestId("category-new-name").props.value).toBe(""));
  });

  it("says when the name is taken, and keeps what was typed", async () => {
    mockCreate.mockRejectedValue({ code: "23505" });
    const view = await open();
    await waitFor(() => expect(view.getByTestId("category-row-a")).toBeTruthy());

    await fireEvent.changeText(view.getByTestId("category-new-name"), "cabelo");
    await fireEvent.press(view.getByTestId("category-add"));

    await waitFor(() => expect(view.getByText("Já existe uma categoria com esse nome.")).toBeTruthy());
    expect(view.getByTestId("category-new-name").props.value).toBe("cabelo");
  });

  it("renames in a floating window that starts with the current name and closes when saved", async () => {
    const view = await open();
    await waitFor(() => expect(view.getByTestId("category-row-a")).toBeTruthy());

    await fireEvent.press(view.getByTestId("category-rename-a"));
    expect(view.getByTestId("category-rename-name").props.value).toBe("Cabelo");
    await fireEvent.changeText(view.getByTestId("category-rename-name"), "Cabelos");
    await fireEvent.press(view.getByTestId("category-rename-save"));

    await waitFor(() => expect(mockRename).toHaveBeenCalledWith(mockSupabase, "a", "Cabelos"));
    await waitFor(() => expect(view.queryByTestId("category-rename")).toBeNull());
  });

  it("keeps the rename window open and says why when the name is taken", async () => {
    mockRename.mockRejectedValue({ code: "23505" });
    const view = await open();
    await waitFor(() => expect(view.getByTestId("category-row-a")).toBeTruthy());

    await fireEvent.press(view.getByTestId("category-rename-a"));
    await fireEvent.changeText(view.getByTestId("category-rename-name"), "Barba");
    await fireEvent.press(view.getByTestId("category-rename-save"));

    await waitFor(() => expect(view.getByTestId("category-rename")).toHaveTextContent(/Já existe uma categoria com esse nome\./));
  });

  it("closes the rename window with the X or a tap outside, saving nothing", async () => {
    const view = await open();
    await waitFor(() => expect(view.getByTestId("category-row-a")).toBeTruthy());

    await fireEvent.press(view.getByTestId("category-rename-a"));
    await fireEvent.press(view.getByTestId("category-rename-close"));
    expect(view.queryByTestId("category-rename")).toBeNull();

    await fireEvent.press(view.getByTestId("category-rename-a"));
    await fireEvent.press(view.getByTestId("category-rename-backdrop"));
    expect(view.queryByTestId("category-rename")).toBeNull();
    expect(mockRename).not.toHaveBeenCalled();
  });

  it.each([
    ["a", "2 serviços perdem esta categoria. 2 vão para Outros."],
    ["b", "1 serviço perde esta categoria. 1 vai para Outros."],
    ["c", "Nenhum serviço usa esta categoria."],
  ])("asks before deleting %s, saying what happens to its services", async (id, body) => {
    const view = await open();
    await waitFor(() => expect(view.getByTestId(`category-row-${id}`)).toBeTruthy());

    await fireEvent.press(view.getByTestId(`category-delete-${id}`));
    expect(view.getByTestId("confirm-dialog")).toHaveTextContent(new RegExp(body.replaceAll(".", "\\.")));
    expect(mockDelete).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));

    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith(mockSupabase, id));
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
  });

  it.each([
    ["a", "2 serviços perdem esta categoria. 1 vai para Outros."],
    ["b", "1 serviço perde esta categoria. Nenhum vai para Outros."],
  ])("only counts as Outros a service that has no other category (%s)", async (id, body) => {
    mockList.mockResolvedValue([
      { id: "a", name: "Cabelo", position: 1, serviceIds: ["s1", "s2"] },
      { id: "b", name: "Barba", position: 2, serviceIds: ["s2"] },
    ]);
    const view = await open();
    await waitFor(() => expect(view.getByTestId(`category-row-${id}`)).toBeTruthy());

    await fireEvent.press(view.getByTestId(`category-delete-${id}`));

    expect(view.getByTestId("confirm-dialog")).toHaveTextContent(new RegExp(body.replaceAll(".", "\\.")));
  });

  it("moves a category with the arrows; the ends have only one", async () => {
    const view = await open();
    await waitFor(() => expect(view.getByTestId("category-row-a")).toBeTruthy());

    expect(view.queryByTestId("category-up-a")).toBeNull();
    expect(view.queryByTestId("category-down-c")).toBeNull();
    await fireEvent.press(view.getByTestId("category-down-a"));

    await waitFor(() => expect(mockReorder).toHaveBeenCalledWith(mockSupabase, "shop-1", ["b", "a", "c"]));
    await waitFor(() => expect(view.getByTestId("category-up-c")).toBeEnabled());
    await fireEvent.press(view.getByTestId("category-up-c"));
    await waitFor(() => expect(mockReorder).toHaveBeenLastCalledWith(mockSupabase, "shop-1", ["a", "c", "b"]));
  });

  it("shows confirmation toasts for add, rename, and delete, and keeps the delete dialog open until delete settles", async () => {
    let resolveDelete!: () => void;
    mockDelete.mockReturnValue(new Promise<void>((resolve) => { resolveDelete = resolve; }));
    const view = await open();
    await waitFor(() => expect(view.getByTestId("category-row-a")).toBeTruthy());

    await fireEvent.changeText(view.getByTestId("category-new-name"), "Estética");
    await fireEvent.press(view.getByTestId("category-add"));
    expect(await view.findByText("Categoria adicionada.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("category-rename-a"));
    await fireEvent.changeText(view.getByTestId("category-rename-name"), "Cabelos");
    await fireEvent.press(view.getByTestId("category-rename-save"));
    expect(await view.findByText("Categoria renomeada.")).toBeTruthy();

    await fireEvent.press(view.getByTestId("category-delete-c"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    expect(view.getByTestId("confirm-dialog")).toBeTruthy();
    resolveDelete();
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    expect(await view.findByText("Categoria excluída.")).toBeTruthy();
  });
});
