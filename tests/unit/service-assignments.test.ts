import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { createProfessionalService, setProfessionalServiceActive, updateProfessionalService } from "../../src/features/services/api";
import { ServiceAssignments } from "../../src/features/services/ServiceAssignments";
import type { ProfessionalService, Service } from "../../src/features/services/types";
import type { OwnerProfessional } from "../../src/features/professionals/types";
import { DomainError } from "../../src/lib/errors/domain-errors";
import i18n from "../../src/i18n";

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: { marker: "supabase" } }) }));
jest.mock("../../src/features/services/api", () => ({
  createProfessionalService: jest.fn(),
  setProfessionalServiceActive: jest.fn(),
  updateProfessionalService: jest.fn(),
}));

const SHOP = "shop-1";
const professional = (id: string, name: string) => ({ active: true, id, name }) as OwnerProfessional;
const ana = professional("pro-ana", "Ana");
const bia = professional("pro-bia", "Bia");
const service = (over: Partial<Service> = {}): Service => ({ active: true, archivedAt: null, categoryId: null, description: null, durationMinutes: 30, id: "svc-1", isStandard: false, name: "Corte", priceCents: 4000, priceOnRequest: false, shopId: SHOP, ...over });
const assignment = (over: Partial<ProfessionalService> = {}): ProfessionalService => ({ active: true, archivedAt: null, durationOverrideMinutes: null, id: "ps-ana", priceOverrideCents: null, professionalId: "pro-ana", serviceId: "svc-1", shopId: SHOP, ...over });

function setup(props: { professionalServices?: ProfessionalService[]; professionals?: OwnerProfessional[]; service?: Service } = {}) {
  const onFeedback = jest.fn();
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });
  const invalidate = jest.spyOn(client, "invalidateQueries");
  const view = render(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(ServiceAssignments, { onFeedback, professionalServices: [], professionals: [ana, bia], service: service(), shopId: SHOP, ...props }),
    ),
  );

  return { invalidate, onFeedback, view };
}

