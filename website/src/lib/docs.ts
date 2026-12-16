export interface DocEntry {
  slug: string;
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

/**
 * Build ordered DocEntry list from a Vite `import.meta.glob` map.
 */
export function buildDocEntries(globMap: Record<string, string>): DocEntry[] {
  const entries: DocEntry[] = Object.entries(globMap).map(([path, raw]) => {
    const slug = normalizeGuideSlug(path);
    const parts = slug.split("/");
    const section = parts.length > 1 ? parts[0] : "Guide";
    return {
      slug,
      title: extractDocTitle(raw, slug),
      raw,
      section,
    };
  });

  return entries.sort((a, b) => {
    if (a.slug === "README.md") return -1;
    if (b.slug === "README.md") return 1;
    return a.slug.localeCompare(b.slug);
  });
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
