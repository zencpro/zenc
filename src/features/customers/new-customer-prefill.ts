import type { NewCustomer } from "./NewCustomerForm";

// Holds one search handover in memory so a customer's name, phone or e-mail never appears in the URL.
let pending: NewCustomer | null = null;

export function setNewCustomerPrefill(value: NewCustomer | null) {
  pending = value;
}

export function peekNewCustomerPrefill(): NewCustomer | null {
  return pending;
}

export function clearNewCustomerPrefill(expected?: NewCustomer) {
  if (!expected || pending === expected) pending = null;
}
