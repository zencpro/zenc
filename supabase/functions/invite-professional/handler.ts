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
  if (!userResponse.ok) return json(401, { code: "UNAUTHENTICATED" });

  const professionalResponse = await fetch(
    `${url}/rest/v1/professionals?id=eq.${professionalId}&select=id,shop_id,user_id,active`,
    { headers: service },
  );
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
  if (!ownerResponse.ok || (await ownerResponse.json()) !== true) return json(403, { code: "FORBIDDEN" });

  if (!professional.active) return json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" });

  // Resend: the row is already linked to an account that never used its invite. The e-mail comes from that account, not the body.
  let inviteEmail = email;
  if (professional.user_id) {
    const accountResponse = await fetch(`${url}/auth/v1/admin/users/${professional.user_id}`, { headers: service });
    if (!accountResponse.ok) return json(500, { code: "INVITE_FAILED" });
    const account = (await accountResponse.json().catch(() => null)) as { email?: string; email_confirmed_at?: string | null; last_sign_in_at?: string | null } | null;
    if (!account?.email) return json(500, { code: "INVITE_FAILED" });
    if (account.last_sign_in_at || account.email_confirmed_at) return json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" });
    inviteEmail = account.email;
  } else if (!email || !EMAIL.test(email)) {
    return json(400, { code: "INVALID_INPUT" });
  }

  // The invite link lands on the professional's own shop (its subdomain), where they create their password.
  const shopResponse = await fetch(`${url}/rest/v1/shops?id=eq.${professional.shop_id}&select=slug,name`, { headers: service });
  const shops = shopResponse.ok ? ((await shopResponse.json().catch(() => [])) as Array<{ name: string; slug: string }>) : [];
  const [shop] = Array.isArray(shops) ? shops : [];
  if (!shop) return json(500, { code: "INVITE_FAILED" });
  const redirectTo = buildShopUrl(env("SHOP_URL_TEMPLATE") ?? DEFAULT_SHOP_URL_TEMPLATE, shop.slug, "/reset-password");

  // For an account that is invited but unconfirmed, GoTrue issues a fresh token (the previous link stops working) and mails it again.
  const invited = await fetch(`${url}/auth/v1/invite?redirect_to=${encodeURIComponent(redirectTo)}`, {
    // business_name feeds supabase/templates/invite.html ("Você foi convidado para <negócio> na Zenc").
    body: JSON.stringify({ data: { business_name: shop.name }, email: inviteEmail }),
    headers: service,
    method: "POST",
  });
  if (!invited.ok) {
    return json(invited.status === 422 || invited.status === 409 ? 409 : 500, { code: "PROFESSIONAL_INVITE_CONFLICT" });
  }
  const { id: userId } = (await invited.json()) as { id: string };

  if (professional.user_id) {
    const refreshed = await fetch(`${url}/rest/v1/professionals?id=eq.${professionalId}`, {
      body: JSON.stringify({ invited_at: new Date().toISOString() }),
      headers: service,
      method: "PATCH",
    });
    return refreshed.ok ? json(200, { email: inviteEmail, userId }) : json(500, { code: "INVITE_FAILED" });
  }

  // Guarded by user_id is null so two racing invites cannot both link the same professional row.
  const linked = await fetch(`${url}/rest/v1/professionals?id=eq.${professionalId}&user_id=is.null`, {
    body: JSON.stringify({ invited_at: new Date().toISOString(), user_id: userId }),
    headers: { ...service, Prefer: "return=representation" },
    method: "PATCH",
  });
  const linkedRows = linked.ok ? ((await linked.json()) as unknown[]) : [];
  if (linkedRows.length === 0) {
    await fetch(`${url}/auth/v1/admin/users/${userId}`, { headers: service, method: "DELETE" });
    return json(409, { code: "PROFESSIONAL_INVITE_CONFLICT" });
  }

  const promoted = await fetch(`${url}/rest/v1/profiles?user_id=eq.${userId}`, {
    body: JSON.stringify({ role: "professional" }),
    headers: service,
    method: "PATCH",
  });
  if (!promoted.ok) return json(500, { code: "INVITE_FAILED" });

  // The e-mail is returned so a resend (where the owner typed nothing) can say where the invite went.
  return json(200, { email: inviteEmail, userId });
}
