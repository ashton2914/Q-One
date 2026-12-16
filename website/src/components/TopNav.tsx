import { ExternalLink } from "lucide-react";
import { QOneMark } from "./BrandIcon";
import { buildHashRoute, type TabId } from "../lib/router";

interface TopNavProps {
  activeTab: TabId;
  onNavigate: (tab: TabId) => void;
}

const NAV_TABS: Array<{ id: TabId; label: string }> = [
  { id: "desktop", label: "Desktop" },
  { id: "server", label: "Server" },
  { id: "sfc", label: "SFC" },
  { id: "doc", label: "Doc" },
];

export function TopNav({ activeTab, onNavigate }: TopNavProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface-chrome/90 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <a
          href={buildHashRoute("desktop")}
          onClick={(e) => {
            e.preventDefault();
            onNavigate("desktop");
          }}
          className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-ink-primary transition-colors hover:text-white"
        >
          <QOneMark className="h-5 w-5 text-ink-primary" />
          <span>Q-One</span>
        </a>

        <nav aria-label="Primary navigation" className="flex items-center gap-1">
          {NAV_TABS.map((tab) => {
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
                className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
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

        <a
          href="https://github.com/ashton2914/Q-One"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-canvas px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary transition-colors hover:border-border-control hover:bg-surface-raised hover:text-ink-primary"
        >
          <span>GitHub</span>
          <ExternalLink className="h-3 w-3 text-ink-muted" />
        </a>
      </div>
    </header>
  );
}
