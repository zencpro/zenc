import { handleInvite } from "../../supabase/functions/invite-professional/handler";

const ID = "11111111-1111-4111-8111-111111111111";
const SHOP = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";
const NEW_USER = "44444444-4444-4444-8444-444444444444";
const SERVICE_KEY = "service-role-key-for-the-test";
const ENV: Record<string, string> = {
  SHOP_URL_TEMPLATE: "http://{slug}.localhost:8081",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  SUPABASE_URL: "http://api",
};

type Setup = {
  authUser?: Record<string, unknown> | null;
  deleteStatus?: number;
  inviteBody?: unknown;
  inviteStatus?: number;
  owner?: boolean;
  professional?: Record<string, unknown> | null;
};

function setup({ authUser = null, deleteStatus = 200, inviteBody, inviteStatus = 200, owner = true, professional = { active: true, id: ID, shop_id: SHOP, user_id: null } }: Setup = {}) {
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
    if (url === `http://api/auth/v1/admin/users/${USER}` && method === "DELETE") return reply(deleteStatus, {});
    if (url === `http://api/auth/v1/admin/users/${NEW_USER}` && method === "DELETE") return reply(200, {});
    if (url.startsWith("http://api/auth/v1/invite")) return reply(inviteStatus, inviteStatus === 200 ? { id: NEW_USER } : (inviteBody ?? {}));
    if (url.includes("/rest/v1/professionals") && method === "PATCH") return reply(200, [{ id: ID }]);
    if (url.includes("/rest/v1/profiles")) return reply(200, []);

    return reply(500, {});
  });
  const run = (body: Record<string, unknown>) =>
    handleInvite(
      new Request("http://fn/invite-professional", { body: JSON.stringify(body), headers: { Authorization: "Bearer owner-jwt" }, method: "POST" }),
      { env: (name) => ENV[name], fetch: fetchFn as never },
    );
  const index = (match: (call: { method: string; url: string }) => boolean) => calls.findIndex(match);
  const isInvite = (c: { url: string }) => c.url.startsWith("http://api/auth/v1/invite");
  const isDelete = (c: { method: string; url: string }) => c.method === "DELETE" && c.url === `http://api/auth/v1/admin/users/${USER}`;
  const isLink = (c: { method: string; url: string }) => c.method === "PATCH" && c.url.includes("user_id=is.null");

  return { calls, index, isDelete, isInvite, isLink, run };
}

const linked = { active: true, id: ID, shop_id: SHOP, user_id: USER };
const neverSignedIn = { email: "ana@example.com", email_confirmed_at: null, id: USER, last_sign_in_at: null };

