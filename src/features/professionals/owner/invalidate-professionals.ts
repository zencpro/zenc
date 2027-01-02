import type { QueryClient } from "@tanstack/react-query";

const PROFESSIONAL_EFFECT_KEYS = [
  "owner-professionals",
  "my-work-place",
  "public-professionals",
  "public-service-offerings",
  "customer-booking-choices",
] as const;

export function invalidateProfessionalsEffects(queryClient: QueryClient) {
  for (const key of PROFESSIONAL_EFFECT_KEYS) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}
