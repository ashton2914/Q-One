import { useCallback, useEffect, useState, type MouseEvent } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  Scale,
} from "lucide-react";
import pkg from "../../package.json";
import { QOneLogo } from "./QOneLogo";
import { Modal } from "./ui";
import { useI18n } from "../contexts/I18nContext";
import {
  selectLatestGithubRelease,
  type UpdateCheckResult,
} from "../lib/releaseVersion";
import { fetchGithubReleases, openExternalUrl } from "../lib/tauriApi";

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
  const { t } = useI18n();
  const [mode, setMode] = useState<AboutModalMode>(initialMode);
  const [checking, setChecking] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);

  const runUpdateCheck = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const list = await fetchGithubReleases(receivePreReleases);
      setResult(
        selectLatestGithubRelease(list, APP_VERSION, receivePreReleases),
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : typeof err === "string" && err.trim()
            ? err
            : t("about.failedCheckReleases"),
      );
    } finally {
      setChecking(false);
    }
  }, [receivePreReleases, t]);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    if (initialMode === "update") {
      void runUpdateCheck();
    }
  }, [open, initialMode, runUpdateCheck]);

  const handleOpenExternalLink = useCallback(
    (e: MouseEvent<HTMLAnchorElement>, url: string) => {
      e.preventDefault();
      void openExternalUrl(url).catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : typeof err === "string" && err.trim()
              ? err
              : "Failed to open external link.",
        );
      });
    },
    [],
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === "about" ? t("about.titleAbout") : t("about.titleUpdate")}
      icon={
        mode === "about" ? (
          <Info className="h-4 w-4" />
        ) : (
          <Download className="h-4 w-4" />
        )
      }
      size="sm"
    >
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
                  {t("about.tagline")}
                </p>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-neutral-800 bg-neutral-900/50 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-neutral-400">
                  <Scale className="h-3.5 w-3.5 text-neutral-500" />
                  {t("about.license")}
                </span>
                <span className="font-mono text-neutral-200">
                  {t("about.licenseValue")}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-400">{t("about.repository")}</span>
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => handleOpenExternalLink(e, GITHUB_REPO_URL)}
                  className="inline-flex items-center gap-1 font-mono text-blue-400 hover:text-blue-300 hover:underline"
                >
                  {GITHUB_REPO}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-400">
                  {t("about.updateChannel")}
                </span>
                <span className="font-mono text-neutral-300">
                  {receivePreReleases
                    ? t("about.channelPrerelease")
                    : t("about.channelStable")}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-neutral-500">
                {t("about.copyright")}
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
                {t("about.checkForUpdates")}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-5">
            <div className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-900/50 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-neutral-400">{t("about.current")}</span>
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
                  {receivePreReleases
                    ? t("about.channelPrereleaseBadge")
                    : t("about.channelStableBadge")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPreferences();
                  }}
                  className="text-[11px] text-neutral-400 underline-offset-2 hover:text-neutral-200 hover:underline"
                >
                  {t("about.channelButton")}
                </button>
              </div>
            </div>

            {checking ? (
              <div className="flex flex-col items-center justify-center gap-2 py-8 text-xs text-neutral-400">
                <Loader2 className="h-5 w-5 animate-spin text-neutral-300" />
                <span>{t("about.checkingReleases")}</span>
              </div>
            ) : error ? (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <div className="font-medium">{t("about.unableToCheck")}</div>
                <div className="mt-1 font-mono text-[11px] text-rose-300/80">
                  {error}
                </div>
              </div>
            ) : result && !result.latestTag ? (
              <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4 text-center text-xs text-neutral-400">
                {t("about.noReleasesYet")}
              </div>
            ) : result && !result.hasUpdate ? (
              <div className="flex items-center gap-3 rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-3.5 text-xs">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <div className="font-medium text-emerald-200">
                    {t("about.upToDate")}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-neutral-400">
                    {t("about.latestAvailable", { tag: result.latestTag ?? "" })}
                  </div>
                </div>
              </div>
            ) : result && result.hasUpdate ? (
              <div className="space-y-3 rounded-lg border border-blue-500/40 bg-blue-950/20 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-neutral-100">
                      {t("about.updateAvailable")}
                    </span>
                    <span className="rounded border border-blue-400/50 bg-blue-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-blue-200">
                      {result.latestTag}
                    </span>
                    {result.isPrerelease && (
                      <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                        {t("about.prereleaseBadge")}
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
                      {t("about.downloads")}
                    </div>
                    <div className="flex flex-col gap-1">
                      {result.assets.map((asset) => (
                        <a
                          key={asset.name}
                          href={asset.browser_download_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) =>
                            handleOpenExternalLink(
                              e,
                              asset.browser_download_url,
                            )
                          }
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
                      onClick={(e) =>
                        handleOpenExternalLink(e, result.releaseUrl!)
                      }
                      className="inline-flex items-center gap-1.5 rounded-md bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-950 transition-colors hover:bg-white"
                    >
                      {t("about.viewOnGithub")}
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
                {t("about.backToAbout")}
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
                {t("about.recheck")}
              </button>
            </div>
          </div>
        )}
    </Modal>
  );
}
