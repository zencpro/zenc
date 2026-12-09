import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockReplace = jest.fn();
const mockRefreshProfile = jest.fn();

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }));
jest.mock("../../src/providers/AppProviders", () => ({
  useSupabaseSession: () => ({
    refreshProfile: mockRefreshProfile,
    supabase: { functions: { invoke: (...args: unknown[]) => mockInvoke(...args) }, rpc: (...args: unknown[]) => mockRpc(...args) },
  }),
}));

import { PartnersSection } from "../../src/features/team/PartnersSection";
import { PendingInvites } from "../../src/features/team/PendingInvites";
import { TeamAccess } from "../../src/features/team/TeamAccess";
import i18n from "../../src/i18n";

const me = { email: "eu@x.com", full_name: "Eu Dono", is_me: true, signed_in: true, user_id: "me" };
const bia = { email: "bia@x.com", full_name: "Bia", is_me: false, signed_in: true, user_id: "bia" };
const pending = [
  { created_at: "2026-12-09T12:00:00Z", email: "caio@x.com", expired: false, id: "i1", kind: "invite", level: "partner", professional_id: null },
  { created_at: "2026-12-01T12:00:00Z", email: "dani@x.com", expired: true, id: "u9", kind: "account", level: "professional", professional_id: "p9" },
];
let partners = [me, bia];
let invites: unknown[] = pending;
let refusal: { code: string; message: string } | null = null;

const show = (element: React.ReactElement) =>
  render(React.createElement(QueryClientProvider, { client: (client = new QueryClient({ defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0, retry: false } } })) }, element));
// Reads everything again, as opening the screen or pulling it does.
let client: QueryClient;
const reread = () => act(async () => void (await client.invalidateQueries()));
const confirm = (view: Awaited<ReturnType<typeof show>>) => fireEvent.press(view.getByTestId("confirm-dialog-confirm"));

beforeAll(async () => i18n.changeLanguage("pt"));
beforeEach(() => {
  jest.clearAllMocks();
  partners = [me, bia];
  invites = pending;
  refusal = null;
  mockRefreshProfile.mockResolvedValue(undefined);
  mockInvoke.mockResolvedValue({ data: { email: "novo@x.com" }, error: null });
  mockRpc.mockImplementation((name: string) => {
    if (name === "list_shop_partners") return Promise.resolve({ data: partners, error: null });
    if (name === "list_team_invites") return Promise.resolve({ data: invites, error: null });

    return Promise.resolve({ data: null, error: refusal });
  });
});

describe("Sócios", () => {
  it("lists everyone, marks you, and offers actions only on the others", async () => {
    const view = await show(React.createElement(PartnersSection));

    await waitFor(() => expect(view.getByTestId("partner-me")).toHaveTextContent(/Eu Dono.*você/));
    expect(view.getByTestId("partner-bia")).toHaveTextContent(/bia@x.com/);
    expect(view.queryByTestId("partner-demote-me")).toBeNull();
    expect(view.queryByTestId("partner-remove-me")).toBeNull();
    expect(view.getByTestId("partner-leave")).toBeTruthy();
  });

  it("alone, you cannot leave", async () => {
    partners = [me];
    const view = await show(React.createElement(PartnersSection));

    await waitFor(() => expect(view.getByTestId("partner-me")).toBeTruthy());
    expect(view.queryByTestId("partner-leave")).toBeNull();
  });

  it.each([
    ["partner-demote-bia", "demote_partner"],
    ["partner-remove-bia", "remove_partner"],
  ])("%s asks first", async (button, rpc) => {
    const view = await show(React.createElement(PartnersSection));

    await fireEvent.press(await view.findByTestId(button));
    expect(mockRpc).not.toHaveBeenCalledWith(rpc, expect.anything());
    await confirm(view);
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith(rpc, { p_user_id: "bia" }));
  });

  it("leaving reloads the account and goes to the start", async () => {
    const view = await show(React.createElement(PartnersSection));

    await fireEvent.press(await view.findByTestId("partner-leave"));
    await confirm(view);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    expect(mockRpc).toHaveBeenCalledWith("leave_business", undefined);
    expect(mockRefreshProfile).toHaveBeenCalled();
  });

  it("says why the last partner cannot leave", async () => {
    refusal = { code: "P0064", message: "TEAM_LAST_PARTNER" };
    const view = await show(React.createElement(PartnersSection));

    await fireEvent.press(await view.findByTestId("partner-leave"));
    await confirm(view);

    await waitFor(() => expect(view.getByTestId("partners-message")).toHaveTextContent(/pelo menos um sócio/));
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("invites a partner by e-mail from a pop-up, and says what happens next", async () => {
    // Once sent, the invite is in the pending list, as it is for real.
    mockInvoke.mockImplementation(async () => {
      invites = [{ ...pending[0], email: "novo@x.com" }];

      return { data: { email: "novo@x.com", invited: true }, error: null };
    });
    const view = await show(React.createElement(PartnersSection));

    await fireEvent.press(await view.findByTestId("partner-invite"));
    await fireEvent.changeText(view.getByTestId("partner-invite-email"), " novo@x.com ");
    await fireEvent.press(view.getByTestId("partner-invite-send"));

    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("invite-professional", { body: { email: "novo@x.com", level: "partner" } }));
    await waitFor(() => expect(view.getByTestId("partners-message")).toHaveTextContent(/novo@x\.com.*aceitar/));
  });

  it("drops 'convite enviado' once that invite is no longer pending (accepted, declined or cancelled)", async () => {
    invites = [];
    mockInvoke.mockImplementation(async () => {
      invites = [{ ...pending[0], email: "novo@x.com" }];

      return { data: { email: "Novo@x.com", invited: true }, error: null };
    });
    const view = await show(React.createElement(PartnersSection));
    await fireEvent.press(await view.findByTestId("partner-invite"));
    await fireEvent.changeText(view.getByTestId("partner-invite-email"), "Novo@x.com");
    await fireEvent.press(view.getByTestId("partner-invite-send"));
    await waitFor(() => expect(view.getByTestId("partners-message")).toBeTruthy());

    // Still waiting: it stays.
    await reread();
    expect(view.getByTestId("partners-message")).toBeTruthy();

    invites = [];
    await reread();
    await waitFor(() => expect(view.queryByTestId("partners-message")).toBeNull());
  });

  it("shows 'already part of another business' in the pop-up", async () => {
    mockInvoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ code: "TEAM_OTHER_BUSINESS" }), status: 409 } } });
    const view = await show(React.createElement(PartnersSection));

    await fireEvent.press(await view.findByTestId("partner-invite"));
    await fireEvent.changeText(view.getByTestId("partner-invite-email"), "x@x.com");
    await fireEvent.press(view.getByTestId("partner-invite-send"));

    await waitFor(() => expect(view.getByText("Esta pessoa já faz parte de outro negócio no Zenc.")).toBeTruthy());
  });
});

