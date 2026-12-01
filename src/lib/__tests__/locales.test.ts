import { describe, expect, it } from "vitest";
import {
  LOCALE_MESSAGES,
  SUPPORTED_LOCALES,
  extractPlaceholders,
} from "../i18n";

describe("locale catalogs", () => {
  const enMessages = LOCALE_MESSAGES.en;
  const enKeys = Object.keys(enMessages).sort();

  it("has a non-empty English master catalog with no blank entries", () => {
    expect(enKeys.length).toBeGreaterThan(500);
    for (const key of enKeys) {
      expect(enMessages[key].trim().length, `en["${key}"] should not be blank`).toBeGreaterThan(0);
    }
  });

  for (const locale of SUPPORTED_LOCALES) {
    if (locale === "en") continue;

    it(`${locale} has 100% key parity, non-empty values, and matching placeholders with en`, () => {
      const catalog = LOCALE_MESSAGES[locale];
      const keys = Object.keys(catalog).sort();

      const missing = enKeys.filter((k) => !(k in catalog));
      const extra = keys.filter((k) => !(k in enMessages));
      expect(missing, `${locale} missing keys`).toEqual([]);
      expect(extra, `${locale} extra keys`).toEqual([]);

      const emptyKeys: string[] = [];
      const placeholderMismatches: string[] = [];

      for (const key of enKeys) {
        const value = catalog[key];
        if (typeof value !== "string" || value.trim().length === 0) {
          emptyKeys.push(key);
          continue;
        }
        const expectedPlaceholders = extractPlaceholders(enMessages[key]);
        const actualPlaceholders = extractPlaceholders(value);
        if (expectedPlaceholders.join(",") !== actualPlaceholders.join(",")) {
          placeholderMismatches.push(
            `${key}: expected [${expectedPlaceholders.join(", ")}] got [${actualPlaceholders.join(", ")}]`,
          );
        }
      }

      expect(emptyKeys, `${locale} empty values`).toEqual([]);
      expect(placeholderMismatches, `${locale} placeholder mismatches`).toEqual([]);

      const identicalCount = enKeys.filter(
        (key) => catalog[key] === enMessages[key] && enMessages[key].length > 3,
      ).length;
      expect(
        identicalCount,
        `${locale} has too many untranslated strings identical to English`,
      ).toBeLessThan(Math.ceil(enKeys.length * 0.12));
    });
  }
});
