# Pasting a phone number (block F)

Date: 2026-12-08. Status: decisions approved by the user.

## Problem

`phoneDigits` (`src/features/account/phone.ts`) drops non-digits and a leading 55. Pasting from contacts with a long-distance prefix goes wrong: "011 91234-5678" becomes "(01) 19123-4567". Pasting into a field that already has digits glues both numbers and cuts at 11.

## Rules

1. Stored value: digits only, DDD + 8 or 9 digits (unchanged).
2. Dropped before the number: the country code 55 (only when more than 11 digits, as today), the trunk "0" (also written "0xx"), and a two-digit carrier code after it ("0 21 11 ..."), recognised when 12 or 13 digits remain after the 0. No DDD starts with 0, so a leading 0 is never part of the number; typed by hand it is simply not accepted.
3. Spaces, parentheses, dashes, dots and WhatsApp's invisible marks are non-digits, already dropped.
4. Pasting a whole number (10 digits or more) before or after what is in the field replaces it. A shorter paste still completes what was typed (typing the DDD, then pasting "91234-5678"). Typing is unchanged.
5. Every phone field uses `PhoneInput` (checked: signup, customer account, owner customer form, new customer in booking, business phone and WhatsApp).

## Not covered

- Pasting with the cursor in the middle of a number: handled as today.
- "00 55 ..." (international prefix written out): not asked for.
