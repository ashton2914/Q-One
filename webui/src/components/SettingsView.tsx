import { useEffect, useRef, useState, type FormEvent } from "react";
import { Archive, Download, RotateCcw, Trash2, Upload } from "lucide-react";
import { E2eeRpcClient, fromBase64, toBase64 } from "../lib/e2eeClient";
import {
  formatBytes,
  type BackupConfig,
  type BackupEntry,
  type RegistrationPolicy,
  type ServerInfo,
} from "../lib/types";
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

  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [backupConfig, setBackupConfig] = useState<BackupConfig>({
    enabled: false,
    intervalHours: 24,
    retainCount: 7,
    includeProjects: true,
  });
  const [manualIncludeProjects, setManualIncludeProjects] = useState(true);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupProgress, setBackupProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [restoreConfirm, setRestoreConfirm] = useState<BackupEntry | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<BackupEntry | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHost(serverInfo.listenHost);
    setPort(String(serverInfo.listenPort));
  }, [serverInfo.listenHost, serverInfo.listenPort]);

  async function loadBackups() {
    try {
      const res = await client.call<{ backups: BackupEntry[]; config: BackupConfig }>(
        "admin.backup.list",
      );
      if (res.status === 200 && res.result) {
        setBackups(res.result.backups);
        setBackupConfig(res.result.config);
      }
    } catch {
      // handled on action
    }
  }

  useEffect(() => {
    void loadBackups();
  }, []);

  async function handleSaveBackupConfig(next: BackupConfig) {
    setError(null);
    setBackupNotice(null);
    setBackupBusy(true);
    try {
      const res = await client.call<BackupConfig>("admin.backup.updateConfig", {
        enabled: next.enabled,
        intervalHours: next.intervalHours,
        retainCount: next.retainCount,
        includeProjects: next.includeProjects ?? true,
      });
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to update backup schedule.");
        return;
      }
      setBackupConfig(res.result);
      setBackupNotice("Backup schedule saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update backup schedule.");
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleCreateBackup() {
    setError(null);
    setBackupNotice(null);
    setBackupBusy(true);
    try {
      const res = await client.call<BackupEntry>("admin.backup.create", {
        includeProjects: manualIncludeProjects,
      });
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to create backup.");
        return;
      }
      setBackupNotice(`Created backup ${res.result.filename}`);
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create backup.");
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleDownloadBackup(b: BackupEntry) {
    setError(null);
    setBackupNotice(null);
    setBackupBusy(true);
    setBackupProgress({ label: `Downloading ${b.filename}...`, done: 0, total: b.sizeBytes });
    try {
      const chunks: Uint8Array[] = [];
      let offset = 0;
      const CHUNK_LEN = 4 * 1024 * 1024;
      while (true) {
        const res = await client.call<{ chunkBase64: string; totalBytes: number; done: boolean }>(
          "admin.backup.downloadChunk",
          { id: b.id, offset, length: CHUNK_LEN },
        );
        if (res.status !== 200 || !res.result) {
          setError(res.error ?? "Failed to download backup.");
          return;
        }
        const bytes = res.result.chunkBase64 ? fromBase64(res.result.chunkBase64) : new Uint8Array(0);
        if (bytes.length > 0) {
          chunks.push(bytes);
          offset += bytes.length;
        }
        setBackupProgress({
          label: `Downloading ${b.filename}...`,
          done: offset,
          total: res.result.totalBytes || b.sizeBytes,
        });
        if (res.result.done) break;
      }
      const blob = new Blob(chunks as BlobPart[], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = b.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to download backup.");
    } finally {
      setBackupProgress(null);
      setBackupBusy(false);
    }
  }

  async function handleUploadBackupFile(file: File) {
    setError(null);
    setBackupNotice(null);
    setBackupBusy(true);
    setBackupProgress({ label: `Uploading ${file.name}...`, done: 0, total: file.size });
    let uploadId: string | null = null;
    try {
      const initRes = await client.call<{ uploadId: string }>("admin.backup.uploadInit");
      if (initRes.status !== 200 || !initRes.result) {
        setError(initRes.error ?? "Failed to start backup upload.");
        return;
      }
      uploadId = initRes.result.uploadId;
      const CHUNK_BYTES = 4 * 1024 * 1024;
      for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
        const end = Math.min(offset + CHUNK_BYTES, file.size);
        const chunk = new Uint8Array(await file.slice(offset, end).arrayBuffer());
        const cRes = await client.call("admin.backup.uploadChunk", {
          uploadId,
          chunkBase64: toBase64(chunk),
        });
        if (cRes.status !== 200) {
          setError(cRes.error ?? "Failed to upload backup chunk.");
          void client.call("admin.backup.uploadAbort", { uploadId }).catch(() => undefined);
          return;
        }
        setBackupProgress({ label: `Uploading ${file.name}...`, done: end, total: file.size });
      }
      const finRes = await client.call<BackupEntry>("admin.backup.uploadFinish", { uploadId });
      if (finRes.status !== 200 || !finRes.result) {
        setError(finRes.error ?? "Uploaded archive is not a valid Q-One Server backup.");
        return;
      }
      setBackupNotice(`Uploaded backup ${finRes.result.filename}`);
      await loadBackups();
    } catch (err) {
      if (uploadId) {
        void client.call("admin.backup.uploadAbort", { uploadId }).catch(() => undefined);
      }
      setError(err instanceof Error ? err.message : "Failed to upload backup.");
    } finally {
      setBackupProgress(null);
      setBackupBusy(false);
    }
  }

  async function handleRestoreConfirmed() {
    if (!restoreConfirm) return;
    setError(null);
    setBackupNotice(null);
    setBackupBusy(true);
    try {
      const res = await client.call<{ ok: boolean; preRestoreBackup: BackupEntry }>(
        "admin.backup.restore",
        { id: restoreConfirm.id },
      );
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to restore backup.");
        return;
      }
      setRestoreConfirm(null);
      setBackupNotice(
        `Restored from ${restoreConfirm.filename}. Safety snapshot saved: ${res.result.preRestoreBackup.filename}`,
      );
      await loadBackups();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restore backup.");
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleDeleteConfirmed() {
    if (!deleteConfirm) return;
    setError(null);
    setBackupNotice(null);
    setBackupBusy(true);
    try {
      const res = await client.call("admin.backup.delete", { id: deleteConfirm.id });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to delete backup.");
        return;
      }
      setDeleteConfirm(null);
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete backup.");
    } finally {
      setBackupBusy(false);
    }
  }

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

      {/* 4. Backup & Restore */}
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
          Backup &amp; Restore
        </h3>
        <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface-chrome">
          <div className="space-y-3 px-4 py-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-ink-primary">Automatic Backups</div>
                <div className="text-[11px] text-ink-muted">
                  Periodically snapshot database, configuration, identity key, and optional project blobs
                </div>
              </div>
              <Switch
                checked={backupConfig.enabled}
                disabled={backupBusy}
                label="Toggle Automatic Backups"
                onChange={(next) => {
                  const updated = { ...backupConfig, enabled: next };
                  setBackupConfig(updated);
                  void handleSaveBackupConfig(updated);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle/60 pt-2.5">
              <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                <label className="flex items-center gap-1.5">
                  <span>Every</span>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={String(backupConfig.intervalHours)}
                    disabled={backupBusy}
                    onChange={(e) =>
                      setBackupConfig((prev) => ({
                        ...prev,
                        intervalHours: Math.max(1, Number(e.target.value) || 24),
                      }))
                    }
                    className="h-7 w-16 rounded-md border border-border-control bg-surface-canvas px-2 font-mono text-xs text-ink-primary focus:border-border-focus focus:outline-none disabled:opacity-50"
                    title="Interval (hours)"
                  />
                  <span>h</span>
                </label>

                <label className="flex items-center gap-1.5">
                  <span>Keep</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={String(backupConfig.retainCount)}
                    disabled={backupBusy}
                    onChange={(e) =>
                      setBackupConfig((prev) => ({
                        ...prev,
                        retainCount: Math.max(1, Number(e.target.value) || 7),
                      }))
                    }
                    className="h-7 w-14 rounded-md border border-border-control bg-surface-canvas px-2 font-mono text-xs text-ink-primary focus:border-border-focus focus:outline-none disabled:opacity-50"
                    title="Retain count"
                  />
                </label>

                <span className="h-4 w-px bg-border-subtle" />

                <label className="flex items-center gap-1.5 cursor-pointer">
                  <Switch
                    checked={backupConfig.includeProjects !== false}
                    disabled={backupBusy}
                    label="Include projects &amp; permissions"
                    onChange={(next) => {
                      const updated = { ...backupConfig, includeProjects: next };
                      setBackupConfig(updated);
                      void handleSaveBackupConfig(updated);
                    }}
                  />
                  <span>Include projects</span>
                </label>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={backupBusy}
                onClick={() => void handleSaveBackupConfig(backupConfig)}
              >
                Save
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
            <div>
              <div className="text-xs font-medium text-ink-primary">Manual Backup &amp; Upload</div>
              <div className="text-[11px] text-ink-muted">
                Create a server snapshot or upload a <span className="font-mono">.qone-backup.zip</span> archive
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer">
                <Switch
                  checked={manualIncludeProjects}
                  disabled={backupBusy}
                  label="Include project files &amp; permissions"
                  onChange={setManualIncludeProjects}
                />
                <span>Include projects</span>
              </label>
              <Button
                type="button"
                variant="primary"
                disabled={backupBusy}
                onClick={() => void handleCreateBackup()}
              >
                <Archive className="h-3.5 w-3.5" /> Create Backup
              </Button>
              <span className="h-4 w-px bg-border-subtle" />
              <input
                ref={uploadInputRef}
                type="file"
                accept=".zip,.qone-backup.zip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void handleUploadBackupFile(f);
                }}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={backupBusy}
                onClick={() => uploadInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" /> Upload Backup
              </Button>
            </div>
          </div>

          {backupProgress && (
            <div className="px-4 py-2.5 space-y-1">
              <div className="flex justify-between font-mono text-[11px] text-ink-muted">
                <span>{backupProgress.label}</span>
                <span>
                  {formatBytes(backupProgress.done)} / {formatBytes(backupProgress.total)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                <div
                  className="h-full bg-accent-selection transition-all"
                  style={{
                    width: `${
                      backupProgress.total > 0
                        ? Math.min(100, Math.round((backupProgress.done / backupProgress.total) * 100))
                        : 100
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {backupNotice && (
            <div className="px-4 py-2 text-xs text-accent-active">{backupNotice}</div>
          )}

          {backups.length === 0 ? (
            <div className="px-4 py-4 text-center text-xs text-ink-muted">
              No backups created yet.
            </div>
          ) : (
            <div className="divide-y divide-border-subtle">
              {backups.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-mono text-xs text-ink-primary">
                        {b.filename}
                      </span>
                      <Badge tone={b.trigger === "auto" ? "blue" : b.trigger === "pre-restore" ? "amber" : "neutral"}>
                        {b.trigger}
                      </Badge>
                      <Badge tone={b.includeProjects === false ? "amber" : "emerald"}>
                        {b.includeProjects === false ? "Config Only" : "Full"}
                      </Badge>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                      {formatBytes(b.sizeBytes)} · {new Date(b.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={backupBusy}
                      onClick={() => void handleDownloadBackup(b)}
                    >
                      <Download className="h-3 w-3" /> Download
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={backupBusy}
                      onClick={() => setRestoreConfirm(b)}
                    >
                      <RotateCcw className="h-3 w-3" /> Restore
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      disabled={backupBusy}
                      onClick={() => setDeleteConfirm(b)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <Modal
        open={restoreConfirm !== null}
        onClose={() => {
          if (!backupBusy) setRestoreConfirm(null);
        }}
        title="Restore Server from Backup"
      >
        {restoreConfirm && (
          <div className="space-y-4">
            <p className="text-xs text-ink-secondary">
              Restore database and configuration
              {restoreConfirm.includeProjects !== false ? ", and all project files" : ""} from{" "}
              <span className="font-mono text-ink-primary">{restoreConfirm.filename}</span>? A
              pre-restore safety backup will be created automatically before overwriting live data.
            </p>
            {restoreConfirm.includeProjects === false && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                This is a <span className="font-semibold">Config Only</span> backup (excludes
                project files and project-internal permissions). Restoring it will replace the
                live project list with an empty project list, while preserving users, teams, and
                server settings.
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={backupBusy}
                onClick={() => setRestoreConfirm(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={backupBusy}
                onClick={() => void handleRestoreConfirmed()}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {backupBusy ? "Restoring..." : "Restore Backup"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={deleteConfirm !== null}
        onClose={() => {
          if (!backupBusy) setDeleteConfirm(null);
        }}
        title="Delete Backup"
      >
        {deleteConfirm && (
          <div className="space-y-4">
            <p className="text-xs text-ink-secondary">
              Delete backup{" "}
              <span className="font-mono text-ink-primary">{deleteConfirm.filename}</span>? This
              cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={backupBusy}
                onClick={() => setDeleteConfirm(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={backupBusy}
                onClick={() => void handleDeleteConfirmed()}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {backupBusy ? "Deleting..." : "Delete"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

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
