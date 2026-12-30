import type { SupabaseClient } from "@supabase/supabase-js";

import { DomainError, toDomainError } from "../../lib/errors/domain-errors";
import type { DomainErrorCode } from "../../lib/errors/domain-errors";

type Client = Pick<SupabaseClient, "rpc">;
type FunctionsClient = Pick<SupabaseClient, "functions">;

export type TeamLevel = "partner" | "professional";
export type MyInvite = { activePlans: number; id: string; level: TeamLevel; packagesWithSessions: number; shopName: string; upcomingBookings: number };
export type Partner = { email: string; fullName: string; isMe: boolean; signedIn: boolean; userId: string };
// `kind` "invite": an existing account asked to join (id = the invite). "account": a new e-mail never used (id = that account).
export type PendingInvite = { createdAt: string; email: string; expired: boolean; id: string; kind: "account" | "invite"; level: TeamLevel; professionalId: string | null };

async function call<T>(supabase: Client, name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toDomainError(error);

  return data as T;
}

export async function getMyTeamInvites(supabase: Client): Promise<MyInvite[]> {
  const rows = await call<Array<{ active_plans: number; id: string; level: TeamLevel; packages_with_sessions: number; shop_name: string; upcoming_bookings: number }> | null>(supabase, "get_my_team_invites");

  return (rows ?? []).map((row) => ({
    activePlans: row.active_plans,
    id: row.id,
    level: row.level,
    packagesWithSessions: row.packages_with_sessions,
    shopName: row.shop_name,
    upcomingBookings: row.upcoming_bookings,
  }));
}

export const acceptTeamInvite = (supabase: Client, id: string) => call<void>(supabase, "accept_team_invite", { p_invite_id: id });
export const declineTeamInvite = (supabase: Client, id: string) => call<void>(supabase, "decline_team_invite", { p_invite_id: id });

export async function listShopPartners(supabase: Client): Promise<Partner[]> {
  const rows = await call<Array<{ email: string; full_name: string; is_me: boolean; signed_in: boolean; user_id: string }> | null>(supabase, "list_shop_partners");

  return (rows ?? []).map((row) => ({ email: row.email, fullName: row.full_name, isMe: row.is_me, signedIn: row.signed_in, userId: row.user_id }));
}

export async function listTeamInvites(supabase: Client): Promise<PendingInvite[]> {
  const rows = await call<Array<{ created_at: string; email: string; expired: boolean; id: string; kind: "account" | "invite"; level: TeamLevel; professional_id: string | null }> | null>(supabase, "list_team_invites");

  return (rows ?? []).map((row) => ({ createdAt: row.created_at, email: row.email, expired: row.expired, id: row.id, kind: row.kind, level: row.level, professionalId: row.professional_id }));
}

export const promoteToPartner = (supabase: Client, professionalId: string) => call<void>(supabase, "promote_professional_to_partner", { p_professional_id: professionalId });
export const demotePartner = (supabase: Client, userId: string) => call<void>(supabase, "demote_partner", { p_user_id: userId });
export const removePartner = (supabase: Client, userId: string) => call<void>(supabase, "remove_partner", { p_user_id: userId });
export const leaveBusiness = (supabase: Client) => call<void>(supabase, "leave_business");
export const removeStaffAccess = (supabase: Client, professionalId: string) => call<void>(supabase, "remove_staff_access", { p_professional_id: professionalId });

// What the invite function answered with, as a domain error. Its body carries the code; the status is the fallback.
export async function inviteError(error: unknown): Promise<DomainError> {
  const context = (error as { context?: { json?: () => Promise<{ code?: string }>; status?: number } }).context;
  const code = (await context?.json?.().catch(() => null))?.code;

  if (code?.startsWith("TEAM_")) return new DomainError(code as DomainErrorCode, code);
  if (context?.status === 401) return new DomainError("SESSION_ENDED", "Your session has ended.");
  if (context?.status === 409) return new DomainError("PROFESSIONAL_INVITE_CONFLICT", "This professional already has an account or the email is in use.");
  if (context?.status === 403) return new DomainError("BOOKING_FORBIDDEN", "You cannot create this appointment.");
  if (context?.status === 429) return new DomainError("PROFESSIONAL_INVITE_RATE_LIMITED", "Too many e-mails sent right now. Try again in a few minutes.");

  return new DomainError("PROFESSIONAL_INVITE_FAILED", "Unable to send the invite.");
}

async function invoke(supabase: FunctionsClient, body: Record<string, string>) {
  const { data, error } = await supabase.functions.invoke("invite-professional", { body });
  if (error) throw await inviteError(error);

  return data as { email?: string; invited?: boolean };
}

export const invitePartner = (supabase: FunctionsClient, email: string) => invoke(supabase, { email, level: "partner" });

// Sends again: an account invite through the database, a new e-mail's account through the function.
export async function resendInvite(supabase: Client & FunctionsClient, invite: PendingInvite) {
  if (invite.kind === "invite") return call<void>(supabase, "resend_team_invite", { p_invite_id: invite.id });
  await invoke(supabase, invite.level === "partner" ? { level: "partner", userId: invite.id } : { professionalId: invite.professionalId ?? "" });
}

export async function cancelInvite(supabase: Client & FunctionsClient, invite: PendingInvite) {
  if (invite.kind === "invite") return call<void>(supabase, "cancel_team_invite", { p_invite_id: invite.id });
  await invoke(supabase, { action: "cancel", userId: invite.id });
}
