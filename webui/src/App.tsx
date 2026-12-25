import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Activity, FolderKanban, KeyRound, LogOut, MonitorSmartphone, Settings, Share2, ShieldCheck, Users, UsersRound } from "lucide-react";
import { E2eeRpcClient } from "./lib/e2eeClient";
import type { AuthenticatedUser, ServerInfo } from "./lib/types";
import {
  AuthScreen,
  ForcedPasswordChangeView,
  InitialAdminSetupView,
  UnlockServerView,
} from "./components/AuthViews";
import { CollaborationsView } from "./components/CollaborationsView";
import { ProjectsView } from "./components/ProjectsView";
import { QOneLogo } from "./components/QOneLogo";
import { SessionsView } from "./components/SessionsView";
import { SettingsView } from "./components/SettingsView";
import { StatusView } from "./components/StatusView";
import { TeamsView } from "./components/TeamsView";
import { Badge, Button, Input, Modal } from "./components/ui";
import { UsersView } from "./components/UsersView";

const SESSION_TOKEN_KEY = "qone_server_auth_token";
const LOCAL_SESSION_KEY = "qone_server_auth_session";
const REMEMBER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function loadSavedToken(): string | null {
  const tabTok = sessionStorage.getItem(SESSION_TOKEN_KEY);
  if (tabTok) return tabTok;
  const raw = localStorage.getItem(LOCAL_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { token?: string; expiresAt?: number };
    if (parsed.token && typeof parsed.expiresAt === "number" && parsed.expiresAt > Date.now()) {
      return parsed.token;
    }
  } catch {
    // ignore malformed storage entry
  }
  localStorage.removeItem(LOCAL_SESSION_KEY);
  return null;
}

function saveAuthToken(token: string, remember: boolean) {
  if (remember) {
    localStorage.setItem(
      LOCAL_SESSION_KEY,
      JSON.stringify({ token, expiresAt: Date.now() + REMEMBER_TTL_MS }),
    );
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } else {
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    localStorage.removeItem(LOCAL_SESSION_KEY);
  }
}

function clearAuthToken() {
  sessionStorage.removeItem(SESSION_TOKEN_KEY);
  localStorage.removeItem(LOCAL_SESSION_KEY);
}

type NavTab = "status" | "sessions" | "projects" | "collaborations" | "users" | "teams" | "settings";

const VALID_TABS: NavTab[] = ["status", "sessions", "projects", "collaborations", "users", "teams", "settings"];

function parseHashTab(): NavTab {
  const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0] as NavTab;
  return VALID_TABS.includes(raw) ? raw : "status";
}

