import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockServices = jest.fn();
const mockAssignments = jest.fn();
const mockCategories = jest.fn();
const mockCreate = jest.fn();
const mockSetActive = jest.fn();
const mockUpdate = jest.fn();
const mockSupabase = {};

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: mockSupabase }) }));
jest.mock("../../src/features/services/categories", () => ({ listServiceCategories: (...args: unknown[]) => mockCategories(...args) }));
jest.mock("../../src/features/services/api", () => ({
  createProfessionalService: (...args: unknown[]) => mockCreate(...args),
  listOwnerProfessionalServices: (...args: unknown[]) => mockAssignments(...args),
  listOwnerServices: (...args: unknown[]) => mockServices(...args),
  setProfessionalServiceActive: (...args: unknown[]) => mockSetActive(...args),
  updateProfessionalService: (...args: unknown[]) => mockUpdate(...args),
}));

import { ProfessionalServicesEditor } from "../../src/features/professionals/owner/ProfessionalServicesEditor";
import i18n from "../../src/i18n";

const service = (id: string, name: string) => ({ active: true, durationMinutes: 30, id, name, priceCents: 4000, priceOnRequest: false });
const assignment = (serviceId: string, over: object = {}) => ({ active: true, durationOverrideMinutes: null, id: `ps-${serviceId}`, priceOverrideCents: null, professionalId: "ana", serviceId, ...over });

async function open() {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const view = await render(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(ProfessionalServicesEditor, { onFeedback: jest.fn(), professional: { id: "ana", shopId: "shop-1" } as never }),
    ),
  );
  await waitFor(() => expect(view.getByTestId("professional-offers")).toBeTruthy());

  return view;
}

describe("what a professional does and does not offer", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    mockCategories.mockResolvedValue([]);
    mockServices.mockResolvedValue([service("s1", "Corte"), service("s2", "Barba"), service("s3", "Pezinho")]);
    mockAssignments.mockResolvedValue([assignment("s1", { durationOverrideMinutes: 45, priceOverrideCents: 5500 }), assignment("s2", { active: false })]);
    mockCreate.mockResolvedValue({});
    mockSetActive.mockResolvedValue({});
    mockUpdate.mockResolvedValue({});
  });

  it("puts what is offered under Oferece, with their own time and price, and the rest under Não oferece", async () => {
    const view = await open();

    expect(view.getByTestId("professional-offers")).toHaveTextContent(/^Oferece.*Corte.*45 min · R\$\s?55,00/);
    expect(view.getByTestId("professional-offers")).not.toHaveTextContent(/Barba|Pezinho/);
    expect(view.getByTestId("professional-not-offers")).toHaveTextContent(/^Não oferece.*Barba.*Oferecer.*Pezinho.*Oferecer/);
    expect(view.getByTestId("professional-not-offers")).not.toHaveTextContent(/Corte/);
  });

  it("says when nothing is offered yet", async () => {
    mockAssignments.mockResolvedValue([]);
    const view = await open();

    expect(view.getByTestId("professional-offers")).toHaveTextContent(/Ainda não oferece nenhum serviço\./);
  });

  it("hides Não oferece when everything is offered", async () => {
    mockAssignments.mockResolvedValue([assignment("s1"), assignment("s2"), assignment("s3")]);
    const view = await open();

    expect(view.queryByTestId("professional-not-offers")).toBeNull();
  });

  it("keeps the categories inside each part", async () => {
    mockCategories.mockResolvedValue([{ id: "c1", name: "Cabelo", position: 1, serviceIds: ["s1", "s3"] }]);
    const view = await open();

    await waitFor(() => expect(view.getByTestId("professional-offers")).toHaveTextContent(/Oferece.*Cabelo.*Corte/));
    expect(view.getByTestId("professional-not-offers")).toHaveTextContent(/Não oferece.*Cabelo.*Pezinho.*Outros.*Barba/);
  });

  it("shows a service with two categories once in its part, with both tags", async () => {
    mockCategories.mockResolvedValue([
      { id: "c1", name: "Cabelo", position: 1, serviceIds: ["s1"] },
      { id: "c2", name: "Barbearia", position: 2, serviceIds: ["s1"] },
    ]);
    const view = await open();

    await waitFor(() => expect(view.getByTestId("category-tags-s1")).toHaveTextContent("CabeloBarbearia"));
    expect(view.getAllByTestId("professional-service-s1")).toHaveLength(1);
    expect(view.queryByTestId("category-c2")).toBeNull();
  });

  it("assigns, unassigns and saves an override as before", async () => {
    const view = await open();

    await fireEvent.press(view.getByTestId("professional-assign-s2"));
    await waitFor(() => expect(mockSetActive).toHaveBeenCalledWith(mockSupabase, "ps-s2", true));
    await waitFor(() => expect(view.getByTestId("professional-assign-s3")).toBeEnabled());
    await fireEvent.press(view.getByTestId("professional-assign-s3"));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(mockSupabase, { professionalId: "ana", serviceId: "s3", shopId: "shop-1" }));
    await waitFor(() => expect(view.getByTestId("professional-unassign-s1")).toBeEnabled());
    await fireEvent.press(view.getByTestId("professional-override-edit-s1"));
    await fireEvent.press(view.getByTestId("professional-override-save"));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith(mockSupabase, "ps-s1", { durationOverrideMinutes: 45, priceOverrideCents: 5500 }));
    await waitFor(() => expect(view.getByTestId("professional-unassign-s1")).toBeEnabled());
    await fireEvent.press(view.getByTestId("professional-unassign-s1"));
    await waitFor(() => expect(mockSetActive).toHaveBeenCalledWith(mockSupabase, "ps-s1", false));
  });
});
