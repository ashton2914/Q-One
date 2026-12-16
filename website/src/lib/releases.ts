export type ClientPlatform = "macos" | "windows" | "other";

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

export interface GitHubRelease {
  tag_name: string;
  html_url: string;
  assets: GitHubReleaseAsset[];
}

export interface SelectedDownload {
  url: string;
  versionLabel: string | null;
  platformLabel: string;
  assetName: string | null;
}

export const RELEASES_PAGE_URL = "https://github.com/ashton2914/Q-One/releases";
export const LATEST_RELEASE_PAGE_URL =
  "https://github.com/ashton2914/Q-One/releases/latest";
export const LATEST_RELEASE_API_URL =
  "https://api.github.com/repos/ashton2914/Q-One/releases/latest";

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
      return "Download Latest";
  }
}

export function selectReleaseDownload(
  release: GitHubRelease | null,
  platform: ClientPlatform,
): SelectedDownload {
  const platformLabel = getPlatformButtonLabel(platform);
  if (!release) {
    return {
      url: LATEST_RELEASE_PAGE_URL,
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
    url: matchedAsset?.browser_download_url ?? release.html_url ?? LATEST_RELEASE_PAGE_URL,
    versionLabel: release.tag_name || null,
    platformLabel,
    assetName: matchedAsset?.name ?? null,
  };
}
