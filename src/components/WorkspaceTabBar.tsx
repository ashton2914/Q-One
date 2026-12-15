import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CopyPlus,
  DraftingCompass,
  ExternalLink,
  FileText,
  Plus,
  Ruler,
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

function ModuleIcon({ module }: { module: TabbedModule }) {
  switch (module) {
    case "drawing":
      return <FileText className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />;
    case "metrology":
      return (
        <DraftingCompass className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
      );
    case "measurement":
      return <Ruler className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />;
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
    <div className="flex h-9 shrink-0 select-none items-center justify-between border-b border-border-subtle bg-surface-chrome px-2">
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1">
        {dockedTabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const { title, subtitle } = formatWorkspaceTabTitle(
            tab,
            project,
            moduleLabel,
          );
          const canClose = dockedTabs.length > 1;
          return (
            <div
              key={tab.id}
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
              className={`group relative flex h-7 max-w-[230px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs transition-colors ${
                isActive
                  ? "border-border-default bg-surface-panel text-ink-primary shadow-sm"
                  : "border-transparent bg-transparent text-ink-secondary hover:bg-surface-hover hover:text-ink-primary"
              }`}
              title={subtitle ? `${title} — ${subtitle}` : title}
            >
              {isActive && (
                <span className="absolute right-2 top-0 left-2 h-[2px] rounded-b bg-accent-blue" />
              )}
              <ModuleIcon module={module} />
              <span className="truncate font-medium">{title}</span>
              {subtitle && (
                <span className="shrink-0 truncate font-mono text-[10px] text-ink-muted">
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
                  className="ml-0.5 rounded p-0.5 text-ink-muted opacity-0 transition-opacity hover:bg-surface-hover hover:text-ink-primary group-hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={onNewTab}
          title={t("tabs.newTab")}
          aria-label={t("tabs.newTab")}
          className="ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary"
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
          className="ml-2 flex h-6 shrink-0 items-center gap-1 rounded border border-border-default bg-surface-panel px-2 font-mono text-[10px] text-accent-blue transition-colors hover:bg-surface-hover"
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
          className="min-w-[190px] rounded-md border border-border-default bg-surface-chrome py-1 text-xs text-ink-primary shadow-2xl"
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
          className="min-w-[210px] rounded-md border border-border-default bg-surface-chrome py-1 text-xs text-ink-primary shadow-2xl"
        >
          {detachedTabs.map((tab) => {
            const { title, subtitle } = formatWorkspaceTabTitle(
              tab,
              project,
              moduleLabel,
            );
            return (
              <button
                key={tab.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setDetachedMenuPos(null);
                  if (tab.detachedWindowLabel) {
                    onFocusDetachedTab(tab.detachedWindowLabel);
                  }
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-surface-hover hover:text-white"
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                  <span className="truncate">{title}</span>
                </span>
                {subtitle && (
                  <span className="shrink-0 font-mono text-[10px] text-ink-muted">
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
            className="pointer-events-none fixed z-[120] flex items-center gap-2 rounded-md border border-border-default bg-surface-chrome/95 px-2.5 py-1.5 text-xs text-ink-primary shadow-2xl backdrop-blur"
          >
            <ModuleIcon module={module} />
            <span className="font-medium">{draggedInfo.title}</span>
            {dragState.detaching && (
              <span className="rounded bg-accent-blue/15 px-1.5 py-0.5 font-mono text-[10px] text-accent-blue">
                {t("tabs.dragOutToDetachHint")}
              </span>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
