import { publishableKey, secretKey } from "../../supabase/functions/_shared/api-keys";

const env = (values: Record<string, string>) => (name: string) => values[name];
const OLD = { SUPABASE_ANON_KEY: "old-anon", SUPABASE_SERVICE_ROLE_KEY: "old-service" };

describe("API keys of the Edge Functions", () => {
  it("reads the current keys, a JSON object by name, and prefers them to the legacy ones", () => {
    const values = env({ ...OLD, SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_1"}', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_1","other":"sb_secret_2"}' });

    expect(publishableKey(values)).toBe("sb_publishable_1");
    expect(secretKey(values)).toBe("sb_secret_1");
  });

  it.each([
    ["not set", {}],
    ["empty", { SUPABASE_PUBLISHABLE_KEYS: "", SUPABASE_SECRET_KEYS: "" }],
    ["not JSON", { SUPABASE_PUBLISHABLE_KEYS: "sb_x", SUPABASE_SECRET_KEYS: "sb_x" }],
    ["without a default", { SUPABASE_PUBLISHABLE_KEYS: "{}", SUPABASE_SECRET_KEYS: "null" }],
  ])("falls back to the legacy keys when the current ones are %s", (_label, values) => {
    expect(publishableKey(env({ ...OLD, ...values }))).toBe("old-anon");
    expect(secretKey(env({ ...OLD, ...values }))).toBe("old-service");
  });

  it("stops, naming the variable and no value, when there is no key at all", () => {
    expect(() => publishableKey(env({}))).toThrow("Missing SUPABASE_PUBLISHABLE_KEYS");
    expect(() => secretKey(env({ SUPABASE_SECRET_KEYS: "sb_broken" }))).toThrow(/^Missing SUPABASE_SECRET_KEYS$/);
  });
});
