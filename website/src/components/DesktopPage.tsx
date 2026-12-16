import { useEffect, useState } from "react";
import { ArrowUpRight, BookOpen, Download } from "lucide-react";
import { BrandIcon } from "./BrandIcon";
import { buildHashRoute } from "../lib/router";
import {
  LATEST_RELEASE_API_URL,
  RELEASES_PAGE_URL,
  detectPlatform,
  selectReleaseDownload,
  type GitHubRelease,
} from "../lib/releases";

interface DesktopPageProps {
  onOpenDocs: () => void;
}

export function DesktopPage({ onOpenDocs }: DesktopPageProps) {
  const [platform] = useState(() =>
    typeof navigator !== "undefined" ? detectPlatform(navigator.userAgent) : "other",
  );
  const [release, setRelease] = useState<GitHubRelease | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(LATEST_RELEASE_API_URL, {
      signal: controller.signal,
      headers: { Accept: "application/vnd.github+json" },
    })
      .then((res) => (res.ok ? (res.json() as Promise<GitHubRelease>) : null))
      .then((data) => {
        if (data) setRelease(data);
      })
      .catch(() => {
        // Fallback to Releases page URL silently when offline or rate-limited
      });

    return () => controller.abort();
  }, []);

  const download = selectReleaseDownload(release, platform);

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
        <a
          href={download.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-neutral-100 px-5 text-xs font-semibold text-neutral-950 transition-colors hover:bg-white"
        >
          <Download className="h-4 w-4" />
          <span>{download.platformLabel}</span>
          {download.versionLabel && (
            <span className="rounded bg-neutral-900/10 px-1.5 py-0.5 font-mono text-[11px]">
              {download.versionLabel}
            </span>
          )}
        </a>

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

      {download.assetName && (
        <p className="mt-3 font-mono text-[11px] text-ink-subtle">
          {download.assetName}
        </p>
      )}
    </section>
  );
}
