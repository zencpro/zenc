import { effectiveLanguage, htmlLang, parseLanguagePreference, resolveLanguage } from "../../src/i18n/language";

describe("resolveLanguage", () => {
  it.each([
    ["pt", "pt"],
    ["pt-BR", "pt"],
    ["PT", "pt"],
    ["pt_PT", "pt"],
    ["es", "es"],
    ["es-419", "es"],
    ["en", "en"],
    ["en-US", "en"],
    ["fr", "pt"],
    ["fr-FR", "pt"],
    ["de", "pt"],
    ["", "pt"],
    [null, "pt"],
    [undefined, "pt"],
  ])("resolves %p to %p", (code, expected) => {
    expect(resolveLanguage(code)).toBe(expected);
  });
});

describe("language preference", () => {
  it.each([
    ["pt", "pt"], ["es", "es"], ["en", "en"], ["device", "device"],
    ["fr", "device"], ["", "device"], [null, "device"], [undefined, "device"],
  ])("parses %p as %p", (raw, expected) => {
    expect(parseLanguagePreference(raw)).toBe(expected);
  });

  it("follows the device only for the device preference", () => {
    expect(effectiveLanguage("device", "pt-BR")).toBe("pt");
    expect(effectiveLanguage("device", "fr")).toBe("pt");
    expect(effectiveLanguage("device", "en-US")).toBe("en");
    expect(effectiveLanguage("es", "pt-BR")).toBe("es");
  });

  it("a stored choice wins over an unsupported device language", () => {
    expect(effectiveLanguage("en", "fr-FR")).toBe("en");
    expect(effectiveLanguage("es", undefined)).toBe("es");
  });

  it("the page language of a fallback is Brazilian Portuguese", () => {
    expect(htmlLang(resolveLanguage("de-DE"))).toBe("pt-BR");
    expect(htmlLang(resolveLanguage("en-GB"))).toBe("en");
  });
});
