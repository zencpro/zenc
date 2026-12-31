import { render } from "@testing-library/react-native";
import React from "react";
import { Platform } from "react-native";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual("react") as typeof import("react");
    useEffect(() => callback(), [callback]);
  },
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "customer", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { auth: { signOut: jest.fn() } } }),
}));
jest.mock("../../src/features/legal/use-pending-legal", () => ({ usePendingLegal: () => ({ isLoading: false, pending: ["privacy"] }) }));
jest.mock("../../src/features/legal/use-accept-legal", () => ({ useAcceptLegal: () => ({ error: null, isError: false, isPending: false, mutate: jest.fn(), reset: jest.fn() }) }));

import AcceptTermsScreen from "../../app/accept-terms";
import i18n from "../../src/i18n";

describe("accept-terms screen band", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  afterEach(() => jest.restoreAllMocks());

  it("shows logo-only non-pressable band on web without arrow, bell, or Entrar", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    const view = await render(React.createElement(AcceptTermsScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.queryByTestId("back")).toBeNull();
    expect(view.queryByTestId("hub-band-back")).toBeNull();
    expect(view.queryByTestId("back-to-hub")).toBeNull();
    expect(view.getByTestId("wordmark")).toBeTruthy();
    expect(view.queryByTestId("notification-bell")).toBeNull();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
  });
});
