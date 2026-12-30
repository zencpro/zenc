import type { TFunction } from "i18next";

import { whatsappUrl } from "../clients/format";

export function reminderWhatsappUrl(
  t: TFunction,
  appointment: { customerName: string; customerPhone: string | null; serviceNameSnapshot: string; startsAt: string },
  local: { localDate: string; localTime: string },
  now = new Date(),
): string | null {
  if (new Date(appointment.startsAt) <= now) return null;
  return whatsappUrl(
    appointment.customerPhone,
    t("professional.agenda.remindMessage", {
      date: local.localDate,
      name: appointment.customerName,
      service: appointment.serviceNameSnapshot,
      time: local.localTime,
    }),
  );
}
