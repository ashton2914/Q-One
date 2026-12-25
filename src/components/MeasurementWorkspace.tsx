import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Columns3,
  Copy,
  CopyPlus,
  FileText,
  ListPlus,
  Lock,
  Network,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Ruler,
  Trash2,
  Undo2,
  Users,
} from "lucide-react";
import type {
  Annotset,
  Dimension,
  DrawingEntry,
  MeasurementDataset,
  MeasurementType,
  Part,
  PointGroup,
} from "../types/project";
import {
  MEASUREMENT_TYPES,
  addMeasurementAttributeColumn,
  applyMeasurementCellEdits,
  deleteMeasurementAttributeColumn,
  deleteMeasurementSampleRows,
  duplicateMeasurementSampleRows,
  findLockedAnnotsetsForPart,
  findSupplementalColumnKeysForDimension,
  getMeasurementViewTabs,
  insertMeasurementSampleRows,
  nextMeasurementDatasetName,
  previewMeasurementDatasetRebind,
  renameMeasurementAttributeColumn,
  reorderMeasurementAttributeColumns,
  type MeasurableAnnotationKind,
  type MeasurementColumnSpec,
  type MeasurementViewTab,
} from "../lib/measurements";
import type { CellEdit } from "../lib/annotationTable";
import {
  buildMeasurementScopeItems,
  filterMeasurementColumnsByScope,
  resolveExcludedColumnKeySet,
  setMeasurementDatasetExcludedIds,
} from "../lib/measurementScope";
import { confirmAction } from "../lib/confirm";
import { useI18n } from "../contexts/I18nContext";
import { MeasurementGrid } from "./MeasurementGrid";
import { MeasurementDetailSidebar } from "./MeasurementDetailSidebar";
import { MeasurementScopeView } from "./MeasurementScopeView";
import { MeasurementCpkSummaryView } from "./MeasurementCpkSummaryView";
import {
  Badge,
  Button,
  EmptyState,
  FloatingMenu,
  IconButton,
  Input,
  Modal,
  PanelHeader,
  SidebarResizeHandle,
} from "./ui";
import {
  MEASUREMENT_LEFT_SIDEBAR_CONFIG,
  loadSidebarWidth,
  saveSidebarWidth,
} from "../lib/sidebarWidth";

export interface MeasurementWorkspaceProps {
  isActive?: boolean;
  readOnly?: boolean;
  canCreateDataset?: boolean;
  activePart: Part | null;
  drawings: DrawingEntry[];
  dimensions: Dimension[];
  pointGroups: PointGroup[];
  datasets: MeasurementDataset[];
  activeDatasetId: string | null;
  activeKindTab: MeasurementViewTab;
  onSelectDataset: (datasetId: string | null) => void;
  onSelectKindTab: (kind: MeasurementViewTab) => void;
  onCreateDataset: (params: {
    drawingId: string;
    annotsetId: string;
    type: MeasurementType;
    name: string;
  }) => void;
  onUpdateDataset: (dataset: MeasurementDataset) => void;
  onRenameDataset: (datasetId: string, name: string) => void;
  onDuplicateDataset: (datasetId: string) => void;
  onChangeDatasetType: (datasetId: string, nextType: MeasurementType) => void;
  onRebindDataset: (params: {
    sourceDatasetId: string;
    targetDrawingId: string;
    targetRevisionId: string;
    name: string;
  }) => void;
  onDeleteDataset: (datasetId: string) => void;
  onGoToProject: () => void;
  onGoToDrawing: (drawingId?: string, revisionId?: string) => void;
  onLocateDimensionInDrawing?: (
    drawingId: string,
    revisionId: string,
    dimensionId: string,
  ) => void;
  onLocateDimensionInAnnotations?: (
    drawingId: string,
    revisionId: string,
    dimensionId: string,
  ) => void;
  restoreScrollState?: {
    key: number;
    scrollLeft?: number;
    scrollTop?: number;
  } | null;
  onScrollStateChange?: (scrollLeft: number, scrollTop: number) => void;
  onNotify: (kind: "info" | "error", text: string) => void;
  onCollaborateDataset?: (datasetId: string, name: string) => void;
  canCollaborateDataset?: (datasetId: string) => boolean;
  canManageDatasetLifecycle?: (datasetId: string) => boolean;
}

const MAX_UNDO_STACK = 40;
const DETAIL_SIDEBAR_OPEN_KEY = "qone.measurement.detailSidebarOpen";
const DETAIL_SIDEBAR_WIDTH_KEY = "qone.measurement.detailSidebarWidth";
const DEFAULT_DETAIL_SIDEBAR_WIDTH = 380;

function loadDetailSidebarOpen(): boolean {
  try {
    const raw = window.localStorage.getItem(DETAIL_SIDEBAR_OPEN_KEY);
    if (raw === "false") return false;
    return true;
  } catch {
    return true;
  }
}

function loadDetailSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(DETAIL_SIDEBAR_WIDTH_KEY);
    if (!raw) return DEFAULT_DETAIL_SIDEBAR_WIDTH;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_DETAIL_SIDEBAR_WIDTH;
    return Math.max(300, Math.min(560, Math.round(parsed)));
  } catch {
    return DEFAULT_DETAIL_SIDEBAR_WIDTH;
  }
}

type TypeFilter = "all" | MeasurementType;