describe("ServiceAssignments", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.resetAllMocks());

  it("lists every professional and says who offers the service, with its price and minutes", async () => {
    const { view } = setup({ professionalServices: [assignment()] });
    const rendered = await view;

    expect(rendered.getByTestId("assignment-svc-1-pro-ana")).toHaveTextContent(/Ana/);
    expect(rendered.getByTestId("assignment-svc-1-pro-ana")).toHaveTextContent(/30 min · R\$\s40,00/);
    expect(rendered.getByTestId("assignment-svc-1-pro-bia")).toHaveTextContent(/Bia/);
    expect(rendered.getByTestId("assignment-svc-1-pro-bia")).toHaveTextContent(/Não oferece/);
    expect(rendered.getByTestId("unassign-svc-1-pro-ana")).toBeTruthy();
    expect(rendered.getByTestId("override-edit-svc-1-pro-ana")).toBeTruthy();
    expect(rendered.getByTestId("assign-svc-1-pro-bia")).toBeTruthy();
    expect(rendered.queryByTestId("assign-svc-1-pro-ana")).toBeNull();
  });

  it("shows the professional's own price and minutes when the owner overrode them", async () => {
    const { view } = setup({ professionalServices: [assignment({ durationOverrideMinutes: 45, priceOverrideCents: 5500 })] });

    expect((await view).getByTestId("assignment-svc-1-pro-ana")).toHaveTextContent(/45 min · R\$\s55,00/);
  });

  it("a price-on-request service reads 'A combinar'", async () => {
    const { view } = setup({ professionalServices: [assignment()], service: service({ priceCents: null, priceOnRequest: true }) });

    expect((await view).getByTestId("assignment-svc-1-pro-ana")).toHaveTextContent(/30 min · A combinar/);
  });

  it("an inactive assignment, or one for another service or professional, does not count as offered", async () => {
    const { view } = setup({
      professionalServices: [assignment({ active: false }), assignment({ id: "ps-bia-other", professionalId: "pro-bia", serviceId: "svc-other" })],
    });
    const rendered = await view;

    expect(rendered.getByTestId("assignment-svc-1-pro-ana")).toHaveTextContent(/Não oferece/);
    expect(rendered.getByTestId("assignment-svc-1-pro-bia")).toHaveTextContent(/Não oferece/);
  });

  it("lists nothing when the shop has no active professionals", async () => {
    const { view } = setup({ professionals: [] });

    expect((await view).queryByText("Não oferece")).toBeNull();
  });

  it("offering the service to a professional creates the assignment and refreshes the catalog", async () => {
    jest.mocked(createProfessionalService).mockResolvedValue(assignment() as never);
    const { invalidate, view } = setup();

    await fireEvent.press((await view).getByTestId("assign-svc-1-pro-bia"));

    await waitFor(() => expect(createProfessionalService).toHaveBeenCalledWith({ marker: "supabase" }, { professionalId: "pro-bia", serviceId: "svc-1", shopId: SHOP }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["owner-services"] }));
    expect(setProfessionalServiceActive).not.toHaveBeenCalled();
  });

  it("offering it again after it was taken away re-activates the old assignment instead of creating another", async () => {
    jest.mocked(setProfessionalServiceActive).mockResolvedValue(assignment() as never);
    const { view } = setup({ professionalServices: [assignment({ active: false })] });

    await fireEvent.press((await view).getByTestId("assign-svc-1-pro-ana"));

    await waitFor(() => expect(setProfessionalServiceActive).toHaveBeenCalledWith({ marker: "supabase" }, "ps-ana", true));
    expect(createProfessionalService).not.toHaveBeenCalled();
  });

  it("'Deixar de oferecer' archives the assignment", async () => {
    jest.mocked(setProfessionalServiceActive).mockResolvedValue(assignment({ active: false }) as never);
    const { invalidate, view } = setup({ professionalServices: [assignment()] });

    await fireEvent.press((await view).getByTestId("unassign-svc-1-pro-ana"));

    await waitFor(() => expect(setProfessionalServiceActive).toHaveBeenCalledWith({ marker: "supabase" }, "ps-ana", false));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["owner-services"] }));
  });

  it("a failed call tells the owner with the translated error, or the generic message, and does not refresh", async () => {
    jest.mocked(createProfessionalService).mockRejectedValueOnce(new DomainError("BOOKING_FORBIDDEN", "no")).mockRejectedValueOnce(new Error("boom"));
    const { invalidate, onFeedback, view } = setup();
    const rendered = await view;

    await fireEvent.press(rendered.getByTestId("assign-svc-1-pro-bia"));
    await waitFor(() => expect(onFeedback).toHaveBeenCalledTimes(1));
    expect(onFeedback).toHaveBeenLastCalledWith("Você não pode criar este agendamento.", "error");

    await fireEvent.press(rendered.getByTestId("assign-svc-1-pro-bia"));
    await waitFor(() => expect(onFeedback).toHaveBeenCalledTimes(2));
    expect(onFeedback).toHaveBeenLastCalledWith("Não foi possível atualizar o serviço.", "error");
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("the buttons are disabled while a change is saving", async () => {
    let finish: (value: unknown) => void = () => {};

    jest.mocked(createProfessionalService).mockReturnValue(new Promise((resolve) => { finish = resolve; }) as never);
    const { view } = setup({ professionalServices: [assignment()] });
    const rendered = await view;

    await fireEvent.press(rendered.getByTestId("assign-svc-1-pro-bia"));

    await waitFor(() => expect(rendered.getByTestId("unassign-svc-1-pro-ana")).toBeDisabled());
    expect(rendered.getByTestId("override-edit-svc-1-pro-ana")).toBeDisabled();
    finish(assignment());
    await waitFor(() => expect(rendered.getByTestId("unassign-svc-1-pro-ana")).toBeEnabled());
  });

  describe("price and duration for one professional", () => {
    it("opens with the current overrides and saves the new ones, then closes and says it was saved", async () => {
      jest.mocked(updateProfessionalService).mockResolvedValue(assignment() as never);
      const { invalidate, onFeedback, view } = setup({ professionalServices: [assignment({ durationOverrideMinutes: 45, priceOverrideCents: 5500 })] });
      const rendered = await view;

      await fireEvent.press(rendered.getByTestId("override-edit-svc-1-pro-ana"));
      expect(rendered.getByTestId("override-price").props.value).toBe("R$ 55,00");
      expect(rendered.getByTestId("override-duration").props.value).toBe("45");

      await fireEvent.changeText(rendered.getByTestId("override-price"), "7590");
      await fireEvent.changeText(rendered.getByTestId("override-duration"), "50");
      await fireEvent.press(rendered.getByTestId("override-save"));

      await waitFor(() => expect(updateProfessionalService).toHaveBeenCalledWith({ marker: "supabase" }, "ps-ana", { durationOverrideMinutes: 50, priceOverrideCents: 7590 }));
      await waitFor(() => expect(onFeedback).toHaveBeenCalledWith("Salvo.", "success"));
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["owner-services"] });
      expect(rendered.queryByTestId("override-save")).toBeNull();
    });

    it("emptying both fields sends nulls, so the professional goes back to the service's own price and minutes", async () => {
      jest.mocked(updateProfessionalService).mockResolvedValue(assignment() as never);
      const { view } = setup({ professionalServices: [assignment({ durationOverrideMinutes: 45, priceOverrideCents: 5500 })] });
      const rendered = await view;

      await fireEvent.press(rendered.getByTestId("override-edit-svc-1-pro-ana"));
      await fireEvent.changeText(rendered.getByTestId("override-price"), "");
      await fireEvent.changeText(rendered.getByTestId("override-duration"), "");
      await fireEvent.press(rendered.getByTestId("override-save"));

      await waitFor(() => expect(updateProfessionalService).toHaveBeenCalledWith({ marker: "supabase" }, "ps-ana", { durationOverrideMinutes: null, priceOverrideCents: null }));
    });

    it("starts empty when nothing was overridden yet", async () => {
      const { view } = setup({ professionalServices: [assignment()] });
      const rendered = await view;

      await fireEvent.press(rendered.getByTestId("override-edit-svc-1-pro-ana"));

      expect(rendered.getByTestId("override-price").props.value).toBe("");
      expect(rendered.getByTestId("override-duration").props.value).toBe("");
    });

    it("Cancel closes the form without saving", async () => {
      const { view } = setup({ professionalServices: [assignment()] });
      const rendered = await view;

      await fireEvent.press(rendered.getByTestId("override-edit-svc-1-pro-ana"));
      await fireEvent.press(rendered.getByText("Cancelar"));

      expect(rendered.queryByTestId("override-save")).toBeNull();
      expect(updateProfessionalService).not.toHaveBeenCalled();
    });

    it("a failed save keeps the form open and reports the error", async () => {
      jest.mocked(updateProfessionalService).mockRejectedValue(new Error("boom"));
      const { onFeedback, view } = setup({ professionalServices: [assignment()] });
      const rendered = await view;

      await fireEvent.press(rendered.getByTestId("override-edit-svc-1-pro-ana"));
      await fireEvent.changeText(rendered.getByTestId("override-duration"), "50");
      await fireEvent.press(rendered.getByTestId("override-save"));

      await waitFor(() => expect(onFeedback).toHaveBeenCalledWith("Não foi possível atualizar o serviço.", "error"));
      expect(rendered.getByTestId("override-save")).toBeTruthy();
    });

    it("a price-on-request service has no price field, only the duration", async () => {
      const { view } = setup({ professionalServices: [assignment()], service: service({ priceCents: null, priceOnRequest: true }) });
      const rendered = await view;

      await fireEvent.press(rendered.getByTestId("override-edit-svc-1-pro-ana"));

      expect(rendered.queryByTestId("override-price")).toBeNull();
      expect(rendered.getByTestId("override-duration")).toBeTruthy();
    });

    it("editing is per professional: the form opens only under the one that was chosen", async () => {
      const { view } = setup({ professionalServices: [assignment(), assignment({ id: "ps-bia", professionalId: "pro-bia" })] });
      const rendered = await view;

      await fireEvent.press(rendered.getByTestId("override-edit-svc-1-pro-bia"));

      expect(rendered.getAllByTestId("override-save")).toHaveLength(1);
      expect(rendered.getByTestId("assignment-svc-1-pro-bia")).toContainElement(rendered.getByTestId("override-save"));
    });
  });
});
