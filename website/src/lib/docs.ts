export const GUIDE_LOCALES = [
  { code: "en", nativeLabel: "English" },
  { code: "zh-CN", nativeLabel: "简体中文" },
  { code: "zh-TW", nativeLabel: "繁體中文" },
  { code: "vi", nativeLabel: "Tiếng Việt" },
  { code: "ja", nativeLabel: "日本語" },
  { code: "ko", nativeLabel: "한국어" },
  { code: "fr", nativeLabel: "Français" },
  { code: "de", nativeLabel: "Deutsch" },
  { code: "es", nativeLabel: "Español" },
] as const;

export type GuideLocale = (typeof GUIDE_LOCALES)[number]["code"];

const VALID_GUIDE_LOCALE_SET = new Set<string>(
  GUIDE_LOCALES.map((item) => item.code),
);

export const DESKTOP_WORKFLOW_ORDER = [
  "desktop/project.md",
  "desktop/drawing.md",
  "desktop/draft-and-plugin.md",
  "desktop/metrology.md",
  "desktop/measurement.md",
];

export interface DocEntry {
  slug: string;
  locale: GuideLocale;
  logicalSlug: string;
  title: string;
  raw: string;
  section: string;
}

const GITHUB_BLOB_BASE = "https://github.com/ashton2914/Q-One/blob/dev";

/**
 * Normalize a Vite glob key (e.g. "../../docs/guide/qone-server-deployment.md")
 * into a guide-relative slug ("qone-server-deployment.md").
 */
export function normalizeGuideSlug(globPath: string): string {
  const marker = "docs/guide/";
  const idx = globPath.indexOf(marker);
  if (idx >= 0) {
    return globPath.slice(idx + marker.length);
  }
  return globPath.replace(/^(\.\.\/)+/, "");
}

/**
 * Parse a guide-relative slug into `{ locale, logicalSlug }`.
 * e.g. `"i18n/zh-CN/desktop/project.md"` -> `{ locale: "zh-CN", logicalSlug: "desktop/project.md" }`.
 */
export function parseGuideSlug(slug: string): {
  locale: GuideLocale;
  logicalSlug: string;
} {
  if (slug.startsWith("i18n/")) {
    const rest = slug.slice("i18n/".length);
    const slashIdx = rest.indexOf("/");
    if (slashIdx > 0) {
      const candidateLocale = rest.slice(0, slashIdx);
      const logicalSlug = rest.slice(slashIdx + 1);
      if (VALID_GUIDE_LOCALE_SET.has(candidateLocale) && logicalSlug) {
        return {
          locale: candidateLocale as GuideLocale,
          logicalSlug,
        };
      }
    }
  }
  return { locale: "en", logicalSlug: slug };
}

/**
 * Extract a human-readable title from Markdown or HTML <h1> content,
 * falling back to the filename.
 */
