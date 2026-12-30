import { LEGAL_VERSIONS } from "../legal";
import { unsubscribeWebPush } from "../notifications/web-push";
import { clearRecovery, markInvite, markRecovery } from "./recovery";
import type { RecoveryFlow } from "./recovery";
import type { AuthSupabaseClient, Profile } from "./types";
import type { SignupInput } from "./validation";

type CurrentProfileRow = {
  avatar_path?: string | null;
  email_reminders?: boolean;
  full_name?: string | null;
  nickname?: string | null;
  phone?: string | null;
  phone_taken?: boolean;
  role: Profile["role"];
  user_id: string;
};

function throwIfError(error: Error | null) {
  if (error) {
    throw error;
  }
}

function toProfile(row: CurrentProfileRow): Profile {
  return {
    ...(typeof row.avatar_path !== "undefined" ? { avatarPath: row.avatar_path } : {}),
    ...(typeof row.email_reminders !== "undefined" ? { emailReminders: row.email_reminders } : {}),
    ...(typeof row.nickname !== "undefined" ? { nickname: row.nickname } : {}),
    ...(typeof row.phone !== "undefined" ? { phone: row.phone } : {}),
    ...(row.phone_taken ? { phoneTaken: true } : {}),
    ...(typeof row.full_name !== "undefined"
      ? { fullName: row.full_name ?? null }
      : {}),
    role: row.role,
    userId: row.user_id,
  };
}

export async function getCurrentProfile(
  supabase: Pick<AuthSupabaseClient, "rpc">,
) {
  const { data, error } = await supabase.rpc("get_current_profile");
  throwIfError(error);

  const row = Array.isArray(data) ? data[0] : data;

  return row ? toProfile(row as CurrentProfileRow) : null;
}

export async function isShopOwner(
  supabase: Pick<AuthSupabaseClient, "rpc">,
  shopId: string,
) {
  const { data, error } = await supabase.rpc("is_shop_owner", {
    shop_id: shopId,
  });
  throwIfError(error);

  return Boolean(data);
}

export async function signInWithPassword(
  supabase: Pick<AuthSupabaseClient, "auth">,
  email: string,
  password: string,
) {
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  throwIfError(error);
}

const PHONE_CHECK_TIMEOUT_MS = 3000;

// Asked once, when the form is submitted with a phone, before any account exists. Only a clear "no" stops the signup: a failed or slow
// check lets it go on, and the database still refuses the number to a second account.
export async function signupPhoneAvailable(supabase: Pick<AuthSupabaseClient, "rpc">, phone: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const answer = await Promise.race([
      Promise.resolve(supabase.rpc("signup_phone_available", { p_phone: phone })),
      new Promise<{ data: boolean }>((resolve) => {
        timer = setTimeout(() => resolve({ data: true }), PHONE_CHECK_TIMEOUT_MS);
      }),
    ]);

    return answer.data !== false;
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}

export async function signUpCustomer(
  supabase: Pick<AuthSupabaseClient, "auth">,
  input: SignupInput,
  redirectTo: string,
) {
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    options: {
      data: {
        accepted_privacy_version: LEGAL_VERSIONS.privacy,
        accepted_terms_version: LEGAL_VERSIONS.terms,
        full_name: input.fullName,
        ...(input.nickname ? { nickname: input.nickname } : {}),
        ...(input.phone ? { phone: input.phone } : {}),
      },
      // The confirmation link returns to the shop the person signed up on.
      emailRedirectTo: redirectTo,
    },
    password: input.password,
  });
  throwIfError(error);

  return { needsEmailConfirmation: !data.session };
}

// "local": this device only (the library's own default ends the session everywhere). "global": every device, this one included.
export async function signOut(supabase: Pick<AuthSupabaseClient, "auth" | "rpc">, scope: "global" | "local" = "local") {
  // Web only and best effort: this browser stops receiving the signed-out user's notifications, and a failure must not keep them signed in.
  await unsubscribeWebPush(supabase).catch(() => undefined);

  const { error } = await supabase.auth.signOut({ scope });
  throwIfError(error);
}

export async function endOtherSessions(supabase: Pick<AuthSupabaseClient, "auth">) {
  const { error } = await supabase.auth.signOut({ scope: "others" });
  throwIfError(error);
}

// Asks the server whether this device's session was ended from another one: the access it already holds keeps working for up to an hour,
// so the app would look signed in. Only a clear "no" counts (offline or a failing server: false). The stored session is then gone:
// the library drops it by itself, except when the whole account was deleted.
export async function isSessionOver(supabase: Pick<AuthSupabaseClient, "auth">) {
  if (!(await supabase.auth.getSession()).data.session) return false;

  const { error } = await supabase.auth.getUser();
  if (error?.code === "user_not_found") await supabase.auth.signOut({ scope: "local" });

  return error?.code === "user_not_found" || error?.name === "AuthSessionMissingError";
}

export async function requestPasswordReset(
  supabase: Pick<AuthSupabaseClient, "auth">,
  email: string,
  redirectTo: string,
) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  throwIfError(error);
}

// The loading gate remounts the reset screen after setSession fires SIGNED_IN, so the consumed token is kept at
// module level: a remount must not spend the same refresh token twice.
let consumedRefreshToken: string | null = null;

export async function startRecoverySession(
  supabase: Pick<AuthSupabaseClient, "auth">,
  link: { accessToken: string; refreshToken: string; flow?: RecoveryFlow },
) {
  if (consumedRefreshToken === link.refreshToken) return true;

  consumedRefreshToken = link.refreshToken;
  const { error } = await supabase.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });

  if (error) {
    consumedRefreshToken = null;
    return false;
  }

  if (link.flow === "invite") markInvite();
  else markRecovery();
  return true;
}

export async function completePasswordReset(supabase: Pick<AuthSupabaseClient, "auth">, password: string) {
  const { error } = await supabase.auth.updateUser({ password });
  throwIfError(error);
  clearRecovery();
  consumedRefreshToken = null;
  await supabase.auth.signOut({ scope: "global" });
}

// What happens after the new password is saved:
// - a forgotten-password recovery signs the user out everywhere and sends them to the login (a security choice: the link proved only
//   e-mail access, and every other session of the account must end);
// - an invite (a new owner or professional setting a password for the first time) STAYS signed in, so an owner of a business that is
//   still closed goes straight to the setup checklist instead of the "Em breve" page and a second sign-in.
// Either way the recovery/invite proof is cleared, so a later visit to /reset-password does not behave as one.
export async function completePasswordSetup(supabase: Pick<AuthSupabaseClient, "auth">, password: string, { invite }: { invite: boolean }): Promise<"signed-in" | "signed-out"> {
  if (!invite) {
    await completePasswordReset(supabase, password);

    return "signed-out";
  }

  const { error } = await supabase.auth.updateUser({ password });
  throwIfError(error);
  clearRecovery();
  consumedRefreshToken = null;

  return "signed-in";
}
