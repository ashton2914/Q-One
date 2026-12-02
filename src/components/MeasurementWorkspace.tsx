import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Columns3,
  CopyPlus,
  FileText,
  Lock,
  Network,
  Pencil,
  Plus,
  Redo2,
  Ruler,
  Trash2,
  Undo2,
} from "lucide-react";
import type {
  AnnotationRevision,
  Dimension,
  DrawingEntry,
  MeasurementDataset,
  MeasurementType,
  Part,
  PointGroup,
} from "../types/project";
import {
  MEASURABLE_ANNOTATION_KINDS,
  MEASUREMENT_TYPES,
  addMeasurementAttributeColumn,
  applyMeasurementCellEdits,
  buildMeasurementColumnsByKind,
  deleteMeasurementAttributeColumn,
  deleteMeasurementSampleRows,
  duplicateMeasurementSampleRows,
  findLockedReviewsForPart,
  insertMeasurementSampleRows,
  nextMeasurementDatasetName,
  renameMeasurementAttributeColumn,
  reorderMeasurementAttributeColumns,
  toggleMeasurementPointAxesExpansion,
  type MeasurableAnnotationKind,
} from "../lib/measurements";
import type { CellEdit } from "../lib/annotationTable";
import { confirmAction } from "../lib/confirm";
import { useI18n } from "../contexts/I18nContext";
import { MeasurementGrid } from "./MeasurementGrid";
import {
  Badge,
  Button,
  EmptyState,
  FloatingMenu,
  IconButton,
  Input,
  Modal,
  PanelHeader,
} from "./ui";

export interface MeasurementWorkspaceProps {
  isActive?: boolean;
  activePart: Part | null;
  drawings: DrawingEntry[];
  dimensions: Dimension[];
  pointGroups: PointGroup[];
  datasets: MeasurementDataset[];
  activeDatasetId: string | null;
  activeKindTab: MeasurableAnnotationKind;
  onSelectDataset: (datasetId: string | null) => void;
  onSelectKindTab: (kind: MeasurableAnnotationKind) => void;
  onCreateDataset: (params: {
    drawingId: string;
    annotationRevisionId: string;
    type: MeasurementType;
    name: string;
  }) => void;
  onUpdateDataset: (dataset: MeasurementDataset) => void;
  onRenameDataset: (datasetId: string, name: string) => void;
  onDuplicateDataset: (datasetId: string) => void;
  onChangeDatasetType: (datasetId: string, nextType: MeasurementType) => void;
  onDeleteDataset: (datasetId: string) => void;
  onGoToProject: () => void;
  onGoToDrawing: (drawingId?: string, revisionId?: string) => void;
  onNotify: (kind: "info" | "error", text: string) => void;
}

const MAX_UNDO_STACK = 40;

type TypeFilter = "all" | MeasurementType;

