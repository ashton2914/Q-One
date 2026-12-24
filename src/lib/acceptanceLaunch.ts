export const DEFAULT_DEV_PORT = 1420;
export const DEFAULT_WINDOW_TITLE = "Q-One";

const POSITIVE_INT_RE = /^[1-9]\d*$/;
const BRANCH_PREFIX_ISSUE_RE =
  /^(?:[a-z0-9._-]+\/)?(?:issue[-_])?([1-9]\d*)(?:[-_/]|$)/i;

export interface ResolveAcceptanceIssueInput {
  argv: string[];
  envIssue?: string;
  branchName?: string;
}

export interface TauriDevOverrideConfig {
  build: {
    devUrl: string;
  };
}

/**
 * Parses a positive GitHub Issue number from strings like "8", "#8", or numbers.
 */
export function parseIssueNumber(value: string | number | undefined): number | null {
  if (typeof value === "number") {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().replace(/^#/, "");
  if (!POSITIVE_INT_RE.test(normalized)) {
    return null;
  }
  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Extracts a GitHub Issue number from standard Q-One branch names
 * (e.g. `feat/8-auto-launch-acceptance`, `fix/12-export-csv`, `issue-9-foo`).
 */
export function extractIssueNumberFromBranch(branchName: string | undefined): number | null {
  if (!branchName) {
    return null;
  }
  const trimmed = branchName.trim();
  if (!trimmed || trimmed === "HEAD" || trimmed === "main" || trimmed === "dev") {
    return null;
  }
  const match = BRANCH_PREFIX_ISSUE_RE.exec(trimmed);
  if (!match) {
    return null;
  }
  return parseIssueNumber(match[1]);
}

/**
 * Resolves the target GitHub Issue number in priority order:
 * 1. Explicit CLI `--issue <N>` or `--issue=<N>` (throws if malformed)
 * 2. `QONE_ACCEPTANCE_ISSUE` environment variable
 * 3. Current git branch name
 */
export function resolveAcceptanceIssueNumber(
  input: ResolveAcceptanceIssueInput
): number | null {
  for (let i = 0; i < input.argv.length; i += 1) {
    const arg = input.argv[i];
    if (arg === "--issue") {
      const next = input.argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error("Missing value for --issue. Expected a positive integer, e.g. --issue 8");
      }
      const parsed = parseIssueNumber(next);
      if (parsed === null) {
        throw new Error(`Invalid --issue value "${next}". Expected a positive integer, e.g. --issue 8`);
      }
      return parsed;
    }
    if (arg.startsWith("--issue=")) {
      const raw = arg.slice("--issue=".length);
      const parsed = parseIssueNumber(raw);
      if (parsed === null) {
        throw new Error(`Invalid --issue value "${raw}". Expected a positive integer, e.g. --issue=8`);
      }
      return parsed;
    }
  }

  const fromEnv = parseIssueNumber(input.envIssue);
  if (fromEnv !== null) {
    return fromEnv;
  }

  return extractIssueNumberFromBranch(input.branchName);
}

/**
 * Formats the native Q-One window title for manual Issue acceptance.
 */
export function formatAcceptanceWindowTitle(
  issueNumber: number,
  baseTitle: string = DEFAULT_WINDOW_TITLE
): string {
  return `${baseTitle} [Issue #${issueNumber}]`;
}

/**
 * Builds the minimal Tauri `--config` JSON override that rebinds `build.devUrl`
 * without overriding `app.windows` dimensions or defaults.
 */
export function buildTauriDevOverrideConfig(port: number): TauriDevOverrideConfig {
  return {
    build: {
      devUrl: `http://localhost:${port}`,
    },
  };
}

/**
 * Parses a TCP port from an environment variable string, falling back to DEFAULT_DEV_PORT.
 */
export function parseDevPort(raw: string | undefined): number {
  if (!raw) {
    return DEFAULT_DEV_PORT;
  }
  const trimmed = raw.trim();
  if (!POSITIVE_INT_RE.test(trimmed)) {
    return DEFAULT_DEV_PORT;
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    return DEFAULT_DEV_PORT;
  }
  return parsed;
}
