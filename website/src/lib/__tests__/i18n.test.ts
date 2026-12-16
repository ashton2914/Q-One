import { describe, expect, it } from "vitest";
import {
  SITE_LOCALES,
  getLocalizedPlatformButtonLabel,
  getSiteMessages,
  matchSiteLocale,
} from "../i18n";

describe("website i18n", () => {
  it("matches BCP-47 tags to supported site locales", () => {
    expect(matchSiteLocale("en-US")).toBe("en");
    expect(matchSiteLocale("zh-CN")).toBe("zh-CN");
    expect(matchSiteLocale("zh-Hans")).toBe("zh-CN");
    expect(matchSiteLocale("zh-TW")).toBe("zh-TW");
    expect(matchSiteLocale("zh-Hant-HK")).toBe("zh-TW");
    expect(matchSiteLocale("vi-VN")).toBe("vi");
    expect(matchSiteLocale("ja")).toBe("ja");
    expect(matchSiteLocale("ko-KR")).toBe("ko");
    expect(matchSiteLocale("fr-FR")).toBe("fr");
    expect(matchSiteLocale("de-DE")).toBe("de");
    expect(matchSiteLocale("es-ES")).toBe("es");
    expect(matchSiteLocale("pt-BR")).toBeNull();
  });

  it("provides complete non-empty messages for all 9 locales", () => {
    expect(SITE_LOCALES).toHaveLength(9);
    const enKeys = Object.keys(getSiteMessages("en"));
    for (const loc of SITE_LOCALES) {
      const msg = getSiteMessages(loc.code);
      for (const key of enKeys) {
        const val = msg[key as keyof typeof msg];
        expect(typeof val).toBe("string");
        expect(val.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("returns localized platform download labels", () => {
    const zh = getSiteMessages("zh-CN");
    expect(getLocalizedPlatformButtonLabel("macos", zh)).toBe("下载 macOS 版");
    expect(getLocalizedPlatformButtonLabel("windows", zh)).toBe("下载 Windows 版");
    expect(getLocalizedPlatformButtonLabel("other", zh)).toBe("下载 Q-One");
  });
});
