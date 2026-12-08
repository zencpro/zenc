// "category" only exists when something the professional does is in one (useHasCategoryStep).
export const BOOKING_STEPS = ["professional", "category", "service", "date", "time", "review", "confirm"] as const;
export type BookingStep = (typeof BOOKING_STEPS)[number];

export type BookingIds = { shopId: string; categoryId?: string; professionalId?: string; professionalServiceId?: string; localDate?: string };

export const stepNumber = (step: BookingStep, steps: readonly BookingStep[] = BOOKING_STEPS) => steps.indexOf(step) + 1;

// The route of a step the customer already went through, rebuilt from the choices made so far.
export function stepHref(step: BookingStep, ids: BookingIds) {
  const e = encodeURIComponent;
  const shop = `shopId=${e(ids.shopId)}`;

  if (step === "professional") return `/book/professional?${shop}`;
  if (!ids.professionalId) return null;
  const professional = `${shop}&professionalId=${e(ids.professionalId)}`;
  if (step === "category") return `/book/category?${professional}`;
  // Back goes to a fixed address, not to history, so the chosen category travels with every later step.
  const category = ids.categoryId ? `&categoryId=${e(ids.categoryId)}` : "";
  if (step === "service") return `/book/service?${professional}${category}`;
  if (!ids.professionalServiceId) return null;
  const service = `${professional}&professionalServiceId=${e(ids.professionalServiceId)}${category}`;
  if (step === "date") return `/book/date?${service}`;
  if (step === "time" && ids.localDate) return `/book/time?${service}&localDate=${e(ids.localDate)}`;

  return null;
}
