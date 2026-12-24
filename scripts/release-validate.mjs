#!/usr/bin/env node
/**
 * Q-One Release Tag & Version Consistency Validator
 *
 * Enforces:
 * 1. Tag format:
 *    - `main` branch: `vX.Y.Z` (stable)
 *    - `dev` branch: `vX.Y.Z-alpha.N` or `vX.Y.Z-beta.N` (pre-release)
 * 2. Branch containment: commit must be on `main` or `dev`.
 * 3. Monotonicity:
 *    - `dev` pre-release tags must be strictly greater than all previous valid `v*` tags.
 *    - `main` stable tags must be strictly greater than all previous stable tags and all
 *      previous tags in the same `major.minor` series (allowing parallel `0.2.x` hotfixes
 *      after `0.3.0-alpha.N` tags exist on `dev`).
 * 4. Manifest consistency: `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`
 *    must match the tag version (or can be synced automatically with `--sync-version`).
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const STABLE_RE = /^v(\d+)\.(\d+)\.(\d+)$/;
const PRE_RE = /^v(\d+)\.(\d+)\.(\d+)-(alpha|beta)\.(\d+)$/;
const WIX_BETA_OFFSET = 10000;

export function parseReleaseTag(tag) {
  const trimmed = String(tag ?? "").trim();
  const s = STABLE_RE.exec(trimmed);
  if (s) {
    return {
      raw: trimmed,
      version: `${Number(s[1])}.${Number(s[2])}.${Number(s[3])}`,
      major: Number(s[1]),
      minor: Number(s[2]),
      patch: Number(s[3]),
      preChannel: null,
      preNumber: null,
      isPrerelease: false,
    };
  }
  const p = PRE_RE.exec(trimmed);
  if (p) {
    return {
      raw: trimmed,
      version: `${Number(p[1])}.${Number(p[2])}.${Number(p[3])}-${p[4]}.${Number(p[5])}`,
      major: Number(p[1]),
      minor: Number(p[2]),
      patch: Number(p[3]),
      preChannel: p[4],
      preNumber: Number(p[5]),
      isPrerelease: true,
    };
  }
  return null;
}

export function compareVersions(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  const rank = (c) => (c === null ? 2 : c === "beta" ? 1 : 0);
  const rDiff = rank(a.preChannel) - rank(b.preChannel);
  if (rDiff !== 0) return rDiff;
  return (a.preNumber ?? 0) - (b.preNumber ?? 0);
}

/**
 * Computes a Windows Installer (WiX MSI) compatible numeric version (`major.minor.patch.build`)
 * for pre-release tags so `tauri build` can bundle `.msi` installers while keeping full SemVer
 * pre-release strings (`0.2.0-alpha.1`) in `package.json`, `Cargo.toml`, and `tauri.conf.json`.
 *
 * Returns `null` for stable tags (WiX derives `major.minor.patch` from `tauri.conf.json` `version`).
 */
