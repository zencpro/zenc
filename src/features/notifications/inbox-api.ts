import type { SupabaseClient } from "@supabase/supabase-js";

type Client = Pick<SupabaseClient, "from" | "rpc">;

export type NotificationAudience = "work" | "personal";

export type InboxKind =
  | "appointment_awaiting_confirmation"
  | "appointment_booked"
  | "appointment_confirmed"
  | "appointment_cancelled"
  | "appointment_rescheduled"
  | "recurrence_requested"
  | "recurrence_accepted"
  | "recurrence_rejected"
  | "recurrence_cancel_requested"
  | "recurrence_cancel_accepted"
  | "recurrence_cancel_declined"
  | "payout_due"
  | "payout_paid"
  | "package_activated"
  | "package_ended"
  | "team_invite_accepted"
  | "team_invite_declined"
  | "appointment_booked_for_you"
  | "records_found";

export type InboxItem = {
  appointmentId: string | null;
  // Which business it is about; a customer's inbox spans them.
  businessName?: string;
  businessTimezone?: string;
  createdAt: string;
  id: string;
  kind: InboxKind;
  params: { amountCents: number | null; priceOnRequest: boolean; packageName: string; professionalName: string; professionalNames: string; bookedByAccount?: string; customerName: string; intervalWeeks: number | null; name?: string; paidOn: string; serviceName: string; startsAt: string };
  readAt: string | null;
};

type Row = {
  appointment_id: string | null;
  created_at: string;
  id: string;
  kind: InboxKind;
  params: { amount_cents?: number; price_on_request?: boolean; package_name?: string; professional_name?: string; professional_names?: string[]; count?: number; booked_by_account?: string; customer_name?: string; interval_weeks?: number; name?: string; paid_on?: string; service_name?: string; starts_at?: string };
  read_at: string | null;
  shops?: { name: string; timezone?: string } | null;
};

// "Ana, Caio +2": the first names plus how many more are due than were listed.
function namesLabel(names: string[], count: number) {
  const extra = count - names.length;

  return `${names.join(", ")}${extra > 0 ? ` +${extra}` : ""}`;
}

// Work shows the business's work notices plus unscoped ones (matching the counter); personal spans every business.
export async function listNotifications(supabase: Client, shopId: string | null, limit = 50, audience: NotificationAudience = "personal"): Promise<InboxItem[]> {
  const all = supabase.from("notifications").select("id, kind, appointment_id, params, read_at, created_at, shops(name, timezone)").eq("audience", audience);
  const { data, error } = await (audience === "work" && shopId ? all.or(`shop_id.eq.${shopId},shop_id.is.null`) : all).order("created_at", { ascending: false }).limit(limit);
  if (error) throw error;

  return ((data ?? []) as unknown as Row[]).map((row) => ({
    appointmentId: row.appointment_id,
    ...(row.shops ? { businessName: row.shops.name, businessTimezone: row.shops.timezone } : {}),
    createdAt: row.created_at,
    id: row.id,
    kind: row.kind,
    params: {
      amountCents: row.params.amount_cents ?? null,
      priceOnRequest: row.params.price_on_request === true,
      packageName: row.params.package_name ?? "",
      professionalName: row.params.professional_name ?? "",
      professionalNames: namesLabel(row.params.professional_names ?? [], row.params.count ?? 0),
      customerName: row.params.customer_name ?? "",
      ...(row.params.booked_by_account ? { bookedByAccount: row.params.booked_by_account } : {}),
      intervalWeeks: row.params.interval_weeks ?? null,
      // Only team notices carry a person's name.
      ...(row.params.name ? { name: row.params.name } : {}),
      paidOn: row.params.paid_on ?? "",
      serviceName: row.params.service_name ?? "",
      startsAt: row.params.starts_at ?? "",
    },
    readAt: row.read_at,
  }));
}

export async function countUnread(supabase: Pick<SupabaseClient, "rpc">, shopId: string | null, audience: NotificationAudience = "personal") {
  const { data, error } = await supabase.rpc("count_unread_notifications", { p_audience: audience, p_shop_id: shopId });
  if (error) throw error;

  return Number(data ?? 0);
}

export async function markRead(supabase: Pick<SupabaseClient, "rpc">, ids?: string[], shopId?: string, audience: NotificationAudience = "personal") {
  const { data, error } = await supabase.rpc("mark_notifications_read", { p_audience: audience, p_shop_id: shopId ?? null, target_ids: ids ?? null });
  if (error) throw error;

  return Number(data ?? 0);
}

export async function deleteNotifications(supabase: Pick<SupabaseClient, "rpc">, ids?: string[], shopId?: string, audience: NotificationAudience = "personal") {
  const { data, error } = await supabase.rpc("delete_notifications", { p_audience: audience, p_shop_id: shopId ?? null, target_ids: ids ?? null });
  if (error) throw error;

  return Number(data ?? 0);
}
