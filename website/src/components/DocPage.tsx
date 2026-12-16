import { useEffect, useMemo, useRef } from "react";
import { FileText, Globe } from "lucide-react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import desktopIconUrl from "../../../assets/brand/q-one-desktop.svg";
import {
  GUIDE_LOCALES,
  buildDocEntries,
  getEntriesForLocale,
  resolveLocalizedSlug,
  rewriteDocHtml,
  type DocEntry,
  type GuideLocale,
} from "../lib/docs";

interface DocPageProps {
  docSlug?: string;
  onSelectDoc: (slug: string) => void;
}

const rawGuideFiles = import.meta.glob("../../../docs/guide/**/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export function DocPage({ docSlug, onSelectDoc }: DocPageProps) {
  const entries = useMemo(() => buildDocEntries(rawGuideFiles), []);
  const availableSlugs = useMemo(
    () => new Set(entries.map((entry) => entry.slug)),
    [entries],
  );

  const activeDoc: DocEntry | undefined = useMemo(() => {
    if (docSlug && availableSlugs.has(docSlug)) {
      return entries.find((entry) => entry.slug === docSlug);
    }
    return entries.find((entry) => entry.slug === "README.md") ?? entries[0];
  }, [availableSlugs, docSlug, entries]);

  const activeLocale: GuideLocale = activeDoc?.locale ?? "en";

  const localeEntries = useMemo(
    () => getEntriesForLocale(entries, activeLocale),
    [activeLocale, entries],
  );

  const renderedHtml = useMemo(() => {
    if (!activeDoc) return "";
    const rawHtml = marked.parse(activeDoc.raw, { gfm: true, breaks: false }) as string;
    const sanitized = DOMPurify.sanitize(rawHtml, {
      ADD_ATTR: ["target", "rel", "align"],
    });
    return rewriteDocHtml(sanitized, activeDoc.slug, availableSlugs, desktopIconUrl);
  }, [activeDoc, availableSlugs]);

  const articleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [activeDoc?.slug]);

  useEffect(() => {
    const container = articleRef.current;
    if (!container) return;

    const pres = container.querySelectorAll("pre");
    pres.forEach((pre) => {
      if (pre.querySelector(".doc-copy-btn")) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "doc-copy-btn absolute top-2.5 right-2.5 rounded border border-neutral-700 bg-neutral-950/90 px-2 py-0.5 font-mono text-[10px] text-neutral-300 transition-colors hover:border-neutral-500 hover:text-white";
      btn.textContent = "Copy";
      btn.addEventListener("click", async () => {
        const text = pre.querySelector("code")?.textContent ?? pre.textContent ?? "";
        try {
          await navigator.clipboard.writeText(text.trim());
          btn.textContent = "Copied";
          window.setTimeout(() => {
            btn.textContent = "Copy";
          }, 1500);
        } catch {
          // Ignore clipboard denial
        }
      });
      pre.appendChild(btn);
    });
  }, [renderedHtml]);

  const groupedEntries = useMemo(() => {
    const groups = new Map<string, DocEntry[]>();
    for (const entry of localeEntries) {
      const list = groups.get(entry.section) ?? [];
      list.push(entry);
      groups.set(entry.section, list);
    }
    return Array.from(groups.entries());
  }, [localeEntries]);

  const handleLocaleChange = (nextLocale: GuideLocale) => {
    const targetSlug = resolveLocalizedSlug(
      activeDoc?.logicalSlug ?? "README.md",
      nextLocale,
      availableSlugs,
    );
    onSelectDoc(targetSlug);
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:flex-row lg:gap-10">
      {/* Mobile document & language selector */}
      <div className="flex flex-col gap-3 sm:flex-row lg:hidden">
        <div className="sm:w-44">
          <label
            htmlFor="doc-mobile-lang"
            className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-subtle"
          >
            Language
          </label>
          <select
            id="doc-mobile-lang"
            value={activeLocale}
            onChange={(e) => handleLocaleChange(e.target.value as GuideLocale)}
            className="w-full rounded-lg border border-border-control bg-surface-canvas px-3 py-2 text-xs text-ink-primary focus:border-border-focus focus:outline-none"
          >
            {GUIDE_LOCALES.map((loc) => (
              <option key={loc.code} value={loc.code}>
                {loc.nativeLabel}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1">
          <label
            htmlFor="doc-mobile-select"
            className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-subtle"
          >
            Documentation
          </label>
          <select
            id="doc-mobile-select"
            value={activeDoc?.slug ?? ""}
            onChange={(e) => onSelectDoc(e.target.value)}
            className="w-full rounded-lg border border-border-control bg-surface-canvas px-3 py-2 text-xs text-ink-primary focus:border-border-focus focus:outline-none"
          >
            {localeEntries.map((entry) => (
              <option key={entry.slug} value={entry.slug}>
                {entry.section === "Guide" ? entry.title : `${entry.section} / ${entry.title}`}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">
        <div className="sticky top-20 space-y-5 rounded-xl border border-border-subtle bg-surface-chrome p-4">
          <div>
            <label
              htmlFor="doc-desktop-lang"
              className="mb-1.5 flex items-center gap-1.5 px-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-subtle"
            >
              <Globe className="h-3 w-3" />
              <span>Language</span>
            </label>
            <select
              id="doc-desktop-lang"
              value={activeLocale}
              onChange={(e) => handleLocaleChange(e.target.value as GuideLocale)}
              className="w-full rounded-md border border-border-control bg-surface-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:border-border-focus focus:outline-none"
            >
              {GUIDE_LOCALES.map((loc) => (
                <option key={loc.code} value={loc.code}>
                  {loc.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          {groupedEntries.map(([section, items]) => (
            <div key={section}>
              <div className="mb-2 px-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                {section}
              </div>
              <ul className="space-y-1">
                {items.map((entry) => {
                  const isActive = activeDoc?.slug === entry.slug;
                  return (
                    <li key={entry.slug}>
                      <a
                        href={`#/doc/${entry.slug}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onSelectDoc(entry.slug);
                        }}
                        className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                          isActive
                            ? "bg-surface-raised font-medium text-ink-primary"
                            : "text-ink-muted hover:bg-surface-canvas hover:text-ink-secondary"
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
                        <span className="truncate">{entry.title}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </aside>

      {/* Document content */}
      <article className="min-w-0 flex-1 rounded-xl border border-border-subtle bg-surface-chrome p-6 sm:p-10">
        {activeDoc ? (
          <>
            <div className="mb-6 flex items-center justify-between border-b border-border-subtle pb-3 font-mono text-[11px] text-ink-subtle">
              <span>docs/guide/{activeDoc.slug}</span>
            </div>
            <div
              ref={articleRef}
              className="doc-prose"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          </>
        ) : (
          <p className="text-sm text-ink-muted">No documentation files found.</p>
        )}
      </article>
    </div>
  );
}
