import type { StaffBookingStep, StaffBookingView } from "./types";

// Only real interactive steps (no phantom "confirm"). Category lives inside "service" when categories exist.
export function staffBookSteps({ customerKnown, hasProfessional, slotPreset }: { customerKnown: boolean; hasProfessional: boolean; slotPreset: boolean }): StaffBookingStep[] {
  const all: StaffBookingStep[] = ["customer", "service", "professional", "date", "time", "review"];

  return all.filter((step) => !(customerKnown && step === "customer") && !(!hasProfessional && step === "professional") && !(slotPreset && (step === "date" || step === "time")));
}

export const visibleFlow = (steps: readonly StaffBookingStep[], hasCategories: boolean): StaffBookingView[] =>
  hasCategories ? steps.flatMap((key) => (key === "service" ? (["category", key] as const) : [key])) : [...steps];
