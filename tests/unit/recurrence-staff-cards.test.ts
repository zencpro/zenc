import React from "react";
import { fireEvent, render } from "@testing-library/react-native";

import { CancellationCard } from "../../src/features/recurrence/CancellationCard";
import { RequestCard } from "../../src/features/recurrence/RequestCard";

const request = { professionalId: "b1", professionalName: "Rafael Souza", customerName: "Carlos Mendes", customerPhone: null, id: "rq1", normalCents: 4500, recurrenceCents: 4000, serviceName: "Corte masculino", startDate: "2026-10-22", startTime: "14:00", weeks: 1 };

describe("RequestCard", () => {
  it("follows the plan card standard when the request has a special price", async () => {
    const view = await render(React.createElement(RequestCard, { busy: false, onDecide: jest.fn(), request }));

    expect(view.getByText(/Corte masculino/)).toBeTruthy();
    expect(view.getByText("R$ 160,00")).toBeTruthy();
    expect(view.getByText("R$ 40,00 per session · 4 sessions in 4 weeks = R$ 160,00")).toBeTruthy();
    expect(view.getByText("Regular price R$ 45,00")).toBeTruthy();
    expect(view.getByText("Carlos Mendes")).toBeTruthy();
    expect(view.getByText("Rafael Souza")).toBeTruthy();
    expect(view.getByText(/14:00/)).toBeTruthy();
  });

  it("shows the regular price as the value, with its label, when there is no special price", async () => {
    const view = await render(React.createElement(RequestCard, { busy: false, onDecide: jest.fn(), request: { ...request, recurrenceCents: null } }));

    expect(view.getByText("R$ 45,00")).toBeTruthy();
    expect(view.getByText("Regular price")).toBeTruthy();
    expect(view.queryByText(/per session/)).toBeNull();
  });

  it("confirms before rejecting a request and does not call onDecide on cancel", async () => {
    const onDecide = jest.fn();
    const view = await render(React.createElement(RequestCard, { busy: false, onDecide, request }));

    await fireEvent.press(view.getByTestId("request-reject-rq1"));
    expect(onDecide).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
    expect(onDecide).not.toHaveBeenCalled();

    await fireEvent.press(view.getByTestId("request-reject-rq1"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    expect(onDecide).toHaveBeenCalledWith(false);
  });
});

describe("CancellationCard", () => {
  it("shows service and periodicity without a value, then customer and professional", async () => {
    const view = await render(React.createElement(CancellationCard, { busy: false, onDecide: jest.fn(), request: { professionalName: "Rafael Souza", customerName: "Ana Souza", customerPhone: null, requestedAt: "2026-10-20T10:00:00Z", seriesId: "s1", serviceName: "Corte masculino", weeks: 1 } }));

    expect(view.getByText(/Corte masculino/)).toBeTruthy();
    expect(view.getByText("Ana Souza")).toBeTruthy();
    expect(view.getByText("Rafael Souza")).toBeTruthy();
    expect(view.queryByTestId("plan-amount")).toBeNull();
  });

  it("confirms before accepting a cancellation and does not call onDecide on cancel", async () => {
    const onDecide = jest.fn();
    const view = await render(React.createElement(CancellationCard, { busy: false, onDecide, request: { professionalName: "Rafael Souza", customerName: "Ana Souza", customerPhone: null, requestedAt: "2026-10-20T10:00:00Z", seriesId: "s1", serviceName: "Corte masculino", weeks: 1 } }));

    await fireEvent.press(view.getByTestId("cancellation-accept-s1"));
    expect(onDecide).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
    expect(onDecide).not.toHaveBeenCalled();

    await fireEvent.press(view.getByTestId("cancellation-accept-s1"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    expect(onDecide).toHaveBeenCalledWith(true);
  });
});
