import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Box,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  CopyPlus,
  Eye,
  EyeOff,
  Focus,
  Layers,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import type {
  DrawingAnnotsetMode,
  Model3dAttachment,
  Model3dSavedView,
} from "../types/project";
import {
  collectAncestorNodeIds,
  collectDefaultCollapsedNodeIds,
  computeIsolatedHiddenNodeIdsMulti,
  expandNodeIdsWithDescendants,
  filterModelTreeNodeIds,
  updateMultiSelection,
} from "../lib/geometryState";
import type { ParsedModelNode } from "../lib/qmeshParser";
import { confirmAction } from "../lib/confirm";
import { useI18n } from "../contexts/I18nContext";
import { AnnotsetModeMenu } from "./AnnotsetModeMenu";
import { Button, EmptyState, FloatingMenu, IconButton, Input } from "./ui";

export interface GeometrySidebarProps {
  model3d: Model3dAttachment | null;
  nodes: ParsedModelNode[];
  selectedNodeIds: string[];
  hiddenNodeIds: string[];
  partColors?: Record<string, string>;
  embeddedViews?: Model3dSavedView[];
  allowedModes?: DrawingAnnotsetMode[];
  canEdit?: boolean;
  onSetPartColor?: (nodeIds: string[], hex: string) => void;
  onClearPartColor?: (nodeIds: string[]) => void;
  pageCount: number;
  griddedPageCount: number;
  annotationCount: number;
  openDiscussionCount: number;
  activeDrawingFilename?: string | null;
  onSelectMode: (mode: DrawingAnnotsetMode) => void;
  onBackToDrawings?: () => void;
  onSelectNodes: (nodeIds: string[]) => void;
  onFocusNode: (nodeId: string) => void;
  onChangeHiddenNodeIds: (nextHidden: string[]) => void;
  onSaveNewView: (name: string) => void;
  onApplySavedView: (view: Model3dSavedView) => void;
  onUpdateSavedView: (viewId: string) => void;
  onRenameSavedView: (viewId: string, name: string) => void;
  onDeleteSavedView: (viewId: string) => void;
  showAnnotsetViews?: boolean;
  annotsetName?: string | null;
  annotsetLocked?: boolean;
  annotsetViews?: Model3dSavedView[];
  canEditAnnotsetViews?: boolean;
  onSaveNewAnnotsetView?: (name: string) => void;
  onAddModelViewToAnnotset?: (view: Model3dSavedView) => void;
  onUpdateAnnotsetView?: (viewId: string) => void;
  onRenameAnnotsetView?: (viewId: string, name: string) => void;
  onDeleteAnnotsetView?: (viewId: string) => void;
}

