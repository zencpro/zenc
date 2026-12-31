import { act, render } from "@testing-library/react-native";
import React from "react";

const mockNavigate = jest.fn();
let mockSegments: string[] = [];
let mockParams: Record<string, string> = {};

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => (() => void) | undefined) => jest.requireActual("react").useEffect(callback, [callback]),
  useGlobalSearchParams: () => mockParams,
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true, dismissTo: jest.fn(), navigate: mockNavigate, replace: jest.fn() }),
  useSegments: () => mockSegments,
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: "owner", userId: "u1" }, session: { user: { id: "u1" } }, supabase: {} }),
}));
jest.mock("../../src/features/shops/my-shop", () => ({
  useMyWorkPlace: () => ({ data: null, isError: false }),
}));

import { useHardwareBack } from "../../src/lib/navigation/use-back";
import { useStepBack } from "../../src/lib/navigation/use-step-back";
import { hardwareBack } from "./hardware-back";

const back = hardwareBack();
const pop = jest.fn();

// A screen with a step to go back to, like the booking form with its new-customer form open.
function Form() {
  useStepBack(true, pop);

  return null;
}
// The owner layout: it keeps the screens of one navigator, and sends Back to the parent of the route in front.
function Layout({ showForm }: { showForm: boolean }) {
  useHardwareBack();

  return showForm ? React.createElement(Form) : null;
}

describe("Android Back: the screen's step wins over the layout's parent, whichever was registered last", () => {
  beforeEach(() => { jest.clearAllMocks(); back.install(); });

  it("when the screen is opened for the first time, in the same render as the route change (from 'O que agendar?')", async () => {
    mockSegments = ["(owner)", "book-type"];
    mockParams = {};
    const view = await render(React.createElement(Layout, { showForm: false }));

    // Navigating to the booking form: the route changes and the screen mounts in one render.
    mockSegments = ["(owner)", "appointment-form"];
    mockParams = { from: "type" };
    await act(async () => view.rerender(React.createElement(Layout, { showForm: true })));

    await act(async () => void back.press());

    expect(pop).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("without a step to go back to, Back still goes to the parent (the type step)", async () => {
    mockSegments = ["(owner)", "appointment-form"];
    mockParams = { from: "type" };
    await render(React.createElement(Layout, { showForm: false }));

    await act(async () => void back.press());

    expect(mockNavigate).toHaveBeenCalledWith("/book-type");
    expect(pop).not.toHaveBeenCalled();
  });

  it("on a root screen it leaves the press to the system", async () => {
    mockSegments = ["(owner)", "agenda"];
    mockParams = {};
    await render(React.createElement(Layout, { showForm: false }));

    let consumed = true;
    await act(async () => { consumed = back.press(); });

    expect(consumed).toBe(false);
  });
});
