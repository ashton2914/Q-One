import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownAZ,
  ArrowUpZA,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Eye,
  FilePlus2,
  FileText,
  GripVertical,
  Layers,
  Lock,
  Network,
  Pencil,
  Plus,
  Star,
  Trash2,
  Users,
} from "lucide-react";
import type { DrawingEntry, Part } from "../types/project";
import {
  formatAnnotsetTimestamp,
  hasAnnotsetNameCollision,
  resolveLatestAnnotsetId,
} from "../lib/annotsets";
import {
  reorderDrawingIds,
  sortDrawings,
  type DrawingSortMode,
} from "../lib/partTree";
import {
  resolveAutoEditDrawingVersion,
  type AutoEditDrawingVersionRequest,
} from "../lib/drawingVersionEdit";
import {
  canEditDrawingVersion,
  canOpenPromoteModal,
  getDraftSidebarState,
  isDraftDrawing,
} from "../lib/draftDrawings";
import { loadAppSettings, saveAppSettings } from "../lib/tauriApi";
import { useI18n } from "../contexts/I18nContext";
import { FloatingMenu } from "./ui/FloatingMenu";

export interface DrawingListSidebarProps {
  activePart: Part | null;
  canManageDrawings?: boolean;
  canManageAnnotsets?: boolean;
  drawings: DrawingEntry[];
  activeDrawingId: string | null;
  activeAnnotsetId: string | null;
  isViewingDrawingOnly?: boolean;
  latestDrawingId: string | null;
  dimCountByRevision: Map<string, number>;
  onUploadPdf: () => void;
  onCreateDrawingVersion?: () => void;
  onAttachPdfToDrawing?: (drawingId: string) => void;
  onSelectDrawing: (drawingId: string, revisionId?: string | null) => void;
  onViewDrawing?: (drawingId: string) => void;
  onUpdateDrawingVersion: (drawingId: string, version: string) => void;
  onReorderDrawings: (orderedDrawingIds: string[]) => void;
  onMarkLatest: (drawingId: string) => void;
  onRemoveDrawing: (drawingId: string) => void;
  copiedAnnotsetName: string | null;
  onCopyAnnotationRevision: (drawingId: string, revisionId: string) => void;
  onPasteAnnotationRevision: (targetDrawingId: string) => void;
  onDuplicateAnnotationRevision: (
    drawingId: string,
    sourceRevisionId: string,
  ) => void;
  onCreateBlankAnnotationRevision: (drawingId: string) => void;
  onRenameAnnotationRevision: (
    drawingId: string,
    revisionId: string,
    name: string,
  ) => void;
  onMarkLatestAnnotationRevision: (
    drawingId: string,
    revisionId: string,
  ) => void;
  onLockAnnotationRevision: (drawingId: string, revisionId: string) => void;
  onDeleteAnnotationRevision: (drawingId: string, revisionId: string) => void;
  sortMode?: DrawingSortMode;
  onSortModeChange?: (mode: DrawingSortMode) => void;
  expandedDrawingIds?: string[];
  onExpandedDrawingIdsChange?: (ids: string[]) => void;
  isVisible?: boolean;
  autoEditVersionRequest?: AutoEditDrawingVersionRequest | null;
  onGoToProject: () => void;
  onCollaborateAnnotset?: (
    drawingId: string,
    revisionId: string,
    name: string,
  ) => void;
  canCollaborateAnnotset?: (revisionId: string) => boolean;
  canManageAnnotsetLifecycle?: (revisionId: string) => boolean;
  canManageDrawingLifecycle?: (drawingId: string) => boolean;
  onAttachModel3d?: (drawingId: string) => void;
  onRemoveModel3d?: (drawingId: string) => void;
  onRemovePdfFromDrawing?: (drawingId: string) => void;
  onCreateBlankDraft?: () => void;
  onCloneToDraft?: (drawingId: string) => void;
  onPromoteDraft?: (drawingId: string) => void;
}

