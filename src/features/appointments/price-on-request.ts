import type { SupabaseClient } from "@supabase/supabase-js";
import type { TFunction } from "i18next";

import { toDomainError } from "../../lib/errors/domain-errors";
import { whatsappUrl } from "../clients/format";
import { toAppointment } from "./api";
import type { Appointment, AppointmentRow } from "./types";

// A price-on-request appointment whose price has not been agreed yet: it is tagged "A combinar" and confirming it asks for the price.
export const awaitingPrice = (appointment: { priceOnRequest: boolean; servicePriceCentsSnapshot: number | null }) =>
  appointment.priceOnRequest && appointment.servicePriceCentsSnapshot === null;

// Sets (or corrects, until completed) the agreed price, optionally with another duration and confirming in the same call.
export async function setAppointmentPrice(
  supabase: Pick<SupabaseClient, "rpc">,
  input: { appointmentId: string; confirm?: boolean; durationMinutes?: number | null; override?: boolean; priceCents: number },
): Promise<Appointment> {
  const { data, error } = await supabase.rpc("set_appointment_price", {
    target_appointment_id: input.appointmentId,
    target_confirm: input.confirm ?? false,
    target_duration_minutes: input.durationMinutes ?? null,
    target_price_cents: input.priceCents,
    ...(input.override ? { target_override: true } : {}),
  });
  if (error) throw toDomainError(error);

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw toDomainError({ code: "unknown" });

  return toAppointment(row as AppointmentRow);
}

// The WhatsApp link that opens a chat with the customer to agree the price, with the message already written.
export function priceOnRequestWhatsappUrl(t: TFunction, input: { business: string; customerName: string; date: string; phone: string | null; service: string; time: string }) {
  return whatsappUrl(input.phone, t("professional.agenda.priceOnRequestMessage", { business: input.business, date: input.date, name: input.customerName, service: input.service, time: input.time }));
}
