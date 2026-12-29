#!/usr/bin/env node
/**
 * Copies the built qone-cad-engine binary and its non-system dynamic libraries
 * into src-tauri/resources/cad-engine/ for Tauri bundle packaging.
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BUILD_DIR = path.join(ROOT, "sidecar", "qone-cad-engine", "build");
const OUT_DIR = path.join(ROOT, "src-tauri", "resources", "cad-engine");

const isWin = os.platform() === "win32";
const isMac = os.platform() === "darwin";

const binName = isWin ? "qone-cad-engine.exe" : "qone-cad-engine";
const srcBin = isWin
  ? [path.join(BUILD_DIR, "Release", binName), path.join(BUILD_DIR, binName)].find((p) =>
      fs.existsSync(p),
    )
  : path.join(BUILD_DIR, binName);

if (!srcBin || !fs.existsSync(srcBin)) {
  console.error(`[bundle-cad-engine] Binary not found in ${BUILD_DIR}. Build sidecar first.`);
  process.exit(1);
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const dstBin = path.join(OUT_DIR, binName);
fs.copyFileSync(srcBin, dstBin);
if (!isWin) {
  fs.chmodSync(dstBin, 0o755);
}

if (isMac) {
  const visited = new Set();
  const queue = [dstBin];

  const listDeps = (filePath) => {
    const out = execSync(`otool -L "${filePath}"`, { encoding: "utf8" });
    return out
      .split("\n")
      .slice(1)
      .map((line) => line.trim().split(" ")[0])
      .filter(
        (dep) =>
          dep &&
          !dep.startsWith("/System/") &&
          !dep.startsWith("/usr/lib/") &&
          !dep.startsWith("@loader_path") &&
          !dep.startsWith("@executable_path"),
      );
  };

  while (queue.length > 0) {
    const current = queue.shift();
    const deps = listDeps(current);
    for (const dep of deps) {
      let resolved = dep;
      if (dep.startsWith("@rpath/")) {
        const name = dep.slice("@rpath/".length);
        const brewCand = `/opt/homebrew/opt/opencascade/lib/${name}`;
        const brewLib = `/opt/homebrew/lib/${name}`;
        if (fs.existsSync(brewCand)) resolved = brewCand;
        else if (fs.existsSync(brewLib)) resolved = brewLib;
      }
      if (!fs.existsSync(resolved)) continue;
      const base = path.basename(resolved);
      const target = path.join(OUT_DIR, base);
      if (!visited.has(base)) {
        visited.add(base);
        fs.copyFileSync(resolved, target);
        fs.chmodSync(target, 0o755);
        execSync(`install_name_tool -id "@loader_path/${base}" "${target}"`);
        queue.push(target);
      }
      execSync(`install_name_tool -change "${dep}" "@loader_path/${base}" "${current}"`);
    }
  }
  for (const base of visited) {
    execSync(`codesign --force --sign - "${path.join(OUT_DIR, base)}"`);
  }
  execSync(`codesign --force --sign - "${dstBin}"`);
  console.log(`[bundle-cad-engine] Bundled ${binName} + ${visited.size} dylibs into ${OUT_DIR}`);
} else if (isWin) {
  const occtBinDir = process.env.OCCT_BIN_DIR;
  let dllCount = 0;
  if (occtBinDir && fs.existsSync(occtBinDir)) {
    for (const entry of fs.readdirSync(occtBinDir)) {
      if (entry.toLowerCase().endsWith(".dll")) {
        fs.copyFileSync(path.join(occtBinDir, entry), path.join(OUT_DIR, entry));
        dllCount++;
      }
    }
  }
  console.log(`[bundle-cad-engine] Bundled ${binName} + ${dllCount} dlls into ${OUT_DIR}`);
}
