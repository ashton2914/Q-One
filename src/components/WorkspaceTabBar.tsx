import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CopyPlus,
  DraftingCompass,
  ExternalLink,
  FileText,
  Plus,
  Ruler,
  Sigma,
  X,
} from "lucide-react";
import type { ProjectData } from "../types/project";
import {
  formatWorkspaceTabTitle,
  type TabbedModule,
  type WorkspaceTab,
} from "../lib/workspaceTabs";
import { useI18n } from "../contexts/I18nContext";
import { FloatingMenu } from "./ui";

export interface WorkspaceTabBarProps {
  module: TabbedModule;
  moduleLabel: string;
  tabs: WorkspaceTab[];
  activeTabId: string;
  project: ProjectData | null;
  canDetachTabs: boolean;
  onSelectTab: (tabId: string) => void;
  onNewTab: () => void;
  onDuplicateTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onReorderTabs: (fromId: string, toId: string) => void;
  onDetachTab: (tabId: string) => void;
  onFocusDetachedTab: (windowLabel: string) => void;
}

function ModuleIcon({
  module,
  active = false,
}: {
  module: TabbedModule;
  active?: boolean;
}) {
  const toneClass = active
    ? "text-ink-secondary"
    : "text-ink-subtle group-hover:text-ink-secondary";
  switch (module) {
    case "drawing":
      return <FileText className={`h-3.5 w-3.5 shrink-0 ${toneClass}`} />;
    case "simulation":
      return <Sigma className={`h-3.5 w-3.5 shrink-0 ${toneClass}`} />;
    case "metrology":
      return (
        <DraftingCompass className={`h-3.5 w-3.5 shrink-0 ${toneClass}`} />
      );
    case "measurement":
      return <Ruler className={`h-3.5 w-3.5 shrink-0 ${toneClass}`} />;
  }
}

