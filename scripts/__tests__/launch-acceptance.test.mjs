import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const scriptPath = path.resolve(process.cwd(), "scripts/launch-acceptance.mjs");

describe("launch-acceptance CLI script", () => {
  it("resolves explicit --issue, native window title, and dynamic localhost port", () => {
    const raw = execFileSync(process.execPath, [scriptPath, "--issue", "8", "--dry-run"], {
      encoding: "utf8",
    });
    const output = JSON.parse(raw);

    expect(output.issueNumber).toBe(8);
    expect(output.windowTitle).toBe("Q-One [Issue #8]");
    expect(output.port).toBeGreaterThan(0);
    expect(output.port).toBeLessThanOrEqual(65535);
    expect(output.devUrl).toBe(`http://localhost:${output.port}`);
    expect(output.overrideConfig).toEqual({
      build: { devUrl: `http://localhost:${output.port}` },
    });
  });

  it("falls back to QONE_ACCEPTANCE_ISSUE when --issue is omitted", () => {
    const raw = execFileSync(process.execPath, [scriptPath, "--dry-run"], {
      encoding: "utf8",
      env: { ...process.env, QONE_ACCEPTANCE_ISSUE: "#42" },
    });
    const output = JSON.parse(raw);

    expect(output.issueNumber).toBe(42);
    expect(output.windowTitle).toBe("Q-One [Issue #42]");
  });
});