describe("Convites pendentes", () => {
  it("shows both kinds with level, date and expiry", async () => {
    const view = await show(React.createElement(PendingInvites));

    await waitFor(() => expect(view.getByTestId("pending-i1")).toHaveTextContent(/caio@x\.com.*Sócio.*09\/12\/2026/));
    expect(view.getByTestId("pending-u9")).toHaveTextContent(/dani@x\.com.*Funcionário/);
    expect(view.getByTestId("pending-u9")).toHaveTextContent(/Expirado/);
  });

  it("is not there with nothing pending", async () => {
    invites = [];
    const view = await show(React.createElement(PendingInvites));

    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(view.queryByTestId("pending-invites")).toBeNull();
  });

  it("keeps the reason in sight when the invite was already answered, and drops it", async () => {
    invites = [pending[0]];
    refusal = { code: "P0062", message: "TEAM_INVITE_INVALID" };
    const view = await show(React.createElement(PendingInvites));
    const button = await view.findByTestId("pending-resend-i1");
    invites = [];
    await fireEvent.press(button);

    await waitFor(() => expect(view.queryByTestId("pending-i1")).toBeNull());
    expect(view.getByTestId("pending-message")).toHaveTextContent("Este convite não vale mais.");
  });

  it("says that inviting the same person again has to wait", async () => {
    mockInvoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ code: "TEAM_INVITE_RATE_LIMITED" }), status: 429 } } });
    const view = await show(React.createElement(PartnersSection));

    await fireEvent.press(await view.findByTestId("partner-invite"));
    await fireEvent.changeText(view.getByTestId("partner-invite-email"), "x@x.com");
    await fireEvent.press(view.getByTestId("partner-invite-send"));

    await waitFor(() => expect(view.getByText(/Espere 10 minutos para convidar a mesma pessoa de novo/)).toBeTruthy());
  });

  it("drops the 'resent' note once that invite is gone", async () => {
    const view = await show(React.createElement(PendingInvites));
    await fireEvent.press(await view.findByTestId("pending-resend-i1"));
    await waitFor(() => expect(view.getByTestId("pending-message")).toBeTruthy());

    invites = [pending[1]];
    await reread();

    await waitFor(() => expect(view.queryByTestId("pending-message")).toBeNull());
  });

  it("resends and cancels each kind by its own way", async () => {
    const view = await show(React.createElement(PendingInvites));

    await fireEvent.press(await view.findByTestId("pending-resend-i1"));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("resend_team_invite", { p_invite_id: "i1" }));
    await fireEvent.press(view.getByTestId("pending-resend-u9"));
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("invite-professional", { body: { professionalId: "p9" } }));

    await fireEvent.press(view.getByTestId("pending-cancel-u9"));
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    await confirm(view);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith("invite-professional", { body: { action: "cancel", userId: "u9" } }));
  });
});

describe("the access of a professional", () => {
  const onRemoved = jest.fn();
  const access = (userId: string) => show(React.createElement(TeamAccess, { onRemoved, professionalId: "p1", userId }));

  it("offers to make them partner or remove their access, asking first", async () => {
    const view = await access("someone");

    await fireEvent.press(await view.findByTestId("access-promote"));
    await confirm(view);
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("promote_professional_to_partner", { p_professional_id: "p1" }));

    expect(onRemoved).not.toHaveBeenCalled();
    await fireEvent.press(view.getByTestId("access-remove"));
    // It says what removing does, before it is done.
    expect(view.getByTestId("confirm-dialog")).toHaveTextContent(/o profissional é desativado/);
    expect(view.getByTestId("confirm-dialog")).toHaveTextContent(/Horários já marcados não são cancelados/);
    await confirm(view);
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("remove_staff_access", { p_professional_id: "p1" }));
    // Like "Desativar": back to the team, where they are now among the inactive.
    await waitFor(() => expect(onRemoved).toHaveBeenCalledTimes(1));
  });

  it("has nothing to offer on a partner", async () => {
    const view = await access("bia");

    await waitFor(() => expect(view.getByTestId("access-is-partner")).toBeTruthy());
    expect(view.queryByTestId("access-promote")).toBeNull();
  });
});
