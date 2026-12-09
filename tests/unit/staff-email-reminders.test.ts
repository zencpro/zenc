import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockEq = jest.fn();
let mockRows: unknown[] = [];

jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    session: { user: { id: "u1" } },
    supabase: { from: () => ({ select: () => ({ eq: (...args: unknown[]) => (mockEq(...args), { limit: async () => ({ data: mockRows, error: null }) }) }) }) },
  }),
}));
jest.mock("../../src/features/account/EmailRemindersSwitch", () => ({
  EmailRemindersSwitch: () => jest.requireActual("react").createElement(jest.requireActual("react-native").View, { testID: "switch" }),
}));

import { CustomerEmailReminders } from "../../src/features/account/CustomerEmailReminders";

const show = () => render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) }, React.createElement(CustomerEmailReminders)));

describe("staff settings: the reminder e-mail switch", () => {
  it("is there for someone who also has bookings as a customer", async () => {
    mockRows = [{ id: "c1" }];
    const view = await show();

    await waitFor(() => expect(view.getByTestId("switch")).toBeTruthy());
    // Their own record: an owner can read every customer of the business.
    expect(mockEq).toHaveBeenCalledWith("user_id", "u1");
  });

  it("is not for anyone else", async () => {
    mockRows = [];
    const view = await show();

    await waitFor(() => expect(mockEq).toHaveBeenCalled());
    expect(view.queryByTestId("switch")).toBeNull();
  });
});
