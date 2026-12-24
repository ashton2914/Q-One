#!/usr/bin/env node
/**
 * Generates Tauri updater `latest.json` manifest from signed release artifacts.
 *
 * Expects `.sig` files adjacent to `.app.tar.gz` (macOS arm64) and `-setup.exe` (Windows x64).
 * Exits cleanly without writing if no `.sig` files are present (e.g. signing key not configured).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function normalizeManifestVersion(tag) {
  const trimmed = String(tag ?? "").trim();
  return trimmed.startsWith("v") ? trimmed.slice(1) : trimmed;
}

export function buildUpdaterManifest({
  tag,
  version,
  notes = "",
  pubDate = new Date().toISOString(),
  repo = "ashton2914/Q-One",
  files,
}) {
  const resolvedTag = String(tag ?? "").trim();
  if (!resolvedTag) {
    throw new Error("Missing release tag for updater manifest.");
  }
  const resolvedVersion = normalizeManifestVersion(version ?? resolvedTag);
  const platforms = {};

  for (const [filename, sig] of Object.entries(files)) {
    const signature = String(sig ?? "").trim();
    if (!signature) continue;

    let platformKey = null;
    if (filename.endsWith(".app.tar.gz")) {
      platformKey = "darwin-aarch64";
    } else if (filename.endsWith("-setup.exe") || filename.endsWith(".exe")) {
      platformKey = "windows-x86_64";
    }

    if (!platformKey) continue;

    platforms[platformKey] = {
      signature,
      url: `https://github.com/${repo}/releases/download/${encodeURIComponent(resolvedTag)}/${encodeURIComponent(filename)}`,
    };
  }

  if (Object.keys(platforms).length === 0) {
    return null;
  }

  return {
    version: resolvedVersion,
    notes: String(notes ?? ""),
    pub_date: pubDate,
    platforms,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  let tag = "";
  let artifactsDir = "artifacts";
  let outputPath = "artifacts/latest.json";
  let repo = "ashton2914/Q-One";
  let notes = "";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--tag" && args[i + 1]) {
      tag = args[++i];
    } else if (args[i] === "--artifacts-dir" && args[i + 1]) {
      artifactsDir = args[++i];
    } else if (args[i] === "--output" && args[i + 1]) {
      outputPath = args[++i];
    } else if (args[i] === "--repo" && args[i + 1]) {
      repo = args[++i];
    } else if (args[i] === "--notes" && args[i + 1]) {
      notes = args[++i];
    }
  }

  if (!fs.existsSync(artifactsDir)) {
    console.warn(`[generate-updater-manifest] Artifacts directory not found: ${artifactsDir}; skipping.`);
    return;
  }

  const entries = fs.readdirSync(artifactsDir);
  const files = {};
  for (const entry of entries) {
    if (!entry.endsWith(".sig")) continue;
    const artifactName = entry.slice(0, -4);
    if (!entries.includes(artifactName)) continue;
    const sigContent = fs.readFileSync(path.join(artifactsDir, entry), "utf8").trim();
    if (sigContent) {
      files[artifactName] = sigContent;
    }
  }

  const manifest = buildUpdaterManifest({ tag, notes, repo, files });
  if (!manifest) {
    console.warn("[generate-updater-manifest] No signed updater artifacts (.sig) found; skipping latest.json.");
    return;
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(
    `[generate-updater-manifest] Wrote ${outputPath} for ${tag} (${Object.keys(manifest.platforms).join(", ")})`,
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli();
}
