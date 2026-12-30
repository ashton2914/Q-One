import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Copy,
  CopyPlus,
  Crosshair,
  Eye,
  FileText,
  ListPlus,
  Lock,
  Plus,
  Redo2,
  Search,
  Table2,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  ANNOTATION_KIND_OPTIONS,
  getAnnotationKind,
  getGdtSymbolGlyph,
  getMaterialConditionGlyph,
} from "../lib/annotations";
import {
  applyTableCellEdits,
  formatMarkerPosition,
  getColumnsForKind,
  type AnnotationTableContext,
  type ApplyEditsResult,
  type CellEdit,
  type DuplicateIdConflict,
} from "../lib/annotationTable";
import { formatTolerance, getAnnotationPage } from "../lib/dimensions";
import { formatMarkerLocation } from "../lib/drawingGrid";
import { resolveLinkedPointDisplayTokens } from "../lib/pointGroups";
import type { AnnotationsRestoreState } from "../lib/workspaceTabs";
import type {
  AnnotationKind,
  Dimension,
  DrawingEntry,
  PageGridConfig,
  PointGroup,
} from "../types/project";
import { useI18n } from "../contexts/I18nContext";
import type { DrawingSwitchOption } from "./PdfViewer";
import { SpreadsheetGrid } from "./SpreadsheetGrid";
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Input,
  Modal,
  ToolbarGroup,
} from "./ui";

export interface AnnotationsWorkspaceProps {
  isActive?: boolean;
  readOnly?: boolean;
  onDuplicateToEdit?: () => void;
  activeDrawing: DrawingEntry | null;
  drawingOptions: DrawingSwitchOption[];
  dimensions: Dimension[];
  pointGroups: PointGroup[];
  pageGrids?: PageGridConfig[];
  onSwitchDrawing: (drawingId: string) => void;
  onGoToProject: () => void;
  onReplaceDrawingDimensions: (
    nextDimensions: Dimension[],
    nextPointGroups?: PointGroup[],
  ) => void;
  onAddAnnotationRow: (kind: AnnotationKind) => void;
  onInsertAnnotationRows: (
    kind: AnnotationKind,
    anchorId: string,
    position: "above" | "below",
    count: number,
  ) => void;
  onDuplicateRows: (ids: string[]) => void;
  onDeleteRows: (ids: string[]) => void;
  onLocateOnDrawing: (dimensionId: string) => void;
  locateDimensionRequest?: { id: string; key: number } | null;
  onNotify: (kind: "info" | "error", text: string) => void;
  restoreState?: AnnotationsRestoreState | null;
  onStateChange?: (state: AnnotationsWorkspaceSnapshot) => void;
  onClose?: () => void;
}

export interface AnnotationsWorkspaceSnapshot {
  mode: "view" | "edit";
  category: string;
  scrollTop: number;
  searchQuery: string;
  editScrollLeft: number;
  editScrollTop: number;
  colWidths: Record<string, number>;
}

type CategoryTab = "all" | AnnotationKind;
type DisplayMode = "view" | "edit";

const VALID_CATEGORY_TABS = new Set<string>([
  "all",
  "linear",
  "gdt",
  "requirement",
  "note",
  "point",
  "datum",
]);

function isValidCategoryTab(value?: string): value is CategoryTab {
  return Boolean(value && VALID_CATEGORY_TABS.has(value));
}

const MAX_UNDO_STACK = 40;

function formatLinearSpec(dim: Dimension): {
  nominal: string;
  tol: string;
  unit: string;
} {
  return {
    nominal: dim.nominal.trim() || "—",
    tol: formatTolerance(dim.upperTol, dim.lowerTol),
    unit: dim.unit,
  };
}

function matchesSearch(
  dim: Dimension,
  query: string,
  groupNameByPointId: ReadonlyMap<string, string>,
): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  if (dim.name.toLowerCase().includes(q)) return true;
  if ((dim.dimensionType ?? "").toLowerCase().includes(q)) return true;
  if (dim.nominal.toLowerCase().includes(q)) return true;
  if (dim.notes.toLowerCase().includes(q)) return true;
  if (dim.upperTol.toLowerCase().includes(q)) return true;
  if (dim.lowerTol.toLowerCase().includes(q)) return true;
  if (dim.gdt) {
    if (dim.gdt.symbol.toLowerCase().includes(q)) return true;
    if (dim.gdt.tolerance.toLowerCase().includes(q)) return true;
    if (dim.gdt.datums.some((d) => d.datum.toLowerCase().includes(q))) {
      return true;
    }
  }
  if (dim.point) {
    if (dim.point.x.toLowerCase().includes(q)) return true;
    if (dim.point.y.toLowerCase().includes(q)) return true;
    if (dim.point.z.toLowerCase().includes(q)) return true;
    if (dim.point.datums.some((d) => d.toLowerCase().includes(q))) return true;
  }
  const groupName = groupNameByPointId.get(dim.id);
  if (groupName && groupName.toLowerCase().includes(q)) return true;
  return false;
}

