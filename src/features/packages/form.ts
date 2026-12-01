import { parseReaisToCents } from "../../lib/money";

export type FormItem = { quantity: number; serviceId: string };

export type PackageFormInput = { description: string; items: FormItem[]; name: string; noValidity: boolean; priceText: string; validityText: string };

export type PackageFormErrors = { description?: "tooLong"; items?: "required"; name?: "required" | "tooLong"; price?: "invalid"; validity?: "invalid" };

export type PackageFormResult = { errors: PackageFormErrors; ok: boolean; priceCents: number | null; validityDays: number | null };

export const MIN_QUANTITY = 1;
export const MAX_QUANTITY = 50;

// The rules of the database (save_package) applied before the call, so the owner sees what is wrong next to the field.
export function validatePackageForm(input: PackageFormInput): PackageFormResult {
  const errors: PackageFormErrors = {};
  const name = input.name.trim();
  const priceCents = parseReaisToCents(input.priceText);
  const days = /^\d+$/.test(input.validityText.trim()) ? Number(input.validityText.trim()) : NaN;
  const validityDays = input.noValidity ? null : Number.isInteger(days) && days >= 1 && days <= 730 ? days : null;

  if (!name) errors.name = "required";
  else if (name.length > 60) errors.name = "tooLong";
  if (input.description.trim().length > 300) errors.description = "tooLong";
  if (input.items.length === 0) errors.items = "required";
  if (priceCents === null) errors.price = "invalid";
  if (!input.noValidity && validityDays === null) errors.validity = "invalid";

  return { errors, ok: Object.keys(errors).length === 0, priceCents, validityDays };
}

export function toggleService(items: FormItem[], serviceId: string): FormItem[] {
  return items.some((item) => item.serviceId === serviceId) ? items.filter((item) => item.serviceId !== serviceId) : [...items, { quantity: MIN_QUANTITY, serviceId }];
}

export function changeQuantity(items: FormItem[], serviceId: string, delta: number): FormItem[] {
  return items.map((item) => (item.serviceId === serviceId ? { ...item, quantity: Math.min(MAX_QUANTITY, Math.max(MIN_QUANTITY, item.quantity + delta)) } : item));
}

// What the chosen services cost on their own: the reference next to the package price ("R$ 230 -> R$ 200").
export function normalTotalCents(items: FormItem[], services: Array<{ id: string; priceCents: number }>): number {
  return items.reduce((sum, item) => sum + (services.find((service) => service.id === item.serviceId)?.priceCents ?? 0) * item.quantity, 0);
}
