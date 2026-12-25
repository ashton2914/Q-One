export type ClientPlatform = "macos" | "windows" | "other";

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

export interface GitHubRelease {
  tag_name: string;
  html_url: string;
  prerelease?: boolean;
  draft?: boolean;
  assets: GitHubReleaseAsset[];
}

export interface SelectedDownload {
  url: string;
  versionLabel: string | null;
  platformLabel: string;
  assetName: string | null;
}

export interface ReleaseChannels {
  stable: SelectedDownload;
  prerelease: SelectedDownload | null;
}

export const RELEASES_PAGE_URL = "https://github.com/ashton2914/Q-One/releases";
export const LATEST_RELEASE_PAGE_URL =
  "https://github.com/ashton2914/Q-One/releases/latest";
export const LATEST_RELEASE_API_URL =
  "https://api.github.com/repos/ashton2914/Q-One/releases/latest";
export const RELEASES_LIST_API_URL =
  "https://api.github.com/repos/ashton2914/Q-One/releases?per_page=20";
export const JSDELIVR_TAGS_API_URL =
  "https://data.jsdelivr.com/v1/packages/gh/ashton2914/Q-One";

const SEMVER_TAG_RE =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/;
const NUMERIC_IDENT_RE = /^\d+$/;

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemverTag(tag: string): ParsedSemver | null {
  const match = SEMVER_TAG_RE.exec(tag.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

/**
 * Compare two release tags using SemVer 2.0.0 §11 precedence
 * (numeric pre-release identifiers so `beta.10` > `beta.9`).
 */
export function compareReleaseTags(a: string, b: string): number {
  const pa = parseSemverTag(a);
  const pb = parseSemverTag(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;

  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.min(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const segA = aPre[i];
    const segB = bPre[i];
    if (segA === segB) continue;

    const numA = NUMERIC_IDENT_RE.test(segA);
    const numB = NUMERIC_IDENT_RE.test(segB);
    if (numA && numB) return Number(segA) - Number(segB);
    if (numA !== numB) return numA ? -1 : 1;
    return segA < segB ? -1 : 1;
  }

  return aPre.length - bPre.length;
}

/**
 * Pick the highest-SemVer release matching `predicate`, preserving the earlier
 * element on ties.
 */
export function pickLatestRelease<
  T extends Pick<GitHubRelease, "tag_name" | "draft" | "prerelease">,
>(releases: T[], predicate: (release: T) => boolean): T | null {
  let best: T | null = null;
  for (const candidate of releases) {
    if (!predicate(candidate)) continue;
    if (!best || compareReleaseTags(candidate.tag_name, best.tag_name) > 0) {
      best = candidate;
    }
  }
  return best;
}

export function detectPlatform(userAgent: string): ClientPlatform {
  const ua = userAgent.toLowerCase();
  if (ua.includes("macintosh") || ua.includes("mac os")) {
    return "macos";
  }
  if (ua.includes("windows") || ua.includes("win64") || ua.includes("win32")) {
    return "windows";
  }
  return "other";
}

export function getPlatformButtonLabel(platform: ClientPlatform): string {
  switch (platform) {
    case "macos":
      return "Download for macOS";
    case "windows":
      return "Download for Windows";
    default:
      return "Download";
  }
}

export function selectReleaseDownload(
  release: GitHubRelease | null,
  platform: ClientPlatform,
  fallbackUrl: string = LATEST_RELEASE_PAGE_URL,
): SelectedDownload {
  const platformLabel = getPlatformButtonLabel(platform);
  if (!release) {
    return {
      url: fallbackUrl,
      versionLabel: null,
      platformLabel,
      assetName: null,
    };
  }

  let matchedAsset: GitHubReleaseAsset | undefined;
  if (platform === "macos") {
    matchedAsset = release.assets.find((a) => a.name.toLowerCase().endsWith(".dmg"));
  } else if (platform === "windows") {
    matchedAsset =
      release.assets.find((a) => a.name.toLowerCase().endsWith(".msi")) ??
      release.assets.find((a) => a.name.toLowerCase().endsWith(".exe"));
  }

  return {
    url: matchedAsset?.browser_download_url ?? release.html_url ?? fallbackUrl,
    versionLabel: release.tag_name || null,
    platformLabel,
    assetName: matchedAsset?.name ?? null,
  };
}

export function selectReleaseChannels(
  latestStable: GitHubRelease | null,
  recentReleases: GitHubRelease[],
  platform: ClientPlatform,
): ReleaseChannels {
  const stableRelease =
    (latestStable && !latestStable.draft && !latestStable.prerelease
      ? latestStable
      : null) ??
    pickLatestRelease(recentReleases, (r) => !r.draft && !r.prerelease);

  const prereleaseRelease = pickLatestRelease(
    recentReleases,
    (r) => !r.draft && Boolean(r.prerelease),
  );

  const showPrerelease =
    prereleaseRelease !== null &&
    (!stableRelease ||
      compareReleaseTags(prereleaseRelease.tag_name, stableRelease.tag_name) > 0);

  return {
    stable: selectReleaseDownload(stableRelease, platform, LATEST_RELEASE_PAGE_URL),
    prerelease: showPrerelease
      ? selectReleaseDownload(prereleaseRelease, platform, RELEASES_PAGE_URL)
      : null,
  };
}

export function parseJsDelivrReleases(payload: unknown): {
  stable: GitHubRelease | null;
  recent: GitHubRelease[];
} {
  if (!payload || typeof payload !== "object") {
    return { stable: null, recent: [] };
  }
  const versions = (payload as { versions?: unknown }).versions;
  if (!Array.isArray(versions)) {
    return { stable: null, recent: [] };
  }

  const recent: GitHubRelease[] = [];
  for (const item of versions) {
    const raw =
      item && typeof item === "object"
        ? (item as { version?: unknown }).version
        : null;
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!parseSemverTag(trimmed)) continue;
    const tag = trimmed.startsWith("v") ? trimmed : `v${trimmed}`;
    recent.push({
      tag_name: tag,
      html_url: `https://github.com/ashton2914/Q-One/releases/tag/${tag}`,
      prerelease: tag.includes("-"),
      draft: false,
      assets: [],
    });
  }

  const stable = pickLatestRelease(recent, (r) => !r.prerelease);
  return { stable, recent };
}
