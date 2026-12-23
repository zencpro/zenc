import { render } from "@testing-library/react-native";
import React from "react";

const mockRedirect = jest.fn();
let mockRole: string | null = "customer";
let mockPending: string | null = null;

jest.mock("expo-router", () => ({ Redirect: ({ href }: { href: string }) => { mockRedirect(href); return null; } }));
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => ({ profile: mockRole ? { role: mockRole } : null, supabase: {} }) }));
jest.mock("../../src/features/booking/pending-booking", () => ({ readPendingBookingHref: () => mockPending }));

import HomeScreen from "../../app/index";

const REVIEW = "/book/review?shopId=s&professionalId=p&professionalServiceId=ps&localDate=2099-08-17&startsAt=2099-08-17T12%3A00%3A00Z";

describe("the root after signing in", () => {
  beforeEach(() => {
    mockRedirect.mockClear();
    mockPending = null;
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
});
