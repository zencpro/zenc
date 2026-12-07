import { getLocales } from "expo-localization";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import { createKeyValueStorage } from "../lib/key-value-storage";
import { effectiveLanguage, htmlLang, parseLanguagePreference, resolveLanguage } from "./language";
import type { Language, LanguagePreference } from "./language";
import { en } from "./locales/en";
import { es } from "./locales/es";
import { pt } from "./locales/pt";

function deviceLanguage(): Language {
  return resolveLanguage(getLocales()[0]?.languageCode);
}

void i18n.use(initReactI18next).init({
  fallbackLng: "pt",
  initAsync: false,
  interpolation: { escapeValue: false },
  lng: deviceLanguage(),
  resources: { en: { translation: en }, es: { translation: es }, pt: { translation: pt } },
});

// Web only (there is no document on native or in the static export's Node render): the page's own language follows the app's, at load
// and on every change (device language, stored preference, Settings choice, app foreground). Screen readers, hyphenation and the
// browser's "translate this page" read it.
function applyHtmlLang(language: string) {
  if (typeof document !== "undefined") document.documentElement.lang = htmlLang(resolveLanguage(language));
}

i18n.on("languageChanged", applyHtmlLang);
applyHtmlLang(i18n.language);

export function getCurrentLanguage(): Language {
  return resolveLanguage(i18n.language);
}

const PREFERENCE_KEY = "zenc.language";
const storage = createKeyValueStorage();
let preference: LanguagePreference = "device";

function targetLanguage() {
  return effectiveLanguage(preference, getLocales()[0]?.languageCode);
}

export function getLanguagePreference() {
  return preference;
}

export async function syncLanguage() {
  const next = targetLanguage();

  if (next !== i18n.language) {
    await i18n.changeLanguage(next);
  }
}

export async function loadLanguagePreference() {
  try {
    preference = parseLanguagePreference(await storage.getItem(PREFERENCE_KEY));
  } catch {
    // Unreadable storage: keep the current preference (the device language on a fresh start).
  }

  await syncLanguage();
}

export async function setLanguagePreference(next: LanguagePreference) {
  preference = next;
  await storage.setItem(PREFERENCE_KEY, next).catch(() => undefined); // ponytail: applies for this session only if storage fails
  await syncLanguage();
}

export default i18n;
