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

// Promotion to `professional` and the professionals.user_id link happen here, with the service role,
// never from signup metadata: the public signUp path must not be able to claim a professional row.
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

  const { professionalId, email } = (await request.json().catch(() => ({}))) as { professionalId?: string; email?: string };
  if (!professionalId || !UUID.test(professionalId)) return json(400, { code: "INVALID_INPUT" });

  const url = requiredEnv("SUPABASE_URL");
  const anonKey = requiredEnv("SUPABASE_ANON_KEY");
  const serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const service = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" };

  const userResponse = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: authorization } });
  if (!userResponse.ok) {
    await logFailure("caller check", userResponse);

    return json(401, { code: "UNAUTHENTICATED" });
  }

  const professionalResponse = await fetch(
    `${url}/rest/v1/professionals?id=eq.${professionalId}&select=id,shop_id,user_id,active`,
    { headers: service },
  );
  if (!professionalResponse.ok) await logFailure("professional lookup", professionalResponse);
  const [professional] = (await professionalResponse.json().catch(() => [])) as Array<{
    active: boolean;
    id: string;
    shop_id: string;
    user_id: string | null;
  }>;
  if (!professional) return json(403, { code: "FORBIDDEN" });

  // The caller's own JWT decides ownership, so this cannot be spoofed by the body.
  const ownerResponse = await fetch(`${url}/rest/v1/rpc/is_shop_owner`, {
    body: JSON.stringify({ shop_id: professional.shop_id }),
    headers: { apikey: anonKey, Authorization: authorization, "Content-Type": "application/json" },
    method: "POST",
  });
  if (!ownerResponse.ok) await logFailure("owner check", ownerResponse);
  if (!ownerResponse.ok || (await ownerResponse.json()) !== true) return json(403, { code: "FORBIDDEN" });

  if (!professional.active) return json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" });

  // Looked up before anything is deleted, so a failure here changes nothing. The invite link lands on the professional's own shop
  // (its subdomain), where they create their password.
  const shopResponse = await fetch(`${url}/rest/v1/shops?id=eq.${professional.shop_id}&select=slug,name`, { headers: service });
  const shops = shopResponse.ok ? ((await shopResponse.json().catch(() => [])) as Array<{ name: string; slug: string }>) : [];
  const [shop] = Array.isArray(shops) ? shops : [];
  if (!shopResponse.ok) await logFailure("shop lookup", shopResponse);
  if (!shop) return json(500, { code: "INVITE_FAILED" });
  const redirectTo = buildShopUrl(env("SHOP_URL_TEMPLATE") ?? DEFAULT_SHOP_URL_TEMPLATE, shop.slug, "/reset-password");

  // Resend: the row is linked to an account that never used its invite. Hosted GoTrue refuses to invite an existing user again (422), so that
  // account is deleted and the normal first-invite path below runs for the same e-mail. profiles cascades from auth.users and
  // professionals.user_id is set null, so the professional is unlinked until the new invite links it. The e-mail comes from the account.
  let inviteEmail = email;
  if (professional.user_id) {
    const accountResponse = await fetch(`${url}/auth/v1/admin/users/${professional.user_id}`, { headers: service });
    if (!accountResponse.ok) {
      await logFailure("account lookup", accountResponse);

      return json(500, { code: "INVITE_FAILED" });
    }
    const account = (await accountResponse.json().catch(() => null)) as { email?: string; email_confirmed_at?: string | null; last_sign_in_at?: string | null } | null;
    if (!account?.email) return json(500, { code: "INVITE_FAILED" });
    // Someone who signed in or confirmed is a real account: never deleted.
    if (account.last_sign_in_at || account.email_confirmed_at) return json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" });

    const removed = await fetch(`${url}/auth/v1/admin/users/${professional.user_id}`, { headers: service, method: "DELETE" });
    if (!removed.ok) {
      await logFailure("account delete", removed);

      return json(500, { code: "INVITE_FAILED" });
    }
    inviteEmail = account.email;
  } else if (!email || !EMAIL.test(email)) {
    return json(400, { code: "INVALID_INPUT" });
  }

  const invited = await fetch(`${url}/auth/v1/invite?redirect_to=${encodeURIComponent(redirectTo)}`, {
    // business_name feeds supabase/templates/invite.html ("Você foi convidado para <negócio> na Zenc").
    body: JSON.stringify({ data: { business_name: shop.name }, email: inviteEmail }),
    headers: service,
    method: "POST",
  });
  if (!invited.ok) {
    await logFailure("invite", invited);

    // 429: the project's auth e-mail limit. 422/409: the e-mail already has an account. Anything else is a failure, not a conflict.
    if (invited.status === 429) return json(429, { code: "PROFESSIONAL_INVITE_RATE_LIMITED" });

    return invited.status === 422 || invited.status === 409 ? json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" }) : json(500, { code: "INVITE_FAILED" });
  }
  const { id: userId } = (await invited.json()) as { id: string };

  // Guarded by user_id is null so two racing invites cannot both link the same professional row.
  const linked = await fetch(`${url}/rest/v1/professionals?id=eq.${professionalId}&user_id=is.null`, {
    body: JSON.stringify({ invited_at: new Date().toISOString(), user_id: userId }),
    headers: { ...service, Prefer: "return=representation" },
    method: "PATCH",
  });
  const linkedRows = linked.ok ? ((await linked.json()) as unknown[]) : [];
  if (!linked.ok) await logFailure("link", linked);
  if (linkedRows.length === 0) {
    await fetch(`${url}/auth/v1/admin/users/${userId}`, { headers: service, method: "DELETE" });
    return json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" });
  }

  const promoted = await fetch(`${url}/rest/v1/profiles?user_id=eq.${userId}`, {
    body: JSON.stringify({ role: "professional" }),
    headers: service,
    method: "PATCH",
  });
  if (!promoted.ok) {
    await logFailure("promote", promoted);

    return json(500, { code: "INVITE_FAILED" });
  }

  // The e-mail is returned so a resend (where the owner typed nothing) can say where the invite went.
  return json(200, { email: inviteEmail, userId });
}