export function extractDocTitle(raw: string, slug: string): string {
  if (slug === "README.md") {
    return "Overview";
  }

  const mdHeading = raw.match(/^\s*#\s+(.+?)\s*$/m);
  if (mdHeading?.[1]) {
    return mdHeading[1].replace(/[`*_]/g, "").trim();
  }

  const htmlHeading = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (htmlHeading?.[1]) {
    return htmlHeading[1].replace(/<[^>]+>/g, "").trim();
  }

  const base = slug.split("/").pop() ?? slug;
  return base.replace(/\.md$/i, "");
}

function compareLogicalSlugs(a: string, b: string): number {
  if (a === "README.md") return -1;
  if (b === "README.md") return 1;

  const aDesktopIdx = DESKTOP_WORKFLOW_ORDER.indexOf(a);
  const bDesktopIdx = DESKTOP_WORKFLOW_ORDER.indexOf(b);
  if (aDesktopIdx >= 0 && bDesktopIdx >= 0) {
    return aDesktopIdx - bDesktopIdx;
  }
  if (aDesktopIdx >= 0) return -1;
  if (bDesktopIdx >= 0) return 1;

  return a.localeCompare(b);
}

/**
 * Build ordered DocEntry list from a Vite `import.meta.glob` map.
 */
export function buildDocEntries(globMap: Record<string, string>): DocEntry[] {
  const entries: DocEntry[] = Object.entries(globMap).map(([path, raw]) => {
    const slug = normalizeGuideSlug(path);
    const { locale, logicalSlug } = parseGuideSlug(slug);
    const parts = logicalSlug.split("/");
    const section = parts.length > 1 ? "Desktop" : "Guide";
    return {
      slug,
      locale,
      logicalSlug,
      title: extractDocTitle(raw, slug),
      raw,
      section,
    };
  });

  return entries.sort((a, b) => {
    if (a.locale !== b.locale) {
      if (a.locale === "en") return -1;
      if (b.locale === "en") return 1;
      return a.locale.localeCompare(b.locale);
    }
    return compareLogicalSlugs(a.logicalSlug, b.logicalSlug);
  });
}

/**
 * Filter entries to the active guide locale.
 */
export function getEntriesForLocale(
  entries: readonly DocEntry[],
  locale: GuideLocale,
): DocEntry[] {
  return entries.filter((entry) => entry.locale === locale);
}

/**
 * Resolve the target slug when switching languages on the current page.
 */
export function resolveLocalizedSlug(
  logicalSlug: string,
  targetLocale: GuideLocale,
  availableSlugs: Set<string>,
): string {
  const candidate =
    targetLocale === "en" ? logicalSlug : `i18n/${targetLocale}/${logicalSlug}`;
  if (availableSlugs.has(candidate)) {
    return candidate;
  }
  const localeReadme =
    targetLocale === "en" ? "README.md" : `i18n/${targetLocale}/README.md`;
  if (availableSlugs.has(localeReadme)) {
    return localeReadme;
  }
  if (availableSlugs.has(logicalSlug)) {
    return logicalSlug;
  }
  return "README.md";
}

function normalizePosixPath(baseDir: string, relPath: string): string {
  const stack = baseDir ? baseDir.split("/").filter(Boolean) : [];
  for (const segment of relPath.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      stack.pop();
    } else {
      stack.push(segment);
    }
  }
  return stack.join("/");
}

/**
 * Resolve a href inside a rendered guide document.
 * - External URLs stay external.
 * - Relative links inside docs/guide/ that match an available slug become `#/doc/<slug>`.
 * - Relative links escaping docs/guide/ map to GitHub blob URLs on `dev`.
 */
export function resolveDocLink(
  href: string,
  currentSlug: string,
  availableSlugs: Set<string>,
): { href: string; external: boolean } {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#")) {
    return { href: trimmed, external: false };
  }

  if (/^(https?:|mailto:|tel:)/i.test(trimmed)) {
    return { href: trimmed, external: true };
  }

  const [pathPart, hashPart] = trimmed.split("#");
  const cleanPath = pathPart.split("?")[0];
  const currentDir = currentSlug.includes("/")
    ? currentSlug.slice(0, currentSlug.lastIndexOf("/"))
    : "";

  // Resolve relative to repo root ("docs/guide/<currentDir>")
  const repoBase = currentDir ? `docs/guide/${currentDir}` : "docs/guide";
  const resolvedRepoPath = normalizePosixPath(repoBase, cleanPath);

  if (resolvedRepoPath.startsWith("docs/guide/")) {
    const guideSlug = resolvedRepoPath.slice("docs/guide/".length);
    if (availableSlugs.has(guideSlug)) {
      return { href: `#/doc/${guideSlug}`, external: false };
    }
  }

  const suffix = hashPart ? `#${hashPart}` : "";
  return {
    href: `${GITHUB_BLOB_BASE}/${resolvedRepoPath}${suffix}`,
    external: true,
  };
}

/**
 * Rewrite anchor hrefs and relative brand icon img srcs in rendered doc HTML.
 */
export function rewriteDocHtml(
  html: string,
  currentSlug: string,
  availableSlugs: Set<string>,
  desktopIconSrc: string,
): string {
  const withLinks = html.replace(
    /<a\s+([^>]*?)href="([^"]*)"([^>]*)>/gi,
    (_match, before: string, href: string, after: string) => {
      const resolved = resolveDocLink(href, currentSlug, availableSlugs);
      if (resolved.external) {
        return `<a ${before}href="${resolved.href}" target="_blank" rel="noopener noreferrer"${after}>`;
      }
      return `<a ${before}href="${resolved.href}"${after}>`;
    },
  );

  return withLinks.replace(
    /<img\s+([^>]*?)src="([^"]*q-one-icon\.svg)"([^>]*)>/gi,
    (_match, before: string, _src: string, after: string) =>
      `<img ${before}src="${desktopIconSrc}"${after}>`,
  );
}