export function App() {
  const client = useMemo(() => new E2eeRpcClient("", "qone_server_e2ee_session"), []);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>(() => parseHashTab());

  function navigateTab(tab: NavTab) {
    setActiveTab(tab);
    const nextHash = `#/${tab}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }

  useEffect(() => {
    const onHashChange = () => {
      setActiveTab(parseHashTab());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (!user) return;
    if (
      !user.isServerAdmin &&
      (activeTab === "users" || activeTab === "teams" || activeTab === "settings")
    ) {
      navigateTab("status");
      return;
    }
    if (!window.location.hash || !window.location.hash.startsWith("#/")) {
      window.location.hash = `#/${activeTab}`;
    }
  }, [user, activeTab]);

  const [changePwOpen, setChangePwOpen] = useState(false);
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  async function refreshBootstrap() {
    setBootError(null);
    try {
      await client.ensureConnected();
      const infoRes = await client.call<ServerInfo>("server.info");
      if (infoRes.status !== 200 || !infoRes.result) {
        throw new Error(infoRes.error ?? "Failed to fetch server info.");
      }
      setServerInfo(infoRes.result);

      if (infoRes.result.serverLocked) {
        setUser(null);
        return;
      }

      const savedToken = loadSavedToken();
      if (savedToken) {
        client.authToken = savedToken;
        const meRes = await client.call<AuthenticatedUser>("auth.me");
        if (meRes.status === 200 && meRes.result) {
          setUser(meRes.result);
          return;
        }
        clearAuthToken();
        client.authToken = null;
      }
      setUser(null);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : "Failed to connect to Q-One Server.");
    } finally {
      setBooting(false);
    }
  }

  useEffect(() => {
    void refreshBootstrap();
  }, []);

  async function handleLoggedIn(
    token: string,
    loggedUser: AuthenticatedUser,
    remember = true,
  ) {
    saveAuthToken(token, remember);
    client.authToken = token;
    setUser(loggedUser);
    navigateTab(parseHashTab());
  }

  async function handleSignOut() {
    try {
      if (client.authToken) {
        await client.call("auth.logout");
      }
    } catch {
      // ignore network error on sign-out
    }
    clearAuthToken();
    client.authToken = null;
    setUser(null);
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPwError(null);
    if (newPw !== confirmPw) {
      setPwError("New passwords do not match.");
      return;
    }
    setPwBusy(true);
    try {
      const res = await client.call("auth.changePassword", {
        oldPassword: oldPw,
        newPassword: newPw,
      });
      if (res.status !== 200) {
        setPwError(res.error ?? "Password update failed.");
        return;
      }
      setChangePwOpen(false);
      setOldPw("");
      setNewPw("");
      setConfirmPw("");
      clearAuthToken();
      client.authToken = null;
      client.clearSession();
      setUser(null);
      void refreshBootstrap();
    } finally {
      setPwBusy(false);
    }
  }

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-chrome text-xs text-ink-muted">
        Establishing E2EE session...
      </div>
    );
  }

  if (bootError || !serverInfo) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface-chrome p-4 text-center">
        <QOneLogo className="h-8 w-8 text-ink-primary" />
        <p className="text-sm font-medium text-ink-primary">Unable to connect to Q-One Server</p>
        <p className="text-xs text-accent-danger">{bootError}</p>
        <Button type="button" variant="primary" onClick={() => void refreshBootstrap()}>
          Retry Handshake
        </Button>
      </div>
    );
  }

  if (serverInfo.hasAdmin === false) {
    return (
      <InitialAdminSetupView
        client={client}
        fingerprint={serverInfo.fingerprint}
        onSetupComplete={async (token, loggedUser, remember) => {
          if (token && loggedUser) {
            await handleLoggedIn(token, loggedUser, remember);
            setServerInfo((prev) =>
              prev ? { ...prev, hasAdmin: true, serverLocked: false } : prev,
            );
          } else {
            await refreshBootstrap();
          }
        }}
      />
    );
  }

  if (serverInfo.serverLocked) {
    return (
      <UnlockServerView
        client={client}
        fingerprint={serverInfo.fingerprint}
        onUnlocked={async (token, loggedUser, remember) => {
          if (token && loggedUser) {
            await handleLoggedIn(token, loggedUser, remember);
            setServerInfo((prev) => (prev ? { ...prev, serverLocked: false } : prev));
          } else {
            await refreshBootstrap();
          }
        }}
      />
    );
  }

  if (!user) {
    return <AuthScreen client={client} serverInfo={serverInfo} onLoggedIn={handleLoggedIn} />;
  }

  if (user.mustChangePassword) {
    return (
      <ForcedPasswordChangeView
        client={client}
        user={user}
        onChanged={refreshBootstrap}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface-canvas text-ink-primary">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle bg-surface-chrome px-4">
        <div className="flex items-center gap-3">
          <QOneLogo className="h-5 w-5 text-ink-primary" />
          <span className="text-sm font-semibold tracking-tight">Q-One Server</span>
          <span className="font-mono text-[11px] text-ink-subtle">v{serverInfo.serverVersion}</span>
          <Badge tone="emerald">
            <ShieldCheck className="h-3 w-3" /> E2EE
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-xs text-ink-secondary">
            {user.displayName}{" "}
            <span className="font-mono text-ink-subtle">(@{user.username})</span>
          </span>
          {user.isServerAdmin && <Badge tone="blue">Server Admin</Badge>}
          <Button type="button" variant="ghost" onClick={() => setChangePwOpen(true)}>
            <KeyRound className="h-3.5 w-3.5" /> Password
          </Button>
          <Button type="button" variant="ghost" onClick={() => void handleSignOut()}>
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </Button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <aside className="w-52 shrink-0 border-r border-border-subtle bg-surface-chrome p-3 space-y-1">
          <button
            type="button"
            onClick={() => navigateTab("status")}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium cursor-pointer ${
              activeTab === "status"
                ? "bg-surface-raised text-ink-primary"
                : "text-ink-muted hover:bg-surface-canvas hover:text-ink-primary"
            }`}
          >
            <Activity className="h-4 w-4" /> Status
          </button>
          <button
            type="button"
            onClick={() => navigateTab("sessions")}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium cursor-pointer ${
              activeTab === "sessions"
                ? "bg-surface-raised text-ink-primary"
                : "text-ink-muted hover:bg-surface-canvas hover:text-ink-primary"
            }`}
          >
            <MonitorSmartphone className="h-4 w-4" /> Sessions
          </button>
          <button
            type="button"
            onClick={() => navigateTab("projects")}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium cursor-pointer ${
              activeTab === "projects"
                ? "bg-surface-raised text-ink-primary"
                : "text-ink-muted hover:bg-surface-canvas hover:text-ink-primary"
            }`}
          >
            <FolderKanban className="h-4 w-4" /> Projects
          </button>
          <button
            type="button"
            onClick={() => navigateTab("collaborations")}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium cursor-pointer ${
              activeTab === "collaborations"
                ? "bg-surface-raised text-ink-primary"
                : "text-ink-muted hover:bg-surface-canvas hover:text-ink-primary"
            }`}
          >
            <Share2 className="h-4 w-4" /> Collaboration
          </button>
          {user.isServerAdmin && (
            <>
              <button
                type="button"
                onClick={() => navigateTab("users")}
                className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium cursor-pointer ${
                  activeTab === "users"
                    ? "bg-surface-raised text-ink-primary"
                    : "text-ink-muted hover:bg-surface-canvas hover:text-ink-primary"
                }`}
              >
                <Users className="h-4 w-4" /> Users
              </button>
              <button
                type="button"
                onClick={() => navigateTab("teams")}
                className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium cursor-pointer ${
                  activeTab === "teams"
                    ? "bg-surface-raised text-ink-primary"
                    : "text-ink-muted hover:bg-surface-canvas hover:text-ink-primary"
                }`}
              >
                <UsersRound className="h-4 w-4" /> Teams
              </button>
              <button
                type="button"
                onClick={() => navigateTab("settings")}
                className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium cursor-pointer ${
                  activeTab === "settings"
                    ? "bg-surface-raised text-ink-primary"
                    : "text-ink-muted hover:bg-surface-canvas hover:text-ink-primary"
                }`}
              >
                <Settings className="h-4 w-4" /> Settings
              </button>
            </>
          )}
        </aside>

        <main className="flex-1 overflow-y-auto p-6">
          {activeTab === "status" && <StatusView client={client} />}
          {activeTab === "sessions" && (
            <SessionsView
              client={client}
              onCurrentSessionKilled={() => {
                clearAuthToken();
                client.authToken = null;
                client.clearSession();
                setUser(null);
                void refreshBootstrap();
              }}
            />
          )}
          {activeTab === "projects" && (
            <ProjectsView
              client={client}
              currentUser={user}
              encryptedMode={serverInfo.encryptedMode}
            />
          )}
          {activeTab === "collaborations" && <CollaborationsView client={client} />}
          {activeTab === "users" && user.isServerAdmin && (
            <UsersView client={client} currentUser={user} />
          )}
          {activeTab === "teams" && user.isServerAdmin && <TeamsView client={client} />}
          {activeTab === "settings" && user.isServerAdmin && (
            <SettingsView client={client} serverInfo={serverInfo} onRefresh={refreshBootstrap} />
          )}
        </main>
      </div>

      <Modal open={changePwOpen} onClose={() => setChangePwOpen(false)} title="Change Password">
        <form onSubmit={handleChangePassword} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Current Password</label>
            <Input
              type="password"
              value={oldPw}
              onChange={(e) => setOldPw(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">New Password</label>
            <Input
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Confirm New Password</label>
            <Input
              type="password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              required
            />
          </div>
          {pwError && <p className="text-xs text-accent-danger">{pwError}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setChangePwOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={pwBusy}>
              {pwBusy ? "Updating..." : "Update Password"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
export default App;
