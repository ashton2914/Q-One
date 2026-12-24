import { describe, expect, it } from "vitest";
import {
  DEFAULT_LANGUAGE_PREFERENCE,
  FALLBACK_LOCALE,
  LANGUAGE_OPTIONS,
  SUPPORTED_LOCALES,
  createTranslator,
  extractPlaceholders,
  getLocaleNativeName,
  interpolate,
  matchLocaleTag,
  normalizeLanguagePreference,
  resolveLocale,
} from "../i18n";

describe("i18n core", () => {
  it("defaults to auto preference and english fallback", () => {
    expect(DEFAULT_LANGUAGE_PREFERENCE).toBe("auto");
    expect(FALLBACK_LOCALE).toBe("en");
    expect(LANGUAGE_OPTIONS.map((o) => o.code)).toEqual([...SUPPORTED_LOCALES]);
  });

  it("normalizes language preferences safely", () => {
    expect(normalizeLanguagePreference("auto")).toBe("auto");
    expect(normalizeLanguagePreference("AUTO")).toBe("auto");
    expect(normalizeLanguagePreference("zh-cn")).toBe("zh-CN");
    expect(normalizeLanguagePreference("zh-TW")).toBe("zh-TW");
    expect(normalizeLanguagePreference("vi")).toBe("vi");
    expect(normalizeLanguagePreference("ja")).toBe("ja");
    expect(normalizeLanguagePreference("ko")).toBe("ko");
    expect(normalizeLanguagePreference("fr")).toBe("fr");
    expect(normalizeLanguagePreference("de")).toBe("de");
    expect(normalizeLanguagePreference("es")).toBe("es");
    expect(normalizeLanguagePreference("en")).toBe("en");
    expect(normalizeLanguagePreference("pt-BR")).toBe("auto");
    expect(normalizeLanguagePreference(null)).toBe("auto");
    expect(normalizeLanguagePreference(123)).toBe("auto");
  });

  it("matches BCP-47 locale tags including Chinese script/region variants", () => {
    expect(matchLocaleTag("zh-CN")).toBe("zh-CN");
    expect(matchLocaleTag("zh-Hans")).toBe("zh-CN");
    expect(matchLocaleTag("zh-Hans-CN")).toBe("zh-CN");
    expect(matchLocaleTag("zh-SG")).toBe("zh-CN");
    expect(matchLocaleTag("zh")).toBe("zh-CN");
    expect(matchLocaleTag("zh-TW")).toBe("zh-TW");
    expect(matchLocaleTag("zh-Hant")).toBe("zh-TW");
    expect(matchLocaleTag("zh-Hant-TW")).toBe("zh-TW");
    expect(matchLocaleTag("zh-HK")).toBe("zh-TW");
    expect(matchLocaleTag("zh-MO")).toBe("zh-TW");
    expect(matchLocaleTag("zh_TW")).toBe("zh-TW");

    expect(matchLocaleTag("vi-VN")).toBe("vi");
    expect(matchLocaleTag("ja-JP")).toBe("ja");
    expect(matchLocaleTag("ko-KR")).toBe("ko");
    expect(matchLocaleTag("fr-CA")).toBe("fr");
    expect(matchLocaleTag("de-AT")).toBe("de");
    expect(matchLocaleTag("es-MX")).toBe("es");
    expect(matchLocaleTag("en-GB")).toBe("en");

    expect(matchLocaleTag("pt-BR")).toBeNull();
    expect(matchLocaleTag("ru-RU")).toBeNull();
    expect(matchLocaleTag("")).toBeNull();
  });

  it("resolves explicit preference or auto mode with English fallback", () => {
    expect(resolveLocale("ja", ["zh-CN", "en-US"])).toBe("ja");
    expect(resolveLocale("auto", ["zh-Hant-HK", "en-US"])).toBe("zh-TW");
    expect(resolveLocale("auto", ["pt-BR", "fr-FR"])).toBe("fr");
    expect(resolveLocale("auto", ["pt-BR", "ru-RU"])).toBe("en");
    expect(resolveLocale("auto", [])).toBe("en");
  });

  it("interpolates placeholders and preserves unknown tokens", () => {
    expect(interpolate("Hello {name}, {count} items", { name: "Q-One", count: 3 })).toBe(
      "Hello Q-One, 3 items",
    );
    expect(interpolate("Keep {unknown} intact", { known: 1 })).toBe(
      "Keep {unknown} intact",
    );
    expect(extractPlaceholders("A {b} and {a} and {b}")).toEqual(["a", "b"]);
  });

  it("returns native locale names and falls back to English for missing keys", () => {
    expect(getLocaleNativeName("zh-CN")).toBe("简体中文");
    expect(getLocaleNativeName("zh-TW")).toBe("繁體中文");
    expect(getLocaleNativeName("vi")).toBe("Tiếng Việt");
    expect(getLocaleNativeName("ja")).toBe("日本語");
    expect(getLocaleNativeName("ko")).toBe("한국어");
    expect(getLocaleNativeName("fr")).toBe("Français");
    expect(getLocaleNativeName("de")).toBe("Deutsch");
    expect(getLocaleNativeName("es")).toBe("Español");

    const tEn = createTranslator("en");
    expect(tEn("language.autoWithDetected", { language: "English" })).toBe(
      "Auto (English)",
    );
  });
});
