#!/usr/bin/env node
/**
 * Launches the full Q-One Tauri desktop application for manual Issue acceptance:
 * - Resolves the active GitHub Issue number (--issue, QONE_ACCEPTANCE_ISSUE, or git branch).
 * - Allocates an available localhost TCP port dynamically so concurrent worktrees never collide on 1420.
 * - Sets QONE_WINDOW_TITLE="Q-One [Issue #<id>]" so Rust applies the issue tag to the native titlebar.
 * - Passes a minimal `--config` override for `build.devUrl` to `tauri dev`.
 */

import { execFileSync, spawn } from "node:child_process";
import net from "node:net";
import process from "node:process";

const POSITIVE_INT_RE = /^[1-9]\d*$/;
const BRANCH_PREFIX_ISSUE_RE =
  /^(?:[a-z0-9._-]+\/)?(?:issue[-_])?([1-9]\d*)(?:[-_/]|$)/i;

function parseIssueNumber(value) {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/^#/, "");
  if (!POSITIVE_INT_RE.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function extractIssueNumberFromBranch(branchName) {
  if (!branchName) return null;
  const trimmed = branchName.trim();
  if (!trimmed || trimmed === "HEAD" || trimmed === "main" || trimmed === "dev") {
    return null;
  }
  const match = BRANCH_PREFIX_ISSUE_RE.exec(trimmed);
  return match ? parseIssueNumber(match[1]) : null;
}

function getCurrentGitBranch() {
  try {
    return execFileSync("git", ["--no-pager", "rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function resolveIssueNumber(argv, envIssue, branchName) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--issue") {
      const next = argv[i + 1];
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

  const fromEnv = parseIssueNumber(envIssue);
  if (fromEnv !== null) return fromEnv;

  return extractIssueNumberFromBranch(branchName);
}

function allocateFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Failed to allocate an ephemeral localhost port.")));
        return;
      }
      const { port } = address;
      server.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(port);
      });
    });
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes("--dry-run");
  const branchName = getCurrentGitBranch();
  const issueNumber = resolveIssueNumber(argv, process.env.QONE_ACCEPTANCE_ISSUE, branchName);

  if (issueNumber === null) {
    console.error(
      "Error: Unable to determine GitHub Issue number for acceptance launch.\n" +
        "Pass --issue <id> (e.g. `npm run accept -- --issue 8`) or run from an issue branch like `feat/8-...`."
    );
    process.exit(1);
  }

  const port = await allocateFreePort();
  const windowTitle = `Q-One [Issue #${issueNumber}]`;
  const overrideConfig = JSON.stringify({
    build: {
      devUrl: `http://localhost:${port}`,
    },
  });

  if (dryRun) {
    console.log(
      JSON.stringify({
        issueNumber,
        windowTitle,
        port,
        devUrl: `http://localhost:${port}`,
        overrideConfig: JSON.parse(overrideConfig),
      })
    );
    return;
  }

  console.log(`[Q-One Acceptance] Launching full desktop app for Issue #${issueNumber}`);
  console.log(`[Q-One Acceptance] Title: ${windowTitle}`);
  console.log(`[Q-One Acceptance] Dev URL: http://localhost:${port}`);

  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const child = spawn(npmCmd, ["run", "tauri", "--", "dev", "--config", overrideConfig], {
    stdio: "inherit",
    env: {
      ...process.env,
      QONE_DEV_PORT: String(port),
      QONE_WINDOW_TITLE: windowTitle,
    },
  });

  const forwardSignal = (signal) => {
    if (!child.killed) {
      child.kill(signal);
    }
  };
  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
    } else {
      process.exit(code ?? 0);
    }
  });
}

main().catch((err) => {
  console.error(`[Q-One Acceptance] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
