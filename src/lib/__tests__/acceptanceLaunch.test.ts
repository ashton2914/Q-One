import { describe, expect, it } from "vitest";
import {
  DEFAULT_DEV_PORT,
  buildTauriDevOverrideConfig,
  extractIssueNumberFromBranch,
  formatAcceptanceWindowTitle,
  parseDevPort,
  parseIssueNumber,
  resolveAcceptanceIssueNumber,
} from "../acceptanceLaunch";

describe("acceptanceLaunch", () => {
  describe("parseIssueNumber", () => {
    it("parses positive integers with or without leading #", () => {
      expect(parseIssueNumber("8")).toBe(8);
      expect(parseIssueNumber("#8")).toBe(8);
      expect(parseIssueNumber("  #42  ")).toBe(42);
      expect(parseIssueNumber(15)).toBe(15);
    });

    it("rejects zero, negative, non-integer, or malformed values", () => {
      expect(parseIssueNumber("")).toBeNull();
      expect(parseIssueNumber("0")).toBeNull();
      expect(parseIssueNumber("-3")).toBeNull();
      expect(parseIssueNumber("8.5")).toBeNull();
      expect(parseIssueNumber("abc")).toBeNull();
      expect(parseIssueNumber("8a")).toBeNull();
      expect(parseIssueNumber("#")).toBeNull();
    });
  });

  describe("extractIssueNumberFromBranch", () => {
    it("extracts issue numbers from standard Q-One branch names", () => {
      expect(extractIssueNumberFromBranch("feat/8-auto-launch-acceptance")).toBe(8);
      expect(extractIssueNumberFromBranch("fix/12-export-csv")).toBe(12);
      expect(extractIssueNumberFromBranch("chore/4-issue-traceability")).toBe(4);
      expect(extractIssueNumberFromBranch("refactor/105-pdf-cache")).toBe(105);
      expect(extractIssueNumberFromBranch("issue-9-window-title")).toBe(9);
      expect(extractIssueNumberFromBranch("8-quick-fix")).toBe(8);
    });

    it("returns null for branches without a valid issue number", () => {
      expect(extractIssueNumberFromBranch("main")).toBeNull();
      expect(extractIssueNumberFromBranch("dev")).toBeNull();
      expect(extractIssueNumberFromBranch("feat/no-issue-slug")).toBeNull();
      expect(extractIssueNumberFromBranch("HEAD")).toBeNull();
      expect(extractIssueNumberFromBranch("")).toBeNull();
    });
  });

  describe("resolveAcceptanceIssueNumber", () => {
    it("prioritizes CLI --issue over env and branch", () => {
      expect(
        resolveAcceptanceIssueNumber({
          argv: ["--issue", "8"],
          envIssue: "9",
          branchName: "feat/10-other",
        })
      ).toBe(8);

      expect(
        resolveAcceptanceIssueNumber({
          argv: ["--issue=#11"],
          envIssue: "9",
          branchName: "feat/10-other",
        })
      ).toBe(11);
    });

    it("falls back to env var then branch name", () => {
      expect(
        resolveAcceptanceIssueNumber({
          argv: [],
          envIssue: "#9",
          branchName: "feat/10-other",
        })
      ).toBe(9);

      expect(
        resolveAcceptanceIssueNumber({
          argv: [],
          envIssue: undefined,
          branchName: "feat/10-other",
        })
      ).toBe(10);
    });

    it("returns null when no issue source is available", () => {
      expect(
        resolveAcceptanceIssueNumber({
          argv: [],
          envIssue: undefined,
          branchName: "dev",
        })
      ).toBeNull();
    });

    it("throws on an explicitly invalid --issue flag", () => {
      expect(() =>
        resolveAcceptanceIssueNumber({
          argv: ["--issue", "not-a-number"],
          envIssue: "9",
          branchName: "feat/10-other",
        })
      ).toThrow(/Invalid --issue/i);

      expect(() =>
        resolveAcceptanceIssueNumber({
          argv: ["--issue"],
          envIssue: undefined,
          branchName: "feat/10-other",
        })
      ).toThrow(/Missing value for --issue/i);
    });
  });

  describe("formatAcceptanceWindowTitle", () => {
    it("formats the native window title with the issue tag", () => {
      expect(formatAcceptanceWindowTitle(8)).toBe("Q-One [Issue #8]");
      expect(formatAcceptanceWindowTitle(123, "Q-One")).toBe("Q-One [Issue #123]");
    });
  });

  describe("buildTauriDevOverrideConfig", () => {
    it("overrides only build.devUrl without clobbering app.windows", () => {
      const cfg = buildTauriDevOverrideConfig(14567);
      expect(cfg).toEqual({
        build: {
          devUrl: "http://localhost:14567",
        },
      });
      expect("app" in cfg).toBe(false);
    });
  });

  describe("parseDevPort", () => {
    it("parses valid TCP ports and falls back to DEFAULT_DEV_PORT otherwise", () => {
      expect(parseDevPort("14567")).toBe(14567);
      expect(parseDevPort(" 1420 ")).toBe(1420);
      expect(parseDevPort(undefined)).toBe(DEFAULT_DEV_PORT);
      expect(parseDevPort("")).toBe(DEFAULT_DEV_PORT);
      expect(parseDevPort("0")).toBe(DEFAULT_DEV_PORT);
      expect(parseDevPort("70000")).toBe(DEFAULT_DEV_PORT);
      expect(parseDevPort("abc")).toBe(DEFAULT_DEV_PORT);
    });
  });
});
