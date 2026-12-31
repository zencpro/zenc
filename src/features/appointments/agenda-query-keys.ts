import type { QueryClient } from "@tanstack/react-query";

export const AGENDA_INVALIDATION_KEYS = [
  ["agenda-dates"],
  ["owner-agenda"],
  ["professional-agenda"],
  ["available-slots"],
  ["professional-slots"],
  ["owner-report"],
  ["professional-report"],
  ["payout-overview"],
  ["payout-history"],
] as const;

export function invalidateAgendaEffects(queryClient: QueryClient, customerId?: string | null) {
  for (const queryKey of AGENDA_INVALIDATION_KEYS) void queryClient.invalidateQueries({ queryKey: [...queryKey] });
  if (customerId) {
    void queryClient.invalidateQueries({ queryKey: ["owner-customer", customerId] });
    void queryClient.invalidateQueries({ queryKey: ["my-client", customerId] });
  }
}
