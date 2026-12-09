import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { CustomerPicker } from "../../src/features/customers/CustomerPicker";
import { NewCustomerForm } from "../../src/features/customers/NewCustomerForm";
import i18n from "../../src/i18n";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));

const ana = { id: "c1", name: "Ana Souza" };
const testIDs = { add: "professional-book-new-customer", back: "professional-book-new-customer-back", form: "professional-book", list: "professional-book-customers", search: "professional-book-search" };
const client = new QueryClient();
const picker = (props: Record<string, unknown>) => React.createElement(QueryClientProvider, { client }, React.createElement(CustomerPicker, { adding: false, create: jest.fn(), customers: [], onAddingChange: jest.fn(), onPick: jest.fn(), onSearch: jest.fn(), search: "", testIDs, ...props } as never));
// The form of "Novo cliente" (inside the picker): the behaviours of the e-mail hint, the phone digits and the same-name warning.
const form = (props: { findByName?: jest.Mock; onCreate: jest.Mock; onUse: jest.Mock }) => React.createElement(NewCustomerForm, { ...props, testIDPrefix: "professional-book" });

describe("CustomerPicker", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("lists the customers and picks one at once", async () => {
    const onPick = jest.fn();
    const view = await render(picker({ customers: [ana], onPick }));

    await fireEvent.press(view.getByTestId("option-c1"));
    expect(onPick).toHaveBeenCalledWith({ id: "c1", name: "Ana Souza" });
  });

  it("searches as the professional types", async () => {
    const onSearch = jest.fn();
    const view = await render(picker({ onSearch }));

    await fireEvent.changeText(view.getByTestId("professional-book-search"), "ana");
    expect(onSearch).toHaveBeenCalledWith("ana");
  });

  it("opens the form with the Novo cliente button, and 'Escolher da lista' closes it", async () => {
    const onAddingChange = jest.fn();
    const view = await render(picker({ onAddingChange }));

    await fireEvent.press(view.getByTestId("professional-book-new-customer"));
    expect(onAddingChange).toHaveBeenCalledWith(true);
    await view.rerender(picker({ adding: true, onAddingChange }));
    await fireEvent.press(view.getByTestId("professional-book-new-customer-back"));
    expect(onAddingChange).toHaveBeenLastCalledWith(false);
  });
});

describe("NewCustomerForm", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("creates a new customer: needs a name, hints about the e-mail, hands over name, e-mail and phone digits", async () => {
    const onPick = jest.fn();
    const view = await render(form({ onCreate: onPick, onUse: jest.fn() }));

    expect(view.getByTestId("professional-book-customer-continue").props.accessibilityState?.disabled).toBe(true);
    expect(view.queryByTestId("professional-book-no-email")).toBeNull();
    await fireEvent.changeText(view.getByTestId("professional-book-name"), "Walk In");
    expect(view.getByTestId("professional-book-no-email")).toBeTruthy();
    await fireEvent.changeText(view.getByTestId("professional-book-email"), "walk@in.com");
    expect(view.queryByTestId("professional-book-no-email")).toBeNull();
    await fireEvent.changeText(view.getByTestId("professional-book-phone"), "(11) 99999-0000");
    await fireEvent.press(view.getByTestId("professional-book-customer-continue"));

    expect(onPick).toHaveBeenCalledWith({ email: "walk@in.com", name: "Walk In", phone: "11999990000" });
  });
});

describe("NewCustomerForm: a new customer with a name that already exists", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  const joao = { fullName: "João da Silva", id: "c9", phone: "11999990001" };
  const renderStep = async (findByName: jest.Mock, onPick = jest.fn()) => {
    const view = await render(form({ findByName, onCreate: onPick, onUse: onPick }));

    await fireEvent.changeText(view.getByTestId("professional-book-name"), "joao da silva");

    return { onPick, view };
  };

  it("warns before creating without an e-mail, and 'Usar este cliente' books the existing one", async () => {
    const findByName = jest.fn().mockResolvedValue([joao]);
    const { onPick, view } = await renderStep(findByName);

    await fireEvent.press(view.getByTestId("professional-book-customer-continue"));
    expect(findByName).toHaveBeenCalledWith("joao da silva");
    expect(onPick).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("duplicate-use-c9"));
    expect(onPick).toHaveBeenCalledWith(joao);
    expect(view.queryByTestId("duplicate-customer")).toBeNull();
  });

  it("'Criar outro mesmo assim' goes on with the new customer", async () => {
    const { onPick, view } = await renderStep(jest.fn().mockResolvedValue([joao]));

    await fireEvent.press(view.getByTestId("professional-book-customer-continue"));
    await fireEvent.press(view.getByTestId("duplicate-create"));
    expect(onPick).toHaveBeenCalledWith({ email: "", name: "joao da silva", phone: "" });
  });

  it("goes straight on when nobody has the name, or when the lookup fails (it is only a warning)", async () => {
    for (const findByName of [jest.fn().mockResolvedValue([]), jest.fn().mockRejectedValue(new Error("offline"))]) {
      const { onPick, view } = await renderStep(findByName);

      await fireEvent.press(view.getByTestId("professional-book-customer-continue"));
      expect(onPick).toHaveBeenCalledWith({ email: "", name: "joao da silva", phone: "" });
      expect(view.queryByTestId("duplicate-customer")).toBeNull();
      await view.unmount();
    }
  });

  it("does not ask when an e-mail is given: the e-mail match decides", async () => {
    const findByName = jest.fn();
    const { onPick, view } = await renderStep(findByName);

    await fireEvent.changeText(view.getByTestId("professional-book-email"), "j@x.com");
    await fireEvent.press(view.getByTestId("professional-book-customer-continue"));
    expect(findByName).not.toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith({ email: "j@x.com", name: "joao da silva", phone: "" });
  });
});
