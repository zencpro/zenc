import { handleInvite } from "../../supabase/functions/invite-professional/handler";

const ID = "11111111-1111-4111-8111-111111111111";
const SHOP = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";
const ENV: Record<string, string> = {
  SHOP_URL_TEMPLATE: "http://{slug}.localhost:8081",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  SUPABASE_URL: "http://api",
};

type Setup = {
  authUser?: Record<string, unknown> | null;
  inviteStatus?: number;
  owner?: boolean;
  professional?: Record<string, unknown> | null;
};

function setup({ authUser = null, inviteStatus = 200, owner = true, professional = { active: true, id: ID, shop_id: SHOP, user_id: null } }: Setup = {}) {
  const calls: Array<{ body?: string; method: string; url: string }> = [];
  const fetchFn = jest.fn(async (url: string, init: { body?: string; method?: string } = {}) => {
    const method = init.method ?? "GET";
    calls.push({ body: init.body, method, url });
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

    if (url === "http://api/auth/v1/user") return reply(200, { id: "owner" });
    if (url.includes("/rest/v1/professionals?id=eq.") && method === "GET") return reply(200, professional ? [professional] : []);
    if (url.endsWith("/rpc/is_shop_owner")) return reply(200, owner);
    if (url.includes("/rest/v1/shops")) return reply(200, [{ name: "Barbearia Ana", slug: "ana" }]);
    if (url === `http://api/auth/v1/admin/users/${USER}` && method === "GET") return authUser ? reply(200, authUser) : reply(404, {});
    if (url.startsWith("http://api/auth/v1/invite")) return reply(inviteStatus, { id: USER });
    if (url.includes("/rest/v1/professionals") && method === "PATCH") return reply(200, [{ id: ID }]);
    if (url.includes("/rest/v1/profiles")) return reply(200, []);

    return reply(500, {});
  });
  const run = (body: Record<string, unknown>) =>
    handleInvite(
      new Request("http://fn/invite-professional", { body: JSON.stringify(body), headers: { Authorization: "Bearer owner-jwt" }, method: "POST" }),
      { env: (name) => ENV[name], fetch: fetchFn as never },
    );

  return { calls, run };
}

const linked = { active: true, id: ID, shop_id: SHOP, user_id: USER };
const neverSignedIn = { email: "ana@example.com", email_confirmed_at: null, id: USER, last_sign_in_at: null };

describe("invite-professional, first invite", () => {
  it("invites the e-mail, links the row and promotes the profile", async () => {
    const { calls, run } = setup();
    const response = await run({ email: "ana@example.com", professionalId: ID });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ email: "ana@example.com", userId: USER });
    expect(calls.some((c) => c.method === "PATCH" && c.url.includes("user_id=is.null"))).toBe(true);
    expect(calls.some((c) => c.url.includes("/rest/v1/profiles"))).toBe(true);
  });

  it("needs an e-mail when nobody is linked yet", async () => {
    expect((await setup().run({ professionalId: ID })).status).toBe(400);
  });

  it("is forbidden for someone who does not own the shop", async () => {
    expect((await setup({ owner: false }).run({ email: "ana@example.com", professionalId: ID })).status).toBe(403);
  });
});

describe("invite-professional, resend", () => {
  it("re-sends to the existing account's e-mail when it never signed in, and only refreshes invited_at", async () => {
    const { calls, run } = setup({ authUser: neverSignedIn, professional: linked });
    const response = await run({ professionalId: ID });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ email: "ana@example.com", userId: USER });
    const invite = calls.find((c) => c.url.startsWith("http://api/auth/v1/invite"))!;

    expect(JSON.parse(invite.body!)).toEqual({ data: { business_name: "Barbearia Ana" }, email: "ana@example.com" });
    expect(invite.url).toContain(encodeURIComponent("http://ana.localhost:8081/reset-password"));
    const patch = calls.find((c) => c.method === "PATCH")!;

    expect(patch.url).not.toContain("user_id=is.null");
    expect(Object.keys(JSON.parse(patch.body!))).toEqual(["invited_at"]);
    expect(calls.some((c) => c.url.includes("/rest/v1/profiles"))).toBe(false);
  });

  it("ignores an e-mail typed in the body: the invite goes to the linked account", async () => {
    const { calls, run } = setup({ authUser: neverSignedIn, professional: linked });
    await run({ email: "other@example.com", professionalId: ID });

    expect(JSON.parse(calls.find((c) => c.url.startsWith("http://api/auth/v1/invite"))!.body!).email).toBe("ana@example.com");
  });

  it.each([
    ["signed in", { ...neverSignedIn, last_sign_in_at: "2026-12-01T10:00:00Z" }],
    ["confirmed", { ...neverSignedIn, email_confirmed_at: "2026-12-01T10:00:00Z" }],
  ])("stays a conflict when the account has %s", async (_label, authUser) => {
    const { calls, run } = setup({ authUser, professional: linked });

    expect((await run({ professionalId: ID })).status).toBe(409);
    expect(calls.some((c) => c.url.startsWith("http://api/auth/v1/invite"))).toBe(false);
  });

  it("stays a conflict for an inactive professional", async () => {
    expect((await setup({ authUser: neverSignedIn, professional: { ...linked, active: false } }).run({ professionalId: ID })).status).toBe(409);
  });

  it("is forbidden for someone who does not own the shop", async () => {
    const { calls, run } = setup({ authUser: neverSignedIn, owner: false, professional: linked });

    expect((await run({ professionalId: ID })).status).toBe(403);
    expect(calls.some((c) => c.url.startsWith("http://api/auth/v1/invite"))).toBe(false);
  });

  it("reports a failure when the linked account cannot be read", async () => {
    expect((await setup({ authUser: null, professional: linked }).run({ professionalId: ID })).status).toBe(500);
  });
});
