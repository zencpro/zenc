// The first part of every address of the panel (the groups (owner) and (professional)). None is an address of the customer's side, so the
// path alone says which side a screen belongs to; tests/unit/work-path.test.ts compares this list with the folders of the app.
const WORK_SEGMENTS = new Set([
  "agenda", "appearance", "appointment-form", "book-type", "clients", "conflict-reschedule", "customer-detail", "customer-form", "customers", "earnings",
  "language", "manage", "monthly-customers", "move-appointment", "my-agenda", "my-professional-agenda", "my-profile", "owner-move-appointment",
  "owner-notifications", "owner-profile", "package-book", "package-detail", "package-form", "package-sell", "packages", "payouts", "professional-book",
  "professional-book-type", "professional-new", "professional-notifications", "professional-package-book", "professional-package-detail",
  "professional-package-sell", "professional-profile", "professional-recurrence-manual", "professionals", "recurrence-conflicts", "recurrence-manual",
  "recurrence-plan-form", "recurrence-plans", "revenue", "schedule", "service-categories", "service-form", "services", "settings", "setup", "shop",
  "shop-link", "shop-profile",
]);

export const isWorkPath = (pathname: string) => WORK_SEGMENTS.has(pathname.split(/[/?#]/)[1] ?? "");
