#!/usr/bin/env node
/**
 * Inject Q-One Desktop Terms & MIT License text file into macOS .dmg root.
 *
 * Usage:
 *   node scripts/inject-dmg-terms.mjs --dmg-dir <dir> [--terms <path>] [--target-name <name>]
 *   node scripts/inject-dmg-terms.mjs --dmg <file.dmg> [--terms <path>] [--target-name <name>]
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

export function parseArgs(argv) {
  let dmgDir = null;
  let dmgFile = null;
  let termsPath = path.join(ROOT, "TERMS-AND-LICENSE.txt");
  let targetName = "TERMS-AND-LICENSE.txt";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dmg-dir" && argv[i + 1]) {
      dmgDir = path.resolve(argv[++i]);
    } else if (arg === "--dmg" && argv[i + 1]) {
      dmgFile = path.resolve(argv[++i]);
    } else if (arg === "--terms" && argv[i + 1]) {
      termsPath = path.resolve(argv[++i]);
    } else if (arg === "--target-name" && argv[i + 1]) {
      targetName = argv[++i];
    }
  }

  return { dmgDir, dmgFile, termsPath, targetName };
}

export function findDmgFiles({ dmgDir, dmgFile }) {
  if (dmgFile) {
    if (!fs.existsSync(dmgFile)) {
      throw new Error(`DMG file not found: ${dmgFile}`);
    }
    return [dmgFile];
  }
  if (!dmgDir) {
    throw new Error("Either --dmg-dir or --dmg must be provided.");
  }
  if (!fs.existsSync(dmgDir)) {
    throw new Error(`DMG directory not found: ${dmgDir}`);
  }
  const entries = fs.readdirSync(dmgDir, { withFileTypes: true });
  const dmgs = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".dmg"))
    .map((entry) => path.join(dmgDir, entry.name))
    .sort();
  if (dmgs.length === 0) {
    throw new Error(`No .dmg files found in ${dmgDir}`);
  }
  return dmgs;
}

export function buildInjectPlan({ dmgPath, tmpDir, targetName }) {
  const baseName = path.basename(dmgPath, ".dmg");
  const rwDmgPath = path.join(tmpDir, `${baseName}-rw.dmg`);
  const mountDir = path.join(tmpDir, "mnt");
  const outDmgPath = path.join(tmpDir, `${baseName}-out.dmg`);
  const destTermsPath = path.join(mountDir, targetName);
  return { rwDmgPath, mountDir, outDmgPath, destTermsPath };
}

function defaultRunHdiutil(args) {
  execFileSync("hdiutil", args, { stdio: "inherit" });
}

export function injectTermsIntoDmg(
  dmgPath,
  termsPath,
  {
    targetName = "TERMS-AND-LICENSE.txt",
    runHdiutil = defaultRunHdiutil,
    tmpBaseDir = os.tmpdir(),
    platform = process.platform,
  } = {},
) {
  if (platform !== "darwin") {
    throw new Error(`injectTermsIntoDmg only supports macOS (darwin), got "${platform}".`);
  }
  if (!fs.existsSync(termsPath)) {
    throw new Error(`Terms file not found: ${termsPath}`);
  }
  if (!fs.existsSync(dmgPath)) {
    throw new Error(`DMG file not found: ${dmgPath}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(tmpBaseDir, "qone-dmg-"));
  const { rwDmgPath, mountDir, outDmgPath, destTermsPath } = buildInjectPlan({
    dmgPath,
    tmpDir,
    targetName,
  });

  let mounted = false;
  try {
    fs.mkdirSync(mountDir, { recursive: true });
    runHdiutil(["convert", dmgPath, "-format", "UDRW", "-o", rwDmgPath]);
    runHdiutil([
      "attach",
      "-readwrite",
      "-noverify",
      "-noautoopen",
      "-nobrowse",
      "-mountpoint",
      mountDir,
      rwDmgPath,
    ]);
    mounted = true;

    fs.copyFileSync(termsPath, destTermsPath);

    try {
      runHdiutil(["detach", mountDir]);
    } catch {
      runHdiutil(["detach", "-force", mountDir]);
    }
    mounted = false;

    runHdiutil([
      "convert",
      rwDmgPath,
      "-format",
      "UDZO",
      "-imagekey",
      "zlib-level=9",
      "-o",
      outDmgPath,
    ]);

    fs.copyFileSync(outDmgPath, dmgPath);
  } finally {
    if (mounted) {
      try {
        runHdiutil(["detach", "-force", mountDir]);
      } catch {
        // Ignore cleanup detach failures when unwinding another error.
      }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (!fs.existsSync(options.termsPath)) {
    throw new Error(`Terms file not found: ${options.termsPath}`);
  }
  const dmgFiles = findDmgFiles(options);
  for (const dmgPath of dmgFiles) {
    console.log(`[inject-dmg-terms] Adding ${options.targetName} to ${dmgPath}`);
    injectTermsIntoDmg(dmgPath, options.termsPath, {
      targetName: options.targetName,
    });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    main();
  } catch (err) {
    console.error(
      `[inject-dmg-terms] Error: ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  }
}
