import { useState, type FormEvent } from "react";
import { Check, Copy, Lock, Shield } from "lucide-react";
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
  const [copied, setCopied] = useState(false);
  const [modeModal, setModeModal] = useState<"enable" | "disable" | null>(null);
  const [modePassword, setModePassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function copyFingerprint() {
    await navigator.clipboard.writeText(serverInfo.fingerprint);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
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
    <div className="space-y-5 max-w-3xl">
      <div>
        <h2 className="text-base font-semibold text-ink-primary">Server Settings</h2>
        <p className="text-xs text-ink-muted">
          Identity, storage encryption, and registration policies.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
          {error}
        </div>
      )}

      <section className="rounded-lg border border-border-subtle bg-surface-chrome p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-ink-primary">Server Identity & Endpoint</h3>
          <Badge tone="emerald">
            <Shield className="h-3 w-3" /> E2EE Active
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
          <div>
            <div className="text-ink-subtle">Server Version</div>
            <div className="font-mono text-ink-primary mt-0.5">v{serverInfo.serverVersion}</div>
          </div>
          <div>
            <div className="text-ink-subtle">Protocol Version</div>
            <div className="font-mono text-ink-primary mt-0.5">v{serverInfo.protocolVersion}</div>
          </div>
          <div>
            <div className="text-ink-subtle">Listen Address</div>
            <div className="font-mono text-ink-primary mt-0.5">
              {serverInfo.listenHost}:{serverInfo.listenPort}
            </div>
          </div>
        </div>

        <div className="pt-1">
          <div className="text-xs text-ink-subtle mb-1">Ed25519 Identity Fingerprint</div>
          <div className="flex items-center gap-2 rounded-md border border-border-control bg-surface-canvas px-3 py-2">
            <span className="font-mono text-xs text-ink-secondary break-all flex-1">
              {serverInfo.fingerprint}
            </span>
            <Button type="button" variant="ghost" onClick={copyFingerprint}>
              {copied ? <Check className="h-3.5 w-3.5 text-accent-active" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="mt-1.5 text-[11px] text-ink-subtle">
            Listen host/port changes take effect on restart via{" "}
            <span className="font-mono text-ink-muted">q-one-server config webui</span>.
          </p>
        </div>
      </section>

      <section className="rounded-lg border border-border-subtle bg-surface-chrome p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-ink-secondary" />
              <h3 className="text-sm font-medium text-ink-primary">Encrypted Mode</h3>
              {serverInfo.encryptedMode ? (
                <Badge tone="emerald">Enabled</Badge>
              ) : (
                <Badge tone="neutral">Disabled</Badge>
              )}
            </div>
            <p className="text-xs text-ink-muted">
              Encrypts every stored project blob with an auto-assigned per-project QONEENC1 key and
              wraps unit payloads under the Server Master Key. Only Server Admins can reveal keys.
            </p>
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
      </section>

      <section className="rounded-lg border border-border-subtle bg-surface-chrome p-4 space-y-3">
        <div>
          <h3 className="text-sm font-medium text-ink-primary">Registration Policy</h3>
          <p className="text-xs text-ink-muted">
            Controls whether users can self-register on the login screen.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(
            [
              ["admin_only", "Admin Only", "Only Server Admins can create accounts."],
              ["approval_required", "Approval Required", "Self-registered users wait in approval queue."],
              ["auto_approve", "Auto-Approve", "Self-registered users can sign in immediately."],
            ] as const
          ).map(([val, title, desc]) => {
            const active = serverInfo.registrationPolicy === val;
            return (
              <button
                key={val}
                type="button"
                disabled={busy}
                onClick={() => handlePolicyChange(val)}
                className={`rounded-md border p-3 text-left transition-colors cursor-pointer ${
                  active
                    ? "border-accent-selection bg-accent-selection/10"
                    : "border-border-control bg-surface-canvas hover:bg-surface-raised"
                }`}
              >
                <div className="text-xs font-medium text-ink-primary">{title}</div>
                <div className="mt-1 text-[11px] text-ink-muted">{desc}</div>
              </button>
            );
          })}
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