export const GeometrySidebar = memo(function GeometrySidebar({
  model3d,
  nodes,
  selectedNodeIds,
  hiddenNodeIds,
  partColors,
  embeddedViews = [],
  allowedModes,
  canEdit = true,
  onSetPartColor,
  onClearPartColor,
  pageCount,
  griddedPageCount,
  annotationCount,
  openDiscussionCount,
  activeDrawingFilename,
  onSelectMode,
  onBackToDrawings,
  onSelectNodes,
  onFocusNode,
  onChangeHiddenNodeIds,
  onSaveNewView,
  onApplySavedView,
  onUpdateSavedView,
  onRenameSavedView,
  onDeleteSavedView,
  showAnnotsetViews = false,
  annotsetName = null,
  annotsetLocked = false,
  annotsetViews = [],
  canEditAnnotsetViews = false,
  onSaveNewAnnotsetView,
  onAddModelViewToAnnotset,
  onUpdateAnnotsetView,
  onRenameAnnotsetView,
  onDeleteAnnotsetView,
}: GeometrySidebarProps) {
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(
    () => new Set(collectDefaultCollapsedNodeIds(nodes)),
  );
  const nodeRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevNodesRef = useRef<readonly ParsedModelNode[]>(nodes);
  const [viewsExpanded, setViewsExpanded] = useState(true);
  const [editingViewId, setEditingViewId] = useState<string | null>(null);
  const [draftViewName, setDraftViewName] = useState("");
  const [annotsetViewsExpanded, setAnnotsetViewsExpanded] = useState(true);
  const [editingAnnotsetViewId, setEditingAnnotsetViewId] = useState<string | null>(null);
  const [draftAnnotsetViewName, setDraftAnnotsetViewName] = useState("");
  const [modelPickerAnchor, setModelPickerAnchor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [nodeContextMenu, setNodeContextMenu] = useState<{
    targetIds: string[];
    x: number;
    y: number;
  } | null>(null);

  const PART_COLOR_PRESETS = [
    "#b8bcc4",
    "#64748b",
    "#ef4444",
    "#f97316",
    "#eab308",
    "#22c55e",
    "#3b82f6",
    "#a855f7",
  ];

  // Default all assembly groups to collapsed when a new model loads (#406)
  useEffect(() => {
    if (prevNodesRef.current !== nodes) {
      prevNodesRef.current = nodes;
      setCollapsedIds(new Set(collectDefaultCollapsedNodeIds(nodes)));
    }
  }, [nodes]);

  // Auto-expand ancestors and scroll to the selected node when picked in 3D or tree (#406)
  useEffect(() => {
    if (!Array.isArray(selectedNodeIds) || selectedNodeIds.length === 0) return;
    const ancestors = collectAncestorNodeIds(nodes, selectedNodeIds);
    if (ancestors.length > 0) {
      setCollapsedIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const id of ancestors) {
          if (next.delete(id)) changed = true;
        }
        return changed ? next : prev;
      });
    }
    const primaryId = selectedNodeIds[selectedNodeIds.length - 1];
    const raf = window.requestAnimationFrame(() => {
      nodeRowRefs.current
        .get(primaryId)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selectedNodeIds, nodes]);

  useEffect(() => {
    if (!nodeContextMenu) return;
    const close = () => setNodeContextMenu(null);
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
  }, [nodeContextMenu]);

  useEffect(() => {
    if (!modelPickerAnchor) return;
    const close = () => setModelPickerAnchor(null);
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
  }, [modelPickerAnchor]);

  const hiddenSet = useMemo(() => new Set(hiddenNodeIds), [hiddenNodeIds]);
  const safeSelectedNodeIds = useMemo(
    () => (Array.isArray(selectedNodeIds) ? selectedNodeIds : []),
    [selectedNodeIds],
  );
  const selectedSet = useMemo(
    () => new Set(safeSelectedNodeIds),
    [safeSelectedNodeIds],
  );
  const filterMatchIds = useMemo(
    () => filterModelTreeNodeIds(nodes, searchQuery),
    [nodes, searchQuery],
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, ParsedModelNode[]>();
    for (const node of nodes) {
      if (filterMatchIds && !filterMatchIds.has(node.id)) continue;
      const key = node.parentId ?? null;
      const list = map.get(key) ?? [];
      list.push(node);
      map.set(key, list);
    }
    return map;
  }, [nodes, filterMatchIds]);

  const toggleExpand = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const toggleTargetsVisibility = (targetIds: readonly string[]) => {
    const expanded = expandNodeIdsWithDescendants(nodes, targetIds);
    const shouldShow = targetIds.every((id) => hiddenSet.has(id));
    const next = new Set(hiddenSet);
    for (const id of expanded) {
      if (shouldShow) next.delete(id);
      else next.add(id);
    }
    onChangeHiddenNodeIds(Array.from(next));
  };

  const handleCollapseAll = () => {
    setCollapsedIds(new Set(collectDefaultCollapsedNodeIds(nodes)));
  };

  const handleIsolateTargets = (targetIds: readonly string[]) => {
    if (targetIds.length === 0) return;
    onChangeHiddenNodeIds(computeIsolatedHiddenNodeIdsMulti(nodes, targetIds));
  };

  const handleIsolateSelected = () => {
    handleIsolateTargets(safeSelectedNodeIds);
  };

  const savedViews = model3d?.savedViews ?? [];

  const handleCreateView = () => {
    const nextIndex = savedViews.length + 1;
    onSaveNewView(t("geometry.defaultViewName", { index: nextIndex }));
  };

  const commitRenameView = (viewId: string) => {
    const trimmed = draftViewName.trim();
    if (trimmed) {
      onRenameSavedView(viewId, trimmed);
    }
    setEditingViewId(null);
  };

  const handleCreateAnnotsetView = () => {
    if (!onSaveNewAnnotsetView) return;
    const nextIndex = annotsetViews.length + 1;
    onSaveNewAnnotsetView(t("geometry.defaultViewName", { index: nextIndex }));
  };

  const commitRenameAnnotsetView = (viewId: string) => {
    const trimmed = draftAnnotsetViewName.trim();
    if (trimmed && onRenameAnnotsetView) {
      onRenameAnnotsetView(viewId, trimmed);
    }
    setEditingAnnotsetViewId(null);
  };

  const renderNode = (node: ParsedModelNode, depth: number) => {
    const children = childrenByParent.get(node.id) ?? [];
    const hasChildren = children.length > 0;
    const isCollapsed = collapsedIds.has(node.id) && !searchQuery.trim();
    const isSelected = selectedSet.has(node.id);
    const isHidden = hiddenSet.has(node.id);

    return (
      <div key={node.id}>
        <div
          ref={(el) => {
            if (el) nodeRowRefs.current.set(node.id, el);
            else nodeRowRefs.current.delete(node.id);
          }}
          onClick={(e) =>
            onSelectNodes(
              updateMultiSelection(
                safeSelectedNodeIds,
                node.id,
                e.metaKey || e.ctrlKey,
              ),
            )
          }
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            let targetIds = safeSelectedNodeIds;
            if (!selectedSet.has(node.id)) {
              targetIds = [node.id];
              onSelectNodes(targetIds);
            }
            setNodeContextMenu({
              targetIds,
              x: e.clientX,
              y: e.clientY,
            });
          }}
          onDoubleClick={() => onFocusNode(node.id)}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`group flex items-center justify-between gap-1 rounded px-1.5 py-1 text-xs transition-colors ${
            isSelected
              ? "bg-blue-500/15 text-blue-300"
              : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          } ${isHidden ? "opacity-50" : ""}`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1">
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(node.id);
                }}
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-ink-muted hover:text-ink-primary"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            ) : (
              <span className="h-4 w-4 shrink-0" />
            )}
            {node.isAssembly ? (
              <Layers
                className={`h-3.5 w-3.5 shrink-0 ${
                  isSelected ? "text-blue-400" : "text-ink-muted"
                }`}
              />
            ) : (
              <Box
                className={`h-3.5 w-3.5 shrink-0 ${
                  isSelected ? "text-blue-400" : "text-ink-muted"
                }`}
              />
            )}
            <span className="truncate" title={node.name}>
              {node.name}
            </span>
          </div>

          {(partColors?.[node.id] || isHidden) && (
            <div className="pointer-events-none flex shrink-0 items-center gap-1 pr-0.5">
              {partColors?.[node.id] && (
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-sm border border-border-control"
                  style={{ backgroundColor: partColors[node.id] }}
                />
              )}
              {isHidden && (
                <EyeOff
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-ink-subtle"
                />
              )}
            </div>
          )}
        </div>

        {hasChildren &&
          !isCollapsed &&
          children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  const rootNodes = childrenByParent.get(null) ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface-chrome">
      {onBackToDrawings && (
        <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-canvas/70 px-2.5 py-1.5">
          <button
            type="button"
            onClick={onBackToDrawings}
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            {t("dimensions.backToDrawings")}
          </button>
          {activeDrawingFilename && (
            <span
              title={activeDrawingFilename}
              className="truncate font-mono text-[10px] text-ink-muted"
            >
              {activeDrawingFilename}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2.5">
        <div className="flex items-center gap-2">
          <AnnotsetModeMenu
            activeMode="geometry"
            onSelectMode={onSelectMode}
            allowedModes={allowedModes}
            hasModel3d={Boolean(model3d)}
            pageCount={pageCount}
            griddedPageCount={griddedPageCount}
            annotationCount={annotationCount}
            openDiscussionCount={openDiscussionCount}
          />
          {nodes.length > 0 && (
            <span className="rounded-full bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-ink-muted">
              {nodes.filter((n) => !n.isAssembly).length}
            </span>
          )}
        </div>
        {model3d && (
          <span
            title={model3d.filename}
            className="max-w-[90px] truncate font-mono text-[10px] uppercase text-ink-subtle"
          >
            {model3d.format}
          </span>
        )}
      </div>

      {!model3d ? (
        <div className="flex flex-1 items-center justify-center p-4">
          <EmptyState
            size="sm"
            icon={<Box className="h-4 w-4" />}
            title={t("geometry.noModelSidebarTitle")}
            description={t("geometry.noModelSidebarHint")}
          />
        </div>
      ) : (
        <>
          {/* Model Tree */}
          <div className="flex items-center gap-1.5 border-b border-border-subtle px-2.5 py-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("geometry.searchPartsPlaceholder")}
                className="h-7 pl-7 text-xs"
              />
            </div>
            <IconButton
              size="sm"
              aria-label={t("geometry.collapseAll")}
              title={t("geometry.collapseAll")}
              onClick={handleCollapseAll}
            >
              <ChevronsDownUp className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              size="sm"
              aria-label={t("geometry.isolateSelected")}
              title={t("geometry.isolateSelected")}
              disabled={safeSelectedNodeIds.length === 0}
              onClick={handleIsolateSelected}
            >
              <Focus className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              size="sm"
              aria-label={t("geometry.showAllParts")}
              title={t("geometry.showAllParts")}
              disabled={hiddenNodeIds.length === 0}
              onClick={() => onChangeHiddenNodeIds([])}
            >
              <Eye className="h-3.5 w-3.5" />
            </IconButton>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
            {rootNodes.length === 0 ? (
              <div className="px-2 py-4 text-center text-xs text-ink-muted">
                {t("geometry.noMatchingParts")}
              </div>
            ) : (
              rootNodes.map((n) => renderNode(n, 0))
            )}
          </div>

          {/* Model Views */}
          <div className="border-t border-border-subtle bg-surface-canvas/50">
            <div className="flex items-center justify-between px-2.5 py-1.5">
              <button
                type="button"
                onClick={() => setViewsExpanded((v) => !v)}
                className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-secondary hover:text-ink-primary"
              >
                {viewsExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-ink-muted" />
                )}
                <Bookmark className="h-3 w-3 text-ink-muted" />
                <span>{t("geometry.modelViewsTitle")}</span>
                <span className="rounded-full bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                  {savedViews.length + embeddedViews.length}
                </span>
              </button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!canEdit}
                onClick={handleCreateView}
                className="h-6 px-1.5 text-[11px]"
              >
                <Plus className="h-3 w-3" />
                {t("geometry.saveView")}
              </Button>
            </div>

            {viewsExpanded && (
              <div className="max-h-48 overflow-y-auto px-2 pb-2">
                {savedViews.length === 0 && embeddedViews.length === 0 ? (
                  <div className="rounded border border-dashed border-border-subtle px-2 py-2.5 text-center text-[11px] text-ink-muted">
                    {t("geometry.noSavedViews")}
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {embeddedViews.map((view) => (
                      <div
                        key={view.id}
                        onClick={() => onApplySavedView(view)}
                        className="group flex cursor-pointer items-center justify-between gap-1 rounded border border-border-subtle bg-surface-chrome px-2 py-1.5 text-xs text-ink-secondary hover:border-border-control hover:bg-surface-raised hover:text-ink-primary"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <Camera className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                          <span className="truncate font-medium">
                            {view.name}
                          </span>
                        </div>
                        <span className="shrink-0 rounded bg-cyan-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide text-cyan-300 ring-1 ring-cyan-500/40">
                          {t("geometry.stepViewBadge")}
                        </span>
                      </div>
                    ))}
                    {savedViews.map((view) => {
                      const isEditing = editingViewId === view.id;
                      return (
                        <div
                          key={view.id}
                          onClick={() => {
                            if (!isEditing) onApplySavedView(view);
                          }}
                          className="group flex cursor-pointer items-center justify-between gap-1 rounded border border-border-subtle bg-surface-chrome px-2 py-1.5 text-xs text-ink-secondary hover:border-border-control hover:bg-surface-raised hover:text-ink-primary"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <Camera className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                            {isEditing ? (
                              <input
                                type="text"
                                autoFocus
                                value={draftViewName}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setDraftViewName(e.target.value)}
                                onBlur={() => commitRenameView(view.id)}
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing) return;
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    commitRenameView(view.id);
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    setEditingViewId(null);
                                  }
                                }}
                                className="min-w-0 flex-1 rounded border border-blue-500/70 bg-surface-canvas px-1 py-0.5 text-xs text-ink-primary focus:outline-none"
                              />
                            ) : (
                              <span className="truncate font-medium">
                                {view.name}
                              </span>
                            )}
                          </div>
                          {!isEditing && canEdit && (
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                              <IconButton
                                size="sm"
                                aria-label={t("geometry.updateView")}
                                title={t("geometry.updateView")}
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  const ok = await confirmAction(
                                    t("geometry.updateViewConfirm", {
                                      name: view.name,
                                    }),
                                    {
                                      title: t("geometry.updateViewTitle"),
                                      kind: "warning",
                                    },
                                  );
                                  if (ok) onUpdateSavedView(view.id);
                                }}
                              >
                                <RefreshCw className="h-3 w-3" />
                              </IconButton>
                              <IconButton
                                size="sm"
                                aria-label={t("geometry.renameView")}
                                title={t("geometry.renameView")}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingViewId(view.id);
                                  setDraftViewName(view.name);
                                }}
                              >
                                <Pencil className="h-3 w-3" />
                              </IconButton>
                              <IconButton
                                size="sm"
                                aria-label={t("geometry.deleteView")}
                                title={t("geometry.deleteView")}
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  const ok = await confirmAction(
                                    t("geometry.deleteViewConfirm", {
                                      name: view.name,
                                    }),
                                    {
                                      title: t("geometry.deleteViewTitle"),
                                      kind: "warning",
                                    },
                                  );
                                  if (ok) onDeleteSavedView(view.id);
                                }}
                              >
                                <Trash2 className="h-3 w-3 text-rose-400" />
                              </IconButton>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Annotset-Managed Views */}
          {showAnnotsetViews && (
            <div className="border-t border-border-subtle bg-surface-canvas/50">
              <div className="flex items-center justify-between gap-1 px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={() => setAnnotsetViewsExpanded((v) => !v)}
                  className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-secondary hover:text-ink-primary"
                >
                  {annotsetViewsExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                  )}
                  <Layers className="h-3 w-3 shrink-0 text-blue-400" />
                  <span className="truncate" title={annotsetName ?? undefined}>
                    {t("geometry.annotsetViewsTitle")}
                  </span>
                  <span className="rounded-full bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                    {annotsetViews.length}
                  </span>
                  {annotsetLocked && (
                    <span
                      title={t("geometry.annotsetViewsLockedHint")}
                      className="inline-flex items-center text-amber-400"
                    >
                      <Lock className="h-3 w-3" />
                    </span>
                  )}
                </button>
                {canEditAnnotsetViews && !annotsetLocked && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    {onAddModelViewToAnnotset && (
                      <IconButton
                        size="sm"
                        disabled={savedViews.length === 0}
                        aria-label={t("geometry.addFromModelViews")}
                        title={t("geometry.addFromModelViews")}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (modelPickerAnchor) {
                            setModelPickerAnchor(null);
                            return;
                          }
                          const rect = e.currentTarget.getBoundingClientRect();
                          setModelPickerAnchor({
                            x: rect.left,
                            y: rect.bottom + 4,
                          });
                        }}
                      >
                        <CopyPlus className="h-3 w-3" />
                      </IconButton>
                    )}
                    {onSaveNewAnnotsetView && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={handleCreateAnnotsetView}
                        className="h-6 px-1.5 text-[11px]"
                      >
                        <Plus className="h-3 w-3" />
                        {t("geometry.saveView")}
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {annotsetViewsExpanded && (
                <div className="max-h-48 overflow-y-auto px-2 pb-2">
                  {annotsetViews.length === 0 ? (
                    <div className="rounded border border-dashed border-border-subtle px-2 py-2.5 text-center text-[11px] text-ink-muted">
                      {t("geometry.noAnnotsetViews")}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {annotsetViews.map((view) => {
                        const isEditing = editingAnnotsetViewId === view.id;
                        const canMutateItem =
                          canEditAnnotsetViews && !annotsetLocked;
                        return (
                          <div
                            key={view.id}
                            onClick={() => {
                              if (!isEditing) onApplySavedView(view);
                            }}
                            className="group flex cursor-pointer items-center justify-between gap-1 rounded border border-border-subtle bg-surface-chrome px-2 py-1.5 text-xs text-ink-secondary hover:border-border-control hover:bg-surface-raised hover:text-ink-primary"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                              <Camera className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                              {isEditing ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={draftAnnotsetViewName}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    setDraftAnnotsetViewName(e.target.value)
                                  }
                                  onBlur={() => commitRenameAnnotsetView(view.id)}
                                  onKeyDown={(e) => {
                                    if (e.nativeEvent.isComposing) return;
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      commitRenameAnnotsetView(view.id);
                                    } else if (e.key === "Escape") {
                                      e.preventDefault();
                                      setEditingAnnotsetViewId(null);
                                    }
                                  }}
                                  className="min-w-0 flex-1 rounded border border-blue-500/70 bg-surface-canvas px-1 py-0.5 text-xs text-ink-primary focus:outline-none"
                                />
                              ) : (
                                <span className="truncate font-medium">
                                  {view.name}
                                </span>
                              )}
                            </div>
                            {!isEditing && canMutateItem && (
                              <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                                {onUpdateAnnotsetView && (
                                  <IconButton
                                    size="sm"
                                    aria-label={t("geometry.updateView")}
                                    title={t("geometry.updateView")}
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      const ok = await confirmAction(
                                        t("geometry.updateViewConfirm", {
                                          name: view.name,
                                        }),
                                        {
                                          title: t("geometry.updateViewTitle"),
                                          kind: "warning",
                                        },
                                      );
                                      if (ok) onUpdateAnnotsetView(view.id);
                                    }}
                                  >
                                    <RefreshCw className="h-3 w-3" />
                                  </IconButton>
                                )}
                                {onRenameAnnotsetView && (
                                  <IconButton
                                    size="sm"
                                    aria-label={t("geometry.renameView")}
                                    title={t("geometry.renameView")}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingAnnotsetViewId(view.id);
                                      setDraftAnnotsetViewName(view.name);
                                    }}
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </IconButton>
                                )}
                                {onDeleteAnnotsetView && (
                                  <IconButton
                                    size="sm"
                                    aria-label={t("geometry.deleteView")}
                                    title={t("geometry.deleteView")}
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      const ok = await confirmAction(
                                        t("geometry.deleteViewConfirm", {
                                          name: view.name,
                                        }),
                                        {
                                          title: t("geometry.deleteViewTitle"),
                                          kind: "warning",
                                        },
                                      );
                                      if (ok) onDeleteAnnotsetView(view.id);
                                    }}
                                  >
                                    <Trash2 className="h-3 w-3 text-rose-400" />
                                  </IconButton>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {nodeContextMenu && (() => {
            const targetIds = nodeContextMenu.targetIds;
            const expandedIds = expandNodeIdsWithDescendants(nodes, targetIds);
            const meshTargetIds = expandedIds.filter(
              (id) => (nodeById.get(id)?.meshIndex ?? -1) >= 0,
            );
            const allHidden = targetIds.every((id) => hiddenSet.has(id));
            const hasColorOverride = meshTargetIds.some((id) =>
              Boolean(partColors?.[id]),
            );
            const firstColor =
              meshTargetIds.map((id) => partColors?.[id]).find(Boolean) ??
              "#b8bcc4";
            return (
              <FloatingMenu
                x={nodeContextMenu.x}
                y={nodeContextMenu.y}
                role="menu"
                aria-label={t("geometry.setPartColor")}
                onPointerDown={(e) => e.stopPropagation()}
                className="w-52 rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    toggleTargetsVisibility(targetIds);
                    setNodeContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                >
                  {allHidden ? (
                    <Eye className="h-3.5 w-3.5 text-ink-muted" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-ink-muted" />
                  )}
                  <span>
                    {allHidden ? t("geometry.showNode") : t("geometry.hideNode")}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleIsolateTargets(targetIds);
                    setNodeContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                >
                  <Focus className="h-3.5 w-3.5 text-ink-muted" />
                  <span>{t("geometry.isolateNode")}</span>
                </button>

                {canEdit && onSetPartColor && meshTargetIds.length > 0 && (
                  <div className="mt-1 border-t border-border-subtle px-3 py-2">
                    <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                      {t("geometry.setPartColor")}
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {PART_COLOR_PRESETS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={hex}
                          onClick={() => {
                            onSetPartColor(meshTargetIds, hex);
                            setNodeContextMenu(null);
                          }}
                          className={`h-5 w-full rounded border transition-transform hover:scale-105 ${
                            firstColor === hex && hasColorOverride
                              ? "border-blue-400 ring-1 ring-blue-400"
                              : "border-border-control"
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label={t("geometry.setPartColor")}
                        value={firstColor}
                        onChange={(e) => {
                          onSetPartColor(meshTargetIds, e.target.value);
                        }}
                        className="h-6 w-8 cursor-pointer rounded border border-border-control bg-transparent p-0"
                      />
                      {hasColorOverride && onClearPartColor && (
                        <Button
                          size="xs"
                          variant="secondary"
                          onClick={() => {
                            onClearPartColor(meshTargetIds);
                            setNodeContextMenu(null);
                          }}
                          className="flex-1"
                        >
                          {t("geometry.clearPartColor")}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </FloatingMenu>
            );
          })()}

          {modelPickerAnchor && onAddModelViewToAnnotset && (
            <FloatingMenu
              x={modelPickerAnchor.x}
              y={modelPickerAnchor.y}
              role="menu"
              aria-label={t("geometry.addFromModelViews")}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-52 rounded-md border border-neutral-700 bg-neutral-900 py-1 text-xs shadow-2xl"
            >
              {savedViews.map((mv) => (
                <button
                  key={mv.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setModelPickerAnchor(null);
                    onAddModelViewToAnnotset(mv);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white"
                >
                  <Camera className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                  <span className="truncate">{mv.name}</span>
                </button>
              ))}
            </FloatingMenu>
          )}
        </>
      )}
    </div>
  );
});
