#!/usr/bin/env node
/**
 * Q-One Local Release Build Script
 *
 * Targets:
 *   --target macos-arm64  -> aarch64-apple-darwin (Apple Silicon macOS)
 *   --target windows-x64  -> x86_64-pc-windows-msvc (Windows x86_64)
 *
 * Usage:
 *   npm run release:mac -- --tag v0.2.0 --sync-version
 *   npm run release:win -- --tag v0.2.0-beta.1 --sync-version
 */

import { execSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readManifestVersions, validateRelease } from "./release-validate.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const TARGET_MAP = {
  "macos-arm64": {
    triple: "aarch64-apple-darwin",
    hostPlatform: "darwin",
    label: "macOS (Apple Silicon / arm64)",
    bundleDir: "target/aarch64-apple-darwin/release/bundle",
  },
  "windows-x64": {
    triple: "x86_64-pc-windows-msvc",
    hostPlatform: "win32",
    label: "Windows (x86_64)",
    bundleDir: "target/x86_64-pc-windows-msvc/release/bundle",
  },
};

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd: ROOT, stdio: "inherit" });
}

const args = process.argv.slice(2);
let targetKey = os.platform() === "win32" ? "windows-x64" : "macos-arm64";
let tag = null;
let syncVersion = false;
let skipTests = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--target" && args[i + 1]) {
    targetKey = args[++i];
  } else if (args[i] === "--tag" && args[i + 1]) {
    tag = args[++i];
  } else if (args[i] === "--sync-version") {
    syncVersion = true;
  } else if (args[i] === "--skip-tests") {
    skipTests = true;
  }
}

const target = TARGET_MAP[targetKey];
if (!target) {
  console.error(
    `Unknown target "${targetKey}". Supported targets: ${Object.keys(TARGET_MAP).join(", ")}`,
  );
  process.exit(1);
}

if (os.platform() !== target.hostPlatform) {
  console.error(
    `Cannot natively build ${target.label} on host platform "${os.platform()}".\n` +
      `Run this script on a ${target.hostPlatform === "darwin" ? "macOS" : "Windows"} machine or push a valid tag to build via GitHub Actions.`,
  );
  process.exit(1);
}

if (!tag) {
  tag = `v${readManifestVersions().packageJson}`;
}

console.log(`[build-release] Validating release tag "${tag}" for ${target.label}...`);
let validated;
try {
  validated = validateRelease({
    tag,
    ref: "HEAD",
    syncVersion,
    checkManifests: true,
  });
} catch (err) {
  console.error(`[build-release] Validation failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

console.log(
  `[build-release] Validated: tag=${validated.tag} version=${validated.version} channel=${validated.channel}`,
);

if (!skipTests) {
  run("npm test");
  run("npm run build");
  run("cargo test --manifest-path src-tauri/Cargo.toml");
}

run(`npx tauri build --target ${target.triple}`);

if (target.hostPlatform === "darwin") {
  run(`node scripts/inject-dmg-terms.mjs --dmg-dir "${path.join(target.bundleDir, "dmg")}"`);
}

console.log(
  `\n[build-release] Build complete for ${target.label} (${validated.tag})!\n` +
    `Artifacts directory: ${path.join(ROOT, target.bundleDir)}`,
);
