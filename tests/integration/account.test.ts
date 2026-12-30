import {
  buildExportFile,
  changeEmail,
  changePassword,
  deleteMyAccount,
  ensureMyCustomer,
  exportMyData,
  updateMyProfile,
  uploadMyAvatar,
} from "../../src/features/account/api";

// Made-up values typed into the form.
const CHOSEN = "old-pass-1";
const OTHER = "new-pass-1";

const customerRow = {
  active: true, archived_at: null, email: "ana@example.com", full_name: "Ana",
  id: "customer-1", phone: null, shop_id: "shop-1", user_id: "user-1",
};

describe("account api", () => {
  it("ensureMyCustomer calls the RPC and maps the row", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: customerRow, error: null });

    await expect(ensureMyCustomer({ rpc } as never, "s1")).resolves.toMatchObject({
      fullName: "Ana", id: "customer-1", userId: "user-1",
    });
    expect(rpc).toHaveBeenCalledWith("ensure_my_customer", { p_shop_id: "s1" });
  });

  it("updateMyProfile sends p_-prefixed parameters and returns nothing", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: null });

    await expect(updateMyProfile({ rpc } as never, { fullName: "Ana B", nickname: " Bia ", phone: "+55 11 90000-0000" })).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledWith("update_my_profile", { p_full_name: "Ana B", p_nickname: "Bia", p_phone: "+55 11 90000-0000" });
  });

  it("updateMyProfile sends a null nickname when it is blank", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: null });

    await updateMyProfile({ rpc } as never, { fullName: "Ana", nickname: "   ", phone: null });

    expect(rpc).toHaveBeenCalledWith("update_my_profile", { p_full_name: "Ana", p_nickname: null, p_phone: null });
  });

  it("maps P0017 to PROFILE_INVALID", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "P0017" } });

    await expect(updateMyProfile({ rpc } as never, { fullName: " ", nickname: null, phone: null }))
      .rejects.toMatchObject({ code: "PROFILE_INVALID" });
  });

  it("maps other RPC failures to ACCOUNT_REQUEST_FAILED, not a booking error", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "XX000" } });

    await expect(ensureMyCustomer({ rpc } as never, "s1")).rejects.toMatchObject({ code: "ACCOUNT_REQUEST_FAILED" });
  });

  it("exportMyData returns the JSON document", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: { appointments: [] }, error: null });

    await expect(exportMyData({ rpc } as never)).resolves.toEqual({ appointments: [] });
    expect(rpc).toHaveBeenCalledWith("export_my_data");
  });

  it("buildExportFile names the file by UTC date and pretty-prints", () => {
    const file = buildExportFile({ a: 1 }, new Date("2026-09-23T15:00:00Z"));

    expect(file).toEqual({
      content: JSON.stringify({ a: 1 }, null, 2),
      filename: "zenc-my-data-2026-09-23.json",
      mimeType: "application/json",
    });
  });

  it("deleteMyAccount resolves on success", async () => {
    const invoke = jest.fn().mockResolvedValue({ data: {}, error: null });

    await expect(deleteMyAccount({ functions: { invoke } } as never)).resolves.toBeUndefined();
    expect(invoke).toHaveBeenCalledWith("delete-account", { method: "POST" });
  });

  it("deleteMyAccount maps a blocked response to ACCOUNT_DELETION_BLOCKED", async () => {
    const error = { context: { json: async () => ({ code: "ACCOUNT_DELETION_BLOCKED" }) } };
    const invoke = jest.fn().mockResolvedValue({ data: null, error });

    await expect(deleteMyAccount({ functions: { invoke } } as never))
      .rejects.toMatchObject({ code: "ACCOUNT_DELETION_BLOCKED" });
  });

  it("deleteMyAccount says the session ended when the function no longer knows the caller", async () => {
    const error = { context: { json: async () => ({ code: "UNAUTHENTICATED" }), status: 401 } };
    const invoke = jest.fn().mockResolvedValue({ data: null, error });

    await expect(deleteMyAccount({ functions: { invoke } } as never)).rejects.toMatchObject({ code: "SESSION_ENDED" });
  });

  it("deleteMyAccount maps unknown failures to ACCOUNT_REQUEST_FAILED", async () => {
    const invoke = jest.fn().mockResolvedValue({ data: null, error: new Error("boom") });

    await expect(deleteMyAccount({ functions: { invoke } } as never))
      .rejects.toMatchObject({ code: "ACCOUNT_REQUEST_FAILED" });
  });

  it("uploadMyAvatar uploads, saves the path and removes the previous file", async () => {
    const upload = jest.fn().mockResolvedValue({ error: null });
    const remove = jest.fn().mockResolvedValue({ error: null });
    const rpc = jest.fn().mockResolvedValue({ data: {}, error: null });
    const supabase = { rpc, storage: { from: jest.fn().mockReturnValue({ remove, upload }) } };
    const data = new ArrayBuffer(8);

    const path = await uploadMyAvatar(supabase as never, "u1", data, "image/jpeg", "u1/avatar-1.jpg");

    expect(path).toMatch(/^u1\/avatar-\d+\.jpg$/);
    expect(upload).toHaveBeenCalledWith(path, data, { contentType: "image/jpeg" });
    expect(rpc).toHaveBeenCalledWith("set_my_avatar", { p_path: path });
    expect(remove).toHaveBeenCalledWith(["u1/avatar-1.jpg"]);
  });

  it("uploadMyAvatar removes the new file when saving the path fails", async () => {
    const remove = jest.fn().mockResolvedValue({ error: null });
    const supabase = {
      rpc: jest.fn().mockResolvedValue({ data: null, error: { code: "XX000" } }),
      storage: { from: jest.fn().mockReturnValue({ remove, upload: jest.fn().mockResolvedValue({ error: null }) }) },
    };

    await expect(uploadMyAvatar(supabase as never, "u1", new ArrayBuffer(8), "image/png", null))
      .rejects.toMatchObject({ code: "ACCOUNT_REQUEST_FAILED" });
    expect(remove).toHaveBeenCalledWith([expect.stringMatching(/^u1\/avatar-\d+\.png$/)]);
  });

  it("changePassword verifies the current password on a separate client, then updates", async () => {
    const verifier = { auth: { signInWithPassword: jest.fn().mockResolvedValue({ error: null }), signOut: jest.fn().mockResolvedValue({ error: null }) } };
    const updateUser = jest.fn().mockResolvedValue({ error: null });

    await expect(changePassword({ auth: { updateUser } } as never, verifier as never, "a@b.co", CHOSEN, OTHER))
      .resolves.toBe("ok");
    expect(verifier.auth.signInWithPassword).toHaveBeenCalledWith({ email: "a@b.co", password: CHOSEN });
    expect(updateUser).toHaveBeenCalledWith({ password: OTHER });
  });

  it("changePassword reports a wrong current password without updating", async () => {
    const verifier = { auth: { signInWithPassword: jest.fn().mockResolvedValue({ error: { code: "invalid_credentials" } }), signOut: jest.fn() } };
    const updateUser = jest.fn();

    await expect(changePassword({ auth: { updateUser } } as never, verifier as never, "a@b.co", "bad", OTHER))
      .resolves.toBe("wrong-password");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("changePassword surfaces other failures", async () => {
    const verifier = { auth: { signInWithPassword: jest.fn().mockResolvedValue({ error: { code: "over_request_rate_limit" } }), signOut: jest.fn() } };

    await expect(changePassword({ auth: { updateUser: jest.fn() } } as never, verifier as never, "a@b.co", "x", OTHER))
      .rejects.toMatchObject({ code: "ACCOUNT_REQUEST_FAILED" });
  });

  it("changeEmail asks Supabase to send a confirmation link", async () => {
    const updateUser = jest.fn().mockResolvedValue({ error: null });

    await expect(changeEmail({ auth: { updateUser } } as never, " new@b.co ")).resolves.toBeUndefined();
    expect(updateUser).toHaveBeenCalledWith({ email: "new@b.co" });
  });
});
