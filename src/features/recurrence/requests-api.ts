import type { SupabaseClient } from "@supabase/supabase-js";

import { toDomainError } from "../../lib/errors/domain-errors";
import type { RecurrenceWeeks } from "./pricing";

type Client = Pick<SupabaseClient, "rpc">;
type Row = Record<string, unknown>;

async function call(supabase: Client, name: string, args?: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw toDomainError(error);

  return (Array.isArray(data) ? data : data ? [data] : []) as Row[];
}

const time = (value: unknown) => String(value).slice(0, 5);
const cents = (value: unknown) => (value === null || value === undefined ? null : Number(value));

export type RecurrenceRequest = {
  professionalName: string;
  cancelRequestedAt: string | null;
  id: string;
  planName: string | null;
  recurrenceCents: number | null;
  seriesActive: boolean | null;
  seriesEndedAt: string | null;
  seriesId: string | null;
  serviceName: string;
  // The business, when the server names it.
  shopId?: string;
  shopName?: string;
  shopSlug?: string;
  startDate: string;
  startTime: string;
  status: "accepted" | "cancelled" | "pending" | "rejected";
  weeks: RecurrenceWeeks;
};

export type RequestDisplayStatus = "active" | "cancel_requested" | "cancelled" | "ended" | "pending" | "rejected";

// An accepted request whose series was ended by staff is "ended": the request itself stays "accepted".
export function requestDisplayStatus(request: Pick<RecurrenceRequest, "cancelRequestedAt" | "seriesEndedAt" | "status">): RequestDisplayStatus {
  if (request.status === "accepted") return request.seriesEndedAt ? "ended" : request.cancelRequestedAt ? "cancel_requested" : "active";

  return request.status;
}

export type StaffRecurrenceRequest = {
  professionalId: string;
  professionalName: string;
  customerName: string;
  customerPhone: string | null;
  id: string;
  normalCents: number;
  recurrenceCents: number | null;
  serviceName: string;
  startDate: string;
  startTime: string;
  weeks: RecurrenceWeeks;
};

type SeriesInput = { professionalServiceId: string; startDate: string; startTime: string; weeks: RecurrenceWeeks };
type RequestInput = SeriesInput & { replacesRequestId?: string; replacesSeriesId?: string };

export async function requestRecurrence(supabase: Client, input: RequestInput) {
  await call(supabase, "request_recurrence", {
    target_professional_service_id: input.professionalServiceId,
    target_interval_weeks: input.weeks,
    target_replaces_request_id: input.replacesRequestId ?? null,
    target_replaces_series_id: input.replacesSeriesId ?? null,
    target_start_date: input.startDate,
    target_start_time: input.startTime,
  });
}

export async function createRecurrenceForCustomer(supabase: Client, input: SeriesInput & { customerId: string; override?: boolean }) {
  await call(supabase, "create_recurrence_for_customer", {
    target_professional_service_id: input.professionalServiceId,
    target_customer_id: input.customerId,
    target_interval_weeks: input.weeks,
    target_start_date: input.startDate,
    target_start_time: input.startTime,
    ...(input.override ? { target_override: true } : {}),
  });
}

export async function cancelMyRecurrenceRequest(supabase: Client, id: string) {
  await call(supabase, "cancel_my_recurrence_request", { target_request_id: id });
}

export async function listMyRecurrenceRequests(supabase: Client, shopId: string | null): Promise<RecurrenceRequest[]> {
  const rows = await call(supabase, "list_my_recurrence_requests", { p_shop_id: shopId });

  return rows.map((row) => ({
    professionalName: String(row.professional_name),
    cancelRequestedAt: (row.cancel_requested_at as string | null) ?? null,
    id: String(row.id),
    planName: (row.plan_name as string | null) ?? null,
    recurrenceCents: cents(row.recurrence_cents),
    seriesActive: row.series_active === null || row.series_active === undefined ? null : Boolean(row.series_active),
    seriesEndedAt: (row.series_ended_at as string | null) ?? null,
    seriesId: (row.series_id as string | null) ?? null,
    serviceName: String(row.service_name),
    ...(row.shop_name ? { shopId: String(row.shop_id), shopName: String(row.shop_name), shopSlug: String(row.shop_slug) } : {}),
    startDate: String(row.local_start_date),
    startTime: time(row.local_start_time),
    status: row.status as RecurrenceRequest["status"],
    weeks: Number(row.interval_weeks) as RecurrenceWeeks,
  }));
}

export async function listRecurrenceRequests(supabase: Client, shopId: string): Promise<StaffRecurrenceRequest[]> {
  const rows = await call(supabase, "list_recurrence_requests", { target_shop_id: shopId });

  return rows.map((row) => ({
    professionalId: String(row.professional_id),
    professionalName: String(row.professional_name),
    customerName: String(row.customer_name),
    customerPhone: (row.customer_phone as string | null) ?? null,
    id: String(row.id),
    normalCents: Number(row.normal_cents),
    recurrenceCents: cents(row.recurrence_cents),
    serviceName: String(row.service_name),
    startDate: String(row.local_start_date),
    startTime: time(row.local_start_time),
    weeks: Number(row.interval_weeks) as RecurrenceWeeks,
  }));
}

export async function decideRecurrenceRequest(supabase: Client, id: string, accept: boolean) {
  await call(supabase, "decide_recurrence_request", { accept, target_request_id: id });
}

export async function requestSeriesCancellation(supabase: Client, seriesId: string) {
  await call(supabase, "request_series_cancellation", { target_series_id: seriesId });
}

export type CancellationRequest = {
  professionalName: string;
  customerName: string;
  customerPhone: string | null;
  requestedAt: string;
  seriesId: string;
  serviceName: string;
  weeks: RecurrenceWeeks;
};

export async function listCancellationRequests(supabase: Client, shopId: string): Promise<CancellationRequest[]> {
  const rows = await call(supabase, "list_recurrence_cancellations", { target_shop_id: shopId });

  return rows.map((row) => ({
    professionalName: String(row.professional_name),
    customerName: String(row.customer_name),
    customerPhone: (row.customer_phone as string | null) ?? null,
    requestedAt: String(row.requested_at),
    seriesId: String(row.series_id),
    serviceName: String(row.service_name),
    weeks: Number(row.interval_weeks) as RecurrenceWeeks,
  }));
}

export async function decideSeriesCancellation(supabase: Client, seriesId: string, accept: boolean) {
  await call(supabase, "decide_series_cancellation", { accept, target_series_id: seriesId });
}
