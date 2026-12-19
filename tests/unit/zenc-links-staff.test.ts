import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Text } from "react-native";

const mockRpc = jest.fn();

jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: { role: "owner", userId: "o1" }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }) }));

import { useLinkMarks } from "../../src/features/customers/use-link-marks";
import i18n from "../../src/i18n";

beforeAll(async () => i18n.changeLanguage("pt"));

it("words the marks for appointments and records, the warning apart from the information", async () => {
  mockRpc.mockResolvedValue({
    data: [
      { account_name: "Marina A.", appointment_id: "a1", customer_id: "c1", refused_by: null },
      { account_name: null, appointment_id: "a2", customer_id: "c2", refused_by: "phone" },
      { account_name: "Marina A.", appointment_id: null, customer_id: "c1", refused_by: null },
      { account_name: null, appointment_id: null, customer_id: "c2", refused_by: "email" },
    ],
    error: null,
  });
  function Probe() {
    const marks = useLinkMarks();

    return React.createElement(Text, { testID: "out" }, [marks.appointment("a1"), marks.appointmentWarning("a1")?.text ?? "-", marks.appointment("a2") ?? "-", marks.appointmentWarning("a2")?.text, marks.record("c1"), marks.recordWarning("c2")?.text, marks.recordWarning("c2")?.hint, marks.record("none") ?? "-"].join("|"));
  }
  const view = await render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(Probe)));

  await waitFor(() => expect(view.getByTestId("out").props.children).toBe("Agendado pela conta Marina A.|-|-|Telefone não reconhecido pelo cliente|Conta Zenc: Marina A.|Contato não reconhecido pelo cliente|Confira o e-mail com o cliente|-"));
  expect(mockRpc).toHaveBeenCalledWith("staff_link_marks");
});

it("says a phone also lets the customer see the appointments, not only an e-mail", () => {
  expect(i18n.t("owner.customers.noEmailHint")).toBe("Sem e-mail, o cliente só vê os agendamentos no app se a conta dele tiver o mesmo celular.");
});
