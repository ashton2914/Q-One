import { memo, useEffect, useMemo, useState } from "react";
import {
  CopyPlus,
  DraftingCompass,
  FileText,
  Lock,
  MoreHorizontal,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import type {
  Dimension,
  DrawingEntry,
  MetrologyDesign,
  MetrologySubModule,
  Part,
} from "../types/project";
import {
  findLockedAnnotsetsForPart,
  resolveAnnotsetById,
} from "../lib/measurements";
import {
  collectEntryCircles,
  collectEntryEllipses,
  collectEntryLines,
  collectEntryPoints,
  getMetrologyDimensionsForAnnotset,
  getMetrologyEntryStatus,
  getOrCreateMetrologyDimensionEntry,
  nextMetrologyDesignName,
  previewMetrologyDesignRebind,
  updateMetrologyDimensionEntry,
} from "../lib/metrology";
import {
  buildMetrologyMentionCandidates,
  type MetrologyMentionCandidate,
} from "../lib/metrologyMentions";
import { MetrologyProcessQuadrant } from "./MetrologyProcessQuadrant";
import {
  MetrologyFigureQuadrant,
  type MetrologyFigureHighlightRequest,
} from "./MetrologyFigureQuadrant";
import { confirmAction } from "../lib/confirm";
import { useI18n } from "../contexts/I18nContext";
import { getAnnotationKind } from "../lib/annotations";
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

export interface MetrologyWorkspaceProps {
  activePart: Part | null;
  drawings: DrawingEntry[];
  dimensions: Dimension[];
  designs: MetrologyDesign[];
  activeDesignId: string | null;
  activeSubModule: MetrologySubModule;
  activeDimensionId: string | null;
  onSelectDesign: (designId: string | null) => void;
  onSelectSubModule: (subModule: MetrologySubModule) => void;
  onSelectDimension: (dimensionId: string | null) => void;
  onCreateDesign: (params: {
    drawingId: string;
    annotsetId: string;
    name: string;
  }) => void;
  onUpdateDesign: (design: MetrologyDesign) => void;
  onRenameDesign: (designId: string, name: string) => void;
  onDuplicateDesign: (designId: string) => void;
  onRebindDesign: (params: {
    sourceDesignId: string;
    targetDrawingId: string;
    targetAnnotsetId: string;
    name: string;
  }) => void;
  onDeleteDesign: (designId: string) => void;
  onImportImageFile: (file: File) => Promise<string | null>;
  onGoToProject: () => void;
  onGoToDrawing: (drawingId?: string, annotsetId?: string) => void;
  onNotify?: (kind: "info" | "error", text: string) => void;
}

export const MetrologyWorkspace = memo(function MetrologyWorkspace({
  activePart,
  drawings,
  dimensions,
  designs,
  activeDesignId,
  activeSubModule,
  activeDimensionId,
  onSelectDesign,
  onSelectSubModule,
  onSelectDimension,
  onCreateDesign,
  onUpdateDesign,
  onRenameDesign,
  onDuplicateDesign,
  onRebindDesign,
  onDeleteDesign,
  onImportImageFile,
  onGoToProject,
  onGoToDrawing,
  onNotify,
}: MetrologyWorkspaceProps) {
  const { t } = useI18n();

  const partDesigns = useMemo(
    () =>
      activePart
        ? designs.filter((d) => d.partId === activePart.id)
        : [],
    [activePart, designs],
  );

  const lockedAnnotsets = useMemo(
    () => findLockedAnnotsetsForPart(activePart, drawings, dimensions),
    [activePart, dimensions, drawings],
  );

  const activeDesign = useMemo(
    () =>
      partDesigns.find((d) => d.id === activeDesignId) ??
      partDesigns[0] ??
      null,
    [activeDesignId, partDesigns],
  );

  // Sync activeDesignId if current selection fell outside partDesigns
  useEffect(() => {
    if (activeDesign && activeDesign.id !== activeDesignId) {
      onSelectDesign(activeDesign.id);
    } else if (!activeDesign && activeDesignId !== null) {
      onSelectDesign(null);
    }
  }, [activeDesign, activeDesignId, onSelectDesign]);

  const boundMeta = useMemo(() => {
    if (!activeDesign) return null;
    return resolveAnnotsetById(
      drawings,
      activeDesign.drawingId,
      activeDesign.annotsetId,
    );
  }, [activeDesign, drawings]);

  const scopedDimensions = useMemo(() => {
    if (!activeDesign) return [];
    return getMetrologyDimensionsForAnnotset(
      dimensions,
      activeDesign.drawingId,
      activeDesign.annotsetId,
    );
  }, [activeDesign, dimensions]);

  const [dimSearch, setDimSearch] = useState("");
  const filteredDimensions = useMemo(() => {
    const q = dimSearch.trim().toLowerCase();
    if (!q) return scopedDimensions;
    return scopedDimensions.filter((d) => {
      const hay = `#${d.balloonNumber} ${d.name} ${d.nominal} ${d.notes}`.toLowerCase();
      return hay.includes(q);
    });
  }, [dimSearch, scopedDimensions]);

  const activeDimension = useMemo(
    () =>
      scopedDimensions.find((d) => d.id === activeDimensionId) ??
      scopedDimensions[0] ??
      null,
    [activeDimensionId, scopedDimensions],
  );

  useEffect(() => {
    if (activeDimension && activeDimension.id !== activeDimensionId) {
      onSelectDimension(activeDimension.id);
    } else if (!activeDimension && activeDimensionId !== null) {
      onSelectDimension(null);
    }
  }, [activeDimension, activeDimensionId, onSelectDimension]);

  // Create Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [createAnnotKey, setCreateAnnotKey] = useState("");
  const [createName, setCreateName] = useState("");

  const openCreateModal = () => {
    const first = lockedAnnotsets[0];
    setCreateAnnotKey(first ? `${first.drawingId}::${first.annotsetId}` : "");
    setCreateName(nextMetrologyDesignName(partDesigns));
    setCreateOpen(true);
  };

  // Rebind Modal State
  const [rebindOpen, setRebindOpen] = useState(false);
  const [rebindAnnotKey, setRebindAnnotKey] = useState("");
  const [rebindName, setRebindName] = useState("");

  const rebindTargetOptions = useMemo(() => {
    if (!activeDesign) return [];
    return lockedAnnotsets.filter(
      (opt) =>
        !(
          opt.drawingId === activeDesign.drawingId &&
          opt.annotsetId === activeDesign.annotsetId
        ),
    );
  }, [activeDesign, lockedAnnotsets]);

  const openRebindModal = () => {
    if (!activeDesign) return;
    const first = rebindTargetOptions[0];
    setRebindAnnotKey(first ? `${first.drawingId}::${first.annotsetId}` : "");
    setRebindName(`${activeDesign.name} Rebound`);
    setRebindOpen(true);
  };

  const rebindPreview = useMemo(() => {
    if (!rebindOpen || !activeDesign || !rebindAnnotKey) return null;
    const [targetDrawingId, targetAnnotsetId] = rebindAnnotKey.split("::");
    if (!targetDrawingId || !targetAnnotsetId) return null;
    return previewMetrologyDesignRebind({
      source: activeDesign,
      sourceDimensions: dimensions,
      targetDimensions: dimensions,
      targetDrawingId,
      targetAnnotsetId,
    });
  }, [activeDesign, dimensions, rebindAnnotKey, rebindOpen]);

  // Design Rename & Context Menu State
  const [renamingDesignId, setRenamingDesignId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [menuState, setMenuState] = useState<{
    designId: string;
    x: number;
    y: number;
  } | null>(null);

  const menuDesign = useMemo(
    () =>
      menuState
        ? partDesigns.find((d) => d.id === menuState.designId) ?? null
        : null,
    [menuState, partDesigns],
  );

  useEffect(() => {
    if (!menuState) return;
    const onPointerDown = () => setMenuState(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuState(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuState]);

  const handleDeleteDesign = async (design: MetrologyDesign) => {
    const ok = await confirmAction(
      t("metrology.confirmDeleteDesign", { name: design.name }),
      { title: t("metrology.deleteDesignTitle"), kind: "warning" },
    );
    if (!ok) return;
    onDeleteDesign(design.id);
  };

  const currentEntry = useMemo(() => {
    if (!activeDesign || !activeDimension) return null;
    return getOrCreateMetrologyDimensionEntry(activeDesign, activeDimension.id);
  }, [activeDesign, activeDimension]);

  const allDimensionPoints = useMemo(
    () => (currentEntry ? collectEntryPoints(currentEntry) : []),
    [currentEntry],
  );
  const allDimensionLines = useMemo(
    () => (currentEntry ? collectEntryLines(currentEntry) : []),
    [currentEntry],
  );
  const allDimensionCircles = useMemo(
    () => (currentEntry ? collectEntryCircles(currentEntry) : []),
    [currentEntry],
  );
  const allDimensionEllipses = useMemo(
    () => (currentEntry ? collectEntryEllipses(currentEntry) : []),
    [currentEntry],
  );

  const mentionCandidates = useMemo(
    () =>
      buildMetrologyMentionCandidates({
        entry: currentEntry,
        scopedDimensions,
      }),
    [currentEntry, scopedDimensions],
  );

  const [highlightState, setHighlightState] = useState<{
    figureMode: "lab" | "gage";
    request: MetrologyFigureHighlightRequest;
  } | null>(null);

  const handleClickMtdMention = (
    candidate: Extract<MetrologyMentionCandidate, { group: "mtd" }>,
  ) => {
    setHighlightState((prev) => ({
      figureMode: candidate.figureMode,
      request: {
        figureId: candidate.figureId,
        elementKind: candidate.elementKind,
        elementId: candidate.elementId,
        key: (prev?.request.key ?? 0) + 1,
      },
    }));
  };

  const handleClickAnnotMention = (dimensionId: string) => {
    onSelectDimension(dimensionId);
  };

  const handleUpdateCurrentEntry = (
    updater: (
      entry: NonNullable<typeof currentEntry>,
    ) => NonNullable<typeof currentEntry>,
  ) => {
    if (!activeDesign || !activeDimension) return;
    onUpdateDesign(
      updateMetrologyDimensionEntry(activeDesign, activeDimension.id, updater),
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface-canvas">
      {/* Top Sub-Toolbar */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border-subtle bg-surface-chrome/90 px-3">
        <div className="flex items-center gap-3">
          {/* Sub-Module Switcher (Design + reserved Verification / MSA) */}
          <div
            role="group"
            aria-label={t("metrology.subModulesLabel")}
            className="flex items-center rounded-md border border-border-subtle bg-surface-canvas p-0.5 text-xs"
          >
            <button
              type="button"
              aria-pressed={activeSubModule === "design"}
              onClick={() => onSelectSubModule("design")}
              className={`rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                activeSubModule === "design"
                  ? "bg-surface-raised text-ink-primary"
                  : "text-ink-muted hover:text-ink-secondary"
              }`}
            >
              {t("metrology.subDesign")}
            </button>
            <button
              type="button"
              aria-pressed={activeSubModule === "verification"}
              onClick={() => onSelectSubModule("verification")}
              className={`flex items-center gap-1 rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                activeSubModule === "verification"
                  ? "bg-surface-raised text-ink-primary"
                  : "text-ink-subtle hover:text-ink-secondary"
              }`}
            >
              {t("metrology.subVerification")}
            </button>
            <button
              type="button"
              aria-pressed={activeSubModule === "msa"}
              onClick={() => onSelectSubModule("msa")}
              className={`flex items-center gap-1 rounded px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                activeSubModule === "msa"
                  ? "bg-surface-raised text-ink-primary"
                  : "text-ink-subtle hover:text-ink-secondary"
              }`}
            >
              {t("metrology.subMsa")}
            </button>
          </div>

          {activeDesign && boundMeta && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-medium text-ink-primary">
                {activeDesign.name}
              </span>
              <Badge tone="neutral" className="font-mono text-[10px]">
                <Lock className="mr-1 h-2.5 w-2.5 text-emerald-400" />
                {boundMeta.drawing.version?.trim() || boundMeta.drawing.filename}{" "}
                / {boundMeta.annotset.name}
              </Badge>
            </div>
          )}
        </div>

        {activeDesign && activeSubModule === "design" && (
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              disabled={rebindTargetOptions.length === 0}
              onClick={openRebindModal}
              title={t("metrology.rebindTooltip")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t("metrology.rebind")}
            </Button>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => onDuplicateDesign(activeDesign.id)}
            >
              <CopyPlus className="h-3.5 w-3.5" />
              {t("metrology.duplicate")}
            </Button>
          </div>
        )}
      </div>

      {/* Main Content Body */}
      {!activePart ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <EmptyState
            icon={<Network className="h-6 w-6" />}
            title={t("metrology.noPartTitle")}
            description={t("metrology.noPartDescription")}
            actions={
              <Button variant="primary" size="sm" onClick={onGoToProject}>
                <Network className="h-4 w-4" />
                {t("metrology.goToProject")}
              </Button>
            }
          />
        </div>
      ) : activeSubModule !== "design" ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <EmptyState
            icon={<DraftingCompass className="h-6 w-6" />}
            title={
              activeSubModule === "verification"
                ? t("metrology.subVerification")
                : t("metrology.subMsa")
            }
            description={t("metrology.subModuleReservedDescription")}
            actions={
              <Button
                variant="primary"
                size="sm"
                onClick={() => onSelectSubModule("design")}
              >
                {t("metrology.backToDesign")}
              </Button>
            }
          />
        </div>
      ) : lockedAnnotsets.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <EmptyState
            icon={<Lock className="h-6 w-6" />}
            title={t("metrology.noLockedAnnotsetTitle")}
            description={t("metrology.noLockedAnnotsetDescription")}
            actions={
              <Button
                variant="primary"
                size="sm"
                onClick={() => onGoToDrawing()}
              >
                <FileText className="h-4 w-4" />
                {t("metrology.goToDrawing")}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {/* Left Sidebar (356px) */}
          <aside className="flex w-[356px] shrink-0 flex-col border-r border-border-subtle bg-surface-chrome">
            {/* Upper: Metrology Designs List */}
            <div className="flex max-h-56 shrink-0 flex-col border-b border-border-subtle">
              <PanelHeader
                title={t("metrology.designsListTitle")}
                count={partDesigns.length}
                actions={
                  <Button
                    variant="primary"
                    size="xs"
                    onClick={openCreateModal}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t("metrology.newDesign")}
                  </Button>
                }
              />
              <div className="flex flex-col gap-0.5 overflow-y-auto px-2 py-1.5">
                {partDesigns.map((design) => {
                  const isSel = activeDesign?.id === design.id;
                  const meta = resolveAnnotsetById(
                    drawings,
                    design.drawingId,
                    design.annotsetId,
                  );
                  const isRenaming = renamingDesignId === design.id;
                  return (
                    <div
                      key={design.id}
                      className={`group flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                        isSel
                          ? "bg-surface-raised text-ink-primary"
                          : "text-ink-secondary hover:bg-surface-canvas"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectDesign(design.id)}
                        className="flex min-w-0 flex-1 flex-col items-start text-left"
                      >
                        {isRenaming ? (
                          <input
                            autoFocus
                            value={renameValue}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onBlur={() => {
                              if (renameValue.trim()) {
                                onRenameDesign(design.id, renameValue.trim());
                              }
                              setRenamingDesignId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing) return;
                              if (e.key === "Enter") {
                                if (renameValue.trim()) {
                                  onRenameDesign(design.id, renameValue.trim());
                                }
                                setRenamingDesignId(null);
                              }
                              if (e.key === "Escape") {
                                setRenamingDesignId(null);
                              }
                            }}
                            className="w-full rounded border border-border-focus bg-surface-canvas px-1 py-0.5 text-xs text-ink-primary outline-none"
                          />
                        ) : (
                          <span className="w-full truncate font-medium">
                            {design.name}
                          </span>
                        )}
                        <span className="w-full truncate font-mono text-[10px] text-ink-subtle">
                          {meta
                            ? `${meta.drawing.version?.trim() || meta.drawing.filename} / ${meta.annotset.name}`
                            : design.annotsetId}
                        </span>
                      </button>

                      <IconButton
                        variant="ghost"
                        size="xs"
                        aria-label={t("metrology.designActions")}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (menuState?.designId === design.id) {
                            setMenuState(null);
                            return;
                          }
                          const rect = e.currentTarget.getBoundingClientRect();
                          setMenuState({
                            designId: design.id,
                            x: rect.right,
                            y: rect.bottom + 4,
                          });
                        }}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </IconButton>
                    </div>
                  );
                })}
                {partDesigns.length === 0 && (
                  <div className="px-2 py-3 text-center text-xs text-ink-subtle">
                    {t("metrology.noDesignsYet")}
                  </div>
                )}
              </div>
            </div>

            {/* Lower: Scoped Dimension Selector */}
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2">
                <span className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                  {t("metrology.dimensionsTitle")}
                </span>
                <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                  {scopedDimensions.length}
                </span>
              </div>

              {activeDesign && (
                <div className="border-b border-border-subtle px-2.5 py-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                    <Input
                      surface="on-chrome"
                      value={dimSearch}
                      onChange={(e) => setDimSearch(e.target.value)}
                      placeholder={t("metrology.searchDimensions")}
                      className="pl-7"
                    />
                  </div>
                </div>
              )}

              <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2">
                {filteredDimensions.map((dim) => {
                  const isSel = activeDimension?.id === dim.id;
                  const kind = getAnnotationKind(dim);
                  const entry = activeDesign?.entries[dim.id];
                  const status = getMetrologyEntryStatus(entry);
                  return (
                    <button
                      key={dim.id}
                      type="button"
                      onClick={() => onSelectDimension(dim.id)}
                      className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left transition-colors ${
                        isSel
                          ? "border-blue-500/60 bg-surface-raised text-ink-primary"
                          : "border-transparent text-ink-secondary hover:bg-surface-canvas"
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="shrink-0 rounded border border-border-control bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] text-ink-primary">
                          #{dim.balloonNumber}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium">
                            {dim.name.trim() || dim.nominal || `Dim #${dim.balloonNumber}`}
                          </div>
                          <div className="flex items-center gap-1.5 font-mono text-[10px] text-ink-subtle">
                            <span className="uppercase">{kind}</span>
                            {dim.nominal && <span>{dim.nominal}{dim.unit}</span>}
                          </div>
                        </div>
                      </div>

                      {/* Status Dots: Lab / Gage / Needs Review */}
                      <div className="flex shrink-0 items-center gap-1">
                        {status.needsReviewCount > 0 && (
                          <span
                            title={t("metrology.rebindNeedsReview")}
                            className="h-2 w-2 rounded-full bg-amber-400"
                          />
                        )}
                        {status.hasLab && (
                          <span
                            title="Lab"
                            className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                          />
                        )}
                        {status.hasGage && (
                          <span
                            title="Gage"
                            className="h-1.5 w-1.5 rounded-full bg-sky-400"
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {/* Right Main 4-Quadrant Workspace */}
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            {!activeDesign ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState
                  icon={<DraftingCompass className="h-6 w-6" />}
                  title={t("metrology.noDesignSelectedTitle")}
                  description={t("metrology.noDesignSelectedDescription")}
                  actions={
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={openCreateModal}
                    >
                      <Plus className="h-4 w-4" />
                      {t("metrology.newDesign")}
                    </Button>
                  }
                />
              </div>
            ) : !activeDimension || !currentEntry ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState
                  icon={<FileText className="h-6 w-6" />}
                  title={t("metrology.noDimensionsTitle")}
                  description={t("metrology.noDimensionsDescription")}
                />
              </div>
            ) : (
              <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-px bg-border-subtle">
                {/* Top-Left: Lab Measurement Process */}
                <MetrologyProcessQuadrant
                  mode="lab"
                  value={currentEntry.lab}
                  mentionCandidates={mentionCandidates}
                  onClickMtdMention={handleClickMtdMention}
                  onClickAnnotMention={handleClickAnnotMention}
                  onChange={(nextLab) =>
                    handleUpdateCurrentEntry((e) => ({ ...e, lab: nextLab }))
                  }
                />

                {/* Top-Right: Shop-Floor Gage Process */}
                <MetrologyProcessQuadrant
                  mode="gage"
                  value={currentEntry.gage}
                  mentionCandidates={mentionCandidates}
                  onClickMtdMention={handleClickMtdMention}
                  onClickAnnotMention={handleClickAnnotMention}
                  onChange={(nextGage) =>
                    handleUpdateCurrentEntry((e) => ({ ...e, gage: nextGage }))
                  }
                />

                {/* Bottom-Left: Lab Drawings / Figures */}
                <MetrologyFigureQuadrant
                  mode="lab"
                  figures={currentEntry.labFigures}
                  dimension={activeDimension}
                  boundDrawingId={activeDesign.drawingId}
                  allDimensionPoints={allDimensionPoints}
                  allDimensionLines={allDimensionLines}
                  allDimensionCircles={allDimensionCircles}
                  allDimensionEllipses={allDimensionEllipses}
                  highlightRequest={
                    highlightState?.figureMode === "lab"
                      ? highlightState.request
                      : null
                  }
                  onChangeFigures={(nextFigs) =>
                    handleUpdateCurrentEntry((e) => ({
                      ...e,
                      labFigures: nextFigs,
                    }))
                  }
                  onImportImageFile={onImportImageFile}
                  onNotify={onNotify}
                />

                {/* Bottom-Right: Gage Schematic / Figures */}
                <MetrologyFigureQuadrant
                  mode="gage"
                  figures={currentEntry.gageFigures}
                  dimension={activeDimension}
                  boundDrawingId={activeDesign.drawingId}
                  allDimensionPoints={allDimensionPoints}
                  allDimensionLines={allDimensionLines}
                  allDimensionCircles={allDimensionCircles}
                  allDimensionEllipses={allDimensionEllipses}
                  highlightRequest={
                    highlightState?.figureMode === "gage"
                      ? highlightState.request
                      : null
                  }
                  onChangeFigures={(nextFigs) =>
                    handleUpdateCurrentEntry((e) => ({
                      ...e,
                      gageFigures: nextFigs,
                    }))
                  }
                  onImportImageFile={onImportImageFile}
                  onNotify={onNotify}
                />
              </div>
            )}
          </main>
        </div>
      )}

      {/* Portal Floating Menu for Design Actions */}
      {menuState && menuDesign && (
        <FloatingMenu
          x={menuState.x}
          y={menuState.y}
          onPointerDown={(e) => e.stopPropagation()}
          className="w-44 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              setRenamingDesignId(menuDesign.id);
              setRenameValue(menuDesign.name);
              setMenuState(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <Pencil className="h-3.5 w-3.5" />
            {t("metrology.rename")}
          </button>
          <button
            type="button"
            onClick={() => {
              onDuplicateDesign(menuDesign.id);
              setMenuState(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <CopyPlus className="h-3.5 w-3.5" />
            {t("metrology.duplicate")}
          </button>
          <button
            type="button"
            disabled={rebindTargetOptions.length === 0}
            onClick={() => {
              onSelectDesign(menuDesign.id);
              setMenuState(null);
              openRebindModal();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t("metrology.rebind")}
          </button>
          <div className="my-1 border-t border-border-subtle" />
          <button
            type="button"
            onClick={() => {
              const target = menuDesign;
              setMenuState(null);
              void handleDeleteDesign(target);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-rose-400 hover:bg-rose-950/50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t("metrology.delete")}
          </button>
        </FloatingMenu>
      )}

      {/* Create Metrology Design Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("metrology.createModalTitle")}
        icon={<DraftingCompass className="h-4 w-4 text-ink-muted" />}
        size="sm"
      >
        <div className="flex flex-col gap-3 p-4">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-ink-muted">
              {t("metrology.designName")}
            </span>
            <Input
              surface="on-chrome"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-ink-muted">
              {t("metrology.boundAnnotset")}
            </span>
            <select
              value={createAnnotKey}
              onChange={(e) => setCreateAnnotKey(e.target.value)}
              className="h-8 rounded border border-border-control bg-surface-canvas px-2 font-mono text-xs text-ink-primary outline-none focus:border-border-focus"
            >
              {lockedAnnotsets.map((opt) => (
                <option
                  key={`${opt.drawingId}::${opt.annotsetId}`}
                  value={`${opt.drawingId}::${opt.annotsetId}`}
                >
                  {opt.drawingLabel} / {opt.annotsetName} ({opt.dimensionCount})
                </option>
              ))}
            </select>
          </label>
          <div className="mt-2 flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCreateOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!createAnnotKey}
              onClick={() => {
                const [drawingId, annotsetId] = createAnnotKey.split("::");
                if (!drawingId || !annotsetId) return;
                onCreateDesign({
                  drawingId,
                  annotsetId,
                  name: createName,
                });
                setCreateOpen(false);
              }}
            >
              {t("metrology.createConfirm")}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Rebind Metrology Design Modal */}
      <Modal
        open={rebindOpen}
        onClose={() => setRebindOpen(false)}
        title={t("metrology.rebindModalTitle")}
        icon={<RefreshCw className="h-4 w-4 text-ink-muted" />}
        size="md"
      >
        <div className="flex flex-col gap-3 p-4">
          <p className="text-xs text-ink-muted">
            {t("metrology.rebindModalDescription")}
          </p>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-ink-muted">
              {t("metrology.newDesignName")}
            </span>
            <Input
              surface="on-chrome"
              value={rebindName}
              onChange={(e) => setRebindName(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-ink-muted">
              {t("metrology.targetAnnotset")}
            </span>
            <select
              value={rebindAnnotKey}
              onChange={(e) => setRebindAnnotKey(e.target.value)}
              className="h-8 rounded border border-border-control bg-surface-canvas px-2 font-mono text-xs text-ink-primary outline-none focus:border-border-focus"
            >
              {rebindTargetOptions.map((opt) => (
                <option
                  key={`${opt.drawingId}::${opt.annotsetId}`}
                  value={`${opt.drawingId}::${opt.annotsetId}`}
                >
                  {opt.drawingLabel} / {opt.annotsetName} ({opt.dimensionCount})
                </option>
              ))}
            </select>
          </label>

          {rebindPreview && (
            <div className="rounded-lg border border-border-subtle bg-surface-canvas/60 p-3 font-mono text-xs text-ink-secondary">
              <div>
                {t("metrology.rebindPreviewMatched", {
                  matched: rebindPreview.matchedCount,
                  unmatched: rebindPreview.unmatchedCount,
                })}
              </div>
              <div className="mt-1 text-[11px] text-ink-muted">
                {t("metrology.rebindPreviewFigures", {
                  pdf: rebindPreview.migratedPdfFigureCount,
                  images: rebindPreview.preservedImageFigureCount,
                })}
              </div>
            </div>
          )}

          <div className="mt-2 flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setRebindOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!rebindAnnotKey || !activeDesign}
              onClick={() => {
                if (!activeDesign) return;
                const [targetDrawingId, targetAnnotsetId] =
                  rebindAnnotKey.split("::");
                if (!targetDrawingId || !targetAnnotsetId) return;
                onRebindDesign({
                  sourceDesignId: activeDesign.id,
                  targetDrawingId,
                  targetAnnotsetId,
                  name: rebindName,
                });
                setRebindOpen(false);
              }}
            >
              {t("metrology.rebindConfirm")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
});
