import { useEffect, useRef, useState } from "react";
import { Activity, Check, Copy, Cpu, HardDrive, Lock, MemoryStick, RefreshCw, Shield } from "lucide-react";
import { E2eeRpcClient } from "../lib/e2eeClient";
import { formatBytes, type ServerStatus } from "../lib/types";
import { Badge, Button, Switch } from "./ui";

function formatUptime(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function MetricBar({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const color =
    clamped >= 90
      ? "bg-accent-danger"
      : clamped >= 75
        ? "bg-accent-warning"
        : "bg-accent-active";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
      <div className={`h-full transition-all ${color}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function StatusView({ client }: { client: E2eeRpcClient }) {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const inFlightRef = useRef(false);

  async function loadStatus() {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setError(null);
    try {
      const res = await client.call<ServerStatus>("server.status");
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to fetch server status.");
        return;
      }
      setStatus(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch server status.");
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadStatus();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [autoRefresh]);

  async function copyFingerprint() {
    if (!status) return;
    await navigator.clipboard.writeText(status.fingerprint);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const memPct =
    status && status.memoryTotalBytes > 0
      ? (status.memoryUsedBytes / status.memoryTotalBytes) * 100
      : 0;
  const diskPct =
    status && status.diskTotalBytes > 0
      ? (status.dataDirBytes / status.diskTotalBytes) * 100
      : 0;

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-ink-primary">Server Status</h2>
          <p className="text-xs text-ink-muted">
            Runtime health, active endpoints, and Q-One Server resource usage.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {status && (
            <Badge tone="emerald">
              <Activity className="h-3 w-3" /> Running ·{" "}
              <span className="font-mono">{formatUptime(status.uptimeSeconds)}</span>
            </Badge>
          )}
          <label className="inline-flex items-center gap-1.5 text-xs text-ink-secondary select-none">
            <Switch checked={autoRefresh} onChange={setAutoRefresh} label="Auto-refresh every 1s" />
            <span>Auto (1s)</span>
          </label>
          <Button type="button" variant="secondary" onClick={() => void loadStatus()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
          {error}
        </div>
      )}

      {loading && !status ? (
        <div className="rounded-lg border border-border-subtle bg-surface-chrome p-6 text-center text-xs text-ink-muted">
          Loading status...
        </div>
      ) : (
        status && (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-border-subtle bg-surface-chrome p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-ink-secondary">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Cpu className="h-3.5 w-3.5 text-ink-muted" /> CPU
                  </span>
                  <span className="font-mono text-ink-primary">
                    {status.cpuUsagePercent.toFixed(1)}%
                  </span>
                </div>
                <MetricBar percent={status.cpuUsagePercent} />
                <div className="text-[11px] text-ink-subtle">Q-One Server process CPU</div>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface-chrome p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-ink-secondary">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <MemoryStick className="h-3.5 w-3.5 text-ink-muted" /> Memory
                  </span>
                  <span className="font-mono text-ink-primary">{memPct.toFixed(1)}%</span>
                </div>
                <MetricBar percent={memPct} />
                <div className="font-mono text-[11px] text-ink-muted">
                  RSS · {formatBytes(status.memoryUsedBytes)} / {formatBytes(status.memoryTotalBytes)}
                </div>
              </div>

              <div className="rounded-lg border border-border-subtle bg-surface-chrome p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-ink-secondary">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <HardDrive className="h-3.5 w-3.5 text-ink-muted" /> Disk
                  </span>
                  <span className="font-mono text-ink-primary">
                    {formatBytes(status.dataDirBytes)}
                  </span>
                </div>
                <MetricBar percent={diskPct} />
                <div className="font-mono text-[11px] text-ink-muted">
                  Data · {formatBytes(status.dataDirBytes)} / {formatBytes(status.diskTotalBytes)}
                </div>
              </div>
            </div>

            <section className="rounded-lg border border-border-subtle bg-surface-chrome p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium text-ink-primary">Service & Identity</h3>
                <div className="flex items-center gap-2">
                  <Badge tone="emerald">
                    <Shield className="h-3 w-3" /> E2EE Active
                  </Badge>
                  {status.encryptedMode && (
                    <Badge tone="emerald">
                      <Lock className="h-3 w-3" /> Encrypted Mode
                    </Badge>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                <div>
                  <div className="text-ink-subtle">Server Version</div>
                  <div className="font-mono text-ink-primary mt-0.5">v{status.serverVersion}</div>
                </div>
                <div>
                  <div className="text-ink-subtle">Protocol Version</div>
                  <div className="font-mono text-ink-primary mt-0.5">v{status.protocolVersion}</div>
                </div>
                <div>
                  <div className="text-ink-subtle">Listening Endpoint</div>
                  <div className="font-mono text-ink-primary mt-0.5">
                    {status.listenHost}:{status.listenPort}
                  </div>
                </div>
              </div>

              <div className="pt-1">
                <div className="text-xs text-ink-subtle mb-1">Ed25519 Identity Fingerprint</div>
                <div className="flex items-center gap-2 rounded-md border border-border-control bg-surface-canvas px-3 py-2">
                  <span className="font-mono text-xs text-ink-secondary break-all flex-1">
                    {status.fingerprint}
                  </span>
                  <Button type="button" variant="ghost" onClick={copyFingerprint}>
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-accent-active" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </div>
              </div>
            </section>
          </>
        )
      )}
    </div>
  );
}
