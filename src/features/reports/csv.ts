import { sumShopReport } from "../owner-reports/build";
import type { ShopReport } from "../owner-reports/build";
import type { ProfessionalReport } from "./build-report";

export type CsvLabels = {
  professional: string; professionalShare: string; cancelled: string; completed: string; date: string; earnings: string; noShow: string;
  rentEstimate: string; rentPaid: string; salary: string; salaryPaid: string; revenue: string; service: string; upcoming: string;
  customer: string; package: string; paidOn: string;
  averageTicket: string; packages: string; plans: string; single: string; total: string;
};

type Cell = number | string;

// ';' delimiter, decimal comma and a BOM: what Brazilian Excel/Sheets locales open without the import wizard.
const BOM = "﻿";

const escapeCell = (cell: Cell) => {
  // A leading =, +, - or @ would run as a formula in a spreadsheet: a text cell (e.g. a service name) must not.
  const text = typeof cell === "string" && /^[=+\-@]/.test(cell) ? `'${cell}` : String(cell);

  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function toCsv(rows: Cell[][]) {
  return BOM + rows.map((row) => row.map(escapeCell).join(";")).join("\r\n");
}

const reais = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

export function ownerReportCsv(report: ShopReport, l: CsvLabels) {
  const totals = sumShopReport(report);
  // The salary column exists only when someone has one, so every other business keeps the same file.
  const hasSalary = report.professionals.some((b) => b.compensationType === "salary" || b.salaryPaidCents > 0);

  return toCsv([
    [l.single, reais(totals.singleCents)],
    [l.plans, reais(totals.planCents)],
    [l.packages, reais(totals.packagesCents)],
    [l.total, reais(totals.grossCents)],
    [l.averageTicket, totals.averageTicketCents === null ? "" : reais(totals.averageTicketCents)],
    [],
    [l.date, l.completed, l.cancelled, l.noShow, l.upcoming, l.revenue],
    ...report.days.map((d) => [d.date, d.completed, d.cancelled, d.noShow, d.upcoming, reais(d.grossCents)]),
    [],
    [l.professional, l.completed, l.revenue, l.professionalShare, l.rentEstimate, l.rentPaid, ...(hasSalary ? [l.salaryPaid] : [])],
    ...report.professionals.map((b) => [b.name, b.completed, reais(b.grossCents), reais(b.professionalShareCents), reais(b.rentEstimateCents), reais(b.rentPaidCents), ...(hasSalary ? [reais(b.salaryPaidCents)] : [])]),
    [],
    [l.service, l.completed, l.revenue],
    ...report.services.map((s) => [s.name, s.completed, reais(s.grossCents)]),
    ...(report.packages.items.length === 0
      ? []
      : [[], [l.package, l.customer, l.paidOn, l.revenue], ...report.packages.items.map((i) => [i.name, i.customerName, i.paidOn, reais(i.priceCents)])]),
  ]);
}

export function professionalReportCsv(report: ProfessionalReport, l: CsvLabels) {
  return toCsv([
    [l.date, l.completed, l.cancelled, l.noShow, l.upcoming, l.earnings],
    ...report.days.map((d) => [d.date, d.completed, d.cancelled, d.noShow, d.upcoming, reais(d.earningsCents)]),
    [],
    ...(report.salaryCents > 0 ? [[l.salary, reais(report.salaryCents)], []] : []),
    [l.service, l.completed],
    ...report.services.map((s) => [s.name, s.completed]),
  ]);
}
