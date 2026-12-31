import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockProfile = jest.fn();
const mockRpc = jest.fn();
let mockMounts = 0;

jest.mock("expo-router", () => {
  const { createElement, useEffect } = jest.requireActual("react");
  const { Text } = jest.requireActual("react-native");
  const Tabs = () => {
    useEffect(() => { mockMounts += 1; }, []);

    return createElement(Text, null, "the tabs");
  };
  Tabs.Screen = () => null;

  return {
    Tabs,
    useFocusEffect: (callback: () => void | (() => void)) => useEffect(callback, [callback]),
    usePathname: () => "/my-agenda",
    useRouter: () => ({ navigate: jest.fn(), push: jest.fn() }),
  };
});
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("../../src/features/notifications/use-push-registration", () => ({ usePushRegistration: jest.fn() }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useHardwareBack: jest.fn() }));
jest.mock("../../src/features/professionals/api", () => ({ getMyProfessionalProfile: () => mockProfile() }));
const mockSession = { profile: { role: "professional", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } };
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => mockSession }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => {
  const value = () => ({ shop: { id: "s1" } });
  return { useCurrentShop: value, useOptionalCurrentShop: value };
});

import ProfessionalLayout from "../../app/(professional)/_layout";
import { DomainError } from "../../src/lib/errors/domain-errors";

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(ProfessionalLayout)));

  return { client, view };
}

beforeEach(() => {
  mockMounts = 0;
  mockProfile.mockReset();
  mockRpc.mockReset().mockResolvedValue({ data: 0, error: null });
});

it("a refresh that fails keeps the tabs mounted, where the person was", async () => {
  mockProfile.mockResolvedValueOnce({ id: "p1" }).mockRejectedValue(new Error("offline"));
  const { client, view } = await open();

  await waitFor(() => expect(view.getByText("the tabs")).toBeTruthy());
  await act(async () => client.refetchQueries());
  await waitFor(() => expect(mockProfile).toHaveBeenCalledTimes(2));
  expect(view.getByText("the tabs")).toBeTruthy();
  expect(view.queryByTestId("professional-layout-retry")).toBeNull();
  expect(mockMounts).toBe(1);
});

it("while loading it shows the band and logo without the bell or unread polling", async () => {
  let resolveProfile!: (value: { id: string }) => void;
  mockProfile.mockReturnValueOnce(new Promise<{ id: string }>((resolve) => { resolveProfile = resolve; }));
  const { view } = await open();

  expect(view.getByTestId("shop-hub-band")).toBeTruthy();
  expect(view.getByTestId("wordmark")).toBeTruthy();
  expect(view.queryByTestId("notification-bell")).toBeNull();
  expect(mockRpc).not.toHaveBeenCalled();

  await act(async () => {
    resolveProfile({ id: "p1" });
  });
  await waitFor(() => expect(view.getByText("the tabs")).toBeTruthy());
});

it("with nothing loaded yet it offers to try again with no bell or unread call", async () => {
  mockProfile.mockRejectedValue(new Error("offline"));
  const { view } = await open();

  await waitFor(() => expect(view.getByTestId("professional-layout-retry")).toBeTruthy());
  expect(view.getByTestId("shop-hub-band")).toBeTruthy();
  expect(view.getByTestId("wordmark")).toBeTruthy();
  expect(view.queryByTestId("notification-bell")).toBeNull();
  expect(mockRpc).not.toHaveBeenCalled();
});

it("an account that is no longer linked loses the tabs and hides the bell", async () => {
  mockProfile.mockResolvedValueOnce({ id: "p1" }).mockRejectedValue(new DomainError("PROFESSIONAL_NOT_LINKED", "x"));
  const { client, view } = await open();

  await waitFor(() => expect(view.getByText("the tabs")).toBeTruthy());
  await act(async () => client.refetchQueries());
  await waitFor(() => expect(view.getByTestId("professional-layout-retry")).toBeTruthy());
  expect(view.queryByText("the tabs")).toBeNull();
  expect(view.getByTestId("shop-hub-band")).toBeTruthy();
  expect(view.getByTestId("wordmark")).toBeTruthy();
  expect(view.queryByTestId("notification-bell")).toBeNull();
  expect(mockRpc).not.toHaveBeenCalled();
});
