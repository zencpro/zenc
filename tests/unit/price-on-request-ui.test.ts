import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));

import { AgendaCard } from "../../src/components/domain/AgendaCard";
import { AppointmentSheet } from "../../src/components/domain/AppointmentSheet";
import i18n from "../../src/i18n";
import { PricePrompt } from "../../src/features/appointments/PricePrompt";

const appointment = { durationMinutes: 60, id: "a1", priceCents: null, serviceName: "Tranças" };
const noop = () => undefined;

describe("PricePrompt", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("asks the price (required) and the duration, pre-filled with the estimate, to confirm", async () => {
    const onSubmit = jest.fn();

    await render(React.createElement(PricePrompt, { appointment, busy: false, confirm: true, error: null, onClose: noop, onSubmit }));

    expect(screen.getByText("Definir valor e confirmar")).toBeTruthy();
    expect(screen.getByTestId("price-prompt-duration").props.value).toBe("60");
    expect(screen.getByTestId("price-prompt-submit")).toBeDisabled();
    await fireEvent.press(screen.getByTestId("price-prompt-submit"));
    expect(onSubmit).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId("price-prompt-price"), "8000");
    await fireEvent.changeText(screen.getByTestId("price-prompt-duration"), "90");
    await fireEvent.press(screen.getByTestId("price-prompt-submit"));
    expect(onSubmit).toHaveBeenCalledWith({ durationMinutes: 90, priceCents: 8000 });
  });

  it("sends no duration when it is the estimate", async () => {
    const onSubmit = jest.fn();

    await render(React.createElement(PricePrompt, { appointment, busy: false, confirm: true, error: null, onClose: noop, onSubmit }));
    await fireEvent.changeText(screen.getByTestId("price-prompt-price"), "5000");
    await fireEvent.press(screen.getByTestId("price-prompt-submit"));

    expect(onSubmit).toHaveBeenCalledWith({ durationMinutes: null, priceCents: 5000 });
  });

  it("corrects an agreed price: its own title, the current price filled in", async () => {
    await render(React.createElement(PricePrompt, { appointment: { ...appointment, priceCents: 9000 }, busy: false, confirm: false, error: null, onClose: noop, onSubmit: noop }));

    expect(screen.getByText("Corrigir valor")).toBeTruthy();
    expect(screen.getByTestId("price-prompt-price").props.value).toBe("R$ 90,00");
    expect(screen.getByTestId("price-prompt-submit")).not.toBeDisabled();
  });

  it("a duration that is not a whole number blocks it; tapping outside, or the X, closes; an error shows", async () => {
    const onClose = jest.fn();

    await render(React.createElement(PricePrompt, { appointment, busy: false, confirm: true, error: "Esse tempo não cabe na agenda.", onClose, onSubmit: noop }));
    expect(screen.getByTestId("price-prompt-error")).toHaveTextContent("Esse tempo não cabe na agenda.");
    await fireEvent.changeText(screen.getByTestId("price-prompt-price"), "5000");
    await fireEvent.changeText(screen.getByTestId("price-prompt-duration"), "");
    expect(screen.getByTestId("price-prompt-submit")).toBeDisabled();
    await fireEvent.press(screen.getByTestId("price-prompt-close"));
    await fireEvent.press(screen.getByTestId("price-prompt-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("renders nothing without an appointment", async () => {
    await render(React.createElement(PricePrompt, { appointment: null, busy: false, confirm: true, error: null, onClose: noop, onSubmit: noop }));

    expect(screen.queryByTestId("price-prompt")).toBeNull();
  });
});

describe("AgendaCard", () => {
  const props = { actions: { complete: false, confirm: true, noShow: false }, appointmentId: "a1", busy: false, customerName: "Ana", onComplete: noop, onConfirm: noop, onNoShow: noop, onOpen: noop, status: "scheduled" as const, testPrefix: "owner" as const, timeLabel: "10:00" };

  it("tags a price-on-request appointment still without its price and reads 'Definir valor e confirmar'", async () => {
    await render(React.createElement(AgendaCard, { ...props, awaitingPrice: true }));

    expect(screen.getByTestId("owner-price-tag-a1")).toHaveTextContent("A combinar");
    expect(screen.getByTestId("owner-confirm-a1")).toHaveTextContent("Definir valor e confirmar");
  });

  it("is a normal card otherwise", async () => {
    await render(React.createElement(AgendaCard, props));

    expect(screen.queryByTestId("owner-price-tag-a1")).toBeNull();
    expect(screen.getByTestId("owner-confirm-a1")).toHaveTextContent("Confirmar");
  });
});

