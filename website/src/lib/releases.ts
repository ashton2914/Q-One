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
  prerelease: SelectedDownload;
}

export const RELEASES_PAGE_URL = "https://github.com/ashton2914/Q-One/releases";
export const LATEST_RELEASE_PAGE_URL =
  "https://github.com/ashton2914/Q-One/releases/latest";
export const LATEST_RELEASE_API_URL =
  "https://api.github.com/repos/ashton2914/Q-One/releases/latest";
export const RELEASES_LIST_API_URL =
  "https://api.github.com/repos/ashton2914/Q-One/releases?per_page=20";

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
    recentReleases.find((r) => !r.draft && !r.prerelease) ??
    null;

  const prereleaseRelease =
    recentReleases.find((r) => !r.draft && r.prerelease) ?? null;

  return {
    stable: selectReleaseDownload(stableRelease, platform, LATEST_RELEASE_PAGE_URL),
    prerelease: selectReleaseDownload(prereleaseRelease, platform, RELEASES_PAGE_URL),
  };
}
