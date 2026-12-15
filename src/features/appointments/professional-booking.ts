import type { SupabaseClient } from "@supabase/supabase-js";

import { DomainError, toDomainError } from "../../lib/errors/domain-errors";
import { bookAppointment, toAppointment } from "./api";
import type { Appointment, AppointmentRow } from "./types";

type ProfessionalBookingClient = Pick<SupabaseClient, "rpc">;

export type ProfessionalCustomer = { email: string | null; fullName: string; hasAccount: boolean; id: string; phone: string | null };
export type ProfessionalCustomerInput = { email?: string | null; name: string; phone?: string | null };
export type ProfessionalBookingInput = {
  agreedPriceCents?: number | null;
  durationMinutes?: number | null;
  professionalServiceId: string;
  customer: ProfessionalCustomerInput | { id: string };
  notes?: string | null;
  // The staff confirmed a time that is not free (occupied, off hours, closed day, block).
  override?: boolean;
  startsAt: string;
};

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function normalizePhone(value: string) {
  return value.replace(/\D/g, "");
}

export function parseProfessionalCustomerInput(input: ProfessionalCustomerInput) {
  const name = input.name.trim();
  const email = input.email?.trim().toLowerCase() || null;
  const phone = input.phone ? normalizePhone(input.phone) || null : null;

  if (!name) throw new DomainError("CUSTOMER_NAME_REQUIRED", "Enter the customer's name.");
  if (email && !EMAIL_PATTERN.test(email)) throw new DomainError("CUSTOMER_EMAIL_INVALID", "Enter a valid email or leave it blank.");

  return { email, name, phone };
}

export async function searchMyCustomers(supabase: ProfessionalBookingClient, term: string): Promise<ProfessionalCustomer[]> {
  const { data, error } = await supabase.rpc("professional_search_customers", { term: term.trim() });
  if (error) throw toDomainError(error);

  return (data ?? []).map((row: unknown) => {
    const r = row as { email: string | null; full_name: string; has_account: boolean; id: string; phone: string | null };

    return { email: r.email, fullName: r.full_name, hasAccount: r.has_account, id: r.id, phone: r.phone };
  });
}

export async function bookAsProfessional(supabase: ProfessionalBookingClient, input: ProfessionalBookingInput): Promise<Appointment> {
  if ("id" in input.customer) {
    return bookAppointment(supabase, {
      agreedPriceCents: input.agreedPriceCents,
      durationMinutes: input.durationMinutes,
      professionalServiceId: input.professionalServiceId,
      customerId: input.customer.id,
      notes: input.notes ?? null,
      override: input.override,
      source: "professional",
      startsAt: input.startsAt,
    });
  }

  // One RPC creates the customer and books: a failed booking must not leave a customer behind.
  const parsed = parseProfessionalCustomerInput(input.customer);
  const { data, error } = await supabase.rpc("professional_book_new_customer", {
    target_professional_service_id: input.professionalServiceId,
    target_email: parsed.email,
    target_name: parsed.name,
    target_notes: input.notes ?? null,
    target_phone: parsed.phone,
    target_starts_at: input.startsAt,
    ...(input.agreedPriceCents == null ? {} : { target_price_cents: input.agreedPriceCents }),
    ...(input.durationMinutes == null ? {} : { target_duration_minutes: input.durationMinutes }),
  });
  if (error) throw toDomainError(error);

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw toDomainError({ code: "unknown" });

  return toAppointment(row as AppointmentRow);
}

// The professional adds a customer on the spot (the same row the booking would create), and picks them like any other.
export async function professionalFindOrCreateCustomer(supabase: ProfessionalBookingClient, input: ProfessionalCustomerInput): Promise<{ fullName: string; id: string }> {
  const parsed = parseProfessionalCustomerInput(input);
  const { data, error } = await supabase.rpc("professional_find_or_create_customer", { target_email: parsed.email, target_name: parsed.name, target_phone: parsed.phone });
  if (error) throw toDomainError(error);

  const row = (data as Array<{ full_name: string; id: string }>)[0];

  return { fullName: row.full_name, id: row.id };
}
