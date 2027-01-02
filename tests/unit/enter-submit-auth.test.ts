import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import LoginScreen from "../../app/(auth)/login";
import SignupScreen from "../../app/(auth)/signup";
import ForgotPasswordScreen from "../../app/(auth)/forgot-password";
import ResetPasswordScreen from "../../app/reset-password";
import { completePasswordSetup, requestPasswordReset, signInWithPassword, signUpCustomer, signupPhoneAvailable } from "../../src/features/auth/api";
import i18n from "../../src/i18n";

const FAKE_SECRET = "secret-1234";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockDismissTo = jest.fn();
const mockCanGoBack = jest.fn(() => false);
let mockSession: { user: { id: string } } | null = { user: { id: "u1" } };
let mockSessionEnded = false;
let mockShopStatus = "ready";
let mockShop: { id: string; ready: boolean; selfBooking: boolean } | null = { id: "s1", ready: true, selfBooking: true };
let mockRecoveryStatus = "ready";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-linking", () => ({ addEventListener: () => ({ remove: jest.fn() }), createURL: (path: string) => `https://example.test${path}`, getInitialURL: async () => null }));
jest.mock("expo-router", () => ({
  Redirect: () => null,
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual("react") as typeof import("react");
    useEffect(() => callback(), [callback]);
  },
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ back: mockBack, canGoBack: mockCanGoBack, dismissTo: mockDismissTo, navigate: jest.fn(), push: mockPush, replace: mockReplace }),
  useSegments: () => ["reset-password"],
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ isLoading: false, session: mockSession, sessionEnded: mockSessionEnded, supabase: {} }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => ({ shop: mockShop, status: mockShopStatus }),
  useOptionalCurrentShop: () => ({ shop: mockShop, status: mockShopStatus }),
}));
jest.mock("../../src/features/shops/my-shop", () => ({
  useMyWorkPlace: () => ({ data: null, isError: false }),
}));
jest.mock("../../src/features/auth/recovery", () => ({
  hasRecovery: () => true,
  isInvite: () => false,
  parseRecoveryUrl: () => ({ kind: "none" }),
  resolveRecoveryStatus: () => mockRecoveryStatus,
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
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanGoBack.mockReturnValue(false);
    mockSession = { user: { id: "u1" } };
    mockSessionEnded = false;
    mockShopStatus = "ready";
    mockShop = { id: "s1", ready: true, selfBooking: true };
    mockRecoveryStatus = "ready";
  });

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

describe("auth screens band and navigation", () => {
  const { Platform } = jest.requireActual("react-native") as typeof import("react-native");

  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, "OS", "web");
    mockCanGoBack.mockReturnValue(false);
    mockSession = null;
    mockSessionEnded = false;
    mockShopStatus = "ready";
    mockShop = { id: "s1", ready: true, selfBooking: true };
    mockRecoveryStatus = "ready";
  });
  afterEach(() => jest.restoreAllMocks());

  it("login band has back arrow only, no logo, and keeps page logo and hub button", async () => {
    const view = await render(React.createElement(LoginScreen));
    const band = view.getByTestId("shop-hub-band");

    expect(band).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.queryByTestId("notification-bell")).toBeNull();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
    // Only the big page HubLogo exists, not a second logo in the band.
    expect(view.getAllByTestId("back-to-hub")).toHaveLength(1);
    expect(view.getByTestId("login-back-to-hub")).toBeTruthy();
  });

  it("login arrow goes back in history when possible", async () => {
    mockCanGoBack.mockReturnValue(true);
    const view = await render(React.createElement(LoginScreen));

    await fireEvent.press(view.getByTestId("back"));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("login arrow falls back to /home on a shop host and / on the bare hub", async () => {
    const shopView = await render(React.createElement(LoginScreen));
    await fireEvent.press(shopView.getByTestId("back"));
    expect(mockReplace).toHaveBeenCalledWith("/home");

    mockReplace.mockClear();
    mockShopStatus = "no-slug";
    mockShop = null;
    const hubView = await render(React.createElement(LoginScreen));
    await fireEvent.press(hubView.getByTestId("back"));
    expect(mockReplace).toHaveBeenCalledWith("/");
  });

  it("login hides the arrow on native after sessionEnded and keeps it on web", async () => {
    mockSessionEnded = true;
    const mockAssign = jest.fn();
    const originalLocation = globalThis.window?.location;
    Object.defineProperty(globalThis.window, "location", {
      configurable: true,
      value: { assign: mockAssign, hostname: "alfa.zencpro.app", port: "", protocol: "https:" },
    });

    try {
      const webView = await render(React.createElement(LoginScreen));
      await fireEvent.press(webView.getByTestId("back"));
      expect(mockAssign).toHaveBeenCalledTimes(1);

      jest.replaceProperty(Platform, "OS", "ios");
      const nativeView = await render(React.createElement(LoginScreen));
      expect(nativeView.getByTestId("shop-hub-band")).toBeTruthy();
      expect(nativeView.queryByTestId("back")).toBeNull();
    } finally {
      if (originalLocation === undefined) delete (globalThis.window as { location?: Location }).location;
      else Object.defineProperty(globalThis.window, "location", { configurable: true, value: originalLocation });
    }
  });

  it("signup has back and logo, no bell or Entrar, and returns via dismissTo('/login')", async () => {
    const view = await render(React.createElement(SignupScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("wordmark", { includeHiddenElements: true })).toBeTruthy();
    expect(view.queryByTestId("notification-bell")).toBeNull();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();

    await fireEvent.press(view.getByTestId("back"));
    expect(mockDismissTo).toHaveBeenCalledWith("/login");
    expect(mockReplace).not.toHaveBeenCalled();

    mockDismissTo.mockClear();
    await fireEvent.press(view.getByText(i18n.t("auth.signup.haveAccount")));
    expect(mockDismissTo).toHaveBeenCalledWith("/login");
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("signup confirmation branch keeps the band and returns via dismissTo('/login')", async () => {
    const originalLocation = globalThis.window?.location;
    Object.defineProperty(globalThis.window, "location", {
      configurable: true,
      value: { host: "alfa.zencpro.app", hostname: "alfa.zencpro.app", origin: "https://alfa.zencpro.app", pathname: "/signup", port: "", protocol: "https:", search: "" },
    });
    jest.mocked(signupPhoneAvailable).mockResolvedValue(true);
    jest.mocked(signUpCustomer).mockResolvedValue({ needsEmailConfirmation: true });
    try {
      const view = await render(React.createElement(SignupScreen));

      await fireEvent.changeText(view.getByTestId("signup-name"), "Ana Souza");
      await fireEvent.changeText(view.getByTestId("signup-email"), "ana@example.com");
      await fireEvent.changeText(view.getByTestId("signup-password"), FAKE_SECRET);
      await fireEvent.changeText(view.getByTestId("signup-confirm-password"), FAKE_SECRET);
      await fireEvent.press(view.getByTestId("signup-accept-terms"));
      await fireEvent.press(view.getByTestId("signup-submit"));

      await waitFor(() => expect(view.getByText(i18n.t("auth.signup.checkEmailTitle"))).toBeTruthy());
      expect(view.getByTestId("shop-hub-band")).toBeTruthy();
      await fireEvent.press(view.getByText(i18n.t("auth.signup.backToSignIn")));
      expect(mockDismissTo).toHaveBeenCalledWith("/login");
      expect(mockReplace).not.toHaveBeenCalled();
    } finally {
      if (originalLocation === undefined) delete (globalThis.window as { location?: Location }).location;
      else Object.defineProperty(globalThis.window, "location", { configurable: true, value: originalLocation });
    }
  });

  it("forgot-password has back and logo, no bell or Entrar, and returns via dismissTo('/login')", async () => {
    const view = await render(React.createElement(ForgotPasswordScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("wordmark", { includeHiddenElements: true })).toBeTruthy();
    expect(view.queryByTestId("notification-bell")).toBeNull();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();

    await fireEvent.press(view.getByTestId("back"));
    expect(mockDismissTo).toHaveBeenCalledWith("/login");
    expect(mockReplace).not.toHaveBeenCalled();

    mockDismissTo.mockClear();
    await fireEvent.press(view.getByText(i18n.t("auth.reset.backToSignIn")));
    expect(mockDismissTo).toHaveBeenCalledWith("/login");
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each(["checking", "invalid", "ready"] as const)("reset-password keeps the band in %s state", async (state) => {
    mockRecoveryStatus = state;
    const view = await render(React.createElement(ResetPasswordScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.getByTestId("wordmark", { includeHiddenElements: true })).toBeTruthy();
    expect(view.queryByTestId("notification-bell")).toBeNull();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
  });
});
