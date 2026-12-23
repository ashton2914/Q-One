import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildInjectPlan,
  findDmgFiles,
  injectTermsIntoDmg,
  parseArgs,
} from "../inject-dmg-terms.mjs";

describe("inject-dmg-terms", () => {
  it("parses CLI arguments with sensible defaults", () => {
    const parsed = parseArgs(["--dmg-dir", "target/release/bundle/dmg"]);
    expect(parsed.dmgDir).toBe(path.resolve("target/release/bundle/dmg"));
    expect(parsed.dmgFile).toBeNull();
    expect(parsed.targetName).toBe("TERMS-AND-LICENSE.txt");
    expect(parsed.termsPath).toBe(path.resolve("TERMS-AND-LICENSE.txt"));
  });

  it("finds .dmg files in a directory and ignores non-dmg files", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "qone-find-dmg-"));
    try {
      fs.writeFileSync(path.join(tmpDir, "Q-One_0.1.0_aarch64.dmg"), "dmg");
      fs.writeFileSync(path.join(tmpDir, "notes.txt"), "txt");
      const found = findDmgFiles({ dmgDir: tmpDir, dmgFile: null });
      expect(found).toEqual([path.join(tmpDir, "Q-One_0.1.0_aarch64.dmg")]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("throws when terms file or dmg is missing", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "qone-missing-"));
    try {
      const fakeDmg = path.join(tmpDir, "Q-One.dmg");
      fs.writeFileSync(fakeDmg, "dmg");

      expect(() =>
        injectTermsIntoDmg(fakeDmg, path.join(tmpDir, "missing.txt"), {
          platform: "darwin",
        }),
      ).toThrow(/Terms file not found/);

      expect(() =>
        findDmgFiles({ dmgDir: tmpDir, dmgFile: path.join(tmpDir, "missing.dmg") }),
      ).toThrow(/DMG file not found/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("runs convert -> attach -> copy -> detach -> convert and cleans up temp dir", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "qone-inject-"));
    try {
      const dmgPath = path.join(tmpDir, "Q-One.dmg");
      const termsPath = path.join(tmpDir, "TERMS-AND-LICENSE.txt");
      fs.writeFileSync(dmgPath, "original-dmg");
      fs.writeFileSync(termsPath, "Q-One Desktop Terms");

      const calls = [];
      let capturedMountDir = null;
      let capturedOutDmg = null;

      injectTermsIntoDmg(dmgPath, termsPath, {
        platform: "darwin",
        tmpBaseDir: tmpDir,
        runHdiutil: (args) => {
          calls.push(args);
          if (args[0] === "attach") {
            capturedMountDir = args[args.indexOf("-mountpoint") + 1];
          } else if (args[0] === "convert" && args.includes("UDZO")) {
            capturedOutDmg = args[args.indexOf("-o") + 1];
            fs.writeFileSync(capturedOutDmg, "updated-dmg-with-terms");
          }
        },
      });

      expect(calls).toHaveLength(4);
      expect(calls[0][0]).toBe("convert");
      expect(calls[0]).toContain("UDRW");
      expect(calls[1][0]).toBe("attach");
      expect(calls[2]).toEqual(["detach", capturedMountDir]);
      expect(calls[3][0]).toBe("convert");
      expect(calls[3]).toContain("UDZO");
      expect(fs.readFileSync(dmgPath, "utf8")).toBe("updated-dmg-with-terms");

      // Temp work dir should be cleaned up
      const remaining = fs.readdirSync(tmpDir).filter((n) => n.startsWith("qone-dmg-"));
      expect(remaining).toEqual([]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("forces detach and cleans up temp dir if copy or detach fails", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "qone-inject-err-"));
    try {
      const dmgPath = path.join(tmpDir, "Q-One.dmg");
      const termsPath = path.join(tmpDir, "TERMS-AND-LICENSE.txt");
      fs.writeFileSync(dmgPath, "original-dmg");
      fs.writeFileSync(termsPath, "Q-One Desktop Terms");

      const calls = [];
      expect(() =>
        injectTermsIntoDmg(dmgPath, termsPath, {
          platform: "darwin",
          tmpBaseDir: tmpDir,
          runHdiutil: (args) => {
            calls.push(args);
            if (args[0] === "convert" && args.includes("UDZO")) {
              throw new Error("simulated convert failure");
            }
          },
        }),
      ).toThrow(/simulated convert failure/);

      const remaining = fs.readdirSync(tmpDir).filter((n) => n.startsWith("qone-dmg-"));
      expect(remaining).toEqual([]);
      expect(calls.some((c) => c[0] === "detach")).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("builds predictable temp paths", () => {
    const plan = buildInjectPlan({
      dmgPath: "/tmp/Q-One_0.1.0_aarch64.dmg",
      tmpDir: "/tmp/work",
      targetName: "TERMS-AND-LICENSE.txt",
    });
    expect(plan.destTermsPath).toBe("/tmp/work/mnt/TERMS-AND-LICENSE.txt");
    expect(plan.rwDmgPath).toBe("/tmp/work/Q-One_0.1.0_aarch64-rw.dmg");
    expect(plan.outDmgPath).toBe("/tmp/work/Q-One_0.1.0_aarch64-out.dmg");
  });

  it("is wired into both scripts/build-release.mjs and .github/workflows/release.yml", () => {
    const buildRelease = fs.readFileSync(
      path.resolve("scripts/build-release.mjs"),
      "utf8",
    );
    const releaseYml = fs.readFileSync(
      path.resolve(".github/workflows/release.yml"),
      "utf8",
    );

    expect(buildRelease).toContain("scripts/inject-dmg-terms.mjs");
    expect(releaseYml).toContain("scripts/inject-dmg-terms.mjs");
    expect(releaseYml).toContain("matrix.platform == 'macos-arm64'");
  });
});
