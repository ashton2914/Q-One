import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  ChevronLeft,
  ClipboardCheck,
  CopyPlus,
  DraftingCompass,
  ExternalLink,
  FileText,
  Lock,
  MapPin,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  Users,
} from "lucide-react";
import type {
  AnnotationKind,
  Dimension,
  DrawingEntry,
  MetrologyChannel,
  MetrologyDesign,
  MetrologySubModule,
  Part,
  PointGroup,
} from "../types/project";
import {
  findLockedAnnotsetsForPart,
  resolveAnnotsetById,
} from "../lib/measurements";
import {
  addDimensionsToMetrologyDesign,
  applyGagePlanFigures,
  applyGagePlans,
  applyLabPlanFigures,
  applyLabPlans,
  buildMetrologyDimensionHeaderInfo,
  collectPlanCircles,
  collectPlanEllipses,
  collectPlanLines,
  collectPlanPlanes,
  collectPlanPoints,
  ensureDefaultLabDrawingFigures,
  filterDimensionsByMetrologyRule,
  getIncludedDimensionsForMetrologyDesign,
  getMetrologyDimensionsForAnnotset,
  getMetrologyEntryStatus,
  getOrCreateMetrologyDimensionEntry,
  lockMetrologyDesign,
  nextMetrologyDesignName,
  previewMetrologyDesignRebind,
  removeDimensionsFromMetrologyDesign,
  resolveGagePlanFigures,
  resolveGagePlans,
  resolveLabPlanFigures,
  resolveLabPlans,
  updateMetrologyDimensionEntry,
  type MetrologyFilterStatus,
} from "../lib/metrology";
import { findFirstVisibleFigureForCoords } from "../lib/metrologyGeometry";
import {
  buildMetrologyVerifyColumns,
  generateVerifyStudyRows,
  getMetrologyChannelOutputType,
  getOrCreateArrStudy,
  getOrCreateGrrStudy,
  updateDesignArrStudy,
  updateDesignGrrStudy,
} from "../lib/metrologyMsa";
import { compareAnnotationId, getAnnotationPage } from "../lib/dimensions";
import {
  PRIMARY_MEASURABLE_KINDS,
  SCOPE_UNASSIGNED_PAGE,
  type PrimaryMeasurableKind,
} from "../lib/measurementScope";
import {
  buildMetrologyMentionCandidates,
  resolveFigureElementClickMentionCandidate,
  type MetrologyClickedFigureElement,
  type MetrologyMentionCandidate,
} from "../lib/metrologyMentions";
import {
  MetrologyProcessQuadrant,
  type MetrologyProcessQuadrantHandle,
} from "./MetrologyProcessQuadrant";
import {
  MetrologyFigureQuadrant,
  type MetrologyFigureHighlightRequest,
} from "./MetrologyFigureQuadrant";
import { MetrologyModeMenu } from "./MetrologyModeMenu";
import { MetrologyVerifyView } from "./MetrologyVerifyView";
import { MetrologyAnalyzeView } from "./MetrologyAnalyzeView";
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
  SidebarResizeHandle,
} from "./ui";
import {
  METROLOGY_LEFT_SIDEBAR_CONFIG,
  loadSidebarWidth,
  saveSidebarWidth,
} from "../lib/sidebarWidth";

export interface MetrologyWorkspaceProps {
  activePart: Part | null;
  readOnly?: boolean;
  canCreateDesign?: boolean;
  drawings: DrawingEntry[];
  dimensions: Dimension[];
  pointGroups: PointGroup[];
  designs: MetrologyDesign[];
  activeDesignId: string | null;
  activeSubModule: MetrologySubModule;
  activeDimensionId: string | null;
  sidebarLevel: "designs" | "detail";
  onSidebarLevelChange: (level: "designs" | "detail") => void;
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
  onLocateDimensionInDrawing?: (
    drawingId: string,
    annotsetId: string,
    dimensionId: string,
  ) => void;
  onNotify?: (kind: "info" | "error", text: string) => void;
  onCollaborateDesign?: (designId: string, name: string) => void;
  canCollaborateDesign?: (designId: string) => boolean;
  canManageDesignLifecycle?: (designId: string) => boolean;
}

const KIND_BADGE_CLASSES: Record<AnnotationKind, string> = {
  linear: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
  datum: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  point: "border-purple-500/40 bg-purple-500/15 text-purple-300",
  gdt: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
  note: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  requirement: "border-sky-500/40 bg-sky-500/15 text-sky-300",
};