describe("AppointmentSheet", () => {
  const base = { customerName: "Ana", customerPhone: "11988887777", dateLabel: "03/12/2026", id: "a1", notes: null, serviceName: "Tranças", status: "scheduled" as const, timeLabel: "10:00" };
  const sheet = { busy: false, onCancel: noop, onClose: noop, testPrefix: "owner" as const };

  it("shows 'A combinar' instead of a price, and highlights the pre-filled WhatsApp", async () => {
    await render(React.createElement(AppointmentSheet, { ...sheet, appointment: { ...base, priceCents: null, priceOnRequest: true }, priceMessageUrl: "https://wa.me/5511988887777?text=oi" }));

    expect(screen.getByText("Tranças · A combinar")).toBeTruthy();
    expect(screen.getByTestId("owner-appt-whatsapp-price-a1")).toBeTruthy();
  });

  it("offers 'Corrigir valor' for an agreed price while it is open", async () => {
    const onCorrectPrice = jest.fn();

    await render(React.createElement(AppointmentSheet, { ...sheet, appointment: { ...base, priceCents: 9000, priceOnRequest: true, status: "confirmed" as const }, onCorrectPrice }));
    expect(screen.getByText("Tranças · R$ 90,00")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("owner-correct-price-a1"));
    expect(onCorrectPrice).toHaveBeenCalled();
  });

  it("no 'Corrigir valor' for a normal appointment or a completed one", async () => {
    const onCorrectPrice = jest.fn();

    await render(React.createElement(AppointmentSheet, { ...sheet, appointment: { ...base, priceCents: 4000, priceOnRequest: false }, onCorrectPrice }));
    expect(screen.queryByTestId("owner-correct-price-a1")).toBeNull();
    await render(React.createElement(AppointmentSheet, { ...sheet, appointment: { ...base, priceCents: 9000, priceOnRequest: true, status: "completed" as const }, onCorrectPrice }));
    expect(screen.queryByTestId("owner-correct-price-a1")).toBeNull();
  });

  it("opens an inline ConfirmDialog inside the single Modal to cancel, and Back returns to the sheet", async () => {
    const onCancel = jest.fn();
    const onClose = jest.fn();
    const view = await render(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, priceCents: 4000, status: "confirmed" as const },
        onCancel,
        onClose,
      }),
    );

    await fireEvent.press(view.getByTestId("owner-cancel-a1"));
    await waitFor(() => expect(view.getByTestId("confirm-dialog")).toBeTruthy());

    // Only one Modal (no nested sibling Modals on iOS)
    const modalMatches = JSON.stringify(view.toJSON()).match(/"type":"Modal"/g) ?? [];
    expect(modalMatches).toHaveLength(1);
    expect(onCancel).not.toHaveBeenCalled();

    const modal = view.getByTestId("owner-sheet-backdrop").parent;
    expect(modal).toBeTruthy();

    // Android Back closes the confirmation, not the sheet
    await fireEvent(modal!, "requestClose");
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    expect(onClose).not.toHaveBeenCalled();

    // Open again and press Voltar
    await fireEvent.press(view.getByTestId("owner-cancel-a1"));
    await waitFor(() => expect(view.getByTestId("confirm-dialog")).toBeTruthy());
    await fireEvent.press(view.getByTestId("confirm-dialog-cancel"));
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
    expect(onCancel).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Android Back with dialog closed closes the sheet
    await fireEvent(modal!, "requestClose");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("locks confirm while busy and closes the confirmation dialog when the action finishes", async () => {
    const onCancel = jest.fn();
    const view = await render(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, priceCents: 4000, status: "confirmed" as const },
        busy: false,
        onCancel,
      }),
    );

    await fireEvent.press(view.getByTestId("owner-cancel-a1"));
    await waitFor(() => expect(view.getByTestId("confirm-dialog-confirm")).toBeTruthy());
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));
    expect(onCancel).toHaveBeenCalledTimes(1);

    await view.rerender(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, priceCents: 4000, status: "confirmed" as const },
        busy: true,
        onCancel,
      }),
    );
    expect(view.getByTestId("confirm-dialog-confirm")).toBeDisabled();
    expect(view.getByTestId("confirm-dialog-cancel")).toBeDisabled();

    // Android Back while busy cannot dismiss the dialog or sheet
    const modal = view.getByTestId("owner-sheet-backdrop").parent;
    expect(modal).toBeTruthy();
    await fireEvent(modal!, "requestClose");
    expect(view.getByTestId("confirm-dialog")).toBeTruthy();

    await view.rerender(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, priceCents: 4000, status: "confirmed" as const },
        busy: false,
        onCancel,
      }),
    );
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
  });

  it("does not close the cancel confirmation when another action finishes while it is open", async () => {
    const onCancel = jest.fn();
    const view = await render(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, priceCents: 4000, status: "confirmed" as const },
        busy: false,
        onCancel,
      }),
    );

    await fireEvent.press(view.getByTestId("owner-cancel-a1"));
    await waitFor(() => expect(view.getByTestId("confirm-dialog")).toBeTruthy());

    await view.rerender(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, priceCents: 4000, status: "confirmed" as const },
        busy: true,
        onCancel,
      }),
    );
    await view.rerender(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, priceCents: 4000, status: "confirmed" as const },
        busy: false,
        onCancel,
      }),
    );

    expect(view.getByTestId("confirm-dialog")).toBeTruthy();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("shows the cancel confirmation only while its target id is open and still has an open status", async () => {
    const view = await render(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, id: "a1", priceCents: 4000, status: "confirmed" as const },
      }),
    );

    await fireEvent.press(view.getByTestId("owner-cancel-a1"));
    await waitFor(() => expect(view.getByTestId("confirm-dialog")).toBeTruthy());

    // Switching to another appointment hides the confirmation
    await view.rerender(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, id: "a2", priceCents: 4000, status: "confirmed" as const },
      }),
    );
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());

    // Switching back does not re-open it
    await view.rerender(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, id: "a1", priceCents: 4000, status: "confirmed" as const },
      }),
    );
    expect(view.queryByTestId("confirm-dialog")).toBeNull();

    // Open again, then appointment status becomes closed -> dialog hides
    await fireEvent.press(view.getByTestId("owner-cancel-a1"));
    await waitFor(() => expect(view.getByTestId("confirm-dialog")).toBeTruthy());
    await view.rerender(
      React.createElement(AppointmentSheet, {
        ...sheet,
        appointment: { ...base, id: "a1", priceCents: 4000, status: "completed" as const },
      }),
    );
    await waitFor(() => expect(view.queryByTestId("confirm-dialog")).toBeNull());
  });
});
