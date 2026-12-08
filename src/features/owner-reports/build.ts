import { percentChange } from "../reports/build-report";
import type { DonutItem } from "../reports/build-report";

// grossCents = singleCents + planCents: service revenue of the day (package visits are not revenue, the package counts on its paid date).
export type ShopDay = {
  cancelled: number; completed: number; date: string; grossCents: number; noShow: number; planCents: number; planCompleted: number;
  singleCents: number; singleCompleted: number; upcoming: number;
};
export type ShopProfessional = {
  professionalId: string; professionalShareCents: number; compensationType: "chair_rental" | "commission" | "salary"; completed: number;
  // The part of professionalShareCents that comes from package visits (a package is revenue on its paid date, its visits are paid out when they happen).
  grossCents: number; name: string; packageShareCents: number; rentEstimateCents: number; rentPaidCents: number;
  // Salary paid in the period (a cost on the day it is paid, like rent is income on that day).
  salaryPaidCents: number;
};
export type ShopService = { completed: number; grossCents: number; name: string; serviceId: string };
export type ShopPackage = { customerName: string; id: string; name: string; paidOn: string; priceCents: number };
// Packages count on the day they are paid (not on their appointments): the total paid in the period and what was paid.
export type ShopPackages = { count: number; items: ShopPackage[]; paidCents: number };
export type ShopReport = { professionals: ShopProfessional[]; days: ShopDay[]; services: ShopService[]; packages: ShopPackages };
export type ShopTotals = {
  professionalShareCents: number; cancelled: number; cancellationRate: number | null; completed: number; grossCents: number;
  noShow: number; packagesCents: number; rentEstimateCents: number; rentPaidCents: number; salaryPaidCents: number; shopIncomeCents: number;
  // Revenue by type (grossCents = singleCents + planCents + packagesCents), the sales behind it and the average ticket: every single appointment,
  // plan visit and paid package counts once (package visits never do); null when nothing was sold.
  averageTicketCents: number | null; packageShareCents: number; planCents: number; sales: number; singleCents: number;
};

export function sumShopReport(report: ShopReport): ShopTotals {
  const days = report.days.reduce(
    (sum, d) => ({
      cancelled: sum.cancelled + d.cancelled, completed: sum.completed + d.completed, grossCents: sum.grossCents + d.grossCents, noShow: sum.noShow + d.noShow,
      planCents: sum.planCents + d.planCents, planCompleted: sum.planCompleted + d.planCompleted, singleCents: sum.singleCents + d.singleCents, singleCompleted: sum.singleCompleted + d.singleCompleted,
    }),
    { cancelled: 0, completed: 0, grossCents: 0, noShow: 0, planCents: 0, planCompleted: 0, singleCents: 0, singleCompleted: 0 },
  );
  const professionalShareCents = report.professionals.reduce((sum, b) => sum + b.professionalShareCents, 0);
  const rentEstimateCents = report.professionals.reduce((sum, b) => sum + b.rentEstimateCents, 0);
  const rentPaidCents = report.professionals.reduce((sum, b) => sum + b.rentPaidCents, 0);
  const salaryPaidCents = report.professionals.reduce((sum, b) => sum + b.salaryPaidCents, 0);
  const packageShareCents = report.professionals.reduce((sum, b) => sum + b.packageShareCents, 0);
  const closed = days.completed + days.cancelled + days.noShow;

  const grossCents = days.grossCents + report.packages.paidCents;
  const sales = days.singleCompleted + days.planCompleted + report.packages.count;

  return {
    cancelled: days.cancelled,
    completed: days.completed,
    noShow: days.noShow,
    averageTicketCents: sales === 0 ? null : Math.round(grossCents / sales),
    grossCents,
    packageShareCents,
    planCents: days.planCents,
    sales,
    singleCents: days.singleCents,
    packagesCents: report.packages.paidCents,
    professionalShareCents,
    cancellationRate: closed === 0 ? null : (days.cancelled + days.noShow) / closed,
    rentEstimateCents,
    rentPaidCents,
    salaryPaidCents,
    shopIncomeCents: grossCents - professionalShareCents + rentPaidCents - salaryPaidCents,
  };
}

export type BreakdownRow = { cents: number; change: number | null; key: "packages" | "plan" | "single"; share: number };

// Where the money came from: single services, plans and packages, each with its share of the total and its change against the previous period
// (null when there is no previous period or it had none of that type).
export function breakdown(totals: ShopTotals, previous: ShopTotals | null): BreakdownRow[] {
  const row = (key: BreakdownRow["key"], cents: number, was: number | undefined): BreakdownRow => ({
    cents, change: was === undefined ? null : percentChange(cents, was), key, share: totals.grossCents === 0 ? 0 : cents / totals.grossCents,
  });

  return [
    row("single", totals.singleCents, previous?.singleCents),
    row("plan", totals.planCents, previous?.planCents),
    row("packages", totals.packagesCents, previous?.packagesCents),
  ];
}

export function professionalRows(report: ShopReport) {
  return report.professionals.map((b) => ({ ...b, shopShareCents: b.grossCents - b.professionalShareCents + b.rentPaidCents - b.salaryPaidCents }));
}

export function payoutsPaidByProfessional(payouts: Array<{ amountCents: number; professionalId: string }>) {
  const paid: Record<string, number> = {};

  for (const p of payouts) paid[p.professionalId] = (paid[p.professionalId] ?? 0) + p.amountCents;

  return paid;
}

export function topByValue(items: Array<{ key: string; name: string; value: number }>, max = 4): DonutItem[] {
  const sorted = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const head = sorted.slice(0, max).map((i) => ({ key: i.key, name: i.name, value: i.value }));
  const rest = sorted.slice(max).reduce((sum, i) => sum + i.value, 0);

  return rest > 0 ? [...head, { key: "other", name: "", value: rest }] : head;
}
