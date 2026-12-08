import type { TFunction } from "i18next";

import { formatPriceBRL } from "../../components/domain/ServiceCard";
import { scheduleText } from "../payouts/schedule";
import type { ProfessionalCompensation } from "./types";

// One line for the team list and the compensation card.
export function compensationSummary(t: TFunction, compensation: ProfessionalCompensation): string {
  if (compensation.type === "commission") return t("owner.professionals.summaryCommission", { percent: compensation.commissionPercent });

  const amount = formatPriceBRL(compensation.amountCents);
  if (compensation.type === "chair_rental") return t("owner.professionals.summaryChairRental", { amount, frequency: t(`professional.frequency.${compensation.frequency}`) });

  const schedule = scheduleText(t, compensation.config);

  return compensation.commissionPercent > 0
    ? t("owner.professionals.summarySalaryCommission", { amount, percent: compensation.commissionPercent, schedule })
    : t("owner.professionals.summarySalary", { amount, schedule });
}
