export type BookStep = "customer" | "date" | "review" | "service" | "time";

// The professional books on their own calendar: no professional step. A tapped free slot fixes date and time; the client screen fixes the customer.
export function bookSteps({ customerKnown, slotPreset }: { customerKnown: boolean; slotPreset: boolean }): BookStep[] {
  const all: BookStep[] = ["customer", "service", "date", "time", "review"];

  return all.filter((step) => !(customerKnown && step === "customer") && !(slotPreset && (step === "date" || step === "time")));
}
