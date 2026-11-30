// The package columns of both agenda RPCs (migration 0089): the package an appointment belongs to, if any. A normal appointment has no name
// and no package; `packageCompletedBefore` counts the other completed appointments of the same package.
export type AgendaPackage = { customerPackageId: string | null; packageCompletedBefore: number; packageName: string | null; packagePaid: boolean };

export type PackageRowFields = { customer_package_id?: string | null; package_completed_before?: number | null; package_name?: string | null; package_paid?: boolean | null };

export const toAgendaPackage = (row: PackageRowFields): AgendaPackage => ({
  customerPackageId: row.customer_package_id ?? null,
  packageCompletedBefore: row.package_completed_before ?? 0,
  packageName: row.package_name ?? null,
  packagePaid: Boolean(row.package_paid),
});
