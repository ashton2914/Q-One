import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  FolderOpen,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import { confirmAction } from "../lib/confirm";
import {
  QOneServerClient,
  ServerFingerprintMismatchError,
} from "../lib/serverClient";
import type { ServerInfo, ServerProjectSummary, ServerUser } from "../lib/serverSync";
import {
  deleteServerSessionToken,
  loadServerSessionToken,
  saveServerSessionToken,
  type SavedServerConnection,
} from "../lib/tauriApi";
import { QOneLogo } from "./QOneLogo";
import { Badge, Button, Input, Modal } from "./ui";

export interface ConnectedServerContext {
  connection: SavedServerConnection;
  client: QOneServerClient;
  serverInfo: ServerInfo;
  user: ServerUser;
  projectSummary: ServerProjectSummary;
}

interface CachedServerSession {
  client: QOneServerClient;
  serverInfo: ServerInfo;
  user: ServerUser;
}

const sessionCache = new Map<string, CachedServerSession>();
const clientPool = new Map<string, QOneServerClient>();

export async function probeServerConnectionStatus(
  conn: SavedServerConnection,
): Promise<boolean> {
  const cleanUrl = conn.url.trim().replace(/\/$/, "");
  if (!cleanUrl) return false;

  const hasSessionOrToken =
    sessionCache.has(conn.id) ||
    Boolean(await loadServerSessionToken(conn.id).catch(() => null));
  if (!hasSessionOrToken) return false;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${cleanUrl}/api/v1/health`, {
      method: "GET",
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export function invalidateServerClientCache(serverId: string): void {
  clientPool.delete(serverId);
  sessionCache.delete(serverId);
}

export async function connectAndResolveRemoteProject(
  conn: SavedServerConnection,
  projectId: string,
): Promise<ConnectedServerContext> {
  let c: QOneServerClient | null = null;
  let info: ServerInfo | null = null;
  let loggedUser: ServerUser | null = null;

  const cached = sessionCache.get(conn.id);
  if (cached) {
    const meRes = await cached.client.call<ServerUser>("auth.me");
    if (meRes.status === 200 && meRes.result) {
      cached.user = meRes.result;
      c = cached.client;
      info = cached.serverInfo;
      loggedUser = meRes.result;
    } else {
      invalidateServerClientCache(conn.id);
    }
  }

  if (!c || !info || !loggedUser) {
    const cleanUrl = conn.url.trim().replace(/\/$/, "");
    let pooled = clientPool.get(conn.id);
    if (!pooled || pooled.baseUrl !== cleanUrl) {
      pooled = new QOneServerClient(conn.url, conn.pinnedFingerprint ?? null);
      clientPool.set(conn.id, pooled);
    }
    await pooled.ensureConnected(conn.pinnedFingerprint ?? null);
    const infoRes = await pooled.call<ServerInfo>("server.info");
    if (infoRes.status !== 200 || !infoRes.result) {
      throw new Error(infoRes.error ?? "Failed to read server info.");
    }
    if (!conn.pinnedFingerprint) {
      throw new Error("Server fingerprint is not verified yet.");
    }
    if (infoRes.result.serverLocked) {
      throw new Error("Server is locked.");
    }
    const savedToken = await loadServerSessionToken(conn.id).catch(() => null);
    if (!savedToken) {
      throw new Error("No saved session for this server.");
    }
    pooled.authToken = savedToken;
    const meRes = await pooled.call<ServerUser>("auth.me");
    if (meRes.status !== 200 || !meRes.result) {
      pooled.authToken = null;
      await deleteServerSessionToken(conn.id).catch(() => undefined);
      throw new Error(meRes.error ?? "Saved session expired.");
    }
    sessionCache.set(conn.id, {
      client: pooled,
      serverInfo: infoRes.result,
      user: meRes.result,
    });
    c = pooled;
    info = infoRes.result;
    loggedUser = meRes.result;
  }

  if (loggedUser.mustChangePassword) {
    throw new Error("Password change required.");
  }

  const pRes = await c.call<ServerProjectSummary[]>("project.list");
  if (pRes.status !== 200 || !pRes.result) {
    throw new Error(pRes.error ?? "Failed to load server projects.");
  }
  const projectSummary = pRes.result.find((p) => p.id === projectId);
  if (!projectSummary) {
    throw new Error("Remote project not found on server.");
  }

  return {
    connection: conn,
    client: c,
    serverInfo: info,
    user: loggedUser,
    projectSummary,
  };
}

type ModalStep = "servers" | "add" | "tofu" | "unlock" | "auth" | "changePw" | "projects";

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
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const [reachabilityById, setReachabilityById] = useState<
    Record<string, "checking" | "online" | "offline">
  >({});
  const [probing, setProbing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [savedTokenServerIds, setSavedTokenServerIds] = useState<Set<string>>(new Set());
  const [pendingFingerprintMismatch, setPendingFingerprintMismatch] = useState<{
    conn: SavedServerConnection;
    expectedFingerprint: string;
    actualFingerprint: string;
    fromCard: boolean;
  } | null>(null);

  async function probeServers(servers: SavedServerConnection[]) {
    if (servers.length === 0) return;
    setProbing(true);
    setReachabilityById((prev) => {
      const next = { ...prev };
      for (const s of servers) next[s.id] = "checking";
      return next;
    });
    await Promise.all(
      servers.map(async (s) => {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 2500);
        try {
          const cleanUrl = s.url.trim().replace(/\/$/, "");
          const res = await fetch(`${cleanUrl}/api/v1/health`, {
            method: "GET",
            signal: controller.signal,
          });
          setReachabilityById((prev) => ({
            ...prev,
            [s.id]: res.ok ? "online" : "offline",
          }));
        } catch {
          setReachabilityById((prev) => ({ ...prev, [s.id]: "offline" }));
        } finally {
          window.clearTimeout(timer);
        }
      }),
    );
    setProbing(false);
  }

  useEffect(() => {
    if (open) {
      setStep("servers");
      setError(null);
      setCardErrors({});
      setNotice(null);
      setPassword("");
      void probeServers(savedServers);
      void Promise.all(
        savedServers.map(async (s) => {
          try {
            const tok = await loadServerSessionToken(s.id);
            return tok ? s.id : null;
          } catch {
            return null;
          }
        }),
      ).then((ids) => {
        setSavedTokenServerIds(new Set(ids.filter((x): x is string => x !== null)));
      });
    }
  }, [open, savedServers]);

  async function loadProjects(c: QOneServerClient) {
    const pRes = await c.call<ServerProjectSummary[]>("project.list");
    if (pRes.status !== 200 || !pRes.result) {
      throw new Error(pRes.error ?? "Failed to load server projects.");
    }
    setProjects(pRes.result);
    setStep("projects");
  }

  async function enterServer(conn: SavedServerConnection, fromCard = false) {
    setBusy(true);
    setError(null);
    setCardErrors((prev) => {
      if (!(conn.id in prev)) return prev;
      const next = { ...prev };
      delete next[conn.id];
      return next;
    });
    setNotice(null);
    setActiveConn(conn);
    setUsername(conn.lastUsername ?? "");

    try {
      const cached = sessionCache.get(conn.id);
      if (cached) {
        const meRes = await cached.client.call<ServerUser>("auth.me");
        if (meRes.status === 200 && meRes.result) {
          cached.user = meRes.result;
          setClient(cached.client);
          setServerInfo(cached.serverInfo);
          setUser(meRes.result);
          if (meRes.result.mustChangePassword) {
            setStep("changePw");
            return;
          }
          await loadProjects(cached.client);
          return;
        }
        sessionCache.delete(conn.id);
      }

      const cleanUrl = conn.url.trim().replace(/\/$/, "");
      let c = clientPool.get(conn.id);
      if (!c || c.baseUrl !== cleanUrl) {
        c = new QOneServerClient(conn.url, conn.pinnedFingerprint ?? null);
        clientPool.set(conn.id, c);
      }
      await c.ensureConnected(conn.pinnedFingerprint ?? null);
      const infoRes = await c.call<ServerInfo>("server.info");
      if (infoRes.status !== 200 || !infoRes.result) {
        throw new Error(infoRes.error ?? "Failed to read server info.");
      }
      setClient(c);
      setServerInfo(infoRes.result);

      if (!conn.pinnedFingerprint) {
        setStep("tofu");
        return;
      }
      if (infoRes.result.serverLocked) {
        setStep("unlock");
        return;
      }
      const savedToken = await loadServerSessionToken(conn.id).catch(() => null);
      if (savedToken) {
        c.authToken = savedToken;
        const meRes = await c.call<ServerUser>("auth.me");
        if (meRes.status === 200 && meRes.result) {
          sessionCache.set(conn.id, { client: c, serverInfo: infoRes.result, user: meRes.result });
          setUser(meRes.result);
          if (meRes.result.mustChangePassword) {
            setStep("changePw");
            return;
          }
          await loadProjects(c);
          return;
        }
        // Saved token expired or revoked; clear it before prompting login
        c.authToken = null;
        await deleteServerSessionToken(conn.id).catch(() => undefined);
        setSavedTokenServerIds((prev) => {
          const next = new Set(prev);
          next.delete(conn.id);
          return next;
        });
      }
      setStep("auth");
    } catch (err) {
      if (err instanceof ServerFingerprintMismatchError) {
        setPendingFingerprintMismatch({
          conn,
          expectedFingerprint: err.expectedFingerprint,
          actualFingerprint: err.actualFingerprint,
          fromCard,
        });
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (fromCard) {
        setCardErrors((prev) => ({ ...prev, [conn.id]: msg }));
        setReachabilityById((prev) => ({ ...prev, [conn.id]: "offline" }));
      } else {
        setError(msg);
      }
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
      await enterServer(existing);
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
    await enterServer(nextConn);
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

  async function handleTrustNewFingerprint() {
    if (!pendingFingerprintMismatch) return;
    const { conn, actualFingerprint, fromCard } = pendingFingerprintMismatch;
    const updatedConn: SavedServerConnection = {
      ...conn,
      pinnedFingerprint: actualFingerprint,
    };
    const nextList = savedServers.some((s) => s.id === updatedConn.id)
      ? savedServers.map((s) => (s.id === updatedConn.id ? updatedConn : s))
      : [updatedConn, ...savedServers];
    await onSaveServers(nextList);
    clientPool.delete(conn.id);
    sessionCache.delete(conn.id);
    setPendingFingerprintMismatch(null);
    await enterServer(updatedConn, fromCard);
  }

  async function finishLogin(
    c: QOneServerClient,
    conn: SavedServerConnection,
    info: ServerInfo,
    loggedUser: ServerUser,
  ) {
    setUser(loggedUser);
    sessionCache.set(conn.id, { client: c, serverInfo: info, user: loggedUser });
    if (c.authToken) {
      await saveServerSessionToken(conn.id, c.authToken).catch(() => undefined);
      setSavedTokenServerIds((prev) => new Set(prev).add(conn.id));
    }
    const updatedConn: SavedServerConnection = {
      ...conn,
      lastUsername: loggedUser.username,
    };
    const nextList = savedServers.map((s) => (s.id === updatedConn.id ? updatedConn : s));
    await onSaveServers(nextList);
    setActiveConn(updatedConn);

    if (loggedUser.mustChangePassword) {
      setStep("changePw");
      return;
    }
    await loadProjects(c);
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
      let nextInfo = serverInfo;
      const infoRes = await client.call<ServerInfo>("server.info");
      if (infoRes.status === 200 && infoRes.result) {
        nextInfo = infoRes.result;
        setServerInfo(infoRes.result);
      }
      const loginRes = await client.call<{ token: string; user: ServerUser }>("auth.login", {
        username,
        password,
      });
      if (loginRes.status === 200 && loginRes.result && nextInfo) {
        client.authToken = loginRes.result.token;
        setPassword("");
        await finishLogin(client, activeConn, nextInfo, loginRes.result.user);
        return;
      }
      setStep("auth");
    } finally {
      setBusy(false);
    }
  }

  async function handleAuth(e: FormEvent) {
    e.preventDefault();
    if (!client || !activeConn || !serverInfo) return;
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
        setPassword("");
        await finishLogin(client, activeConn, serverInfo, res.result.user);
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
          res.result.approved ? t("server.registerApproved") : t("server.registerPending"),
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

  async function handleSwitchAccount() {
    if (!client || !activeConn) return;
    const confirmed = await confirmAction(
      t("server.confirmSwitchAccount", {
        username: user?.username ?? "",
        label: activeConn.label,
      }),
      { title: t("server.switchAccount"), kind: "warning" },
    );
    if (!confirmed) return;
    setError(null);
    try {
      if (client.authToken) {
        await client.call("auth.logout");
      }
    } catch {
      // ignore logout transport error
    }
    client.authToken = null;
    sessionCache.delete(activeConn.id);
    await deleteServerSessionToken(activeConn.id).catch(() => undefined);
    setSavedTokenServerIds((prev) => {
      const next = new Set(prev);
      next.delete(activeConn.id);
      return next;
    });
    setUser(null);
    setProjects([]);
    setPassword("");
    setStep("auth");
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!client || !user || !activeConn) return;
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
      const nextUser = { ...user, mustChangePassword: false };
      setUser(nextUser);
      if (serverInfo) {
        sessionCache.set(activeConn.id, { client, serverInfo, user: nextUser });
      }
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
      <div className="space-y-4 p-4">
        {step !== "servers" && step !== "add" && activeConn && (
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <div className="flex items-center gap-2 min-w-0">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setStep("servers");
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {t("server.backToServers")}
              </Button>
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-ink-primary">
                  {activeConn.label}
                </div>
                <div className="truncate font-mono text-[10px] text-ink-muted">
                  {activeConn.url}
                </div>
              </div>
            </div>
            <Badge tone="active">
              <ShieldCheck className="h-3 w-3" /> E2EE
            </Badge>
          </div>
        )}

        {step !== "servers" && error && (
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
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-ink-secondary">
                  {t("server.savedServers")}
                </span>
                {savedServers.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={probing}
                    onClick={() => void probeServers(savedServers)}
                    title="Check server connectivity"
                  >
                    <RefreshCw className={`h-3 w-3 ${probing ? "animate-spin" : ""}`} />
                  </Button>
                )}
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  setError(null);
                  setStep("add");
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                {t("server.addServer")}
              </Button>
            </div>

            {savedServers.length === 0 ? (
              <div className="rounded-md border border-dashed border-border-subtle bg-surface-chrome/60 px-4 py-8 text-center text-xs text-ink-muted">
                {t("server.noSavedServers")}
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {savedServers.map((s) => {
                  const cached = sessionCache.get(s.id);
                  const savedUsername =
                    cached?.user.username ??
                    (savedTokenServerIds.has(s.id) ? s.lastUsername : null);
                  const reachability = reachabilityById[s.id] ?? "checking";
                  const cardError = cardErrors[s.id];
                  return (
                    <div
                      key={s.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => void enterServer(s, true)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void enterServer(s, true);
                        }
                      }}
                      className="flex cursor-pointer items-center justify-between rounded-md border border-border-subtle bg-surface-chrome px-3 py-2.5 transition-colors hover:border-border-control hover:bg-surface-raised"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              reachability === "online" ? "bg-accent-active" : "bg-ink-disabled"
                            }`}
                            title={
                              reachability === "online"
                                ? "Online"
                                : reachability === "checking"
                                  ? "Checking..."
                                  : "Unreachable"
                            }
                          />
                          <span className="text-xs font-medium text-ink-primary">{s.label}</span>
                          {s.pinnedFingerprint && (
                            <Badge tone="active">
                              <ShieldCheck className="h-3 w-3" /> TOFU
                            </Badge>
                          )}
                          {savedUsername && (
                            <Badge tone="accent">
                              <UserCheck className="h-3 w-3" /> @{savedUsername}
                            </Badge>
                          )}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-ink-muted">
                          {s.url}
                        </div>
                        {cardError && (
                          <div className="mt-1 text-[11px] text-accent-danger">
                            {cardError}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 pl-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const confirmed = await confirmAction(
                              t("server.confirmDeleteServer", { label: s.label }),
                              { title: t("common.delete"), kind: "warning" },
                            );
                            if (!confirmed) return;
                            const pooled = clientPool.get(s.id);
                            pooled?.disconnectWs();
                            clientPool.delete(s.id);
                            sessionCache.delete(s.id);
                            void deleteServerSessionToken(s.id).catch(() => undefined);
                            void onSaveServers(savedServers.filter((x) => x.id !== s.id));
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-accent-danger" />
                        </Button>
                        <ChevronRight className="h-4 w-4 text-ink-subtle" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {step === "add" && (
          <form onSubmit={handleAddAndConnect} className="space-y-3">
            <div className="text-xs font-medium text-ink-secondary">
              {t("server.addServer")}
            </div>
            <div className="space-y-2.5">
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Lab Server"
                required
                autoFocus
              />
              <Input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="http://127.0.0.1:8742"
                className="font-mono"
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setStep("servers")}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? t("server.connecting") : t("server.connectBtn")}
              </Button>
            </div>
          </form>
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
              <Lock className="h-4 w-4 shrink-0" />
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
              <span className="font-mono text-[11px] text-ink-subtle">
                v{serverInfo.serverVersion}
              </span>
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

        {step === "projects" && user && (
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-md border border-border-subtle bg-surface-chrome px-3 py-2">
              <div className="min-w-0">
                <div className="text-[11px] text-ink-subtle">{t("server.signedInAs")}</div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-ink-primary">{user.displayName}</span>
                  <span className="font-mono text-[11px] text-ink-muted">@{user.username}</span>
                  {user.isServerAdmin && <Badge tone="accent">Server Admin</Badge>}
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleSwitchAccount()}
              >
                {t("server.switchAccount")}
              </Button>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-ink-secondary">
                {t("server.projectsHeading")}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => client && void loadProjects(client)}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>

            <div className="max-h-60 space-y-1.5 overflow-y-auto">
              {projects.length === 0 ? (
                <p className="rounded-md border border-dashed border-border-subtle py-6 text-center text-xs text-ink-muted">
                  {t("server.noProjects")}
                </p>
              ) : (
                projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSelectProject(p)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-md border border-border-subtle bg-surface-chrome px-3 py-2.5 text-left hover:border-border-control hover:bg-surface-raised"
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

      <ServerFingerprintMismatchModal
        open={Boolean(pendingFingerprintMismatch)}
        expectedFingerprint={pendingFingerprintMismatch?.expectedFingerprint ?? ""}
        actualFingerprint={pendingFingerprintMismatch?.actualFingerprint ?? ""}
        busy={busy}
        onClose={() => setPendingFingerprintMismatch(null)}
        onConfirm={() => void handleTrustNewFingerprint()}
      />
    </Modal>
  );
}

export function ServerFingerprintMismatchModal({
  open,
  expectedFingerprint,
  actualFingerprint,
  busy = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  expectedFingerprint: string;
  actualFingerprint: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("server.fingerprintChangedTitle")}
      icon={<ShieldAlert className="h-4 w-4 text-accent-warning" />}
      size="md"
    >
      {open && (
        <div className="space-y-3 p-4">
          <p className="text-xs text-ink-secondary">
            {t("server.fingerprintChangedPrompt")}
          </p>
          <div className="space-y-1">
            <div className="text-[11px] font-medium text-ink-muted">
              {t("server.previousFingerprint")}
            </div>
            <div className="rounded-md border border-border-subtle bg-surface-chrome p-2.5 font-mono text-[11px] text-ink-muted break-all">
              {expectedFingerprint}
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-[11px] font-medium text-accent-warning">
              {t("server.newFingerprint")}
            </div>
            <div className="rounded-md border border-accent-warning/30 bg-accent-warning/10 p-2.5 font-mono text-[11px] text-ink-primary break-all">
              {actualFingerprint}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={busy}
              onClick={onConfirm}
            >
              <Check className="h-3.5 w-3.5" />
              {t("server.trustNewFingerprint")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
