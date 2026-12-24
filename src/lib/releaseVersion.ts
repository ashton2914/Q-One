export type PreReleaseChannel = "alpha" | "beta";

export interface ParsedReleaseVersion {
  raw: string;
  /** SemVer string without leading 'v', e.g. "1.2.0" or "1.2.0-beta.1" */
  version: string;
  major: number;
  minor: number;
  patch: number;
  preChannel: PreReleaseChannel | null;
  preNumber: number | null;
  isPrerelease: boolean;
}

const STABLE_TAG_RE = /^v(\d+)\.(\d+)\.(\d+)$/;
const PRERELEASE_TAG_RE = /^v(\d+)\.(\d+)\.(\d+)-(alpha|beta)\.(\d+)$/;

/**
 * Strictly parses a Q-One release tag:
 * - Stable (main): `vX.Y.Z`
 * - Pre-release (dev): `vX.Y.Z-alpha.N` or `vX.Y.Z-beta.N`
 */
export function parseReleaseTag(tag: string): ParsedReleaseVersion | null {
  const trimmed = tag.trim();
  const stable = STABLE_TAG_RE.exec(trimmed);
  if (stable) {
    const major = Number(stable[1]);
    const minor = Number(stable[2]);
    const patch = Number(stable[3]);
    return {
      raw: trimmed,
      version: `${major}.${minor}.${patch}`,
      major,
      minor,
      patch,
      preChannel: null,
      preNumber: null,
      isPrerelease: false,
    };
  }

  const pre = PRERELEASE_TAG_RE.exec(trimmed);
  if (pre) {
    const major = Number(pre[1]);
    const minor = Number(pre[2]);
    const patch = Number(pre[3]);
    const preChannel = pre[4] as PreReleaseChannel;
    const preNumber = Number(pre[5]);
    return {
      raw: trimmed,
      version: `${major}.${minor}.${patch}-${preChannel}.${preNumber}`,
      major,
      minor,
      patch,
      preChannel,
      preNumber,
      isPrerelease: true,
    };
  }

  return null;
}

/** Parses a version string with or without a leading 'v'. */
export function parseVersionString(version: string): ParsedReleaseVersion | null {
  const trimmed = version.trim();
  if (!trimmed) return null;
  return parseReleaseTag(trimmed.startsWith("v") ? trimmed : `v${trimmed}`);
}

function channelRank(channel: PreReleaseChannel | null): number {
  if (channel === null) return 2; // stable > beta > alpha
  if (channel === "beta") return 1;
  return 0;
}

/** Returns negative if a < b, 0 if equal, positive if a > b. */
export function compareReleaseVersions(
  a: ParsedReleaseVersion,
  b: ParsedReleaseVersion,
): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  const rankDiff = channelRank(a.preChannel) - channelRank(b.preChannel);
  if (rankDiff !== 0) return rankDiff;
  return (a.preNumber ?? 0) - (b.preNumber ?? 0);
}

const WIX_BETA_OFFSET = 10000;

/**
 * Computes a Windows Installer (WiX MSI) compatible numeric version for a parsed release tag.
 *
 * MSI `ProductVersion` requires `major.minor.patch[.build]` with:
 * - `major <= 255`, `minor <= 255`, `patch <= 65535`, `build <= 65535`
 * - No non-numeric pre-release identifiers (e.g. `-alpha.1` is rejected by WiX).
 *
 * Returns `null` for stable releases (WiX derives `major.minor.patch` from `tauri.conf.json` `version`),
 * and `"major.minor.patch.build"` for pre-releases (`alpha.N -> N`, `beta.N -> 10000 + N`).
 */
export function computeWixVersion(parsed: ParsedReleaseVersion): string | null {
  if (parsed.major < 0 || parsed.major > 255) {
    throw new Error(`MSI major version must be between 0 and 255 (got ${parsed.major}).`);
  }
  if (parsed.minor < 0 || parsed.minor > 255) {
    throw new Error(`MSI minor version must be between 0 and 255 (got ${parsed.minor}).`);
  }
  if (parsed.patch < 0 || parsed.patch > 65535) {
    throw new Error(`MSI patch version must be between 0 and 65535 (got ${parsed.patch}).`);
  }

  if (!parsed.isPrerelease) {
    return null;
  }

  const preNum = parsed.preNumber ?? 0;
  let build: number;
  if (parsed.preChannel === "alpha") {
    if (preNum < 0 || preNum >= WIX_BETA_OFFSET) {
      throw new Error(
        `MSI alpha pre-release number must be between 0 and ${WIX_BETA_OFFSET - 1} (got ${preNum}).`,
      );
    }
    build = preNum;
  } else if (parsed.preChannel === "beta") {
    build = WIX_BETA_OFFSET + preNum;
    if (preNum < 0 || build > 65535) {
      throw new Error(
        `MSI beta pre-release number must be between 0 and ${65535 - WIX_BETA_OFFSET} (got ${preNum}).`,
      );
    }
  } else {
    throw new Error(`Unsupported pre-release channel "${String(parsed.preChannel)}" for MSI.`);
  }

  return `${parsed.major}.${parsed.minor}.${parsed.patch}.${build}`;
}

