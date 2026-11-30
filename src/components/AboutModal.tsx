import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  Scale,
  X,
} from "lucide-react";
import pkg from "../../package.json";
import { QOneLogo } from "./QOneLogo";
import {
  selectLatestGithubRelease,
  type GithubReleaseItem,
  type UpdateCheckResult,
} from "../lib/releaseVersion";

export type AboutModalMode = "about" | "update";

export interface AboutModalProps {
  open: boolean;
  initialMode: AboutModalMode;
  receivePreReleases: boolean;
  onOpenPreferences: () => void;
  onClose: () => void;
}

const GITHUB_REPO = "ashton2914/Q-One";
const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO}`;
const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=25`;
const APP_VERSION = pkg.version;

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

export function AboutModal({
  open,
  initialMode,
  receivePreReleases,
  onOpenPreferences,
  onClose,
}: AboutModalProps) {
  const [mode, setMode] = useState<AboutModalMode>(initialMode);
  const [checking, setChecking] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);

  const runUpdateCheck = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const resp = await fetch(GITHUB_RELEASES_API, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!resp.ok) {
        if (resp.status === 404) {
          setResult(
            selectLatestGithubRelease([], APP_VERSION, receivePreReleases),
          );
          return;
        }
        throw new Error(`GitHub API returned HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as GithubReleaseItem[];
      const list = Array.isArray(data) ? data : [];
      setResult(
        selectLatestGithubRelease(list, APP_VERSION, receivePreReleases),
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to check GitHub releases.",
      );
    } finally {
      setChecking(false);
    }
  }, [receivePreReleases]);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    if (initialMode === "update") {
      void runUpdateCheck();
    }
  }, [open, initialMode, runUpdateCheck]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qone-about-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
    >
      <div className="flex w-[480px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-xl border border-neutral-700/90 bg-neutral-950 text-neutral-100 shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-neutral-800 px-4 py-3">
          <div className="flex items-center gap-2">
            {mode === "about" ? (
              <Info className="h-4 w-4 text-neutral-400" />
            ) : (
              <Download className="h-4 w-4 text-neutral-400" />
            )}
            <h2
              id="qone-about-title"
              className="text-sm font-semibold tracking-tight text-neutral-100"
            >
              {mode === "about" ? "About Q-One" : "Check for Updates"}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100"
          >
            <span className="font-mono text-[10px] text-neutral-500">Esc</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Body */}
        {mode === "about" ? (
          <div className="space-y-4 p-5">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-neutral-700/80 bg-neutral-900">
                <QOneLogo className="h-8 w-8 text-neutral-100" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-base font-semibold text-neutral-100">
                    Q-One
                  </span>
                  <span className="rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[11px] text-neutral-300">
                    v{APP_VERSION}
                  </span>
                </div>
                <p className="mt-1 text-xs text-neutral-400">
                  Cross-platform Quality Management &amp; Engineering Drawing
                  Inspection Workstation.
                </p>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-neutral-800 bg-neutral-900/50 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-neutral-400">
                  <Scale className="h-3.5 w-3.5 text-neutral-500" />
                  License
                </span>
                <span className="font-mono text-neutral-200">MIT License</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-400">Repository</span>
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-blue-400 hover:text-blue-300 hover:underline"
                >
                  {GITHUB_REPO}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-400">Update Channel</span>
                <span className="font-mono text-neutral-300">
                  {receivePreReleases ? "Pre-release (dev + main)" : "Stable (main)"}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-neutral-500">
                Copyright © 2026 Ashton (Q-One)
              </span>
              <button
                type="button"
                onClick={() => {
                  setMode("update");
                  void runUpdateCheck();
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-950 transition-colors hover:bg-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Check for Updates
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-5">
            <div className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-neutral-400">Current</span>
                <span className="font-mono font-medium text-neutral-100">
                  v{APP_VERSION}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                    receivePreReleases
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                      : "border-neutral-700 bg-neutral-900 text-neutral-300"
                  }`}
                >
                  {receivePreReleases ? "dev + main" : "main stable"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPreferences();
                  }}
                  className="text-[11px] text-neutral-400 underline-offset-2 hover:text-neutral-200 hover:underline"
                >
                  Channel
                </button>
              </div>
            </div>

            {checking ? (
              <div className="flex flex-col items-center justify-center gap-2 py-8 text-xs text-neutral-400">
                <Loader2 className="h-5 w-5 animate-spin text-neutral-300" />
                <span>Checking GitHub Releases…</span>
              </div>
            ) : error ? (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <div className="font-medium">Unable to check for updates</div>
                <div className="mt-1 font-mono text-[11px] text-rose-300/80">
                  {error}
                </div>
              </div>
            ) : result && !result.latestTag ? (
              <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4 text-center text-xs text-neutral-400">
                No matching releases published on GitHub yet.
              </div>
            ) : result && !result.hasUpdate ? (
              <div className="flex items-center gap-3 rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-3.5 text-xs">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <div className="font-medium text-emerald-200">
                    Q-One is up to date
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-neutral-400">
                    Latest available: {result.latestTag}
                  </div>
                </div>
              </div>
            ) : result && result.hasUpdate ? (
              <div className="space-y-3 rounded-lg border border-blue-500/40 bg-blue-950/20 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-neutral-100">
                      Update Available
                    </span>
                    <span className="rounded border border-blue-400/50 bg-blue-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-blue-200">
                      {result.latestTag}
                    </span>
                    {result.isPrerelease && (
                      <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                        Pre-release
                      </span>
                    )}
                  </div>
                </div>

                {result.releaseNotes && (
                  <div className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded border border-neutral-800 bg-neutral-950/80 p-2 font-mono text-[10px] leading-relaxed text-neutral-300">
                    {result.releaseNotes}
                  </div>
                )}

                {result.assets.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-neutral-400">
                      Downloads
                    </div>
                    <div className="flex flex-col gap-1">
                      {result.assets.map((asset) => (
                        <a
                          key={asset.name}
                          href={asset.browser_download_url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between gap-2 rounded border border-neutral-800 bg-neutral-900/80 px-2.5 py-1.5 font-mono text-[11px] text-neutral-200 transition-colors hover:border-neutral-600 hover:bg-neutral-800 hover:text-white"
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                            <Download className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                            <span className="truncate">{asset.name}</span>
                          </span>
                          <span className="shrink-0 text-[10px] text-neutral-500">
                            {formatFileSize(asset.size)}
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {result.releaseUrl && (
                  <div className="flex justify-end pt-1">
                    <a
                      href={result.releaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-950 transition-colors hover:bg-white"
                    >
                      View on GitHub
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                )}
              </div>
            ) : null}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setMode("about")}
                className="text-xs text-neutral-400 hover:text-neutral-200"
              >
                ← About Q-One
              </button>
              <button
                type="button"
                disabled={checking}
                onClick={() => void runUpdateCheck()}
                className="inline-flex items-center gap-1.5 rounded border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-neutral-200 transition-colors hover:border-neutral-600 hover:bg-neutral-800 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`}
                />
                Re-check
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
