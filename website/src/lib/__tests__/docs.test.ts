import { describe, expect, it } from "vitest";
import {
  DESKTOP_WORKFLOW_ORDER,
  GUIDE_LOCALES,
  buildDocEntries,
  extractDocTitle,
  getEntriesForLocale,
  normalizeGuideSlug,
  parseGuideSlug,
  resolveDocLink,
  resolveLocalizedSlug,
  rewriteDocHtml,
} from "../docs";
import { GUIDE_AVAILABLE_SLUGS, GUIDE_ENTRIES } from "../guideCatalog";

describe("docs", () => {
  it("normalizes glob paths into guide slugs", () => {
    expect(normalizeGuideSlug("../../docs/guide/README.md")).toBe("README.md");
    expect(
      normalizeGuideSlug("../../docs/guide/qone-server-deployment.md"),
    ).toBe("qone-server-deployment.md");
    expect(
      normalizeGuideSlug("../../docs/guide/i18n/zh-CN/desktop/project.md"),
    ).toBe("i18n/zh-CN/desktop/project.md");
  });

  it("parses locale and logicalSlug from guide slugs", () => {
    expect(parseGuideSlug("README.md")).toEqual({
      locale: "en",
      logicalSlug: "README.md",
    });
    expect(parseGuideSlug("desktop/project.md")).toEqual({
      locale: "en",
      logicalSlug: "desktop/project.md",
    });
    expect(parseGuideSlug("i18n/zh-CN/desktop/project.md")).toEqual({
      locale: "zh-CN",
      logicalSlug: "desktop/project.md",
    });
    expect(parseGuideSlug("i18n/ja/README.md")).toEqual({
      locale: "ja",
      logicalSlug: "README.md",
    });
  });

  it("extracts titles from markdown or html headings", () => {
    expect(
      extractDocTitle("# Q-One Server — Deployment Guide\n", "qone-server-deployment.md"),
    ).toBe("Q-One Server — Deployment Guide");
    expect(extractDocTitle("<div><h1>Q-One Documentation</h1></div>", "README.md")).toBe(
      "Overview",
    );
    expect(
      extractDocTitle("<div><h1>Q-One 文档中心</h1></div>", "i18n/zh-CN/README.md"),
    ).toBe("Q-One 文档中心");
  });

  it("builds sorted doc entries with README.md first and desktop workflow order", () => {
    const entries = buildDocEntries({
      "../../docs/guide/desktop/measurement.md": "# Measurement",
      "../../docs/guide/desktop/project.md": "# Project",
      "../../docs/guide/qone-server-deployment.md": "# Q-One Server — Deployment Guide",
      "../../docs/guide/README.md": "<h1>Q-One Documentation</h1>",
      "../../docs/guide/i18n/zh-CN/desktop/project.md": "# 项目与零件树",
      "../../docs/guide/i18n/zh-CN/README.md": "<h1>Q-One 文档</h1>",
    });

    expect(getEntriesForLocale(entries, "en").map((e) => e.slug)).toEqual([
      "README.md",
      "desktop/project.md",
      "desktop/measurement.md",
      "qone-server-deployment.md",
    ]);

    expect(getEntriesForLocale(entries, "zh-CN").map((e) => e.slug)).toEqual([
      "i18n/zh-CN/README.md",
      "i18n/zh-CN/desktop/project.md",
    ]);
  });

  it("resolves localized slugs when switching languages", () => {
    const slugs = new Set([
      "README.md",
      "desktop/project.md",
      "i18n/zh-CN/README.md",
      "i18n/zh-CN/desktop/project.md",
      "i18n/ja/README.md",
    ]);

    expect(resolveLocalizedSlug("desktop/project.md", "zh-CN", slugs)).toBe(
      "i18n/zh-CN/desktop/project.md",
    );
    expect(resolveLocalizedSlug("desktop/project.md", "en", slugs)).toBe(
      "desktop/project.md",
    );
    expect(resolveLocalizedSlug("desktop/project.md", "ja", slugs)).toBe(
      "i18n/ja/README.md",
    );
    expect(GUIDE_LOCALES).toHaveLength(9);
  });

  it("resolves internal guide links and external repo links", () => {
    const slugs = new Set([
      "README.md",
      "qone-server-deployment.md",
      "i18n/zh-CN/README.md",
      "i18n/zh-CN/desktop/project.md",
    ]);

    expect(resolveDocLink("./qone-server-deployment.md", "README.md", slugs)).toEqual({
      href: "#/doc/qone-server-deployment.md",
      external: false,
    });

    expect(
      resolveDocLink("./desktop/project.md", "i18n/zh-CN/README.md", slugs),
    ).toEqual({
      href: "#/doc/i18n/zh-CN/desktop/project.md",
      external: false,
    });

    expect(
      resolveDocLink("../../README.md", "i18n/zh-CN/README.md", slugs),
    ).toEqual({
      href: "#/doc/README.md",
      external: false,
    });

    expect(
      resolveDocLink("../../deploy/qone-server/install.sh", "qone-server-deployment.md", slugs),
    ).toEqual({
      href: "https://github.com/ashton2914/Q-One/blob/dev/deploy/qone-server/install.sh",
      external: true,
    });

    expect(resolveDocLink("https://example.com", "README.md", slugs)).toEqual({
      href: "https://example.com",
      external: true,
    });
  });

  it("rewrites anchor links and q-one-icon.svg image paths in html", () => {
    const slugs = new Set(["README.md", "qone-server-deployment.md"]);
    const input =
      '<img src="../../../../src-tauri/icons/q-one-icon.svg" alt="Q-One" />' +
      '<a href="./qone-server-deployment.md">Deploy</a>' +
      '<a href="../../deploy/qone-server/install.sh">Script</a>';

    const output = rewriteDocHtml(input, "README.md", slugs, "/assets/q-one-desktop.svg");

    expect(output).toContain('src="/assets/q-one-desktop.svg"');
    expect(output).toContain('href="#/doc/qone-server-deployment.md"');
    expect(output).toContain(
      'href="https://github.com/ashton2914/Q-One/blob/dev/deploy/qone-server/install.sh" target="_blank" rel="noopener noreferrer"',
    );
  });

  it("registers desktop/draft-and-plugin.md in the guide catalog in workflow order", () => {
    expect(DESKTOP_WORKFLOW_ORDER).toContain("desktop/draft-and-plugin.md");
    expect(GUIDE_AVAILABLE_SLUGS.has("desktop/draft-and-plugin.md")).toBe(true);

    const enSlugs = getEntriesForLocale(GUIDE_ENTRIES, "en").map((e) => e.slug);
    const drawingIdx = enSlugs.indexOf("desktop/drawing.md");
    const draftIdx = enSlugs.indexOf("desktop/draft-and-plugin.md");
    const metrologyIdx = enSlugs.indexOf("desktop/metrology.md");

    expect(drawingIdx).toBeGreaterThan(-1);
    expect(draftIdx).toBe(drawingIdx + 1);
    expect(metrologyIdx).toBe(draftIdx + 1);

    const readmeEntry = GUIDE_ENTRIES.find((entry) => entry.slug === "README.md");
    expect(readmeEntry?.raw).toContain("./desktop/draft-and-plugin.md");
  });
});
