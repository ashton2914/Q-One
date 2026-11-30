import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeWixVersion,
  parseReleaseTag,
  readManifestVersions,
  syncManifestVersions,
} from "../release-validate.mjs";

describe("scripts/release-validate.mjs", () => {
  it("computes strictly numeric WiX MSI versions for alpha/beta pre-releases", () => {
    expect(computeWixVersion(parseReleaseTag("v0.2.0"))).toBeNull();
    expect(computeWixVersion(parseReleaseTag("v0.2.0-alpha.1"))).toBe("0.2.0.1");
    expect(computeWixVersion(parseReleaseTag("v0.2.0-alpha.2"))).toBe("0.2.0.2");
    expect(computeWixVersion(parseReleaseTag("v0.2.0-beta.1"))).toBe("0.2.0.10001");

    expect(() => computeWixVersion(parseReleaseTag("v256.0.0-alpha.1"))).toThrow();
    expect(() => computeWixVersion(parseReleaseTag("v0.256.0-alpha.1"))).toThrow();
    expect(() => computeWixVersion(parseReleaseTag("v0.2.65536-alpha.1"))).toThrow();
    expect(() => computeWixVersion(parseReleaseTag("v0.2.0-alpha.10000"))).toThrow();
    expect(() => computeWixVersion(parseReleaseTag("v0.2.0-beta.55536"))).toThrow();
  });

  it("syncs bundle.windows.wix.version for pre-releases and cleans it up for stable releases", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "qone-release-test-"));
    try {
      fs.mkdirSync(path.join(tmpRoot, "src-tauri"), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, "package.json"),
        `${JSON.stringify({ name: "q-one", version: "0.1.0" }, null, 2)}\n`,
        "utf8",
      );
      fs.writeFileSync(
        path.join(tmpRoot, "src-tauri", "Cargo.toml"),
        '[package]\nname = "q-one"\nversion = "0.1.0"\n',
        "utf8",
      );
      fs.writeFileSync(
        path.join(tmpRoot, "src-tauri", "tauri.conf.json"),
        `${JSON.stringify(
          {
            productName: "Q-One",
            version: "0.1.0",
            bundle: { active: true, targets: "all" },
          },
          null,
          2,
        )}\n`,
        "utf8",
      );

      syncManifestVersions("0.2.0-alpha.1", { root: tmpRoot });
      const preVersions = readManifestVersions({ root: tmpRoot });
      expect(preVersions.packageJson).toBe("0.2.0-alpha.1");
      expect(preVersions.cargoToml).toBe("0.2.0-alpha.1");
      expect(preVersions.tauriConf).toBe("0.2.0-alpha.1");
      expect(preVersions.wixVersion).toBe("0.2.0.1");

      syncManifestVersions("0.2.0", { root: tmpRoot });
      const stableVersions = readManifestVersions({ root: tmpRoot });
      expect(stableVersions.packageJson).toBe("0.2.0");
      expect(stableVersions.cargoToml).toBe("0.2.0");
      expect(stableVersions.tauriConf).toBe("0.2.0");
      expect(stableVersions.wixVersion).toBeNull();

      const tauriConf = JSON.parse(
        fs.readFileSync(path.join(tmpRoot, "src-tauri", "tauri.conf.json"), "utf8"),
      );
      expect(tauriConf.bundle.windows).toBeUndefined();
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
