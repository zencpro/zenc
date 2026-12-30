jest.mock("../../src/features/notifications/web-push", () => ({ unsubscribeWebPush: jest.fn() }));

import { endOtherSessions, isSessionOver, signOut } from "../../src/features/auth/api";
import { unsubscribeWebPush } from "../../src/features/notifications/web-push";

describe("signOut", () => {
  afterEach(() => jest.clearAllMocks());

  it("switches this browser's push subscription off first, then ends the session", async () => {
    const order: string[] = [];
    jest.mocked(unsubscribeWebPush).mockImplementation(async () => { order.push("unsubscribe"); });
    const supabase = { auth: { signOut: jest.fn().mockImplementation(async () => { order.push("signOut"); return { error: null }; }) }, rpc: jest.fn() };

    await signOut(supabase as never);

    expect(order).toEqual(["unsubscribe", "signOut"]);
  });

  it("ends only this device's session: the phone signing out must not sign the computer out", async () => {
    const supabase = { auth: { signOut: jest.fn().mockResolvedValue({ error: null }) }, rpc: jest.fn() };

    await signOut(supabase as never);

    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("still signs out when the unsubscribe fails", async () => {
    jest.mocked(unsubscribeWebPush).mockRejectedValue(new Error("offline"));
    const supabase = { auth: { signOut: jest.fn().mockResolvedValue({ error: null }) }, rpc: jest.fn() };

    await expect(signOut(supabase as never)).resolves.toBeUndefined();
    expect(supabase.auth.signOut).toHaveBeenCalledTimes(1);
  });
});

describe("ending sessions on purpose", () => {
  afterEach(() => jest.clearAllMocks());

  it("everywhere: this browser's push goes off first, as in a normal sign-out", async () => {
    const supabase = { auth: { signOut: jest.fn().mockResolvedValue({ error: null }) }, rpc: jest.fn() };

    await signOut(supabase as never, "global");
    expect(unsubscribeWebPush).toHaveBeenCalledTimes(1);
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "global" });
  });

  it("the others: this device keeps its session and its push", async () => {
    const supabase = { auth: { signOut: jest.fn().mockResolvedValue({ error: null }) }, rpc: jest.fn() };

    await endOtherSessions(supabase as never);
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(unsubscribeWebPush).not.toHaveBeenCalled();
  });

  it("the others: a failure is told, never taken for done", async () => {
    const supabase = { auth: { signOut: jest.fn().mockResolvedValue({ error: new Error("offline") }) }, rpc: jest.fn() };

    await expect(endOtherSessions(supabase as never)).rejects.toThrow("offline");
  });
});

describe("isSessionOver", () => {
  const client = (session: unknown, error: unknown) => ({
    auth: { getSession: jest.fn().mockResolvedValue({ data: { session } }), getUser: jest.fn().mockResolvedValue({ data: {}, error }), signOut: jest.fn().mockResolvedValue({ error: null }) },
  });

  it.each([
    ["the server knows it", null, false],
    ["the session was ended elsewhere", { name: "AuthSessionMissingError" }, true],
    ["the account no longer exists", { code: "user_not_found", name: "AuthApiError" }, true],
    ["offline", { name: "AuthRetryableFetchError" }, false],
    ["the server is failing", { code: "unexpected_failure", name: "AuthApiError" }, false],
  ])("%s", async (_label, error, over) => {
    await expect(isSessionOver(client({ user: {} }, error) as never)).resolves.toBe(over);
  });

  it("does not ask when nobody is signed in", async () => {
    const supabase = client(null, null);

    await expect(isSessionOver(supabase as never)).resolves.toBe(false);
    expect(supabase.auth.getUser).not.toHaveBeenCalled();
  });
});
