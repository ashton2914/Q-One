import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ExternalLink, Globe } from "lucide-react";
import { QOneMark } from "./BrandIcon";
import { buildHashRoute, type TabId } from "../lib/router";
import {
  SITE_LOCALES,
  getSiteMessages,
  type SiteLocale,
} from "../lib/i18n";

interface TopNavProps {
  activeTab: TabId;
  locale: SiteLocale;
  onNavigate: (tab: TabId) => void;
  onChangeLocale: (locale: SiteLocale) => void;
}

export function TopNav({
  activeTab,
  locale,
  onNavigate,
  onChangeLocale,
}: TopNavProps) {
  const messages = getSiteMessages(locale);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langContainerRef = useRef<HTMLDivElement>(null);

  const navTabs: Array<{ id: TabId; label: string }> = [
    { id: "about", label: messages.navAbout },
    { id: "desktop", label: messages.navDesktop },
    { id: "server", label: messages.navServer },
    { id: "sfc", label: messages.navSfc },
    { id: "doc", label: messages.navDoc },
  ];

  const currentLocaleMeta =
    SITE_LOCALES.find((item) => item.code === locale) ?? SITE_LOCALES[0];

  useEffect(() => {
    if (!langMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        langContainerRef.current &&
        !langContainerRef.current.contains(event.target as Node)
      ) {
        setLangMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        setLangMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [langMenuOpen]);

  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface-chrome/90 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <a
          href={buildHashRoute("about")}
          onClick={(e) => {
            e.preventDefault();
            onNavigate("about");
          }}
          className="flex shrink-0 items-center gap-2.5 text-sm font-semibold tracking-tight text-ink-primary transition-colors hover:text-white"
        >
          <QOneMark className="h-5 w-5 text-ink-primary" />
          <span>Q-One</span>
        </a>

        <nav aria-label={messages.navPrimaryAria} className="flex items-center gap-1">
          {navTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <a
                key={tab.id}
                href={buildHashRoute(tab.id)}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(tab.id);
                }}
                aria-current={isActive ? "page" : undefined}
                className={`relative rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3 ${
                  isActive
                    ? "bg-surface-raised text-ink-primary"
                    : "text-ink-muted hover:bg-surface-canvas hover:text-ink-secondary"
                }`}
              >
                {tab.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2.5 -bottom-[11px] left-2.5 h-[2px] bg-accent-selection"
                  />
                )}
              </a>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <div ref={langContainerRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={langMenuOpen}
              aria-label={messages.languageAria}
              onClick={() => setLangMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-canvas px-2.5 py-1.5 text-[11px] text-ink-secondary transition-colors hover:border-border-control hover:bg-surface-raised hover:text-ink-primary"
            >
              <Globe className="h-3.5 w-3.5 text-ink-muted" />
              <span className="hidden sm:inline">{currentLocaleMeta.nativeLabel}</span>
              <ChevronDown
                className={`h-3 w-3 text-ink-muted transition-transform duration-150 ${
                  langMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {langMenuOpen && (
              <div
                role="menu"
                aria-label={messages.languageAria}
                className="absolute top-full right-0 z-50 mt-2 w-44 rounded-xl border border-border-control bg-surface-chrome p-1.5 shadow-2xl"
              >
                {SITE_LOCALES.map((loc) => {
                  const selected = loc.code === locale;
                  return (
                    <button
                      key={loc.code}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        onChangeLocale(loc.code);
                        setLangMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                        selected
                          ? "bg-surface-raised font-medium text-ink-primary"
                          : "text-ink-muted hover:bg-surface-canvas hover:text-ink-secondary"
                      }`}
                    >
                      <span>{loc.nativeLabel}</span>
                      {selected && <Check className="h-3.5 w-3.5 text-accent-selection" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <a
            href="https://github.com/ashton2914/Q-One"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-canvas px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary transition-colors hover:border-border-control hover:bg-surface-raised hover:text-ink-primary"
          >
            <span className="hidden sm:inline">GitHub</span>
            <ExternalLink className="h-3 w-3 text-ink-muted" />
          </a>
        </div>
      </div>
    </header>
  );
}
