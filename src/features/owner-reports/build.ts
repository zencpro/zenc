import type { DonutItem } from "../reports/build-report";

// grossCents = singleCents + planCents: service revenue of the day (package visits are not revenue, the package counts on its paid date).
export type ShopDay = {
  cancelled: number; completed: number; date: string; grossCents: number; noShow: number; planCents: number; planCompleted: number;
  singleCents: number; singleCompleted: number; upcoming: number;
};
export type ShopProfessional = {
  professionalId: string; professionalShareCents: number; compensationType: "chair_rental" | "commission"; completed: number;
  grossCents: number; name: string; rentEstimateCents: number; rentPaidCents: number;
};
export type ShopService = { completed: number; grossCents: number; name: string; serviceId: string };
export type ShopPackage = { customerName: string; id: string; name: string; paidOn: string; priceCents: number };
// Packages count on the day they are paid (not on their appointments): the total paid in the period and what was paid.
export type ShopPackages = { count: number; items: ShopPackage[]; paidCents: number };
export type ShopReport = { professionals: ShopProfessional[]; days: ShopDay[]; services: ShopService[]; packages: ShopPackages };
export type ShopTotals = {
  professionalShareCents: number; cancelled: number; cancellationRate: number | null; completed: number; grossCents: number;
  noShow: number; packagesCents: number; rentEstimateCents: number; rentPaidCents: number; shopIncomeCents: number;
};

export function sumShopReport(report: ShopReport): ShopTotals {
  const days = report.days.reduce(
    (sum, d) => ({ cancelled: sum.cancelled + d.cancelled, completed: sum.completed + d.completed, grossCents: sum.grossCents + d.grossCents, noShow: sum.noShow + d.noShow }),
    { cancelled: 0, completed: 0, grossCents: 0, noShow: 0 },
  );
  const professionalShareCents = report.professionals.reduce((sum, b) => sum + b.professionalShareCents, 0);
  const rentEstimateCents = report.professionals.reduce((sum, b) => sum + b.rentEstimateCents, 0);
  const rentPaidCents = report.professionals.reduce((sum, b) => sum + b.rentPaidCents, 0);
  const closed = days.completed + days.cancelled + days.noShow;

  const grossCents = days.grossCents + report.packages.paidCents;

  return {
    ...days,
    grossCents,
    packagesCents: report.packages.paidCents,
    professionalShareCents,
    cancellationRate: closed === 0 ? null : (days.cancelled + days.noShow) / closed,
    rentEstimateCents,
    rentPaidCents,
    shopIncomeCents: grossCents - professionalShareCents + rentPaidCents,
  };
}

export function professionalRows(report: ShopReport) {
  return report.professionals.map((b) => ({ ...b, shopShareCents: b.grossCents - b.professionalShareCents + b.rentPaidCents }));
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
