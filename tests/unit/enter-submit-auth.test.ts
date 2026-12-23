import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import LoginScreen from "../../app/(auth)/login";
import SignupScreen from "../../app/(auth)/signup";
import ForgotPasswordScreen from "../../app/(auth)/forgot-password";
import ResetPasswordScreen from "../../app/reset-password";
import { completePasswordSetup, requestPasswordReset, signInWithPassword, signUpCustomer, signupPhoneAvailable } from "../../src/features/auth/api";
import i18n from "../../src/i18n";

const FAKE_SECRET = "secret-1234";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-linking", () => ({ addEventListener: () => ({ remove: jest.fn() }), createURL: (path: string) => `https://example.test${path}`, getInitialURL: async () => null }));
jest.mock("expo-router", () => ({
  Redirect: () => null,
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ isLoading: false, session: { user: { id: "u1" } }, supabase: {} }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: { id: "s1", ready: true, selfBooking: true }, status: "ready" }),
}));
jest.mock("../../src/features/auth/recovery", () => ({
  hasRecovery: () => true,
  isInvite: () => false,
  parseRecoveryUrl: () => ({ kind: "none" }),
  resolveRecoveryStatus: () => "ready",
}));
jest.mock("../../src/features/auth/api", () => ({
  completePasswordSetup: jest.fn(),
  requestPasswordReset: jest.fn(),
  signInWithPassword: jest.fn(),
  signUpCustomer: jest.fn(),
  signupPhoneAvailable: jest.fn(),
  startRecoverySession: jest.fn(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });

  return { promise, resolve };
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

describe("auth screens ignore duplicate Enter submits in the same frame", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => jest.clearAllMocks());

  it("login sends one sign-in request on two synchronous submitEditing events", async () => {
    const gate = deferred<void>();
    jest.mocked(signInWithPassword).mockReturnValue(gate.promise);
    const view = await render(React.createElement(LoginScreen));

    await fireEvent.changeText(view.getByTestId("login-email"), "ana@example.com");
    await fireEvent.changeText(view.getByTestId("login-password"), FAKE_SECRET);
    const input = view.getByTestId("login-password");

    await submitEditingTwiceSameFrame(input);

    expect(signInWithPassword).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve(); await gate.promise; });
  });

  it("signup sends one sign-up request on two synchronous submitEditing events", async () => {
    const gate = deferred<{ needsEmailConfirmation: boolean }>();
    jest.mocked(signupPhoneAvailable).mockResolvedValue(true);
    jest.mocked(signUpCustomer).mockReturnValue(gate.promise);
    const view = await render(React.createElement(SignupScreen));

    await fireEvent.changeText(view.getByTestId("signup-name"), "Ana Souza");
    await fireEvent.changeText(view.getByTestId("signup-email"), "ana@example.com");
    await fireEvent.changeText(view.getByTestId("signup-password"), FAKE_SECRET);
    await fireEvent.changeText(view.getByTestId("signup-confirm-password"), FAKE_SECRET);
    await fireEvent.press(view.getByTestId("signup-accept-terms"));
    const input = view.getByTestId("signup-confirm-password");

    await submitEditingTwiceSameFrame(input);

    await waitFor(() => expect(signUpCustomer).toHaveBeenCalledTimes(1));
    await act(async () => { gate.resolve({ needsEmailConfirmation: true }); await gate.promise; });
  });

  it("forgot-password sends one reset request on two synchronous submitEditing events", async () => {
    const gate = deferred<void>();
    jest.mocked(requestPasswordReset).mockReturnValue(gate.promise);
    const view = await render(React.createElement(ForgotPasswordScreen));

    await fireEvent.changeText(view.getByTestId("reset-email"), "ana@example.com");
    const input = view.getByTestId("reset-email");

    await submitEditingTwiceSameFrame(input);

    expect(requestPasswordReset).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve(); await gate.promise; });
  });

  it("reset-password saves once on two synchronous submitEditing events", async () => {
    const gate = deferred<"signed-in" | "signed-out">();
    jest.mocked(completePasswordSetup).mockReturnValue(gate.promise);
    const view = await render(React.createElement(ResetPasswordScreen));

    await fireEvent.changeText(view.getByTestId("reset-new"), FAKE_SECRET);
    await fireEvent.changeText(view.getByTestId("reset-confirm"), FAKE_SECRET);
    const input = view.getByTestId("reset-confirm");

    await submitEditingTwiceSameFrame(input);

    expect(completePasswordSetup).toHaveBeenCalledTimes(1);
    await act(async () => { gate.resolve("signed-out"); await gate.promise; });
  });
});
