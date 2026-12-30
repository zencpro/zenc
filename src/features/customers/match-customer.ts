import { normalizeText } from "../../lib/text/normalize";
import { normalizeBrPhone } from "../account/phone";

export type SearchableCustomer = {
  email: string | null;
  fullName: string;
  phone: string | null;
};

// Every typed word is somewhere in the name; a one-letter word must start one of its words.
function matchesName(fullName: string, term: string): boolean {
  const words = normalizeText(term);
  const name = ` ${normalizeText(fullName)}`;

  return words !== "" && words.split(" ").every((word) => name.includes(word.length === 1 ? ` ${word}` : word));
}

// Mirrors the name, e-mail and phone conditions of supabase/migrations/0122_people_search.sql.
export function matchesCustomerQuery(customer: SearchableCustomer, term: string): boolean {
  const raw = term.trim();
  if (raw === "") return true;

  if (matchesName(customer.fullName, raw)) return true;
  if ((customer.email ?? "").toLowerCase().includes(raw.toLowerCase())) return true;

  if (/[\p{L}@]/u.test(raw)) return false;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 3) return false;

  const phone = customer.phone ?? "";
  if (phone.includes(digits)) return true;

  const whole = normalizeBrPhone(digits);
  return whole !== null && normalizeBrPhone(phone) === whole;
}
