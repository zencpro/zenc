import { publishableKey, secretKey } from "../_shared/api-keys.ts";
import { buildShopUrl, DEFAULT_SHOP_URL_TEMPLATE } from "../_shared/shop-url.ts";

// Split from index.ts (which owns Deno.serve) so the logic runs under Jest with an injected fetch and env.
type Deps = { env: (name: string) => string | undefined; fetch: typeof fetch };

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Origin": "*",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
    status,
  });
}

// A failed GoTrue/REST call is logged with its step, status and (scrubbed, truncated) body. Never the keys, never an e-mail address.
async function logFailure(step: string, response: Response) {
  const body = (await response.clone().text().catch(() => "")).replace(/[^\s@"'()<>,]+@[^\s@"'()<>,]+/g, "[email]").slice(0, 300);

  console.error(`invite-professional ${step} failed: ${response.status} ${body}`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// What the database refuses an invite with (create_team_invite), as the app's codes.
const TEAM_ERRORS: Record<string, [number, string]> = {
  "42501": [403, "FORBIDDEN"],
  P0060: [409, "TEAM_OTHER_BUSINESS"],
  P0061: [409, "TEAM_ALREADY_MEMBER"],
  P0062: [409, "TEAM_INVITE_INVALID"],
  P0063: [429, "TEAM_INVITE_RATE_LIMITED"],
};

type Body = { action?: string; email?: string; level?: string; professionalId?: string; userId?: string };
type Account = { email?: string; email_confirmed_at?: string | null; last_sign_in_at?: string | null };

// Invites by e-mail. A person who already has an account gets an invite to accept in the app (the database records and e-mails it);
// a new e-mail gets a new account. Promotion and the links happen here, with the service role, never from signup metadata: the public
// signUp path must not be able to claim a professional row or a business. `action: "cancel"` withdraws an account never used.
export async function handleInvite(request: Request, { env, fetch }: Deps): Promise<Response> {
  const requiredEnv = (name: string) => {
    const value = env(name);
    if (!value) throw new Error(`Missing ${name}`);
    return value;
  };

  if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders, status: 204 });
  if (request.method !== "POST") return json(405, { code: "METHOD_NOT_ALLOWED" });

  const authorization = request.headers.get("Authorization");
  if (!authorization) return json(401, { code: "UNAUTHENTICATED" });

  const { action, email, level = "professional", professionalId, userId: targetUser } = (await request.json().catch(() => ({}))) as Body;
  const cancelling = action === "cancel";
  const partner = !cancelling && level === "partner";
  if (cancelling || (partner && targetUser)) {
    if (!targetUser || !UUID.test(targetUser)) return json(400, { code: "INVALID_INPUT" });
  } else if (partner) {
    if (!email || !EMAIL.test(email)) return json(400, { code: "INVALID_INPUT" });
  } else if (level !== "professional" || !professionalId || !UUID.test(professionalId)) {
    return json(400, { code: "INVALID_INPUT" });
  }

  const url = requiredEnv("SUPABASE_URL");
  const anonKey = publishableKey(env);
  const serviceKey = secretKey(env);
  const service = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" };
  const caller = { apikey: anonKey, Authorization: authorization, "Content-Type": "application/json" };
  const failed = () => json(500, { code: "INVITE_FAILED" });
  const rows = async <T>(step: string, response: Response) => {
    if (!response.ok) {
      await logFailure(step, response);

      return [] as T[];
    }
    const data = (await response.json().catch(() => [])) as T[];

    return Array.isArray(data) ? data : [];
  };

  const userResponse = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: authorization } });
  if (!userResponse.ok) {
    await logFailure("caller check", userResponse);

    return json(401, { code: "UNAUTHENTICATED" });
  }
  const { id: callerId } = (await userResponse.json()) as { id: string };

  // Which business: the professional's, or (partners and cancelling) the caller's own.
  let professional: { active: boolean; id: string; shop_id: string; user_id: string | null } | undefined;
  let shopId: string | undefined;
  if (!cancelling && !partner) {
    [professional] = await rows<NonNullable<typeof professional>>(
      "professional lookup",
      await fetch(`${url}/rest/v1/professionals?id=eq.${professionalId}&select=id,shop_id,user_id,active`, { headers: service }),
    );
    shopId = professional?.shop_id;
  } else {
    [{ shop_id: shopId } = { shop_id: undefined }] = await rows<{ shop_id?: string }>(
      "own shop",
      await fetch(`${url}/rest/v1/rpc/get_my_shop`, { body: "{}", headers: caller, method: "POST" }),
    );
  }
  if (!shopId) return json(403, { code: "FORBIDDEN" });

  // The caller's own JWT decides ownership, so this cannot be spoofed by the body.
  const ownerResponse = await fetch(`${url}/rest/v1/rpc/is_shop_owner`, { body: JSON.stringify({ shop_id: shopId }), headers: caller, method: "POST" });
  if (!ownerResponse.ok) await logFailure("owner check", ownerResponse);
  if (!ownerResponse.ok || (await ownerResponse.json()) !== true) return json(403, { code: "FORBIDDEN" });

  const memberOf = async (user: string) =>
    (await rows("member lookup", await fetch(`${url}/rest/v1/shop_members?shop_id=eq.${shopId}&user_id=eq.${user}&select=user_id`, { headers: service }))).length > 0;

  // The e-mail of an account that never used its invite; a response when it must not be deleted.
  const unusedAccount = async (user: string): Promise<Response | string> => {
    const accountResponse = await fetch(`${url}/auth/v1/admin/users/${user}`, { headers: service });
    if (!accountResponse.ok) {
      await logFailure("account lookup", accountResponse);

      return failed();
    }
    const account = (await accountResponse.json().catch(() => null)) as Account | null;
    if (!account?.email) return failed();
    // Someone who signed in or confirmed is a real account: never deleted.
    if (account.last_sign_in_at || account.email_confirmed_at) return json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" });

    return account.email;
  };
  const deleteAccount = async (user: string) => {
    const removed = await fetch(`${url}/auth/v1/admin/users/${user}`, { headers: service, method: "DELETE" });
    if (!removed.ok) await logFailure("account delete", removed);

    return removed.ok;
  };

  if (cancelling) {
    const target = targetUser as string;
    const mine =
      (await memberOf(target)) ||
      (await rows("account's professional", await fetch(`${url}/rest/v1/professionals?shop_id=eq.${shopId}&user_id=eq.${target}&select=id`, { headers: service }))).length > 0;
    if (!mine) return json(403, { code: "FORBIDDEN" });
    const account = await unusedAccount(target);
    if (typeof account !== "string") return account;

    return (await deleteAccount(target)) ? json(200, { cancelled: true }) : failed();
  }

  if (professional && !professional.active) return json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" });

  // Looked up before anything is deleted, so a failure here changes nothing. The invite link lands on the business's own subdomain,
  // where they create their password.
  const [shop] = await rows<{ name: string; slug: string }>("shop lookup", await fetch(`${url}/rest/v1/shops?id=eq.${shopId}&select=slug,name`, { headers: service }));
  if (!shop) return failed();
  const redirectTo = buildShopUrl(env("SHOP_URL_TEMPLATE") ?? DEFAULT_SHOP_URL_TEMPLATE, shop.slug, "/reset-password");

  // Resend: the account was already created and never used. Hosted GoTrue refuses to invite an existing user again (422), so that account
  // is deleted and the first-invite path below runs for the same e-mail. profiles and shop_members cascade from auth.users and
  // professionals.user_id is set null. The e-mail comes from the account.
  const previous = professional ? professional.user_id : targetUser;
  let inviteEmail = email;
  if (previous) {
    if (partner && !(await memberOf(previous))) return json(403, { code: "FORBIDDEN" });
    const account = await unusedAccount(previous);
    if (typeof account !== "string") return account;
    if (!(await deleteAccount(previous))) return failed();
    inviteEmail = account;
  } else {
    if (!email || !EMAIL.test(email)) return json(400, { code: "INVALID_INPUT" });
    // Does this e-mail already have an account? Asked with the caller's token: the database checks every rule again.
    const team = await fetch(`${url}/rest/v1/rpc/create_team_invite`, {
      body: JSON.stringify({ p_email: email, p_level: level, p_professional_id: professional?.id ?? null }),
      headers: caller,
      method: "POST",
    });
    if (!team.ok) {
      await logFailure("team invite", team);
      const { code } = (await team.json().catch(() => ({}))) as { code?: string };
      const [status, name] = TEAM_ERRORS[code ?? ""] ?? [500, "INVITE_FAILED"];

      return json(status, { code: name });
    }
    if ((await team.json()) === "invited") return json(200, { email, invited: true });
  }

  const invited = await fetch(`${url}/auth/v1/invite?redirect_to=${encodeURIComponent(redirectTo)}`, {
    // business_name and partner feed supabase/templates/invite.html ("Você foi convidado para <negócio> na Zenc").
    body: JSON.stringify({ data: { business_name: shop.name, ...(partner ? { partner: true } : {}) }, email: inviteEmail }),
    headers: service,
    method: "POST",
  });
  if (!invited.ok) {
    await logFailure("invite", invited);

    // 429: the project's auth e-mail limit. 422/409: the e-mail already has an account. Anything else is a failure, not a conflict.
    if (invited.status === 429) return json(429, { code: "PROFESSIONAL_INVITE_RATE_LIMITED" });

    return invited.status === 422 || invited.status === 409 ? json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" }) : failed();
  }
  const { id: userId } = (await invited.json()) as { id: string };

  if (partner) {
    const joined = await fetch(`${url}/rest/v1/shop_members`, {
      body: JSON.stringify({ invited_by: callerId, shop_id: shopId, user_id: userId }),
      headers: service,
      method: "POST",
    });
    if (!joined.ok) {
      await logFailure("join", joined);
      await deleteAccount(userId);

      return failed();
    }
  } else {
    // Guarded by user_id is null so two racing invites cannot both link the same professional row.
    const linked = await fetch(`${url}/rest/v1/professionals?id=eq.${professionalId}&user_id=is.null`, {
      body: JSON.stringify({ invited_at: new Date().toISOString(), user_id: userId }),
      headers: { ...service, Prefer: "return=representation" },
      method: "PATCH",
    });
    const linkedRows = linked.ok ? ((await linked.json()) as unknown[]) : [];
    if (!linked.ok) await logFailure("link", linked);
    if (linkedRows.length === 0) {
      await deleteAccount(userId);

      return json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" });
    }
  }

  const promoted = await fetch(`${url}/rest/v1/profiles?user_id=eq.${userId}`, {
    body: JSON.stringify({ role: partner ? "owner" : "professional" }),
    headers: service,
    method: "PATCH",
  });
  if (!promoted.ok) {
    await logFailure("promote", promoted);

    return failed();
  }

  // The e-mail is returned so a resend (where the owner typed nothing) can say where the invite went.
  return json(200, { email: inviteEmail, userId });
}
