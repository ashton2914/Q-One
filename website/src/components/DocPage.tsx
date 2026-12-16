import { useEffect, useMemo, useRef } from "react";
import { FileText } from "lucide-react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import desktopIconUrl from "../../../assets/brand/q-one-desktop.svg";
import {
  getEntriesForLocale,
  resolveLocalizedSlug,
  rewriteDocHtml,
  type DocEntry,
} from "../lib/docs";
import { GUIDE_AVAILABLE_SLUGS, GUIDE_ENTRIES } from "../lib/guideCatalog";
import { getSiteMessages, type SiteLocale } from "../lib/i18n";

interface DocPageProps {
  docSlug?: string;
  locale: SiteLocale;
  onSelectDoc: (slug: string) => void;
}

export function DocPage({ docSlug, locale, onSelectDoc }: DocPageProps) {
  const messages = getSiteMessages(locale);

  const activeDoc: DocEntry | undefined = useMemo(() => {
    if (docSlug && GUIDE_AVAILABLE_SLUGS.has(docSlug)) {
      return GUIDE_ENTRIES.find((entry) => entry.slug === docSlug);
    }
    const defaultSlug = resolveLocalizedSlug("README.md", locale, GUIDE_AVAILABLE_SLUGS);
    return (
      GUIDE_ENTRIES.find((entry) => entry.slug === defaultSlug) ?? GUIDE_ENTRIES[0]
    );
  }, [docSlug, locale]);

  const activeLocale: SiteLocale = activeDoc?.locale ?? locale;

  const localeEntries = useMemo(
    () => getEntriesForLocale(GUIDE_ENTRIES, activeLocale),
    [activeLocale],
  );

  const renderedHtml = useMemo(() => {
    if (!activeDoc) return "";
    const rawHtml = marked.parse(activeDoc.raw, { gfm: true, breaks: false }) as string;
    const sanitized = DOMPurify.sanitize(rawHtml, {
      ADD_ATTR: ["target", "rel", "align"],
    });
    return rewriteDocHtml(
      sanitized,
      activeDoc.slug,
      GUIDE_AVAILABLE_SLUGS,
      desktopIconUrl,
    );
  }, [activeDoc]);

  const articleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [activeDoc?.slug]);

  useEffect(() => {
    const container = articleRef.current;
    if (!container) return;

    const pres = container.querySelectorAll("pre");
    pres.forEach((pre) => {
      const existing = pre.querySelector(".doc-copy-btn");
      if (existing) existing.remove();

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "doc-copy-btn absolute top-2.5 right-2.5 rounded border border-neutral-700 bg-neutral-950/90 px-2 py-0.5 font-mono text-[10px] text-neutral-300 transition-colors hover:border-neutral-500 hover:text-white";
      btn.textContent = messages.copy;
      btn.addEventListener("click", async () => {
        const text = pre.querySelector("code")?.textContent ?? pre.textContent ?? "";
        try {
          await navigator.clipboard.writeText(text.trim());
          btn.textContent = messages.copied;
          window.setTimeout(() => {
            btn.textContent = messages.copy;
          }, 1500);
        } catch {
          // Ignore clipboard denial
        }
      });
      pre.appendChild(btn);
    });
  }, [messages.copied, messages.copy, renderedHtml]);

  const groupedEntries = useMemo(() => {
    const groups = new Map<string, DocEntry[]>();
    for (const entry of localeEntries) {
      const list = groups.get(entry.section) ?? [];
      list.push(entry);
      groups.set(entry.section, list);
    }
    return Array.from(groups.entries());
  }, [localeEntries]);

  const formatSectionTitle = (section: string) => {
    if (section === "Desktop") return messages.docSectionDesktop;
    if (section === "Guide") return messages.docSectionGuide;
    return section;
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 lg:flex-row lg:gap-10">
      {/* Mobile document selector */}
      <div className="lg:hidden">
        <label
          htmlFor="doc-mobile-select"
          className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-subtle"
        >
          {messages.docTitle}
        </label>
        <select
          id="doc-mobile-select"
          value={activeDoc?.slug ?? ""}
          onChange={(e) => onSelectDoc(e.target.value)}
          className="w-full rounded-lg border border-border-control bg-surface-canvas px-3 py-2 text-xs text-ink-primary focus:border-border-focus focus:outline-none"
        >
          {localeEntries.map((entry) => (
            <option key={entry.slug} value={entry.slug}>
              {entry.section === "Guide"
                ? entry.title
                : `${formatSectionTitle(entry.section)} / ${entry.title}`}
            </option>
          ))}
        </select>
      </div>

      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">
        <div className="sticky top-20 space-y-6 rounded-xl border border-border-subtle bg-surface-chrome p-4">
          {groupedEntries.map(([section, items]) => (
            <div key={section}>
              <div className="mb-2 px-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                {formatSectionTitle(section)}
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
          <p className="text-sm text-ink-muted">{messages.docNoFiles}</p>
        )}
      </article>
    </div>
  );
}
