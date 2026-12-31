import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Platform, type PlatformOSType } from "react-native";

import { createKeyValueStorage, type WebStorage } from "../key-value-storage";
import { createBrowserCookieStorage } from "./cookie-storage";
import { withReadTimeout } from "./read-timeout";

type PublicSupabaseConfig = {
  publishableKey: string;
  url: string;
};

let browserClient: SupabaseClient | null = null;

export { createKeyValueStorage as createSupabaseStorage };

export function buildSupabaseAuthOptions(
  platform: PlatformOSType = Platform.OS,
  webStorage?: WebStorage,
) {
  return {
    autoRefreshToken: true,
    detectSessionInUrl: platform === "web",
    persistSession: true,
    // On web the session lives in cookies (shared across the shop subdomains); an injected storage (tests) still wins.
    storage: platform === "web" && !webStorage && typeof document !== "undefined" ? createBrowserCookieStorage() : createKeyValueStorage(platform, webStorage),
  };
}

export function readPublicSupabaseConfig(): PublicSupabaseConfig {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;

  if (!url) {
    throw new Error("Missing EXPO_PUBLIC_SUPABASE_URL");
  }

  const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!publishableKey) {
    throw new Error("Missing EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  }

  return { publishableKey, url };
}

export function getSupabaseBrowserClient() {
  if (browserClient) {
    return browserClient;
  }

  const { publishableKey, url } = readPublicSupabaseConfig();

  browserClient = createClient(url, publishableKey, {
    auth: buildSupabaseAuthOptions(),
    // The library's own three hidden retries are off: how often to ask again is decided in one place (retryQuery).
    db: { retry: false },
    global: { fetch: withReadTimeout((input, init) => fetch(input, init)) },
  });

  return browserClient;
}

// A throwaway client used only to verify a password: it never persists a session and uses its own storage key,
// so its sign-in cannot fire the main client's auth events (the root layout blocks the UI while it re-syncs).
export function createPasswordCheckClient() {
  const { publishableKey, url } = readPublicSupabaseConfig();

  return createClient(url, publishableKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false, storageKey: "sb-password-check" },
  });
}
