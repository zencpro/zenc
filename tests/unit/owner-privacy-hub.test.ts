import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react-native";
import React from "react";

let mockRole: "customer" | "owner" | "professional" = "owner";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => jest.requireActual("./band-mocks").createBandRouterMock());
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: mockRole, userId: "u1" }, session: { user: { id: "u1" } }, supabase: {} }),
}));

import PrivacyScreen from "../../app/(customer)/me/privacy";
import { listMyCustomers } from "../../src/features/customers/api";
import i18n from "../../src/i18n";

const show = () =>
  render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } }) },
      React.createElement(PrivacyScreen),
    ),
  );

describe("hub /me/privacy role guard", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("hides account deletion and shows business link and owner note for owners", async () => {
    mockRole = "owner";
    const view = await show();

    expect(view.queryByTestId("profile-delete")).toBeNull();
    expect(view.getByTestId("privacy-link-business")).toBeTruthy();
    expect(view.getByTestId("owner-privacy-hint-info")).toBeTruthy();
  });

  it.each(["customer", "professional"] as const)("allows account deletion for %s", async (role) => {
    mockRole = role;
    const view = await show();

    expect(view.getByTestId("profile-delete")).toBeTruthy();
    expect(view.queryByTestId("privacy-link-business")).toBeNull();
    expect(view.queryByTestId("owner-privacy-hint-info")).toBeNull();
  });
});

describe("listMyCustomers user scoping", () => {
  it("filters by user_id when userId is provided so owner RLS cannot leak shop customers", async () => {
    const calls: Array<[string, unknown[]]> = [];
    const proxy: Record<string, unknown> = new Proxy({}, {
      get: (_target, name: string) => {
        if (name === "then") return (resolve: (value: unknown) => void) => resolve({ data: [], error: null });
        return (...args: unknown[]) => {
          calls.push([name, args]);
          return proxy;
        };
      },
    });
    const client = { from: jest.fn(() => proxy) };

    await listMyCustomers(client as never, "s1", "u1");
    expect(calls).toContainEqual(["eq", ["shop_id", "s1"]]);
    expect(calls).toContainEqual(["eq", ["user_id", "u1"]]);

    calls.length = 0;
    await listMyCustomers(client as never, "s1");
    expect(calls).toContainEqual(["eq", ["shop_id", "s1"]]);
    expect(calls).not.toContainEqual(["eq", ["user_id", expect.anything()]]);
  });
});
