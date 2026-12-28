import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AppWindow,
  Ban,
  Bell,
  CheckCircle2,
  ChevronRight,
  Download,
  FolderOpen,
  FolderPlus,
  History,
  Info,
  KeyRound,
  Loader2,
  Lock,
  RotateCw,
  Save,
  SaveAll,
  Server,
  Settings,
  ShieldCheck,
  User,
  X,
  XCircle,
} from "lucide-react";
import { QOneLogo } from "./QOneLogo";
import { Badge, FloatingMenu } from "./ui";
import { useI18n } from "../contexts/I18nContext";
import {
  formatTaskElapsed,
  summarizeRunningTasks,
  type BackgroundTask,
} from "../lib/backgroundTasks";
import {
  getUpdateBadgeTone,
  hasUpdateBadge,
  type UpdateStateSnapshot,
} from "../lib/updateState";

export interface MenuBarRemoteServerInfo {
  serverLabel: string;
  serverUrl: string;
  fingerprint: string;
  displayName: string;
  username: string;
  isServerAdmin: boolean;
  isProjectAdmin: boolean;
  presenceUsers: { userId: string; username: string }[];
  onOpenHistory: () => void;
  onDisconnect: () => void;
}

export interface MenuBarProps {
  projectName: string | null;
  partName?: string | null;
  drawingLabel?: string | null;
  isDrawingDraft?: boolean;
  reviewLabel?: string | null;
  isDirty: boolean;
  isEncrypted?: boolean;
  hasProject: boolean;
  onNewWindow?: () => void;
  onNewProject: () => void;
  onOpenProject: () => void;
  onConnectServer?: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onProjectPassword: () => void;
  onCloseProject: () => void;
  onOpenPreferences: () => void;
  onOpenAbout: () => void;
  onCheckUpdates: () => void;
  updateState?: UpdateStateSnapshot;
  remoteServer?: MenuBarRemoteServerInfo | null;
  backgroundTasks?: BackgroundTask[];
  onCancelTask?: (taskId: string) => void;
  onRetryTask?: (taskId: string) => void;
  onClearFinishedTasks?: () => void;
}

function truncateMiddle(text: string, maxLength = 22): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  const keep = maxLength - 1;
  const head = Math.ceil(keep * 0.55);
  const tail = Math.floor(keep * 0.45);
  return `${trimmed.slice(0, head)}…${trimmed.slice(trimmed.length - tail)}`;
}