export const MeasurementWorkspace = memo(function MeasurementWorkspace({
  isActive = true,
  readOnly = false,
  canCreateDataset,
  activePart,
  drawings,
  dimensions,
  pointGroups,
  datasets,
  activeDatasetId,
  activeKindTab,
  onSelectDataset,
  onSelectKindTab,
  onCreateDataset,
  onUpdateDataset,
  onRenameDataset,
  onDuplicateDataset,
  onChangeDatasetType,
  onRebindDataset,
  onDeleteDataset,
  onGoToProject,
  onGoToDrawing,
  onLocateDimensionInDrawing,
  onLocateDimensionInAnnotations,
  restoreScrollState,
  onScrollStateChange,
  onNotify,
  onCollaborateDataset,
  canCollaborateDataset,
  canManageDatasetLifecycle,
}: MeasurementWorkspaceProps) {
  const { t } = useI18n();
  const effectiveCanCreateDataset = canCreateDataset ?? !readOnly;
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newType, setNewType] = useState<MeasurementType>("fai");
  const [newName, setNewName] = useState("");
  const [selectedLockedKey, setSelectedLockedKey] = useState("");

  const [addAttrModalOpen, setAddAttrModalOpen] = useState(false);
  const [newAttrName, setNewAttrName] = useState("");

  const [rebindSourceId, setRebindSourceId] = useState<string | null>(null);
  const [rebindTargetKey, setRebindTargetKey] = useState("");
  const [rebindName, setRebindName] = useState("");
  const [rebindNameDirty, setRebindNameDirty] = useState(false);

  const [editingDatasetId, setEditingDatasetId] = useState<string | null>(null);
  const [draftDatasetName, setDraftDatasetName] = useState("");
  const datasetRenameInputRef = useRef<HTMLInputElement>(null);

  const [datasetMenu, setDatasetMenu] = useState<{
    datasetId: string;
    x: number;
    y: number;
  } | null>(null);

  // Per-dataset undo/redo stacks
  const [undoStack, setUndoStack] = useState<MeasurementDataset[]>([]);
  const [redoStack, setRedoStack] = useState<MeasurementDataset[]>([]);
  const [gridSelection, setGridSelection] = useState<{
    selectedRowIds: string[];
    rowCount: number;
    colCount: number;
  }>({ selectedRowIds: [], rowCount: 0, colCount: 0 });
  const [focusColumnKeysRequest, setFocusColumnKeysRequest] = useState<{
    keys: string[];
    key: number;
  } | null>(null);
  const [detailSidebarOpen, setDetailSidebarOpen] = useState<boolean>(
    loadDetailSidebarOpen,
  );
  const [detailSidebarWidth, setDetailSidebarWidth] = useState<number>(
    loadDetailSidebarWidth,
  );
  const [leftSidebarWidth, setLeftSidebarWidth] = useState<number>(() =>
    loadSidebarWidth(MEASUREMENT_LEFT_SIDEBAR_CONFIG),
  );
  const [selectedColumnKeys, setSelectedColumnKeys] = useState<string[]>([]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        DETAIL_SIDEBAR_OPEN_KEY,
        String(detailSidebarOpen),
      );
    } catch {
      // Ignore storage failures
    }
  }, [detailSidebarOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        DETAIL_SIDEBAR_WIDTH_KEY,
        String(Math.round(detailSidebarWidth)),
      );
    } catch {
      // Ignore storage failures
    }
  }, [detailSidebarWidth]);

  useEffect(() => {
    saveSidebarWidth(MEASUREMENT_LEFT_SIDEBAR_CONFIG, leftSidebarWidth);
  }, [leftSidebarWidth]);

  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setGridSelection({ selectedRowIds: [], rowCount: 0, colCount: 0 });
  }, [activeDatasetId]);

  useEffect(() => {
    if (activeKindTab === "summary" || activeKindTab === "scope") {
      setGridSelection({ selectedRowIds: [], rowCount: 0, colCount: 0 });
    }
  }, [activeKindTab]);

  useEffect(() => {
    if (!isActive) {
      setDatasetMenu(null);
    }
  }, [isActive]);

  useEffect(() => {
    if (editingDatasetId) {
      datasetRenameInputRef.current?.focus();
      datasetRenameInputRef.current?.select();
    }
  }, [editingDatasetId]);

  useEffect(() => {
    if (!datasetMenu) return;
    const closeMenus = () => {
      setDatasetMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") closeMenus();
    };
    window.addEventListener("pointerdown", closeMenus);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", closeMenus);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [datasetMenu]);

  const lockedAnnotsetOptions = useMemo(
    () => findLockedAnnotsetsForPart(activePart, drawings, dimensions),
    [activePart, drawings, dimensions],
  );

  const partDatasets = useMemo(() => {
    if (!activePart) return [];
    return datasets.filter((d) => d.partId === activePart.id);
  }, [activePart, datasets]);

  const filteredDatasets = useMemo(() => {
    if (typeFilter === "all") return partDatasets;
    return partDatasets.filter((d) => d.type === typeFilter);
  }, [partDatasets, typeFilter]);

  const activeDataset = useMemo(
    () => partDatasets.find((d) => d.id === activeDatasetId) ?? null,
    [partDatasets, activeDatasetId],
  );

  const canEditActiveDatasetScope = useMemo(() => {
    if (readOnly || !activeDataset) return false;
    return canManageDatasetLifecycle
      ? canManageDatasetLifecycle(activeDataset.id)
      : true;
  }, [readOnly, activeDataset, canManageDatasetLifecycle]);

  // Dimensions & point groups belonging to the active dataset's anchored review
  const anchoredDimensions = useMemo(() => {
    if (!activeDataset) return [];
    return dimensions.filter(
      (d) =>
        (d.drawingId ?? d.marker?.drawingId ?? null) ===
          activeDataset.drawingId &&
        d.annotsetId === activeDataset.annotsetId,
    );
  }, [activeDataset, dimensions]);

  const anchoredPointGroups = useMemo(() => {
    if (!activeDataset) return [];
    return pointGroups.filter(
      (g) =>
        g.drawingId === activeDataset.drawingId &&
        g.annotsetId === activeDataset.annotsetId,
    );
  }, [activeDataset, pointGroups]);

  const scopeItems = useMemo(
    () =>
      buildMeasurementScopeItems(
        anchoredDimensions,
        anchoredPointGroups,
        activeDataset?.rows ?? [],
      ),
    [anchoredDimensions, anchoredPointGroups, activeDataset?.rows],
  );

  const { scoped: columnsByTab, full: fullColumnsByTab } = useMemo(
    () =>
      filterMeasurementColumnsByScope(
        anchoredDimensions,
        anchoredPointGroups,
        activeDataset?.excludedDimensionIds,
        activeDataset?.requirementColumnModes,
      ),
    [
      anchoredDimensions,
      anchoredPointGroups,
      activeDataset?.excludedDimensionIds,
      activeDataset?.requirementColumnModes,
    ],
  );

  const excludedColumnKeySet = useMemo(
    () =>
      resolveExcludedColumnKeySet(
        fullColumnsByTab.dimensions,
        activeDataset?.excludedDimensionIds,
      ),
    [fullColumnsByTab.dimensions, activeDataset?.excludedDimensionIds],
  );

  const columnCounts = useMemo(
    () => ({
      dimensions: columnsByTab.dimensions.length,
      supplemental: columnsByTab.supplemental.length,
    }),
    [columnsByTab],
  );

  const totalColumnCounts = useMemo(
    () => ({
      dimensions: fullColumnsByTab.dimensions.length,
      supplemental: fullColumnsByTab.supplemental.length,
    }),
    [fullColumnsByTab],
  );

  const inScopePrimaryCount = columnCounts.dimensions;
  const totalPrimaryCount = totalColumnCounts.dimensions;

  const visibleTabs = useMemo(
    () => getMeasurementViewTabs(activeDataset?.type ?? "general"),
    [activeDataset?.type],
  );

  useEffect(() => {
    if (
      activeDataset &&
      activeDataset.type !== "cpk" &&
      activeKindTab === "summary"
    ) {
      onSelectKindTab("dimensions");
    }
  }, [activeDataset, activeKindTab, onSelectKindTab]);

  const visibleMeasurementColumns =
    activeKindTab === "scope" || activeKindTab === "summary"
      ? []
      : columnsByTab[activeKindTab];

  const supplementalKeysByDimId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const dim of anchoredDimensions) {
      const keys = findSupplementalColumnKeysForDimension(
        dim,
        columnsByTab.supplemental,
        anchoredPointGroups,
      );
      if (keys.length > 0) {
        map.set(dim.id, keys);
      }
    }
    return map;
  }, [anchoredDimensions, columnsByTab.supplemental, anchoredPointGroups]);

  const getSupplementalCount = useCallback(
    (dimensionId: string) => supplementalKeysByDimId.get(dimensionId)?.length ?? 0,
    [supplementalKeysByDimId],
  );

  const handleSelectedColumnsChange = useCallback(
    (columns: MeasurementColumnSpec[]) => {
      setSelectedColumnKeys(columns.map((c) => c.key));
    },
    [],
  );

  const selectedDetailColumns = useMemo(() => {
    const candidateColumns =
      activeKindTab === "summary"
        ? columnsByTab.dimensions
        : visibleMeasurementColumns;
    if (activeKindTab === "scope" || candidateColumns.length === 0) {
      return [];
    }
    if (selectedColumnKeys.length > 0) {
      const keySet = new Set(selectedColumnKeys);
      const matched = candidateColumns.filter((c) => keySet.has(c.key));
      if (matched.length > 0) return matched;
    }
    return candidateColumns[0] ? [candidateColumns[0]] : [];
  }, [
    activeKindTab,
    columnsByTab.dimensions,
    selectedColumnKeys,
    visibleMeasurementColumns,
  ]);

  const selectedDetailColumnKeys = useMemo(
    () => selectedDetailColumns.map((c) => c.key),
    [selectedDetailColumns],
  );

  const siblingDetailColumns = useMemo(() => {
    if (selectedDetailColumns.length !== 1) return [];
    const targetDimId = selectedDetailColumns[0].dimensionId;
    const candidateColumns =
      activeKindTab === "summary"
        ? columnsByTab.dimensions
        : visibleMeasurementColumns;
    return candidateColumns.filter((c) => c.dimensionId === targetDimId);
  }, [
    activeKindTab,
    columnsByTab.dimensions,
    selectedDetailColumns,
    visibleMeasurementColumns,
  ]);

  const handleSelectDetailColumnKeys = useCallback(
    (keys: string[]) => {
      setSelectedColumnKeys(keys);
      if (activeKindTab !== "summary" && activeKindTab !== "scope") {
        setFocusColumnKeysRequest({ keys, key: Date.now() });
      }
    },
    [activeKindTab],
  );

  const handleJumpToDimensionColumn = useCallback(
    (columnKey: string) => {
      setSelectedColumnKeys([columnKey]);
      onSelectKindTab("dimensions");
      setFocusColumnKeysRequest({ keys: [columnKey], key: Date.now() });
    },
    [onSelectKindTab],
  );

  const handleViewInDrawing = useCallback(
    (dimensionId: string) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      onLocateDimensionInDrawing?.(
        current.drawingId,
        current.annotsetId,
        dimensionId,
      );
    },
    [onLocateDimensionInDrawing],
  );

  const handleViewInAnnotations = useCallback(
    (dimensionId: string) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      onLocateDimensionInAnnotations?.(
        current.drawingId,
        current.annotsetId,
        dimensionId,
      );
    },
    [onLocateDimensionInAnnotations],
  );

  const handleViewSupplementalPoints = useCallback(
    (dimensionId: string) => {
      const keys = supplementalKeysByDimId.get(dimensionId);
      if (!keys || keys.length === 0) return;
      onSelectKindTab("supplemental");
      setFocusColumnKeysRequest({ keys, key: Date.now() });
    },
    [supplementalKeysByDimId, onSelectKindTab],
  );

  const revisionMetaByKey = useMemo(() => {
    const map = new Map<
      string,
      { drawing: DrawingEntry; annotset: Annotset }
    >();
    for (const drawing of drawings) {
      for (const revision of drawing.annotsets ?? []) {
        map.set(`${drawing.id}::${revision.id}`, { drawing, annotset: revision });
      }
    }
    return map;
  }, [drawings]);

  const rebindSourceDataset = useMemo(
    () =>
      rebindSourceId
        ? partDatasets.find((d) => d.id === rebindSourceId) ?? null
        : null,
    [partDatasets, rebindSourceId],
  );

  const rebindSourceAnnotsetMeta = useMemo(() => {
    if (!rebindSourceDataset) return null;
    return (
      revisionMetaByKey.get(
        `${rebindSourceDataset.drawingId}::${rebindSourceDataset.annotsetId}`,
      ) ?? null
    );
  }, [rebindSourceDataset, revisionMetaByKey]);

  const rebindTargetOptions = useMemo(() => {
    if (!rebindSourceDataset) return [];
    return lockedAnnotsetOptions.filter(
      (opt) =>
        !(
          opt.drawingId === rebindSourceDataset.drawingId &&
          opt.annotsetId === rebindSourceDataset.annotsetId
        ),
    );
  }, [rebindSourceDataset, lockedAnnotsetOptions]);

  const rebindPreview = useMemo(() => {
    if (!rebindSourceDataset || !rebindTargetKey) return null;
    const [targetDrawingId, targetRevisionId] = rebindTargetKey.split("::");
    if (!targetDrawingId || !targetRevisionId) return null;
    return previewMeasurementDatasetRebind({
      dataset: rebindSourceDataset,
      dimensions,
      pointGroups,
      targetDrawingId,
      targetRevisionId,
    });
  }, [rebindSourceDataset, rebindTargetKey, dimensions, pointGroups]);

  const getTypeLabel = useCallback(
    (type: MeasurementType): string => {
      switch (type) {
        case "fai":
          return t("measurement.typeFai");
        case "cpk":
          return t("measurement.typeCpk");
        case "general":
          return t("measurement.typeGeneral");
      }
    },
    [t],
  );

  const getTypeBadgeTone = (type: MeasurementType) => {
    switch (type) {
      case "fai":
        return "active" as const;
      case "cpk":
        return "accent" as const;
      case "general":
        return "neutral" as const;
    }
  };

  const getKindLabel = useCallback(
    (kind: MeasurableAnnotationKind): string => {
      switch (kind) {
        case "linear":
          return t("annotations.kindLinear");
        case "gdt":
          return "GD&T";
        case "requirement":
          return t("annotations.kindRequirement");
        case "point":
          return t("measurement.kindSupplemental");
      }
    },
    [t],
  );

  const getTabLabel = useCallback(
    (tab: MeasurementViewTab): string => {
      switch (tab) {
        case "scope":
          return t("measurement.kindScope");
        case "dimensions":
          return t("measurement.kindDimensions");
        case "supplemental":
          return t("measurement.kindSupplemental");
        case "summary":
          return t("measurement.kindSummary");
      }
    },
    [t],
  );

  const openCreateModal = () => {
    const defaultType: MeasurementType =
      typeFilter === "all" ? "fai" : typeFilter;
    setNewType(defaultType);
    setNewName(nextMeasurementDatasetName(partDatasets, defaultType));
    if (lockedAnnotsetOptions.length > 0) {
      const first = lockedAnnotsetOptions[0];
      setSelectedLockedKey(`${first.drawingId}::${first.annotsetId}`);
    } else {
      setSelectedLockedKey("");
    }
    setCreateModalOpen(true);
  };

  const handleCreateSubmit = () => {
    const [drawingId, annotsetId] = selectedLockedKey.split("::");
    if (!drawingId || !annotsetId) return;
    onCreateDataset({
      drawingId,
      annotsetId,
      type: newType,
      name:
        newName.trim() || nextMeasurementDatasetName(partDatasets, newType),
    });
    setCreateModalOpen(false);
  };

  const openRebindModal = (dataset: MeasurementDataset) => {
    const candidates = lockedAnnotsetOptions.filter(
      (opt) =>
        !(
          opt.drawingId === dataset.drawingId &&
          opt.annotsetId === dataset.annotsetId
        ),
    );
    const first = candidates[0] ?? null;
    setRebindSourceId(dataset.id);
    setRebindTargetKey(first ? `${first.drawingId}::${first.annotsetId}` : "");
    setRebindName(
      first
        ? `${dataset.name} (${first.annotsetName})`
        : `${dataset.name} Rebound`,
    );
    setRebindNameDirty(false);
  };

  const handleRebindSubmit = () => {
    if (!rebindSourceDataset || !rebindTargetKey) return;
    const [targetDrawingId, targetRevisionId] = rebindTargetKey.split("::");
    if (!targetDrawingId || !targetRevisionId) return;
    onRebindDataset({
      sourceDatasetId: rebindSourceDataset.id,
      targetDrawingId,
      targetRevisionId,
      name: rebindName.trim() || `${rebindSourceDataset.name} Rebound`,
    });
    setRebindSourceId(null);
  };

  const activeDatasetRef = useRef(activeDataset);
  activeDatasetRef.current = activeDataset;
  const visibleColumnsRef = useRef(visibleMeasurementColumns);
  visibleColumnsRef.current = visibleMeasurementColumns;
  const undoStackRef = useRef(undoStack);
  undoStackRef.current = undoStack;
  const redoStackRef = useRef(redoStack);
  redoStackRef.current = redoStack;

  const commitDatasetChange = useCallback(
    (next: MeasurementDataset) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_STACK - 1)), current]);
      setRedoStack([]);
      onUpdateDataset(next);
    },
    [onUpdateDataset],
  );

  const handleUndo = useCallback(() => {
    const current = activeDatasetRef.current;
    const stack = undoStackRef.current;
    if (!current || stack.length === 0) return;
    const previous = stack[stack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-(MAX_UNDO_STACK - 1)), current]);
    onUpdateDataset(previous);
  }, [onUpdateDataset]);

  const handleRedo = useCallback(() => {
    const current = activeDatasetRef.current;
    const stack = redoStackRef.current;
    if (!current || stack.length === 0) return;
    const next = stack[stack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_STACK - 1)), current]);
    onUpdateDataset(next);
  }, [onUpdateDataset]);

  const handleApplyEdits = useCallback(
    (edits: CellEdit[]) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      const { nextDataset, changed } = applyMeasurementCellEdits(
        current,
        visibleColumnsRef.current,
        edits,
      );
      if (changed) {
        commitDatasetChange(nextDataset);
      }
    },
    [commitDatasetChange],
  );

  const handleOpenAddAttributeModal = useCallback(() => {
    if (!activeDatasetRef.current) return;
    setNewAttrName("");
    setAddAttrModalOpen(true);
  }, []);

  const handleConfirmAddAttribute = () => {
    const current = activeDatasetRef.current;
    if (!current) return;
    const name =
      newAttrName.trim() ||
      `Attr ${current.attributeColumns.length + 1}`;
    commitDatasetChange(addMeasurementAttributeColumn(current, name));
    setAddAttrModalOpen(false);
  };

  const handleRenameAttributeColumn = useCallback(
    (columnId: string, name: string) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      commitDatasetChange(
        renameMeasurementAttributeColumn(current, columnId, name),
      );
    },
    [commitDatasetChange],
  );

  const handleReorderAttributeColumns = useCallback(
    (fromIndex: number, toIndex: number) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      const next = reorderMeasurementAttributeColumns(
        current,
        fromIndex,
        toIndex,
      );
      if (next !== current) {
        commitDatasetChange(next);
      }
    },
    [commitDatasetChange],
  );

  const handleDeleteAttributeColumn = useCallback(
    (columnId: string) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      const col = current.attributeColumns.find((c) => c.id === columnId);
      if (!col) return;
      void (async () => {
        const ok = await confirmAction(
          t("measurement.confirmDeleteAttrCol", { name: col.name }),
          { title: t("measurement.deleteAttrCol"), kind: "warning" },
        );
        if (!ok) return;
        const latest = activeDatasetRef.current;
        if (!latest || latest.id !== current.id) return;
        commitDatasetChange(deleteMeasurementAttributeColumn(latest, columnId));
      })();
    },
    [commitDatasetChange, t],
  );

  const handleInsertRows = useCallback(
    (
      anchorRowId: string | null,
      position: "above" | "below",
      count: number,
    ) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      commitDatasetChange(
        insertMeasurementSampleRows(current, anchorRowId, position, count),
      );
    },
    [commitDatasetChange],
  );

  const handleDuplicateRows = useCallback(
    (rowIds: string[]) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      commitDatasetChange(
        duplicateMeasurementSampleRows(current, rowIds),
      );
    },
    [commitDatasetChange],
  );

  const handleDeleteRows = useCallback(
    (rowIds: string[]) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      if (current.rows.length - rowIds.length < 1) {
        onNotify("error", t("measurement.cannotDeleteLastRow"));
        return;
      }
      commitDatasetChange(deleteMeasurementSampleRows(current, rowIds));
    },
    [commitDatasetChange, onNotify, t],
  );

  const handleChangeExcludedDimensionIds = useCallback(
    (nextExcludedKeys: string[]) => {
      if (!canEditActiveDatasetScope) return;
      const current = activeDatasetRef.current;
      if (!current) return;
      const next = setMeasurementDatasetExcludedIds(
        current,
        nextExcludedKeys,
        fullColumnsByTab.dimensions,
      );
      if (next !== current) {
        commitDatasetChange(next);
      }
    },
    [fullColumnsByTab.dimensions, commitDatasetChange, canEditActiveDatasetScope],
  );

  const commitDatasetRename = () => {
    if (!editingDatasetId) return;
    const id = editingDatasetId;
    const name = draftDatasetName.trim();
    setEditingDatasetId(null);
    if (name) {
      onRenameDataset(id, name);
    }
  };

  const renderTypeMenuSection = (
    datasetId: string,
    currentType: MeasurementType,
    closeMenu: () => void,
    pxClass = "px-3",
  ) => (
    <>
      <div
        className={`${pxClass} py-1 text-[10px] font-medium uppercase tracking-wider text-ink-subtle`}
      >
        {t("measurement.changeType")}
      </div>
      {MEASUREMENT_TYPES.map((type) => {
        const isCurrent = currentType === type;
        return (
          <button
            key={type}
            type="button"
            role="menuitemradio"
            aria-checked={isCurrent}
            onClick={() => {
              closeMenu();
              if (!isCurrent) {
                onChangeDatasetType(datasetId, type);
              }
            }}
            className={`flex w-full items-center justify-between gap-2 ${pxClass} py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary`}
          >
            <Badge tone={getTypeBadgeTone(type)}>{getTypeLabel(type)}</Badge>
            {isCurrent && (
              <Check className="h-3.5 w-3.5 shrink-0 text-blue-400" />
            )}
          </button>
        );
      })}
    </>
  );

  if (!activePart) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-surface-canvas p-6">
        <EmptyState
          size="lg"
          icon={<Network className="h-6 w-6" />}
          title={t("measurement.noActivePartTitle")}
          description={t("measurement.noActivePartDesc")}
          actions={
            <Button variant="primary" size="sm" onClick={onGoToProject}>
              <Network className="h-3.5 w-3.5" />
              {t("common.goToProject")}
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 bg-surface-canvas">
      {/* Left Dataset Sidebar */}
      <aside
        style={{ width: leftSidebarWidth }}
        className="relative flex shrink-0 flex-col border-r border-border-subtle bg-surface-chrome"
      >
        <PanelHeader
          title={t("measurement.panelTitle")}
          count={partDatasets.length}
          actions={
            <Button
              variant="secondary"
              size="xs"
              disabled={!effectiveCanCreateDataset || lockedAnnotsetOptions.length === 0}
              title={
                lockedAnnotsetOptions.length === 0
                  ? t("measurement.needLockedAnnotsetTooltip")
                  : t("measurement.newDataset")
              }
              onClick={openCreateModal}
            >
              <Plus className="h-3 w-3" />
              {t("measurement.newShort")}
            </Button>
          }
        />

        {/* Type Filter Strip */}
        <div className="flex items-center gap-1 border-b border-border-subtle px-2.5 py-2">
          {(["all", ...MEASUREMENT_TYPES] as const).map((filter) => {
            const active = typeFilter === filter;
            const label =
              filter === "all"
                ? t("annotations.tabAll")
                : getTypeLabel(filter);
            return (
              <button
                key={filter}
                type="button"
                onClick={() => setTypeFilter(filter)}
                className={`flex-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? "bg-surface-raised text-ink-primary"
                    : "text-ink-muted hover:bg-surface-raised/50 hover:text-ink-secondary"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Locked Review Prerequisite Notice */}
        {lockedAnnotsetOptions.length === 0 && (
          <div className="m-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
            <div className="flex items-start gap-2">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="leading-relaxed">
                  {t("measurement.noLockedAnnotsetsHint")}
                </p>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => onGoToDrawing()}
                >
                  <FileText className="h-3 w-3" />
                  {t("measurement.goToDrawing")}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Dataset List */}
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {filteredDatasets.length === 0 ? (
            <div className="px-2 py-8 text-center text-xs text-ink-subtle">
              {partDatasets.length === 0
                ? t("measurement.noDatasetsYet")
                : t("measurement.noDatasetsInFilter")}
            </div>
          ) : (
            <ul className="space-y-1">
              {filteredDatasets.map((ds) => {
                const isSelected = ds.id === activeDatasetId;
                const revMeta = revisionMetaByKey.get(
                  `${ds.drawingId}::${ds.annotsetId}`,
                );
                const drwLabel =
                  revMeta?.drawing.version?.trim() ||
                  revMeta?.drawing.filename ||
                  "—";
                const revLabel = revMeta?.annotset.name || "—";
                const isEditingName = editingDatasetId === ds.id;

                return (
                  <li key={ds.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (!isEditingName) onSelectDataset(ds.id);
                      }}
                      onDoubleClick={() => {
                        setEditingDatasetId(ds.id);
                        setDraftDatasetName(ds.name);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDatasetMenu({
                          datasetId: ds.id,
                          x: e.clientX,
                          y: e.clientY,
                        });
                      }}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectDataset(ds.id);
                        }
                      }}
                      className={`group flex cursor-pointer flex-col gap-1 rounded-md border px-2.5 py-2 transition-colors ${
                        isSelected
                          ? "border-blue-500/60 bg-surface-raised text-ink-primary"
                          : "border-border-subtle bg-surface-canvas/40 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <Badge tone={getTypeBadgeTone(ds.type)}>
                            {getTypeLabel(ds.type)}
                          </Badge>
                          {isEditingName ? (
                            <input
                              ref={datasetRenameInputRef}
                              type="text"
                              value={draftDatasetName}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setDraftDatasetName(e.target.value)
                              }
                              onBlur={commitDatasetRename}
                              onKeyDown={(e) => {
                                if (e.nativeEvent.isComposing) return;
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitDatasetRename();
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setEditingDatasetId(null);
                                }
                              }}
                              className="min-w-0 flex-1 rounded border border-blue-500/70 bg-surface-chrome px-1 py-0.5 text-xs font-medium text-ink-primary focus:outline-none"
                            />
                          ) : (
                            <span className="truncate text-xs font-medium">
                              {ds.name}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-ink-subtle">
                          {t("measurement.sampleCount", {
                            count: ds.rows.length,
                          })}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1 text-[10px] text-ink-subtle">
                        <span className="flex min-w-0 items-center gap-1 truncate font-mono">
                          <Lock className="h-2.5 w-2.5 shrink-0 text-amber-400" />
                          <span className="truncate">
                            {drwLabel} · {revLabel}
                          </span>
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <SidebarResizeHandle
          edge="right"
          width={leftSidebarWidth}
          minWidth={MEASUREMENT_LEFT_SIDEBAR_CONFIG.minWidth}
          maxWidth={MEASUREMENT_LEFT_SIDEBAR_CONFIG.maxWidth}
          defaultWidth={MEASUREMENT_LEFT_SIDEBAR_CONFIG.defaultWidth}
          onWidthChange={setLeftSidebarWidth}
          ariaLabel={t("common.resizeLeftSidebarAria")}
        />
      </aside>

      {/* Right Main Area */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!activeDataset ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            <EmptyState
              size="lg"
              icon={<Ruler className="h-6 w-6" />}
              title={t("measurement.emptyTitle")}
              description={
                lockedAnnotsetOptions.length === 0
                  ? t("measurement.noLockedAnnotsetsHint")
                  : t("measurement.emptyDesc")
              }
              actions={
                lockedAnnotsetOptions.length === 0 ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onGoToDrawing()}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    {t("measurement.goToDrawing")}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!effectiveCanCreateDataset}
                    onClick={openCreateModal}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t("measurement.newDataset")}
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <>
            {/* Module Sub-Toolbar */}
            <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface-chrome/90 px-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-xs font-semibold text-ink-primary">
                  {activeDataset.name}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {!readOnly && (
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
                      onClick={() => handleInsertRows(null, "below", 1)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t("annotations.addRow")}
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      title={t("annotations.insertRowsTitle")}
                      disabled={gridSelection.selectedRowIds.length === 0}
                      onClick={() => {
                        const ids = gridSelection.selectedRowIds;
                        if (ids.length === 0) return;
                        handleInsertRows(
                          ids[ids.length - 1],
                          "below",
                          ids.length,
                        );
                      }}
                    >
                      <ListPlus className="h-3.5 w-3.5" />
                      {gridSelection.selectedRowIds.length > 1
                        ? t("annotations.insertCount", {
                            count: gridSelection.selectedRowIds.length,
                          })
                        : t("annotations.insert")}
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      title={t("annotations.duplicateRowsTitle")}
                      disabled={gridSelection.selectedRowIds.length === 0}
                      onClick={() =>
                        handleDuplicateRows(gridSelection.selectedRowIds)
                      }
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {gridSelection.selectedRowIds.length > 1
                        ? t("annotations.duplicateCount", {
                            count: gridSelection.selectedRowIds.length,
                          })
                        : t("annotations.duplicate")}
                    </Button>
                    <Button
                      variant="danger"
                      size="xs"
                      disabled={gridSelection.selectedRowIds.length === 0}
                      onClick={() =>
                        handleDeleteRows(gridSelection.selectedRowIds)
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {gridSelection.selectedRowIds.length > 1
                        ? t("annotations.deleteCount", {
                            count: gridSelection.selectedRowIds.length,
                          })
                        : t("annotations.delete")}
                    </Button>
                    <div className="mx-0.5 h-3.5 w-px bg-border-subtle" />
                  </>
                )}
                <IconButton
                  variant="ghost"
                  size="xs"
                  aria-label={
                    detailSidebarOpen
                      ? t("measurement.detailSidebar.collapseAria")
                      : t("measurement.detailSidebar.expandAria")
                  }
                  title={
                    detailSidebarOpen
                      ? t("measurement.detailSidebar.collapseAria")
                      : t("measurement.detailSidebar.expandAria")
                  }
                  onClick={() => setDetailSidebarOpen((prev) => !prev)}
                >
                  {detailSidebarOpen ? (
                    <PanelRightClose className="h-3.5 w-3.5 text-blue-400" />
                  ) : (
                    <PanelRightOpen className="h-3.5 w-3.5" />
                  )}
                </IconButton>
              </div>
            </div>

            {/* Annotation Kind Tabs */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-chrome px-3 py-1.5">
              <div className="flex items-center gap-1 overflow-x-auto">
                {visibleTabs.map((kind) => {
                  const isTabActive = activeKindTab === kind;
                  const colTabKey =
                    kind === "summary" ? "dimensions" : kind;
                  const isPartialScope =
                    colTabKey === "scope"
                      ? inScopePrimaryCount < totalPrimaryCount
                      : columnCounts[colTabKey] < totalColumnCounts[colTabKey];
                  const countText =
                    colTabKey === "scope"
                      ? `${inScopePrimaryCount}/${totalPrimaryCount}`
                      : columnCounts[colTabKey] < totalColumnCounts[colTabKey]
                        ? `${columnCounts[colTabKey]}/${totalColumnCounts[colTabKey]}`
                        : String(columnCounts[colTabKey]);
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => onSelectKindTab(kind)}
                      className={`flex shrink-0 items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                        isTabActive
                          ? "bg-surface-raised text-ink-primary"
                          : "text-ink-muted hover:bg-surface-raised/50 hover:text-ink-secondary"
                      }`}
                    >
                      <span>{getTabLabel(kind)}</span>
                      <span
                        className={`font-mono text-[10px] ${
                          isPartialScope ? "text-blue-400" : "text-ink-subtle"
                        }`}
                      >
                        {countText}
                      </span>
                    </button>
                  );
                })}
              </div>

              <span className="shrink-0 font-mono text-[11px] text-ink-subtle">
                {activeKindTab === "scope"
                  ? t("measurement.scopeSummary", {
                      selected: inScopePrimaryCount,
                      total: totalPrimaryCount,
                    })
                  : t("measurement.gridSummary", {
                      rows: activeDataset.rows.length,
                      cols:
                        activeKindTab === "summary"
                          ? columnCounts.dimensions
                          : visibleMeasurementColumns.length,
                    })}
              </span>
            </div>

            {/* Scope, Summary, Grid, or Empty Kind Notice + Right Detail Sidebar */}
            <div className="flex min-h-0 min-w-0 flex-1">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {activeKindTab === "scope" ? (
                  <MeasurementScopeView
                    datasetId={activeDataset.id}
                    readOnly={!canEditActiveDatasetScope}
                    items={scopeItems}
                    excludedIds={excludedColumnKeySet}
                    scopedDimensionColCount={columnCounts.dimensions}
                    scopedSupplementalColCount={columnCounts.supplemental}
                    onChangeExcludedIds={handleChangeExcludedDimensionIds}
                  />
                ) : activeKindTab === "summary" ? (
                  <MeasurementCpkSummaryView
                    columns={columnsByTab.dimensions}
                    rows={activeDataset.rows}
                    selectedColumnKeys={selectedDetailColumnKeys}
                    onSelectColumns={handleSelectedColumnsChange}
                    onJumpToColumn={handleJumpToDimensionColumn}
                    onConfigureScope={
                      totalPrimaryCount > 0 && canEditActiveDatasetScope
                        ? () => onSelectKindTab("scope")
                        : undefined
                    }
                  />
                ) : visibleMeasurementColumns.length === 0 ? (
                  <div className="flex min-h-0 flex-1 items-center justify-center p-6">
                    <EmptyState
                      size="sm"
                      icon={<Ruler className="h-5 w-5" />}
                      title={t("measurement.noColumnsInKindTitle", {
                        kind: getTabLabel(activeKindTab),
                      })}
                      description={t("measurement.noColumnsInKindDesc")}
                      actions={
                        totalPrimaryCount > 0 && canEditActiveDatasetScope ? (
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => onSelectKindTab("scope")}
                          >
                            {t("measurement.scopeConfigureAction")}
                          </Button>
                        ) : undefined
                      }
                    />
                  </div>
                ) : (
                  <MeasurementGrid
                    datasetId={activeDataset.id}
                    datasetType={activeDataset.type}
                    tabKey={activeKindTab}
                    isActive={isActive}
                    readOnly={readOnly}
                    restoreScrollState={restoreScrollState}
                    onScrollStateChange={onScrollStateChange}
                    attributeColumns={activeDataset.attributeColumns}
                    measurementColumns={visibleMeasurementColumns}
                    rows={activeDataset.rows}
                    onApplyEdits={readOnly ? () => {} : handleApplyEdits}
                    onUndo={readOnly ? () => {} : handleUndo}
                    onRedo={readOnly ? () => {} : handleRedo}
                    onAddAttributeColumn={readOnly ? () => {} : handleOpenAddAttributeModal}
                    onRenameAttributeColumn={handleRenameAttributeColumn}
                    onReorderAttributeColumns={handleReorderAttributeColumns}
                    onDeleteAttributeColumn={handleDeleteAttributeColumn}
                    onInsertRows={readOnly ? undefined : handleInsertRows}
                    onDuplicateRows={readOnly ? undefined : handleDuplicateRows}
                    onDeleteRows={readOnly ? undefined : handleDeleteRows}
                    onSelectionChange={setGridSelection}
                    onViewInDrawing={handleViewInDrawing}
                    onViewInAnnotations={handleViewInAnnotations}
                    onViewSupplementalPoints={handleViewSupplementalPoints}
                    getSupplementalCount={getSupplementalCount}
                    focusColumnKeysRequest={focusColumnKeysRequest}
                    onSelectedColumnsChange={handleSelectedColumnsChange}
                    onNotify={onNotify}
                  />
                )}
              </div>

              <MeasurementDetailSidebar
                open={detailSidebarOpen}
                width={detailSidebarWidth}
                onWidthChange={setDetailSidebarWidth}
                onClose={() => setDetailSidebarOpen(false)}
                datasetType={activeDataset.type}
                drawingId={activeDataset.drawingId}
                selectedColumns={selectedDetailColumns}
                siblingColumns={siblingDetailColumns}
                onSelectColumnKeys={handleSelectDetailColumnKeys}
                rows={activeDataset.rows}
                dimensions={anchoredDimensions}
                onViewInDrawing={handleViewInDrawing}
              />
            </div>
          </>
        )}
      </div>

      {/* Create Dataset Modal */}
      <Modal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title={t("measurement.createModalTitle")}
        icon={<Ruler className="h-4 w-4 text-ink-muted" />}
        size="sm"
      >
        <div className="space-y-4 p-4">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-ink-muted">
              {t("measurement.datasetTypeLabel")}
            </label>
            <div
              role="group"
              className="grid grid-cols-3 gap-1.5 rounded-md border border-border-control bg-surface-canvas p-1"
            >
              {MEASUREMENT_TYPES.map((type) => {
                const selected = newType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      const prevDefault = nextMeasurementDatasetName(
                        partDatasets,
                        newType,
                      );
                      setNewType(type);
                      if (!newName.trim() || newName.trim() === prevDefault) {
                        setNewName(
                          nextMeasurementDatasetName(partDatasets, type),
                        );
                      }
                    }}
                    className={`rounded px-2 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? "bg-surface-hover text-ink-primary"
                        : "text-ink-muted hover:text-ink-secondary"
                    }`}
                  >
                    {getTypeLabel(type)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-ink-muted">
              {t("measurement.datasetNameLabel")}
            </label>
            <Input
              surface="on-chrome"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={nextMeasurementDatasetName(partDatasets, newType)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && selectedLockedKey) {
                  e.preventDefault();
                  handleCreateSubmit();
                }
              }}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-ink-muted">
              {t("measurement.anchorAnnotsetLabel")}
            </label>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border-control bg-surface-canvas p-1.5">
              {lockedAnnotsetOptions.map((opt) => {
                const key = `${opt.drawingId}::${opt.annotsetId}`;
                const selected = selectedLockedKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedLockedKey(key)}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-xs transition-colors ${
                      selected
                        ? "bg-blue-500/15 text-ink-primary ring-1 ring-blue-500/60"
                        : "text-ink-secondary hover:bg-surface-raised"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 font-mono">
                      <Lock className="h-3 w-3 shrink-0 text-amber-400" />
                      <span className="truncate">
                        {opt.drawingLabel} · {opt.annotsetName}
                      </span>
                      {opt.isLatestDrawing && (
                        <Badge tone="warning" className="shrink-0">
                          {t("drawings.latest")}
                        </Badge>
                      )}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-ink-subtle">
                      {t(
                        opt.dimensionCount === 1
                          ? "drawings.dimCountSingular"
                          : "drawings.dimCountPlural",
                        { count: opt.dimensionCount },
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setCreateModalOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!selectedLockedKey}
              onClick={handleCreateSubmit}
            >
              {t("measurement.createAction")}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add Attribute Column Modal */}
      <Modal
        open={addAttrModalOpen}
        onClose={() => setAddAttrModalOpen(false)}
        title={t("measurement.addAttributeColumn")}
        icon={<Columns3 className="h-4 w-4 text-ink-muted" />}
        size="sm"
      >
        <div className="space-y-4 p-4">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-ink-muted">
              {t("measurement.attrColNameLabel")}
            </label>
            <Input
              surface="on-chrome"
              autoFocus
              value={newAttrName}
              onChange={(e) => setNewAttrName(e.target.value)}
              placeholder={t("measurement.attrColNamePlaceholder")}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleConfirmAddAttribute();
                }
              }}
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAddAttrModalOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirmAddAttribute}
            >
              {t("dimensions.add")}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Rebind Review Modal */}
      <Modal
        open={Boolean(rebindSourceDataset)}
        onClose={() => setRebindSourceId(null)}
        title={t("measurement.rebindModalTitle")}
        icon={<RefreshCw className="h-4 w-4 text-ink-muted" />}
        size="md"
      >
        {rebindSourceDataset && (
          <div className="space-y-4 p-4">
            {/* Source Dataset Summary */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-canvas/50 px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Badge tone={getTypeBadgeTone(rebindSourceDataset.type)}>
                  {getTypeLabel(rebindSourceDataset.type)}
                </Badge>
                <span className="truncate font-semibold text-ink-primary">
                  {rebindSourceDataset.name}
                </span>
              </div>
              {rebindSourceAnnotsetMeta && (
                <span className="flex items-center gap-1 font-mono text-[11px] text-ink-muted">
                  <Lock className="h-3 w-3 text-amber-400" />
                  <span>
                    {rebindSourceAnnotsetMeta.drawing.version?.trim() ||
                      rebindSourceAnnotsetMeta.drawing.filename}{" "}
                    · {rebindSourceAnnotsetMeta.annotset.name}
                  </span>
                </span>
              )}
            </div>

            {/* Target Locked Review */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-ink-muted">
                {t("measurement.rebindTargetAnnotsetLabel")}
              </label>
              {rebindTargetOptions.length === 0 ? (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <div className="flex items-start gap-2">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <div className="space-y-2">
                      <p className="leading-relaxed">
                        {t("measurement.rebindNoOtherLockedHint")}
                      </p>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          setRebindSourceId(null);
                          onGoToDrawing();
                        }}
                      >
                        <FileText className="h-3 w-3" />
                        {t("measurement.goToDrawing")}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-border-control bg-surface-canvas p-1.5">
                  {rebindTargetOptions.map((opt) => {
                    const key = `${opt.drawingId}::${opt.annotsetId}`;
                    const selected = rebindTargetKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setRebindTargetKey(key);
                          if (!rebindNameDirty) {
                            setRebindName(
                              `${rebindSourceDataset.name} (${opt.annotsetName})`,
                            );
                          }
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-xs transition-colors ${
                          selected
                            ? "bg-blue-500/15 text-ink-primary ring-1 ring-blue-500/60"
                            : "text-ink-secondary hover:bg-surface-raised"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5 font-mono">
                          <Lock className="h-3 w-3 shrink-0 text-amber-400" />
                          <span className="truncate">
                            {opt.drawingLabel} · {opt.annotsetName}
                          </span>
                          {opt.isLatestDrawing && (
                            <Badge tone="warning" className="shrink-0">
                              {t("drawings.latest")}
                            </Badge>
                          )}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-ink-subtle">
                          {t(
                            opt.dimensionCount === 1
                              ? "drawings.dimCountSingular"
                              : "drawings.dimCountPlural",
                            { count: opt.dimensionCount },
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Editable Copy Name */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-ink-muted">
                {t("measurement.rebindCopyNameLabel")}
              </label>
              <Input
                surface="on-chrome"
                value={rebindName}
                onChange={(e) => {
                  setRebindName(e.target.value);
                  setRebindNameDirty(true);
                }}
                placeholder={`${rebindSourceDataset.name} Rebound`}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter" && rebindTargetKey) {
                    e.preventDefault();
                    handleRebindSubmit();
                  }
                }}
              />
            </div>

            {/* Live Impact Preview */}
            {rebindPreview && (
              <div className="space-y-2.5 rounded-md border border-border-subtle bg-surface-canvas/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-ink-secondary">
                    {t("measurement.rebindImpactTitle")}
                  </span>
                  <div className="flex items-center gap-1.5 font-mono text-[10px]">
                    <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">
                      +{rebindPreview.addedCount}{" "}
                      {t("measurement.rebindAddedShort")}
                    </span>
                    <span className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                      ~{rebindPreview.modifiedCount}{" "}
                      {t("measurement.rebindModifiedShort")}
                    </span>
                    <span className="rounded border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 text-rose-300">
                      -{rebindPreview.removedCount}{" "}
                      {t("measurement.rebindRemovedShort")}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
                  <span className="text-emerald-300">
                    {t("measurement.rebindPreservedCells", {
                      count: rebindPreview.preservedCellCount,
                    })}
                  </span>
                  <span className="text-amber-300">
                    {t("measurement.rebindAffectedCells", {
                      count: rebindPreview.affectedCellCount,
                    })}
                  </span>
                  <span className="text-rose-300">
                    {t("measurement.rebindDeletedCells", {
                      count: rebindPreview.deletedCellCount,
                    })}
                  </span>
                </div>

                {rebindPreview.addedCount === 0 &&
                rebindPreview.modifiedCount === 0 &&
                rebindPreview.removedCount === 0 ? (
                  <p className="text-[11px] text-ink-subtle">
                    {t("measurement.rebindNoChanges")}
                  </p>
                ) : (
                  <div className="max-h-40 space-y-1 overflow-y-auto pr-1 text-[11px]">
                    {rebindPreview.removedColumns.map((item) => (
                      <div
                        key={`rem-${item.oldCol.key}`}
                        className="flex items-center justify-between gap-2 rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="font-mono font-semibold text-rose-300">
                            -
                          </span>
                          <span className="shrink-0 text-[10px] text-ink-muted">
                            {getKindLabel(item.oldCol.kind)}
                          </span>
                          <span className="font-mono font-medium text-ink-primary">
                            {item.oldCol.headerId}
                          </span>
                          <span className="truncate font-mono text-[10px] text-ink-muted">
                            {item.oldCol.specPrimary}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-rose-300">
                          {t("measurement.rebindCellCount", {
                            count: item.populatedCellCount,
                          })}
                        </span>
                      </div>
                    ))}
                    {rebindPreview.modifiedColumns.map((item) => (
                      <div
                        key={`mod-${item.oldCol.key}`}
                        className="flex items-center justify-between gap-2 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="font-mono font-semibold text-amber-300">
                            ~
                          </span>
                          <span className="shrink-0 text-[10px] text-ink-muted">
                            {getKindLabel(item.newCol.kind)}
                          </span>
                          <span className="font-mono font-medium text-ink-primary">
                            {item.newCol.headerId}
                          </span>
                          <span className="truncate font-mono text-[10px] text-amber-200/90">
                            {item.changedFields.join(", ")}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-amber-300">
                          {t("measurement.rebindCellCount", {
                            count: item.populatedCellCount,
                          })}
                        </span>
                      </div>
                    ))}
                    {rebindPreview.addedColumns.map((col) => (
                      <div
                        key={`add-${col.key}`}
                        className="flex items-center justify-between gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="font-mono font-semibold text-emerald-300">
                            +
                          </span>
                          <span className="shrink-0 text-[10px] text-ink-muted">
                            {getKindLabel(col.kind)}
                          </span>
                          <span className="font-mono font-medium text-ink-primary">
                            {col.headerId}
                          </span>
                          <span className="truncate font-mono text-[10px] text-ink-muted">
                            {col.specPrimary}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <p className="text-[11px] text-ink-subtle">
                  {t("measurement.rebindNonDestructiveNote")}
                </p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRebindSourceId(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!rebindTargetKey}
                onClick={handleRebindSubmit}
              >
                {t("measurement.rebindConfirmAction")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Dataset Context Menu */}
      {datasetMenu &&
        (() => {
          const target = partDatasets.find(
            (d) => d.id === datasetMenu.datasetId,
          );
          if (!target) return null;
          const canLifecycle =
            !readOnly &&
            (canManageDatasetLifecycle
              ? canManageDatasetLifecycle(target.id)
              : true);
          const canCollab = Boolean(
            onCollaborateDataset && canCollaborateDataset?.(target.id),
          );
          return (
            <FloatingMenu
              x={datasetMenu.x}
              y={datasetMenu.y}
              role="menu"
              onPointerDown={(e) => e.stopPropagation()}
              className="w-48 rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
            >
              {canCollab && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setDatasetMenu(null);
                      onCollaborateDataset?.(target.id, target.name);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                  >
                    <Users className="h-3.5 w-3.5 text-ink-muted" />
                    {t("collab.menuAction")}
                  </button>
                  <div className="my-1 border-t border-border-subtle" />
                </>
              )}
              <button
                type="button"
                role="menuitem"
                disabled={!canLifecycle}
                onClick={() => {
                  setDatasetMenu(null);
                  setEditingDatasetId(target.id);
                  setDraftDatasetName(target.name);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Pencil className="h-3.5 w-3.5 text-ink-muted" />
                {t("drawings.rename")}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!effectiveCanCreateDataset}
                onClick={() => {
                  setDatasetMenu(null);
                  onDuplicateDataset(target.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <CopyPlus className="h-3.5 w-3.5 text-ink-muted" />
                {t("measurement.duplicateDataset")}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!canLifecycle}
                onClick={() => {
                  setDatasetMenu(null);
                  openRebindModal(target);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5 text-ink-muted" />
                {t("measurement.rebindAnnotsetEllipsis")}
              </button>
              {canLifecycle && (
                <>
                  <div className="my-1 border-t border-border-subtle" />
                  {renderTypeMenuSection(target.id, target.type, () =>
                    setDatasetMenu(null),
                  )}
                </>
              )}
              <div className="my-1 border-t border-border-subtle" />
              <button
                type="button"
                role="menuitem"
                disabled={!canLifecycle}
                onClick={() => {
                  setDatasetMenu(null);
                  onDeleteDataset(target.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("measurement.deleteDataset")}
              </button>
            </FloatingMenu>
          );
        })()}
    </div>
  );
});
