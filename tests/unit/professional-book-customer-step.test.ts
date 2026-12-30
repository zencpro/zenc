import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { NewCustomerForm } from "../../src/features/customers/NewCustomerForm";
import i18n from "../../src/i18n";

// The picker itself is covered in staff-customer-field.
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));

// The form of "Novo cliente" (inside the picker): the behaviours of the e-mail hint, the phone digits and the same-name warning.
const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
const form = (props: { findByName?: jest.Mock; onCreate: jest.Mock; onUse: jest.Mock; showHeading?: boolean }) => React.createElement(QueryClientProvider, { client }, React.createElement(NewCustomerForm, { ...props, testIDPrefix: "professional-book" }));

describe("NewCustomerForm", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("creates a new customer: needs a name, hints about the e-mail, hands over name, e-mail and phone digits", async () => {
    const onPick = jest.fn();
    const view = await render(form({ onCreate: onPick, onUse: jest.fn() }));

    expect(view.getByTestId("professional-book-customer-continue").props.accessibilityState?.disabled).toBe(true);
    expect(view.queryByTestId("professional-book-no-email")).toBeNull();
    await fireEvent.changeText(view.getByTestId("professional-book-name"), "Walk In");
    expect(view.getByTestId("professional-book-no-email").props.children).toBe(
      "Sem e-mail, o cliente só vê os agendamentos no app se a conta dele tiver o mesmo celular.",
    );
    await fireEvent.changeText(view.getByTestId("professional-book-email"), "walk@in.com");
    expect(view.queryByTestId("professional-book-no-email")).toBeNull();
    await fireEvent.changeText(view.getByTestId("professional-book-phone"), "(11) 99999-0000");
    await fireEvent.press(view.getByTestId("professional-book-customer-continue"));

    expect(onPick).toHaveBeenCalledWith({ email: "walk@in.com", name: "Walk In", phone: "11999990000" });
  });

  it("shows its heading by default and hides it when showHeading is false", async () => {
    const shown = await render(form({ onCreate: jest.fn(), onUse: jest.fn() }));
    expect(shown.getAllByRole("header")).toHaveLength(1);
    await shown.unmount();

    const hidden = await render(form({ onCreate: jest.fn(), onUse: jest.fn(), showHeading: false }));
    expect(hidden.queryAllByRole("header")).toHaveLength(0);
    await hidden.unmount();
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
