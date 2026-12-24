import { describe, expect, it } from "vitest";
import {
  INITIAL_UPDATE_STATE,
  formatByteSize,
  formatDownloadProgress,
  getUpdateBadgeTone,
  hasUpdateBadge,
  shouldAutoCheckForUpdates,
  type UpdateStateSnapshot,
} from "../updateState";

function makeSnapshot(
  overrides: Partial<UpdateStateSnapshot>,
): UpdateStateSnapshot {
  return {
    ...INITIAL_UPDATE_STATE,
    currentVersion: "0.1.0",
    ...overrides,
  };
}

describe("updateState helpers", () => {
  it("reports badge visibility and tone by update status", () => {
    expect(hasUpdateBadge(undefined)).toBe(false);
    expect(getUpdateBadgeTone(makeSnapshot({ status: "idle" }))).toBeNull();
    expect(getUpdateBadgeTone(makeSnapshot({ status: "checking" }))).toBeNull();
    expect(getUpdateBadgeTone(makeSnapshot({ status: "upToDate" }))).toBeNull();
    expect(getUpdateBadgeTone(makeSnapshot({ status: "error" }))).toBeNull();

    expect(getUpdateBadgeTone(makeSnapshot({ status: "available" }))).toBe(
      "available",
    );
    expect(getUpdateBadgeTone(makeSnapshot({ status: "downloading" }))).toBe(
      "available",
    );
    expect(hasUpdateBadge(makeSnapshot({ status: "downloading" }))).toBe(true);

    expect(getUpdateBadgeTone(makeSnapshot({ status: "ready" }))).toBe("ready");
    expect(getUpdateBadgeTone(makeSnapshot({ status: "installing" }))).toBe(
      "ready",
    );
    expect(hasUpdateBadge(makeSnapshot({ status: "ready" }))).toBe(true);
  });

  it("formats byte sizes and download progress with and without total bytes", () => {
    expect(formatByteSize(0)).toBe("0 B");
    expect(formatByteSize(512 * 1024)).toBe("512 KB");
    expect(formatByteSize(5 * 1024 * 1024)).toBe("5.0 MB");

    expect(formatDownloadProgress(2.5 * 1024 * 1024, 10 * 1024 * 1024)).toEqual({
      percent: 25,
      label: "2.5 MB / 10.0 MB (25%)",
    });
    expect(formatDownloadProgress(15 * 1024 * 1024, 10 * 1024 * 1024)).toEqual({
      percent: 100,
      label: "15.0 MB / 10.0 MB (100%)",
    });
    expect(formatDownloadProgress(1024 * 1024, null)).toEqual({
      percent: null,
      label: "1.0 MB",
    });
  });

  it("determines when opening update view should auto-check for updates", () => {
    expect(shouldAutoCheckForUpdates("idle")).toBe(true);
    expect(shouldAutoCheckForUpdates("upToDate")).toBe(true);
    expect(shouldAutoCheckForUpdates("error")).toBe(true);

    expect(shouldAutoCheckForUpdates("checking")).toBe(false);
    expect(shouldAutoCheckForUpdates("available")).toBe(false);
    expect(shouldAutoCheckForUpdates("downloading")).toBe(false);
    expect(shouldAutoCheckForUpdates("ready")).toBe(false);
    expect(shouldAutoCheckForUpdates("installing")).toBe(false);
  });
});
