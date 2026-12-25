import { describe, expect, it } from "vitest";
import {
  LATEST_RELEASE_PAGE_URL,
  compareReleaseTags,
  detectPlatform,
  parseJsDelivrReleases,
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
    expect(channels.prerelease?.versionLabel).toBe("v0.2.0-beta.4");
    expect(channels.prerelease?.url).toBe("https://example.com/Q-One-0.2.0-beta.4.dmg");
    expect(channels.prerelease?.assetName).toBe("Q-One_0.2.0-beta.4_aarch64.dmg");
  });

  it("falls back to recentReleases for stable and hides prerelease when empty", () => {
    const emptyChannels = selectReleaseChannels(null, [], "macos");
    expect(emptyChannels.stable).toEqual({
      url: LATEST_RELEASE_PAGE_URL,
      versionLabel: null,
      platformLabel: "Download for macOS",
      assetName: null,
    });
    expect(emptyChannels.prerelease).toBeNull();
  });

  it("hides prerelease when it is behind stable, and shows it when ahead", () => {
    const preBeta10: GitHubRelease = {
      tag_name: "v0.2.0-beta.10",
      html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0-beta.10",
      prerelease: true,
      assets: [],
    };
    const stable020: GitHubRelease = {
      tag_name: "v0.2.0",
      html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0",
      prerelease: false,
      assets: [],
    };
    const stable022: GitHubRelease = {
      tag_name: "v0.2.2",
      html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.2.2",
      prerelease: false,
      assets: [],
    };
    const pre030: GitHubRelease = {
      tag_name: "v0.3.0-beta.1",
      html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.3.0-beta.1",
      prerelease: true,
      assets: [],
    };

    expect(selectReleaseChannels(stable022, [preBeta10], "macos").prerelease).toBeNull();
    expect(selectReleaseChannels(stable020, [preBeta10], "macos").prerelease).toBeNull();
    expect(
      selectReleaseChannels(stable022, [preBeta10, pre030], "macos").prerelease?.versionLabel,
    ).toBe("v0.3.0-beta.1");
  });

  it("compares SemVer tags numerically across pre-release and stable channels", () => {
    expect(compareReleaseTags("v0.2.0-beta.10", "v0.2.0-beta.9")).toBeGreaterThan(0);
    expect(compareReleaseTags("v0.2.0-beta.9", "v0.2.0-beta.10")).toBeLessThan(0);
    expect(compareReleaseTags("v0.2.0", "v0.2.0-beta.10")).toBeGreaterThan(0);
    expect(compareReleaseTags("v0.2.0-beta.1", "v0.2.0-alpha.10")).toBeGreaterThan(0);
    expect(compareReleaseTags("v0.2.0-rc.1", "v0.2.0-beta.10")).toBeGreaterThan(0);
    expect(compareReleaseTags("v1.0.0", "v0.9.9")).toBeGreaterThan(0);
  });

  it("picks v0.2.0-beta.10 over v0.2.0-beta.9 even when GitHub returns lexicographical order", () => {
    const recent: GitHubRelease[] = [
      {
        tag_name: "v0.2.0-beta.9",
        html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0-beta.9",
        prerelease: true,
        assets: [
          {
            name: "Q-One_0.2.0-beta.9_aarch64.dmg",
            browser_download_url: "https://example.com/Q-One-0.2.0-beta.9.dmg",
          },
        ],
      },
      {
        tag_name: "v0.2.0-beta.10",
        html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0-beta.10",
        prerelease: true,
        assets: [
          {
            name: "Q-One_0.2.0-beta.10_aarch64.dmg",
            browser_download_url: "https://example.com/Q-One-0.2.0-beta.10.dmg",
          },
        ],
      },
      {
        tag_name: "v0.2.0-beta.8",
        html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0-beta.8",
        prerelease: true,
        assets: [],
      },
    ];

    const channels = selectReleaseChannels(null, recent, "macos");
    expect(channels.prerelease?.versionLabel).toBe("v0.2.0-beta.10");
    expect(channels.prerelease?.url).toBe("https://example.com/Q-One-0.2.0-beta.10.dmg");
    expect(channels.prerelease?.assetName).toBe("Q-One_0.2.0-beta.10_aarch64.dmg");
  });

  it("parses jsDelivr tag payloads as a rate-limit fallback", () => {
    const { stable, recent } = parseJsDelivrReleases({
      versions: [
        { version: "0.2.2" },
        { version: "0.2.0-beta.10" },
        { version: "not-a-tag" },
      ],
    });
    const channels = selectReleaseChannels(stable, recent, "macos");
    expect(channels.stable.versionLabel).toBe("v0.2.2");
    expect(channels.stable.url).toBe(
      "https://github.com/ashton2914/Q-One/releases/tag/v0.2.2",
    );
    expect(channels.prerelease).toBeNull();

    const withNewerPre = parseJsDelivrReleases({
      versions: [{ version: "0.2.2" }, { version: "0.3.0-beta.1" }],
    });
    const channelsWithPre = selectReleaseChannels(
      withNewerPre.stable,
      withNewerPre.recent,
      "macos",
    );
    expect(channelsWithPre.prerelease?.versionLabel).toBe("v0.3.0-beta.1");

    expect(parseJsDelivrReleases(null)).toEqual({ stable: null, recent: [] });
  });
});
