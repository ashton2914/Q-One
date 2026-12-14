import { useEffect, useState, type FormEvent } from "react";
import { E2eeRpcClient } from "../lib/e2eeClient";
import type { RegistrationPolicy, ServerInfo } from "../lib/types";
import { Badge, Button, Input, Modal, Switch } from "./ui";

export function SettingsView({
  client,
  serverInfo,
  onRefresh,
}: {
  client: E2eeRpcClient;
  serverInfo: ServerInfo;
  onRefresh: () => Promise<void>;
}) {
  const [host, setHost] = useState(serverInfo.listenHost);
  const [port, setPort] = useState(String(serverInfo.listenPort));
  const [netNotice, setNetNotice] = useState<string | null>(null);

  const [modeModal, setModeModal] = useState<"enable" | "disable" | null>(null);
  const [modePassword, setModePassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setHost(serverInfo.listenHost);
    setPort(String(serverInfo.listenPort));
  }, [serverInfo.listenHost, serverInfo.listenPort]);

  async function handleSaveNetwork(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNetNotice(null);
    const parsedPort = Number(port);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setError("Port must be an integer between 1 and 65535.");
      return;
    }
    setBusy(true);
    try {
      const res = await client.call("admin.updateNetworkConfig", {
        host: host.trim(),
        port: parsedPort,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to update connection settings.");
        return;
      }
      setNetNotice("Saved. Restart q-one-server for the new address/port to take effect.");
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update connection settings.");
    } finally {
      setBusy(false);
    }
  }

  async function handleModeSubmit(e: FormEvent) {
    e.preventDefault();
    if (!modeModal) return;
    setError(null);
    setBusy(true);
    try {
      const method =
        modeModal === "enable" ? "admin.enableEncryptedMode" : "admin.disableEncryptedMode";
      const res = await client.call(method, { modePassword });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to update Encrypted Mode.");
        return;
      }
      setModeModal(null);
      setModePassword("");
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update Encrypted Mode.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePolicyChange(policy: RegistrationPolicy) {
    setError(null);
    setBusy(true);
    try {
      const res = await client.call("admin.setRegistrationPolicy", { policy });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to update registration policy.");
        return;
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update registration policy.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-base font-semibold text-ink-primary">Settings</h2>
        <p className="text-xs text-ink-muted">
          Connection endpoints, user registration, and storage security.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
          {error}
        </div>
      )}
      {netNotice && (
        <div className="rounded-md border border-accent-active/40 bg-accent-active/10 px-3 py-2 text-xs text-accent-active">
          {netNotice}
        </div>
      )}

      {/* 1. Connection Settings */}
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
          Connection
        </h3>
        <form
          onSubmit={handleSaveNetwork}
          className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface-chrome"
        >
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div>
              <div className="text-xs font-medium text-ink-primary">Listen Address</div>
              <div className="text-[11px] text-ink-muted">
                Network interface to bind (e.g. 127.0.0.1 or 0.0.0.0)
              </div>
            </div>
            <Input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              className="w-48 font-mono"
              required
            />
          </div>

          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div>
              <div className="text-xs font-medium text-ink-primary">Listen Port</div>
              <div className="text-[11px] text-ink-muted">
                TCP port for HTTP E2EE RPC, WebSocket, and Web UI
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="w-28 font-mono"
                required
              />
              <Button type="submit" variant="primary" disabled={busy}>
                Save
              </Button>
            </div>
          </div>
        </form>
      </section>

      {/* 2. User Settings */}
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">Users</h3>
        <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface-chrome">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div>
              <div className="text-xs font-medium text-ink-primary">Registration Policy</div>
              <div className="text-[11px] text-ink-muted">
                Controls whether users can self-register on the sign-in screen
              </div>
            </div>
            <select
              value={serverInfo.registrationPolicy}
              disabled={busy}
              onChange={(e) => void handlePolicyChange(e.target.value as RegistrationPolicy)}
              className="w-56 rounded-md border border-border-control bg-surface-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:outline-none focus:border-accent-selection"
            >
              <option value="admin_only">Admin Only</option>
              <option value="approval_required">Self-Register (Approval Required)</option>
              <option value="auto_approve">Self-Register (Auto-Approve)</option>
            </select>
          </div>
        </div>
      </section>

      {/* 3. Security Settings */}
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
          Security
        </h3>
        <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface-chrome">
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-ink-primary">Encrypted Mode</span>
                {serverInfo.encryptedMode ? (
                  <Badge tone="emerald">Enabled</Badge>
                ) : (
                  <Badge tone="neutral">Disabled</Badge>
                )}
              </div>
              <div className="text-[11px] text-ink-muted">
                Encrypts project blobs with per-project QONEENC1 keys managed by the Server Admin keychain
              </div>
            </div>
            <Switch
              checked={serverInfo.encryptedMode}
              disabled={busy}
              label="Toggle Encrypted Mode"
              onChange={(next) => {
                setError(null);
                setModePassword("");
                setModeModal(next ? "enable" : "disable");
              }}
            />
          </div>
        </div>
      </section>

      <Modal
        open={modeModal !== null}
        onClose={() => setModeModal(null)}
        title={modeModal === "enable" ? "Enable Encrypted Mode" : "Disable Encrypted Mode"}
      >
        <form onSubmit={handleModeSubmit} className="space-y-3">
          <p className="text-xs text-ink-muted">
            {modeModal === "enable"
              ? "Set a dedicated Mode Password (independent from your login password). You will need this password to disable Encrypted Mode later."
              : "Enter the Mode Password to decrypt all stored project blobs and disable Encrypted Mode."}
          </p>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Mode Password</label>
            <Input
              type="password"
              value={modePassword}
              onChange={(e) => setModePassword(e.target.value)}
              placeholder="Mode Password"
              required
              autoFocus
            />
          </div>
          {error && <p className="text-xs text-accent-danger">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setModeModal(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Applying..." : modeModal === "enable" ? "Enable" : "Disable"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
