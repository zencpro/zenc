import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { setProfessionalCompensation } from "../../src/features/professionals/api";
import { CompensationEditor } from "../../src/features/professionals/owner/CompensationEditor";
import type { OwnerProfessional, ProfessionalCompensation } from "../../src/features/professionals/types";
import i18n from "../../src/i18n";

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("../../src/features/professionals/api", () => ({ setProfessionalCompensation: jest.fn() }));

const salary: ProfessionalCompensation = { amountCents: 200000, commissionPercent: 10, config: { day1: 5, day2: null, schedule: "monthly" }, type: "salary" };

function renderWith(compensation: ProfessionalCompensation) {
  const professional: OwnerProfessional = {
    active: true, archivedAt: null, avatarUrl: null, bio: null, compensation, id: "p1", invitedAt: null, name: "Ana",
    payout: { config: { day1: null, day2: null, schedule: "none" }, trackingStart: null }, shopId: "s1", userId: null,
  };
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return render(React.createElement(QueryClientProvider, { client }, React.createElement(CompensationEditor, { onFeedback: jest.fn(), professional })));
}

describe("owner: fixed salary on the compensation card", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.mocked(setProfessionalCompensation).mockReset().mockResolvedValue(salary));

  it("sets a salary with its pay day; the percent left empty means none", async () => {
    const view = await renderWith({ commissionPercent: 40, type: "commission" });

    await fireEvent.press(view.getByTestId("professional-comp-edit"));
    await fireEvent.press(view.getByTestId("comp-type-salary"));

    expect(view.getByTestId("payout-schedule-monthly")).toBeTruthy();
    expect(view.queryByTestId("payout-schedule-none")).toBeNull();
    expect(view.getByTestId("comp-salary-percent").props.value).toBe("");
    expect(view.getByTestId("comp-save")).toBeDisabled();

    await fireEvent.changeText(view.getByTestId("comp-salary"), "200000");
    expect(view.getByTestId("comp-save")).toBeDisabled();
    await fireEvent.changeText(view.getByTestId("payout-day-1"), "5");
    await fireEvent.press(view.getByTestId("comp-save"));

    await waitFor(() => expect(setProfessionalCompensation).toHaveBeenCalledWith({}, "p1", { ...salary, commissionPercent: 0 }));
  });

  it("changes a salaried percent without asking about earlier appointments", async () => {
    const view = await renderWith(salary);

    await fireEvent.press(view.getByTestId("professional-comp-edit"));
    await fireEvent.changeText(view.getByTestId("comp-salary-percent"), "15");
    await fireEvent.press(view.getByTestId("comp-save"));

    await waitFor(() => expect(setProfessionalCompensation).toHaveBeenCalledWith({}, "p1", { ...salary, commissionPercent: 15 }));
    expect(view.queryByText(i18n.t("owner.professionals.commissionChange.title"))).toBeNull();
  });

  it("reads the salary in the summary and keeps the schedule inside the form", async () => {
    const view = await renderWith(salary);

    expect(view.getByTestId("professional-comp-summary")).toHaveTextContent(/Salário fixo R\$\s2\.000,00 \+ 10% · Mensal · dia 5/);
    expect(view.queryByTestId("payout-schedule-summary")).toBeNull();
  });

  it("leaves the percent out of the summary when there is none", async () => {
    const view = await renderWith({ ...salary, commissionPercent: 0 });

    expect(view.getByTestId("professional-comp-summary")).toHaveTextContent(/Salário fixo R\$\s2\.000,00 · Mensal · dia 5/);
  });
});
