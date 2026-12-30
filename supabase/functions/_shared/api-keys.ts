type Env = (name: string) => string | undefined;

// The platform gives the current keys as JSON by name ({"default": "sb_secret_..."}). The legacy ones, which Supabase retires in early
// 2027, are read only where there is no current key.
function key(env: Env, current: string, legacy: string): string {
  let value: unknown;
  try {
    value = (JSON.parse(env(current) ?? "") as { default?: unknown } | null)?.default;
  } catch {
    // Not set, or not JSON.
  }
  const found = typeof value === "string" && value ? value : env(legacy);
  if (!found) throw new Error(`Missing ${current}`);

  return found;
}

export const publishableKey = (env: Env) => key(env, "SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
export const secretKey = (env: Env) => key(env, "SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
