import { en } from "../../src/i18n/locales/en";
import { es } from "../../src/i18n/locales/es";
import { pt } from "../../src/i18n/locales/pt";
import { toDomainError } from "../../src/lib/errors/domain-errors";

function flatten(value: unknown, prefix = ""): Record<string, string> {
  return Object.entries(value as Record<string, unknown>).reduce<Record<string, string>>((acc, [key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof child === "string" ? { ...acc, [path]: child } : { ...acc, ...flatten(child, path) };
  }, {});
}

const placeholders = (text: string) => (text.match(/\{\{\s*\w+\s*\}\}/g) ?? []).map((p) => p.replace(/\s/g, "")).sort();

describe.each([
  ["pt", pt],
  ["es", es],
])("%s resources", (_name, resource) => {
  const base = flatten(en);
  const other = flatten(resource);

  it("has exactly the same keys as en", () => {
    expect(Object.keys(other).sort()).toEqual(Object.keys(base).sort());
  });

  it("has no empty strings", () => {
    expect(Object.entries(other).filter(([, text]) => text.trim() === "")).toEqual([]);
  });

  it("keeps the same {{placeholders}} as en for every key", () => {
    const mismatched = Object.keys(base).filter((key) => JSON.stringify(placeholders(base[key])) !== JSON.stringify(placeholders(other[key] ?? "")));

    expect(mismatched).toEqual([]);
  });
});

describe("en resources", () => {
  it("has no empty strings", () => {
    expect(Object.entries(flatten(en)).filter(([, text]) => text.trim() === "")).toEqual([]);
  });

});

describe("review text fixes", () => {
  it("keeps updated wording across locales and domain error fallback", () => {
    expect(es.owner.recurring.active).toBe("Activo");
    expect(es.owner.recurring.inactive).toBe("Inactivo");
    expect(es.professional.agenda.pendingHint).toContain("ausencia");
    expect(pt.examples.packageDescription).toBe("Dia da noiva: penteado e maquiagem");
    expect(en.examples.packageDescription).toBe("Wedding day: hair and makeup");
    expect(es.examples.packageDescription).toBe("Día de la novia: peinado y maquillaje");
    expect(en.examples.bio).toBe("Personalised care since 2015");
    expect(pt.links.lockedBody).toBe("Marcado pelo estabelecimento. Para mudar, fale com ele.");
    expect(pt.profile.loadError).toBe(pt.professional.profile.loadError);
    expect(en.profile.loadError).toBe(en.professional.profile.loadError);
    expect(es.profile.loadError).toBe(es.professional.profile.loadError);
    expect(toDomainError({ code: "P0029" }).message).toBe("Only the business owner can see this report.");
  });
});
