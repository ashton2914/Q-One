import { useEffect, useRef, useState } from "react";
import {
  AppWindow,
  Download,
  FolderOpen,
  FolderPlus,
  Info,
  KeyRound,
  Lock,
  Save,
  SaveAll,
  Server,
  Settings,
  XCircle,
} from "lucide-react";
import { QOneLogo } from "./QOneLogo";
import { useI18n } from "../contexts/I18nContext";
import {
  getUpdateBadgeTone,
  hasUpdateBadge,
  type UpdateStateSnapshot,
} from "../lib/updateState";

export interface MenuBarProps {
  projectName: string | null;
  partName?: string | null;
  drawingLabel?: string | null;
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
}: MenuBarProps) {
  const { t } = useI18n();
  const badgeTone = getUpdateBadgeTone(updateState);
  const showUpdateBadge = hasUpdateBadge(updateState);
  const [openMenu, setOpenMenu] = useState<"file" | "about" | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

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

      <div className="flex min-w-0 max-w-[65vw] items-center justify-end text-xs text-neutral-400">
        {projectName ? (
          (() => {
            const rawSegments = [
              projectName,
              partName,
              drawingLabel,
              reviewLabel,
            ].filter((s): s is string => Boolean(s && s.trim()));
            const fullPathTitle = rawSegments.join(" / ");
            const perSegMax =
              rawSegments.length >= 4
                ? 18
                : rawSegments.length === 3
                  ? 22
                  : 28;
            return (
              <span
                title={fullPathTitle}
                className="inline-flex min-w-0 items-center gap-1.5"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                  {rawSegments.map((seg, idx) => {
                    const isLast = idx === rawSegments.length - 1;
                    const isTechnical = idx >= 2;
                    return (
                      <span
                        key={`${idx}-${seg}`}
                        className="inline-flex items-center gap-1.5"
                      >
                        {idx > 0 && (
                          <span className="text-neutral-600">/</span>
                        )}
                        <span
                          className={`${
                            isTechnical ? "font-mono text-[11px]" : ""
                          } ${
                            isLast
                              ? "font-medium text-neutral-200"
                              : "text-neutral-400"
                          }`}
                        >
                          {truncateMiddle(seg, perSegMax)}
                        </span>
                      </span>
                    );
                  })}
                </span>
                {isDirty && (
                  <span
                    title={t("menu.unsavedChanges")}
                    className="h-2 w-2 shrink-0 rounded-full bg-amber-400"
                  />
                )}
              </span>
            );
          })()
        ) : (
          <span>{t("menu.noProjectOpen")}</span>
        )}
      </div>
    </header>
  );
}