export const DrawingListSidebar = memo(function DrawingListSidebar({
  activePart,
  canManageDrawings = true,
  canManageAnnotsets = true,
  drawings,
  activeDrawingId,
  activeAnnotsetId,
  isViewingDrawingOnly = false,
  latestDrawingId,
  dimCountByRevision,
  onUploadPdf,
  onCreateDrawingVersion,
  onAttachPdfToDrawing,
  onSelectDrawing,
  onViewDrawing,
  onUpdateDrawingVersion,
  onReorderDrawings,
  onMarkLatest,
  onRemoveDrawing,
  copiedAnnotsetName,
  onCopyAnnotationRevision,
  onPasteAnnotationRevision,
  onDuplicateAnnotationRevision,
  onCreateBlankAnnotationRevision,
  onRenameAnnotationRevision,
  onMarkLatestAnnotationRevision,
  onLockAnnotationRevision,
  onDeleteAnnotationRevision,
  sortMode: controlledSortMode,
  onSortModeChange,
  expandedDrawingIds: controlledExpandedIds,
  onExpandedDrawingIdsChange,
  isVisible = true,
  autoEditVersionRequest = null,
  onGoToProject,
  onCollaborateAnnotset,
  canCollaborateAnnotset,
  canManageAnnotsetLifecycle,
  canManageDrawingLifecycle,
  onAttachModel3d,
  onRemoveModel3d,
  onRemovePdfFromDrawing,
  onCreateBlankDraft,
  onCloneToDraft,
  onPromoteDraft,
}: DrawingListSidebarProps) {
  const { t } = useI18n();
  const lastAutoEditTokenRef = useRef<number | null>(null);
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const revInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const itemElsRef = useRef<Map<string, HTMLLIElement>>(new Map());
  const versionClickTimerRef = useRef<number | null>(null);
  const revClickTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef<boolean>(false);
  const [internalSortMode, setInternalSortMode] =
    useState<DrawingSortMode>("custom");
  const sortMode = controlledSortMode ?? internalSortMode;
  const setSortMode = (mode: DrawingSortMode) => {
    setInternalSortMode(mode);
    onSortModeChange?.(mode);
  };
  const sortModeHydratedRef = useRef<boolean>(false);

  // Hydrate remembered Drawings sort mode from ~/.config/qone/settings.json when uncontrolled
  useEffect(() => {
    if (controlledSortMode !== undefined) return;
    let cancelled = false;
    void loadAppSettings()
      .then((settings) => {
        if (cancelled) return;
        setInternalSortMode(settings.drawingSortMode);
      })
      .finally(() => {
        if (!cancelled) {
          sortModeHydratedRef.current = true;
        }
      });
    return () => {
      cancelled = true;
    };
  }, [controlledSortMode]);

  // Persist Drawings sort mode whenever user changes it (uncontrolled fallback)
  useEffect(() => {
    if (controlledSortMode !== undefined || !sortModeHydratedRef.current) return;
    void saveAppSettings({ drawingSortMode: internalSortMode });
  }, [controlledSortMode, internalSortMode]);
  const [internalExpandedIds, setInternalExpandedIds] = useState<Set<string>>(
    () => new Set(),
  );
  const expandedDrawingIds = useMemo(
    () =>
      controlledExpandedIds !== undefined
        ? new Set(controlledExpandedIds)
        : internalExpandedIds,
    [controlledExpandedIds, internalExpandedIds],
  );
  const updateExpandedIds = (updater: (prev: Set<string>) => Set<string>) => {
    const next = updater(expandedDrawingIds);
    if (controlledExpandedIds === undefined) {
      setInternalExpandedIds(next);
    }
    onExpandedDrawingIdsChange?.([...next]);
  };
  const [editingDrawingId, setEditingDrawingId] = useState<string | null>(null);
  const [draftVersion, setDraftVersion] = useState<string>("");
  const [editingRevision, setEditingRevision] = useState<{
    drawingId: string;
    revisionId: string;
  } | null>(null);
  const [draftRevisionName, setDraftRevisionName] = useState<string>("");
  const [contextMenu, setContextMenu] = useState<
    | {
        kind: "drawing";
        drawingId: string;
        x: number;
        y: number;
      }
    | {
        kind: "revision";
        drawingId: string;
        revisionId: string;
        x: number;
        y: number;
      }
    | null
  >(null);
  const [dragState, setDragState] = useState<{
    sourceId: string;
    pointerId: number;
    startX: number;
    startY: number;
    active: boolean;
    targetSlot: number;
  } | null>(null);
  const dragStateRef = useRef(dragState);
  dragStateRef.current = dragState;

  const displayedDrawings = useMemo(
    () => sortDrawings(drawings, sortMode),
    [drawings, sortMode],
  );
  const displayedDrawingsRef = useRef(displayedDrawings);
  displayedDrawingsRef.current = displayedDrawings;

  const startEditingVersion = (drw: DrawingEntry) => {
    if (!canEditDrawingVersion(drw)) return;
    if (versionClickTimerRef.current !== null) {
      window.clearTimeout(versionClickTimerRef.current);
      versionClickTimerRef.current = null;
    }
    setContextMenu(null);
    setEditingDrawingId(drw.id);
    setDraftVersion(drw.version ?? "");
  };

  const commitEditingVersion = (drawingId: string) => {
    setEditingDrawingId(null);
    onUpdateDrawingVersion(drawingId, draftVersion);
  };

  const cancelEditingVersion = () => {
    setEditingDrawingId(null);
  };

  const toggleDrawingExpanded = (drawingId: string) => {
    updateExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(drawingId)) {
        next.delete(drawingId);
      } else {
        next.add(drawingId);
      }
      return next;
    });
  };

  const ensureDrawingExpanded = (drawingId: string) => {
    updateExpandedIds((prev) => {
      if (prev.has(drawingId)) return prev;
      const next = new Set(prev);
      next.add(drawingId);
      return next;
    });
  };

  const startEditingRevision = (
    drawingId: string,
    revisionId: string,
    currentName: string,
  ) => {
    if (revClickTimerRef.current !== null) {
      window.clearTimeout(revClickTimerRef.current);
      revClickTimerRef.current = null;
    }
    setContextMenu(null);
    setEditingRevision({ drawingId, revisionId });
    setDraftRevisionName(currentName);
  };

  const commitEditingRevision = (drawingId: string, revisionId: string) => {
    setEditingRevision(null);
    if (draftRevisionName.trim()) {
      onRenameAnnotationRevision(drawingId, revisionId, draftRevisionName);
    }
  };

  const cancelEditingRevision = () => {
    setEditingRevision(null);
  };

  // Focus & select inline revision name input when edit mode activates
  useEffect(() => {
    if (!editingRevision) return;
    const key = `${editingRevision.drawingId}::${editingRevision.revisionId}`;
    const input = revInputRefs.current.get(key);
    if (input) {
      input.focus();
      input.select();
    }
  }, [editingRevision]);

  // Auto-edit the version only for an explicit newly uploaded drawing request while visible
  useEffect(() => {
    const resolved = resolveAutoEditDrawingVersion(
      autoEditVersionRequest,
      lastAutoEditTokenRef.current,
      drawings,
      isVisible,
    );
    if (!resolved) return;
    lastAutoEditTokenRef.current = resolved.handledToken;
    setEditingDrawingId(resolved.drawingId);
    setDraftVersion(resolved.draftVersion);
  }, [autoEditVersionRequest, drawings, isVisible]);

  // Clear transient inline edit state when switching parts or hiding the sidebar
  const activePartId = activePart?.id ?? null;
  useEffect(() => {
    setEditingDrawingId(null);
    setEditingRevision(null);
    setContextMenu(null);
  }, [activePartId]);

  useEffect(() => {
    if (!isVisible) {
      setEditingDrawingId(null);
      setEditingRevision(null);
      setContextMenu(null);
    }
  }, [isVisible]);

  // Focus & select inline version input whenever edit mode activates
  useEffect(() => {
    if (!editingDrawingId) return;
    const input = inputRefs.current.get(editingDrawingId);
    if (input) {
      input.focus();
      input.select();
    }
  }, [editingDrawingId]);

  // Dismiss right-click context menu on outside click, Escape, or blur
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => {
      setContextMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", close);
    };
  }, [contextMenu]);

  // Clean up any pending single-click timers on unmount
  useEffect(() => {
    return () => {
      if (versionClickTimerRef.current !== null) {
        window.clearTimeout(versionClickTimerRef.current);
      }
      if (revClickTimerRef.current !== null) {
        window.clearTimeout(revClickTimerRef.current);
      }
    };
  }, []);

  // Global pointer tracking for Tauri-safe drag-to-reorder (5px threshold)
  const dragPointerId = dragState?.pointerId ?? null;
  useEffect(() => {
    if (dragPointerId === null) return;

    const computeTargetSlot = (clientY: number): number => {
      const list = displayedDrawingsRef.current;
      let slot = list.length;
      for (let i = 0; i < list.length; i += 1) {
        const el = itemElsRef.current.get(list[i].id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
          slot = i;
          break;
        }
      }
      return slot;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const cur = dragStateRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (!cur.active) {
        const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
        if (dist < 5) return;
        suppressClickRef.current = true;
        if (versionClickTimerRef.current !== null) {
          window.clearTimeout(versionClickTimerRef.current);
          versionClickTimerRef.current = null;
        }
        setContextMenu(null);
      }
      const nextSlot = computeTargetSlot(e.clientY);
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              active: true,
              targetSlot: nextSlot,
            }
          : null,
      );
    };

    const handlePointerUp = (e: PointerEvent) => {
      const cur = dragStateRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (cur.active) {
        const currentIds = displayedDrawingsRef.current.map((d) => d.id);
        const reordered = reorderDrawingIds(
          currentIds,
          cur.sourceId,
          cur.targetSlot,
        );
        setSortMode("custom");
        onReorderDrawings(reordered);
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      setDragState(null);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [dragPointerId, onReorderDrawings]);

  const activeDragSourceIdx =
    dragState?.active === true
      ? displayedDrawings.findIndex((d) => d.id === dragState.sourceId)
      : -1;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-neutral-800 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
              {t("drawings.title")}
            </h2>
            <span className="rounded-full bg-neutral-800 px-2 py-0.5 font-mono text-[11px] text-neutral-400">
              {drawings.length}
            </span>
          </div>
          {drawings.length > 1 && (
            <div
              role="group"
              aria-label={t("drawings.sortDrawingsAria")}
              className="inline-flex items-center rounded border border-neutral-800 bg-neutral-900/90 p-0.5 text-[10px]"
            >
              <button
                type="button"
                title={t("drawings.sortCustomTooltip")}
                onClick={() => setSortMode("custom")}
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium transition-colors ${
                  sortMode === "custom"
                    ? "bg-neutral-700/90 text-neutral-100"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <GripVertical className="h-2.5 w-2.5" />
                <span>{t("drawings.sortCustom")}</span>
              </button>
              <button
                type="button"
                title={t("drawings.sortAscTooltip")}
                onClick={() => setSortMode("alpha_asc")}
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono font-medium transition-colors ${
                  sortMode === "alpha_asc"
                    ? "bg-neutral-700/90 text-neutral-100"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <ArrowDownAZ className="h-2.5 w-2.5" />
                <span>A–Z</span>
              </button>
              <button
                type="button"
                title={t("drawings.sortDescTooltip")}
                onClick={() => setSortMode("alpha_desc")}
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono font-medium transition-colors ${
                  sortMode === "alpha_desc"
                    ? "bg-neutral-700/90 text-neutral-100"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <ArrowUpZA className="h-2.5 w-2.5" />
                <span>Z–A</span>
              </button>
            </div>
          )}
        </div>
        {activePart && (
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-neutral-400">
            <span className="truncate font-medium text-neutral-300">
              {activePart.name.trim() || t("drawings.untitledPart")}
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {!activePart ? (
          <div className="px-3 py-8 text-center text-xs text-neutral-500">
            <p className="leading-relaxed">
              {t("drawings.noActivePartHint")}
            </p>
            <button
              type="button"
              onClick={onGoToProject}
              className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-neutral-800 px-3 py-1.5 text-xs font-medium text-neutral-200 hover:bg-neutral-700 hover:text-white"
            >
              <Network className="h-3.5 w-3.5" />
              {t("drawings.goToProject")}
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={!canManageDrawings}
              onClick={() => {
                (onCreateBlankDraft ?? onCreateDrawingVersion ?? onUploadPdf)();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-neutral-700 bg-neutral-900/70 px-3 py-2 text-xs font-medium text-neutral-200 transition-colors hover:border-neutral-500 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-neutral-700 disabled:hover:bg-neutral-900/70"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("drawings.newDrawingVersion")}
            </button>

            {drawings.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-neutral-500">
                {t("drawings.noDrawingsHint", {
                  action: t("drawings.uploadPdfDrawing"),
                })}
              </div>
            ) : (
              <ul className={`space-y-1.5 ${dragState?.active ? "select-none" : ""}`}>
                {displayedDrawings.map((drw, idx) => {
                  const isCurrent = drw.id === activeDrawingId;
                  const isDraft = isDraftDrawing(drw);
                  const isLatest = !isDraft && drw.id === latestDrawingId;
                  const isEditingVersion = editingDrawingId === drw.id;
                  const isExpanded = expandedDrawingIds.has(drw.id);
                  const revisions = drw.annotsets ?? [];
                  const latestRevId = resolveLatestAnnotsetId(drw);
                  const isDragged =
                    dragState?.active === true && dragState.sourceId === drw.id;
                  const showDropBefore =
                    dragState?.active === true &&
                    dragState.targetSlot === idx &&
                    activeDragSourceIdx !== idx &&
                    activeDragSourceIdx !== idx - 1;
                  const showDropAfter =
                    dragState?.active === true &&
                    idx === displayedDrawings.length - 1 &&
                    dragState.targetSlot === displayedDrawings.length &&
                    activeDragSourceIdx !== displayedDrawings.length - 1;
                  return (
                    <li
                      key={drw.id}
                      ref={(el) => {
                        if (el) {
                          itemElsRef.current.set(drw.id, el);
                        } else {
                          itemElsRef.current.delete(drw.id);
                        }
                      }}
                    >
                      {showDropBefore && (
                        <div className="pointer-events-none mb-1.5 h-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.8)]" />
                      )}
                      <div
                        role="button"
                        tabIndex={0}
                        aria-expanded={isExpanded}
                        title={drw.filename}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || isEditingVersion) return;
                          const target = e.target as HTMLElement | null;
                          if (target?.closest("button, input")) return;
                          setDragState({
                            sourceId: drw.id,
                            pointerId: e.pointerId,
                            startX: e.clientX,
                            startY: e.clientY,
                            active: false,
                            targetSlot: idx,
                          });
                        }}
                        onClick={() => {
                          if (isEditingVersion || suppressClickRef.current) {
                            return;
                          }
                          toggleDrawingExpanded(drw.id);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setContextMenu({
                            kind: "drawing",
                            drawingId: drw.id,
                            x: e.clientX,
                            y: e.clientY,
                          });
                        }}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggleDrawingExpanded(drw.id);
                          }
                        }}
                        className={`group flex items-center justify-between gap-1.5 rounded-md border px-2 py-2 transition-colors ${
                          isDragged
                            ? "cursor-grabbing border-blue-500/70 bg-neutral-800/60 opacity-50"
                            : isCurrent
                              ? "cursor-pointer border-emerald-500/60 bg-neutral-800/90 text-neutral-100"
                              : "cursor-pointer border-neutral-800/80 bg-neutral-900/60 text-neutral-300 hover:border-neutral-700 hover:bg-neutral-800/60"
                        }`}
                      >
                        <span
                          title={t("drawings.dragToReorderTooltip")}
                          className="shrink-0 cursor-grab text-neutral-600 transition-colors group-hover:text-neutral-400 active:cursor-grabbing"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <FileText
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isCurrent
                                  ? "text-emerald-400"
                                  : "text-neutral-400"
                              }`}
                            />
                            <span className="shrink-0 text-xs font-medium text-neutral-400">
                              {t("drawings.versionLabel")}
                            </span>
                            {isEditingVersion ? (
                              <input
                                ref={(el) => {
                                  if (el) {
                                    inputRefs.current.set(drw.id, el);
                                  } else {
                                    inputRefs.current.delete(drw.id);
                                  }
                                }}
                                type="text"
                                aria-label={t("drawings.drawingVersionAria")}
                                value={draftVersion}
                                placeholder={t("drawings.versionPlaceholder")}
                                onClick={(e) => e.stopPropagation()}
                                onDoubleClick={(e) => e.stopPropagation()}
                                onChange={(e) => setDraftVersion(e.target.value)}
                                onBlur={() => commitEditingVersion(drw.id)}
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing) return;
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    commitEditingVersion(drw.id);
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    cancelEditingVersion();
                                  }
                                }}
                                className="min-w-0 flex-1 rounded border border-blue-500/70 bg-neutral-950 px-1 py-0.5 font-mono text-xs font-semibold text-neutral-100 placeholder:font-sans placeholder:font-normal placeholder:text-neutral-600 focus:outline-none"
                              />
                            ) : (
                              <span
                                title={
                                  isDraft
                                    ? t("drawings.editVersionTooltip")
                                    : t("drawings.officialVersionImmutableTooltip")
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (suppressClickRef.current) return;
                                  if (versionClickTimerRef.current !== null) {
                                    window.clearTimeout(
                                      versionClickTimerRef.current,
                                    );
                                    versionClickTimerRef.current = null;
                                  }
                                  const targetId = drw.id;
                                  versionClickTimerRef.current =
                                    window.setTimeout(() => {
                                      versionClickTimerRef.current = null;
                                      toggleDrawingExpanded(targetId);
                                    }, 220);
                                }}
                                onDoubleClick={
                                  isDraft
                                    ? (e) => {
                                        e.stopPropagation();
                                        startEditingVersion(drw);
                                      }
                                    : undefined
                                }
                                className="min-w-0 flex-1 truncate rounded px-1 py-0.5 font-mono text-xs font-semibold text-neutral-100"
                              >
                                {drw.version?.trim() || (
                                  <span className="font-sans font-normal text-neutral-500">
                                    —
                                  </span>
                                )}
                              </span>
                            )}
                            {isDraft && (
                              <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-[0.5px] font-mono text-[9px] font-semibold uppercase tracking-wide text-amber-300 ring-1 ring-amber-500/40">
                                {t("drawings.draftBadge")}
                              </span>
                            )}
                          </div>
                          {drw.filename?.trim() && (
                            <div
                              title={drw.filename}
                              className="mt-0.5 truncate pl-5 font-mono text-[10px] text-neutral-500"
                            >
                              {drw.filename}
                            </div>
                          )}
                          {(() => {
                            const has2d = Boolean(drw.archivePath?.trim());
                            const hasMeta =
                              has2d || revisions.length > 0 || isLatest;
                            if (!hasMeta) return null;
                            return (
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5 font-mono text-[10px] text-neutral-400">
                                {has2d && (
                                  <span>
                                    {t("drawings.pageCountShort", {
                                      count: drw.pageCount || 1,
                                    })}
                                  </span>
                                )}
                                {revisions.length > 1 && (
                                  <>
                                    {has2d && <span>·</span>}
                                    <span
                                      title={t("drawings.annotsetCount", {
                                        count: revisions.length,
                                      })}
                                      className="inline-flex items-center gap-0.5 text-neutral-400"
                                    >
                                      <Layers className="h-2.5 w-2.5 text-neutral-500" />
                                      {t("drawings.annotsetCount", {
                                        count: revisions.length,
                                      })}
                                    </span>
                                  </>
                                )}
                            {isLatest ? (
                              <span className="ml-0.5 inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-[1px] font-sans text-[9px] font-medium text-amber-300 ring-1 ring-amber-500/40">
                                <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                                {t("drawings.latest")}
                              </span>
                            ) : !isDraft ? (
                              <button
                                type="button"
                                title={t("drawings.markAsLatestTooltip")}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMarkLatest(drw.id);
                                }}
                                className="ml-0.5 inline-flex items-center gap-0.5 rounded-full bg-neutral-800 px-1.5 py-[1px] font-sans text-[9px] font-medium text-neutral-400 opacity-0 ring-1 ring-neutral-700 transition-opacity hover:bg-amber-500/15 hover:text-amber-300 hover:ring-amber-500/40 group-hover:opacity-100 focus:opacity-100"
                              >
                                <Star className="h-2.5 w-2.5" />
                                {t("drawings.setLatest")}
                              </button>
                            ) : null}
                              </div>
                            );
                          })()}
                        </div>

                        <div className="flex shrink-0 items-center pr-0.5 text-neutral-500 transition-colors group-hover:text-neutral-200">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-1 ml-5 border-l border-neutral-800 pl-2.5 pb-0.5">
                          <ul className="space-y-1">
                            <li>
                              <div
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  if (onViewDrawing) onViewDrawing(drw.id);
                                  else onSelectDrawing(drw.id, null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.target !== e.currentTarget) return;
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    if (onViewDrawing) onViewDrawing(drw.id);
                                    else onSelectDrawing(drw.id, null);
                                  }
                                }}
                                className={`group/rev flex cursor-pointer items-center justify-between gap-1.5 rounded border px-2 py-1.5 text-[11px] transition-colors ${
                                  isCurrent && isViewingDrawingOnly
                                    ? "border-blue-500/50 bg-neutral-800/80 text-neutral-100"
                                    : "border-neutral-800/70 bg-neutral-900/40 text-neutral-300 hover:border-neutral-700 hover:bg-neutral-800/50"
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <Eye className="h-3 w-3 shrink-0 text-blue-400" />
                                  <span className="truncate font-medium text-neutral-200">
                                    {t("drawings.viewDrawing")}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <span
                                    className={`inline-flex items-center rounded px-1.5 py-[0.5px] font-mono text-[9px] font-semibold ring-1 ${
                                      drw.archivePath?.trim()
                                        ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                                        : "bg-neutral-900/60 text-neutral-600 ring-neutral-800"
                                    }`}
                                  >
                                    2D
                                  </span>
                                  <span
                                    className={`inline-flex items-center rounded px-1.5 py-[0.5px] font-mono text-[9px] font-semibold ring-1 ${
                                      drw.model3d
                                        ? "bg-blue-500/15 text-blue-300 ring-blue-500/40"
                                        : "bg-neutral-900/60 text-neutral-600 ring-neutral-800"
                                    }`}
                                  >
                                    3D
                                  </span>
                                  <ChevronRight className="h-3 w-3 text-neutral-500 transition-transform group-hover/rev:translate-x-0.5 group-hover/rev:text-neutral-200" />
                                </div>
                              </div>
                            </li>
                            {revisions.map((rev) => {
                              const isRevLatest = rev.id === latestRevId;
                              const isRevActive =
                                isCurrent &&
                                !isViewingDrawingOnly &&
                                rev.id === activeAnnotsetId;
                              const isRevEditing =
                                editingRevision?.drawingId === drw.id &&
                                editingRevision.revisionId === rev.id;
                              const revCount =
                                dimCountByRevision.get(
                                  `${drw.id}::${rev.id}`,
                                ) ?? 0;
                              const revKey = `${drw.id}::${rev.id}`;

                              return (
                                <li key={rev.id}>
                                  <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => {
                                      if (isRevEditing) return;
                                      onSelectDrawing(drw.id, rev.id);
                                    }}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setContextMenu({
                                        kind: "revision",
                                        drawingId: drw.id,
                                        revisionId: rev.id,
                                        x: e.clientX,
                                        y: e.clientY,
                                      });
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.target !== e.currentTarget) return;
                                      if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        onSelectDrawing(drw.id, rev.id);
                                      }
                                    }}
                                    className={`group/rev flex cursor-pointer items-center justify-between gap-1.5 rounded border px-2 py-1.5 text-[11px] transition-colors ${
                                      isRevActive
                                        ? "border-emerald-500/50 bg-neutral-800/80 text-neutral-100"
                                        : "border-neutral-800/70 bg-neutral-900/40 text-neutral-300 hover:border-neutral-700 hover:bg-neutral-800/50"
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5">
                                        {isRevEditing ? (
                                          (() => {
                                            const isDuplicateRevName =
                                              hasAnnotsetNameCollision(
                                                revisions,
                                                draftRevisionName,
                                                rev.id,
                                              );
                                            return (
                                              <input
                                                ref={(el) => {
                                                  if (el) {
                                                    revInputRefs.current.set(
                                                      revKey,
                                                      el,
                                                    );
                                                  } else {
                                                    revInputRefs.current.delete(
                                                      revKey,
                                                    );
                                                  }
                                                }}
                                                type="text"
                                                aria-label={t(
                                                  "drawings.annotsetNameAria",
                                                )}
                                                aria-invalid={
                                                  isDuplicateRevName || undefined
                                                }
                                                title={
                                                  isDuplicateRevName
                                                    ? t(
                                                        "drawings.duplicateAnnotsetNameTooltip",
                                                      )
                                                    : undefined
                                                }
                                                value={draftRevisionName}
                                                onClick={(e) =>
                                                  e.stopPropagation()
                                                }
                                                onDoubleClick={(e) =>
                                                  e.stopPropagation()
                                                }
                                                onChange={(e) =>
                                                  setDraftRevisionName(
                                                    e.target.value,
                                                  )
                                                }
                                                onBlur={() =>
                                                  commitEditingRevision(
                                                    drw.id,
                                                    rev.id,
                                                  )
                                                }
                                                onKeyDown={(e) => {
                                                  if (e.nativeEvent.isComposing)
                                                    return;
                                                  if (e.key === "Enter") {
                                                    e.preventDefault();
                                                    if (isDuplicateRevName) {
                                                      onRenameAnnotationRevision(
                                                        drw.id,
                                                        rev.id,
                                                        draftRevisionName,
                                                      );
                                                      return;
                                                    }
                                                    commitEditingRevision(
                                                      drw.id,
                                                      rev.id,
                                                    );
                                                  } else if (
                                                    e.key === "Escape"
                                                  ) {
                                                    e.preventDefault();
                                                    cancelEditingRevision();
                                                  }
                                                }}
                                                className={`min-w-0 flex-1 rounded border bg-neutral-950 px-1 py-0.5 font-mono text-[11px] font-medium text-neutral-100 focus:outline-none ${
                                                  isDuplicateRevName
                                                    ? "border-rose-500/80 text-rose-200"
                                                    : "border-blue-500/70"
                                                }`}
                                              />
                                            );
                                          })()
                                        ) : (
                                          <span
                                            title={t(
                                              "drawings.renameAnnotsetTooltip",
                                            )}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              if (
                                                revClickTimerRef.current !== null
                                              ) {
                                                window.clearTimeout(
                                                  revClickTimerRef.current,
                                                );
                                                revClickTimerRef.current = null;
                                              }
                                              revClickTimerRef.current =
                                                window.setTimeout(() => {
                                                  revClickTimerRef.current =
                                                    null;
                                                  onSelectDrawing(
                                                    drw.id,
                                                    rev.id,
                                                  );
                                                }, 220);
                                            }}
                                            onDoubleClick={(e) => {
                                              e.stopPropagation();
                                              startEditingRevision(
                                                drw.id,
                                                rev.id,
                                                rev.name,
                                              );
                                            }}
                                            className="truncate font-medium text-neutral-200"
                                          >
                                            {rev.name}
                                          </span>
                                        )}
                                        {rev.locked && (
                                          <span
                                            title={t(
                                              "drawings.lockedAnnotsetTooltip",
                                            )}
                                            className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-[1px] font-sans text-[9px] font-medium text-amber-300 ring-1 ring-amber-500/40"
                                          >
                                            <Lock className="h-2.5 w-2.5" />
                                            {t("drawings.locked")}
                                          </span>
                                        )}
                                        {isRevLatest && (
                                          <span
                                            title={t(
                                              "drawings.selectedAnnotsetTooltip",
                                            )}
                                            className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-[1px] font-sans text-[9px] font-medium text-emerald-300 ring-1 ring-emerald-500/40"
                                          >
                                            <Check className="h-2.5 w-2.5" />
                                            {t("drawings.selected")}
                                          </span>
                                        )}
                                      </div>
                                      {(() => {
                                        const formattedTime =
                                          formatAnnotsetTimestamp(
                                            rev.updatedAt ?? rev.createdAt,
                                          );
                                        if (!formattedTime) return null;
                                        return (
                                          <div
                                            title={t(
                                              "drawings.lastModifiedTooltip",
                                              {
                                                timestamp:
                                                  rev.updatedAt ??
                                                  rev.createdAt ??
                                                  "",
                                              },
                                            )}
                                            className="mt-0.5 pl-3 font-mono text-[9px] text-neutral-500"
                                          >
                                            {formattedTime}
                                          </div>
                                        );
                                      })()}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1">
                                      <span className="font-mono text-[10px] text-neutral-400">
                                        {t(
                                          revCount === 1
                                            ? "drawings.dimCountSingular"
                                            : "drawings.dimCountPlural",
                                          { count: revCount },
                                        )}
                                      </span>
                                      <ChevronRight className="h-3 w-3 text-neutral-500 transition-transform group-hover/rev:translate-x-0.5 group-hover/rev:text-neutral-200" />
                                    </div>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>

                          <div className="mt-1.5 flex items-center gap-1.5">
                            {(() => {
                              const draftSidebarState = getDraftSidebarState(
                                drw,
                                canManageAnnotsets,
                              );
                              const annotsetTitle =
                                draftSidebarState.annotsetDisabledReason ===
                                "draft"
                                  ? t("drawings.draftAnnotsetDisabledTooltip")
                                  : draftSidebarState.annotsetDisabledReason ===
                                      "no_2d"
                                    ? t("drawings.require2dForAnnotset")
                                    : t("drawings.newAnnotsetTooltip");
                              const pasteTitle =
                                draftSidebarState.annotsetDisabledReason ===
                                "draft"
                                  ? t("drawings.draftAnnotsetDisabledTooltip")
                                  : draftSidebarState.annotsetDisabledReason ===
                                      "no_2d"
                                    ? t("drawings.require2dForAnnotset")
                                    : t("drawings.pasteAnnotsetTooltip", {
                                        name: copiedAnnotsetName ?? "",
                                      });
                              return (
                                <>
                                  <button
                                    type="button"
                                    disabled={
                                      !draftSidebarState.canCreateAnnotset
                                    }
                                    title={annotsetTitle}
                                    onClick={() =>
                                      onCreateBlankAnnotationRevision(drw.id)
                                    }
                                    className="flex flex-1 items-center justify-center gap-1 rounded border border-dashed border-neutral-800 bg-neutral-900/50 px-2 py-1 text-[10px] font-medium text-neutral-400 transition-colors hover:border-neutral-600 hover:bg-neutral-800/70 hover:text-neutral-100 disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    <Plus className="h-3 w-3" />
                                    {t("drawings.newAnnotset")}
                                  </button>
                                  {copiedAnnotsetName && (
                                    <button
                                      type="button"
                                      disabled={
                                        !draftSidebarState.canCreateAnnotset
                                      }
                                      title={pasteTitle}
                                      onClick={() =>
                                        onPasteAnnotationRevision(drw.id)
                                      }
                                      className="flex shrink-0 items-center justify-center gap-1 rounded border border-blue-500/40 bg-blue-500/10 px-2 py-1 text-[10px] font-medium text-blue-300 transition-colors hover:border-blue-400/60 hover:bg-blue-500/20 hover:text-blue-200 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                      <ClipboardPaste className="h-3 w-3" />
                                      {t("drawings.paste")}
                                    </button>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </div>
                      )}

                      {showDropAfter && (
                        <div className="pointer-events-none mt-1.5 h-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.8)]" />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {contextMenu &&
        (() => {
          const target = drawings.find((d) => d.id === contextMenu.drawingId);
          if (!target) return null;

          if (contextMenu.kind === "revision") {
            const revisions = target.annotsets ?? [];
            const rev = revisions.find((r) => r.id === contextMenu.revisionId);
            if (!rev) return null;
            const latestRevId = resolveLatestAnnotsetId(target);
            const isRevLatest = rev.id === latestRevId;
            const canLifecycle =
              canManageAnnotsets &&
              (canManageAnnotsetLifecycle ? canManageAnnotsetLifecycle(rev.id) : true);
            const canCollab = Boolean(
              !rev.locked && onCollaborateAnnotset && canCollaborateAnnotset?.(rev.id),
            );
            return (
              <FloatingMenu
                x={contextMenu.x}
                y={contextMenu.y}
                role="menu"
                aria-label={t("drawings.annotsetActionsAria")}
                onPointerDown={(e) => e.stopPropagation()}
                className="w-48 rounded-md border border-neutral-700 bg-neutral-900 py-1 text-xs shadow-2xl"
              >
                {canCollab && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setContextMenu(null);
                        onCollaborateAnnotset?.(target.id, rev.id, rev.name);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white"
                    >
                      <Users className="h-3.5 w-3.5 text-neutral-400" />
                      {t("collab.menuAction")}
                    </button>
                    <div className="my-1 border-t border-neutral-800" />
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setContextMenu(null);
                    onCopyAnnotationRevision(target.id, rev.id);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white"
                >
                  <Copy className="h-3.5 w-3.5 text-neutral-400" />
                  {t("drawings.copyAnnotset")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canManageAnnotsets}
                  onClick={() => {
                    setContextMenu(null);
                    onDuplicateAnnotationRevision(target.id, rev.id);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <CopyPlus className="h-3.5 w-3.5 text-neutral-400" />
                  {t("drawings.duplicateAnnotset")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canLifecycle}
                  onClick={() =>
                    startEditingRevision(target.id, rev.id, rev.name)
                  }
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Pencil className="h-3.5 w-3.5 text-neutral-400" />
                  {t("drawings.rename")}
                </button>
                {!rev.locked && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canLifecycle}
                    onClick={() => {
                      setContextMenu(null);
                      onLockAnnotationRevision(target.id, rev.id);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Lock className="h-3.5 w-3.5 text-amber-400" />
                    {t("drawings.lockAnnotset")}
                  </button>
                )}
                {!isRevLatest && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canLifecycle}
                    onClick={() => {
                      setContextMenu(null);
                      onMarkLatestAnnotationRevision(target.id, rev.id);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    {t("drawings.markAsSelected")}
                  </button>
                )}
                {revisions.length > 1 && (
                  <>
                    <div className="my-1 border-t border-neutral-800" />
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canLifecycle}
                      onClick={() => {
                        setContextMenu(null);
                        onDeleteAnnotationRevision(target.id, rev.id);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t("drawings.deleteAnnotset")}
                    </button>
                  </>
                )}
              </FloatingMenu>
            );
          }

          const isTargetDraft = isDraftDrawing(target);
          const isTargetLatest = !isTargetDraft && target.id === latestDrawingId;
          const canDrwLifecycle =
            canManageDrawings &&
            (canManageDrawingLifecycle ? canManageDrawingLifecycle(target.id) : true);
          const canMutate2d3d = canDrwLifecycle && isTargetDraft;
          const promoteCheck = isTargetDraft
            ? canOpenPromoteModal(target)
            : { ok: false as const, reason: "" };
          const targetDraftSidebarState = getDraftSidebarState(
            target,
            canManageAnnotsets,
          );
          return (
              <FloatingMenu
              x={contextMenu.x}
              y={contextMenu.y}
              role="menu"
              aria-label={t("drawings.drawingVersionActionsAria")}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-56 rounded-md border border-neutral-700 bg-neutral-900 py-1 text-xs shadow-2xl"
            >
              {isTargetDraft && onPromoteDraft && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canDrwLifecycle || !promoteCheck.ok}
                    title={promoteCheck.ok ? undefined : promoteCheck.reason}
                    onClick={() => {
                      setContextMenu(null);
                      onPromoteDraft(target.id);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium text-emerald-300 hover:bg-emerald-500/15 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {t("drawings.promoteToOfficial")}
                  </button>
                  <div className="my-1 border-t border-neutral-800" />
                </>
              )}
              {!isTargetDraft && onCloneToDraft && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canManageDrawings}
                    onClick={() => {
                      setContextMenu(null);
                      onCloneToDraft(target.id);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-amber-300 hover:bg-amber-500/15 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
                    {t("drawings.createDraftCopy")}
                  </button>
                  <div className="my-1 border-t border-neutral-800" />
                </>
              )}
              {copiedAnnotsetName && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!targetDraftSidebarState.canCreateAnnotset}
                    title={
                      targetDraftSidebarState.annotsetDisabledReason === "draft"
                        ? t("drawings.draftAnnotsetDisabledTooltip")
                        : targetDraftSidebarState.annotsetDisabledReason ===
                            "no_2d"
                          ? t("drawings.require2dForAnnotset")
                          : undefined
                    }
                    onClick={() => {
                      setContextMenu(null);
                      ensureDrawingExpanded(target.id);
                      onPasteAnnotationRevision(target.id);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-blue-300 hover:bg-blue-500/15 hover:text-blue-200 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {t("drawings.pasteNamedAnnotset", {
                        name: copiedAnnotsetName,
                      })}
                    </span>
                  </button>
                  <div className="my-1 border-t border-neutral-800" />
                </>
              )}
              <button
                type="button"
                role="menuitem"
                disabled={!canDrwLifecycle || !isTargetDraft}
                title={
                  !isTargetDraft
                    ? t("drawings.officialVersionImmutableTooltip")
                    : undefined
                }
                onClick={() => startEditingVersion(target)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Pencil className="h-3.5 w-3.5 text-neutral-400" />
                {t("drawings.editVersion")}
              </button>
              {!isTargetLatest && !isTargetDraft && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canDrwLifecycle}
                  onClick={() => {
                    setContextMenu(null);
                    onMarkLatest(target.id);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Star className="h-3.5 w-3.5 text-amber-400" />
                  {t("drawings.setAsLatest")}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                disabled={!targetDraftSidebarState.canCreateAnnotset}
                title={
                  targetDraftSidebarState.annotsetDisabledReason === "draft"
                    ? t("drawings.draftAnnotsetDisabledTooltip")
                    : targetDraftSidebarState.annotsetDisabledReason === "no_2d"
                      ? t("drawings.require2dForAnnotset")
                      : undefined
                }
                onClick={() => {
                  setContextMenu(null);
                  ensureDrawingExpanded(target.id);
                  onCreateBlankAnnotationRevision(target.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5 text-neutral-400" />
                {t("drawings.newAnnotset")}
              </button>
              {onAttachPdfToDrawing && (
                <>
                  <div className="my-1 border-t border-neutral-800" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canMutate2d3d}
                    title={
                      !isTargetDraft
                        ? t("drawings.official2d3dImmutableTooltip")
                        : undefined
                    }
                    onClick={() => {
                      setContextMenu(null);
                      onAttachPdfToDrawing(target.id);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <FileText className="h-3.5 w-3.5 text-emerald-400" />
                    {target.archivePath?.trim()
                      ? t("drawings.replace2dPdf")
                      : t("drawings.attach2dPdf")}
                  </button>
                  {Boolean(target.archivePath?.trim()) && onRemovePdfFromDrawing && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canMutate2d3d}
                      title={
                        !isTargetDraft
                          ? t("drawings.official2d3dImmutableTooltip")
                          : undefined
                      }
                      onClick={() => {
                        setContextMenu(null);
                        onRemovePdfFromDrawing(target.id);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t("drawings.remove2dDrawing")}
                    </button>
                  )}
                </>
              )}
              {onAttachModel3d && (
                <>
                  <div className="my-1 border-t border-neutral-800" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canMutate2d3d}
                    title={
                      !isTargetDraft
                        ? t("drawings.official2d3dImmutableTooltip")
                        : undefined
                    }
                    onClick={() => {
                      setContextMenu(null);
                      onAttachModel3d(target.id);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Box className="h-3.5 w-3.5 text-neutral-400" />
                    {target.model3d
                      ? t("drawings.replace3dModel")
                      : t("drawings.attach3dModel")}
                  </button>
                  {target.model3d && onRemoveModel3d && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canMutate2d3d}
                      title={
                        !isTargetDraft
                          ? t("drawings.official2d3dImmutableTooltip")
                          : undefined
                      }
                      onClick={() => {
                        setContextMenu(null);
                        onRemoveModel3d(target.id);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t("drawings.remove3dModel")}
                    </button>
                  )}
                </>
              )}
              <div className="my-1 border-t border-neutral-800" />
              <button
                type="button"
                role="menuitem"
                disabled={!canDrwLifecycle}
                onClick={() => {
                  setContextMenu(null);
                  onRemoveDrawing(target.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("drawings.deleteDrawing")}
              </button>
            </FloatingMenu>
          );
        })()}
    </div>
  );
});
