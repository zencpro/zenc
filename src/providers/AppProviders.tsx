import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import React, {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { AppState, Platform } from "react-native";
import { I18nextProvider } from "react-i18next";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { getCurrentProfile, isSessionOver } from "../features/auth/api";
import { inviteTokenFromUrl, markRecovery, promoteInvite, rememberInviteToken } from "../features/auth/recovery";
import i18n, { loadLanguagePreference, syncLanguage } from "../i18n";
import type { Profile } from "../features/auth/types";
import { retryQuery } from "../lib/errors/domain-errors";
import { getSupabaseBrowserClient } from "../lib/supabase/client";
import { registerServiceWorker } from "../lib/pwa/register-sw";
import { keepFieldVisible } from "../lib/web/keep-field-visible";
import { bindQueryFocusToAppState } from "../lib/query-focus";

type SessionContextValue = {
  isLoading: boolean;
  profile: Profile | null;
  // After something changed the account's role (a team invite accepted, leaving a business).
  refreshProfile: () => Promise<void>;
  session: Session | null;
  // This device was signed out from another one: the login says so.
  sessionEnded: boolean;
  supabase: SupabaseClient;
};

// Kept at module level: leaving the private screens remounts this provider, and the login must still know why.
let endedElsewhere = false;

const SessionContext = createContext<SessionContextValue | null>(null);

export function AppProviders({ children }: PropsWithChildren) {
  const queryClient = useMemo(() => new QueryClient({ defaultOptions: { queries: { retry: retryQuery } } }), []);
  useEffect(() => bindQueryFocusToAppState(AppState), []);
  useEffect(() => keepFieldVisible(), []);
  useEffect(() => {
    void registerServiceWorker();
  }, []);
  const supabase = useMemo(() => {
    // supabase-js consumes (and removes) the URL hash when the client is created, so note an invite link's token first; it becomes
    // the invite proof only when the session it creates arrives (see promoteInvite).
    const inviteToken = Platform.OS === "web" && typeof window !== "undefined" ? inviteTokenFromUrl(window.location.href) : null;
    if (inviteToken) rememberInviteToken(inviteToken);

    return getSupabaseBrowserClient();
  }, []);
  const [isLoading, setIsLoading] = useState(true);
  const [languageReady, setLanguageReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionEnded, setSessionEnded] = useState(endedElsewhere);
  const markSessionEnded = useCallback((ended: boolean) => {
    endedElsewhere = ended;
    setSessionEnded(ended);
  }, []);
  const syncSequence = useRef(0);
  const syncedUserId = useRef<string | null>(null);
  const refreshProfile = useCallback(async () => {
    setProfile(await getCurrentProfile(supabase));
  }, [supabase]);

  useEffect(() => {
    let active = true;

    const syncSession = async (nextSession: Session | null) => {
      if (!active) {
        return;
      }

      const currentSync = syncSequence.current + 1;
      syncSequence.current = currentSync;

      // Query keys carry no user id, so a shared device would show the previous user's data to the next login.
      const nextUserId = nextSession?.user.id ?? null;
      if (nextUserId !== syncedUserId.current) queryClient.clear();
      if (nextUserId) markSessionEnded(false);

      syncedUserId.current = nextUserId;
      setIsLoading(true);
      setSession(nextSession);
      setProfile(null);

      if (!nextSession) {
        if (currentSync === syncSequence.current) {
          setIsLoading(false);
        }

        return;
      }

      try {
        const nextProfile = await getCurrentProfile(supabase);

        if (active && currentSync === syncSequence.current) {
          setProfile(nextProfile);
        }
      } catch {
        if (active && currentSync === syncSequence.current) {
          setProfile(null);
        }
      } finally {
        if (active && currentSync === syncSequence.current) {
          setIsLoading(false);
        }
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      promoteInvite(data.session);
      void syncSession(data.session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "PASSWORD_RECOVERY") markRecovery();
      promoteInvite(nextSession);

      // The same user, refreshed or edited (password/e-mail change): keep the session current without the
      // loading gate, which would unmount the navigator and send the user back to the first screen. The browser
      // also re-emits SIGNED_IN for the same user whenever the tab regains focus.
      const sameUserSignIn = event === "SIGNED_IN" && nextSession?.user.id === syncedUserId.current;

      if ((event === "USER_UPDATED" || event === "TOKEN_REFRESHED" || sameUserSignIn) && nextSession) {
        setSession(nextSession);
        return;
      }

      void syncSession(nextSession);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [markSessionEnded, queryClient, supabase]);

  // The saved language is applied before the first screen, so the app never flashes the device language.
  useEffect(() => {
    let active = true;

    loadLanguagePreference()
      .catch(() => undefined)
      .finally(() => {
        if (active) setLanguageReady(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const checkSession = () => void isSessionOver(supabase).then((over) => { if (over) markSessionEnded(true); }, () => undefined);
    checkSession();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        checkSession();
        void syncLanguage();
        void supabase.auth.startAutoRefresh();
      } else {
        void supabase.auth.stopAutoRefresh();
      }
    });

    return () => subscription.remove();
  }, [markSessionEnded, supabase]);

  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <SessionContext.Provider
          value={{ isLoading: isLoading || !languageReady, profile, refreshProfile, session, sessionEnded, supabase }}
        >
          <KeyboardProvider>{children}</KeyboardProvider>
        </SessionContext.Provider>
      </QueryClientProvider>
    </I18nextProvider>
  );
}

export function useSupabaseSession() {
  const context = useContext(SessionContext);

  if (!context) {
    throw new Error("useSupabaseSession must be used inside AppProviders");
  }

  return context;
}
