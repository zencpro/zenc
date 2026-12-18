// Brazilian phone numbers are STORED as digits only (DDD + 8 or 9 digits) and shown formatted: (00) 00000-0000 with 11 digits,
// (00) 0000-0000 with 10, progressively while typing. Old stored values like "(11)91234-5678" are read through the same functions.
// What was written before the number is not part of it: the country code (+55) and the long-distance prefix, a "0" (also written "0xx")
// that may carry a two-digit carrier code ("0 21 11 ..."). No area code starts with 0.
function withoutPrefixes(input: string) {
  let digits = input.replace(/\D/g, "");

  if (digits.length > 11 && digits.startsWith("55")) digits = digits.slice(2);
  if (digits.startsWith("0")) {
    digits = digits.slice(1);
    if (digits.length === 12 || digits.length === 13) digits = digits.slice(2);
  }

  return digits;
}

// The same rule as the database's normalize_br_phone (one table of cases tests both): the number as stored, or null when it is not one.
export function normalizeBrPhone(input: string) {
  let digits = withoutPrefixes(input);

  // A mobile written from before the 9th digit.
  if (/^\d{2}[6-9]\d{7}$/.test(digits)) digits = `${digits.slice(0, 2)}9${digits.slice(2)}`;

  return /^[1-9][1-9](9\d{8}|[2-5]\d{7})$/.test(digits) ? digits : null;
}

export function phoneDigits(input: string) {
  return withoutPrefixes(input).slice(0, 11);
}

// What a phone field holds after an edit. A whole number pasted before or after the one already there replaces it, instead of
// becoming a mix cut at 11 digits. A paste with the cursor in the middle is not detected.
export function phoneFromEdit(previous: string, next: string) {
  const added = !previous ? "" : next.startsWith(previous) ? next.slice(previous.length) : next.endsWith(previous) ? next.slice(0, -previous.length) : "";
  const replaces = withoutPrefixes(added).length >= 10 && withoutPrefixes(next).length > 11;

  return phoneDigits(replaces ? added : next);
}

export function formatPhone(input: string) {
  const digits = phoneDigits(input);

  if (digits.length <= 2) return digits ? `(${digits}` : "";

  const area = digits.slice(0, 2);
  const rest = digits.slice(2);
  const split = digits.length === 11 ? 5 : 4;

  return rest.length <= split ? `(${area}) ${rest}` : `(${area}) ${rest.slice(0, split)}-${rest.slice(split)}`;
}