export const MeasurementWorkspace = memo(function MeasurementWorkspace({
  isActive = true,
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
  onDeleteDataset,
  onGoToProject,
  onGoToDrawing,
  onNotify,
}: MeasurementWorkspaceProps) {
  const { t } = useI18n();
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newType, setNewType] = useState<MeasurementType>("fai");
  const [newName, setNewName] = useState("");
  const [selectedLockedKey, setSelectedLockedKey] = useState("");

  const [addAttrModalOpen, setAddAttrModalOpen] = useState(false);
  const [newAttrName, setNewAttrName] = useState("");

  const [editingDatasetId, setEditingDatasetId] = useState<string | null>(null);
  const [draftDatasetName, setDraftDatasetName] = useState("");
  const datasetRenameInputRef = useRef<HTMLInputElement>(null);

  const [datasetMenu, setDatasetMenu] = useState<{
    datasetId: string;
    x: number;
    y: number;
  } | null>(null);

  const [typeMenu, setTypeMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);

  // Per-dataset undo/redo stacks
  const [undoStack, setUndoStack] = useState<MeasurementDataset[]>([]);
  const [redoStack, setRedoStack] = useState<MeasurementDataset[]>([]);

  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setTypeMenu(null);
  }, [activeDatasetId]);

  useEffect(() => {
    if (!isActive) {
      setDatasetMenu(null);
      setTypeMenu(null);
    }
  }, [isActive]);

  useEffect(() => {
    if (editingDatasetId) {
      datasetRenameInputRef.current?.focus();
      datasetRenameInputRef.current?.select();
    }
  }, [editingDatasetId]);

  useEffect(() => {
    if (!datasetMenu && !typeMenu) return;
    const closeMenus = () => {
      setDatasetMenu(null);
      setTypeMenu(null);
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
  }, [datasetMenu, typeMenu]);

  const lockedReviewOptions = useMemo(
    () => findLockedReviewsForPart(activePart, drawings, dimensions),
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

  // Dimensions & point groups belonging to the active dataset's anchored review
  const anchoredDimensions = useMemo(() => {
    if (!activeDataset) return [];
    return dimensions.filter(
      (d) =>
        (d.drawingId ?? d.marker?.drawingId ?? null) ===
          activeDataset.drawingId &&
        d.annotationRevisionId === activeDataset.annotationRevisionId,
    );
  }, [activeDataset, dimensions]);

  const anchoredPointGroups = useMemo(() => {
    if (!activeDataset) return [];
    return pointGroups.filter(
      (g) =>
        g.drawingId === activeDataset.drawingId &&
        g.annotationRevisionId === activeDataset.annotationRevisionId,
    );
  }, [activeDataset, pointGroups]);

  const columnsByKind = useMemo(
    () =>
      buildMeasurementColumnsByKind(
        anchoredDimensions,
        anchoredPointGroups,
        activeDataset?.expandedPointAxisIds,
      ),
    [
      anchoredDimensions,
      anchoredPointGroups,
      activeDataset?.expandedPointAxisIds,
    ],
  );

  const columnCounts = useMemo(
    () => ({
      linear: columnsByKind.linear.length,
      gdt: columnsByKind.gdt.length,
      non_dimensional: columnsByKind.non_dimensional.length,
      point: columnsByKind.point.length,
    }),
    [columnsByKind],
  );

  const visibleMeasurementColumns = columnsByKind[activeKindTab];

  const revisionMetaByKey = useMemo(() => {
    const map = new Map<
      string,
      { drawing: DrawingEntry; revision: AnnotationRevision }
    >();
    for (const drawing of drawings) {
      for (const revision of drawing.annotationRevisions ?? []) {
        map.set(`${drawing.id}::${revision.id}`, { drawing, revision });
      }
    }
    return map;
  }, [drawings]);

  const anchoredReviewMeta = useMemo(() => {
    if (!activeDataset) return null;
    return (
      revisionMetaByKey.get(
        `${activeDataset.drawingId}::${activeDataset.annotationRevisionId}`,
      ) ?? null
    );
  }, [activeDataset, revisionMetaByKey]);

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
        case "non_dimensional":
          return t("annotations.kindNonDimensional");
        case "point":
          return t("annotations.kindPoint");
      }
    },
    [t],
  );

  const openCreateModal = () => {
    const defaultType: MeasurementType =
      typeFilter === "all" ? "fai" : typeFilter;
    setNewType(defaultType);
    setNewName(nextMeasurementDatasetName(partDatasets, defaultType));
    if (lockedReviewOptions.length > 0) {
      const first = lockedReviewOptions[0];
      setSelectedLockedKey(`${first.drawingId}::${first.revisionId}`);
    } else {
      setSelectedLockedKey("");
    }
    setCreateModalOpen(true);
  };

  const handleCreateSubmit = () => {
    const [drawingId, annotationRevisionId] = selectedLockedKey.split("::");
    if (!drawingId || !annotationRevisionId) return;
    onCreateDataset({
      drawingId,
      annotationRevisionId,
      type: newType,
      name:
        newName.trim() || nextMeasurementDatasetName(partDatasets, newType),
    });
    setCreateModalOpen(false);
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

  const handleTogglePointAxes = useCallback(
    (pointDimensionId: string) => {
      const current = activeDatasetRef.current;
      if (!current) return;
      commitDatasetChange(
        toggleMeasurementPointAxesExpansion(current, pointDimensionId),
      );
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
      <aside className="flex w-[280px] shrink-0 flex-col border-r border-border-subtle bg-surface-chrome">
        <PanelHeader
          title={t("measurement.panelTitle")}
          count={partDatasets.length}
          actions={
            <Button
              variant="secondary"
              size="xs"
              disabled={lockedReviewOptions.length === 0}
              title={
                lockedReviewOptions.length === 0
                  ? t("measurement.needLockedReviewTooltip")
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
        {lockedReviewOptions.length === 0 && (
          <div className="m-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
            <div className="flex items-start gap-2">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="leading-relaxed">
                  {t("measurement.noLockedReviewsHint")}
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
                  `${ds.drawingId}::${ds.annotationRevisionId}`,
                );
                const drwLabel =
                  revMeta?.drawing.version?.trim() ||
                  revMeta?.drawing.filename ||
                  "—";
                const revLabel = revMeta?.revision.name || "—";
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
                        setTypeMenu(null);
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
                lockedReviewOptions.length === 0
                  ? t("measurement.noLockedReviewsHint")
                  : t("measurement.emptyDesc")
              }
              actions={
                lockedReviewOptions.length === 0 ? (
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
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDatasetMenu(null);
                    if (typeMenu) {
                      setTypeMenu(null);
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    setTypeMenu({ x: rect.left, y: rect.bottom + 4 });
                  }}
                  aria-haspopup="menu"
                  aria-expanded={Boolean(typeMenu)}
                  aria-label={t("measurement.changeTypeTooltip")}
                  title={t("measurement.changeTypeTooltip")}
                  className="inline-flex shrink-0 cursor-pointer items-center rounded-full transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70"
                >
                  <Badge
                    tone={getTypeBadgeTone(activeDataset.type)}
                    className="cursor-pointer transition-all hover:brightness-110"
                  >
                    <span>{getTypeLabel(activeDataset.type)}</span>
                    <ChevronDown className="h-2.5 w-2.5 opacity-80" />
                  </Badge>
                </button>
                <span className="truncate text-xs font-semibold text-ink-primary">
                  {activeDataset.name}
                </span>
                {anchoredReviewMeta && (
                  <button
                    type="button"
                    onClick={() =>
                      onGoToDrawing(
                        activeDataset.drawingId,
                        activeDataset.annotationRevisionId,
                      )
                    }
                    title={t("measurement.openAnchoredReviewTooltip")}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-200 transition-colors hover:bg-amber-500/20"
                  >
                    <Lock className="h-2.5 w-2.5 text-amber-400" />
                    <span>
                      {anchoredReviewMeta.drawing.version?.trim() ||
                        anchoredReviewMeta.drawing.filename}{" "}
                      · {anchoredReviewMeta.revision.name}
                    </span>
                  </button>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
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
                <div className="mx-0.5 h-4 w-px bg-border-subtle" />
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={handleOpenAddAttributeModal}
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  {t("measurement.addAttributeColumn")}
                </Button>
                <Button
                  variant="primary"
                  size="xs"
                  onClick={() => handleInsertRows(null, "below", 1)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("measurement.addSampleRow")}
                </Button>
              </div>
            </div>

            {/* Annotation Kind Tabs */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-chrome px-3 py-1.5">
              <div className="flex items-center gap-1 overflow-x-auto">
                {MEASURABLE_ANNOTATION_KINDS.map((kind) => {
                  const count = columnCounts[kind];
                  const isTabActive = activeKindTab === kind;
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
                      <span>{getKindLabel(kind)}</span>
                      <span className="font-mono text-[10px] text-ink-subtle">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <span className="shrink-0 font-mono text-[11px] text-ink-subtle">
                {t("measurement.gridSummary", {
                  rows: activeDataset.rows.length,
                  cols: visibleMeasurementColumns.length,
                })}
              </span>
            </div>

            {/* Grid or Empty Kind Notice */}
            {visibleMeasurementColumns.length === 0 ? (
              <div className="flex min-h-0 flex-1 items-center justify-center p-6">
                <EmptyState
                  size="sm"
                  icon={<Ruler className="h-5 w-5" />}
                  title={t("measurement.noColumnsInKindTitle", {
                    kind: getKindLabel(activeKindTab),
                  })}
                  description={t("measurement.noColumnsInKindDesc")}
                />
              </div>
            ) : (
              <MeasurementGrid
                datasetId={activeDataset.id}
                isActive={isActive}
                attributeColumns={activeDataset.attributeColumns}
                measurementColumns={visibleMeasurementColumns}
                rows={activeDataset.rows}
                onApplyEdits={handleApplyEdits}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onAddAttributeColumn={handleOpenAddAttributeModal}
                onRenameAttributeColumn={handleRenameAttributeColumn}
                onReorderAttributeColumns={handleReorderAttributeColumns}
                onDeleteAttributeColumn={handleDeleteAttributeColumn}
                onInsertRows={handleInsertRows}
                onDuplicateRows={handleDuplicateRows}
                onDeleteRows={handleDeleteRows}
                onTogglePointAxes={handleTogglePointAxes}
                onNotify={onNotify}
              />
            )}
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
              {t("measurement.anchorReviewLabel")}
            </label>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border-control bg-surface-canvas p-1.5">
              {lockedReviewOptions.map((opt) => {
                const key = `${opt.drawingId}::${opt.revisionId}`;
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
                        {opt.drawingLabel} · {opt.revisionName}
                      </span>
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

      {/* Sub-Toolbar Dataset Type Switcher Menu */}
      {typeMenu && activeDataset && (
        <FloatingMenu
          x={typeMenu.x}
          y={typeMenu.y}
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          className="w-40 rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
        >
          {renderTypeMenuSection(
            activeDataset.id,
            activeDataset.type,
            () => setTypeMenu(null),
            "px-2.5",
          )}
        </FloatingMenu>
      )}

      {/* Dataset Context Menu */}
      {datasetMenu &&
        (() => {
          const target = partDatasets.find(
            (d) => d.id === datasetMenu.datasetId,
          );
          if (!target) return null;
          return (
            <FloatingMenu
              x={datasetMenu.x}
              y={datasetMenu.y}
              role="menu"
              onPointerDown={(e) => e.stopPropagation()}
              className="w-48 rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setDatasetMenu(null);
                  setEditingDatasetId(target.id);
                  setDraftDatasetName(target.name);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
              >
                <Pencil className="h-3.5 w-3.5 text-ink-muted" />
                {t("drawings.rename")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setDatasetMenu(null);
                  onDuplicateDataset(target.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
              >
                <CopyPlus className="h-3.5 w-3.5 text-ink-muted" />
                {t("measurement.duplicateDataset")}
              </button>
              <div className="my-1 border-t border-border-subtle" />
              {renderTypeMenuSection(target.id, target.type, () =>
                setDatasetMenu(null),
              )}
              <div className="my-1 border-t border-border-subtle" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setDatasetMenu(null);
                  onDeleteDataset(target.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 hover:text-rose-300"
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
