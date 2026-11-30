import type { AgendaPackage } from "../appointments/package-fields";
import type { PackageStatus, SoldPackage } from "./types";

// A professional service the business can book into a package (who does which service).
export type BookingChoice = { professionalId: string; professionalName: string; professionalServiceId: string; serviceId: string; serviceName: string };

// null = every status.
export const STATUS_FILTERS: Array<PackageStatus | null> = [null, "active", "pending", "completed", "ended", "expired"];

// "Agendar próximo" is for active packages with something still open (the database also checks: a pending request takes no further bookings).
export const canBookNext = (sold: Pick<SoldPackage, "remainingTotal" | "status">) => sold.status === "active" && sold.remainingTotal > 0;

// Ending is for packages that are running or waiting for confirmation.
export const canEnd = (sold: Pick<SoldPackage, "status">) => sold.status === "active" || sold.status === "pending";

// The choices whose service still has open units in the package.
export function bookableChoices(sold: Pick<SoldPackage, "items">, choices: BookingChoice[]): BookingChoice[] {
  const open = new Set(sold.items.filter((item) => item.remaining > 0).map((item) => item.serviceId));

  return choices.filter((choice) => open.has(choice.serviceId));
}

// "Pacote pago?" is asked of the owner, once: when the first appointment of a package that is not paid yet is completed.
export const shouldAskPackagePaid = (appointment: AgendaPackage, role: "customer" | "owner" | "professional") =>
  role === "owner" && appointment.customerPackageId !== null && !appointment.packagePaid && appointment.packageCompletedBefore === 0;
