import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, ChevronDown, Download } from "lucide-react";
import { BrandIcon } from "./BrandIcon";
import { buildHashRoute } from "../lib/router";
import {
  LATEST_RELEASE_API_URL,
  RELEASES_LIST_API_URL,
  RELEASES_PAGE_URL,
  detectPlatform,
  getPlatformButtonLabel,
  selectReleaseChannels,
  type GitHubRelease,
} from "../lib/releases";

interface DesktopPageProps {
  onOpenDocs: () => void;
}

export function DesktopPage({ onOpenDocs }: DesktopPageProps) {
  const [platform] = useState(() =>
    typeof navigator !== "undefined" ? detectPlatform(navigator.userAgent) : "other",
  );
  const [latestStable, setLatestStable] = useState<GitHubRelease | null>(null);
  const [recentReleases, setRecentReleases] = useState<GitHubRelease[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const headers = { Accept: "application/vnd.github+json" };

    Promise.allSettled([
      fetch(LATEST_RELEASE_API_URL, { signal: controller.signal, headers }).then(
        (res) => (res.ok ? (res.json() as Promise<GitHubRelease>) : null),
      ),
      fetch(RELEASES_LIST_API_URL, { signal: controller.signal, headers }).then(
        (res) => (res.ok ? (res.json() as Promise<GitHubRelease[]>) : []),
      ),
    ])
      .then(([stableRes, listRes]) => {
        if (stableRes.status === "fulfilled" && stableRes.value) {
          setLatestStable(stableRes.value);
        }
        if (listRes.status === "fulfilled" && Array.isArray(listRes.value)) {
          setRecentReleases(listRes.value);
        }
      })
      .catch(() => {
        // Fallback to Releases page URLs when offline or rate-limited
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const channels = selectReleaseChannels(latestStable, recentReleases, platform);
  const buttonLabel = getPlatformButtonLabel(platform);

  return (
    <section className="mx-auto flex max-w-4xl flex-col items-center px-6 pt-20 pb-32 text-center sm:pt-28">
      <BrandIcon variant="desktop" className="h-24 w-24 shrink-0" />

      <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-canvas px-3 py-1 font-mono text-[11px] text-ink-muted">
        <span className="h-1.5 w-1.5 rounded-full bg-accent-active" />
        <span>MIT Open Source · macOS &amp; Windows</span>
      </div>

      <h1 className="mt-5 text-3xl font-semibold tracking-tight text-ink-primary sm:text-5xl">
        Q-One Desktop
      </h1>

      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
        All-in-one quality management workstation for engineering drawings,
        ballooning &amp; annotation sets, metrology design, and measurement
        analysis—built for reliable offline and connected manufacturing workflows.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <div ref={menuContainerRef} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-neutral-100 px-4 text-xs font-semibold text-neutral-950 transition-colors hover:bg-white"
          >
            <Download className="h-4 w-4" />
            <span>{buttonLabel}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-150 ${
                menuOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Download channels"
              className="absolute top-full left-1/2 z-50 mt-2 w-72 -translate-x-1/2 rounded-xl border border-border-control bg-surface-chrome p-1.5 text-left shadow-2xl sm:w-80"
            >
              <a
                role="menuitem"
                href={channels.stable.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="flex items-start gap-2.5 rounded-lg px-3 py-2.5 transition-colors hover:bg-surface-raised"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent-active"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink-primary">
                      Stable
                    </span>
                    <span className="rounded bg-surface-canvas px-1.5 py-0.5 font-mono text-[10px] text-emerald-400">
                      {channels.stable.versionLabel ?? "Latest"}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-ink-muted">
                    {channels.stable.assetName ?? "View latest stable release"}
                  </p>
                </div>
              </a>

              <a
                role="menuitem"
                href={channels.prerelease.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="mt-0.5 flex items-start gap-2.5 rounded-lg px-3 py-2.5 transition-colors hover:bg-surface-raised"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent-warning"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink-primary">
                      Pre-release
                    </span>
                    <span className="rounded bg-surface-canvas px-1.5 py-0.5 font-mono text-[10px] text-amber-400">
                      {channels.prerelease.versionLabel ?? "Latest"}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-ink-muted">
                    {channels.prerelease.assetName ?? "View latest pre-release"}
                  </p>
                </div>
              </a>
            </div>
          )}
        </div>

        <a
          href={RELEASES_PAGE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border-control bg-surface-canvas px-4 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-raised hover:text-ink-primary"
        >
          <span>All Releases</span>
          <ArrowUpRight className="h-3.5 w-3.5 text-ink-muted" />
        </a>

        <a
          href={buildHashRoute("doc", "README.md")}
          onClick={(e) => {
            e.preventDefault();
            onOpenDocs();
          }}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border-subtle bg-transparent px-4 text-xs font-medium text-ink-muted transition-colors hover:border-border-control hover:bg-surface-canvas hover:text-ink-primary"
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>Documentation</span>
        </a>
      </div>
    </section>
  );
}
