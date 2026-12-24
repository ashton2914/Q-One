import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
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
import { Button, Modal } from "./ui";
import { useI18n } from "../contexts/I18nContext";
import {
  INITIAL_UPDATE_STATE,
  formatDownloadProgress,
  getUpdateBadgeTone,
  hasUpdateBadge,
  shouldAutoCheckForUpdates,
  type UpdateStateSnapshot,
} from "../lib/updateState";
import { openExternalUrl } from "../lib/tauriApi";

export type AboutModalMode = "about" | "update";

export interface AboutModalProps {
  open: boolean;
  initialMode: AboutModalMode;
  receivePreReleases: boolean;
  updateState?: UpdateStateSnapshot;
  onCheckForUpdates?: () => Promise<void>;
  onDownloadUpdate?: () => Promise<void>;
  onInstallUpdate?: () => Promise<void>;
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
  updateState = INITIAL_UPDATE_STATE,
  onCheckForUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onOpenPreferences,
  onClose,
}: AboutModalProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<AboutModalMode>(initialMode);
  const [localError, setLocalError] = useState<string | null>(null);

  const badgeTone = getUpdateBadgeTone(updateState);
  const showUpdateBadge = hasUpdateBadge(updateState);
  const checking = updateState.status === "checking";
  const downloading = updateState.status === "downloading";
  const installing = updateState.status === "installing";
  const ready = updateState.status === "ready";
  const available = updateState.status === "available";
  const hasUpdate = available || downloading || ready || installing;
  const displayError = localError ?? updateState.error;
  const progress = formatDownloadProgress(
    updateState.downloadedBytes,
    updateState.totalBytes,
  );

  const runUpdateCheck = useCallback(async () => {
    if (!onCheckForUpdates) return;
    setLocalError(null);
    try {
      await onCheckForUpdates();
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : typeof err === "string" && err.trim()
            ? err
            : t("about.failedCheckReleases"),
      );
    }
  }, [onCheckForUpdates, t]);

  const updateStatusRef = useRef(updateState.status);
  updateStatusRef.current = updateState.status;
  const runUpdateCheckRef = useRef(runUpdateCheck);
  runUpdateCheckRef.current = runUpdateCheck;

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setLocalError(null);
    if (
      initialMode === "update" &&
      shouldAutoCheckForUpdates(updateStatusRef.current)
    ) {
      void runUpdateCheckRef.current();
    }
  }, [open, initialMode]);

  const handleOpenExternalLink = useCallback(
    (e: MouseEvent<HTMLAnchorElement>, url: string) => {
      e.preventDefault();
      void openExternalUrl(url).catch((err) => {
        setLocalError(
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
                  if (shouldAutoCheckForUpdates(updateState.status)) {
                    void runUpdateCheck();
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-950 transition-colors hover:bg-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t("about.checkForUpdates")}
                {showUpdateBadge && (
                  <span
                    className={`ml-0.5 h-2 w-2 rounded-full ${
                      badgeTone === "ready" ? "bg-emerald-500" : "bg-blue-500"
                    }`}
                  />
                )}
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
            ) : displayError && !hasUpdate ? (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <div className="font-medium">{t("about.unableToCheck")}</div>
                <div className="mt-1 font-mono text-[11px] text-rose-300/80">
                  {displayError}
                </div>
              </div>
            ) : updateState.status === "upToDate" && !updateState.latestTag ? (
              <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-4 text-center text-xs text-neutral-400">
                {t("about.noReleasesYet")}
              </div>
            ) : updateState.status === "upToDate" ? (
              <div className="flex items-center gap-3 rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-3.5 text-xs">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <div className="font-medium text-emerald-200">
                    {t("about.upToDate")}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-neutral-400">
                    {t("about.latestAvailable", {
                      tag: updateState.latestTag ?? "",
                    })}
                  </div>
                </div>
              </div>
            ) : hasUpdate ? (
              <div
                className={`space-y-3 rounded-lg border p-3.5 text-xs ${
                  ready || installing
                    ? "border-emerald-500/40 bg-emerald-950/20"
                    : "border-blue-500/40 bg-blue-950/20"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-neutral-100">
                      {ready || installing
                        ? t("about.readyToInstall")
                        : downloading
                          ? t("about.downloadingUpdate")
                          : t("about.updateAvailable")}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                        ready || installing
                          ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                          : "border-blue-400/50 bg-blue-500/15 text-blue-200"
                      }`}
                    >
                      {updateState.latestTag}
                    </span>
                    {updateState.isPrerelease && (
                      <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                        {t("about.prereleaseBadge")}
                      </span>
                    )}
                  </div>
                </div>

                {displayError && (
                  <div className="rounded border border-rose-500/40 bg-rose-950/30 p-2 font-mono text-[11px] text-rose-200">
                    {displayError}
                  </div>
                )}

                {downloading && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between font-mono text-[11px] text-neutral-300">
                      <span>{t("about.downloadingProgress")}</span>
                      <span>{progress.label}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-800">
                      <div
                        className="h-full rounded-full bg-blue-400 transition-all duration-150"
                        style={{
                          width: `${progress.percent ?? 100}%`,
                          opacity: progress.percent === null ? 0.6 : 1,
                        }}
                      />
                    </div>
                  </div>
                )}

                {updateState.releaseNotes && (
                  <div className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded border border-neutral-800 bg-neutral-950/80 p-2 font-mono text-[10px] leading-relaxed text-neutral-300">
                    {updateState.releaseNotes}
                  </div>
                )}

                {!updateState.canAutoInstall && updateState.assets.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-neutral-400">
                      {t("about.downloads")}
                    </div>
                    <div className="flex flex-col gap-1">
                      {updateState.assets.map((asset) => (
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

                <div className="flex items-center justify-end gap-2 pt-1">
                  {updateState.releaseUrl && (
                    <a
                      href={updateState.releaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) =>
                        handleOpenExternalLink(e, updateState.releaseUrl!)
                      }
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        ready || installing || (available && updateState.canAutoInstall)
                          ? "border border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-neutral-600 hover:bg-neutral-800"
                          : "bg-neutral-100 text-neutral-950 hover:bg-white"
                      }`}
                    >
                      {t("about.viewOnGithub")}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  {available && updateState.canAutoInstall && onDownloadUpdate && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setLocalError(null);
                        void onDownloadUpdate().catch((err) => {
                          setLocalError(
                            err instanceof Error ? err.message : String(err),
                          );
                        });
                      }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t("about.downloadUpdate")}
                    </Button>
                  )}
                  {(ready || installing) && onInstallUpdate && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={installing}
                      onClick={() => {
                        setLocalError(null);
                        void onInstallUpdate().catch((err) => {
                          setLocalError(
                            err instanceof Error ? err.message : String(err),
                          );
                        });
                      }}
                    >
                      {installing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      {installing
                        ? t("about.installingUpdate")
                        : t("about.restartAndUpdate")}
                    </Button>
                  )}
                </div>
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
                disabled={checking || downloading || installing}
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
