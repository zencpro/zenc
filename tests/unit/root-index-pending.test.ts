import { render } from "@testing-library/react-native";
import React from "react";

const mockRedirect = jest.fn();
const mockReadPending = jest.fn<string | null, unknown[]>(() => mockPending);
let mockRole: string | null = "customer";
let mockPending: string | null = null;
let mockShopStatus = "ready";
let mockShopSlug: string | null = "alfa";
let mockWorkPlace: { data?: { slug: string } | null; isError: boolean } = { data: { slug: "alfa" }, isError: false };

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
jest.mock("../../src/features/shops/CurrentShopProvider", () => {
  const value = () => ({ shop: mockShopStatus === "ready" ? { id: "s1", slug: mockShopSlug } : null, slug: mockShopStatus === "ready" ? mockShopSlug : null, status: mockShopStatus });
  return { useCurrentShop: value, useOptionalCurrentShop: value };
});
jest.mock("../../src/features/shops/my-shop", () => ({
  ...jest.requireActual("../../src/features/shops/my-shop"),
  useMyWorkPlace: () => mockWorkPlace,
}));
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
    mockShopSlug = "alfa";
    mockWorkPlace = { data: { slug: "alfa" }, isError: false };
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

  it("sends staff with a stored choice to the review (0.5)", async () => {
    mockRole = "owner";
    mockPending = REVIEW;
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).toHaveBeenCalledWith(REVIEW);
  });

  it("sends staff at their own shop without a pending booking to their panel", async () => {
    mockRole = "owner";
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).toHaveBeenCalledWith("/agenda");

    mockRedirect.mockClear();
    mockRole = "professional";
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).toHaveBeenCalledWith("/my-agenda");
  });

  it("sends staff at another shop without a pending booking to /home", async () => {
    mockShopSlug = "beta";
    mockRole = "owner";
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).toHaveBeenCalledWith("/home");

    mockRedirect.mockClear();
    mockRole = "professional";
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).toHaveBeenCalledWith("/home");
  });

  it("redirects offline staff (workPlaceError) to their panel", async () => {
    mockWorkPlace = { data: undefined, isError: true };
    mockRole = "owner";
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).toHaveBeenCalledWith("/agenda");

    mockRedirect.mockClear();
    mockRole = "professional";
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).toHaveBeenCalledWith("/my-agenda");
  });

  it("waits without redirecting while a staff member's work place is still loading", async () => {
    mockWorkPlace = { data: undefined, isError: false };
    mockRole = "owner";
    await render(React.createElement(HomeScreen));
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("renders the hub when there is no shop slug for visitors, customers, owners and professionals", async () => {
    mockShopStatus = "no-slug";
    for (const role of [null, "customer", "owner", "professional"]) {
      mockRole = role;
      const view = await render(React.createElement(HomeScreen));
      expect(view.getByTestId("hub-screen")).toBeTruthy();
      await view.unmount();
    }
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
