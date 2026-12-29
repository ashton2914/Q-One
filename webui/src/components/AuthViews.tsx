import { useRef, useState, type FormEvent } from "react";
import { Lock, ShieldCheck, KeyRound, RotateCcw, Upload, UserPlus } from "lucide-react";
import { E2eeRpcClient, toBase64 } from "../lib/e2eeClient";
import { formatBytes, type AuthenticatedUser, type ServerInfo } from "../lib/types";
import { QOneLogo } from "./QOneLogo";
import { Badge, Button, Input, Switch } from "./ui";

const LAST_USERNAME_KEY = "qone_server_last_username";

export function InitialAdminSetupView({
  client,
  fingerprint,
  onSetupComplete,
}: {
  client: E2eeRpcClient;
  fingerprint: string;
  onSetupComplete: (token?: string, user?: AuthenticatedUser, remember?: boolean) => Promise<void>;
}) {
  const [mode, setMode] = useState<"create" | "restore">("create");
  const [username, setUsername] = useState("admin");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === "restore") {
      if (!backupFile) {
        setError("Please select a .qone-backup.zip archive.");
        return;
      }
      setBusy(true);
      let uploadId: string | null = null;
      try {
        const initRes = await client.call<{ uploadId: string }>(
          "admin.setup.restoreUploadInit",
        );
        if (initRes.status !== 200 || !initRes.result) {
          setError(initRes.error ?? "Failed to start backup upload.");
          return;
        }
        uploadId = initRes.result.uploadId;
        const CHUNK_BYTES = 4 * 1024 * 1024;
        for (let offset = 0; offset < backupFile.size; offset += CHUNK_BYTES) {
          const end = Math.min(offset + CHUNK_BYTES, backupFile.size);
          const chunk = new Uint8Array(
            await backupFile.slice(offset, end).arrayBuffer(),
          );
          const cRes = await client.call("admin.setup.restoreUploadChunk", {
            uploadId,
            chunkBase64: toBase64(chunk),
          });
          if (cRes.status !== 200) {
            setError(cRes.error ?? "Failed to upload backup chunk.");
            void client
              .call("admin.setup.restoreUploadAbort", { uploadId })
              .catch(() => undefined);
            return;
          }
          setUploadProgress({ done: end, total: backupFile.size });
        }
        const finRes = await client.call("admin.setup.restoreUploadFinish", {
          uploadId,
        });
        if (finRes.status !== 200) {
          setError(
            finRes.error ??
              "Uploaded archive is not a valid Q-One Server backup.",
          );
          return;
        }
        await onSetupComplete();
      } catch (err) {
        if (uploadId) {
          void client
            .call("admin.setup.restoreUploadAbort", { uploadId })
            .catch(() => undefined);
        }
        setError(
          err instanceof Error ? err.message : "Failed to restore from backup.",
        );
      } finally {
        setUploadProgress(null);
        setBusy(false);
      }
      return;
    }

    const trimmedUser = username.trim();
    if (!trimmedUser) {
      setError("Admin username is required.");
      return;
    }
    if (!password.trim()) {
      setError("Admin password cannot be empty.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const res = await client.call<{ token: string; user: AuthenticatedUser }>("admin.setup", {
        username: trimmedUser,
        displayName: displayName.trim() || trimmedUser,
        password,
      });
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Initial admin setup failed.");
        return;
      }
      if (rememberMe) {
        localStorage.setItem(LAST_USERNAME_KEY, trimmedUser);
      } else {
        localStorage.removeItem(LAST_USERNAME_KEY);
      }
      await onSetupComplete(res.result.token, res.result.user, rememberMe);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Initial admin setup failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-chrome p-4">
      <div className="w-full max-w-md rounded-xl border border-border-control bg-surface-canvas p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <QOneLogo className="h-7 w-7 text-ink-primary" />
            <div>
              <h1 className="text-base font-semibold text-ink-primary">Q-One Server</h1>
              <p className="text-xs text-ink-muted">
                {mode === "create"
                  ? "Create Root Admin Account"
                  : "Restore from Server Backup"}
              </p>
            </div>
          </div>
          <Badge tone="amber">Initial Setup</Badge>
        </div>

        <div className="mb-4 rounded-md border border-border-subtle bg-surface-chrome p-3 text-xs">
          <div className="mb-1 flex items-center gap-1.5 text-accent-active">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>End-to-End Encrypted Channel Active</span>
          </div>
          <p className="font-mono text-[11px] text-ink-muted break-all">{fingerprint}</p>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-1 rounded-md border border-border-subtle bg-surface-chrome p-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMode("create");
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
              mode === "create"
                ? "bg-surface-canvas text-ink-primary shadow-sm"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Create Admin</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMode("restore");
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
              mode === "restore"
                ? "bg-surface-canvas text-ink-primary shadow-sm"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restore Backup</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "restore" ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.qone-backup.zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setBackupFile(file);
                  setError(null);
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-border-control bg-surface-chrome px-3 py-5 text-center transition-colors hover:border-border-focus"
              >
                <Upload className="h-5 w-5 text-ink-muted" />
                {backupFile ? (
                  <>
                    <span className="font-mono text-xs font-medium text-ink-primary break-all">
                      {backupFile.name}
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted">
                      {formatBytes(backupFile.size)}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-xs font-medium text-ink-primary">
                      Select Backup Archive
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted">
                      .qone-backup.zip
                    </span>
                  </>
                )}
              </button>
              <p className="text-[11px] leading-relaxed text-ink-muted">
                Restoring from a backup archive replaces the empty server database
                with the backed-up accounts, permissions, and projects. Afterward,
                unlock the server using the restored admin password.
              </p>
              {uploadProgress && (
                <div className="space-y-1">
                  <div className="flex justify-between font-mono text-[11px] text-ink-muted">
                    <span>Uploading backup...</span>
                    <span>
                      {formatBytes(uploadProgress.done)} /{" "}
                      {formatBytes(uploadProgress.total)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-chrome">
                    <div
                      className="h-full bg-ink-primary transition-all"
                      style={{
                        width: `${
                          uploadProgress.total > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  (uploadProgress.done / uploadProgress.total) *
                                    100,
                                ),
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}
              {error && <p className="text-xs text-accent-danger">{error}</p>}
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={busy || !backupFile}
              >
                {busy ? "Restoring Backup..." : "Restore Server from Backup"}
              </Button>
            </>
          ) : (
            <>
              <div>
                <label className="mb-1 block text-xs text-ink-secondary">Admin Username</label>
                <Input
                  name="username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  required
                  autoFocus
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-ink-secondary">
                  Display Name <span className="text-ink-subtle">(optional)</span>
                </label>
                <Input
                  name="displayName"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Administrator"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-ink-secondary">Admin Password</label>
                <Input
                  type="password"
                  name="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-ink-secondary">Confirm Password</label>
                <Input
                  type="password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>
              <label className="flex items-center justify-between py-0.5 text-xs text-ink-secondary select-none">
                <span>Keep me signed in (7 days)</span>
                <Switch
                  checked={rememberMe}
                  onChange={setRememberMe}
                  label="Keep me signed in for 7 days"
                />
              </label>
              {error && <p className="text-xs text-accent-danger">{error}</p>}
              <Button type="submit" variant="primary" className="w-full" disabled={busy}>
                {busy ? "Creating Admin..." : "Create Admin & Unlock Server"}
              </Button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}

export function UnlockServerView({
  client,
  fingerprint,
  onUnlocked,
}: {
  client: E2eeRpcClient;
  fingerprint: string;
  onUnlocked: (token?: string, user?: AuthenticatedUser, remember?: boolean) => Promise<void>;
}) {
  const [username, setUsername] = useState(
    () => localStorage.getItem(LAST_USERNAME_KEY) ?? "",
  );
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await client.call("admin.unlock", { username, password });
      if (res.status !== 200) {
        setError(res.error ?? "Unlock failed.");
        return;
      }
      if (rememberMe) {
        localStorage.setItem(LAST_USERNAME_KEY, username);
      } else {
        localStorage.removeItem(LAST_USERNAME_KEY);
      }
      const loginRes = await client.call<{ token: string; user: AuthenticatedUser }>("auth.login", {
        username,
        password,
      });
      if (loginRes.status === 200 && loginRes.result) {
        await onUnlocked(loginRes.result.token, loginRes.result.user, rememberMe);
      } else {
        await onUnlocked();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unlock failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-chrome p-4">
      <div className="w-full max-w-md rounded-xl border border-border-control bg-surface-canvas p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <QOneLogo className="h-7 w-7 text-ink-primary" />
            <div>
              <h1 className="text-base font-semibold text-ink-primary">Q-One Server</h1>
              <p className="text-xs text-ink-muted">Server Master Key Locked</p>
            </div>
          </div>
          <Badge tone="amber">
            <Lock className="h-3 w-3" /> Locked
          </Badge>
        </div>

        <div className="mb-4 rounded-md border border-border-subtle bg-surface-chrome p-3 text-xs">
          <div className="mb-1 flex items-center gap-1.5 text-accent-active">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>End-to-End Encrypted Channel Active</span>
          </div>
          <p className="font-mono text-[11px] text-ink-muted break-all">{fingerprint}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Server Admin Username</label>
            <Input
              name="username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              required
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Admin Password</label>
            <Input
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>
          <label className="flex items-center justify-between py-0.5 text-xs text-ink-secondary select-none">
            <span>Keep me signed in (7 days)</span>
            <Switch
              checked={rememberMe}
              onChange={setRememberMe}
              label="Keep me signed in for 7 days"
            />
          </label>
          {error && <p className="text-xs text-accent-danger">{error}</p>}
          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? "Unlocking..." : "Unlock Server"}
          </Button>
        </form>
      </div>
    </div>
  );
}

export function AuthScreen({
  client,
  serverInfo,
  onLoggedIn,
}: {
  client: E2eeRpcClient;
  serverInfo: ServerInfo;
  onLoggedIn: (token: string, user: AuthenticatedUser, remember?: boolean) => Promise<void>;
}) {
  const canSelfRegister = serverInfo.registrationPolicy !== "admin_only";
  const [tab, setTab] = useState<"login" | "register">("login");
  const [username, setUsername] = useState(
    () => localStorage.getItem(LAST_USERNAME_KEY) ?? "",
  );
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (tab === "login") {
        const res = await client.call<{ token: string; user: AuthenticatedUser }>("auth.login", {
          username,
          password,
        });
        if (res.status !== 200 || !res.result) {
          setError(res.error ?? "Login failed.");
          return;
        }
        if (rememberMe) {
          localStorage.setItem(LAST_USERNAME_KEY, username);
        } else {
          localStorage.removeItem(LAST_USERNAME_KEY);
        }
        await onLoggedIn(res.result.token, res.result.user, rememberMe);
      } else {
        const res = await client.call<{ userId: string; approved: boolean }>("auth.register", {
          username,
          displayName: displayName || username,
          password,
        });
        if (res.status !== 200 || !res.result) {
          setError(res.error ?? "Registration failed.");
          return;
        }
        if (res.result.approved) {
          setNotice("Account created and approved. You can now sign in.");
        } else {
          setNotice("Registration submitted. Waiting for Server Admin approval.");
        }
        setTab("login");
        setPassword("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-chrome p-4">
      <div className="w-full max-w-md rounded-xl border border-border-control bg-surface-canvas p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <QOneLogo className="h-7 w-7 text-ink-primary" />
            <div>
              <h1 className="text-base font-semibold text-ink-primary">Q-One Server</h1>
              <p className="font-mono text-[11px] text-ink-muted">v{serverInfo.serverVersion}</p>
            </div>
          </div>
          <Badge tone="emerald">
            <ShieldCheck className="h-3 w-3" /> E2EE
          </Badge>
        </div>

        {canSelfRegister && (
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-md bg-surface-chrome p-1 border border-border-subtle">
            <button
              type="button"
              onClick={() => {
                setTab("login");
                setError(null);
              }}
              className={`rounded py-1.5 text-xs font-medium cursor-pointer ${
                tab === "login" ? "bg-surface-raised text-ink-primary" : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab("register");
                setError(null);
              }}
              className={`flex items-center justify-center gap-1 rounded py-1.5 text-xs font-medium cursor-pointer ${
                tab === "register" ? "bg-surface-raised text-ink-primary" : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" /> Register
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Username</label>
            <Input
              name="username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="username"
              required
              autoFocus
            />
          </div>
          {tab === "register" && (
            <div>
              <label className="mb-1 block text-xs text-ink-secondary">Display Name</label>
              <Input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Jane Doe"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Password</label>
            <Input
              type="password"
              name="password"
              autoComplete={tab === "register" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>
          {tab === "login" && (
            <label className="flex items-center justify-between py-0.5 text-xs text-ink-secondary select-none">
              <span>Keep me signed in (7 days)</span>
              <Switch
                checked={rememberMe}
                onChange={setRememberMe}
                label="Keep me signed in for 7 days"
              />
            </label>
          )}
          {notice && <p className="text-xs text-accent-active">{notice}</p>}
          {error && <p className="text-xs text-accent-danger">{error}</p>}
          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? "Working..." : tab === "login" ? "Sign In" : "Create Account"}
          </Button>
        </form>

        <p className="mt-4 font-mono text-[10px] text-ink-subtle break-all">
          ID: {serverInfo.fingerprint}
        </p>
      </div>
    </div>
  );
}

export function ForcedPasswordChangeView({
  client,
  user,
  onChanged,
  onSignOut,
}: {
  client: E2eeRpcClient;
  user: AuthenticatedUser;
  onChanged: () => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirm) {
      setError("New passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await client.call("auth.changePassword", { oldPassword, newPassword });
      if (res.status !== 200) {
        setError(res.error ?? "Password update failed.");
        return;
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-chrome p-4">
      <div className="w-full max-w-md rounded-xl border border-border-control bg-surface-canvas p-6 shadow-2xl">
        <div className="mb-4 flex items-center gap-2.5">
          <KeyRound className="h-5 w-5 text-accent-warning" />
          <div>
            <h1 className="text-base font-semibold text-ink-primary">Password Change Required</h1>
            <p className="text-xs text-ink-muted">
              Signed in as <span className="font-mono text-ink-secondary">{user.username}</span>
            </p>
          </div>
        </div>
        <p className="mb-4 text-xs text-ink-muted">
          Your account has a temporary password. Set a new personal password before continuing.
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Temporary / Current Password</label>
            <Input
              type="password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">New Password</label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Confirm New Password</label>
            <Input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </div>
          {error && <p className="text-xs text-accent-danger">{error}</p>}
          <div className="flex gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={onSignOut} disabled={busy}>
              Sign Out
            </Button>
            <Button type="submit" variant="primary" className="flex-1" disabled={busy}>
              {busy ? "Updating..." : "Update Password"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
