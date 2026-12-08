import { useTranslation } from "react-i18next";

import type { CsvLabels } from "./csv";

export function useCsvLabels(): CsvLabels {
  const { t } = useTranslation();

  return {
    professional: t("csv.professional"), professionalShare: t("csv.professionalShare"), cancelled: t("csv.cancelled"), completed: t("csv.completed"), date: t("csv.date"),
    earnings: t("csv.earnings"), noShow: t("csv.noShow"), rentEstimate: t("csv.rentEstimate"), rentPaid: t("csv.rentPaid"), salary: t("csv.salary"), salaryPaid: t("csv.salaryPaid"),
    customer: t("csv.customer"), package: t("csv.package"), paidOn: t("csv.paidOn"),
    averageTicket: t("csv.averageTicket"), packages: t("csv.packages"), plans: t("csv.plans"), single: t("csv.single"), total: t("csv.total"),
    revenue: t("csv.revenue"), service: t("csv.service"), upcoming: t("csv.upcoming"),
  };
}
