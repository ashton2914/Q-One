import { useState } from "react";
import { BookOpen, Check, Copy, Terminal } from "lucide-react";
import { BrandIcon } from "./BrandIcon";
import { buildHashRoute } from "../lib/router";

interface ServerPageProps {
  onOpenDeploymentDoc: () => void;
}

type InstallTab = "unix" | "windows" | "docker";

const INSTALL_SCRIPTS: Array<{
  id: InstallTab;
  label: string;
  command: string;
  hint: string;
}> = [
  {
    id: "unix",
    label: "Linux / macOS",
    command:
      "curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash",
    hint: "Supports custom --host, --port, and --from-source flags.",
  },
  {
    id: "windows",
    label: "Windows (PowerShell)",
    command:
      "irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex",
    hint: "Run in an elevated PowerShell session on Windows.",
  },
  {
    id: "docker",
    label: "Docker Compose",
    command: "docker compose -f deploy/qone-server/docker-compose.yml up -d --build",
    hint: "Run from the repository root with Docker Engine installed.",
  },
];

export function ServerPage({ onOpenDeploymentDoc }: ServerPageProps) {
  const [activeScript, setActiveScript] = useState<InstallTab>("unix");
  const [copied, setCopied] = useState(false);

  const current =
    INSTALL_SCRIPTS.find((item) => item.id === activeScript) ?? INSTALL_SCRIPTS[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(current.command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <section className="mx-auto flex max-w-4xl flex-col items-center px-6 pt-20 pb-32 text-center sm:pt-28">
      <BrandIcon variant="server" className="h-24 w-24 shrink-0" />

      <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-canvas px-3 py-1 font-mono text-[11px] text-ink-muted">
        <span className="h-1.5 w-1.5 rounded-full bg-accent-selection" />
        <span>Self-Hosted · E2EE · Teams &amp; Keychain</span>
      </div>

      <h1 className="mt-5 text-3xl font-semibold tracking-tight text-ink-primary sm:text-5xl">
        Q-One Server
      </h1>

      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
        Self-hosted collaboration server for cloud project storage, real-time
        multi-user sync, end-to-end encrypted RPC/WebSocket transport, nested
        Teams, and part-level access control.
      </p>

      <div className="mt-9 w-full max-w-2xl overflow-hidden rounded-xl border border-border-control bg-surface-chrome text-left">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-canvas px-3 py-2">
          <div className="flex items-center gap-1">
            <Terminal className="mr-1.5 h-3.5 w-3.5 text-ink-subtle" />
            {INSTALL_SCRIPTS.map((item) => {
              const selected = item.id === activeScript;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveScript(item.id);
                    setCopied(false);
                  }}
                  className={`rounded px-2.5 py-1 font-mono text-[11px] transition-colors ${
                    selected
                      ? "bg-surface-raised text-ink-primary"
                      : "text-ink-muted hover:bg-surface-raised/50 hover:text-ink-secondary"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded border border-border-subtle bg-surface-chrome px-2.5 py-1 font-mono text-[11px] text-ink-secondary transition-colors hover:border-border-control hover:text-ink-primary"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-accent-active" />
                <span className="text-accent-active">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 text-ink-muted" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        <div className="overflow-x-auto px-4 py-4">
          <code className="block whitespace-nowrap font-mono text-xs text-ink-primary">
            <span className="mr-2 select-none text-ink-subtle">$</span>
            {current.command}
          </code>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface-canvas/50 px-4 py-2.5 text-[11px] text-ink-subtle">
          <span>{current.hint}</span>
          <a
            href={buildHashRoute("doc", "qone-server-deployment.md")}
            onClick={(e) => {
              e.preventDefault();
              onOpenDeploymentDoc();
            }}
            className="inline-flex items-center gap-1 font-mono text-ink-secondary transition-colors hover:text-ink-primary"
          >
            <BookOpen className="h-3 w-3" />
            <span>Deployment Guide</span>
          </a>
        </div>
      </div>
    </section>
  );
}