describe("invite-professional, first invite", () => {
  it("invites the e-mail, links the row and promotes the profile", async () => {
    const { calls, isLink, run } = setup();
    const response = await run({ email: "ana@example.com", professionalId: ID });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ email: "ana@example.com", userId: NEW_USER });
    expect(calls.some(isLink)).toBe(true);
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
  it("replaces an account that never signed in: deletes it, then invites the same e-mail, links and promotes", async () => {
    const { calls, index, isDelete, isInvite, isLink, run } = setup({ authUser: neverSignedIn, professional: linked });
    const response = await run({ professionalId: ID });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ email: "ana@example.com", userId: NEW_USER });
    const invite = calls.find(isInvite)!;

    expect(JSON.parse(invite.body!)).toEqual({ data: { business_name: "Barbearia Ana" }, email: "ana@example.com" });
    expect(invite.url).toContain(encodeURIComponent("http://ana.localhost:8081/reset-password"));
    const profiles = index((c) => c.url.includes("/rest/v1/profiles"));

    expect(index(isDelete)).toBeGreaterThan(-1);
    expect(index(isDelete)).toBeLessThan(index(isInvite));
    expect(index(isInvite)).toBeLessThan(index(isLink));
    expect(index(isLink)).toBeLessThan(profiles);
    expect(JSON.parse(calls[index(isLink)].body!)).toMatchObject({ user_id: NEW_USER });
    expect(JSON.parse(calls[profiles].body!)).toEqual({ role: "professional" });
  });

  it("ignores an e-mail typed in the body: the invite goes to the replaced account's e-mail", async () => {
    const { calls, isInvite, run } = setup({ authUser: neverSignedIn, professional: linked });
    await run({ email: "other@example.com", professionalId: ID });

    expect(JSON.parse(calls.find(isInvite)!.body!).email).toBe("ana@example.com");
  });

  it.each([
    ["signed in", { ...neverSignedIn, last_sign_in_at: "2026-12-01T10:00:00Z" }],
    ["confirmed", { ...neverSignedIn, email_confirmed_at: "2026-12-01T10:00:00Z" }],
  ])("stays a conflict, and never deletes the account, when it has %s", async (_label, authUser) => {
    const { calls, isInvite, run } = setup({ authUser, professional: linked });

    expect((await run({ professionalId: ID })).status).toBe(409);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(calls.some(isInvite)).toBe(false);
  });

  it("stays a conflict for an inactive professional, without deleting anything", async () => {
    const { calls, run } = setup({ authUser: neverSignedIn, professional: { ...linked, active: false } });

    expect((await run({ professionalId: ID })).status).toBe(409);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("is forbidden for someone who does not own the shop, without deleting anything", async () => {
    const { calls, isInvite, run } = setup({ authUser: neverSignedIn, owner: false, professional: linked });

    expect((await run({ professionalId: ID })).status).toBe(403);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(calls.some(isInvite)).toBe(false);
  });

  it("reports a failure, deleting nothing, when the linked account cannot be read", async () => {
    const { calls, run } = setup({ authUser: null, professional: linked });

    expect((await run({ professionalId: ID })).status).toBe(500);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("answers 500 INVITE_FAILED when the account cannot be deleted, and sends no invite", async () => {
    const { calls, isInvite, isLink, run } = setup({ authUser: neverSignedIn, deleteStatus: 500, professional: linked });
    const response = await run({ professionalId: ID });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ code: "INVITE_FAILED" });
    expect(calls.some(isInvite)).toBe(false);
    expect(calls.some(isLink)).toBe(false);
  });

  it("when the new invite fails after the delete the professional stays unlinked and the mapped error comes back", async () => {
    const { calls, isDelete, isLink, run } = setup({ authUser: neverSignedIn, inviteStatus: 422, professional: linked });
    const response = await run({ professionalId: ID });

    expect(calls.some(isDelete)).toBe(true);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: "PROFESSIONAL_INVITE_CONFLICT" });
    expect(calls.some(isLink)).toBe(false);
  });
});

describe("invite-professional, GoTrue errors", () => {
  it("429 (the project's auth e-mail limit) answers 429 PROFESSIONAL_INVITE_RATE_LIMITED", async () => {
    const response = await setup({ inviteStatus: 429 }).run({ email: "ana@example.com", professionalId: ID });

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ code: "PROFESSIONAL_INVITE_RATE_LIMITED" });
  });

  it.each([422, 409])("%s (the e-mail is taken) answers 409 PROFESSIONAL_INVITE_CONFLICT", async (status) => {
    const response = await setup({ inviteStatus: status }).run({ email: "ana@example.com", professionalId: ID });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: "PROFESSIONAL_INVITE_CONFLICT" });
  });

  it.each([400, 500, 503])("anything else (%s) answers 500 INVITE_FAILED, not a conflict", async (status) => {
    const response = await setup({ inviteStatus: status }).run({ email: "ana@example.com", professionalId: ID });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ code: "INVITE_FAILED" });
  });
});

describe("invite-professional, diagnostics", () => {
  let logged: jest.SpyInstance;

  beforeEach(() => { logged = jest.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => logged.mockRestore());

  it("logs the failing step, the status and the response body, without the e-mail address or the service key", async () => {
    await setup({ inviteBody: { msg: "A user with this email address (ana@example.com) has already been registered" }, inviteStatus: 422 }).run({ email: "ana@example.com", professionalId: ID });

    const line = logged.mock.calls.map((call) => call.join(" ")).join("\n");

    expect(line).toContain("invite");
    expect(line).toContain("422");
    expect(line).toContain("already been registered");
    expect(line).not.toContain("ana@example.com");
    expect(line).not.toContain(SERVICE_KEY);
  });

  it("truncates a long body to about 300 characters", async () => {
    await setup({ inviteBody: { msg: "x".repeat(2000) }, inviteStatus: 500 }).run({ email: "ana@example.com", professionalId: ID });

    expect(logged.mock.calls.map((call) => call.join(" ")).join("\n").length).toBeLessThan(450);
  });

  it("logs a failed delete too, and stays quiet on success", async () => {
    await setup({ authUser: neverSignedIn, deleteStatus: 500, professional: linked }).run({ professionalId: ID });
    expect(logged.mock.calls.map((call) => call.join(" ")).join("\n")).toMatch(/delete/i);

    logged.mockClear();
    await setup().run({ email: "ana@example.com", professionalId: ID });
    expect(logged).not.toHaveBeenCalled();
  });
});
