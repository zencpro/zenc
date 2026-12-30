import type { SupabaseClient } from "@supabase/supabase-js";

import { DomainError, toDomainError } from "../../lib/errors/domain-errors";
import { toCustomer } from "../customers/api";
import type { CustomerRow } from "../customers/types";
import { AVATAR_BUCKET, avatarPath } from "./avatar";

const REQUEST_FAILED = "Something went wrong. Please try again.";

type RpcClient = Pick<SupabaseClient, "rpc">;

function toAccountError(error: { code?: string }) {
  const domainError = toDomainError(error);

  return domainError.code === "BOOKING_REQUEST_FAILED"
    ? new DomainError("ACCOUNT_REQUEST_FAILED", "Something went wrong. Please try again.")
    : domainError;
}

async function callRpc(supabase: RpcClient, name: string, args?: Record<string, unknown>) {
  const { data, error } = args ? await supabase.rpc(name, args) : await supabase.rpc(name);

  if (error) {
    throw toAccountError(error);
  }

  return data;
}

export async function ensureMyCustomer(supabase: RpcClient, shopId: string) {
  return toCustomer((await callRpc(supabase, "ensure_my_customer", { p_shop_id: shopId })) as CustomerRow);
}

// The walk-in history under the account's confirmed e-mail joins it, in every business (no-op when there is nothing).
export async function claimMyRecords(supabase: RpcClient) {
  return Number((await callRpc(supabase, "claim_my_records")) ?? 0);
}

// "Não reconheço" on something a business booked or sold.
export async function refuseItem(supabase: RpcClient, item: { p_appointment_id: string } | { p_package_id: string }) {
  await callRpc(supabase, "refuse_item", item);
}

export async function updateMyProfile(
  supabase: RpcClient,
  input: { fullName: string; nickname: string | null; phone: string | null },
) {
  await callRpc(supabase, "update_my_profile", {
    p_full_name: input.fullName,
    p_nickname: input.nickname?.trim() || null,
    p_phone: input.phone,
  });
}

export async function setEmailReminders(supabase: RpcClient, enabled: boolean) {
  await callRpc(supabase, "set_email_reminders", { p_enabled: enabled });
}

export async function exportMyData(supabase: RpcClient) {
  return (await callRpc(supabase, "export_my_data")) as Record<string, unknown>;
}

export function buildExportFile(data: Record<string, unknown>, now = new Date()) {
  return {
    content: JSON.stringify(data, null, 2),
    filename: `zenc-my-data-${now.toISOString().slice(0, 10)}.json`,
    mimeType: "application/json",
  };
}

export async function deleteMyAccount(supabase: Pick<SupabaseClient, "functions">) {
  const { error } = await supabase.functions.invoke("delete-account", { method: "POST" });

  if (!error) {
    return;
  }

  const context = (error as { context?: { json?: () => Promise<{ code?: string }>; status?: number } }).context;
  if (context?.status === 401) throw new DomainError("SESSION_ENDED", "Your session has ended.");
  const body = await context?.json?.().catch(() => null);

  throw body?.code === "ACCOUNT_DELETION_BLOCKED"
    ? toDomainError({ code: "P0018" })
    : new DomainError("ACCOUNT_REQUEST_FAILED", "Something went wrong. Please try again.");
}

export async function uploadMyAvatar(
  supabase: Pick<SupabaseClient, "rpc" | "storage">,
  userId: string,
  data: ArrayBuffer,
  mimeType: string,
  previousPath: string | null,
) {
  const bucket = supabase.storage.from(AVATAR_BUCKET);
  const path = avatarPath(userId, mimeType);
  const { error } = await bucket.upload(path, data, { contentType: mimeType });

  if (error) {
    throw new DomainError("ACCOUNT_REQUEST_FAILED", REQUEST_FAILED);
  }

  try {
    await callRpc(supabase, "set_my_avatar", { p_path: path });
  } catch (caught) {
    await bucket.remove([path]).catch(() => undefined);
    throw caught;
  }

  if (previousPath) {
    await bucket.remove([previousPath]).catch(() => undefined); // ponytail: orphaned file if this fails; a cleanup job if it ever matters
  }

  return path;
}

export async function changePassword(
  supabase: Pick<SupabaseClient, "auth">,
  verifier: Pick<SupabaseClient, "auth">,
  email: string,
  current: string,
  next: string,
) {
  const { error: verifyError } = await verifier.auth.signInWithPassword({ email, password: current });

  if (verifyError) {
    if ((verifyError as { code?: string }).code === "invalid_credentials") return "wrong-password" as const;
    throw new DomainError("ACCOUNT_REQUEST_FAILED", REQUEST_FAILED);
  }

  await verifier.auth.signOut({ scope: "local" }).catch(() => undefined);
  const { error } = await supabase.auth.updateUser({ password: next });

  if (error) throw new DomainError("ACCOUNT_REQUEST_FAILED", REQUEST_FAILED);

  return "ok" as const;
}

export async function changeEmail(supabase: Pick<SupabaseClient, "auth">, email: string) {
  const { error } = await supabase.auth.updateUser({ email: email.trim() });

  if (error) throw new DomainError("ACCOUNT_REQUEST_FAILED", REQUEST_FAILED);
}

// Staff (owners and professionals) have no customers row, so they use their own profile update.
export async function updateMyStaffProfile(supabase: RpcClient, input: { fullName: string; nickname: string | null }) {
  await callRpc(supabase, "update_my_staff_profile", { p_full_name: input.fullName, p_nickname: input.nickname?.trim() || null });
}
