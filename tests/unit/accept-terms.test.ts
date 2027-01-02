import { render } from "@testing-library/react-native";
import React from "react";
import { Platform } from "react-native";

const mockPendingLegal = jest.fn(() => ({ isLoading: false, pending: ["privacy"] }));
let mockShopState: { shop: { id: string; ready?: boolean; slug?: string } | null; slug: string | null; status: string } = { shop: null, slug: null, status: "no-slug" };
let mockWorkPlace: { data: { shopId?: string; slug: string } | null; isError: boolean } = { data: null, isError: false };
let mockRole: string = "customer";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual("react") as typeof import("react");
    useEffect(() => callback(), [callback]);
  },
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: { role: mockRole, userId: "u1" }, session: { user: { id: "u1" } }, supabase: { auth: { signOut: jest.fn() } } }),
}));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({
  useCurrentShop: () => mockShopState,
  useOptionalCurrentShop: () => mockShopState,
}));
jest.mock("../../src/features/shops/my-shop", () => ({ useMyWorkPlace: () => mockWorkPlace }));
jest.mock("../../src/features/legal/use-pending-legal", () => ({ usePendingLegal: (...args: unknown[]) => mockPendingLegal(...(args as [])) }));
jest.mock("../../src/features/legal/use-accept-legal", () => ({ useAcceptLegal: () => ({ error: null, isError: false, isPending: false, mutate: jest.fn(), reset: jest.fn() }) }));

import AcceptTermsScreen from "../../app/accept-terms";
import i18n from "../../src/i18n";

describe("accept-terms screen band", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));
  beforeEach(() => {
    mockPendingLegal.mockClear();
    mockRole = "customer";
    mockShopState = { shop: null, slug: null, status: "no-slug" };
    mockWorkPlace = { data: null, isError: false };
  });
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

  it("asks for the business agreement only at the owner's own open shop (D1)", async () => {
    mockRole = "owner";
    mockWorkPlace = { data: { shopId: "s1", slug: "alfa" }, isError: false };

    mockShopState = { shop: null, slug: null, status: "no-slug" };
    const hubView = await render(React.createElement(AcceptTermsScreen));
    expect(mockPendingLegal).toHaveBeenLastCalledWith(false);
    await hubView.unmount();

    mockShopState = { shop: { id: "s2", ready: true, slug: "beta" }, slug: "beta", status: "ready" };
    const otherView = await render(React.createElement(AcceptTermsScreen));
    expect(mockPendingLegal).toHaveBeenLastCalledWith(false);
    await otherView.unmount();

    mockShopState = { shop: { id: "s1", ready: false, slug: "alfa" }, slug: "alfa", status: "ready" };
    const setupView = await render(React.createElement(AcceptTermsScreen));
    expect(mockPendingLegal).toHaveBeenLastCalledWith(false);
    await setupView.unmount();

    mockShopState = { shop: { id: "s1", ready: true, slug: "alfa" }, slug: "alfa", status: "ready" };
    const ownView = await render(React.createElement(AcceptTermsScreen));
    expect(mockPendingLegal).toHaveBeenLastCalledWith(true);
    await ownView.unmount();
  });
});
