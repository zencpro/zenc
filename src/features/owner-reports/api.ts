import type { SupabaseClient } from "@supabase/supabase-js";

import { DomainError, toDomainError } from "../../lib/errors/domain-errors";
import { daysBetween } from "../reports/build-report";
import type { ShopReport } from "./build";

const MAX_REPORT_DAYS = 92;

export async function getShopReport(supabase: Pick<SupabaseClient, "rpc">, start: string, end: string): Promise<ShopReport> {
  const length = daysBetween(start, end);

  if (!(length >= 1 && length <= MAX_REPORT_DAYS)) {
    throw new DomainError("EARNINGS_INVALID_RANGE", "Choose a period of up to 92 days.");
  }

  const { data, error } = await supabase.rpc("get_shop_report", { period_end: end, period_start: start });

  if (error) {
    const domainError = toDomainError(error);
    throw domainError.code === "BOOKING_REQUEST_FAILED"
      ? new DomainError("PROFESSIONAL_REQUEST_FAILED", "Unable to complete the request.")
      : domainError;
  }

  const payload = (data ?? {}) as {
    professionals?: Array<{ professional_id: string; professional_share_cents: number; compensation_type: "chair_rental" | "commission" | "salary"; completed: number; gross_cents: number; name: string; package_share_cents?: number; rent_estimate_cents: number; rent_paid_cents?: number; salary_paid_cents?: number }>;
    days?: Array<{ cancelled: number; completed: number; date: string; gross_cents: number; no_show: number; plan_cents?: number; plan_completed?: number; single_cents?: number; single_completed?: number; upcoming: number }>;
    services?: Array<{ completed: number; gross_cents: number; name: string; service_id: string }>;
    packages?: { count: number; items: Array<{ customer_name: string; id: string; name: string; paid_on: string; price_cents: number }>; paid_cents: number };
  };

  return {
    professionals: (payload.professionals ?? []).map((b) => ({
      professionalId: b.professional_id, professionalShareCents: b.professional_share_cents, compensationType: b.compensation_type, completed: b.completed,
      grossCents: b.gross_cents, name: b.name, packageShareCents: b.package_share_cents ?? 0, rentEstimateCents: b.rent_estimate_cents, rentPaidCents: b.rent_paid_cents ?? 0,
      salaryPaidCents: b.salary_paid_cents ?? 0,
    })),
    days: (payload.days ?? []).map((d) => ({
      cancelled: d.cancelled, completed: d.completed, date: d.date, grossCents: d.gross_cents, noShow: d.no_show, planCents: d.plan_cents ?? 0, planCompleted: d.plan_completed ?? 0,
      singleCents: d.single_cents ?? 0, singleCompleted: d.single_completed ?? 0, upcoming: d.upcoming,
    })),
    services: (payload.services ?? []).map((s) => ({ completed: s.completed, grossCents: s.gross_cents, name: s.name, serviceId: s.service_id })),
    packages: {
      count: payload.packages?.count ?? 0,
      items: (payload.packages?.items ?? []).map((i) => ({ customerName: i.customer_name, id: i.id, name: i.name, paidOn: i.paid_on, priceCents: i.price_cents })),
      paidCents: payload.packages?.paid_cents ?? 0,
    },
  };
}
