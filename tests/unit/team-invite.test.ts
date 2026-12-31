import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockRefreshProfile = jest.fn();
let mockSession: object | null = {};
let mockProfile: { role: string; userId: string } | null = null;
const mockBack = jest.fn();
const mockFocus: Array<() => void> = [];

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("../../src/lib/navigation/use-back", () => ({ useBack: () => mockBack }));
jest.mock("../../src/features/shops/CurrentShopProvider", () => ({ useCurrentShop: () => ({ shop: { id: "s1" }, status: "ready" }) }));
jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(() => { mockFocus.push(callback); callback(); }, [callback]),
  useGlobalSearchParams: () => ({}),
  usePathname: () => "/invite",
  useRouter: () => ({ push: mockPush, replace: mockReplace }) }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({ profile: mockProfile, refreshProfile: mockRefreshProfile, session: mockSession, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }),
}));

import { resolveAuthRedirect } from "../../src/features/auth/session";
import InviteScreen from "../../app/invite";
import { clearPendingBooking, readPendingBooking, savePendingBooking } from "../../src/features/booking/pending-booking";
import { LegalDocumentScreen } from "../../src/features/legal/LegalDocumentScreen";
import { inboxRoute } from "../../src/features/notifications/inbox-route";
import { closedShopAllows } from "../../src/features/shops/shop-route";
import { InviteCard } from "../../src/features/team/InviteCard";
import { clearInviteEntry, hasInviteEntry } from "../../src/features/team/invite-entry";
import i18n from "../../src/i18n";
import { toDomainError } from "../../src/lib/errors/domain-errors";

const invite = { active_plans: 1, expires_at: "2099-01-01T00:00:00Z", id: "i1", level: "partner", packages_with_sessions: 0, shop_name: "Studio", shop_slug: "studio", upcoming_bookings: 2 };
const show = (element: React.ReactElement) =>
  render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } }) }, element));
const answer = (invites: unknown[], error: unknown = null) =>
  mockRpc.mockImplementation((name: string) => Promise.resolve(name === "get_my_team_invites" ? { data: invites, error: null } : { data: null, error }));

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  clearInviteEntry();
  mockFocus.length = 0;
  mockSession = {};
  mockProfile = null;
  mockRefreshProfile.mockResolvedValue(undefined);
  answer([invite]);
});

describe("the invite screen", () => {
  it("says who invites, as what, and warns about what the person has as a customer", async () => {
    const view = await show(React.createElement(InviteScreen));

    await waitFor(() => expect(view.getByTestId("invite-i1")).toHaveTextContent(/Studio/));
    expect(view.getByTestId("invite-i1")).toHaveTextContent(/sócio/);
    expect(view.getByTestId("invite-warning-i1")).toHaveTextContent(/2 agendamentos como cliente/);
    expect(view.getByTestId("invite-warning-i1")).toHaveTextContent(/1 plano/);
    expect(view.getByTestId("invite-warning-i1")).not.toHaveTextContent(/pacote/);
  });

  it("has no warning for someone with nothing as a customer", async () => {
    answer([{ ...invite, active_plans: 0, level: "professional", upcoming_bookings: 0 }]);
    const view = await show(React.createElement(InviteScreen));

    await waitFor(() => expect(view.getByTestId("invite-i1")).toHaveTextContent(/funcionário/));
    expect(view.queryByTestId("invite-warning-i1")).toBeNull();
  });

  it("can be left for later", async () => {
    const view = await show(React.createElement(InviteScreen));
    await view.findByTestId("invite-i1");

    await fireEvent.press(view.getByLabelText("Voltar"));

    expect(mockBack).toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalledWith("decline_team_invite", expect.anything());
  });

  it("accepting asks first, then reloads the account and goes home as staff", async () => {
    const view = await show(React.createElement(InviteScreen));
    await fireEvent.press(await view.findByTestId("invite-accept-i1"));
    expect(mockRpc).not.toHaveBeenCalledWith("accept_team_invite", expect.anything());

    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));

    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("accept_team_invite", { p_invite_id: "i1" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    expect(mockRefreshProfile).toHaveBeenCalled();
  });

  it("after declining says so, so it cannot be mistaken for accepting", async () => {
    const view = await show(React.createElement(InviteScreen));
    await fireEvent.press(await view.findByTestId("invite-decline-i1"));
    answer([]);
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));

    await waitFor(() => expect(view.getByTestId("invite-declined")).toHaveTextContent("Você recusou o convite de Studio."));
  });

  it("drops a card that no longer holds, and says why", async () => {
    answer([invite], { code: "P0062", message: "TEAM_INVITE_INVALID" });
    const view = await show(React.createElement(InviteScreen));
    await fireEvent.press(await view.findByTestId("invite-accept-i1"));
    mockRpc.mockImplementation((name: string) => Promise.resolve(name === "get_my_team_invites" ? { data: [], error: null } : { data: null, error: { code: "P0062", message: "x" } }));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));

    await waitFor(() => expect(view.queryByTestId("invite-i1")).toBeNull());
    expect(view.getByText("Este convite não vale mais.")).toBeTruthy();
  });

  it("declining removes it", async () => {
    const view = await show(React.createElement(InviteScreen));
    await fireEvent.press(await view.findByTestId("invite-decline-i1"));
    answer([]);
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));

    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("decline_team_invite", { p_invite_id: "i1" }));
    await waitFor(() => expect(view.getByTestId("invite-none")).toBeTruthy());
  });

  it("says why when the database refuses", async () => {
    answer([invite], { code: "P0060", message: "TEAM_OTHER_BUSINESS" });
    const view = await show(React.createElement(InviteScreen));
    await fireEvent.press(await view.findByTestId("invite-accept-i1"));
    await fireEvent.press(view.getByTestId("confirm-dialog-confirm"));

    await waitFor(() => expect(view.getByText("Esta pessoa já faz parte de outro negócio no Zenc.")).toBeTruthy());
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("says there is none: expired, cancelled or another account", async () => {
    answer([]);
    const view = await show(React.createElement(InviteScreen));

    await waitFor(() => expect(view.getByTestId("invite-none")).toBeTruthy());
  });

  it("signed out: asks to sign in, hides Entrar in band, clears pending booking and remembers to come back", async () => {
    savePendingBooking({
      localDate: "2099-08-17",
      professionalId: "22222222-2222-4222-8222-222222222222",
      professionalServiceId: "33333333-3333-4333-8333-333333333333",
      shopId: "11111111-1111-4111-8111-111111111111",
      startsAt: "2099-08-17T12:00:00Z",
    });
    mockSession = null;
    const view = await show(React.createElement(InviteScreen));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();

    await fireEvent.press(view.getByTestId("invite-sign-in"));

    expect(readPendingBooking()).toBeNull();
    expect(mockPush).toHaveBeenCalledWith("/login");
    expect(hasInviteEntry()).toBe(true);
    expect(mockRpc).not.toHaveBeenCalled();
    clearPendingBooking();
  });

  it("legal document shows the band with back and no Entrar for visitors", async () => {
    mockSession = null;
    const view = await show(React.createElement(LegalDocumentScreen, { kind: "privacy" }));

    expect(view.getByTestId("shop-hub-band")).toBeTruthy();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(view.queryByTestId("visitor-sign-in")).toBeNull();
  });

  it("shows the notification bell on invite and legal documents when signed in", async () => {
    mockSession = { user: { id: "u1" } };
    mockProfile = { role: "customer", userId: "u1" };
    const inviteView = await show(React.createElement(InviteScreen));
    await inviteView.findByTestId("invite-i1");
    expect(inviteView.getByTestId("notification-bell")).toBeTruthy();

    const legalView = await show(React.createElement(LegalDocumentScreen, { kind: "privacy" }));
    expect(legalView.getByTestId("notification-bell")).toBeTruthy();
  });
});

