import { useTranslation } from "react-i18next";

import type { AppointmentCardProps } from "../../components/domain/AppointmentCard";
import { useLanguage } from "../../i18n/use-language";
import { formatAppointmentLabels } from "./agenda-view";
import { appointmentPriceLabel } from "./price-label";
import type { Appointment } from "./types";

// The customer's cards. Each appointment carries its own business and professional (they can be of different businesses).
export function useAppointmentCards() {
  const { t } = useTranslation();
  const language = useLanguage();

  return (appointment: Appointment): Omit<AppointmentCardProps, "onPress" | "testID"> => ({
    ...formatAppointmentLabels(appointment, language),
    priceLabel: appointmentPriceLabel(t, appointment),
    professionalName: appointment.professionalName ?? t("appointments.fallbackProfessional"),
    serviceName: appointment.serviceNameSnapshot,
    shopName: appointment.business?.name ?? t("appointments.fallbackShop"),
    status: appointment.status,
  });
}
