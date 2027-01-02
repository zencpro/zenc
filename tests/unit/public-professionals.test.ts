import { listPublicProfessionals } from "../../src/features/professionals/api";

it("selects avatar_url, filters active non-archived professionals, and maps avatarUrl", async () => {
  const order = jest.fn().mockResolvedValue({
    data: [
      { active: true, archived_at: null, avatar_url: "https://x/y.jpg", id: "b1", name: "Ana", shop_id: "s1" },
      { active: true, archived_at: null, id: "b2", name: "Bia", shop_id: "s1" },
    ],
    error: null,
  });
  const calls: Array<[string, ...unknown[]]> = [];
  const chain = {
    eq: (...args: unknown[]) => (calls.push(["eq", ...args]), chain),
    is: (...args: unknown[]) => (calls.push(["is", ...args]), chain),
    order,
  };
  const select = jest.fn().mockReturnValue(chain);
  const supabase = { from: jest.fn().mockReturnValue({ select }), rpc: jest.fn() };

  const professionals = await listPublicProfessionals(supabase as never, "s1");

  expect(select).toHaveBeenCalledWith(expect.stringContaining("avatar_url"));
  expect(calls).toContainEqual(["eq", "shop_id", "s1"]);
  expect(calls).toContainEqual(["eq", "active", true]);
  expect(calls).toContainEqual(["is", "archived_at", null]);
  expect(professionals.map((professional) => professional.avatarUrl)).toEqual(["https://x/y.jpg", null]);
});
