import type { GithubReleaseAsset } from "./releaseVersion";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "ready"
  | "installing"
  | "upToDate"
  | "error";

export interface UpdateStateSnapshot {
  status: UpdateStatus;
  currentVersion: string;
  latestTag: string | null;
  latestVersion: string | null;
  isPrerelease: boolean;
  releaseNotes: string;
  releaseUrl: string | null;
  publishedAt: string | null;
  assets: GithubReleaseAsset[];
  downloadedBytes: number;
  totalBytes: number | null;
  canAutoInstall: boolean;
  error: string | null;
}

export const INITIAL_UPDATE_STATE: UpdateStateSnapshot = {
  status: "idle",
  currentVersion: "",
  latestTag: null,
  latestVersion: null,
  isPrerelease: false,
  releaseNotes: "",
  releaseUrl: null,
  publishedAt: null,
  assets: [],
  downloadedBytes: 0,
  totalBytes: null,
  canAutoInstall: false,
  error: null,
};

export type UpdateBadgeTone = "ready" | "available" | null;

export function getUpdateBadgeTone(
  snapshot: UpdateStateSnapshot | undefined,
): UpdateBadgeTone {
  if (!snapshot) return null;
  if (snapshot.status === "ready" || snapshot.status === "installing") {
    return "ready";
  }
  if (snapshot.status === "available" || snapshot.status === "downloading") {
    return "available";
  }
  return null;
}

export function hasUpdateBadge(
  snapshot: UpdateStateSnapshot | undefined,
): boolean {
  return getUpdateBadgeTone(snapshot) !== null;
}

/**
 * Returns whether opening the update view should automatically trigger a check.
 */
export function shouldAutoCheckForUpdates(status: UpdateStatus): boolean {
  return status === "idle" || status === "upToDate" || status === "error";
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function formatDownloadProgress(
  downloadedBytes: number,
  totalBytes: number | null,
): { percent: number | null; label: string } {
  const safeDownloaded = Math.max(0, downloadedBytes);
  if (totalBytes !== null && Number.isFinite(totalBytes) && totalBytes > 0) {
    const percent = Math.min(100, Math.round((safeDownloaded / totalBytes) * 100));
    return {
      percent,
      label: `${formatByteSize(safeDownloaded)} / ${formatByteSize(totalBytes)} (${percent}%)`,
    };
  }
  return {
    percent: null,
    label: formatByteSize(safeDownloaded),
  };
}
