import enMessages from "../locales/en.json";
import zhCNMessages from "../locales/zh-CN.json";
import zhTWMessages from "../locales/zh-TW.json";
import viMessages from "../locales/vi.json";
import jaMessages from "../locales/ja.json";
import koMessages from "../locales/ko.json";
import frMessages from "../locales/fr.json";
import deMessages from "../locales/de.json";
import esMessages from "../locales/es.json";

export const SUPPORTED_LOCALES = [
  "en",
  "zh-CN",
  "zh-TW",
  "vi",
  "ja",
  "ko",
  "fr",
  "de",
  "es",
] as const;

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number];
export type LanguagePreference = "auto" | LocaleCode;

export const DEFAULT_LANGUAGE_PREFERENCE: LanguagePreference = "auto";
export const FALLBACK_LOCALE: LocaleCode = "en";

export interface LanguageOptionMeta {
  code: LocaleCode;
  nativeLabel: string;
  englishLabel: string;
}

export const LANGUAGE_OPTIONS: readonly LanguageOptionMeta[] = [
  { code: "en", nativeLabel: "English", englishLabel: "English" },
  { code: "zh-CN", nativeLabel: "简体中文", englishLabel: "Simplified Chinese" },
  { code: "zh-TW", nativeLabel: "繁體中文", englishLabel: "Traditional Chinese" },
  { code: "vi", nativeLabel: "Tiếng Việt", englishLabel: "Vietnamese" },
  { code: "ja", nativeLabel: "日本語", englishLabel: "Japanese" },
  { code: "ko", nativeLabel: "한국어", englishLabel: "Korean" },
  { code: "fr", nativeLabel: "Français", englishLabel: "French" },
  { code: "de", nativeLabel: "Deutsch", englishLabel: "German" },
  { code: "es", nativeLabel: "Español", englishLabel: "Spanish" },
] as const;

export type TranslationKey = keyof typeof enMessages;
export type TranslationParams = Record<string, string | number>;
export type Translator = (
  key: TranslationKey,
  params?: TranslationParams,
) => string;

export const LOCALE_MESSAGES: Record<LocaleCode, Record<string, string>> = {
  en: enMessages,
  "zh-CN": zhCNMessages,
  "zh-TW": zhTWMessages,
  vi: viMessages,
  ja: jaMessages,
  ko: koMessages,
  fr: frMessages,
  de: deMessages,
  es: esMessages,
};

const NORMALIZED_LOCALE_MAP: Record<string, LocaleCode> = {
  en: "en",
  "zh-cn": "zh-CN",
  "zh-tw": "zh-TW",
  vi: "vi",
  ja: "ja",
  ko: "ko",
  fr: "fr",
  de: "de",
  es: "es",
};

export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  if (typeof value !== "string") return DEFAULT_LANGUAGE_PREFERENCE;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed === "auto") return "auto";
  return NORMALIZED_LOCALE_MAP[trimmed] ?? DEFAULT_LANGUAGE_PREFERENCE;
}

export function matchLocaleTag(tag: string): LocaleCode | null {
  const normalized = tag.trim().toLowerCase().replace(/_/g, "-");
  if (!normalized) return null;
  const parts = normalized.split("-").filter(Boolean);
  const primary = parts[0];
  if (!primary) return null;

  if (primary === "zh") {
    const isTraditional = parts.some(
      (part) =>
        part === "hant" || part === "tw" || part === "hk" || part === "mo",
    );
    return isTraditional ? "zh-TW" : "zh-CN";
  }

  switch (primary) {
    case "en":
      return "en";
    case "vi":
      return "vi";
    case "ja":
      return "ja";
    case "ko":
      return "ko";
    case "fr":
      return "fr";
    case "de":
      return "de";
    case "es":
      return "es";
    default:
      return null;
  }
}

export function getSystemLocales(): string[] {
  if (typeof navigator === "undefined") return [];
  const list: string[] = [];
  if (Array.isArray(navigator.languages)) {
    for (const lang of navigator.languages) {
      if (typeof lang === "string" && lang.trim()) {
        list.push(lang);
      }
    }
  }
  if (typeof navigator.language === "string" && navigator.language.trim()) {
    if (!list.includes(navigator.language)) {
      list.push(navigator.language);
    }
  }
  return list;
}

export function resolveLocale(
  preference: LanguagePreference,
  systemLocales?: readonly string[],
): LocaleCode {
  if (preference !== "auto") {
    return preference;
  }
  const candidates = systemLocales ?? getSystemLocales();
  for (const tag of candidates) {
    const matched = matchLocaleTag(tag);
    if (matched) return matched;
  }
  return FALLBACK_LOCALE;
}

export function getLocaleNativeName(locale: LocaleCode): string {
  return (
    LANGUAGE_OPTIONS.find((item) => item.code === locale)?.nativeLabel ?? locale
  );
}

export function interpolate(
  template: string,
  params?: TranslationParams,
): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      return String(params[key]);
    }
    return match;
  });
}

export function extractPlaceholders(template: string): string[] {
  const found = new Set<string>();
  const re = /\{([a-zA-Z0-9_]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(template)) !== null) {
    found.add(match[1]);
  }
  return Array.from(found).sort();
}

export function createTranslator(locale: LocaleCode): Translator {
  const catalog = LOCALE_MESSAGES[locale] ?? LOCALE_MESSAGES[FALLBACK_LOCALE];
  const fallback = LOCALE_MESSAGES[FALLBACK_LOCALE];
  return (key, params) => {
    const raw = catalog[key] || fallback[key] || key;
    return interpolate(raw, params);
  };
}
