import { describe, expect, it } from "vitest";
import {
  compareReleaseVersions,
  parseReleaseTag,
  selectLatestGithubRelease,
  validateReleaseTag,
  type GithubReleaseItem,
} from "../releaseVersion";

describe("releaseVersion", () => {
  it("parses and orders stable, beta, and alpha tags strictly", () => {
    const a1 = parseReleaseTag("v0.2.0-alpha.1")!;
    const a2 = parseReleaseTag("v0.2.0-alpha.2")!;
    const b1 = parseReleaseTag("v0.2.0-beta.1")!;
    const s = parseReleaseTag("v0.2.0")!;
    const sNext = parseReleaseTag("v0.2.1")!;

    expect(a1.isPrerelease).toBe(true);
    expect(s.isPrerelease).toBe(false);
    expect(parseReleaseTag("v0.2.0-rc.1")).toBeNull();
    expect(parseReleaseTag("0.2.0")).toBeNull();

    expect(compareReleaseVersions(a1, a2)).toBeLessThan(0);
    expect(compareReleaseVersions(a2, b1)).toBeLessThan(0);
    expect(compareReleaseVersions(b1, s)).toBeLessThan(0);
    expect(compareReleaseVersions(s, sNext)).toBeLessThan(0);
  });

  it("enforces branch rules (main=stable, dev=alpha/beta) and prevents version downgrades", () => {
    // Valid dev pre-release
    expect(
      validateReleaseTag({
        tag: "v0.2.0-beta.1",
        branchesContainingTag: ["origin/dev"],
        existingTags: ["v0.1.0", "v0.2.0-alpha.1"],
      }).valid,
    ).toBe(true);

    // Valid main stable release
    expect(
      validateReleaseTag({
        tag: "v0.2.0",
        branchesContainingTag: ["origin/main"],
        existingTags: ["v0.1.0", "v0.2.0-beta.1"],
      }).valid,
    ).toBe(true);

    // Rejects stable tag on dev only
    expect(
      validateReleaseTag({
        tag: "v0.2.0",
        branchesContainingTag: ["origin/dev"],
        existingTags: ["v0.1.0"],
      }).valid,
    ).toBe(false);

    // Rejects pre-release tag on main only
    expect(
      validateReleaseTag({
        tag: "v0.2.0-beta.1",
        branchesContainingTag: ["origin/main"],
        existingTags: ["v0.1.0"],
      }).valid,
    ).toBe(false);

    // Rejects tag on feature branch
    expect(
      validateReleaseTag({
        tag: "v0.2.0",
        branchesContainingTag: ["feature/foo"],
        existingTags: ["v0.1.0"],
      }).valid,
    ).toBe(false);

    // Rejects version downgrade (v0.1.9 < v0.2.0)
    expect(
      validateReleaseTag({
        tag: "v0.1.9",
        branchesContainingTag: ["main"],
        existingTags: ["v0.1.0", "v0.2.0"],
      }).valid,
    ).toBe(false);
  });

  it("selects latest GitHub release respecting receivePreReleases preference", () => {
    const releases: GithubReleaseItem[] = [
      {
        tag_name: "v0.3.0-beta.1",
        name: "v0.3.0-beta.1",
        body: "Beta notes",
        html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.3.0-beta.1",
        draft: false,
        prerelease: true,
        published_at: "2026-11-30T10:00:00Z",
        assets: [],
      },
      {
        tag_name: "v0.2.0",
        name: "v0.2.0",
        body: "Stable notes",
        html_url: "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0",
        draft: false,
        prerelease: false,
        published_at: "2026-11-29T10:00:00Z",
        assets: [],
      },
    ];

    const stableOnly = selectLatestGithubRelease(releases, "0.2.0", false);
    expect(stableOnly.latestTag).toBe("v0.2.0");
    expect(stableOnly.hasUpdate).toBe(false);

    const withPre = selectLatestGithubRelease(releases, "0.2.0", true);
    expect(withPre.latestTag).toBe("v0.3.0-beta.1");
    expect(withPre.isPrerelease).toBe(true);
    expect(withPre.hasUpdate).toBe(true);
  });
});
