import { useEffect, useState, type FormEvent } from "react";
import {
  Check,
  FolderOpen,
  KeyRound,
  Lock,
  Plus,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import { QOneServerClient } from "../lib/serverClient";
import type { ServerInfo, ServerProjectSummary, ServerUser } from "../lib/serverSync";
import type { SavedServerConnection } from "../lib/tauriApi";
import { QOneLogo } from "./QOneLogo";
import { Badge, Button, Input, Modal } from "./ui";

export interface ConnectedServerContext {
  connection: SavedServerConnection;
  client: QOneServerClient;
  serverInfo: ServerInfo;
  user: ServerUser;
  projectSummary: ServerProjectSummary;
}

type ModalStep = "servers" | "tofu" | "unlock" | "auth" | "changePw" | "projects";

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function ServerConnectModal({
  open,
  savedServers,
  onSaveServers,
  onOpenRemoteProject,
  onClose,
}: {
  open: boolean;
  savedServers: SavedServerConnection[];
  onSaveServers: (next: SavedServerConnection[]) => Promise<void>;
  onOpenRemoteProject: (ctx: ConnectedServerContext) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [step, setStep] = useState<ModalStep>("servers");
  const [label, setLabel] = useState("Q-One Server");
  const [url, setUrl] = useState("http://127.0.0.1:8742");
  const [activeConn, setActiveConn] = useState<SavedServerConnection | null>(null);
  const [client, setClient] = useState<QOneServerClient | null>(null);
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [user, setUser] = useState<ServerUser | null>(null);
  const [projects, setProjects] = useState<ServerProjectSummary[]>([]);

  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep("servers");
      setError(null);
      setNotice(null);
      setPassword("");
    }
  }, [open]);

  async function initiateConnect(conn: SavedServerConnection) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const c = new QOneServerClient(conn.url, conn.pinnedFingerprint ?? null);
      await c.connect(conn.pinnedFingerprint ?? null);
      const infoRes = await c.call<ServerInfo>("server.info");
      if (infoRes.status !== 200 || !infoRes.result) {
        throw new Error(infoRes.error ?? "Failed to read server info.");
      }
      setClient(c);
      setServerInfo(infoRes.result);
      setActiveConn(conn);
      setUsername(conn.lastUsername ?? "");

      if (!conn.pinnedFingerprint) {
        setStep("tofu");
        return;
      }
      if (infoRes.result.serverLocked) {
        setStep("unlock");
        return;
      }
      setStep("auth");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAndConnect(e: FormEvent) {
    e.preventDefault();
    const cleanUrl = url.trim().replace(/\/$/, "");
    if (!cleanUrl) return;
    const existing = savedServers.find((s) => s.url === cleanUrl);
    if (existing) {
      await initiateConnect(existing);
      return;
    }
    const nextConn: SavedServerConnection = {
      id: `srv-${Date.now()}`,
      label: label.trim() || cleanUrl,
      url: cleanUrl,
      pinnedFingerprint: null,
      lastUsername: null,
    };
    await onSaveServers([nextConn, ...savedServers]);
    await initiateConnect(nextConn);
  }

  async function handleTrustFingerprint() {
    if (!activeConn || !serverInfo) return;
    const pinned: SavedServerConnection = {
      ...activeConn,
      pinnedFingerprint: serverInfo.fingerprint,
    };
    const nextList = savedServers.some((s) => s.id === pinned.id)
      ? savedServers.map((s) => (s.id === pinned.id ? pinned : s))
      : [pinned, ...savedServers];
    await onSaveServers(nextList);
    setActiveConn(pinned);
    setStep(serverInfo.serverLocked ? "unlock" : "auth");
  }

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    if (!client || !activeConn) return;
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("admin.unlock", { username, password });
      if (res.status !== 200) {
        setError(res.error ?? "Unlock failed.");
        return;
      }
      const infoRes = await client.call<ServerInfo>("server.info");
      if (infoRes.status === 200 && infoRes.result) {
        setServerInfo(infoRes.result);
      }
      const loginRes = await client.call<{ token: string; user: ServerUser }>("auth.login", {
        username,
        password,
      });
      if (loginRes.status === 200 && loginRes.result) {
        client.authToken = loginRes.result.token;
        setUser(loginRes.result.user);
        const updatedConn: SavedServerConnection = {
          ...activeConn,
          lastUsername: loginRes.result.user.username,
        };
        const nextList = savedServers.map((s) => (s.id === updatedConn.id ? updatedConn : s));
        await onSaveServers(nextList);
        setActiveConn(updatedConn);
        if (loginRes.result.user.mustChangePassword) {
          setStep("changePw");
          return;
        }
        await loadProjects(client);
        return;
      }
      setStep("auth");
    } finally {
      setBusy(false);
    }
  }

  async function loadProjects(c: QOneServerClient) {
    const pRes = await c.call<ServerProjectSummary[]>("project.list");
    if (pRes.status !== 200 || !pRes.result) {
      throw new Error(pRes.error ?? "Failed to load server projects.");
    }
    setProjects(pRes.result);
    setStep("projects");
  }

  async function handleAuth(e: FormEvent) {
    e.preventDefault();
    if (!client || !activeConn) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (authTab === "login") {
        const res = await client.call<{ token: string; user: ServerUser }>("auth.login", {
          username,
          password,
        });
        if (res.status !== 200 || !res.result) {
          setError(res.error ?? "Login failed.");
          return;
        }
        client.authToken = res.result.token;
        setUser(res.result.user);

        const updatedConn: SavedServerConnection = {
          ...activeConn,
          lastUsername: res.result.user.username,
        };
        const nextList = savedServers.map((s) => (s.id === updatedConn.id ? updatedConn : s));
        await onSaveServers(nextList);
        setActiveConn(updatedConn);

        if (res.result.user.mustChangePassword) {
          setStep("changePw");
          return;
        }
        await loadProjects(client);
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
        setNotice(
          res.result.approved
            ? t("server.registerApproved")
            : t("server.registerPending"),
        );
        setAuthTab("login");
        setPassword("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!client || !user) return;
    if (newPw !== confirmPw) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("auth.changePassword", {
        oldPassword: oldPw,
        newPassword: newPw,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Password update failed.");
        return;
      }
      setUser({ ...user, mustChangePassword: false });
      await loadProjects(client);
    } finally {
      setBusy(false);
    }
  }

  async function handleSelectProject(proj: ServerProjectSummary) {
    if (!activeConn || !client || !serverInfo || !user) return;
    setBusy(true);
    setError(null);
    try {
      await onOpenRemoteProject({
        connection: activeConn,
        client,
        serverInfo,
        user,
        projectSummary: proj,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("server.connectTitle")}
      icon={<Server className="h-4 w-4 text-ink-secondary" />}
      size="md"
    >
      <div className="space-y-4">
        {error && (
          <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-md border border-accent-active/40 bg-accent-active/10 px-3 py-2 text-xs text-accent-active">
            {notice}
          </div>
        )}

        {step === "servers" && (
          <div className="space-y-4">
            {savedServers.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-ink-secondary">
                  {t("server.savedServers")}
                </div>
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {savedServers.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between rounded-md border border-border-subtle bg-surface-chrome px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-ink-primary">{s.label}</span>
                          {s.pinnedFingerprint && (
                            <Badge tone="active">
                              <ShieldCheck className="h-3 w-3" /> TOFU
                            </Badge>
                          )}
                        </div>
                        <div className="truncate font-mono text-[11px] text-ink-muted">{s.url}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void initiateConnect(s)}
                        >
                          {t("server.connectBtn")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() =>
                            void onSaveServers(savedServers.filter((x) => x.id !== s.id))
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5 text-accent-danger" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={handleAddAndConnect}
              className="space-y-2.5 rounded-md border border-border-subtle bg-surface-chrome p-3"
            >
              <div className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                <Plus className="h-3.5 w-3.5" /> {t("server.newConnection")}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Lab Server"
                  required
                />
                <Input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="http://127.0.0.1:8742"
                  className="font-mono"
                  required
                />
              </div>
              <div className="flex justify-end">
                <Button type="submit" variant="primary" disabled={busy}>
                  {busy ? t("server.connecting") : t("server.connectBtn")}
                </Button>
              </div>
            </form>
          </div>
        )}

        {step === "tofu" && serverInfo && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs text-accent-warning">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{t("server.tofuPrompt")}</span>
            </div>
            <div className="rounded-md border border-border-control bg-surface-chrome p-3 font-mono text-xs text-ink-secondary break-all">
              {serverInfo.fingerprint}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setStep("servers")}>
                {t("common.cancel")}
              </Button>
              <Button type="button" variant="primary" onClick={() => void handleTrustFingerprint()}>
                <Check className="h-3.5 w-3.5" /> {t("server.trustFingerprint")}
              </Button>
            </div>
          </div>
        )}

        {step === "unlock" && (
          <form onSubmit={handleUnlock} className="space-y-3">
            <div className="flex items-center gap-2 text-xs text-accent-warning">
              <Lock className="h-4 w-4" />
              <span>{t("server.lockedPrompt")}</span>
            </div>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Server Admin username"
              required
              autoFocus
            />
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Admin password"
              required
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setStep("servers")}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {t("server.unlockBtn")}
              </Button>
            </div>
          </form>
        )}

        {step === "auth" && serverInfo && (
          <form onSubmit={handleAuth} className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <QOneLogo className="h-4 w-4 text-ink-primary" />
                <span className="text-xs font-medium text-ink-primary">{activeConn?.label}</span>
              </div>
              <Badge tone="active">
                <ShieldCheck className="h-3 w-3" /> E2EE
              </Badge>
            </div>

            {serverInfo.registrationPolicy !== "admin_only" && (
              <div className="grid grid-cols-2 gap-1 rounded-md border border-border-subtle bg-surface-chrome p-1">
                <button
                  type="button"
                  onClick={() => setAuthTab("login")}
                  className={`rounded py-1 text-xs font-medium ${
                    authTab === "login"
                      ? "bg-surface-raised text-ink-primary"
                      : "text-ink-muted hover:text-ink-primary"
                  }`}
                >
                  {t("server.signIn")}
                </button>
                <button
                  type="button"
                  onClick={() => setAuthTab("register")}
                  className={`flex items-center justify-center gap-1 rounded py-1 text-xs font-medium ${
                    authTab === "register"
                      ? "bg-surface-raised text-ink-primary"
                      : "text-ink-muted hover:text-ink-primary"
                  }`}
                >
                  <UserPlus className="h-3 w-3" /> {t("server.register")}
                </button>
              </div>
            )}

            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              required
              autoFocus
            />
            {authTab === "register" && (
              <Input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Display Name"
              />
            )}
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              required
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setStep("servers")}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {authTab === "login" ? t("server.signIn") : t("server.register")}
              </Button>
            </div>
          </form>
        )}

        {step === "changePw" && (
          <form onSubmit={handleChangePassword} className="space-y-3">
            <div className="flex items-center gap-2 text-xs text-accent-warning">
              <KeyRound className="h-4 w-4" />
              <span>{t("server.changePasswordRequired")}</span>
            </div>
            <Input
              type="password"
              value={oldPw}
              onChange={(e) => setOldPw(e.target.value)}
              placeholder="Temporary password"
              required
            />
            <Input
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password"
              required
            />
            <Input
              type="password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="Confirm new password"
              required
            />
            <div className="flex justify-end">
              <Button type="submit" variant="primary" disabled={busy}>
                {t("common.confirm")}
              </Button>
            </div>
          </form>
        )}

        {step === "projects" && (
          <div className="space-y-3">
            <div className="text-xs font-medium text-ink-secondary">
              {t("server.selectProject")}
            </div>
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {projects.length === 0 ? (
                <p className="py-4 text-center text-xs text-ink-muted">
                  {t("server.noProjects")}
                </p>
              ) : (
                projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSelectProject(p)}
                    className="flex w-full items-center justify-between rounded-md border border-border-subtle bg-surface-chrome px-3 py-2.5 text-left hover:border-border-control hover:bg-surface-raised"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-ink-primary">{p.name}</span>
                        {p.isProjectAdmin ? (
                          <Badge tone="accent">Project Admin</Badge>
                        ) : (
                          <Badge tone="neutral">Member</Badge>
                        )}
                        {p.encryptedMode && (
                          <Badge tone="active">
                            <Lock className="h-3 w-3" /> Encrypted
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-ink-subtle">
                        {p.id} · {formatBytes(p.blobBytes)} · {p.memberCount} members
                      </div>
                    </div>
                    <FolderOpen className="h-4 w-4 text-ink-muted" />
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
