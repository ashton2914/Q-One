import { describe, expect, it } from "vitest";
import {
  compareReleaseVersions,
  computeWixVersion,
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

  it("supports parallel stable maintenance on main alongside higher-minor pre-releases on dev", () => {
    // Stable patch release on main (v0.2.1) is allowed even when dev has v0.3.0-* pre-releases
    expect(
      validateReleaseTag({
        tag: "v0.2.1",
        branchesContainingTag: ["origin/main"],
        existingTags: ["v0.1.0", "v0.2.0", "v0.3.0-alpha.1", "v0.3.0-beta.2"],
      }).valid,
    ).toBe(true);

    // Pre-release on dev continues to advance strictly above all existing tags
    expect(
      validateReleaseTag({
        tag: "v0.3.0-alpha.2",
        branchesContainingTag: ["origin/dev"],
        existingTags: ["v0.2.0", "v0.2.1", "v0.3.0-alpha.1"],
      }).valid,
    ).toBe(true);

    // Promoting dev to main (v0.3.0) succeeds above v0.2.1 and v0.3.0-beta.1
    expect(
      validateReleaseTag({
        tag: "v0.3.0",
        branchesContainingTag: ["origin/main"],
        existingTags: ["v0.2.0", "v0.2.1", "v0.3.0-beta.1"],
      }).valid,
    ).toBe(true);

    // Rejects stable downgrade against another stable tag
    expect(
      validateReleaseTag({
        tag: "v0.2.0",
        branchesContainingTag: ["origin/main"],
        existingTags: ["v0.2.1", "v0.3.0-alpha.1"],
      }).valid,
    ).toBe(false);

    // Rejects stable downgrade against a pre-release in the same major.minor series
    expect(
      validateReleaseTag({
        tag: "v0.2.0",
        branchesContainingTag: ["origin/main"],
        existingTags: ["v0.2.1-beta.1", "v0.3.0-alpha.1"],
      }).valid,
    ).toBe(false);

    // Rejects dev pre-release below an existing higher-minor pre-release
    expect(
      validateReleaseTag({
        tag: "v0.2.1-alpha.1",
        branchesContainingTag: ["origin/dev"],
        existingTags: ["v0.2.0", "v0.3.0-alpha.1"],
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

  it("computes strictly numeric WiX MSI versions for pre-releases and returns null for stable releases", () => {
    const stable = parseReleaseTag("v0.2.0")!;
    const alpha1 = parseReleaseTag("v0.2.0-alpha.1")!;
    const alpha2 = parseReleaseTag("v0.2.0-alpha.2")!;
    const beta1 = parseReleaseTag("v0.2.0-beta.1")!;

    expect(computeWixVersion(stable)).toBeNull();
    expect(computeWixVersion(alpha1)).toBe("0.2.0.1");
    expect(computeWixVersion(alpha2)).toBe("0.2.0.2");
    expect(computeWixVersion(beta1)).toBe("0.2.0.10001");

    // Rejects components exceeding Windows MSI ProductVersion limits
    expect(() => computeWixVersion(parseReleaseTag("v256.0.0-alpha.1")!)).toThrow();
    expect(() => computeWixVersion(parseReleaseTag("v0.256.0-alpha.1")!)).toThrow();
    expect(() => computeWixVersion(parseReleaseTag("v0.2.65536-alpha.1")!)).toThrow();
    expect(() => computeWixVersion(parseReleaseTag("v0.2.0-alpha.10000")!)).toThrow();
    expect(() => computeWixVersion(parseReleaseTag("v0.2.0-beta.55536")!)).toThrow();
  });
});