export function MenuBar({
  projectName,
  partName,
  drawingLabel,
  isDrawingDraft = false,
  reviewLabel,
  isDirty,
  isEncrypted = false,
  hasProject,
  onNewWindow,
  onNewProject,
  onOpenProject,
  onConnectServer,
  onSave,
  onSaveAs,
  onProjectPassword,
  onCloseProject,
  onOpenPreferences,
  onOpenAbout,
  onCheckUpdates,
  updateState,
  remoteServer = null,
  backgroundTasks = [],
  onCancelTask,
  onRetryTask,
  onClearFinishedTasks,
}: MenuBarProps) {
  const { t } = useI18n();
  const badgeTone = getUpdateBadgeTone(updateState);
  const showUpdateBadge = hasUpdateBadge(updateState);
  const [openMenu, setOpenMenu] = useState<"file" | "about" | null>(null);
  const [accountPopover, setAccountPopover] = useState<{ x: number; y: number } | null>(null);
  const [taskPopover, setTaskPopover] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const accountBtnRef = useRef<HTMLButtonElement | null>(null);
  const taskBtnRef = useRef<HTMLButtonElement | null>(null);

  const taskSummary = summarizeRunningTasks(backgroundTasks);
  const hasFinishedTasks = backgroundTasks.some((task) => task.status !== "running");
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (taskSummary.runningCount === 0) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [taskSummary.runningCount]);

  useEffect(() => {
    if (!openMenu && !accountPopover && !taskPopover) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
      if (
        accountPopover &&
        accountBtnRef.current &&
        !accountBtnRef.current.contains(e.target as Node)
      ) {
        setAccountPopover(null);
      }
      if (
        taskPopover &&
        taskBtnRef.current &&
        !taskBtnRef.current.contains(e.target as Node)
      ) {
        setTaskPopover(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        setOpenMenu(null);
        setAccountPopover(null);
        setTaskPopover(null);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu, accountPopover, taskPopover]);

  const runAction = (action: () => void) => {
    setOpenMenu(null);
    action();
  };

  return (
    <header className="relative z-40 flex h-9 shrink-0 select-none items-center justify-between border-b border-neutral-800 bg-neutral-950 px-2.5 text-xs text-neutral-200">
      <div className="flex items-center gap-1" ref={menuRef}>
        <div className="mr-2 flex items-center gap-2 border-r border-neutral-800 pr-3">
          <QOneLogo className="h-[18px] w-[18px] text-neutral-100" />
          <span className="font-semibold tracking-tight text-neutral-100">
            Q-One
          </span>
        </div>

        <div className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu === "file"}
            onClick={() => setOpenMenu((m) => (m === "file" ? null : "file"))}
            className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              openMenu === "file"
                ? "bg-neutral-800 text-white"
                : "text-neutral-300 hover:bg-neutral-800/80 hover:text-white"
            }`}
          >
            {t("menu.file")}
          </button>

          {openMenu === "file" && (
            <div
              role="menu"
              className="absolute left-0 top-full mt-1 w-56 rounded-md border border-neutral-700/90 bg-neutral-900 py-1 shadow-2xl"
            >
              {onNewWindow && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => runAction(onNewWindow)}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white"
                  >
                    <span className="inline-flex items-center gap-2">
                      <AppWindow className="h-3.5 w-3.5 text-neutral-400" />
                      {t("menu.newWindow")}
                    </span>
                    <span className="font-mono text-[10px] text-neutral-500">
                      ⌘/Ctrl+Shift+N
                    </span>
                  </button>
                  <div className="my-1 border-t border-neutral-800" />
                </>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onNewProject)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white"
              >
                <span className="inline-flex items-center gap-2">
                  <FolderPlus className="h-3.5 w-3.5 text-neutral-400" />
                  {t("menu.newProject")}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onOpenProject)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white"
              >
                <span className="inline-flex items-center gap-2">
                  <FolderOpen className="h-3.5 w-3.5 text-neutral-400" />
                  {t("menu.openProject")}
                </span>
              </button>

              {onConnectServer && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAction(onConnectServer)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white"
                >
                  <span className="inline-flex items-center gap-2">
                    <Server className="h-3.5 w-3.5 text-neutral-400" />
                    {t("menu.connectServer")}
                  </span>
                </button>
              )}

              <div className="my-1 border-t border-neutral-800" />

              <button
                type="button"
                role="menuitem"
                disabled={!hasProject}
                onClick={() => runAction(onSave)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:text-neutral-600 disabled:hover:bg-transparent"
              >
                <span className="inline-flex items-center gap-2">
                  <Save className="h-3.5 w-3.5 text-neutral-400" />
                  {t("menu.save")}
                </span>
                <span className="font-mono text-[10px] text-neutral-500">
                  ⌘/Ctrl+S
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!hasProject}
                onClick={() => runAction(onSaveAs)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:text-neutral-600 disabled:hover:bg-transparent"
              >
                <span className="inline-flex items-center gap-2">
                  <SaveAll className="h-3.5 w-3.5 text-neutral-400" />
                  {t("menu.saveAs")}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!hasProject}
                onClick={() => runAction(onProjectPassword)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:text-neutral-600 disabled:hover:bg-transparent"
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-neutral-400" />
                  {t("menu.projectPassword")}
                </span>
                {isEncrypted && (
                  <Lock className="h-3 w-3 text-emerald-400" />
                )}
              </button>

              <div className="my-1 border-t border-neutral-800" />

              <button
                type="button"
                role="menuitem"
                disabled={!hasProject}
                onClick={() => runAction(onCloseProject)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:text-neutral-600 disabled:hover:bg-transparent"
              >
                <span className="inline-flex items-center gap-2">
                  <XCircle className="h-3.5 w-3.5 text-neutral-400" />
                  {t("menu.closeProject")}
                </span>
              </button>

              <div className="my-1 border-t border-neutral-800" />

              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onOpenPreferences)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white"
              >
                <span className="inline-flex items-center gap-2">
                  <Settings className="h-3.5 w-3.5 text-neutral-400" />
                  {t("menu.preferences")}
                </span>
                <span className="font-mono text-[10px] text-neutral-500">
                  ⌘/Ctrl+,
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu === "about"}
            onClick={() =>
              setOpenMenu((m) => (m === "about" ? null : "about"))
            }
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              openMenu === "about"
                ? "bg-neutral-800 text-white"
                : "text-neutral-300 hover:bg-neutral-800/80 hover:text-white"
            }`}
          >
            <span>{t("menu.about")}</span>
            {showUpdateBadge && (
              <span
                aria-label={t("about.updateAvailable")}
                className={`h-1.5 w-1.5 rounded-full ${
                  badgeTone === "ready" ? "bg-emerald-400" : "bg-blue-400"
                }`}
              />
            )}
          </button>

          {openMenu === "about" && (
            <div
              role="menu"
              className="absolute left-0 top-full mt-1 w-64 rounded-md border border-neutral-700/90 bg-neutral-900 py-1 shadow-2xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onOpenAbout)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white"
              >
                <Info className="h-3.5 w-3.5 text-neutral-400" />
                {t("menu.aboutApp")}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onCheckUpdates)}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white"
              >
                <span className="inline-flex items-center gap-2">
                  <Download className="h-3.5 w-3.5 text-neutral-400" />
                  {t("menu.checkUpdate")}
                </span>
                {showUpdateBadge && (
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                      badgeTone === "ready"
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        : "border-blue-500/40 bg-blue-500/15 text-blue-300"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        badgeTone === "ready" ? "bg-emerald-400" : "bg-blue-400"
                      }`}
                    />
                    {updateState?.latestTag ?? t("about.badgeNew")}
                  </span>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex min-w-0 max-w-[75vw] items-center justify-end gap-2 text-xs text-neutral-400">
        {remoteServer && (
          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border-subtle bg-surface-chrome px-2 py-0.5 text-[11px]">
            <Server className="h-3 w-3 shrink-0 text-ink-muted" />
            <span className="max-w-[140px] truncate font-medium text-ink-secondary">
              {remoteServer.serverLabel}
            </span>
            <span
              title="End-to-End Encrypted (E2EE)"
              aria-label="E2EE"
              className="inline-flex items-center text-emerald-400"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
            <span className="h-3 w-px bg-border-subtle" />
            <button
              ref={accountBtnRef}
              type="button"
              onClick={() => {
                if (accountPopover) {
                  setAccountPopover(null);
                  return;
                }
                const rect = accountBtnRef.current?.getBoundingClientRect();
                if (rect) {
                  setAccountPopover({ x: rect.left, y: rect.bottom + 4 });
                }
              }}
              className="inline-flex max-w-[140px] items-center gap-1 rounded px-1 py-0.5 text-ink-primary hover:bg-surface-raised cursor-pointer"
              title="Click for full account & server details"
            >
              <User className="h-3 w-3 shrink-0 text-ink-muted" />
              <span className="truncate font-medium">
                {remoteServer.displayName || remoteServer.username}
              </span>
            </button>
          </div>
        )}

        <button
          ref={taskBtnRef}
          type="button"
          aria-label={t("tasks.centerTitle")}
          title={t("tasks.centerTitle")}
          onClick={() => {
            setAccountPopover(null);
            if (taskPopover) {
              setTaskPopover(null);
              return;
            }
            const rect = taskBtnRef.current?.getBoundingClientRect();
            if (rect) {
              const clampedX = Math.max(
                8,
                Math.min(rect.left, window.innerWidth - 332),
              );
              setTaskPopover({ x: clampedX, y: rect.bottom + 4 });
            }
          }}
          className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
            taskSummary.runningCount > 0
              ? "border-blue-500/40 bg-blue-500/15 text-blue-300 hover:bg-blue-500/20"
              : "border-border-control bg-surface-chrome text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          }`}
        >
          {taskSummary.runningCount > 0 ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-blue-400" />
              <span className="font-mono text-[10.5px]">
                {Math.round(taskSummary.aggregateProgress * 100)}%
              </span>
              {taskSummary.runningCount > 1 && (
                <span className="font-mono text-[10px] text-blue-200/80">
                  ({taskSummary.runningCount})
                </span>
              )}
            </>
          ) : (
            <>
              <Bell className="h-3.5 w-3.5" />
              {taskSummary.hasUnreadError ? (
                <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
              ) : backgroundTasks.some((task) => task.status === "completed") ? (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              ) : null}
            </>
          )}
        </button>

        {projectName ? (
          (() => {
            const segments = [
              { label: projectName, isTechnical: false, isDrawing: false },
              ...(partName?.trim()
                ? [{ label: partName, isTechnical: false, isDrawing: false }]
                : []),
              ...(drawingLabel?.trim()
                ? [{ label: drawingLabel, isTechnical: true, isDrawing: true }]
                : []),
              ...(reviewLabel?.trim()
                ? [{ label: reviewLabel, isTechnical: true, isDrawing: false }]
                : []),
            ];
            const fullPathTitle = segments.map((s) => s.label).join(" / ");
            const perSegMax =
              segments.length >= 4
                ? 16
                : segments.length === 3
                  ? 20
                  : 26;
            return (
              <span
                title={fullPathTitle}
                className="inline-flex min-w-0 items-center gap-1 rounded-md border border-border-control bg-surface-raised/70 px-2.5 py-0.5 text-[11px]"
              >
                <span className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap">
                  {segments.map((seg, idx) => {
                    const isLast = idx === segments.length - 1;
                    return (
                      <span
                        key={`${idx}-${seg.label}`}
                        className="inline-flex items-center gap-1"
                      >
                        {idx > 0 && (
                          <ChevronRight className="h-3 w-3 shrink-0 text-ink-subtle" />
                        )}
                        <span
                          className={`${
                            seg.isTechnical ? "font-mono text-[10.5px]" : ""
                          } ${
                            isLast
                              ? "font-medium text-ink-primary"
                              : "text-ink-muted"
                          }`}
                        >
                          {truncateMiddle(seg.label, perSegMax)}
                        </span>
                        {seg.isDrawing && isDrawingDraft && (
                          <span className="ml-0.5 inline-flex items-center rounded bg-amber-500/15 px-1.5 py-[0.5px] font-mono text-[9px] font-semibold uppercase tracking-wide text-amber-300 ring-1 ring-amber-500/40">
                            {t("drawings.draftBadge")}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </span>
                {isDirty && (
                  <span
                    title={t("menu.unsavedChanges")}
                    className="ml-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                  />
                )}
              </span>
            );
          })()
        ) : (
          <span className="rounded-md border border-border-subtle bg-surface-chrome/60 px-2.5 py-0.5 text-[11px] text-ink-muted">
            {t("menu.noProjectOpen")}
          </span>
        )}

        {remoteServer && (
          <div className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border-subtle bg-surface-chrome p-0.5 text-[11px]">
            <button
              type="button"
              onClick={remoteServer.onOpenHistory}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-ink-secondary hover:bg-surface-raised hover:text-ink-primary cursor-pointer"
            >
              <History className="h-3 w-3" />
              <span>History</span>
            </button>
            <span className="h-3 w-px bg-border-subtle" />
            <button
              type="button"
              onClick={remoteServer.onDisconnect}
              className="inline-flex items-center rounded px-2 py-0.5 text-ink-secondary hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
            >
              {t("server.disconnect")}
            </button>
          </div>
        )}
      </div>

      {accountPopover && remoteServer && (
        <FloatingMenu
          x={accountPopover.x}
          y={accountPopover.y}
          onMouseDown={(e) => e.stopPropagation()}
          className="w-72 rounded-lg border border-border-control bg-surface-chrome p-3 text-xs shadow-2xl space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate font-semibold text-ink-primary">
                {remoteServer.displayName || remoteServer.username}
              </div>
              <div className="font-mono text-[11px] text-ink-muted">
                @{remoteServer.username}
              </div>
            </div>
            <Badge
              tone={
                remoteServer.isServerAdmin
                  ? "accent"
                  : remoteServer.isProjectAdmin
                    ? "warning"
                    : "neutral"
              }
            >
              {remoteServer.isServerAdmin
                ? "Server Admin"
                : remoteServer.isProjectAdmin
                  ? "Project Admin"
                  : "Member"}
            </Badge>
          </div>

          <div className="space-y-1 border-t border-border-subtle pt-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-muted">Server</span>
              <span className="truncate font-medium text-ink-primary">
                {remoteServer.serverLabel}
              </span>
            </div>
            <div className="truncate font-mono text-[10px] text-ink-subtle">
              {remoteServer.serverUrl}
            </div>
            <div className="pt-1">
              <div className="text-[10px] text-ink-muted">Fingerprint (E2EE)</div>
              <div className="mt-0.5 rounded border border-border-subtle bg-surface-canvas px-2 py-1 font-mono text-[10px] text-ink-secondary break-all">
                {remoteServer.fingerprint}
              </div>
            </div>
          </div>

          {remoteServer.presenceUsers.length > 0 && (
            <div className="border-t border-border-subtle pt-2">
              <div className="mb-1 text-[10px] text-ink-muted">Online</div>
              <div className="flex flex-wrap gap-1">
                {remoteServer.presenceUsers.map((p) => (
                  <Badge key={p.userId} tone="accent">
                    {p.username}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </FloatingMenu>
      )}

      {taskPopover && (
        <FloatingMenu
          x={taskPopover.x}
          y={taskPopover.y}
          onMouseDown={(e) => e.stopPropagation()}
          className="w-80 rounded-lg border border-border-control bg-surface-chrome p-3 text-xs shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-medium text-ink-primary">
              {t("tasks.centerTitle")}
            </span>
            {hasFinishedTasks && onClearFinishedTasks && (
              <button
                type="button"
                onClick={onClearFinishedTasks}
                className="rounded px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-surface-raised hover:text-ink-primary cursor-pointer"
              >
                {t("tasks.clearFinished")}
              </button>
            )}
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto">
            {backgroundTasks.length === 0 ? (
              <div className="rounded border border-dashed border-border-subtle px-3 py-4 text-center text-[11px] text-ink-muted">
                {t("tasks.empty")}
              </div>
            ) : (
              backgroundTasks.map((task) => {
                const pct = Math.round(task.progress * 100);
                return (
                  <div
                    key={task.id}
                    className="rounded-md border border-border-subtle bg-surface-raised/60 p-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-1.5">
                        {task.status === "running" && (
                          <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-blue-400" />
                        )}
                        {task.status === "completed" && (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        )}
                        {task.status === "failed" && (
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                        )}
                        {task.status === "cancelled" && (
                          <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium text-ink-primary">
                            {task.title}
                          </div>
                          {(task.error || task.detail) && (
                            <div
                              className={`mt-0.5 flex items-start gap-1.5 break-words text-[11px] ${
                                task.status === "failed"
                                  ? "text-rose-300"
                                  : "text-ink-muted"
                              }`}
                            >
                              {task.status === "running" && (
                                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-blue-400" />
                              )}
                              <span>{task.error ?? task.detail}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {task.status === "running" && (
                          <span className="font-mono text-[10px] text-ink-subtle">
                            {formatTaskElapsed(nowMs - task.createdAt)}
                          </span>
                        )}
                        {task.status === "running" && (
                          <span className="font-mono text-[10px] text-blue-300">
                            {pct}%
                          </span>
                        )}
                        {task.status === "failed" &&
                          task.retryable &&
                          onRetryTask && (
                            <button
                              type="button"
                              aria-label={t("tasks.retry")}
                              title={t("tasks.retry")}
                              onClick={() => onRetryTask(task.id)}
                              className="inline-flex items-center gap-1 rounded border border-border-control bg-surface-chrome px-1.5 py-0.5 text-[10px] text-ink-primary hover:bg-surface-raised cursor-pointer"
                            >
                              <RotateCw className="h-2.5 w-2.5" />
                              <span>{t("tasks.retry")}</span>
                            </button>
                          )}
                        {task.status === "running" &&
                          task.cancellable &&
                          onCancelTask && (
                            <button
                              type="button"
                              aria-label={t("tasks.cancel")}
                              title={t("tasks.cancel")}
                              onClick={() => onCancelTask(task.id)}
                              className="rounded p-0.5 text-ink-muted hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                      </div>
                    </div>

                    {task.status === "running" && (
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface-canvas">
                        <div
                          className="h-full rounded-full bg-blue-500 transition-[width] duration-150"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </FloatingMenu>
      )}
    </header>
  );
}
