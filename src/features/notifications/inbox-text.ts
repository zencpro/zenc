import type { InboxKind } from "./inbox-api";

// Literal template types keep `t()` type-checked against the locale keys. A booking of a price-on-request service that still awaits confirmation has
// its own text ("Novo agendamento a combinar"): the price is agreed on WhatsApp first.
export function inboxText<K extends InboxKind>(kind: K, priceOnRequest = false) {
  if (priceOnRequest && kind === "appointment_awaiting_confirmation") {
    return { bodyKey: "notifications.appointment_awaiting_price.body" as const, titleKey: "notifications.appointment_awaiting_price.title" as const };
  }

  return { bodyKey: `notifications.${kind}.body` as const, titleKey: `notifications.${kind}.title` as const };
}
