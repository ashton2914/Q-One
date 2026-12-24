import { useEffect, useRef, useState } from "react";
import { Globe, Monitor, PowerOff, RefreshCw, Terminal, UserCheck, UserX } from "lucide-react";
import { E2eeRpcClient } from "../lib/e2eeClient";
import type { ActiveSessionInfo } from "../lib/types";
import { Badge, Button, Modal, Switch } from "./ui";

function formatTimestamp(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

function ClientIcon({ clientType }: { clientType: string }) {
  if (clientType === "Q-One Desktop") {
    return <Monitor className="h-4 w-4 text-ink-secondary" />;
  }
  if (clientType === "Web UI") {
    return <Globe className="h-4 w-4 text-ink-secondary" />;
  }
  return <Terminal className="h-4 w-4 text-ink-secondary" />;
}

function ClientTypeBadge({ clientType }: { clientType: string }) {
  if (clientType === "Q-One Desktop") {
    return <Badge tone="blue">Desktop Client</Badge>;
  }
  if (clientType === "Web UI") {
    return <Badge tone="neutral">Web UI</Badge>;
  }
  return <Badge tone="amber">{clientType}</Badge>;
}

export function SessionsView({
  client,
  onCurrentSessionKilled,
}: {
  client: E2eeRpcClient;
  onCurrentSessionKilled: () => void;
}) {
  const [sessions, setSessions] = useState<ActiveSessionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [confirmTarget, setConfirmTarget] = useState<ActiveSessionInfo | null>(null);
  const [killingId, setKillingId] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  async function loadSessions() {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setError(null);
    try {
      const res = await client.call<ActiveSessionInfo[]>("server.sessions");
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to fetch active sessions.");
        return;
      }
      setSessions(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch active sessions.");
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSessions();
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadSessions();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [autoRefresh]);

  async function handleKillConfirmed() {
    if (!confirmTarget) return;
    const target = confirmTarget;
    setKillingId(target.sessionId);
    setError(null);
    try {
      const res = await client.call<{ ok: boolean; killedSelf?: boolean }>("server.killSession", {
        sessionId: target.sessionId,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to kill session.");
        return;
      }
      setConfirmTarget(null);
      if (target.isCurrent || res.result?.killedSelf) {
        onCurrentSessionKilled();
        return;
      }
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to kill session.");
    } finally {
      setKillingId(null);
    }
  }

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-ink-primary">Sessions</h2>
          <p className="text-xs text-ink-muted">
            Active E2EE sessions, client device information, and login state.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge tone="neutral">
            <span className="font-mono">{sessions.length}</span> active
          </Badge>
          <label className="inline-flex items-center gap-1.5 text-xs text-ink-secondary select-none">
            <Switch checked={autoRefresh} onChange={setAutoRefresh} label="Auto-refresh every 1s" />
            <span>Auto (1s)</span>
          </label>
          <Button type="button" variant="secondary" onClick={() => void loadSessions()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
          {error}
        </div>
      )}

      {loading && sessions.length === 0 ? (
        <div className="rounded-lg border border-border-subtle bg-surface-chrome p-6 text-center text-xs text-ink-muted">
          Loading active sessions...
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-lg border border-border-subtle bg-surface-chrome p-6 text-center text-xs text-ink-muted">
          No active sessions.
        </div>
      ) : (
        <div className="space-y-2.5">
          {sessions.map((s) => (
            <div
              key={s.sessionId}
              className="rounded-lg border border-border-subtle bg-surface-chrome p-4 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ClientIcon clientType={s.clientType} />
                  <span className="text-xs font-medium text-ink-primary">{s.clientType}</span>
                  <ClientTypeBadge clientType={s.clientType} />
                  <span className="text-xs text-ink-muted">
                    {s.os} · {s.browser}
                  </span>
                  {s.isCurrent && <Badge tone="emerald">Current</Badge>}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {s.authenticated ? (
                    <>
                      <Badge tone="neutral">
                        <UserCheck className="h-3 w-3 text-accent-active" />
                        <span>{s.displayName ?? s.username}</span>
                        {s.username && (
                          <span className="font-mono text-ink-muted">@{s.username}</span>
                        )}
                      </Badge>
                      {s.isServerAdmin && <Badge tone="blue">Admin</Badge>}
                    </>
                  ) : (
                    <Badge tone="neutral">
                      <UserX className="h-3 w-3 text-ink-subtle" /> Unauthenticated
                    </Badge>
                  )}
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    className="ml-1"
                    disabled={killingId === s.sessionId}
                    onClick={() => setConfirmTarget(s)}
                  >
                    <PowerOff className="h-3 w-3" /> Kill
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-ink-muted">
                <span>IP: {s.remoteAddr ?? "—"}</span>
                <span>ID: {s.sessionId.slice(0, 8)}</span>
                <span>Connected: {formatTimestamp(s.createdAt)}</span>
                <span>Last active: {formatTimestamp(s.lastActiveAt)}</span>
                {s.loggedInAt && <span>Logged in: {formatTimestamp(s.loggedInAt)}</span>}
              </div>

              {s.userAgent && (
                <div
                  className="truncate font-mono text-[11px] text-ink-subtle"
                  title={s.userAgent}
                >
                  {s.userAgent}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={confirmTarget !== null}
        onClose={() => {
          if (!killingId) setConfirmTarget(null);
        }}
        title="Kill Session"
      >
        {confirmTarget && (
          <div className="space-y-4">
            <p className="text-xs text-ink-secondary">
              Terminate the{" "}
              <span className="font-medium text-ink-primary">{confirmTarget.clientType}</span>{" "}
              session{" "}
              <span className="font-mono text-ink-primary">
                {confirmTarget.sessionId.slice(0, 8)}
              </span>
              {confirmTarget.username ? (
                <>
                  {" "}
                  for <span className="font-mono text-ink-primary">@{confirmTarget.username}</span>
                </>
              ) : null}
              {confirmTarget.remoteAddr ? (
                <>
                  {" "}
                  from <span className="font-mono text-ink-primary">{confirmTarget.remoteAddr}</span>
                </>
              ) : null}
              ?
            </p>
            {confirmTarget.isCurrent && (
              <div className="rounded-md border border-accent-warning/40 bg-accent-warning/10 px-3 py-2 text-xs text-accent-warning">
                This is your current browser session. Killing it will sign you out immediately.
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={killingId !== null}
                onClick={() => setConfirmTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={killingId !== null}
                onClick={() => void handleKillConfirmed()}
              >
                <PowerOff className="h-3.5 w-3.5" />
                {killingId ? "Killing..." : "Kill Session"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
