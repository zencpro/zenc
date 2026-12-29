import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { NewCustomerForm } from "../../src/features/customers/NewCustomerForm";
import type { CustomerNameMatch } from "../../src/features/customers/api";
import i18n from "../../src/i18n";

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: {} }) }));

describe("NewCustomerForm button lock", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("holds continue disabled while findByName is pending and creates once on duplicate-create double press", async () => {
    let resolveLookup!: (value: CustomerNameMatch[]) => void;
    const findByName = jest.fn(() => new Promise<CustomerNameMatch[]>((resolve) => { resolveLookup = resolve; }));
    const onCreate = jest.fn();
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
    const view = await render(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(NewCustomerForm, { findByName, onCreate, onUse: jest.fn(), testIDPrefix: "nc" }),
      ),
    );

    await fireEvent.changeText(view.getByTestId("nc-name"), "Ana Souza");
    const button = view.getByTestId("nc-customer-continue");

    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });

    expect(findByName).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("nc-customer-continue").props.accessibilityState?.disabled).toBe(true);

    await act(async () => { resolveLookup([{ fullName: "Ana Souza", id: "c1", phone: null }]); });
    const createAnyway = await view.findByTestId("duplicate-create");

    await act(async () => {
      fireEvent.press(createAnyway);
      fireEvent.press(createAnyway);
    });
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
  });
});
