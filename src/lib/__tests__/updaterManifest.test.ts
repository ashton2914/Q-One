import { describe, expect, it } from "vitest";
// @ts-expect-error ESM script without TypeScript declaration file
import { buildUpdaterManifest, normalizeManifestVersion } from "../../../scripts/generate-updater-manifest.mjs";

describe("generate-updater-manifest", () => {
  it("normalizes version tags by stripping leading v", () => {
    expect(normalizeManifestVersion("v0.2.0-beta.8")).toBe("0.2.0-beta.8");
    expect(normalizeManifestVersion("0.2.0")).toBe("0.2.0");
  });

  it("builds latest.json manifest for signed macOS and Windows artifacts", () => {
    const manifest = buildUpdaterManifest({
      tag: "v0.2.0-beta.8",
      notes: "Release notes",
      pubDate: "2026-12-22T00:00:00.000Z",
      repo: "ashton2914/Q-One",
      files: {
        "Q-One.app.tar.gz": "sig-mac",
        "Q-One_0.2.0-beta.8_x64-setup.exe": "sig-win",
      },
    });

    expect(manifest).toEqual({
      version: "0.2.0-beta.8",
      notes: "Release notes",
      pub_date: "2026-12-22T00:00:00.000Z",
      platforms: {
        "darwin-aarch64": {
          signature: "sig-mac",
          url: "https://github.com/ashton2914/Q-One/releases/download/v0.2.0-beta.8/Q-One.app.tar.gz",
        },
        "windows-x86_64": {
          signature: "sig-win",
          url: "https://github.com/ashton2914/Q-One/releases/download/v0.2.0-beta.8/Q-One_0.2.0-beta.8_x64-setup.exe",
        },
      },
    });
  });

  it("returns null when no signed updater artifacts are provided", () => {
    expect(
      buildUpdaterManifest({
        tag: "v0.2.0",
        files: {
          "Q-One_0.2.0_aarch64.dmg": "",
        },
      }),
    ).toBeNull();
  });
});
