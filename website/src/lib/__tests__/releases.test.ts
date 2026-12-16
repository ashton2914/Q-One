import { describe, expect, it } from "vitest";
import {
  LATEST_RELEASE_PAGE_URL,
  detectPlatform,
  selectReleaseDownload,
  type GitHubRelease,
} from "../releases";

describe("releases", () => {
  it("detects client platform from user agent", () => {
    expect(
      detectPlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
      ),
    ).toBe("macos");
    expect(
      detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"),
    ).toBe("windows");
    expect(detectPlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe("other");
  });

  it("selects matching asset for macOS and Windows", () => {
    const release: GitHubRelease = {
      tag_name: "v0.3.0",
      html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.3.0",
      assets: [
        {
          name: "Q-One_0.3.0_aarch64.dmg",
          browser_download_url: "https://example.com/Q-One.dmg",
        },
        {
          name: "Q-One_0.3.0_x64_en-US.msi",
          browser_download_url: "https://example.com/Q-One.msi",
        },
      ],
    };

    expect(selectReleaseDownload(release, "macos")).toEqual({
      url: "https://example.com/Q-One.dmg",
      versionLabel: "v0.3.0",
      platformLabel: "Download for macOS",
      assetName: "Q-One_0.3.0_aarch64.dmg",
    });

    expect(selectReleaseDownload(release, "windows")).toEqual({
      url: "https://example.com/Q-One.msi",
      versionLabel: "v0.3.0",
      platformLabel: "Download for Windows",
      assetName: "Q-One_0.3.0_x64_en-US.msi",
    });

    expect(selectReleaseDownload(release, "other")).toEqual({
      url: "https://github.com/ashton2914/Q-One/releases/tag/v0.3.0",
      versionLabel: "v0.3.0",
      platformLabel: "Download Latest",
      assetName: null,
    });
  });

  it("falls back to latest releases page when release is null", () => {
    expect(selectReleaseDownload(null, "macos")).toEqual({
      url: LATEST_RELEASE_PAGE_URL,
      versionLabel: null,
      platformLabel: "Download for macOS",
      assetName: null,
    });
  });
});
