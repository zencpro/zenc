import { render } from "@testing-library/react-native";
import React from "react";

const mockRedirect = jest.fn();
let mockRole: string | null = "customer";
let mockPending: string | null = null;
let mockShopStatus = "ready";

jest.mock("expo-router", () => ({ Redirect: ({ href }: { href: string }) => { mockRedirect(href); return null; } }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: mockRole ? { role: mockRole } : null, supabase: {} }) }));
jest.mock("../../src/features/booking/pending-booking", () => ({ readPendingBookingHref: () => mockPending }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: mockShopStatus === "ready" ? { id: "s1", slug: "alfa" } : null, slug: mockShopStatus === "ready" ? "alfa" : null, status: mockShopStatus }) }));
const mockHubScreen = jest.fn<React.ReactElement | null, []>(() => null);
jest.mock("../../src/features/hub/HubScreen", () => ({ HubScreen: () => mockHubScreen() }));

import { View } from "react-native";
import HomeScreen from "../../app/index";

const REVIEW = "/book/review?shopId=s&professionalId=p&professionalServiceId=ps&localDate=2099-08-17&startsAt=2099-08-17T12%3A00%3A00Z";

describe("the root after signing in", () => {
  beforeEach(() => {
    mockRedirect.mockClear();
    mockPending = null;
    mockHubScreen.mockClear();
    mockHubScreen.mockImplementation(() => React.createElement(View, { testID: "hub-screen" }));
    mockShopStatus = "ready";
  });

  it("takes a customer with a stored choice back to the review, not to Início", async () => {
    mockRole = "customer";
    mockPending = REVIEW;
    await render(React.createElement(HomeScreen));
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
});
