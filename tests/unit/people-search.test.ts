import { normalizeText } from "../../src/lib/text/normalize";
import { normalizeText as hubNormalizeText } from "../../src/features/hub/search";
import { matchesCustomerQuery } from "../../src/features/customers/match-customer";

type Case = {
  email: string | null;
  expected: boolean;
  fullName: string;
  label: string;
  phone: string | null;
  term: string;
};

// Shared table of cases — mirrored verbatim in supabase/tests/111_people_search.sql.
export const PEOPLE_SEARCH_CASES: Case[] = [
  { term: "", fullName: "José Filho", email: null, phone: "81911104002", expected: true, label: "empty term matches" },
  { term: "   ", fullName: "José Filho", email: null, phone: "81911104002", expected: true, label: "spaces-only term matches" },
  { term: "jose filho", fullName: "Filho José", email: null, phone: null, expected: true, label: "ignores accents and word order" },
  { term: "JOSÉ", fullName: "jose silva", email: null, phone: null, expected: true, label: "ignores case and accents both ways" },
  { term: "jose maria", fullName: "José Filho", email: null, phone: null, expected: false, label: "every typed word must match" },
  { term: "ana", fullName: "Mariana", email: null, phone: null, expected: true, label: "multi-letter substring matches inside word" },
  { term: "ana s", fullName: "Ana Souza", email: null, phone: null, expected: true, label: "one-letter word matches start of second word" },
  { term: "ana s", fullName: "Mariana Silva", email: null, phone: null, expected: true, label: "one-letter word matches start of surname" },
  { term: "ana o", fullName: "Mariana Souza", email: null, phone: null, expected: false, label: "one-letter word must start a word of the name" },
  { term: "ana s", fullName: "Ana Santana", email: null, phone: null, expected: true, label: "one-letter word matches second word even if it contains first token" },
  { term: "s ana", fullName: "Ana Souza", email: null, phone: null, expected: true, label: "reversed one-letter word matches" },
  { term: "s", fullName: "Ana Souza", email: null, phone: null, expected: true, label: "single one-letter query matches start of later word" },
  { term: "s", fullName: "Susana", email: null, phone: null, expected: true, label: "single one-letter query matches start of first word" },
  { term: "s", fullName: "Josy", email: null, phone: null, expected: false, label: "single one-letter query does not match middle of word" },
  { term: "mario", fullName: "Maria", email: null, phone: null, expected: false, label: "no typo tolerance" },
  { term: "jean-luc", fullName: "Jean-Luc", email: null, phone: null, expected: true, label: "hyphenated term matches hyphenated name" },
  { term: "jean luc", fullName: "Jean-Luc", email: null, phone: null, expected: true, label: "spaced term matches hyphenated name" },
  { term: "luc jean", fullName: "Jean-Luc", email: null, phone: null, expected: true, label: "reversed words match hyphenated name" },
  { term: "d'angelo", fullName: "D'Angelo", email: null, phone: null, expected: true, label: "apostrophe term matches apostrophe name" },
  { term: "d angelo", fullName: "D'Angelo", email: null, phone: null, expected: true, label: "spaced term matches apostrophe name" },
  { term: "joao 2", fullName: "João 2", email: null, phone: null, expected: true, label: "digits kept in name tokens" },
  { term: "2 joao", fullName: "João 2", email: null, phone: null, expected: true, label: "reversed digits in name" },
  { term: "maria99@x.com", fullName: "Ana Souza", email: null, phone: "11999990000", expected: false, label: "letter/@ guard stops matching phone digits in email" },
  { term: "joao 99", fullName: "Ana Souza", email: null, phone: "11999990000", expected: false, label: "letter guard stops matching phone digits in mixed term" },
  { term: "ana.silva-2", fullName: "Ana Souza", email: "ana.silva-2@x.com", phone: null, expected: true, label: "email with dots and hyphens is not split" },
  { term: "ana.silva-2@x.com", fullName: "Ana Souza", email: "ana.silva-2@x.com", phone: null, expected: true, label: "full email matches" },
  { term: "@x.com", fullName: "Ana Souza", email: "ana.silva-2@x.com", phone: null, expected: true, label: "email domain matches" },
  { term: "(81) 91110-4002", fullName: "Ana Souza", email: null, phone: "81911104002", expected: true, label: "masked phone matches unmasked stored phone" },
  { term: "+55 81 91110-4002", fullName: "Ana Souza", email: null, phone: "81911104002", expected: true, label: "+55 phone matches stored phone" },
  { term: "8181104002", fullName: "Ana Souza", email: null, phone: "81981104002", expected: true, label: "old 10-digit mobile matches 11-digit stored mobile" },
  { term: "04002", fullName: "Ana Souza", email: null, phone: "81911104002", expected: true, label: "partial phone digits match" },
  { term: "12", fullName: "Ana Souza", email: null, phone: "81912120000", expected: false, label: "fewer than 3 digits does not match phone" },
  { term: "%", fullName: "Ana Souza", email: null, phone: null, expected: false, label: "percent wildcard is literal" },
  { term: "_", fullName: "Ana Souza", email: null, phone: null, expected: false, label: "underscore wildcard is literal" },
  { term: "\\", fullName: "Ana Souza", email: null, phone: null, expected: false, label: "backslash wildcard is literal" },
  { term: "de", fullName: "Ana De Luca", email: null, phone: null, expected: true, label: "linking word de is not stripped" },
  { term: "dona", fullName: "Dona Neide", email: null, phone: null, expected: true, label: "title dona is not stripped" },
];

describe("shared text normalization", () => {
  it("normalizes accents, case, and punctuation and is re-exported from hub/search", () => {
    expect(normalizeText("  Salão de Beleza!! — São Paulo  ")).toBe("salao de beleza sao paulo");
    expect(hubNormalizeText).toBe(normalizeText);
  });
});

describe("matchesCustomerQuery", () => {
  it.each(PEOPLE_SEARCH_CASES)("$label ($term vs $fullName)", ({ email, expected, fullName, phone, term }) => {
    expect(matchesCustomerQuery({ email, fullName, phone }, term)).toBe(expected);
  });
});
