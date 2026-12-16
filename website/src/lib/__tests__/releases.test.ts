import { describe, expect, it } from "vitest";
import {
  LATEST_RELEASE_PAGE_URL,
  RELEASES_PAGE_URL,
  detectPlatform,
  selectReleaseChannels,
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
          name: "q-one-server-v0.1.0-x86_64-pc-windows-msvc.zip",
          browser_download_url: "https://example.com/server.zip",
        },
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
      platformLabel: "Download",
      assetName: null,
    });
  });

  it("selects both stable and prerelease channels while ignoring drafts", () => {
    const stable: GitHubRelease = {
      tag_name: "v0.1.0",
      html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.1.0",
      prerelease: false,
      assets: [
        {
          name: "Q-One_0.1.0_aarch64.dmg",
          browser_download_url: "https://example.com/Q-One-0.1.0.dmg",
        },
      ],
    };

    const recent: GitHubRelease[] = [
      {
        tag_name: "v0.2.0-beta.5",
        html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0-beta.5",
        prerelease: true,
        draft: true,
        assets: [],
      },
      {
        tag_name: "v0.2.0-beta.4",
        html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0-beta.4",
        prerelease: true,
        assets: [
          {
            name: "q-one-server-v0.1.0-aarch64-apple-darwin.tar.gz",
            browser_download_url: "https://example.com/server.tar.gz",
          },
          {
            name: "Q-One_0.2.0-beta.4_aarch64.dmg",
            browser_download_url: "https://example.com/Q-One-0.2.0-beta.4.dmg",
          },
        ],
      },
    ];

    const channels = selectReleaseChannels(stable, recent, "macos");
    expect(channels.stable.versionLabel).toBe("v0.1.0");
    expect(channels.stable.url).toBe("https://example.com/Q-One-0.1.0.dmg");
    expect(channels.prerelease.versionLabel).toBe("v0.2.0-beta.4");
    expect(channels.prerelease.url).toBe("https://example.com/Q-One-0.2.0-beta.4.dmg");
    expect(channels.prerelease.assetName).toBe("Q-One_0.2.0-beta.4_aarch64.dmg");
  });

  it("falls back to recentReleases for stable and release pages when empty", () => {
    const emptyChannels = selectReleaseChannels(null, [], "macos");
    expect(emptyChannels.stable).toEqual({
      url: LATEST_RELEASE_PAGE_URL,
      versionLabel: null,
      platformLabel: "Download for macOS",
      assetName: null,
    });
    expect(emptyChannels.prerelease).toEqual({
      url: RELEASES_PAGE_URL,
      versionLabel: null,
      platformLabel: "Download for macOS",
      assetName: null,
    });
  });
});