export function WorkspaceTabBar({
  module,
  moduleLabel,
  tabs,
  activeTabId,
  project,
  canDetachTabs,
  onSelectTab,
  onNewTab,
  onDuplicateTab,
  onCloseTab,
  onReorderTabs,
  onDetachTab,
  onFocusDetachedTab,
}: WorkspaceTabBarProps) {
  const { t } = useI18n();
  const dockedTabs = tabs.filter((tab) => !tab.detachedWindowLabel);
  const detachedTabs = tabs.filter((tab) => Boolean(tab.detachedWindowLabel));

  const [contextMenu, setContextMenu] = useState<{
    tabId: string;
    x: number;
    y: number;
  } | null>(null);
  const [detachedMenuPos, setDetachedMenuPos] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const [dragState, setDragState] = useState<{
    tabId: string;
    x: number;
    y: number;
    detaching: boolean;
  } | null>(null);

  const dragOriginRef = useRef<{
    tabId: string;
    startX: number;
    startY: number;
    active: boolean;
    detaching: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    if (!contextMenu && !detachedMenuPos) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-floating-menu="true"]')) return;
      setContextMenu(null);
      setDetachedMenuPos(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setContextMenu(null);
        setDetachedMenuPos(null);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu, detachedMenuPos]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const origin = dragOriginRef.current;
      if (!origin) return;
      const dx = e.clientX - origin.startX;
      const dy = e.clientY - origin.startY;
      if (!origin.active) {
        if (Math.hypot(dx, dy) < 6) return;
        origin.active = true;
        suppressClickRef.current = true;
      }

      const outOfStrip =
        Math.abs(dy) > 42 ||
        e.clientY < 4 ||
        e.clientY > window.innerHeight - 4 ||
        e.clientX < 4 ||
        e.clientX > window.innerWidth - 4;
      const detaching = canDetachTabs && outOfStrip;
      origin.detaching = detaching;

      setDragState({
        tabId: origin.tabId,
        x: e.clientX,
        y: e.clientY,
        detaching,
      });

      if (!detaching) {
        const hovered = document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest<HTMLElement>("[data-workspace-tab-id]");
        const targetId = hovered?.dataset.workspaceTabId;
        if (targetId && targetId !== origin.tabId) {
          onReorderTabs(origin.tabId, targetId);
        }
      }
    };

    const handlePointerUp = () => {
      const origin = dragOriginRef.current;
      if (!origin) return;
      dragOriginRef.current = null;
      setDragState(null);
      if (origin.active && origin.detaching && canDetachTabs) {
        onDetachTab(origin.tabId);
      }
      if (origin.active) {
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [canDetachTabs, onDetachTab, onReorderTabs]);

  const draggedTab = dragState
    ? dockedTabs.find((tab) => tab.id === dragState.tabId) ?? null
    : null;
  const draggedInfo = draggedTab
    ? formatWorkspaceTabTitle(draggedTab, project, moduleLabel)
    : null;

  return (
    <div className="relative flex h-9 shrink-0 select-none items-end justify-between bg-surface-chrome pr-2">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-0 bottom-0 left-0 z-0 h-px bg-border-subtle"
      />
      <div
        role="tablist"
        className="relative z-10 flex h-full min-w-0 flex-1 items-end overflow-x-auto pl-2 pr-1 pt-1"
      >
        {dockedTabs.map((tab, index) => {
          const isActive = tab.id === activeTabId;
          const { title, subtitle, tooltip } = formatWorkspaceTabTitle(
            tab,
            project,
            moduleLabel,
          );
          const canClose = dockedTabs.length > 1;
          const showDivider =
            index > 0 && !isActive && dockedTabs[index - 1].id !== activeTabId;
          return (
            <div key={tab.id} className="flex h-full shrink-0 items-end">
              {showDivider && (
                <span
                  aria-hidden="true"
                  className="mx-0.5 mb-[9px] h-3.5 w-px shrink-0 bg-border-subtle/80"
                />
              )}
              <div
                data-workspace-tab-id={tab.id}
                role="tab"
                aria-selected={isActive}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  const target = e.target as HTMLElement;
                  if (target.closest("[data-tab-close='true']")) return;
                  dragOriginRef.current = {
                    tabId: tab.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    active: false,
                    detaching: false,
                  };
                }}
                onClick={() => {
                  if (suppressClickRef.current) return;
                  onSelectTab(tab.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDetachedMenuPos(null);
                  setContextMenu({
                    tabId: tab.id,
                    x: e.clientX,
                    y: e.clientY,
                  });
                }}
                className={`group relative flex max-w-[230px] shrink-0 cursor-pointer items-center gap-1.5 text-xs transition-colors ${
                  isActive
                    ? "z-10 h-full rounded-t-[8px] border-x border-t border-b-0 border-border-subtle bg-surface-canvas px-2.5 text-ink-primary"
                    : "mb-[3px] h-[26px] rounded-md border border-transparent bg-transparent px-2 text-ink-muted hover:bg-surface-raised/70 hover:text-ink-primary"
                }`}
                title={tooltip ?? (subtitle ? `${title} — ${subtitle}` : title)}
              >
                {isActive && (
                  <>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 8 8"
                      className="pointer-events-none absolute bottom-0 -left-[8px] h-2 w-2"
                    >
                      <path
                        d="M 7.5 0 L 7.5 0.5 A 7 7 0 0 1 0.5 7.5 L 0 7.5 L 0 8 L 8 8 L 8 0 Z"
                        fill="var(--color-surface-canvas)"
                      />
                      <path
                        d="M 7.5 0 L 7.5 0.5 A 7 7 0 0 1 0.5 7.5 L 0 7.5"
                        fill="none"
                        stroke="var(--color-border-subtle)"
                        strokeWidth="1"
                      />
                    </svg>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 8 8"
                      className="pointer-events-none absolute -right-[8px] bottom-0 h-2 w-2"
                    >
                      <path
                        d="M 0.5 0 L 0.5 0.5 A 7 7 0 0 0 7.5 7.5 L 8 7.5 L 8 8 L 0 8 L 0 0 Z"
                        fill="var(--color-surface-canvas)"
                      />
                      <path
                        d="M 0.5 0 L 0.5 0.5 A 7 7 0 0 0 7.5 7.5 L 8 7.5"
                        fill="none"
                        stroke="var(--color-border-subtle)"
                        strokeWidth="1"
                      />
                    </svg>
                  </>
                )}
                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                  <ModuleIcon module={module} active={isActive} />
                  <span className="min-w-0 truncate font-medium">{title}</span>
                  {subtitle && (
                    <span className="min-w-0 max-w-[45%] shrink truncate font-mono text-[10px] text-ink-muted">
                      {subtitle}
                    </span>
                  )}
                  {canClose && (
                    <button
                      type="button"
                      data-tab-close="true"
                      aria-label={t("tabs.closeTab")}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.id);
                      }}
                      className={`ml-0.5 shrink-0 rounded-full p-0.5 text-ink-muted transition-opacity hover:bg-surface-hover hover:text-ink-primary ${
                        isActive
                          ? "opacity-60 hover:opacity-100"
                          : "opacity-0 group-hover:opacity-70 hover:!opacity-100"
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        <button
          type="button"
          onClick={onNewTab}
          title={t("tabs.newTab")}
          aria-label={t("tabs.newTab")}
          className="mb-[4px] ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {detachedTabs.length > 0 && (
        <button
          type="button"
          onClick={(e) => {
            if (detachedTabs.length === 1 && detachedTabs[0].detachedWindowLabel) {
              onFocusDetachedTab(detachedTabs[0].detachedWindowLabel);
              return;
            }
            const rect = e.currentTarget.getBoundingClientRect();
            setContextMenu(null);
            setDetachedMenuPos({ x: rect.left, y: rect.bottom + 4 });
          }}
          className="relative z-10 mb-[4px] ml-2 flex h-6 shrink-0 items-center gap-1 rounded border border-border-subtle bg-surface-raised px-2 font-mono text-[10px] text-accent-selection transition-colors hover:bg-surface-hover"
        >
          <ExternalLink className="h-3 w-3" />
          {t("tabs.detachedCount", { count: detachedTabs.length })}
        </button>
      )}

      {contextMenu && (
        <FloatingMenu
          x={contextMenu.x}
          y={contextMenu.y}
          role="menu"
          className="min-w-[190px] rounded-md border border-border-control bg-surface-chrome py-1 text-xs text-ink-primary shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            disabled={!canDetachTabs}
            onClick={() => {
              const id = contextMenu.tabId;
              setContextMenu(null);
              onDetachTab(id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-hover hover:text-white disabled:cursor-not-allowed disabled:text-ink-muted"
          >
            <ExternalLink className="h-3.5 w-3.5 text-ink-secondary" />
            {t("tabs.openInSeparateWindow")}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const id = contextMenu.tabId;
              setContextMenu(null);
              onDuplicateTab(id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-hover hover:text-white"
          >
            <CopyPlus className="h-3.5 w-3.5 text-ink-secondary" />
            {t("tabs.duplicateTab")}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={dockedTabs.length <= 1}
            onClick={() => {
              const id = contextMenu.tabId;
              setContextMenu(null);
              onCloseTab(id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-hover hover:text-white disabled:cursor-not-allowed disabled:text-ink-muted"
          >
            <X className="h-3.5 w-3.5 text-ink-secondary" />
            {t("tabs.closeTab")}
          </button>
        </FloatingMenu>
      )}

      {detachedMenuPos && (
        <FloatingMenu
          x={detachedMenuPos.x}
          y={detachedMenuPos.y}
          role="menu"
          className="min-w-[210px] rounded-md border border-border-control bg-surface-chrome py-1 text-xs text-ink-primary shadow-2xl"
        >
          {detachedTabs.map((tab) => {
            const { title, subtitle, tooltip } = formatWorkspaceTabTitle(
              tab,
              project,
              moduleLabel,
            );
            return (
              <button
                key={tab.id}
                type="button"
                role="menuitem"
                title={tooltip ?? (subtitle ? `${title} — ${subtitle}` : title)}
                onClick={() => {
                  setDetachedMenuPos(null);
                  if (tab.detachedWindowLabel) {
                    onFocusDetachedTab(tab.detachedWindowLabel);
                  }
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-surface-hover hover:text-white"
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-accent-selection" />
                  <span className="truncate">{title}</span>
                </span>
                {subtitle && (
                  <span className="max-w-[110px] shrink-0 truncate font-mono text-[10px] text-ink-muted">
                    {subtitle}
                  </span>
                )}
              </button>
            );
          })}
        </FloatingMenu>
      )}

      {dragState &&
        draggedInfo &&
        createPortal(
          <div
            style={{ left: dragState.x + 12, top: dragState.y + 12 }}
            className="pointer-events-none fixed z-[120] flex max-w-[260px] items-center gap-2 rounded-md border border-border-control bg-surface-chrome/95 px-2.5 py-1.5 text-xs text-ink-primary shadow-2xl backdrop-blur"
          >
            <ModuleIcon module={module} active />
            <span className="min-w-0 truncate font-medium">
              {draggedInfo.title}
            </span>
            {dragState.detaching && (
              <span className="rounded bg-accent-selection/15 px-1.5 py-0.5 font-mono text-[10px] text-accent-selection">
                {t("tabs.dragOutToDetachHint")}
              </span>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
