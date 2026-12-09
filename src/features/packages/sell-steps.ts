export type SellStep = "customer" | "date" | "package" | "professional" | "review" | "service" | "time";

// Every step of a package sale, in order: the two the sale itself asks for, then the booking steps of the first item. The customer step is
// skipped when the customer is already known, and date and time when a free slot was tapped.
export function sellSteps({ fixedCustomer, slotPreset }: { fixedCustomer: boolean; slotPreset: boolean }): SellStep[] {
  return [
    ...(fixedCustomer ? [] : (["customer"] as const)),
    "package",
    "service",
    "professional",
    ...(slotPreset ? [] : (["date", "time"] as const)),
    "review",
  ];
}