describe("the card on the customer home", () => {
  // The home is a tab that stays mounted: coming back to it must read again.
  it("goes away or appears when the tab is opened again", async () => {
    const view = await show(React.createElement(InviteCard));
    await view.findByTestId("home-team-invite");

    answer([]);
    await act(async () => mockFocus.forEach((callback) => callback()));
    await waitFor(() => expect(view.queryByTestId("home-team-invite")).toBeNull());

    answer([invite]);
    await act(async () => mockFocus.forEach((callback) => callback()));
    await waitFor(() => expect(view.getByTestId("home-team-invite")).toBeTruthy());
  });

  it("shows only with a pending invite, and opens it", async () => {
    const view = await show(React.createElement(InviteCard));
    await fireEvent.press(await view.findByTestId("home-team-invite"));
    expect(mockPush).toHaveBeenCalledWith("/invite");

    answer([]);
    const none = await show(React.createElement(InviteCard));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("get_my_team_invites", undefined));
    expect(none.queryByTestId("home-team-invite")).toBeNull();
  });
});

describe("routing", () => {
  const session = {} as never;

  it("lets a visitor open /invite, and returns there after signing in from it", () => {
    expect(resolveAuthRedirect({ profileRole: null, segments: ["invite"], session: null })).toBeNull();
    expect(resolveAuthRedirect({ inviteEntry: true, profileRole: "customer", segments: ["(auth)", "login"], session })).toBe("/invite");
    expect(resolveAuthRedirect({ profileRole: "customer", segments: ["(auth)", "login"], session })).toBe("/");
    expect(resolveAuthRedirect({ profileRole: "customer", segments: ["invite"], session })).toBeNull();
  });

  it("keeps /invite open on a business that is still Em breve", () => {
    expect(closedShopAllows("/invite")).toBe(true);
  });

  it("takes a partner from the notice to the team", () => {
    expect(inboxRoute("team_invite_accepted", "owner")).toBe("/professionals");
    expect(inboxRoute("team_invite_declined", "owner")).toBe("/professionals");
  });

  it.each([
    ["P0060", "TEAM_OTHER_BUSINESS"],
    ["P0061", "TEAM_ALREADY_MEMBER"],
    ["P0062", "TEAM_INVITE_INVALID"],
    ["P0063", "TEAM_INVITE_RATE_LIMITED"],
    ["P0064", "TEAM_LAST_PARTNER"],
  ])("maps %s", (code, name) => {
    expect(toDomainError({ code, message: name }).code).toBe(name);
  });
});