export const AnnotationsWorkspace = memo(function AnnotationsWorkspace({
  isActive = true,
  readOnly = false,
  onDuplicateToEdit,
  activeDrawing,
  drawingOptions,
  dimensions,
  pointGroups,
  pageGrids,
  onSwitchDrawing: _onSwitchDrawing,
  onGoToProject,
  onReplaceDrawingDimensions,
  onAddAnnotationRow,
  onInsertAnnotationRows,
  onDuplicateRows,
  onDeleteRows,
  onLocateOnDrawing,
  locateDimensionRequest,
  onNotify,
  restoreState,
  onStateChange,
  onClose,
}: AnnotationsWorkspaceProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<DisplayMode>(() =>
    restoreState?.mode === "edit" && !readOnly ? "edit" : "view",
  );

  useEffect(() => {
    if (readOnly && mode === "edit") {
      setMode("view");
    }
  }, [readOnly, mode]);

  const getKindLabel = useCallback(
    (kind: AnnotationKind): string => {
      switch (kind) {
        case "linear":
          return t("annotations.kindLinear");
        case "gdt":
          return "GD&T";
        case "requirement":
          return t("annotations.kindRequirement");
        case "note":
          return t("annotations.kindNote");
        case "point":
          return t("annotations.kindPoint");
        case "datum":
          return t("annotations.kindDatum");
      }
    },
    [t],
  );
  const [activeTab, setActiveTab] = useState<CategoryTab>(() =>
    isValidCategoryTab(restoreState?.category) ? restoreState.category : "all",
  );
  const appliedRestoreKeyRef = useRef<number>(restoreState?.key ?? 0);
  const [gridRestoreKey, setGridRestoreKey] = useState<number>(
    restoreState?.key ?? 0,
  );
  const [searchQuery, setSearchQuery] = useState<string>(
    () => restoreState?.searchQuery ?? "",
  );
  const [selectionSummary, setSelectionSummary] = useState<{
    selectedRowIds: string[];
    rowCount: number;
    colCount: number;
  }>({ selectedRowIds: [], rowCount: 0, colCount: 0 });

  const viewScrollRef = useRef<HTMLDivElement>(null);
  const savedViewScrollTopRef = useRef<number>(
    Math.max(0, restoreState?.scrollTop ?? 0),
  );
  const savedEditScrollRef = useRef<{ left: number; top: number }>({
    left: Math.max(0, restoreState?.editScrollLeft ?? 0),
    top: Math.max(0, restoreState?.editScrollTop ?? 0),
  });
  const savedColWidthsRef = useRef<Record<string, number>>(
    restoreState?.colWidths ? { ...restoreState.colWidths } : {},
  );

  const emitStateChange = useCallback(
    (overrides?: Partial<AnnotationsWorkspaceSnapshot>) => {
      onStateChange?.({
        mode: overrides?.mode ?? mode,
        category: overrides?.category ?? activeTab,
        scrollTop: overrides?.scrollTop ?? savedViewScrollTopRef.current,
        searchQuery: overrides?.searchQuery ?? searchQuery,
        editScrollLeft:
          overrides?.editScrollLeft ?? savedEditScrollRef.current.left,
        editScrollTop:
          overrides?.editScrollTop ?? savedEditScrollRef.current.top,
        colWidths: overrides?.colWidths ?? savedColWidthsRef.current,
      });
    },
    [mode, activeTab, searchQuery, onStateChange],
  );

  useLayoutEffect(() => {
    if (!isActive || mode !== "view") return;
    const el = viewScrollRef.current;
    if (!el) return;
    el.scrollTop = savedViewScrollTopRef.current;
  }, [isActive, mode]);

  useEffect(() => {
    if (!restoreState || restoreState.key === appliedRestoreKeyRef.current) {
      return;
    }
    appliedRestoreKeyRef.current = restoreState.key;
    if (restoreState.mode === "view" || restoreState.mode === "edit") {
      setMode(restoreState.mode === "edit" && readOnly ? "view" : restoreState.mode);
    }
    if (isValidCategoryTab(restoreState.category)) {
      setActiveTab(restoreState.category);
    }
    if (typeof restoreState.searchQuery === "string") {
      setSearchQuery(restoreState.searchQuery);
    }
    if (typeof restoreState.scrollTop === "number") {
      savedViewScrollTopRef.current = Math.max(0, restoreState.scrollTop);
      const el = viewScrollRef.current;
      if (el) {
        el.scrollTop = savedViewScrollTopRef.current;
      }
    }
    savedEditScrollRef.current = {
      left: Math.max(0, restoreState.editScrollLeft ?? 0),
      top: Math.max(0, restoreState.editScrollTop ?? 0),
    };
    savedColWidthsRef.current = restoreState.colWidths
      ? { ...restoreState.colWidths }
      : {};
    setGridRestoreKey(restoreState.key);
  }, [restoreState, readOnly]);

  useEffect(() => {
    emitStateChange();
  }, [emitStateChange]);

  const [highlightedDimId, setHighlightedDimId] = useState<string | null>(null);
  const lastLocateKeyRef = useRef<number | null>(null);

  useEffect(() => {
    if (!locateDimensionRequest) return;
    if (lastLocateKeyRef.current === locateDimensionRequest.key) return;
    lastLocateKeyRef.current = locateDimensionRequest.key;

    setMode("view");
    setActiveTab("all");
    setHighlightedDimId(locateDimensionRequest.id);

    const timer = window.setTimeout(() => {
      setHighlightedDimId((prev) =>
        prev === locateDimensionRequest.id ? null : prev,
      );
    }, 3000);

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const container = viewScrollRef.current;
        if (!container) return;
        const rows = container.querySelectorAll<HTMLElement>(
          "[data-annot-dim-id]",
        );
        for (const row of rows) {
          if (row.dataset.annotDimId === locateDimensionRequest.id) {
            row.scrollIntoView({ block: "center" });
            break;
          }
        }
      });
    });

    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [locateDimensionRequest]);

  // Undo / Redo snapshot stacks scoped to the active drawing
  const [undoStack, setUndoStack] = useState<
    Array<{ dimensions: Dimension[]; pointGroups: PointGroup[] }>
  >([]);
  const [redoStack, setRedoStack] = useState<
    Array<{ dimensions: Dimension[]; pointGroups: PointGroup[] }>
  >([]);

  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
  }, [activeDrawing?.id]);

  const groupNameByPointId = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of pointGroups) {
      for (const pid of g.pointIds) {
        map.set(pid, g.name);
      }
    }
    return map;
  }, [pointGroups]);

  const dimById = useMemo(
    () => new Map(dimensions.map((d) => [d.id, d])),
    [dimensions],
  );

  const groupedByKind = useMemo(() => {
    const map = new Map<AnnotationKind, Dimension[]>();
    for (const opt of ANNOTATION_KIND_OPTIONS) {
      map.set(opt.value, []);
    }
    const trimmed = searchQuery.trim();
    for (const dim of dimensions) {
      if (!matchesSearch(dim, trimmed, groupNameByPointId)) continue;
      const kind = getAnnotationKind(dim);
      map.get(kind)?.push(dim);
    }
    return map;
  }, [dimensions, searchQuery, groupNameByPointId]);

  const totalFilteredCount = useMemo(() => {
    let total = 0;
    for (const list of groupedByKind.values()) total += list.length;
    return total;
  }, [groupedByKind]);

  // Ensure Edit mode always has a concrete category tab selected
  const effectiveEditKind: AnnotationKind = useMemo(() => {
    if (activeTab !== "all") return activeTab;
    for (const opt of ANNOTATION_KIND_OPTIONS) {
      if ((groupedByKind.get(opt.value)?.length ?? 0) > 0) {
        return opt.value;
      }
    }
    return "linear";
  }, [activeTab, groupedByKind]);

  const handleSetMode = useCallback(
    (nextMode: DisplayMode) => {
      setMode(nextMode);
      if (nextMode === "edit" && activeTab === "all") {
        setActiveTab(effectiveEditKind);
      }
    },
    [activeTab, effectiveEditKind],
  );

  const handleEditCategoryFromView = useCallback((kind: AnnotationKind) => {
    setActiveTab(kind);
    setMode("edit");
  }, []);

  // Table model for Edit mode
  const editRows = useMemo(
    () => groupedByKind.get(effectiveEditKind) ?? [],
    [groupedByKind, effectiveEditKind],
  );
  const editColumns = useMemo(
    () => getColumnsForKind(effectiveEditKind),
    [effectiveEditKind],
  );
  const tableCtx = useMemo<AnnotationTableContext>(
    () => ({ pointGroups, allDrawingDimensions: dimensions }),
    [pointGroups, dimensions],
  );
  const gridMatrix = useMemo(
    () =>
      editRows.map((dim) => editColumns.map((col) => col.getValue(dim, tableCtx))),
    [editRows, editColumns, tableCtx],
  );
  const gridRowIds = useMemo(() => editRows.map((d) => d.id), [editRows]);

  const [pendingDuplicateIdPrompt, setPendingDuplicateIdPrompt] = useState<{
    edits: CellEdit[];
    conflicts: DuplicateIdConflict[];
  } | null>(null);

  const commitTableResult = useCallback(
    (result: ApplyEditsResult) => {
      if (result.changedCount <= 0) return;
      setUndoStack((prev) => [
        ...prev.slice(-(MAX_UNDO_STACK - 1)),
        { dimensions, pointGroups },
      ]);
      setRedoStack([]);
      onReplaceDrawingDimensions(
        result.updatedDimensions,
        result.updatedPointGroups,
      );
    },
    [dimensions, pointGroups, onReplaceDrawingDimensions],
  );

  const handleApplyEdits = useCallback(
    (edits: CellEdit[]) => {
      if (edits.length === 0) return;
      const result = applyTableCellEdits(
        dimensions,
        editRows,
        editColumns,
        edits,
        pointGroups,
        activeDrawing?.pageCount,
      );
      if (result.duplicateIdConflicts.length > 0) {
        setPendingDuplicateIdPrompt({
          edits,
          conflicts: result.duplicateIdConflicts,
        });
        return;
      }
      if (result.skippedDuplicateIds.length > 0) {
        const uniq = [...new Set(result.skippedDuplicateIds)].join(", ");
        onNotify(
          "error",
          t("annotations.duplicateIdSkipped", { ids: uniq }),
        );
      } else if (result.skippedDuplicatePointIds.length > 0) {
        const uniq = [...new Set(result.skippedDuplicatePointIds)].join(", ");
        onNotify(
          "error",
          t("annotations.duplicatePointIdSkipped", { ids: uniq }),
        );
      }
      commitTableResult(result);
    },
    [
      dimensions,
      editRows,
      editColumns,
      pointGroups,
      activeDrawing?.pageCount,
      commitTableResult,
      onNotify,
      t,
    ],
  );

  const handleRejectDuplicateIds = useCallback(() => {
    if (!pendingDuplicateIdPrompt) return;
    const { edits } = pendingDuplicateIdPrompt;
    setPendingDuplicateIdPrompt(null);
    const result = applyTableCellEdits(
      dimensions,
      editRows,
      editColumns,
      edits,
      pointGroups,
      activeDrawing?.pageCount,
      { duplicateIdStrategy: "reject" },
    );
    if (result.skippedDuplicateIds.length > 0) {
      const uniq = [...new Set(result.skippedDuplicateIds)].join(", ");
      onNotify("error", t("annotations.duplicateIdSkipped", { ids: uniq }));
    }
    commitTableResult(result);
  }, [
    activeDrawing?.pageCount,
    commitTableResult,
    dimensions,
    editColumns,
    editRows,
    onNotify,
    pendingDuplicateIdPrompt,
    pointGroups,
    t,
  ]);

  const handleAutoRenameDuplicateIds = useCallback(() => {
    if (!pendingDuplicateIdPrompt) return;
    const { edits } = pendingDuplicateIdPrompt;
    setPendingDuplicateIdPrompt(null);
    const result = applyTableCellEdits(
      dimensions,
      editRows,
      editColumns,
      edits,
      pointGroups,
      activeDrawing?.pageCount,
      { duplicateIdStrategy: "auto-rename" },
    );
    commitTableResult(result);
    if (result.autoRenamedIds.length > 0) {
      const summary = result.autoRenamedIds
        .map((r) => `${r.from} → ${r.to}`)
        .join(", ");
      onNotify("info", t("annotations.duplicateIdAutoRenamed", { summary }));
    }
  }, [
    activeDrawing?.pageCount,
    commitTableResult,
    dimensions,
    editColumns,
    editRows,
    onNotify,
    pendingDuplicateIdPrompt,
    pointGroups,
    t,
  ]);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const previousSnapshot = prev[prev.length - 1];
      setRedoStack((r) => [
        ...r.slice(-(MAX_UNDO_STACK - 1)),
        { dimensions, pointGroups },
      ]);
      onReplaceDrawingDimensions(
        previousSnapshot.dimensions,
        previousSnapshot.pointGroups,
      );
      return prev.slice(0, -1);
    });
  }, [dimensions, pointGroups, onReplaceDrawingDimensions]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const nextSnapshot = prev[prev.length - 1];
      setUndoStack((u) => [
        ...u.slice(-(MAX_UNDO_STACK - 1)),
        { dimensions, pointGroups },
      ]);
      onReplaceDrawingDimensions(
        nextSnapshot.dimensions,
        nextSnapshot.pointGroups,
      );
      return prev.slice(0, -1);
    });
  }, [dimensions, pointGroups, onReplaceDrawingDimensions]);

  if (!activeDrawing) {
    return (
      <main className="relative flex flex-1 items-center justify-center bg-surface-canvas p-8">
        {onClose && (
          <div className="absolute top-3 right-3">
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={t("common.close")}
              title={t("common.close")}
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </IconButton>
          </div>
        )}
        <EmptyState
          size="sm"
          icon={<Table2 className="h-5 w-5" />}
          title={t("annotations.noDrawingActiveTitle")}
          description={t("annotations.noDrawingActiveDescription")}
          actions={
            <Button variant="primary" size="md" onClick={onGoToProject}>
              <FileText className="h-3.5 w-3.5" />
              {t("annotations.goToProject")}
            </Button>
          }
        />
      </main>
    );
  }

  const renderLinkedPointsCell = (dim: Dimension) => {
    const tokens = resolveLinkedPointDisplayTokens(
      dim.linkedPointIds ?? [],
      dimById,
      pointGroups,
    );
    if (tokens.length === 0) {
      return <span className="text-ink-disabled">—</span>;
    }
    return (
      <div className="flex flex-wrap gap-1">
        {tokens.map((tok) =>
          tok.kind === "group" ? (
            <Badge
              key={`g-${tok.group.id}`}
              tone="point"
              title={tok.group.name}
              className="max-w-[180px] min-w-0"
            >
              <span className="min-w-0 truncate">{tok.group.name}</span>
            </Badge>
          ) : (
            <Badge
              key={`p-${tok.point.id}`}
              tone="point"
              title={tok.point.name || undefined}
              className="max-w-[180px] min-w-0"
            >
              <span className="min-w-0 truncate">{tok.point.name || "—"}</span>
            </Badge>
          ),
        )}
      </div>
    );
  };

  const renderLinkedNotesCell = (dim: Dimension) => {
    const ids = dim.linkedNoteIds ?? [];
    if (ids.length === 0) {
      return <span className="text-ink-disabled">—</span>;
    }
    const labels = ids
      .map((id) => dimById.get(id)?.name.trim() || "")
      .filter(Boolean);
    if (labels.length === 0) {
      return <span className="text-ink-disabled">—</span>;
    }
    return (
      <div className="flex flex-wrap gap-1">
        {labels.map((label, idx) => (
          <Badge
            key={`${label}-${idx}`}
            tone="neutral"
            title={label}
            className="max-w-[160px] min-w-0"
          >
            <span className="min-w-0 truncate">{label}</span>
          </Badge>
        ))}
      </div>
    );
  };

  const renderViewTableForKind = (
    kind: AnnotationKind,
    items: Dimension[],
    showSectionHeader: boolean,
  ) => {
    return (
      <section
        key={kind}
        className="overflow-hidden rounded-md border border-border-subtle bg-surface-chrome/60"
      >
        {showSectionHeader && (
          <div className="flex items-center justify-between border-b border-border-subtle bg-surface-chrome px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-ink-primary">
                {getKindLabel(kind)}
              </span>
              <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                {items.length}
              </span>
            </div>
            {!readOnly && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => handleEditCategoryFromView(kind)}
              >
                <Table2 className="h-3 w-3" />
                {t("annotations.editTable")}
              </Button>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-chrome/90 text-[11px] font-medium text-ink-muted">
                <th className="w-10 px-2 py-1.5 text-center font-mono">#</th>
                <th className="w-24 px-2.5 py-1.5 text-left">ID</th>
                {(kind === "linear" ||
                  kind === "gdt" ||
                  kind === "requirement") && (
                  <th className="w-20 px-2.5 py-1.5 text-left">
                    {t("annotations.colType")}
                  </th>
                )}
                <th className="w-14 px-2 py-1.5 text-center">
                  {t("annotations.colPage")}
                </th>
                <th className="w-44 px-2.5 py-1.5 text-left">
                  {t("annotations.colPosition")}
                </th>
                {kind === "linear" && (
                  <>
                    <th className="w-14 px-2 py-1.5 text-right">
                      {t("annotations.colQty")}
                    </th>
                    <th className="w-44 px-2.5 py-1.5 text-left">
                      {t("annotations.colNominalTolerance")}
                    </th>
                    <th className="w-36 px-2.5 py-1.5 text-left">
                      {t("annotations.colLinkedPoints")}
                    </th>
                    <th className="w-28 px-2.5 py-1.5 text-left">
                      {t("annotations.colLinkedNotes")}
                    </th>
                    <th className="px-2.5 py-1.5 text-left">
                      {t("annotations.colNotes")}
                    </th>
                  </>
                )}
                {kind === "gdt" && (
                  <>
                    <th className="w-14 px-2 py-1.5 text-right">
                      {t("annotations.colQty")}
                    </th>
                    <th className="w-60 px-2.5 py-1.5 text-left">
                      {t("annotations.colFeatureControlFrame")}
                    </th>
                    <th className="w-14 px-2 py-1.5 text-center">
                      {t("annotations.colUnit")}
                    </th>
                    <th className="w-36 px-2.5 py-1.5 text-left">
                      {t("annotations.colLinkedPoints")}
                    </th>
                    <th className="w-28 px-2.5 py-1.5 text-left">
                      {t("annotations.colLinkedNotes")}
                    </th>
                    <th className="px-2.5 py-1.5 text-left">
                      {t("annotations.colNotes")}
                    </th>
                  </>
                )}
                {kind === "requirement" && (
                  <>
                    <th className="w-14 px-2 py-1.5 text-right">
                      {t("annotations.colQty")}
                    </th>
                    <th className="w-64 px-2.5 py-1.5 text-left">
                      {t("annotations.colSpecification")}
                    </th>
                    <th className="w-36 px-2.5 py-1.5 text-left">
                      {t("annotations.colLinkedPoints")}
                    </th>
                    <th className="w-28 px-2.5 py-1.5 text-left">
                      {t("annotations.colLinkedNotes")}
                    </th>
                    <th className="px-2.5 py-1.5 text-left">
                      {t("annotations.colNotes")}
                    </th>
                  </>
                )}
                {kind === "note" && (
                  <th className="px-2.5 py-1.5 text-left">
                    {t("annotations.colNoteContent")}
                  </th>
                )}
                {kind === "datum" && (
                  <th className="px-2.5 py-1.5 text-left">
                    {t("annotations.colDescription")}
                  </th>
                )}
                {kind === "point" && (
                  <>
                    <th className="w-28 px-2.5 py-1.5 text-left">
                      {t("annotations.colGroup")}
                    </th>
                    <th className="w-24 px-2.5 py-1.5 text-right">X</th>
                    <th className="w-24 px-2.5 py-1.5 text-right">Y</th>
                    <th className="w-24 px-2.5 py-1.5 text-right">Z</th>
                    <th className="w-32 px-2.5 py-1.5 text-left">
                      {t("annotations.colDatums")}
                    </th>
                    <th className="px-2.5 py-1.5 text-left">
                      {t("annotations.colNotes")}
                    </th>
                  </>
                )}
                <th
                  className="w-10 px-2 py-1.5 text-center"
                  aria-label={t("annotations.colActions")}
                />
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {items.map((dim, idx) => {
                const page = getAnnotationPage(dim);
                return (
                  <tr
                    key={dim.id}
                    data-annot-dim-id={dim.id}
                    className={`transition-colors hover:bg-surface-raised/40 ${
                      highlightedDimId === dim.id
                        ? "bg-blue-500/15 ring-1 ring-inset ring-blue-500/60"
                        : ""
                    }`}
                  >
                    <td className="px-2 py-1.5 text-center font-mono text-[10px] text-ink-subtle">
                      {idx + 1}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono font-medium text-ink-primary">
                      {kind === "datum" ? (
                        <Badge
                          tone="warning"
                          title={dim.name || undefined}
                          className="max-w-[160px] min-w-0"
                        >
                          <span className="min-w-0 truncate">{dim.name || "—"}</span>
                        </Badge>
                      ) : kind === "point" ? (
                        <Badge
                          tone="point"
                          title={dim.name || undefined}
                          className="max-w-[180px] min-w-0"
                        >
                          <span className="min-w-0 truncate">{dim.name || "—"}</span>
                        </Badge>
                      ) : (
                        dim.name || <span className="text-ink-disabled">—</span>
                      )}
                    </td>
                    {(kind === "linear" ||
                      kind === "gdt" ||
                      kind === "requirement") && (
                      <td className="px-2.5 py-1.5 font-mono">
                        {dim.dimensionType?.trim() ? (
                          <Badge
                            tone="neutral"
                            title={dim.dimensionType.trim()}
                            className="max-w-[140px] min-w-0"
                          >
                            <span className="min-w-0 truncate">
                              {dim.dimensionType.trim()}
                            </span>
                          </Badge>
                        ) : (
                          <span className="text-ink-disabled">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-2 py-1.5 text-center font-mono text-[11px] text-ink-muted">
                      {dim.marker
                        ? formatMarkerLocation(dim.marker, pageGrids)
                        : page !== null
                          ? `P${page}`
                          : "—"}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-ink-muted">
                      {dim.marker ? (
                        <span className="truncate">
                          {formatMarkerPosition(dim.marker)}
                        </span>
                      ) : (
                        <span className="text-ink-disabled">—</span>
                      )}
                    </td>

                    {kind === "linear" && (() => {
                      const spec = formatLinearSpec(dim);
                      return (
                        <>
                          <td className="px-2 py-1.5 text-right font-mono text-ink-secondary">
                            {dim.quantity > 1 ? (
                              `${dim.quantity}×`
                            ) : dim.quantity === 1 ? (
                              "1"
                            ) : (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono">
                            <span className="text-ink-primary">
                              {spec.nominal}
                            </span>
                            {spec.tol && (
                              <span className="ml-1.5 text-ink-secondary">
                                {spec.tol}
                              </span>
                            )}
                            <span className="ml-1 text-[10px] text-ink-subtle">
                              {spec.unit}
                            </span>
                          </td>
                          <td className="px-2.5 py-1.5">
                            {renderLinkedPointsCell(dim)}
                          </td>
                          <td className="px-2.5 py-1.5">
                            {renderLinkedNotesCell(dim)}
                          </td>
                          <td className="max-w-xs truncate px-2.5 py-1.5 text-ink-secondary">
                            {dim.notes || (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                        </>
                      );
                    })()}

                    {kind === "gdt" && (() => {
                      const spec = dim.gdt;
                      const datums = (spec?.datums ?? []).filter((d) =>
                        d.datum.trim(),
                      );
                      return (
                        <>
                          <td className="px-2 py-1.5 text-right font-mono text-ink-secondary">
                            {dim.quantity > 1 ? (
                              `${dim.quantity}×`
                            ) : dim.quantity === 1 ? (
                              "1"
                            ) : (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5">
                            {spec ? (
                              <span className="inline-flex items-center divide-x divide-border-control rounded border border-border-control bg-surface-canvas font-mono text-[11px]">
                                <span className="px-1.5 py-0.5 text-ink-primary">
                                  {getGdtSymbolGlyph(spec.symbol)}
                                </span>
                                <span className="px-1.5 py-0.5 text-ink-primary">
                                  {spec.diameterZone ? "Ø" : ""}
                                  {spec.tolerance || "—"}
                                  {spec.materialCondition ? (
                                    <span className="ml-0.5 text-accent-warning">
                                      {getMaterialConditionGlyph(
                                        spec.materialCondition,
                                      )}
                                    </span>
                                  ) : null}
                                </span>
                                {datums.map((d, dIdx) => (
                                  <span
                                    key={dIdx}
                                    className="px-1.5 py-0.5 text-accent-warning"
                                  >
                                    {d.datum}
                                    {d.materialCondition
                                      ? getMaterialConditionGlyph(
                                          d.materialCondition,
                                        )
                                      : ""}
                                  </span>
                                ))}
                              </span>
                            ) : (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-center font-mono text-[11px] text-ink-muted">
                            {dim.unit}
                          </td>
                          <td className="px-2.5 py-1.5">
                            {renderLinkedPointsCell(dim)}
                          </td>
                          <td className="px-2.5 py-1.5">
                            {renderLinkedNotesCell(dim)}
                          </td>
                          <td className="max-w-xs truncate px-2.5 py-1.5 text-ink-secondary">
                            {dim.notes || (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                        </>
                      );
                    })()}

                    {kind === "requirement" && (
                      <>
                        <td className="px-2 py-1.5 text-right font-mono text-ink-secondary">
                          {dim.quantity > 1 ? `${dim.quantity}×` : "1"}
                        </td>
                        <td className="px-2.5 py-1.5 text-ink-primary">
                          {dim.nominal || (
                            <span className="text-ink-disabled">—</span>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5">
                          {renderLinkedPointsCell(dim)}
                        </td>
                        <td className="px-2.5 py-1.5">
                          {renderLinkedNotesCell(dim)}
                        </td>
                        <td className="max-w-xs truncate px-2.5 py-1.5 text-ink-secondary">
                          {dim.notes || (
                            <span className="text-ink-disabled">—</span>
                          )}
                        </td>
                      </>
                    )}

                    {(kind === "note" || kind === "datum") && (
                      <td className="px-2.5 py-1.5 text-ink-secondary whitespace-pre-wrap">
                        {dim.notes || (
                          <span className="text-ink-disabled">—</span>
                        )}
                      </td>
                    )}

                    {kind === "point" && (() => {
                      const groupName = groupNameByPointId.get(dim.id);
                      const ptDatums = (dim.point?.datums ?? []).filter((d) =>
                        d.trim(),
                      );
                      return (
                        <>
                          <td className="px-2.5 py-1.5">
                            {groupName ? (
                              <Badge
                                tone="neutral"
                                title={groupName}
                                className="max-w-[140px] min-w-0"
                              >
                                <span className="min-w-0 truncate">
                                  {groupName}
                                </span>
                              </Badge>
                            ) : (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-ink-primary">
                            {dim.point?.x || (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-ink-primary">
                            {dim.point?.y || (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-ink-primary">
                            {dim.point?.z || (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5">
                            {ptDatums.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {ptDatums.map((d, dIdx) => (
                                  <Badge
                                    key={dIdx}
                                    tone="warning"
                                    title={d}
                                    className="max-w-[140px] min-w-0"
                                  >
                                    <span className="min-w-0 truncate">{d}</span>
                                  </Badge>
                                ))}
                              </div>
                            ) : (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                          <td className="max-w-xs truncate px-2.5 py-1.5 text-ink-secondary">
                            {dim.notes || (
                              <span className="text-ink-disabled">—</span>
                            )}
                          </td>
                        </>
                      );
                    })()}

                    <td className="px-2 py-1 text-center">
                      <IconButton
                        variant="ghost"
                        size="xs"
                        aria-label={t("annotations.locateOnDrawingAria", {
                          name:
                            dim.name || t("annotations.defaultAnnotationName"),
                        })}
                        title={t("annotations.locateOnDrawing")}
                        onClick={() => onLocateOnDrawing(dim.id)}
                      >
                        <Crosshair className="h-3.5 w-3.5" />
                      </IconButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-canvas">
      {/* Module Sub-Toolbar */}
      <div className="grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-border-subtle bg-surface-chrome/90 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            title={
              drawingOptions.find((opt) => opt.id === activeDrawing.id)
                ?.label ?? activeDrawing.filename
            }
            className="max-w-[220px] truncate font-mono text-[11px] text-ink-muted"
          >
            {drawingOptions.find((opt) => opt.id === activeDrawing.id)?.label ??
              activeDrawing.filename}
          </span>

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-ink-subtle" />
            <Input
              surface="on-chrome"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("annotations.filterPlaceholder")}
              className="h-7 w-48 pl-7 pr-6 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label={t("annotations.clearFilterAria")}
                onClick={() => setSearchQuery("")}
                className="absolute right-1.5 text-ink-subtle hover:text-ink-primary"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <ToolbarGroup>
            <button
              type="button"
              onClick={() => handleSetMode("view")}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                mode === "view"
                  ? "bg-surface-hover text-ink-primary"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {t("annotations.modeView")}
            </button>
            <button
              type="button"
              disabled={readOnly}
              title={readOnly ? t("drawings.lockedAnnotsetBannerDesc") : undefined}
              onClick={() => {
                if (!readOnly) handleSetMode("edit");
              }}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                mode === "edit"
                  ? "bg-surface-hover text-ink-primary"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              {readOnly ? (
                <Lock className="h-3 w-3 text-amber-400" />
              ) : (
                <Table2 className="h-3.5 w-3.5" />
              )}
              {t("annotations.modeEdit")}
            </button>
          </ToolbarGroup>
        </div>

        <div className="flex items-center justify-self-end gap-1.5">
          {mode === "edit" ? (
            <>
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("annotations.undoAria")}
                title={t("annotations.undoTitle")}
                disabled={undoStack.length === 0}
                onClick={handleUndo}
              >
                <Undo2 className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("annotations.redoAria")}
                title={t("annotations.redoTitle")}
                disabled={redoStack.length === 0}
                onClick={handleRedo}
              >
                <Redo2 className="h-3.5 w-3.5" />
              </IconButton>
              <div className="mx-1 h-4 w-px bg-border-subtle" />
              <Button
                variant="primary"
                size="xs"
                onClick={() => onAddAnnotationRow(effectiveEditKind)}
              >
                <Plus className="h-3.5 w-3.5" />
                {t("annotations.addRow")}
              </Button>
              <Button
                variant="secondary"
                size="xs"
                title={t("annotations.insertRowsTitle")}
                disabled={selectionSummary.selectedRowIds.length === 0}
                onClick={() => {
                  const ids = selectionSummary.selectedRowIds;
                  if (ids.length === 0) return;
                  onInsertAnnotationRows(
                    effectiveEditKind,
                    ids[ids.length - 1],
                    "below",
                    ids.length,
                  );
                }}
              >
                <ListPlus className="h-3.5 w-3.5" />
                {selectionSummary.selectedRowIds.length > 1
                  ? t("annotations.insertCount", {
                      count: selectionSummary.selectedRowIds.length,
                    })
                  : t("annotations.insert")}
              </Button>
              <Button
                variant="secondary"
                size="xs"
                title={t("annotations.duplicateRowsTitle")}
                disabled={selectionSummary.selectedRowIds.length === 0}
                onClick={() => onDuplicateRows(selectionSummary.selectedRowIds)}
              >
                <Copy className="h-3.5 w-3.5" />
                {selectionSummary.selectedRowIds.length > 1
                  ? t("annotations.duplicateCount", {
                      count: selectionSummary.selectedRowIds.length,
                    })
                  : t("annotations.duplicate")}
              </Button>
              <Button
                variant="danger"
                size="xs"
                disabled={selectionSummary.selectedRowIds.length === 0}
                onClick={() => onDeleteRows(selectionSummary.selectedRowIds)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {selectionSummary.selectedRowIds.length > 1
                  ? t("annotations.deleteCount", {
                      count: selectionSummary.selectedRowIds.length,
                    })
                  : t("annotations.delete")}
              </Button>
            </>
          ) : (
            <span className="font-mono text-[11px] text-ink-subtle">
              {totalFilteredCount === 1
                ? t("annotations.annotationCountSingle", {
                    count: totalFilteredCount,
                  })
                : t("annotations.annotationCountPlural", {
                    count: totalFilteredCount,
                  })}
            </span>
          )}
          {onClose && (
            <>
              <div className="mx-1 h-4 w-px bg-border-subtle" />
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("common.close")}
                title={t("common.close")}
                onClick={onClose}
              >
                <X className="h-4 w-4" />
              </IconButton>
            </>
          )}
        </div>
      </div>

      {readOnly && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          <div className="flex min-w-0 items-center gap-2">
            <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate">
              {t("drawings.lockedAnnotsetBannerDesc")}
            </span>
          </div>
          {onDuplicateToEdit && (
            <Button
              variant="secondary"
              size="xs"
              onClick={onDuplicateToEdit}
              className="shrink-0"
            >
              <CopyPlus className="h-3 w-3" />
              {t("drawings.duplicateToEdit")}
            </Button>
          )}
        </div>
      )}

      {/* Category Tabs */}
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border-subtle bg-surface-chrome px-3 py-1.5">
        {mode === "view" && (
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`flex shrink-0 items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              activeTab === "all"
                ? "bg-surface-raised text-ink-primary"
                : "text-ink-muted hover:bg-surface-raised/50 hover:text-ink-secondary"
            }`}
          >
            <span>{t("annotations.tabAll")}</span>
            <span className="font-mono text-[10px] text-ink-subtle">
              {totalFilteredCount}
            </span>
          </button>
        )}
        {ANNOTATION_KIND_OPTIONS.map((opt) => {
          const count = groupedByKind.get(opt.value)?.length ?? 0;
          const isSelected =
            mode === "edit"
              ? effectiveEditKind === opt.value
              : activeTab === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setActiveTab(opt.value)}
              className={`flex shrink-0 items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                isSelected
                  ? "bg-surface-raised text-ink-primary"
                  : "text-ink-muted hover:bg-surface-raised/50 hover:text-ink-secondary"
              }`}
            >
              <span>{getKindLabel(opt.value)}</span>
              <span className="font-mono text-[10px] text-ink-subtle">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Content Area */}
      {mode === "view" ? (
        <div
          ref={viewScrollRef}
          onScroll={(e) => {
            if (!isActive) return;
            const el = e.currentTarget;
            if (el.clientHeight > 0) {
              savedViewScrollTopRef.current = el.scrollTop;
              emitStateChange({ scrollTop: el.scrollTop });
            }
          }}
          className="min-h-0 flex-1 overflow-auto p-4"
        >
          {totalFilteredCount === 0 ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                size="sm"
                icon={<Table2 className="h-5 w-5" />}
                title={
                  searchQuery.trim()
                    ? t("annotations.noMatchingTitle")
                    : t("annotations.noAnnotationsTitle")
                }
                description={
                  searchQuery.trim()
                    ? t("annotations.noMatchingDescription")
                    : t("annotations.noAnnotationsDescription")
                }
                actions={
                  searchQuery.trim() ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setSearchQuery("")}
                    >
                      {t("annotations.clearFilter")}
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleSetMode("edit")}
                    >
                      <Table2 className="h-3.5 w-3.5" />
                      {t("annotations.switchToEditMode")}
                    </Button>
                  )
                }
              />
            </div>
          ) : activeTab === "all" ? (
            <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
              {ANNOTATION_KIND_OPTIONS.map((opt) => {
                const items = groupedByKind.get(opt.value) ?? [];
                if (items.length === 0) return null;
                return renderViewTableForKind(opt.value, items, true);
              })}
            </div>
          ) : (
            <div className="mx-auto max-w-[1600px]">
              {(groupedByKind.get(activeTab)?.length ?? 0) === 0 ? (
                <div className="flex py-16 items-center justify-center">
                  <EmptyState
                    size="sm"
                    icon={<Table2 className="h-5 w-5" />}
                    title={t("annotations.noKindAnnotations", {
                      kind: getKindLabel(activeTab),
                    })}
                    description={t("annotations.noKindAnnotationsDescription")}
                    actions={
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleSetMode("edit")}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {t("annotations.editTable")}
                      </Button>
                    }
                  />
                </div>
              ) : (
                renderViewTableForKind(
                  activeTab,
                  groupedByKind.get(activeTab) ?? [],
                  false,
                )
              )}
            </div>
          )}
        </div>
      ) : editRows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-8">
          <EmptyState
            size="sm"
            icon={<Table2 className="h-5 w-5" />}
            title={t("annotations.noKindRows", {
              kind: getKindLabel(effectiveEditKind),
            })}
            description={t("annotations.noKindRowsDescription")}
            actions={
              <Button
                variant="primary"
                size="sm"
                onClick={() => onAddAnnotationRow(effectiveEditKind)}
              >
                <Plus className="h-3.5 w-3.5" />
                {t("annotations.addRow")}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <SpreadsheetGrid
            isActive={isActive && mode === "edit"}
            columns={editColumns}
            rows={gridMatrix}
            rowIds={gridRowIds}
            onApplyEdits={handleApplyEdits}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onLocateRow={onLocateOnDrawing}
            onInsertRows={(anchorId, position, count) =>
              onInsertAnnotationRows(
                effectiveEditKind,
                anchorId,
                position,
                count,
              )
            }
            onDuplicateRows={onDuplicateRows}
            onDeleteRows={onDeleteRows}
            onSelectionChange={setSelectionSummary}
            restoreKey={gridRestoreKey}
            initialScroll={savedEditScrollRef.current}
            onScrollChange={(scroll) => {
              savedEditScrollRef.current = scroll;
              emitStateChange({
                editScrollLeft: scroll.left,
                editScrollTop: scroll.top,
              });
            }}
            initialColWidths={savedColWidthsRef.current}
            onColWidthsChange={(colWidths) => {
              savedColWidthsRef.current = colWidths;
              emitStateChange({ colWidths });
            }}
            onNotify={onNotify}
          />
          <div className="flex h-6 shrink-0 items-center justify-between border-t border-border-subtle bg-surface-chrome px-3 font-mono text-[10px] text-ink-subtle">
            <span>{t("annotations.gridShortcutsHint")}</span>
            <span>
              {editRows.length === 1
                ? t("annotations.rowCountSingle", { count: editRows.length })
                : t("annotations.rowCountPlural", { count: editRows.length })}
              {selectionSummary.rowCount > 0 && selectionSummary.colCount > 0
                ? t("annotations.selectedDimensions", {
                    rows: selectionSummary.rowCount,
                    cols: selectionSummary.colCount,
                  })
                : ""}
            </span>
          </div>
        </>
      )}

      {/* Duplicate ID Conflict Prompt Modal */}
      <Modal
        open={Boolean(pendingDuplicateIdPrompt)}
        onClose={handleRejectDuplicateIds}
        title={t("annotations.duplicateIdModalTitle")}
        icon={<AlertTriangle className="h-4 w-4 text-amber-400" />}
        size="sm"
      >
        {pendingDuplicateIdPrompt && (
          <div className="space-y-4 px-5 py-4">
            <p className="text-xs leading-relaxed text-ink-primary">
              {t("annotations.duplicateIdModalDesc", {
                count: pendingDuplicateIdPrompt.conflicts.length,
              })}
            </p>

            <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-border-subtle bg-surface-canvas/80 p-2.5">
              {pendingDuplicateIdPrompt.conflicts.map((c, idx) => (
                <div
                  key={`${c.dimensionId}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded bg-surface-chrome/60 px-2 py-1 font-mono text-[11px]"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-rose-300">
                      {c.attemptedName}
                    </span>
                    {c.page !== null && (
                      <span className="shrink-0 text-[10px] text-ink-subtle">
                        P{c.page}
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-ink-subtle">→</span>
                  <span className="shrink-0 text-emerald-300">
                    {c.suggestedName || c.currentName}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleRejectDuplicateIds}
              >
                {t("annotations.duplicateIdRejectAction")}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleAutoRenameDuplicateIds}
              >
                {t("annotations.duplicateIdAutoRenameAction")}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
});
