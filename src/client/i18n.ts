import { createInstance } from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import type { Color, Kind, LocalizedMessage } from "../shared/types";
import { locales, resources, type Locale } from "./locales";

export type { Locale } from "./locales";
export type LanguagePreference = "auto" | Locale;
export const LANGUAGE_STORAGE_KEY = "uno-language";

/** Region and script variants share the first release's three translations. */
export function normalizeLocale(language: string): Locale | undefined {
  const base = language.trim().toLowerCase().split(/[-_]/)[0];
  if (base === "zh") return "zh-CN";
  if (base === "en" || base === "ja") return base;
  return undefined;
}

/** Preserve browser preference order; an unsupported first entry isn't final. */
export function resolveLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const locale = normalizeLocale(language);
    if (locale) return locale;
  }
  return "en";
}

function savedPreference(): LanguagePreference {
  try {
    return (
      normalizeLocale(localStorage.getItem(LANGUAGE_STORAGE_KEY) ?? "") ??
      "auto"
    );
  } catch {
    return "auto";
  }
}

let preference = savedPreference();
const detector = new LanguageDetector();
const i18n = createInstance();
// Bundled resources make initialization synchronous, avoiding a wrong-language
// first render. Automatic detection is never persisted as a manual preference.
void i18n.use(detector).init({
  resources,
  // The detector probes storage by writing. A readable saved choice must still
  // win when writes are denied (for example, after storage reaches its quota).
  lng: preference === "auto" ? undefined : preference,
  supportedLngs: [...locales],
  fallbackLng: "en",
  load: "currentOnly",
  initAsync: false,
  keySeparator: false,
  interpolation: { escapeValue: false },
  detection: {
    order: ["localStorage", "navigator"],
    lookupLocalStorage: LANGUAGE_STORAGE_KEY,
    caches: [],
    convertDetectedLanguage: (language) =>
      normalizeLocale(language) ?? language,
  },
});

export function getLocale(): Locale {
  return (
    normalizeLocale(i18n.resolvedLanguage ?? i18n.language ?? "en") ?? "en"
  );
}

export function getLanguagePreference(): LanguagePreference {
  return preference;
}

function updateDocumentLanguage() {
  if (typeof document !== "undefined")
    document.documentElement.lang = getLocale();
}
updateDocumentLanguage();

export async function setLanguagePreference(
  next: LanguagePreference,
): Promise<void> {
  preference = next;
  try {
    if (next === "auto") localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    else localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  } catch {
    // Restricted storage still permits switching for this page session.
  }
  const detected = next === "auto" ? detector.detect(["navigator"]) : [next];
  const locale = resolveLocale(
    typeof detected === "string" ? [detected] : (detected ?? []),
  );
  await i18n.changeLanguage(locale);
  updateDocumentLanguage();
}

/** Plain text. Callers inserting HTML must escape the complete translated text. */
export function t(
  key: string,
  params?: Record<string, string | number>,
): string {
  return i18n.t(key, { ...params, defaultValue: key });
}

export function colorName(color: Color | null): string {
  return t(`cards.color.${color ?? "wild"}`);
}

export function kindName(kind: Kind): string {
  return t(`cards.kind.${kind}`);
}

export function translateMessage(
  message?: LocalizedMessage,
  fallback = "",
): string {
  return message && i18n.exists(message.key, message.params)
    ? t(message.key, message.params)
    : fallback;
}
