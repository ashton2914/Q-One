import { describe, expect, it } from "vitest";
import {
  LOCK_CONFLICT_PREFIX,
  LOCK_LOST_PREFIX,
  extractProjectFilename,
  formatLockHolderSummary,
  parseProjectLockConflict,
  parseProjectLockLost,
} from "../projectLock";

describe("projectLock", () => {
  it("parses structured lock conflict error strings and Error instances", () => {
    const raw = `${LOCK_CONFLICT_PREFIX}${JSON.stringify({
      path: "/Volumes/Shared/Housing_RevB.qone",
      lockPath: "/Volumes/Shared/.Housing_RevB.qone.lock",
      holder: {
        lockId: "uuid-1",
        pid: 4321,
        hostname: "WIN-ENG-01",
        username: "alice",
        acquiredAt: "2026-12-01T06:30:00Z",
      },
      sameHost: false,
      osLocked: false,
    })}`;

    const parsed = parseProjectLockConflict(new Error(raw));
    expect(parsed).not.toBeNull();
    expect(parsed?.path).toBe("/Volumes/Shared/Housing_RevB.qone");
    expect(parsed?.sameHost).toBe(false);
    expect(parsed?.osLocked).toBe(false);
    expect(parsed?.holder?.username).toBe("alice");
    expect(parsed?.holder?.hostname).toBe("WIN-ENG-01");
    expect(parsed?.holder?.pid).toBe(4321);
  });

  it("returns null for unrelated or malformed conflict errors", () => {
    expect(parseProjectLockConflict("Failed to read project.json")).toBeNull();
    expect(
      parseProjectLockConflict(`${LOCK_CONFLICT_PREFIX}{not-json`),
    ).toBeNull();
    expect(parseProjectLockConflict(null)).toBeNull();
  });

  it("parses structured lock lost error strings", () => {
    const raw = `${LOCK_LOST_PREFIX}${JSON.stringify({
      path: "C:\\Projects\\Assembly.qone",
      lockPath: "C:\\Projects\\.Assembly.qone.lock",
      currentHolder: {
        lockId: "uuid-2",
        pid: 8888,
        hostname: "MAC-QA-02",
        username: "bob",
        acquiredAt: "2026-12-01T07:00:00Z",
      },
    })}`;

    const parsed = parseProjectLockLost(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.path).toBe("C:\\Projects\\Assembly.qone");
    expect(parsed?.currentHolder?.username).toBe("bob");
    expect(parsed?.currentHolder?.hostname).toBe("MAC-QA-02");
  });

  it("extracts project filenames cleanly across POSIX and Windows paths", () => {
    expect(extractProjectFilename("/Users/ashton/docs/PartA.qone")).toBe(
      "PartA.qone",
    );
    expect(extractProjectFilename("C:\\Users\\Ashton\\PartB.qone")).toBe(
      "PartB.qone",
    );
    expect(extractProjectFilename("PartC.qone")).toBe("PartC.qone");
  });

  it("formats lock holder summary cleanly with and without holder metadata", () => {
    expect(
      formatLockHolderSummary({
        lockId: "id",
        pid: 1234,
        hostname: "WIN-01",
        username: "alice",
        acquiredAt: "2026-12-01T06:30:00Z",
      }),
    ).toBe("alice@WIN-01 (PID 1234)");
    expect(formatLockHolderSummary(null)).toBe("unknown");
  });
});