export interface TagValidationResult {
  valid: boolean;
  error?: string;
  parsed?: ParsedReleaseVersion;
  channel?: "main" | "dev";
}

/**
 * Validates that a release tag:
 * 1. Matches `vX.Y.Z` (on `main`) or `vX.Y.Z-(alpha|beta).N` (on `dev`)
 * 2. Belongs to a commit reachable from `main` or `dev`
 * 3. Satisfies monotonicity:
 *    - Pre-release tags (`dev`) must be strictly greater than all existing valid tags.
 *    - Stable tags (`main`) must be strictly greater than all existing stable tags and all
 *      existing tags in the same `major.minor` series (allowing `v0.2.1` on `main` even when
 *      `dev` already has `v0.3.0-alpha.N`).
 */
export function validateReleaseTag(params: {
  tag: string;
  branchesContainingTag: readonly string[];
  existingTags: readonly string[];
}): TagValidationResult {
  const parsed = parseReleaseTag(params.tag);
  if (!parsed) {
    return {
      valid: false,
      error: `Invalid tag "${params.tag}". Expected "vX.Y.Z" (for main) or "vX.Y.Z-alpha.N" / "vX.Y.Z-beta.N" (for dev).`,
    };
  }

  const branchSet = new Set(
    params.branchesContainingTag.map((b) => b.replace(/^origin\//, "").trim()),
  );
  const onMain = branchSet.has("main");
  const onDev = branchSet.has("dev");

  if (!onMain && !onDev) {
    return {
      valid: false,
      error: `Tag "${params.tag}" is not on "main" or "dev" branch (found: ${
        [...branchSet].join(", ") || "none"
      }).`,
    };
  }

  if (!parsed.isPrerelease && !onMain) {
    return {
      valid: false,
      error: `Stable tag "${params.tag}" must be tagged on the "main" branch (currently only on dev).`,
    };
  }

  if (parsed.isPrerelease && !onDev) {
    return {
      valid: false,
      error: `Pre-release tag "${params.tag}" must be tagged on the "dev" branch (currently only on main).`,
    };
  }

  // Monotonicity check:
  // - Pre-releases (dev) must strictly exceed all existing valid tags.
  // - Stable releases (main) must strictly exceed all existing stable tags and same-minor tags.
  let highestExisting: ParsedReleaseVersion | null = null;
  for (const rawExisting of params.existingTags) {
    if (rawExisting.trim() === parsed.raw) continue;
    const ex = parseReleaseTag(rawExisting);
    if (!ex) continue;
    const shouldCompare = parsed.isPrerelease
      ? true
      : !ex.isPrerelease || (ex.major === parsed.major && ex.minor === parsed.minor);
    if (!shouldCompare) continue;
    if (!highestExisting || compareReleaseVersions(ex, highestExisting) > 0) {
      highestExisting = ex;
    }
  }

  if (highestExisting && compareReleaseVersions(parsed, highestExisting) <= 0) {
    return {
      valid: false,
      error: `Tag "${parsed.raw}" is not greater than existing tag "${highestExisting.raw}". Versions must strictly increase.`,
    };
  }

  return {
    valid: true,
    parsed,
    channel: parsed.isPrerelease ? "dev" : "main",
  };
}

export interface GithubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface GithubReleaseItem {
  tag_name: string;
  name: string | null;
  body: string | null;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  assets: GithubReleaseAsset[];
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestTag: string | null;
  latestVersion: string | null;
  isPrerelease: boolean;
  hasUpdate: boolean;
  releaseUrl: string | null;
  releaseNotes: string;
  publishedAt: string | null;
  assets: GithubReleaseAsset[];
}

export function selectLatestGithubRelease(
  releases: readonly GithubReleaseItem[],
  currentVersion: string,
  includePreReleases: boolean,
): UpdateCheckResult {
  const currentParsed = parseVersionString(currentVersion);
  let best: { item: GithubReleaseItem; parsed: ParsedReleaseVersion } | null =
    null;

  for (const item of releases) {
    if (item.draft) continue;
    const parsed = parseReleaseTag(item.tag_name);
    if (!parsed) continue;
    const isPre = item.prerelease || parsed.isPrerelease;
    if (!includePreReleases && isPre) continue;
    if (!best || compareReleaseVersions(parsed, best.parsed) > 0) {
      best = { item, parsed };
    }
  }

  if (!best) {
    return {
      currentVersion,
      latestTag: null,
      latestVersion: null,
      isPrerelease: false,
      hasUpdate: false,
      releaseUrl: null,
      releaseNotes: "",
      publishedAt: null,
      assets: [],
    };
  }

  const hasUpdate = currentParsed
    ? compareReleaseVersions(best.parsed, currentParsed) > 0
    : true;

  return {
    currentVersion,
    latestTag: best.item.tag_name,
    latestVersion: best.parsed.version,
    isPrerelease: best.item.prerelease || best.parsed.isPrerelease,
    hasUpdate,
    releaseUrl: best.item.html_url,
    releaseNotes: (best.item.body ?? "").trim(),
    publishedAt: best.item.published_at,
    assets: best.item.assets ?? [],
  };
}
