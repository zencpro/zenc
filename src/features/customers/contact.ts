import { normalizeBrPhone, phoneDigits } from "../account/phone";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// A whole phone or e-mail in what was typed (the only things looked up across businesses), or null. A mobile still being typed is not whole,
// even though ten digits would pass as a mobile from before the 9th digit.
export function fullContact(term: string) {
  const value = term.trim();

  if (EMAIL.test(value)) return value.toLowerCase();
  if (!value || /[^\d\s()+-]/.test(value)) return null;

  const digits = phoneDigits(value);

  return digits.length === 11 || /^\d{2}[2-5]\d{7}$/.test(digits) ? normalizeBrPhone(digits) : null;
}

// What "Novo cliente" starts with, from what was typed in the search.
export function prefillFrom(term: string) {
  const value = term.trim();

  if (value.includes("@")) return { email: value, name: "", phone: "" };
  if (value && !/[^\d\s()+-]/.test(value)) return { email: "", name: "", phone: phoneDigits(value) };

  return { email: "", name: value, phone: "" };
}
