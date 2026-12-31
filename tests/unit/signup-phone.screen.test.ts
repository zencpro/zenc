import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockSignUp = jest.fn();
let mockShopStatus = "ready";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("react-native-keyboard-controller", () => ({ KeyboardAwareScrollView: jest.requireActual("react-native").ScrollView }));
jest.mock("expo-linking", () => ({ createURL: () => "http://app/" }));
jest.mock("expo-router", () => ({
  Redirect: () => null,
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual("react") as typeof import("react");
    useEffect(() => callback(), [callback]);
  },
  useRouter: () => ({ dismissTo: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ status: mockShopStatus }) }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ supabase: { auth: { signUp: (...args: unknown[]) => mockSignUp(...args) }, rpc: (...args: unknown[]) => mockRpc(...args) } }) }));

import SignupScreen from "../../app/(auth)/signup";
import i18n from "../../src/i18n";

const TAKEN = "Este telefone já está em outra conta. Use outro ou deixe em branco. Se ele é seu, fale com a Zenc.";
const VALUE = "Valor-de-teste-123";

async function fill(phone: string) {
  const view = await render(React.createElement(SignupScreen));

  await fireEvent.changeText(view.getByTestId("signup-name"), "Marina Alves");
  await fireEvent.changeText(view.getByTestId("signup-email"), "marina@example.com");
  if (phone) await fireEvent.changeText(view.getByTestId("signup-phone"), phone);
  await fireEvent.changeText(view.getByTestId("signup-password"), VALUE);
  await fireEvent.changeText(view.getByTestId("signup-confirm-password"), VALUE);
  await fireEvent.press(view.getByTestId("signup-accept-terms"));

  return view;
}

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  mockShopStatus = "ready";
  mockSignUp.mockResolvedValue({ data: { session: null }, error: null });
  mockRpc.mockResolvedValue({ data: true, error: null });
});
afterEach(() => jest.useRealTimers());

describe("a taken phone at signup", () => {
  it("creates no account, keeps everything typed and says so on the phone field", async () => {
    mockRpc.mockResolvedValue({ data: false, error: null });
    const view = await fill("81999991234");

    await fireEvent.press(view.getByTestId("signup-submit"));
    await waitFor(() => expect(view.getByText(TAKEN)).toBeTruthy());
    expect(mockSignUp).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith("signup_phone_available", { p_phone: "81999991234" });
    expect(view.getByTestId("signup-name").props.value).toBe("Marina Alves");
    expect(view.getByTestId("signup-password").props.value).toBe(VALUE);
    expect(view.getByTestId("signup-phone").props.value).toBe("(81) 99999-1234");
  });

  it("drops the message once the phone changes, and asks only on submit", async () => {
    mockRpc.mockResolvedValue({ data: false, error: null });
    const view = await fill("81999991234");

    expect(mockRpc).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("signup-submit"));
    await waitFor(() => expect(view.getByText(TAKEN)).toBeTruthy());
    await fireEvent.changeText(view.getByTestId("signup-phone"), "8199999123");
    expect(view.queryByText(TAKEN)).toBeNull();
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });

  it("asks nothing without a phone", async () => {
    const view = await fill("");

    await fireEvent.press(view.getByTestId("signup-submit"));
    await waitFor(() => expect(mockSignUp).toHaveBeenCalled());
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it.each([
    ["is free", () => mockRpc.mockResolvedValue({ data: true, error: null })],
    ["cannot be checked", () => mockRpc.mockResolvedValue({ data: null, error: { message: "down" } })],
    ["throws", () => mockRpc.mockRejectedValue(new Error("offline"))],
  ])("signs up when the number %s", async (_, arrange) => {
    arrange();
    const view = await fill("81999991234");

    await fireEvent.press(view.getByTestId("signup-submit"));
    await waitFor(() => expect(mockSignUp).toHaveBeenCalled());
  });

  it("does not wait long for the check", async () => {
    mockRpc.mockReturnValue(new Promise(() => undefined));
    const view = await fill("81999991234");

    jest.useFakeTimers();
    await fireEvent.press(view.getByTestId("signup-submit"));
    await jest.advanceTimersByTimeAsync(3100);
    expect(mockSignUp).toHaveBeenCalled();
  });
});

describe("signup on the bare domain", () => {
  it("renders the form, keeps legal acceptance required, and checks phone availability", async () => {
    mockShopStatus = "no-slug";
    mockRpc.mockResolvedValue({ data: false, error: null });
    const view = await render(React.createElement(SignupScreen));

    await fireEvent.changeText(view.getByTestId("signup-name"), "Marina Alves");
    await fireEvent.changeText(view.getByTestId("signup-email"), "marina@example.com");
    await fireEvent.changeText(view.getByTestId("signup-phone"), "81999991234");
    await fireEvent.changeText(view.getByTestId("signup-password"), VALUE);
    await fireEvent.changeText(view.getByTestId("signup-confirm-password"), VALUE);

    // Without accepting terms: blocked before phone check or signup.
    await fireEvent.press(view.getByTestId("signup-submit"));
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockSignUp).not.toHaveBeenCalled();

    // With terms accepted: phone check still blocks a taken phone.
    await fireEvent.press(view.getByTestId("signup-accept-terms"));
    await fireEvent.press(view.getByTestId("signup-submit"));
    await waitFor(() => expect(view.getByText(TAKEN)).toBeTruthy());
    expect(mockRpc).toHaveBeenCalledWith("signup_phone_available", { p_phone: "81999991234" });
    expect(mockSignUp).not.toHaveBeenCalled();
  });
});
