import type { BusinessContactInfo } from "../shops/BusinessContact";
export type PackageService = { priceCents: number; quantity: number; serviceId: string; serviceName: string };

// A catalogue package: what the business offers.
export type Package = {
  active: boolean;
  description: string | null;
  id: string;
  items: PackageService[];
  name: string;
  normalCents: number;
  priceCents: number;
  validityDays: number | null;
};

export type PackageStatus = "pending" | "active" | "completed" | "ended" | "expired";

// Progress of one item of a sold package: booked counts scheduled, confirmed and completed appointments; remaining is what is still open.
export type PackageItemProgress = { booked: number; completed: number; itemId: string; quantity: number; remaining: number; serviceId: string; serviceName: string };

// A package sold to (or requested by) a customer. `paidAt` is null for customers (payment is the business's information).
export type SoldPackage = {
  activatedAt: string | null;
  customerId: string;
  customerName: string;
  expiresOn: string | null;
  id: string;
  items: PackageItemProgress[];
  name: string;
  noShowCount: number;
  packageId: string | null;
  paidAt: string | null;
  priceCents: number;
  remainingTotal: number;
  // The business, present where a customer's packages of several businesses are read.
  shopName?: string;
  shopSlug?: string;
  status: PackageStatus;
  totalUnits: number;
};

export type PackageAppointment = {
  id: string;
  priceCents: number;
  professionalId: string;
  professionalName: string;
  serviceId: string;
  serviceName: string;
  startsAt: string;
  status: "scheduled" | "confirmed" | "completed" | "cancelled" | "no_show";
};

export type SoldPackageDetail = SoldPackage & { appointments: PackageAppointment[]; locked?: boolean; refusable?: boolean; shopContact?: BusinessContactInfo; shopTimezone?: string; validityDays: number | null };