export function computeWixVersion(parsed) {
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
  let build;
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

function runGit(cmd) {
  return execSync(cmd, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

export function getBranchesContainingRef(ref) {
  const out = runGit(`git branch -a --contains "${ref}"`);
  return out
    .split(/\r?\n/)
    .map((line) => line.replace(/^\*\s*/, "").trim())
    .filter((line) => line && !line.includes("HEAD detached") && !line.includes("->"))
    .map((line) => line.replace(/^remotes\/origin\//, "").replace(/^origin\//, ""));
}

export function getExistingTags() {
  try {
    const out = runGit("git tag -l 'v*'");
    return out ? out.split(/\r?\n/).map((t) => t.trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function readManifestVersions({ root = ROOT } = {}) {
  const pkgPath = path.join(root, "package.json");
  const tauriPath = path.join(root, "src-tauri", "tauri.conf.json");
  const cargoPath = path.join(root, "src-tauri", "Cargo.toml");

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const tauri = JSON.parse(fs.readFileSync(tauriPath, "utf8"));
  const cargoRaw = fs.readFileSync(cargoPath, "utf8");
  const cargoMatch = cargoRaw.match(/^version\s*=\s*"([^"]+)"/m);

  return {
    packageJson: pkg.version ?? "",
    tauriConf: tauri.version ?? "",
    cargoToml: cargoMatch ? cargoMatch[1] : "",
    wixVersion: tauri.bundle?.windows?.wix?.version ?? null,
  };
}

export function syncManifestVersions(version, { root = ROOT } = {}) {
  const pkgPath = path.join(root, "package.json");
  const tauriPath = path.join(root, "src-tauri", "tauri.conf.json");
  const cargoPath = path.join(root, "src-tauri", "Cargo.toml");

  const parsed = parseReleaseTag(version.startsWith("v") ? version : `v${version}`);
  const wixVersion = parsed ? computeWixVersion(parsed) : null;

  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  pkg.version = version;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

  const tauri = JSON.parse(fs.readFileSync(tauriPath, "utf8"));
  tauri.version = version;
  if (wixVersion) {
    tauri.bundle = tauri.bundle ?? {};
    tauri.bundle.windows = tauri.bundle.windows ?? {};
    tauri.bundle.windows.wix = tauri.bundle.windows.wix ?? {};
    tauri.bundle.windows.wix.version = wixVersion;
  } else if (tauri.bundle?.windows?.wix && "version" in tauri.bundle.windows.wix) {
    delete tauri.bundle.windows.wix.version;
    if (Object.keys(tauri.bundle.windows.wix).length === 0) {
      delete tauri.bundle.windows.wix;
    }
    if (Object.keys(tauri.bundle.windows).length === 0) {
      delete tauri.bundle.windows;
    }
  }
  fs.writeFileSync(tauriPath, `${JSON.stringify(tauri, null, 2)}\n`, "utf8");

  const cargoRaw = fs.readFileSync(cargoPath, "utf8");
  const nextCargo = cargoRaw.replace(
    /^version\s*=\s*"[^"]+"/m,
    `version = "${version}"`,
  );
  fs.writeFileSync(cargoPath, nextCargo, "utf8");
}

export function validateMonotonicity(parsed, existingTags) {
  let highest = null;
  for (const existing of existingTags) {
    if (existing.trim() === parsed.raw) continue;
    const exParsed = parseReleaseTag(existing);
    if (!exParsed) continue;
    const shouldCompare = parsed.isPrerelease
      ? true
      : !exParsed.isPrerelease ||
        (exParsed.major === parsed.major && exParsed.minor === parsed.minor);
    if (!shouldCompare) continue;
    if (!highest || compareVersions(exParsed, highest) > 0) {
      highest = exParsed;
    }
  }

  if (highest && compareVersions(parsed, highest) <= 0) {
    throw new Error(
      `Tag "${parsed.raw}" must be strictly greater than the highest existing tag "${highest.raw}".`,
    );
  }
}

export function validateRelease({
  tag,
  ref = "HEAD",
  syncVersion = false,
  checkManifests = true,
}) {
  const parsed = parseReleaseTag(tag);
  if (!parsed) {
    throw new Error(
      `Invalid tag "${tag}". Expected "vX.Y.Z" (for main) or "vX.Y.Z-alpha.N" / "vX.Y.Z-beta.N" (for dev).`,
    );
  }

  // Validate MSI numeric bounds early (fails fast in validate job before platform builds)
  const expectedWixVersion = computeWixVersion(parsed);

  const branches = getBranchesContainingRef(ref);
  const branchSet = new Set(branches);
  const onMain = branchSet.has("main");
  const onDev = branchSet.has("dev");

  if (!onMain && !onDev) {
    throw new Error(
      `Commit "${ref}" for tag "${tag}" is not on "main" or "dev" (found branches: ${
        [...branchSet].join(", ") || "none"
      }).`,
    );
  }

  if (!parsed.isPrerelease && !onMain) {
    throw new Error(
      `Stable tag "${tag}" must be created on the "main" branch (currently only reachable from dev).`,
    );
  }

  if (parsed.isPrerelease && !onDev) {
    throw new Error(
      `Pre-release tag "${tag}" must be created on the "dev" branch (currently only reachable from main).`,
    );
  }

  // Strictly increasing version guard (supports parallel stable maintenance on main)
  validateMonotonicity(parsed, getExistingTags());

  if (syncVersion) {
    syncManifestVersions(parsed.version);
  }

  if (checkManifests) {
    const versions = readManifestVersions();
    const mismatches = [];
    if (versions.packageJson !== parsed.version) {
      mismatches.push(`package.json (${versions.packageJson})`);
    }
    if (versions.tauriConf !== parsed.version) {
      mismatches.push(`src-tauri/tauri.conf.json (${versions.tauriConf})`);
    }
    if (versions.cargoToml !== parsed.version) {
      mismatches.push(`src-tauri/Cargo.toml (${versions.cargoToml})`);
    }
    if (expectedWixVersion && versions.wixVersion !== expectedWixVersion) {
      mismatches.push(
        `src-tauri/tauri.conf.json bundle.windows.wix.version (${versions.wixVersion ?? "unset"}, expected "${expectedWixVersion}")`,
      );
    }
    if (!expectedWixVersion && versions.wixVersion) {
      mismatches.push(
        `src-tauri/tauri.conf.json bundle.windows.wix.version (${versions.wixVersion}, expected unset for stable release)`,
      );
    }
    if (mismatches.length > 0) {
      throw new Error(
        `Version mismatch against tag "${parsed.raw}" (expected "${parsed.version}"): ${mismatches.join(", ")}. Run with --sync-version to align manifests.`,
      );
    }
  }

  return {
    tag: parsed.raw,
    version: parsed.version,
    wixVersion: expectedWixVersion,
    isPrerelease: parsed.isPrerelease,
    channel: parsed.isPrerelease ? "dev" : "main",
  };
}

// CLI entrypoint
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let tag = null;
  let ref = null;
  let syncVersion = false;
  let skipManifestCheck = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--tag" && args[i + 1]) {
      tag = args[++i];
    } else if (args[i] === "--ref" && args[i + 1]) {
      ref = args[++i];
    } else if (args[i] === "--sync-version") {
      syncVersion = true;
    } else if (args[i] === "--skip-manifest-check") {
      skipManifestCheck = true;
    }
  }

  if (!tag) {
    const pkgVersion = readManifestVersions().packageJson;
    tag = `v${pkgVersion}`;
  }

  // If tag already exists in git, check the tag commit; otherwise check HEAD
  let resolvedRef = ref ?? "HEAD";
  if (!ref) {
    try {
      runGit(`git rev-parse -q --verify "refs/tags/${tag}"`);
      resolvedRef = `refs/tags/${tag}`;
    } catch {
      resolvedRef = "HEAD";
    }
  }

  try {
    const result = validateRelease({
      tag,
      ref: resolvedRef,
      syncVersion,
      checkManifests: !skipManifestCheck,
    });
    console.log(
      `[release-validate] OK: tag=${result.tag} version=${result.version} channel=${result.channel} prerelease=${result.isPrerelease}`,
    );
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(
        process.env.GITHUB_OUTPUT,
        `tag=${result.tag}\nversion=${result.version}\nchannel=${result.channel}\nprerelease=${result.isPrerelease}\n`,
        "utf8",
      );
    }
  } catch (err) {
    console.error(`[release-validate] FAILED: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
