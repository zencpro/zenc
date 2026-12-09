import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { DuplicateCustomerDialog } from "../../src/features/customers/DuplicateCustomerDialog";
import i18n from "../../src/i18n";

const joao = { fullName: "João da Silva", id: "c1", phone: "11999990001" };
const other = { fullName: "Joao da Silva", id: "c2", phone: null };

const show = (matches: Array<typeof joao | typeof other>, handlers: Partial<Record<"onClose" | "onCreate" | "onUse", jest.Mock>> = {}) =>
  React.createElement(DuplicateCustomerDialog, { matches, onClose: handlers.onClose ?? jest.fn(), onCreate: handlers.onCreate ?? jest.fn(), onUse: handlers.onUse ?? jest.fn() });

describe("DuplicateCustomerDialog", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("is closed without matches", async () => {
    const view = await render(show([]));

    expect(view.queryByTestId("duplicate-customer")).toBeNull();
  });

  it("with one match says who exists, with the phone, and offers to use them or create another", async () => {
    const onUse = jest.fn();
    const onCreate = jest.fn();
    const view = await render(show([joao], { onCreate, onUse }));

    expect(view.getByTestId("duplicate-customer")).toHaveTextContent(/Já existe João da Silva/);
    expect(view.getByTestId("duplicate-customer")).toHaveTextContent(/\(11\) 99999-0001/);
    await fireEvent.press(view.getByText("Usar este cliente"));
    expect(onUse).toHaveBeenCalledWith(joao);
    await fireEvent.press(view.getByText("Criar outro mesmo assim"));
    expect(onCreate).toHaveBeenCalled();
  });

  it("with several lists them all, each with its own button", async () => {
    const onUse = jest.fn();
    const view = await render(show([joao, other], { onUse }));

    expect(view.getAllByText("Usar este")).toHaveLength(2);
    await fireEvent.press(view.getByTestId("duplicate-use-c2"));
    expect(onUse).toHaveBeenCalledWith(other);
    expect(view.getByTestId("duplicate-create")).toBeTruthy();
  });

  it("shows a masked phone as it came, without trying to format it", async () => {
    const view = await render(show([{ ...joao, phone: "•••• 0001" }]));

    expect(view.getByText("•••• 0001")).toBeTruthy();
  });

  it("closes with the X and with a tap outside", async () => {
    const onClose = jest.fn();
    const view = await render(show([joao], { onClose }));

    await fireEvent.press(view.getByTestId("duplicate-customer-close"));
    await fireEvent.press(view.getByTestId("duplicate-customer-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
