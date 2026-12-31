import type { TFunction } from "i18next";

import i18n from "../../i18n";
import { resolveLanguage } from "../../i18n/language";
import { formatDateNumeric } from "../../lib/i18n/format";
import { whatsappUrl } from "../clients/format";

// The link that reminds the customer of an appointment still to come; null when there is nothing to remind of (past, cancelled, done) or no phone.
export function reminderWhatsappUrl(
  t: TFunction,
  appointment: { customerName: string; customerPhone: string | null; serviceNameSnapshot: string; startsAt: string; status: string },
  local: { localDate: string; localTime: string },
  now = new Date(),
): string | null {
  if ((appointment.status !== "scheduled" && appointment.status !== "confirmed") || new Date(appointment.startsAt) <= now) return null;
  return whatsappUrl(
    appointment.customerPhone,
    t("professional.agenda.remindMessage", {
      date: formatDateNumeric(local.localDate, resolveLanguage(i18n.language)),
      name: appointment.customerName,
      service: appointment.serviceNameSnapshot,
      time: local.localTime,
    }),
  );
}
