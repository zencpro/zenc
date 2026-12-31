type Role = "professional" | "customer" | "owner";

const AGENDA: Record<Role, string> = { customer: "/appointments", owner: "/agenda", professional: "/my-agenda" };
const REQUESTS: Record<Role, string> = { customer: "/me/recurrence", owner: "/monthly-customers", professional: "/my-profile/recurrence" };
const PAYOUTS: Record<Role, string> = { customer: "/appointments", owner: "/payouts", professional: "/my-profile/compensation" };
const PERSONAL_RECURRENCE = new Set(["recurrence.accepted", "recurrence.rejected", "recurrence.cancel_accepted", "recurrence.cancel_declined"]);

// Audience is decided by eventType; role only separates owner vs professional screens inside work events.
export function notificationPath(eventType: string, role?: string | null): string {
  if (eventType.startsWith("appointment.") || eventType.startsWith("package.")) return "/appointments";
  if (PERSONAL_RECURRENCE.has(eventType)) return "/me/recurrence";
  const key: Role = role === "owner" || role === "professional" ? role : "customer";

  if (eventType.startsWith("team.")) return "/professionals";
  if (eventType.startsWith("payout.")) return PAYOUTS[key];
  if (eventType === "recurrence.conflict") return "/recurrence-conflicts";

  return eventType.startsWith("recurrence.") ? REQUESTS[key] : AGENDA[key];
}
