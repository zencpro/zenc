import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import AccountScreen from "../../app/(customer)/me/account";
import SecurityPasswordScreen from "../../app/(customer)/me/security/password";
import { changePassword, updateMyProfile } from "../../src/features/account/api";
import { listMyCustomers } from "../../src/features/customers/api";
import i18n from "../../src/i18n";

const CURRENT_SECRET = "old-secret-1";
const NEXT_SECRET = "new-secret-2";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-router", () => jest.requireActual("./band-mocks").createBandRouterMock());
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => jest.fn() }));
jest.mock("../../src/features/notifications/use-unread", () => jest.requireActual("./band-mocks").defaultUnreadMock);
jest.mock("../../src/lib/supabase/client", () => ({ createPasswordCheckClient: () => ({}) }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ session: { user: { email: "ana@example.com", id: "u1" } }, supabase: {} }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "s1" } }),
}));
jest.mock("../../src/features/account/use-my-profile", () => ({
  useMyProfile: () => ({ data: { avatarPath: null, avatarUrl: null, fullName: "Ana Souza", nickname: "Ana", phone: "11988887777" } }),
}));
jest.mock("../../src/features/customers/api", () => ({ listMyCustomers: jest.fn() }));
jest.mock("../../src/features/account/api", () => ({
  changeEmail: jest.fn(),
  changePassword: jest.fn(),
  updateMyProfile: jest.fn(),
  uploadMyAvatar: jest.fn(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });

  return { promise, resolve };
}

function wrap(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } });

  return React.createElement(QueryClientProvider, { client }, element);
}

async function submitEditingTwiceSameFrame(input: { props?: Record<string, unknown> }) {
  const handler = input.props?.onSubmitEditing;
  if (typeof handler !== "function") {
    throw new Error("No onSubmitEditing handler found");
  }
  await act(async () => {
    handler();
    handler();
  });
}

describe("customer account/security screens ignore duplicate Enter submits in the same frame", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(listMyCustomers).mockResolvedValue([]);
  });

  it("me/account saves profile once on two synchronous submitEditing events", async () => {
    const gate = deferred<void>();
    jest.mocked(updateMyProfile).mockReturnValue(gate.promise);
    const view = await render(wrap(React.createElement(AccountScreen)));

    await waitFor(() => expect(listMyCustomers).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.getByTestId("profile-save").props.accessibilityState?.disabled).toBeFalsy());
    const phoneInput = view.getByTestId("profile-phone");

    await submitEditingTwiceSameFrame(phoneInput);

    expect(updateMyProfile).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve(); await gate.promise; });
  });

  it("me/security/password calls changePassword once on two synchronous submitEditing events", async () => {
    const gate = deferred<"ok" | "wrong-password">();
    jest.mocked(changePassword).mockReturnValue(gate.promise);
    const view = await render(wrap(React.createElement(SecurityPasswordScreen)));

    await fireEvent.changeText(view.getByTestId("security-current"), CURRENT_SECRET);
    await fireEvent.changeText(view.getByTestId("security-next"), NEXT_SECRET);
    await fireEvent.changeText(view.getByTestId("security-confirm"), NEXT_SECRET);
    const confirmInput = view.getByTestId("security-confirm");

    await submitEditingTwiceSameFrame(confirmInput);

    expect(changePassword).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve("ok"); await gate.promise; });
  });
});