export const MetrologyWorkspace = memo(function MetrologyWorkspace({
  activePart,
  readOnly = false,
  canCreateDesign,
  drawings,
  dimensions,
  pointGroups,
  designs,
  activeDesignId,
  activeSubModule,
  activeDimensionId,
  sidebarLevel,
  onSidebarLevelChange,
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
  onLocateDimensionInDrawing,
  onNotify,
  onCollaborateDesign,
  canCollaborateDesign,
  canManageDesignLifecycle,
}: MetrologyWorkspaceProps) {
  const { t } = useI18n();
  const effectiveCanCreateDesign = canCreateDesign ?? !readOnly;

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

  const canEditActiveDesignScope = useMemo(() => {
    if (readOnly || !activeDesign) return false;
    return canManageDesignLifecycle
      ? canManageDesignLifecycle(activeDesign.id)
      : true;
  }, [readOnly, activeDesign, canManageDesignLifecycle]);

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

  const allScopedDimensions = useMemo(() => {
    if (!activeDesign) return [];
    return getMetrologyDimensionsForAnnotset(
      dimensions,
      activeDesign.drawingId,
      activeDesign.annotsetId,
    );
  }, [activeDesign, dimensions]);

  const includedDimensions = useMemo(() => {
    if (!activeDesign) return [];
    return getIncludedDimensionsForMetrologyDesign(
      activeDesign,
      allScopedDimensions,
    );
  }, [activeDesign, allScopedDimensions]);

  const includedDimIdSet = useMemo(
    () => new Set(includedDimensions.map((d) => d.id)),
    [includedDimensions],
  );

  const [dimSearch, setDimSearch] = useState("");
  const [leftSidebarWidth, setLeftSidebarWidth] = useState<number>(() =>
    loadSidebarWidth(METROLOGY_LEFT_SIDEBAR_CONFIG),
  );
  useEffect(() => {
    saveSidebarWidth(METROLOGY_LEFT_SIDEBAR_CONFIG, leftSidebarWidth);
  }, [leftSidebarWidth]);
  const filteredDimensions = useMemo(() => {
    const q = dimSearch.trim().toLowerCase();
    if (!q) return includedDimensions;
    return includedDimensions.filter((d) => {
      const hay = `#${d.balloonNumber} ${d.name} ${d.nominal} ${d.notes}`.toLowerCase();
      return hay.includes(q);
    });
  }, [dimSearch, includedDimensions]);

  const activeDimension = useMemo(
    () =>
      includedDimensions.find((d) => d.id === activeDimensionId) ??
      includedDimensions[0] ??
      null,
    [activeDimensionId, includedDimensions],
  );

  const activeDimensionHeader = useMemo(() => {
    if (!activeDimension) return null;
    return buildMetrologyDimensionHeaderInfo({
      dimension: activeDimension,
      drawing: boundMeta?.drawing,
      pageGrids: boundMeta?.annotset.pageGrids,
    });
  }, [activeDimension, boundMeta]);

  // Add Dimensions Modal State
  const [addDimsOpen, setAddDimsOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const [filterKinds, setFilterKinds] = useState<Set<PrimaryMeasurableKind>>(
    () => new Set(),
  );
  const [filterDimTypes, setFilterDimTypes] = useState<Set<string>>(
    () => new Set(),
  );
  const [filterPages, setFilterPages] = useState<Set<number>>(() => new Set());
  const [filterBalloonRange, setFilterBalloonRange] = useState("");
  const [filterStatus, setFilterStatus] = useState<MetrologyFilterStatus>("all");
  const [selectedDimIds, setSelectedDimIds] = useState<Set<string>>(new Set());

  const toggleSetValue = <T,>(prev: Set<T>, val: T): Set<T> => {
    const next = new Set(prev);
    if (next.has(val)) next.delete(val);
    else next.add(val);
    return next;
  };

  const resetModalFilters = () => {
    setFilterQuery("");
    setFilterKinds(new Set());
    setFilterDimTypes(new Set());
    setFilterPages(new Set());
    setFilterBalloonRange("");
    setFilterStatus("all");
  };

  const openAddDimsModal = () => {
    resetModalFilters();
    setSelectedDimIds(new Set());
    setAddDimsOpen(true);
  };

  const hasActiveModalFilter =
    filterKinds.size > 0 ||
    filterDimTypes.size > 0 ||
    filterPages.size > 0 ||
    filterStatus !== "all" ||
    filterQuery.trim().length > 0 ||
    filterBalloonRange.trim().length > 0;

  const modalKindCounts = useMemo(() => {
    const counts: Record<
      PrimaryMeasurableKind,
      { total: number; added: number }
    > = {
      linear: { total: 0, added: 0 },
      gdt: { total: 0, added: 0 },
      requirement: { total: 0, added: 0 },
    };
    for (const d of allScopedDimensions) {
      const k = getAnnotationKind(d) as PrimaryMeasurableKind;
      if (!counts[k]) continue;
      counts[k].total += 1;
      if (includedDimIdSet.has(d.id)) {
        counts[k].added += 1;
      }
    }
    return counts;
  }, [allScopedDimensions, includedDimIdSet]);

  const modalAvailableDimTypes = useMemo(() => {
    const counts = new Map<string, { total: number; added: number }>();
    for (const d of allScopedDimensions) {
      const entry = counts.get(d.dimensionType) ?? { total: 0, added: 0 };
      entry.total += 1;
      if (includedDimIdSet.has(d.id)) entry.added += 1;
      counts.set(d.dimensionType, entry);
    }
    return Array.from(counts.entries()).sort(([a], [b]) => {
      if (a === "" && b !== "") return 1;
      if (a !== "" && b === "") return -1;
      return compareAnnotationId(a, b);
    });
  }, [allScopedDimensions, includedDimIdSet]);

  const modalAvailablePages = useMemo(() => {
    const counts = new Map<number, { total: number; added: number }>();
    for (const d of allScopedDimensions) {
      const pageKey = getAnnotationPage(d) ?? SCOPE_UNASSIGNED_PAGE;
      const entry = counts.get(pageKey) ?? { total: 0, added: 0 };
      entry.total += 1;
      if (includedDimIdSet.has(d.id)) entry.added += 1;
      counts.set(pageKey, entry);
    }
    return Array.from(counts.entries()).sort(([a], [b]) => {
      if (a === SCOPE_UNASSIGNED_PAGE && b !== SCOPE_UNASSIGNED_PAGE) return 1;
      if (a !== SCOPE_UNASSIGNED_PAGE && b === SCOPE_UNASSIGNED_PAGE) return -1;
      return a - b;
    });
  }, [allScopedDimensions, includedDimIdSet]);

  const modalFilteredDimensions = useMemo(
    () =>
      filterDimensionsByMetrologyRule(
        allScopedDimensions,
        {
          query: filterQuery,
          kinds: filterKinds,
          dimensionTypes: filterDimTypes,
          pages: filterPages,
          balloonRange: filterBalloonRange,
          status: filterStatus,
        },
        includedDimIdSet,
      ),
    [
      allScopedDimensions,
      filterBalloonRange,
      filterDimTypes,
      filterKinds,
      filterPages,
      filterQuery,
      filterStatus,
      includedDimIdSet,
    ],
  );

  const selectableModalDimensions = useMemo(
    () => modalFilteredDimensions.filter((d) => !includedDimIdSet.has(d.id)),
    [includedDimIdSet, modalFilteredDimensions],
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

  // Sidebar Dimension Multi-Select & Context Menu
  const [selectedSidebarDimIds, setSelectedSidebarDimIds] = useState<
    Set<string>
  >(new Set());
  const [lastClickedDimId, setLastClickedDimId] = useState<string | null>(null);
  const [dimContextMenu, setDimContextMenu] = useState<{
    x: number;
    y: number;
    targetIds: string[];
  } | null>(null);
  const [verifyCardMenu, setVerifyCardMenu] = useState<{
    x: number;
    y: number;
    kind: "grr" | "arr";
  } | null>(null);
  const [openVerifySettingsToken, setOpenVerifySettingsToken] = useState(0);

  useEffect(() => {
    setSelectedSidebarDimIds(new Set());
    setLastClickedDimId(null);
    setDimContextMenu(null);
    setVerifyCardMenu(null);
  }, [activeDesign?.id]);

  useEffect(() => {
    if (!verifyCardMenu) return;
    const onPointerDown = () => setVerifyCardMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setVerifyCardMenu(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [verifyCardMenu]);

  useEffect(() => {
    if (!dimContextMenu) return;
    const onPointerDown = () => setDimContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDimContextMenu(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dimContextMenu]);

  const handleSidebarDimClick = (e: React.MouseEvent, dimId: string) => {
    if (e.shiftKey) {
      const anchorId = lastClickedDimId ?? activeDimension?.id ?? dimId;
      const anchorIdx = filteredDimensions.findIndex((d) => d.id === anchorId);
      const targetIdx = filteredDimensions.findIndex((d) => d.id === dimId);
      if (anchorIdx !== -1 && targetIdx !== -1) {
        const start = Math.min(anchorIdx, targetIdx);
        const end = Math.max(anchorIdx, targetIdx);
        const rangeIds = filteredDimensions
          .slice(start, end + 1)
          .map((d) => d.id);
        setSelectedSidebarDimIds(new Set(rangeIds));
      } else {
        setSelectedSidebarDimIds(new Set([dimId]));
      }
      onSelectDimension(dimId);
      return;
    }

    if (e.metaKey || e.ctrlKey) {
      setSelectedSidebarDimIds((prev) => {
        const next = new Set(prev);
        if (next.size === 0 && activeDimension) {
          next.add(activeDimension.id);
        }
        if (next.has(dimId)) next.delete(dimId);
        else next.add(dimId);
        return next;
      });
      setLastClickedDimId(dimId);
      onSelectDimension(dimId);
      return;
    }

    setSelectedSidebarDimIds(new Set([dimId]));
    setLastClickedDimId(dimId);
    onSelectDimension(dimId);
  };

  const handleSidebarDimContextMenu = (
    e: React.MouseEvent,
    dimId: string,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    let targetIds: string[];
    if (selectedSidebarDimIds.has(dimId) && selectedSidebarDimIds.size > 0) {
      targetIds = Array.from(selectedSidebarDimIds).filter((id) =>
        includedDimIdSet.has(id),
      );
      if (targetIds.length === 0) targetIds = [dimId];
    } else {
      setSelectedSidebarDimIds(new Set([dimId]));
      setLastClickedDimId(dimId);
      onSelectDimension(dimId);
      targetIds = [dimId];
    }
    setDimContextMenu({
      x: e.clientX,
      y: e.clientY,
      targetIds,
    });
  };

  const handleClearVerifyStudyData = async (kind: "grr" | "arr") => {
    if (!activeDesign) return;
    const ok = await confirmAction(
      t("metrology.confirmClearStudyData", { kind: kind.toUpperCase() }),
      { title: t("metrology.clearStudyDataTitle"), kind: "warning" },
    );
    if (!ok) return;
    if (kind === "grr") {
      const study = getOrCreateGrrStudy(activeDesign, activeChannel);
      onUpdateDesign(
        updateDesignGrrStudy(activeDesign, activeChannel, {
          ...study,
          rows: generateVerifyStudyRows(study.settings),
        }),
      );
    } else {
      const study = getOrCreateArrStudy(activeDesign, activeChannel);
      onUpdateDesign(
        updateDesignArrStudy(activeDesign, activeChannel, {
          ...study,
          standards: {},
          rows: generateVerifyStudyRows(study.settings),
        }),
      );
    }
  };

  const handleConfirmRemoveDimensions = async (
    targetIds: readonly string[],
  ) => {
    if (!activeDesign || targetIds.length === 0) return;
    let message: string;
    if (targetIds.length === 1) {
      const targetDim = allScopedDimensions.find((d) => d.id === targetIds[0]);
      const label = targetDim
        ? targetDim.name.trim() || targetDim.nominal || `#${targetDim.balloonNumber}`
        : targetIds[0];
      message = t("metrology.confirmRemoveSingleDimension", { label });
    } else {
      message = t("metrology.confirmRemoveMultipleDimensions", {
        count: targetIds.length,
      });
    }
    const ok = await confirmAction(message, {
      title: t("metrology.removeDimensionsConfirmTitle"),
      kind: "warning",
    });
    if (!ok) return;

    onUpdateDesign(
      removeDimensionsFromMetrologyDesign(
        activeDesign,
        targetIds,
        allScopedDimensions,
      ),
    );
    const removedSet = new Set(targetIds);
    setSelectedSidebarDimIds((prev) => {
      const next = new Set<string>();
      for (const id of prev) {
        if (!removedSet.has(id)) next.add(id);
      }
      return next;
    });
  };

  const currentEntry = useMemo(() => {
    if (!activeDesign || !activeDimension) return null;
    return getOrCreateMetrologyDimensionEntry(activeDesign, activeDimension.id);
  }, [activeDesign, activeDimension]);

  const [activeLabPlanId, setActiveLabPlanId] = useState<string | null>(null);
  const [activeGagePlanId, setActiveGagePlanId] = useState<string | null>(null);

  useEffect(() => {
    setActiveLabPlanId(null);
    setActiveGagePlanId(null);
  }, [activeDesign?.id, activeDimension?.id]);

  const labPlans = useMemo(
    () => (currentEntry ? resolveLabPlans(currentEntry) : []),
    [currentEntry],
  );
  const gagePlans = useMemo(
    () => (currentEntry ? resolveGagePlans(currentEntry) : []),
    [currentEntry],
  );

  const activeLabPlan = useMemo(
    () =>
      labPlans.find((p) => p.id === activeLabPlanId) ??
      labPlans.find((p) => p.selected) ??
      labPlans[0] ??
      null,
    [activeLabPlanId, labPlans],
  );
  const activeGagePlan = useMemo(
    () =>
      gagePlans.find((p) => p.id === activeGagePlanId) ??
      gagePlans.find((p) => p.selected) ??
      gagePlans[0] ??
      null,
    [activeGagePlanId, gagePlans],
  );

  const activeLabPlanFigures = useMemo(() => {
    if (!currentEntry || !activeLabPlan) return [];
    return resolveLabPlanFigures(currentEntry, activeLabPlan.id);
  }, [activeLabPlan, currentEntry]);

  const effectiveLabPlanFigures = useMemo(() => {
    if (!activeDesign) return activeLabPlanFigures;
    return ensureDefaultLabDrawingFigures({
      figures: activeLabPlanFigures,
      dimension: activeDimension,
      boundDrawingId: activeDesign.drawingId,
    });
  }, [activeDesign, activeDimension, activeLabPlanFigures]);

  const activeGagePlanFigures = useMemo(() => {
    if (!currentEntry || !activeGagePlan) return [];
    return resolveGagePlanFigures(currentEntry, activeGagePlan.id);
  }, [activeGagePlan, currentEntry]);

  const labPlanPoints = useMemo(
    () => collectPlanPoints(effectiveLabPlanFigures),
    [effectiveLabPlanFigures],
  );
  const labPlanLines = useMemo(
    () => collectPlanLines(effectiveLabPlanFigures),
    [effectiveLabPlanFigures],
  );
  const labPlanCircles = useMemo(
    () => collectPlanCircles(effectiveLabPlanFigures),
    [effectiveLabPlanFigures],
  );
  const labPlanEllipses = useMemo(
    () => collectPlanEllipses(effectiveLabPlanFigures),
    [effectiveLabPlanFigures],
  );
  const labPlanPlanes = useMemo(
    () => collectPlanPlanes(effectiveLabPlanFigures),
    [effectiveLabPlanFigures],
  );

  const gagePlanPoints = useMemo(
    () => collectPlanPoints(activeGagePlanFigures),
    [activeGagePlanFigures],
  );
  const gagePlanLines = useMemo(
    () => collectPlanLines(activeGagePlanFigures),
    [activeGagePlanFigures],
  );
  const gagePlanCircles = useMemo(
    () => collectPlanCircles(activeGagePlanFigures),
    [activeGagePlanFigures],
  );
  const gagePlanEllipses = useMemo(
    () => collectPlanEllipses(activeGagePlanFigures),
    [activeGagePlanFigures],
  );
  const gagePlanPlanes = useMemo(
    () => collectPlanPlanes(activeGagePlanFigures),
    [activeGagePlanFigures],
  );

  const activeDrawingPoints = useMemo(() => {
    if (!activeDesign) return [];
    return dimensions.filter(
      (d) =>
        d.drawingId === activeDesign.drawingId &&
        (d.annotsetId ?? null) === activeDesign.annotsetId &&
        getAnnotationKind(d) === "point",
    );
  }, [activeDesign, dimensions]);

  const activeDrawingNotes = useMemo(() => {
    if (!activeDesign) return [];
    return dimensions.filter(
      (d) =>
        d.drawingId === activeDesign.drawingId &&
        (d.annotsetId ?? null) === activeDesign.annotsetId &&
        getAnnotationKind(d) === "note",
    );
  }, [activeDesign, dimensions]);

  const activeDrawingPointGroups = useMemo(() => {
    if (!activeDesign) return [];
    return pointGroups.filter(
      (g) =>
        g.drawingId === activeDesign.drawingId &&
        (g.annotsetId ?? null) === activeDesign.annotsetId,
    );
  }, [activeDesign, pointGroups]);

  const linkedDrawingPoints = useMemo(() => {
    const ids = activeDimension?.linkedPointIds ?? [];
    if (ids.length === 0) return [];
    const byId = new Map(activeDrawingPoints.map((p) => [p.id, p]));
    return ids
      .map((id) => byId.get(id))
      .filter((p): p is Dimension => Boolean(p));
  }, [activeDimension?.linkedPointIds, activeDrawingPoints]);

  const linkedDrawingNotes = useMemo(() => {
    const ids = activeDimension?.linkedNoteIds ?? [];
    if (ids.length === 0) return [];
    const byId = new Map(activeDrawingNotes.map((n) => [n.id, n]));
    return ids
      .map((id) => byId.get(id))
      .filter((n): n is Dimension => Boolean(n));
  }, [activeDimension?.linkedNoteIds, activeDrawingNotes]);

  const labMentionCandidates = useMemo(
    () =>
      buildMetrologyMentionCandidates({
        entry: currentEntry,
        scopedDimensions: allScopedDimensions,
        drawingPoints: activeDrawingPoints,
        drawingNotes: activeDrawingNotes,
        pointGroups: activeDrawingPointGroups,
        labFigures: effectiveLabPlanFigures,
        gageFigures: [],
      }),
    [
      activeDrawingNotes,
      activeDrawingPointGroups,
      activeDrawingPoints,
      allScopedDimensions,
      currentEntry,
      effectiveLabPlanFigures,
    ],
  );

  const gageMentionCandidates = useMemo(
    () =>
      buildMetrologyMentionCandidates({
        entry: currentEntry,
        scopedDimensions: allScopedDimensions,
        drawingPoints: activeDrawingPoints,
        drawingNotes: activeDrawingNotes,
        pointGroups: activeDrawingPointGroups,
        labFigures: [],
        gageFigures: activeGagePlanFigures,
      }),
    [
      activeDrawingNotes,
      activeDrawingPointGroups,
      activeDrawingPoints,
      activeGagePlanFigures,
      allScopedDimensions,
      currentEntry,
    ],
  );

  const [highlightState, setHighlightState] = useState<{
    figureMode: "lab" | "gage";
    request: MetrologyFigureHighlightRequest;
  } | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const labProcessRef = useRef<MetrologyProcessQuadrantHandle>(null);
  const gageProcessRef = useRef<MetrologyProcessQuadrantHandle>(null);
  const [activeStepEditorMode, setActiveStepEditorMode] = useState<
    "lab" | "gage" | null
  >(null);

  const scheduleHighlightClear = () => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightState(null);
    }, 2600);
  };

  useEffect(() => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    setHighlightState(null);
    setActiveStepEditorMode(null);
  }, [activeDesign?.id, activeDimension?.id, activeSubModule]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleLabStepEditingChange = useCallback((active: boolean) => {
    setActiveStepEditorMode((prev) =>
      active ? "lab" : prev === "lab" ? null : prev,
    );
  }, []);

  const handleGageStepEditingChange = useCallback((active: boolean) => {
    setActiveStepEditorMode((prev) =>
      active ? "gage" : prev === "gage" ? null : prev,
    );
  }, []);

  const handlePickPointForStep = (clicked: MetrologyClickedFigureElement) => {
    if (!activeStepEditorMode) return;
    const candidates =
      activeStepEditorMode === "lab"
        ? labMentionCandidates
        : gageMentionCandidates;
    const candidate = resolveFigureElementClickMentionCandidate(
      clicked,
      candidates,
    );
    if (!candidate) return;
    const handle =
      activeStepEditorMode === "lab"
        ? labProcessRef.current
        : gageProcessRef.current;
    handle?.insertMentionCandidate(candidate);
  };

  const handleClickMtdMention = (
    candidate: Extract<MetrologyMentionCandidate, { group: "mtd" }>,
    clickedMode: "lab" | "gage",
  ) => {
    const modeFigs =
      clickedMode === "lab" ? effectiveLabPlanFigures : activeGagePlanFigures;

    if (candidate.elementKind === "figure") {
      const targetFig =
        modeFigs.find((f) => f.id === candidate.figureId) ??
        modeFigs.find(
          (f) => f.title.trim().toLowerCase() === candidate.label.trim().toLowerCase(),
        );
      setHighlightState((prev) => ({
        figureMode: clickedMode,
        request: {
          figureId: targetFig ? targetFig.id : candidate.figureId,
          key: (prev?.request.key ?? 0) + 1,
        },
      }));
      scheduleHighlightClear();
      return;
    }

    const getCoordsForFigure = (fig: (typeof modeFigs)[number]) => {
      const coords: Array<{ x: number; y: number }> = [];
      if (candidate.elementKind === "point") {
        for (const p of fig.points) {
          if (
            p.id === candidate.elementId ||
            p.refPointId === candidate.elementId
          ) {
            coords.push({ x: p.x, y: p.y });
          }
        }
      } else if (candidate.elementKind === "line") {
        const ln = fig.lines.find((l) => l.id === candidate.elementId);
        if (ln) {
          coords.push({ x: ln.x1, y: ln.y1 }, { x: ln.x2, y: ln.y2 });
        }
      } else if (candidate.elementKind === "circle") {
        const cir = (fig.circles ?? []).find(
          (c) => c.id === candidate.elementId,
        );
        if (cir) coords.push({ x: cir.cx, y: cir.cy });
      } else if (candidate.elementKind === "ellipse") {
        const el = (fig.ellipses ?? []).find(
          (e) => e.id === candidate.elementId,
        );
        if (el) coords.push({ x: el.cx, y: el.cy });
      } else if (candidate.elementKind === "plane") {
        const pl = (fig.planes ?? []).find(
          (p) => p.id === candidate.elementId,
        );
        if (pl) {
          for (const v of pl.vertices) coords.push({ x: v.x, y: v.y });
        }
      }
      return coords;
    };

    const visibleFig = findFirstVisibleFigureForCoords(
      modeFigs,
      getCoordsForFigure,
    );
    const narrowedKind = candidate.elementKind;

    setHighlightState((prev) => ({
      figureMode: clickedMode,
      request: {
        figureId: visibleFig ? visibleFig.id : candidate.figureId,
        elementKind: narrowedKind,
        elementId: candidate.elementId,
        key: (prev?.request.key ?? 0) + 1,
      },
    }));
    scheduleHighlightClear();
  };

  const handleClickAnnotMention = (
    candidate: Extract<MetrologyMentionCandidate, { group: "annot" }>,
    clickedMode: "lab" | "gage",
  ) => {
    if (
      candidate.annotTargetKind === "point" ||
      candidate.annotTargetKind === "pointGroup"
    ) {
      let targetPointIds: string[] = [];
      let targetPage: number | null = null;
      if (candidate.annotTargetKind === "pointGroup" && candidate.pointGroupId) {
        const grp = activeDrawingPointGroups.find(
          (g) => g.id === candidate.pointGroupId,
        );
        if (grp) {
          targetPointIds = [...grp.pointIds];
          targetPage = grp.page;
        }
      } else if (candidate.dimensionId) {
        const pt = activeDrawingPoints.find(
          (p) => p.id === candidate.dimensionId,
        );
        if (pt) {
          targetPointIds = [pt.id];
          targetPage = getAnnotationPage(pt);
        }
      }
      if (targetPointIds.length === 0 || !activeDesign) return;

      const labFigs = currentEntry
        ? ensureDefaultLabDrawingFigures({
            figures: activeLabPlanFigures,
            dimension: activeDimension,
            boundDrawingId: activeDesign.drawingId,
          })
        : [];
      const gageFigs = activeGagePlanFigures;
      const ordered =
        clickedMode === "lab"
          ? [
              ...labFigs.map((fig) => ({ mode: "lab" as const, fig })),
              ...gageFigs.map((fig) => ({ mode: "gage" as const, fig })),
            ]
          : [
              ...gageFigs.map((fig) => ({ mode: "gage" as const, fig })),
              ...labFigs.map((fig) => ({ mode: "lab" as const, fig })),
            ];

      const idSet = new Set(targetPointIds);
      const getCoordsForFigure = (fig: (typeof ordered)[number]["fig"]) => {
        const coords: Array<{ x: number; y: number }> = [];
        const figPage = fig.page ?? 1;
        if (
          fig.sourceKind === "pdf" &&
          fig.drawingId === activeDesign.drawingId &&
          (targetPage === null || figPage === targetPage)
        ) {
          for (const pt of activeDrawingPoints) {
            if (
              idSet.has(pt.id) &&
              pt.marker &&
              pt.marker.drawingId === fig.drawingId &&
              pt.marker.page === figPage
            ) {
              coords.push({ x: pt.marker.x, y: pt.marker.y });
            }
          }
        }
        for (const pt of fig.points) {
          if (pt.refDrawingPointId && idSet.has(pt.refDrawingPointId)) {
            coords.push({ x: pt.x, y: pt.y });
          }
        }
        return coords;
      };

      const visibleFig = findFirstVisibleFigureForCoords(
        ordered.map((o) => o.fig),
        getCoordsForFigure,
      );
      const matchedVisible = visibleFig
        ? ordered.find((o) => o.fig.id === visibleFig.id)
        : undefined;

      const matchesPage = (f: {
        sourceKind: string;
        drawingId?: string | null;
        page?: number | null;
      }) =>
        f.sourceKind === "pdf" &&
        f.drawingId === activeDesign.drawingId &&
        (targetPage === null || (f.page ?? 1) === targetPage);

      const fallbackMatch = ordered.find((o) => matchesPage(o.fig));
      const target = matchedVisible ?? fallbackMatch;
      if (!target) return;

      setHighlightState((prev) => ({
        figureMode: target.mode,
        request: {
          figureId: target.fig.id,
          drawingPointIds: targetPointIds,
          key: (prev?.request.key ?? 0) + 1,
        },
      }));
      scheduleHighlightClear();
      return;
    }

    const dimensionId = candidate.dimensionId;
    if (!dimensionId) return;
    if (activeDesign && !includedDimIdSet.has(dimensionId)) {
      onUpdateDesign(addDimensionsToMetrologyDesign(activeDesign, [dimensionId]));
    }
    onSelectDimension(dimensionId);
  };

  const [verifyKind, setVerifyKind] = useState<"grr" | "arr">("grr");
  const [activeChannel, setActiveChannel] = useState<MetrologyChannel>("lab");

  useEffect(() => {
    if (!activeDesign && sidebarLevel === "detail") {
      onSidebarLevelChange("designs");
    }
  }, [activeDesign, sidebarLevel, onSidebarLevelChange]);

  const grrVerifyColCount = useMemo(() => {
    if (!activeDesign) return 0;
    return (
      buildMetrologyVerifyColumns({
        design: activeDesign,
        allScopedDimensions,
        allDimensions: dimensions,
        pointGroups,
        channel: "lab",
        outputType: "variable",
      }).length +
      buildMetrologyVerifyColumns({
        design: activeDesign,
        allScopedDimensions,
        allDimensions: dimensions,
        pointGroups,
        channel: "gage",
        outputType: "variable",
      }).length
    );
  }, [activeDesign, allScopedDimensions, dimensions, pointGroups]);

  const arrVerifyColCount = useMemo(() => {
    if (!activeDesign) return 0;
    return (
      buildMetrologyVerifyColumns({
        design: activeDesign,
        allScopedDimensions,
        allDimensions: dimensions,
        pointGroups,
        channel: "lab",
        outputType: "attribute",
      }).length +
      buildMetrologyVerifyColumns({
        design: activeDesign,
        allScopedDimensions,
        allDimensions: dimensions,
        pointGroups,
        channel: "gage",
        outputType: "attribute",
      }).length
    );
  }, [activeDesign, allScopedDimensions, dimensions, pointGroups]);

  const [pendingLockDesign, setPendingLockDesign] =
    useState<MetrologyDesign | null>(null);

  const handleLockDesign = (target: MetrologyDesign | null = activeDesign) => {
    if (!target || target.locked) return;
    setPendingLockDesign(target);
  };

  const handleConfirmLockDesign = () => {
    if (!pendingLockDesign || pendingLockDesign.locked) {
      setPendingLockDesign(null);
      return;
    }
    const target = pendingLockDesign;
    setPendingLockDesign(null);
    onUpdateDesign(lockMetrologyDesign(target));
    onNotify?.("info", t("metrology.statusLocked", { name: target.name }));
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
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-ink-secondary uppercase">
            <DraftingCompass className="h-3.5 w-3.5 text-ink-muted" />
            <span>{t("metrology.moduleTitle")}</span>
          </div>

          {activeDesign && boundMeta && (
            <div className="flex items-center gap-2 border-l border-border-subtle pl-2.5 text-xs">
              <span className="font-medium text-ink-primary">
                {activeDesign.name}
              </span>
              <Badge tone="neutral" className="font-mono text-[10px]">
                {boundMeta.drawing.version?.trim() || boundMeta.drawing.filename}{" "}
                / {boundMeta.annotset.name}
              </Badge>
              {activeDesign.locked && (
                <Badge tone="active" className="font-mono text-[10px]">
                  <Lock className="mr-1 h-2.5 w-2.5" />
                  {t("metrology.designLockedBadge")}
                </Badge>
              )}
            </div>
          )}
        </div>

        {activeDesign && !activeDesign.locked && (
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              disabled={!canEditActiveDesignScope}
              onClick={() => handleLockDesign()}
            >
              <Lock className="h-3.5 w-3.5 text-emerald-400" />
              {t("metrology.lockDesign")}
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
      ) : lockedAnnotsets.length === 0 && partDesigns.length === 0 ? (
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
          {/* Two-Level Sliding Sidebar (Drawing-style) */}
          <aside
            style={{ width: leftSidebarWidth }}
            className="relative flex shrink-0 flex-col border-r border-border-subtle bg-surface-chrome"
          >
            <div className="flex h-full min-h-0 w-full flex-col overflow-clip">
            {(() => {
              const isLevel2 =
                sidebarLevel === "detail" && Boolean(activeDesign);
              return (
                <div
                  className={`flex h-full min-h-0 w-[200%] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isLevel2 ? "translate-none" : "-translate-x-1/2"
                  }`}
                >
                  {/* Level 2 (left slot): Design / Verify / Analyze */}
                  <div
                    aria-hidden={!isLevel2}
                    inert={!isLevel2}
                    className={`flex h-full min-h-0 w-1/2 shrink-0 flex-col ${
                      isLevel2 ? "" : "pointer-events-none"
                    }`}
                  >
                    {/* Level 2 Header (aligned with Drawing sidebar) */}
                    <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-canvas/70 px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => onSidebarLevelChange("designs")}
                        className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-surface-raised hover:text-ink-primary"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        {t("metrology.backToDesigns")}
                      </button>
                      {activeDesign && (
                        <span
                          title={activeDesign.name}
                          className="flex min-w-0 items-center gap-1 truncate font-mono text-[10px] text-ink-muted"
                        >
                          {activeDesign.locked && (
                            <Lock className="h-3 w-3 shrink-0 text-emerald-400" />
                          )}
                          <span className="truncate">{activeDesign.name}</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        {activeDesign && (
                          <MetrologyModeMenu
                            activeMode={activeSubModule}
                            onSelectMode={onSelectSubModule}
                            isLocked={Boolean(activeDesign.locked)}
                            includedDimensionCount={includedDimensions.length}
                            verifyColumnCount={
                              grrVerifyColCount + arrVerifyColCount
                            }
                          />
                        )}
                        <span className="rounded-full bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                          {activeSubModule === "verify"
                            ? 2
                            : includedDimensions.length}
                        </span>
                      </div>
                      {activeDesign &&
                        activeSubModule === "design" &&
                        canEditActiveDesignScope &&
                        !activeDesign.locked && (
                          <IconButton
                            variant="ghost"
                            size="xs"
                            aria-label={t("metrology.addDimensions")}
                            title={t("metrology.addDimensions")}
                            onClick={openAddDimsModal}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </IconButton>
                        )}
                    </div>

                    {/* Level 2 Body by Sub-Module */}
                    {activeSubModule === "verify" ? (
                      <div className="flex min-h-0 flex-1 flex-col gap-1.5 p-2">
                        <div className="px-1.5 py-1 text-[10px] font-semibold tracking-wider text-ink-subtle uppercase">
                          {t("metrology.verifyMethodsTitle")}
                        </div>
                        {(
                          [
                            {
                              id: "grr" as const,
                              title: "GRR",
                              subtitle: t("metrology.verifyGrrSubtitle"),
                              count: grrVerifyColCount,
                            },
                            {
                              id: "arr" as const,
                              title: "ARR",
                              subtitle: t("metrology.verifyArrSubtitle"),
                              count: arrVerifyColCount,
                            },
                          ] as const
                        ).map((item) => {
                          const isSel = verifyKind === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setVerifyKind(item.id)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setVerifyKind(item.id);
                                setVerifyCardMenu({
                                  x: e.clientX,
                                  y: e.clientY,
                                  kind: item.id,
                                });
                              }}
                              className={`flex items-center justify-between rounded-md border px-3 py-2.5 text-left transition-colors ${
                                isSel
                                  ? "border-blue-500/60 bg-surface-raised text-ink-primary"
                                  : "border-border-subtle bg-surface-canvas/60 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 font-mono text-xs font-semibold">
                                  <ClipboardCheck className="h-3.5 w-3.5 text-blue-400" />
                                  <span>{item.title}</span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-ink-muted">
                                  {item.subtitle}
                                </div>
                              </div>
                              <span className="rounded-full bg-surface-chrome px-2 py-0.5 font-mono text-[10px] text-ink-muted">
                                {item.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex min-h-0 flex-1 flex-col">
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

                        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-2">
                          {activeDesign && includedDimensions.length === 0 ? (
                            <div className="flex flex-col items-center gap-2 px-2 py-6 text-center">
                              <p className="text-xs text-ink-subtle">
                                {t("metrology.emptyReportTitle")}
                              </p>
                              {!activeDesign.locked &&
                                activeSubModule === "design" &&
                                canEditActiveDesignScope && (
                                  <Button
                                    variant="secondary"
                                    size="xs"
                                    onClick={openAddDimsModal}
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    {t("metrology.addDimensions")}
                                  </Button>
                                )}
                            </div>
                          ) : (
                            filteredDimensions.map((dim) => {
                              const isSel = activeDimension?.id === dim.id;
                              const isMultiSelected =
                                activeSubModule === "design" &&
                                selectedSidebarDimIds.has(dim.id);
                              const kind = getAnnotationKind(dim);
                              const entry = activeDesign?.entries[dim.id];
                              const status = getMetrologyEntryStatus(entry);
                              const chOutput = getMetrologyChannelOutputType(
                                entry,
                                activeChannel,
                              );
                              return (
                                <button
                                  key={dim.id}
                                  type="button"
                                  onClick={(e) => {
                                    if (activeSubModule === "design") {
                                      handleSidebarDimClick(e, dim.id);
                                    } else {
                                      onSelectDimension(dim.id);
                                    }
                                  }}
                                  onContextMenu={(e) => {
                                    handleSidebarDimContextMenu(e, dim.id);
                                  }}
                                  className={`group flex w-full cursor-pointer select-none items-center justify-between gap-1.5 rounded-md border px-2.5 py-2 text-left transition-colors ${
                                    isSel
                                      ? "border-blue-500/60 bg-surface-raised text-ink-primary"
                                      : isMultiSelected
                                        ? "border-blue-500/40 bg-blue-950/30 text-ink-primary"
                                        : "border-border-subtle bg-surface-canvas/60 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate font-mono text-xs font-medium">
                                      {dim.name.trim() ||
                                        dim.nominal ||
                                        `Dim #${dim.balloonNumber}`}
                                    </div>
                                    <div className="flex items-center gap-1.5 font-mono text-[10px] text-ink-subtle">
                                      <span className="uppercase">{kind}</span>
                                      {dim.nominal && (
                                        <span>
                                          {dim.nominal}
                                          {dim.unit}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    {activeSubModule === "analyze" ? (
                                      <Badge
                                        tone="neutral"
                                        className="font-mono text-[9px]"
                                      >
                                        {chOutput === "variable" ? "GRR" : "ARR"}
                                      </Badge>
                                    ) : (
                                      <>
                                        {status.unlockedFigureCount > 0 && (
                                          <span
                                            title={
                                              status.needsReviewCount > 0
                                                ? t("metrology.rebindNeedsReview")
                                                : t("metrology.unlockedFigure")
                                            }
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
                                      </>
                                    )}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Level 1 (right slot): Metrology Designs List (aligned with DrawingListSidebar) */}
                  <div
                    aria-hidden={isLevel2}
                    inert={isLevel2}
                    className={`flex h-full min-h-0 w-1/2 shrink-0 flex-col ${
                      isLevel2 ? "pointer-events-none" : ""
                    }`}
                  >
                    <div className="border-b border-border-subtle px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <h2 className="text-xs font-semibold tracking-wider text-ink-secondary uppercase">
                            {t("metrology.designsListTitle")}
                          </h2>
                          <span className="rounded-full bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                            {partDesigns.length}
                          </span>
                        </div>
                      </div>
                      {activePart && (
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-ink-muted">
                          <span className="truncate font-medium text-ink-secondary">
                            {activePart.name.trim() ||
                              t("drawings.untitledPart")}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex-1 overflow-y-auto p-2">
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          disabled={!effectiveCanCreateDesign}
                          onClick={openCreateModal}
                          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-border-control bg-surface-canvas/70 px-3 py-2 text-xs font-medium text-ink-primary transition-colors hover:border-ink-subtle hover:bg-surface-raised hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {t("metrology.newDesign")}
                        </button>

                        {partDesigns.length === 0 ? (
                          <div className="px-3 py-6 text-center text-xs text-ink-subtle">
                            {t("metrology.noDesignsYet")}
                          </div>
                        ) : (
                          <ul className="space-y-1.5">
                            {partDesigns.map((design) => {
                              const isSel = activeDesign?.id === design.id;
                              const meta = resolveAnnotsetById(
                                drawings,
                                design.drawingId,
                                design.annotsetId,
                              );
                              const isRenaming = renamingDesignId === design.id;
                              const dimCount =
                                design.includedDimensionIds !== undefined
                                  ? design.includedDimensionIds.length
                                  : getMetrologyDimensionsForAnnotset(
                                      dimensions,
                                      design.drawingId,
                                      design.annotsetId,
                                    ).length;
                              return (
                                <li key={design.id}>
                                  <div
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setMenuState({
                                        designId: design.id,
                                        x: e.clientX,
                                        y: e.clientY,
                                      });
                                    }}
                                    className={`group flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors ${
                                      isSel
                                        ? "border-emerald-500/60 bg-surface-raised text-ink-primary"
                                        : "border-border-subtle bg-surface-canvas/60 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                                    }`}
                                  >
                                    {isRenaming ? (
                                      <div className="flex min-w-0 flex-1 flex-col items-start text-left">
                                        <input
                                          autoFocus
                                          value={renameValue}
                                          onClick={(e) => e.stopPropagation()}
                                          onChange={(e) =>
                                            setRenameValue(e.target.value)
                                          }
                                          onBlur={() => {
                                            if (renameValue.trim()) {
                                              onRenameDesign(
                                                design.id,
                                                renameValue.trim(),
                                              );
                                            }
                                            setRenamingDesignId(null);
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.nativeEvent.isComposing)
                                              return;
                                            if (e.key === " ") {
                                              e.stopPropagation();
                                              return;
                                            }
                                            if (e.key === "Enter") {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              if (renameValue.trim()) {
                                                onRenameDesign(
                                                  design.id,
                                                  renameValue.trim(),
                                                );
                                              }
                                              setRenamingDesignId(null);
                                            }
                                            if (e.key === "Escape") {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              setRenamingDesignId(null);
                                            }
                                          }}
                                          className="w-full rounded border border-border-focus bg-surface-canvas px-1 py-0.5 text-xs text-ink-primary outline-none"
                                        />
                                        <div className="mt-1 flex w-full items-center justify-between gap-2 font-mono text-[10px] text-ink-subtle">
                                          <span className="truncate">
                                            {meta
                                              ? `${meta.drawing.version?.trim() || meta.drawing.filename} / ${meta.annotset.name}`
                                              : design.annotsetId}
                                          </span>
                                          <span className="shrink-0">
                                            {dimCount}
                                          </span>
                                        </div>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setRenamingDesignId(null);
                                          onSelectDesign(design.id);
                                          onSidebarLevelChange("detail");
                                        }}
                                        className="flex min-w-0 flex-1 flex-col items-start text-left"
                                      >
                                        <span className="flex w-full items-center gap-1.5 truncate font-medium">
                                          <DraftingCompass
                                            className={`h-3.5 w-3.5 shrink-0 ${
                                              isSel
                                                ? "text-emerald-400"
                                                : "text-ink-muted"
                                            }`}
                                          />
                                          {design.locked && (
                                            <Lock className="h-3 w-3 shrink-0 text-emerald-400" />
                                          )}
                                          <span className="truncate">
                                            {design.name}
                                          </span>
                                        </span>
                                        <div className="mt-1 flex w-full items-center justify-between gap-2 font-mono text-[10px] text-ink-subtle">
                                          <span className="truncate">
                                            {meta
                                              ? `${meta.drawing.version?.trim() || meta.drawing.filename} / ${meta.annotset.name}`
                                              : design.annotsetId}
                                          </span>
                                          <span className="shrink-0">
                                            {dimCount}
                                          </span>
                                        </div>
                                      </button>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
            </div>
            <SidebarResizeHandle
              edge="right"
              width={leftSidebarWidth}
              minWidth={METROLOGY_LEFT_SIDEBAR_CONFIG.minWidth}
              maxWidth={METROLOGY_LEFT_SIDEBAR_CONFIG.maxWidth}
              defaultWidth={METROLOGY_LEFT_SIDEBAR_CONFIG.defaultWidth}
              onWidthChange={setLeftSidebarWidth}
              ariaLabel={t("common.resizeLeftSidebarAria")}
            />
          </aside>

          {/* Right Main Workspace */}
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
                      disabled={!effectiveCanCreateDesign}
                      onClick={openCreateModal}
                    >
                      <Plus className="h-4 w-4" />
                      {t("metrology.newDesign")}
                    </Button>
                  }
                />
              </div>
            ) : (activeSubModule === "verify" ||
                activeSubModule === "analyze") &&
              !activeDesign.locked ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState
                  icon={<Lock className="h-6 w-6" />}
                  title={t("metrology.verifyLockedGateTitle")}
                  description={t("metrology.verifyLockedGateDescription")}
                  actions={
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!canEditActiveDesignScope}
                      onClick={() => handleLockDesign()}
                    >
                      <Lock className="h-4 w-4" />
                      {t("metrology.lockDesign")}
                    </Button>
                  }
                />
              </div>
            ) : activeSubModule === "verify" ? (
              <MetrologyVerifyView
                design={activeDesign}
                allDesigns={partDesigns}
                allScopedDimensions={allScopedDimensions}
                allDimensions={dimensions}
                pointGroups={pointGroups}
                verifyKind={verifyKind}
                channel={activeChannel}
                openSettingsTrigger={openVerifySettingsToken}
                onChangeChannel={setActiveChannel}
                onUpdateDesign={onUpdateDesign}
                onNotify={onNotify}
              />
            ) : activeSubModule === "analyze" ? (
              <MetrologyAnalyzeView
                design={activeDesign}
                dimension={activeDimension}
                allScopedDimensions={allScopedDimensions}
                allDimensions={dimensions}
                pointGroups={pointGroups}
                channel={activeChannel}
                onChangeChannel={setActiveChannel}
              />
            ) : !activeDimension || !currentEntry ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState
                  icon={<FileText className="h-6 w-6" />}
                  title={t("metrology.emptyReportTitle")}
                  description={t("metrology.emptyReportDescription")}
                  actions={
                    canEditActiveDesignScope ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={openAddDimsModal}
                      >
                        <Plus className="h-4 w-4" />
                        {t("metrology.addDimensions")}
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                {activeDimensionHeader && (
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-border-subtle bg-surface-chrome/90 px-3 py-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-ink-primary">
                          {activeDimensionHeader.idLabel}
                        </span>
                        {activeDimensionHeader.showBalloonBadge && (
                          <span className="rounded border border-border-subtle bg-surface-canvas px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                            {activeDimensionHeader.balloonLabel}
                          </span>
                        )}
                      </div>

                      <span
                        className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-wide uppercase ${KIND_BADGE_CLASSES[activeDimensionHeader.kind]}`}
                      >
                        {activeDimensionHeader.categoryLabel}
                      </span>

                      {activeDimensionHeader.dimensionType && (
                        <Badge tone="neutral" className="font-mono text-[10px]">
                          {activeDimensionHeader.dimensionType}
                        </Badge>
                      )}

                      {activeDimensionHeader.quantity > 1 && (
                        <Badge tone="neutral" className="font-mono text-[10px]">
                          ×{activeDimensionHeader.quantity}
                        </Badge>
                      )}

                      {(activeDimensionHeader.specPrimary ||
                        activeDimensionHeader.specSecondary) && (
                        <div className="flex items-center gap-1.5 border-l border-border-subtle pl-2.5 font-mono text-xs">
                          {activeDimensionHeader.specPrimary && (
                            <span className="font-medium text-ink-primary">
                              {activeDimensionHeader.specPrimary}
                            </span>
                          )}
                          {activeDimensionHeader.specSecondary && (
                            <span className="text-ink-secondary">
                              {activeDimensionHeader.specSecondary}
                            </span>
                          )}
                        </div>
                      )}

                      {(activeDimensionHeader.drawingLabel ||
                        activeDimensionHeader.locationLabel) && (
                        <div className="flex items-center gap-1 border-l border-border-subtle pl-2.5 font-mono text-[11px] text-ink-muted">
                          <MapPin className="h-3 w-3 shrink-0 text-ink-subtle" />
                          <span>
                            {[
                              activeDimensionHeader.drawingLabel,
                              activeDimensionHeader.locationLabel,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>
                      )}

                      {activeDimensionHeader.notes && (
                        <span
                          title={activeDimensionHeader.notes}
                          className="max-w-[320px] truncate border-l border-border-subtle pl-2.5 text-[11px] text-ink-muted"
                        >
                          {activeDimensionHeader.notes}
                        </span>
                      )}
                    </div>

                    <Button
                      variant="secondary"
                      size="xs"
                      className="shrink-0"
                      onClick={() => {
                        if (onLocateDimensionInDrawing) {
                          onLocateDimensionInDrawing(
                            activeDesign.drawingId,
                            activeDesign.annotsetId,
                            activeDimension.id,
                          );
                        } else {
                          onGoToDrawing(
                            activeDesign.drawingId,
                            activeDesign.annotsetId,
                          );
                        }
                      }}
                      title={t("metrology.viewInDrawing")}
                    >
                      <ExternalLink className="h-3 w-3" />
                      {t("metrology.viewInDrawing")}
                    </Button>
                  </div>
                )}

                <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-px bg-border-subtle">
                {/* Top-Left: Lab Measurement Process */}
                <MetrologyProcessQuadrant
                  ref={labProcessRef}
                  key={`${activeDesign.id}:${activeDimension.id}:lab`}
                  mode="lab"
                  readOnly={readOnly || Boolean(activeDesign.locked)}
                  plans={labPlans}
                  activePlanId={activeLabPlan?.id ?? null}
                  onActivePlanIdChange={setActiveLabPlanId}
                  mentionCandidates={labMentionCandidates}
                  onStepEditingChange={handleLabStepEditingChange}
                  onClickMtdMention={(c) => handleClickMtdMention(c, "lab")}
                  onClickAnnotMention={(c) => handleClickAnnotMention(c, "lab")}
                  onChangePlans={(nextPlans) =>
                    handleUpdateCurrentEntry((e) => applyLabPlans(e, nextPlans))
                  }
                />

                {/* Top-Right: Shop-Floor Gage Process */}
                <MetrologyProcessQuadrant
                  ref={gageProcessRef}
                  key={`${activeDesign.id}:${activeDimension.id}:gage`}
                  mode="gage"
                  readOnly={readOnly || Boolean(activeDesign.locked)}
                  plans={gagePlans}
                  activePlanId={activeGagePlan?.id ?? null}
                  onActivePlanIdChange={setActiveGagePlanId}
                  mentionCandidates={gageMentionCandidates}
                  onStepEditingChange={handleGageStepEditingChange}
                  onClickMtdMention={(c) => handleClickMtdMention(c, "gage")}
                  onClickAnnotMention={(c) => handleClickAnnotMention(c, "gage")}
                  onChangePlans={(nextPlans) =>
                    handleUpdateCurrentEntry((e) => applyGagePlans(e, nextPlans))
                  }
                />

                {/* Bottom-Left: Lab Drawings / Figures */}
                <MetrologyFigureQuadrant
                  key={`${activeDesign.id}:${activeDimension.id}:lab-fig:${activeLabPlan?.id ?? ""}`}
                  mode="lab"
                  readOnly={readOnly || Boolean(activeDesign.locked)}
                  figures={activeLabPlanFigures}
                  allEntryFigures={effectiveLabPlanFigures}
                  dimension={activeDimension}
                  boundDrawingId={activeDesign.drawingId}
                  linkedPoints={linkedDrawingPoints}
                  linkedNotes={linkedDrawingNotes}
                  allDrawingPoints={activeDrawingPoints}
                  allDimensionPoints={labPlanPoints}
                  allDimensionLines={labPlanLines}
                  allDimensionCircles={labPlanCircles}
                  allDimensionEllipses={labPlanEllipses}
                  allDimensionPlanes={labPlanPlanes}
                  highlightRequest={
                    highlightState?.figureMode === "lab"
                      ? highlightState.request
                      : null
                  }
                  pickPointActive={
                    activeStepEditorMode === "lab" && !readOnly && !activeDesign.locked
                  }
                  onPickPoint={handlePickPointForStep}
                  onChangeFigures={(nextFigs) => {
                    const targetPlanId = activeLabPlan?.id;
                    if (!targetPlanId) return;
                    handleUpdateCurrentEntry((e) =>
                      applyLabPlanFigures(e, targetPlanId, nextFigs),
                    );
                  }}
                  onImportImageFile={onImportImageFile}
                  onNotify={onNotify}
                />

                {/* Bottom-Right: Gage Schematic / Figures */}
                <MetrologyFigureQuadrant
                  key={`${activeDesign.id}:${activeDimension.id}:gage-fig:${activeGagePlan?.id ?? ""}`}
                  mode="gage"
                  readOnly={readOnly || Boolean(activeDesign.locked)}
                  figures={activeGagePlanFigures}
                  allEntryFigures={activeGagePlanFigures}
                  dimension={activeDimension}
                  boundDrawingId={activeDesign.drawingId}
                  linkedPoints={linkedDrawingPoints}
                  linkedNotes={linkedDrawingNotes}
                  allDrawingPoints={activeDrawingPoints}
                  allDimensionPoints={gagePlanPoints}
                  allDimensionLines={gagePlanLines}
                  allDimensionCircles={gagePlanCircles}
                  allDimensionEllipses={gagePlanEllipses}
                  allDimensionPlanes={gagePlanPlanes}
                  highlightRequest={
                    highlightState?.figureMode === "gage"
                      ? highlightState.request
                      : null
                  }
                  pickPointActive={
                    activeStepEditorMode === "gage" && !readOnly && !activeDesign.locked
                  }
                  onPickPoint={handlePickPointForStep}
                  onChangeFigures={(nextFigs) => {
                    const targetPlanId = activeGagePlan?.id;
                    if (!targetPlanId) return;
                    handleUpdateCurrentEntry((e) =>
                      applyGagePlanFigures(e, targetPlanId, nextFigs),
                    );
                  }}
                  onImportImageFile={onImportImageFile}
                  onNotify={onNotify}
                />
                </div>
              </div>
            )}
          </main>
        </div>
      )}

      {/* Portal Floating Menu for Design Actions */}
      {menuState && menuDesign && (() => {
        const canLifecycle =
          !readOnly &&
          (canManageDesignLifecycle
            ? canManageDesignLifecycle(menuDesign.id)
            : true);
        const canCollab = Boolean(
          onCollaborateDesign && canCollaborateDesign?.(menuDesign.id),
        );
        return (
        <FloatingMenu
          x={menuState.x}
          y={menuState.y}
          onPointerDown={(e) => e.stopPropagation()}
          className="w-44 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          {canCollab && (
            <>
              <button
                type="button"
                onClick={() => {
                  setMenuState(null);
                  onCollaborateDesign?.(menuDesign.id, menuDesign.name);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
              >
                <Users className="h-3.5 w-3.5" />
                {t("collab.menuAction")}
              </button>
              <div className="my-1 border-t border-border-subtle" />
            </>
          )}
          <button
            type="button"
            disabled={!canLifecycle}
            onClick={() => {
              setRenamingDesignId(menuDesign.id);
              setRenameValue(menuDesign.name);
              setMenuState(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Pencil className="h-3.5 w-3.5" />
            {t("metrology.rename")}
          </button>
          {!menuDesign.locked && (
            <button
              type="button"
              disabled={!canLifecycle}
              onClick={() => {
                const target = menuDesign;
                setMenuState(null);
                handleLockDesign(target);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Lock className="h-3.5 w-3.5 text-emerald-400" />
              {t("metrology.lockDesign")}
            </button>
          )}
          <button
            type="button"
            disabled={!effectiveCanCreateDesign}
            onClick={() => {
              onDuplicateDesign(menuDesign.id);
              setMenuState(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CopyPlus className="h-3.5 w-3.5" />
            {t("metrology.duplicate")}
          </button>
          {!menuDesign.locked && (
            <button
              type="button"
              disabled={!canLifecycle || rebindTargetOptions.length === 0}
              onClick={() => {
                onSelectDesign(menuDesign.id);
                setMenuState(null);
                openRebindModal();
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t("metrology.rebind")}
            </button>
          )}
          <div className="my-1 border-t border-border-subtle" />
          <button
            type="button"
            disabled={!canLifecycle}
            onClick={() => {
              const target = menuDesign;
              setMenuState(null);
              void handleDeleteDesign(target);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-rose-400 hover:bg-rose-950/50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t("metrology.delete")}
          </button>
        </FloatingMenu>
        );
      })()}

      {/* Portal Floating Menu for Verify Study Cards (GRR / ARR) */}
      {verifyCardMenu && activeDesign && (
        <FloatingMenu
          x={verifyCardMenu.x}
          y={verifyCardMenu.y}
          onPointerDown={(e) => e.stopPropagation()}
          className="w-48 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              setVerifyCardMenu(null);
              setOpenVerifySettingsToken((n) => n + 1);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <Settings2 className="h-3.5 w-3.5" />
            {t("metrology.studySettings")}
          </button>
          <div className="my-1 border-t border-border-subtle" />
          <button
            type="button"
            onClick={() => {
              const kind = verifyCardMenu.kind;
              setVerifyCardMenu(null);
              void handleClearVerifyStudyData(kind);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-rose-400 hover:bg-rose-950/50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t("metrology.clearStudyData")}
          </button>
        </FloatingMenu>
      )}

      {/* Portal Floating Menu for Sidebar Dimension Actions */}
      {dimContextMenu && dimContextMenu.targetIds.length > 0 && activeDesign && (
        <FloatingMenu
          x={dimContextMenu.x}
          y={dimContextMenu.y}
          onPointerDown={(e) => e.stopPropagation()}
          className="w-52 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              const firstId = dimContextMenu.targetIds[0];
              setDimContextMenu(null);
              if (firstId && onLocateDimensionInDrawing) {
                onLocateDimensionInDrawing(
                  activeDesign.drawingId,
                  activeDesign.annotsetId,
                  firstId,
                );
              } else {
                onGoToDrawing(activeDesign.drawingId, activeDesign.annotsetId);
              }
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <FileText className="h-3.5 w-3.5" />
            {t("metrology.viewInDrawing")}
          </button>
          {activeSubModule === "design" && activeDesign.locked && (
            <button
              type="button"
              onClick={() => {
                const firstId = dimContextMenu.targetIds[0];
                setDimContextMenu(null);
                if (firstId) onSelectDimension(firstId);
                onSelectSubModule("analyze");
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              {t("metrology.viewInAnalyze")}
            </button>
          )}
          {activeSubModule === "analyze" && (
            <button
              type="button"
              onClick={() => {
                const firstId = dimContextMenu.targetIds[0];
                setDimContextMenu(null);
                if (firstId) onSelectDimension(firstId);
                onSelectSubModule("design");
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              <DraftingCompass className="h-3.5 w-3.5" />
              {t("metrology.viewInDesign")}
            </button>
          )}
          {activeSubModule === "design" && !activeDesign.locked && (
            <>
              <div className="my-1 border-t border-border-subtle" />
              <button
                type="button"
                disabled={!canEditActiveDesignScope}
                onClick={() => {
                  const targets = [...dimContextMenu.targetIds];
                  setDimContextMenu(null);
                  void handleConfirmRemoveDimensions(targets);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-rose-400 hover:bg-rose-950/50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {dimContextMenu.targetIds.length === 1
                  ? t("metrology.removeDimensionFromReport")
                  : t("metrology.removeSelectedDimensions", {
                      count: dimContextMenu.targetIds.length,
                    })}
              </button>
            </>
          )}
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
                  {opt.isLatestDrawing ? `[${t("drawings.latest")}] ` : ""}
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
                  {opt.isLatestDrawing ? `[${t("drawings.latest")}] ` : ""}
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

      {/* Add Dimensions Modal */}
      <Modal
        open={addDimsOpen}
        onClose={() => setAddDimsOpen(false)}
        title={t("metrology.addDimensionsModalTitle")}
        icon={<Plus className="h-4 w-4 text-ink-muted" />}
        size="lg"
        className="h-[640px] max-h-[calc(100vh-48px)] w-[780px] max-w-[calc(100vw-32px)]"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          {/* Facet Filter Strips (aligned with Measurement Scope) */}
          <div className="shrink-0 space-y-2">
            {/* Annotation Kind */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-16 shrink-0 text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
                {t("measurement.scopeFacetKind")}
              </span>
              {PRIMARY_MEASURABLE_KINDS.map((kind) => {
                const info = modalKindCounts[kind];
                if (info.total === 0) return null;
                const active = filterKinds.has(kind);
                const label =
                  kind === "linear"
                    ? t("annotations.kindLinear")
                    : kind === "gdt"
                      ? "GD&T"
                      : t("annotations.kindRequirement");
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() =>
                      setFilterKinds((prev) => toggleSetValue(prev, kind))
                    }
                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      active
                        ? "border-blue-500/60 bg-blue-500/15 text-blue-200"
                        : "border-border-subtle bg-surface-canvas/60 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                    }`}
                  >
                    <span>{label}</span>
                    <span className="font-mono text-[10px] text-ink-subtle">
                      {info.added}/{info.total}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Dimension Type */}
            {modalAvailableDimTypes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-16 shrink-0 text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
                  {t("measurement.scopeFacetDimType")}
                </span>
                {modalAvailableDimTypes.map(([dimType, info]) => {
                  const active = filterDimTypes.has(dimType);
                  const label = dimType || t("measurement.scopeUntyped");
                  return (
                    <button
                      key={dimType || "__untyped__"}
                      type="button"
                      onClick={() =>
                        setFilterDimTypes((prev) =>
                          toggleSetValue(prev, dimType),
                        )
                      }
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                        active
                          ? "border-blue-500/60 bg-blue-500/15 text-blue-200"
                          : "border-border-subtle bg-surface-canvas/60 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                      }`}
                    >
                      <span>{label}</span>
                      <span className="text-[10px] text-ink-subtle">
                        {info.added}/{info.total}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Page */}
            {modalAvailablePages.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-16 shrink-0 text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
                  {t("measurement.scopeFacetPage")}
                </span>
                {modalAvailablePages.map(([pageKey, info]) => {
                  const active = filterPages.has(pageKey);
                  const label =
                    pageKey === SCOPE_UNASSIGNED_PAGE
                      ? t("measurement.scopeUnassignedPage")
                      : `P${pageKey}`;
                  return (
                    <button
                      key={pageKey}
                      type="button"
                      onClick={() =>
                        setFilterPages((prev) => toggleSetValue(prev, pageKey))
                      }
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                        active
                          ? "border-blue-500/60 bg-blue-500/15 text-blue-200"
                          : "border-border-subtle bg-surface-canvas/60 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                      }`}
                    >
                      <span>{label}</span>
                      <span className="text-[10px] text-ink-subtle">
                        {info.added}/{info.total}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Search, Balloon Range, Status & Reset */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <div className="relative min-w-[180px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                <Input
                  surface="on-chrome"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder={t("metrology.searchDimensions")}
                  className="h-7 pl-8 text-xs"
                />
              </div>
              <Input
                surface="on-chrome"
                value={filterBalloonRange}
                onChange={(e) => setFilterBalloonRange(e.target.value)}
                placeholder={t("metrology.balloonRangePlaceholder")}
                className="h-7 w-44 font-mono text-xs"
              />
              <div className="flex items-center rounded border border-border-subtle bg-surface-canvas/60 p-0.5">
                {(
                  [
                    ["all", t("annotations.tabAll")],
                    ["included", t("metrology.alreadyAdded")],
                    ["excluded", t("metrology.statusNotAdded")],
                  ] as const
                ).map(([st, label]) => {
                  const active = filterStatus === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setFilterStatus(st)}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        active
                          ? "bg-surface-raised text-ink-primary"
                          : "text-ink-muted hover:text-ink-secondary"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              {hasActiveModalFilter && (
                <Button variant="ghost" size="xs" onClick={resetModalFilters}>
                  <RotateCcw className="h-3 w-3" />
                  {t("measurement.scopeResetFilters")}
                </Button>
              )}
            </div>
          </div>

          {/* Batch Action Strip */}
          <div className="flex shrink-0 items-center justify-between border-y border-border-subtle py-1.5 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono text-ink-muted">
                {t("metrology.matchingCount", {
                  count: modalFilteredDimensions.length,
                })}
              </span>
              {selectableModalDimensions.length > 0 && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    setSelectedDimIds((prev) => {
                      const next = new Set(prev);
                      for (const d of selectableModalDimensions) {
                        next.add(d.id);
                      }
                      return next;
                    })
                  }
                >
                  {t("metrology.selectAllMatching")}
                </Button>
              )}
              {selectedDimIds.size > 0 && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setSelectedDimIds(new Set())}
                >
                  {t("metrology.clearSelection")}
                </Button>
              )}
            </div>
            <span className="font-mono text-ink-secondary">
              {t("metrology.selectedCount", { count: selectedDimIds.size })}
            </span>
          </div>

          {/* Checklist */}
          <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1">
            {modalFilteredDimensions.length === 0 ? (
              <div className="py-8 text-center text-xs text-ink-subtle">
                {t("metrology.noMatchingDimensions")}
              </div>
            ) : (
              modalFilteredDimensions.map((dim) => {
                const alreadyAdded = includedDimIdSet.has(dim.id);
                const checked = !alreadyAdded && selectedDimIds.has(dim.id);
                const kind = getAnnotationKind(dim) as PrimaryMeasurableKind;
                const page = getAnnotationPage(dim);
                return (
                  <label
                    key={dim.id}
                    className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors ${
                      alreadyAdded
                        ? "cursor-not-allowed border-transparent bg-surface-canvas/40 opacity-50"
                        : checked
                          ? "cursor-pointer border-blue-500/50 bg-surface-raised text-ink-primary"
                          : "cursor-pointer border-border-subtle/50 bg-surface-canvas/60 text-ink-secondary hover:bg-surface-canvas"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <input
                        type="checkbox"
                        disabled={alreadyAdded}
                        checked={checked}
                        onChange={() => {
                          if (alreadyAdded) return;
                          setSelectedDimIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(dim.id)) next.delete(dim.id);
                            else next.add(dim.id);
                            return next;
                          });
                        }}
                        className="h-3.5 w-3.5 shrink-0 rounded border-border-control accent-blue-500"
                      />
                      <span className="min-w-0 flex-1 truncate font-mono font-medium">
                        {dim.name.trim() || dim.nominal || `Dim #${dim.balloonNumber}`}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] text-ink-subtle">
                      {dim.dimensionType && (
                        <span className="rounded border border-border-subtle bg-surface-chrome px-1.5 py-0.5 text-ink-secondary">
                          {dim.dimensionType}
                        </span>
                      )}
                      <Badge
                        tone={kind === "linear" ? "active" : "neutral"}
                        className={
                          kind === "gdt"
                            ? "border-cyan-500/35 bg-cyan-500/10 text-[10px] text-cyan-200"
                            : "text-[10px]"
                        }
                      >
                        {kind === "gdt"
                          ? "GD&T"
                          : kind === "linear"
                            ? t("annotations.kindLinear")
                            : t("annotations.kindRequirement")}
                      </Badge>
                      {dim.nominal && (
                        <span>
                          {dim.nominal}
                          {dim.unit}
                        </span>
                      )}
                      <span>
                        {page !== null
                          ? `P${page}`
                          : t("measurement.scopeUnassignedPage")}
                      </span>
                      {alreadyAdded && (
                        <Badge tone="neutral">{t("metrology.alreadyAdded")}</Badge>
                      )}
                    </div>
                  </label>
                );
              })
            )}
          </div>

          <div className="mt-1 flex shrink-0 justify-end gap-2 border-t border-border-subtle pt-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setAddDimsOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!activeDesign || selectedDimIds.size === 0}
              onClick={() => {
                if (!activeDesign || selectedDimIds.size === 0) return;
                const orderedIds = allScopedDimensions
                  .filter((d) => selectedDimIds.has(d.id))
                  .map((d) => d.id);
                onUpdateDesign(
                  addDimensionsToMetrologyDesign(activeDesign, orderedIds),
                );
                if (!activeDimension && orderedIds[0]) {
                  onSelectDimension(orderedIds[0]);
                }
                setAddDimsOpen(false);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              {t("metrology.addSelectedDimensions", {
                count: selectedDimIds.size,
              })}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Lock Design Secondary Confirmation Modal */}
      <Modal
        open={Boolean(pendingLockDesign)}
        onClose={() => setPendingLockDesign(null)}
        title={t("metrology.lockDesignTitle")}
        icon={<Lock className="h-4 w-4 text-emerald-400" />}
        size="sm"
      >
        {pendingLockDesign && (() => {
          const lockMeta = resolveAnnotsetById(
            drawings,
            pendingLockDesign.drawingId,
            pendingLockDesign.annotsetId,
          );
          const lockDimCount =
            pendingLockDesign.includedDimensionIds !== undefined
              ? pendingLockDesign.includedDimensionIds.length
              : getMetrologyDimensionsForAnnotset(
                  dimensions,
                  pendingLockDesign.drawingId,
                  pendingLockDesign.annotsetId,
                ).length;
          return (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-ink-primary">
                {t("metrology.confirmLockDesign", {
                  name: pendingLockDesign.name,
                })}
              </p>

              <div className="rounded-lg border border-border-subtle bg-surface-canvas/80 p-3">
                <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-[11px]">
                  <dt className="text-ink-subtle">
                    {t("metrology.lockDesignFieldDesign")}
                  </dt>
                  <dd
                    className="truncate font-mono text-ink-primary"
                    title={pendingLockDesign.name}
                  >
                    {pendingLockDesign.name}
                  </dd>

                  <dt className="text-ink-subtle">
                    {t("metrology.lockDesignFieldAnnotset")}
                  </dt>
                  <dd className="truncate font-mono text-ink-primary">
                    {lockMeta
                      ? `${lockMeta.drawing.version?.trim() || lockMeta.drawing.filename} / ${lockMeta.annotset.name}`
                      : pendingLockDesign.annotsetId}
                  </dd>

                  <dt className="text-ink-subtle">
                    {t("metrology.lockDesignFieldDimensions")}
                  </dt>
                  <dd className="font-mono text-ink-primary">{lockDimCount}</dd>
                </dl>
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-amber-800/60 bg-amber-950/30 px-3 py-2.5 text-[11px] leading-relaxed text-amber-200/90">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>{t("metrology.lockDesignWarning")}</span>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPendingLockDesign(null)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleConfirmLockDesign}
                >
                  <Lock className="h-3.5 w-3.5" />
                  {t("metrology.lockDesignConfirmAction")}
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
});
