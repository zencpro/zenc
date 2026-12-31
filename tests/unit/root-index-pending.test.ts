import { render } from "@testing-library/react-native";
import React from "react";

const mockRedirect = jest.fn();
const mockReadPending = jest.fn<string | null, unknown[]>(() => mockPending);
let mockRole: string | null = "customer";
let mockPending: string | null = null;
let mockShopStatus = "ready";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => { mockRedirect(href); return null; },
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual("react") as typeof import("react");
    useEffect(() => callback(), [callback]);
  },
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: mockRole ? { role: mockRole } : null, session: mockRole ? { user: { id: "u1" } } : null, supabase: {} }) }));
jest.mock("../../src/features/booking/pending-booking", () => ({ readPendingBookingHref: (...args: unknown[]) => mockReadPending(...args) }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: mockShopStatus === "ready" ? { id: "s1", slug: "alfa" } : null, slug: mockShopStatus === "ready" ? "alfa" : null, status: mockShopStatus }) }));
const mockHubScreen = jest.fn<React.ReactElement | null, []>(() => null);
jest.mock("../../src/features/hub/HubScreen", () => ({ HubScreen: () => mockHubScreen() }));

import { View } from "react-native";
import HomeScreen from "../../app/index";

const REVIEW = "/book/review?shopId=s&professionalId=p&professionalServiceId=ps&localDate=2099-08-17&startsAt=2099-08-17T12%3A00%3A00Z";

describe("the root after signing in", () => {
  beforeEach(() => {
    mockRedirect.mockClear();
    mockReadPending.mockClear();
    mockPending = null;
    mockHubScreen.mockClear();
    mockHubScreen.mockImplementation(() => React.createElement(View, { testID: "hub-screen" }));
    mockShopStatus = "ready";
  });

  it("takes a customer with a stored choice back to the review, not to Início", async () => {
    mockRole = "customer";
    mockPending = REVIEW;
    await render(React.createElement(HomeScreen));
    expect(mockReadPending).toHaveBeenCalledWith(expect.any(Number), "s1");
    expect(mockRedirect).toHaveBeenCalledWith(REVIEW);
  });

  it("takes a customer without one to Início", async () => {
    mockRole = "customer";
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).toHaveBeenCalledWith("/home");
  });

  it("never sends staff to a stored choice", async () => {
    mockRole = "owner";
    mockPending = REVIEW;
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).toHaveBeenCalledWith("/agenda");
  });

  it("renders the hub when there is no shop slug (signed out or customer)", async () => {
    mockShopStatus = "no-slug";
    mockRole = null;
    const view = await render(React.createElement(HomeScreen));
    expect(view.getByTestId("hub-screen")).toBeTruthy();

    mockRole = "customer";
    const view2 = await render(React.createElement(HomeScreen));
    expect(view2.getByTestId("hub-screen")).toBeTruthy();
  });

  it("wraps the unknown-role fallback in a logo-only band", async () => {
    mockRole = "unknown";
    const view = await render(React.createElement(HomeScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.queryByTestId("back")).toBeNull();
    expect(view.queryByTestId("back-to-hub")).toBeNull();
    expect(view.getByTestId("wordmark")).toBeTruthy();
    expect(view.queryByTestId("notification-bell")).toBeNull();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
  });
});
