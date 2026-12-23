import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  CopyPlus,
  Crosshair,
  Filter,
  FolderMinus,
  FolderPlus,
  GripVertical,
  LocateFixed,
  Lock,
  MapPin,
  MapPinOff,
  MessageSquare,
  Pencil,
  Plus,
  ScanText,
  Search,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import {
  ANNOTATION_KIND_OPTIONS,
  createDefaultGdtSpec,
  createDefaultPointSpec,
  GDT_SYMBOL_OPTIONS,
  getAnnotationKind,
  getAvailableDatums,
  getGdtRules,
  getGdtSymbolGlyph,
  getMaterialConditionGlyph,
  isEditableElementTarget,
  MATERIAL_CONDITION_OPTIONS,
  resolveEditModeShortcut,
  sanitizeGdtSpec,
} from "../lib/annotations";
import {
  DEFAULT_DIMENSION_FILTER,
  assignPointsToLinkedSet,
  collectAvailableDimensionTypes,
  compareAnnotationId,
  computePointDragGhostPosition,
  countActiveDimensionFilters,
  countEffectiveLinkedPoints,
  filterDimensions,
  findPointLinkedSet,
  findTypeCompletion,
  formatScopedAnnotationLabel,
  formatTolerance,
  getAnnotationPage,
  getAnnotationSectionKey,
  getLinkedPointCountMismatch,
  isDimensionFilterActive,
  removePointsFromLinkedSets,
  searchDimensions,
  validateDimensionId,
  type DimensionFilterState,
  type DimensionPlacementFilter,
  type DimensionReviewFilter,
} from "../lib/dimensions";
import { acquireDragSelectionGuard } from "../lib/dragSelectionGuard";
import { evaluateFormulaInput } from "../lib/mathEval";
import { resolveLinkedPointDisplayTokens } from "../lib/pointGroups";
import {
  computeDimensionReviewSnapshot,
  type DimensionReviewEntry,
} from "../lib/reviewDiff";
import { computeContainedScrollTop } from "../lib/viewerState";
import { formatMarkerLocation } from "../lib/drawingGrid";
import { useI18n } from "../contexts/I18nContext";
import type { Translator } from "../lib/i18n";
import { FloatingMenu, Input } from "./ui";
import { AnnotsetModeMenu } from "./AnnotsetModeMenu";
import type {
  AnnotationKind,
  Dimension,
  DimensionUnit,
  DrawingAnnotsetMode,
  GdtDatumRef,
  GdtSpec,
  GdtSymbol,
  LinkedPointSet,
  MaterialCondition,
  PageGridConfig,
  PointGroup,
  PointSpec,
} from "../types/project";

const DIMENSION_UNIT_OPTIONS: ReadonlyArray<{
  value: DimensionUnit;
  label: string;
}> = [
  { value: "", label: "—" },
  { value: "mm", label: "mm" },
  { value: "in", label: "in" },
  { value: "deg", label: "deg" },
];

export interface DimensionSidebarProps {
  isActive?: boolean;
  readOnly?: boolean;
  onDuplicateToEdit?: () => void;
  dimensions: Dimension[];
  dimensionFilter?: DimensionFilterState;
  onDimensionFilterChange?: (next: DimensionFilterState) => void;
  pointGroups?: PointGroup[];
  selectedDimensionId: string | null;
  selectedDimensionIds?: string[];
  editingDimensionId: string | null;
  placingDimensionId: string | null;
  pointCaptureDimensionId?: string | null;
  focusNameKey: number;
  hasProject: boolean;
  currentPage?: number;
  pageCount?: number;
  scrollToDimensionRequest?: {
    id: string;
    key: number;
    block?: ScrollLogicalPosition;
  } | null;
  activeDrawingFilename?: string | null;
  pageGrids?: PageGridConfig[];
  annotsetMode?: DrawingAnnotsetMode;
  onSelectAnnotsetMode?: (mode: DrawingAnnotsetMode) => void;
  openDiscussionCount?: number;
  onBackToDrawings?: () => void;
  onJumpToPage?: (page: number) => void;
  onVisiblePageChange?: (page: number) => void;
  onAddDimension: (insertSlot?: number, targetPage?: number | null) => void;
  onSortDimensions: () => void;
  onReorderDimensions: (sourceId: string, targetSlot: number) => void;
  onSelectDimension: (id: string) => void;
  onSelectDimensions?: (ids: string[], primaryId: string) => void;
  onStartEditing: (id: string) => void;
  onFinishEditing: () => void;
  onCancelEditing: () => void;
  onUpdateDimension: (id: string, patch: Partial<Dimension>) => void;
  onDuplicateDimension: (id: string) => void;
  onDuplicateDimensions: (ids: string[]) => void;
  onDeleteDimension: (id: string) => void;
  onStartPlacing: (id: string) => void;
  onClearMarker: (id: string) => void;
  onAutoRecognizeDimension?: (id: string) => void | Promise<void>;
  onCreatePointGroup?: (pointIds: string[]) => void;
  onRenamePointGroup?: (groupId: string, name: string) => void;
  onTogglePointGroupCollapsed?: (groupId: string) => void;
  onSetAllPointGroupsCollapsed?: (collapsed: boolean) => void;
  onDeletePointGroup?: (groupId: string) => void;
  onResumePointEntryForGroup?: (groupId: string) => void;
  onAddPointsToGroup?: (groupId: string, pointIds: string[]) => void;
  onRemovePointsFromGroups?: (pointIds: string[]) => void;
  reviewResults?: Record<string, DimensionReviewEntry>;
  onAcceptReview?: (dimensionId: string) => void;
  onFlagReview?: (dimensionId: string) => void;
  onDismissFlaggedReview?: (dimensionId: string) => void;
  restoreScrollTop?: { key: number; scrollTop: number } | null;
  onScrollTopChange?: (scrollTop: number) => void;
  onOpenAnnotationsOverlay?: () => void;
}

interface InlineEditCardProps {
  dimension: Dimension;
  allDimensions: Dimension[];
  pointGroups?: PointGroup[];
  isPlacing: boolean;
  isCapturingPoint?: boolean;
  focusNameKey: number;
  onUpdate: (id: string, patch: Partial<Dimension>) => void;
  onDone: () => void;
  onCancel: () => void;
  onDelete: (id: string) => void;
  onStartPlacing: (id: string) => void;
  onClearMarker: (id: string) => void;
  onAutoRecognize?: (id: string) => void | Promise<void>;
}

function normalizeGdtSpec(spec: GdtSpec | null | undefined): GdtSpec {
  const base = createDefaultGdtSpec();
  if (!spec) return base;
  const datums: GdtDatumRef[] = [0, 1, 2].map((i) => ({
    datum: spec.datums?.[i]?.datum ?? "",
    materialCondition: spec.datums?.[i]?.materialCondition ?? "",
  }));
  return {
    symbol: spec.symbol || base.symbol,
    diameterZone: Boolean(spec.diameterZone),
    tolerance: spec.tolerance ?? "",
    materialCondition: spec.materialCondition ?? "",
    datums,
  };
}

function normalizePointSpec(spec: PointSpec | null | undefined): PointSpec {
  if (!spec) return createDefaultPointSpec();
  return {
    x: spec.x ?? "",
    y: spec.y ?? "",
    z: spec.z ?? "",
    datums: [
      spec.datums?.[0] ?? "",
      spec.datums?.[1] ?? "",
      spec.datums?.[2] ?? "",
    ],
  };
}

function FeatureControlFrame({ gdt }: { gdt: GdtSpec }) {
  const rules = getGdtRules(gdt.symbol);
  const glyph = getGdtSymbolGlyph(gdt.symbol);
  const tolText = gdt.tolerance.trim() || "0.00";
  const mcGlyph = rules.allowMaterialCondition
    ? getMaterialConditionGlyph(gdt.materialCondition)
    : "";
  const activeDatums = rules.allowDatums
    ? gdt.datums.filter((d) => d.datum.trim().length > 0)
    : [];

  return (
    <div className="inline-flex max-w-full items-stretch overflow-hidden rounded border border-neutral-600 bg-neutral-950 font-mono text-[11px] text-neutral-100">
      <span className="flex items-center justify-center px-1.5 py-0.5 text-sm leading-none text-blue-300">
        {glyph}
      </span>
      <span className="flex items-center gap-0.5 border-l border-neutral-600 px-1.5 py-0.5">
        {rules.allowDiameterZone && gdt.diameterZone && (
          <span className="text-neutral-300">⌀</span>
        )}
        <span>{tolText}</span>
        {mcGlyph && <span className="text-amber-300">{mcGlyph}</span>}
      </span>
      {activeDatums.map((d, idx) => {
        const dMc = rules.allowDatumMaterialCondition
          ? getMaterialConditionGlyph(d.materialCondition)
          : "";
        return (
          <span
            key={idx}
            className="flex items-center gap-0.5 border-l border-neutral-600 px-1.5 py-0.5 text-amber-200"
          >
            <span>{d.datum.trim()}</span>
            {dMc && <span className="text-amber-300">{dMc}</span>}
          </span>
        );
      })}
    </div>
  );
}

function getKindLabel(kind: AnnotationKind, t: Translator): string {
  switch (kind) {
    case "linear":
      return t("dimensions.kindLinear");
    case "gdt":
      return "GD&T";
    case "requirement":
      return t("dimensions.kindRequirement");
    case "note":
      return t("dimensions.kindNote");
    case "point":
      return t("dimensions.kindPoint");
    case "datum":
      return t("dimensions.kindDatum");
  }
}

function getGdtSymbolLabel(symbol: GdtSymbol, t: Translator): string {
  switch (symbol) {
    case "flatness":
      return t("dimensions.gdtFlatness");
    case "straightness":
      return t("dimensions.gdtStraightness");
    case "circularity":
      return t("dimensions.gdtCircularity");
    case "cylindricity":
      return t("dimensions.gdtCylindricity");
    case "profile_line":
      return t("dimensions.gdtProfileLine");
    case "profile_surface":
      return t("dimensions.gdtProfileSurface");
    case "perpendicularity":
      return t("dimensions.gdtPerpendicularity");
    case "angularity":
      return t("dimensions.gdtAngularity");
    case "parallelism":
      return t("dimensions.gdtParallelism");
    case "position":
      return t("dimensions.gdtPosition");
    case "concentricity":
      return t("dimensions.gdtConcentricity");
    case "symmetry":
      return t("dimensions.gdtSymmetry");
    case "circular_runout":
      return t("dimensions.gdtCircularRunout");
    case "total_runout":
      return t("dimensions.gdtTotalRunout");
  }
}

function getGdtGroupLabel(
  group: "Form" | "Profile" | "Orientation" | "Location" | "Runout",
  t: Translator,
): string {
  switch (group) {
    case "Form":
      return t("dimensions.gdtGroupForm");
    case "Profile":
      return t("dimensions.gdtGroupProfile");
    case "Orientation":
      return t("dimensions.gdtGroupOrientation");
    case "Location":
      return t("dimensions.gdtGroupLocation");
    case "Runout":
      return t("dimensions.gdtGroupRunout");
  }
}

function InlineEditCard({
  dimension,
  allDimensions,
  pointGroups = [],
  isPlacing,
  isCapturingPoint = false,
  focusNameKey,
  onUpdate,
  onDone,
  onCancel,
  onDelete,
  onStartPlacing,
  onClearMarker,
  onAutoRecognize,
}: InlineEditCardProps) {
  const { t } = useI18n();
  const typeInputRef = useRef<HTMLInputElement | null>(null);
  const idInputRef = useRef<HTMLInputElement | null>(null);
  const kindMenuRef = useRef<HTMLDivElement | null>(null);
  const [kindMenuOpen, setKindMenuOpen] = useState<boolean>(false);
  const [isRecognizing, setIsRecognizing] = useState<boolean>(false);
  const [idError, setIdError] = useState<string | null>(null);
  const [qtyText, setQtyText] = useState<string>(
    dimension.quantity && dimension.quantity > 1
      ? String(dimension.quantity)
      : "",
  );

  const kind = getAnnotationKind(dimension);
  const dimPage = getAnnotationPage(dimension);
  const availableDatums = getAvailableDatums(allDimensions);
  const linkedPointIds = dimension.linkedPointIds ?? [];
  const linkedNoteIds = dimension.linkedNoteIds ?? [];
  const [showOtherPagePoints, setShowOtherPagePoints] = useState(false);
  const [showOtherPageNotes, setShowOtherPageNotes] = useState(false);

  useEffect(() => {
    setShowOtherPagePoints(false);
    setShowOtherPageNotes(false);
  }, [dimension.id]);

  const allNamedPoints = allDimensions
    .filter(
      (d) => getAnnotationKind(d) === "point" && d.name.trim().length > 0,
    )
    .sort((a, b) => compareAnnotationId(a.name, b.name));
  const samePageOrLinkedPoints = allNamedPoints.filter(
    (d) =>
      (dimPage !== null && d.marker?.page === dimPage) ||
      linkedPointIds.includes(d.id),
  );
  const otherPagePoints = allNamedPoints.filter(
    (d) =>
      !(dimPage !== null && d.marker?.page === dimPage) &&
      !linkedPointIds.includes(d.id),
  );
  const availablePoints = showOtherPagePoints
    ? allNamedPoints
    : samePageOrLinkedPoints;
  const allNamedNotes = allDimensions
    .filter(
      (d) => getAnnotationKind(d) === "note" && d.name.trim().length > 0,
    )
    .sort((a, b) => compareAnnotationId(a.name, b.name));
  const samePageOrLinkedNotes = allNamedNotes.filter(
    (d) =>
      (dimPage !== null && d.marker?.page === dimPage) ||
      linkedNoteIds.includes(d.id),
  );
  const otherPageNotes = allNamedNotes.filter(
    (d) =>
      !(dimPage !== null && d.marker?.page === dimPage) &&
      !linkedNoteIds.includes(d.id),
  );
  const availableNotes = showOtherPageNotes
    ? allNamedNotes
    : samePageOrLinkedNotes;
  const gdt = normalizeGdtSpec(dimension.gdt);
  const gdtRules = getGdtRules(gdt.symbol);
  const point = normalizePointSpec(dimension.point);

  const linkedPointSets = dimension.linkedPointSets ?? [];
  const [pointSetDrag, setPointSetDrag] = useState<{
    pointIds: string[];
    label: string;
    fromSetId?: string;
    pointerId: number;
    startX: number;
    startY: number;
    clientX: number;
    clientY: number;
    active: boolean;
    hoverSetId: string | null;
  } | null>(null);
  const pointSetDragRef = useRef(pointSetDrag);
  pointSetDragRef.current = pointSetDrag;
  const justDraggedPointRef = useRef(false);

  const toggleLinkedPoint = (pointId: string) => {
    const exists = linkedPointIds.includes(pointId);
    const next = exists
      ? linkedPointIds.filter((id) => id !== pointId)
      : [...linkedPointIds, pointId];
    const nextSets = exists
      ? removePointsFromLinkedSets(linkedPointSets, [pointId])
      : linkedPointSets;
    onUpdate(dimension.id, {
      linkedPointIds: next,
      linkedPointSets: nextSets,
    });
  };

  const toggleLinkedPointGroup = (memberIds: string[]) => {
    const allSelected =
      memberIds.length > 0 &&
      memberIds.every((id) => linkedPointIds.includes(id));
    const memberSet = new Set(memberIds);
    const next = allSelected
      ? linkedPointIds.filter((id) => !memberSet.has(id))
      : [
          ...linkedPointIds,
          ...memberIds.filter((id) => !linkedPointIds.includes(id)),
        ];
    const nextSets = allSelected
      ? removePointsFromLinkedSets(linkedPointSets, memberIds)
      : linkedPointSets;
    onUpdate(dimension.id, {
      linkedPointIds: next,
      linkedPointSets: nextSets,
    });
  };

  const handleCreateJointSet = () => {
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `lps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const nextSet: LinkedPointSet = { id, pointIds: [] };
    onUpdate(dimension.id, {
      linkedPointSets: [...linkedPointSets, nextSet],
    });
  };

  const handleDeleteJointSet = (setId: string) => {
    onUpdate(dimension.id, {
      linkedPointSets: linkedPointSets.filter((s) => s.id !== setId),
    });
  };

  const handleRemovePointFromJointSet = (pointId: string) => {
    onUpdate(dimension.id, {
      linkedPointSets: removePointsFromLinkedSets(linkedPointSets, [pointId]),
    });
  };

  const handleAddPointsToJointSet = useCallback(
    (
      targetSetId: string,
      pointIds: readonly string[],
      options?: { allowReassign?: boolean },
    ) => {
      const result = assignPointsToLinkedSet(
        dimension.linkedPointIds ?? [],
        dimension.linkedPointSets ?? [],
        targetSetId,
        pointIds,
        options,
      );
      onUpdate(dimension.id, result);
    },
    [dimension.id, dimension.linkedPointIds, dimension.linkedPointSets, onUpdate],
  );

  // Pointer-based drag-and-drop for dragging points/point-groups into Joint Definition Sets (Tauri-safe)
  useEffect(() => {
    if (!pointSetDrag) return;

    const releaseSelectionGuard = acquireDragSelectionGuard();

    const findTargetSetId = (x: number, y: number): string | null => {
      const els = document.elementsFromPoint(x, y);
      for (const el of els) {
        const zone = (el as HTMLElement).closest?.(
          "[data-joint-set-id]",
        ) as HTMLElement | null;
        if (zone?.dataset.jointSetId) {
          return zone.dataset.jointSetId;
        }
      }
      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const cur = pointSetDragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (e.buttons === 0) {
        setPointSetDrag(null);
        return;
      }
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const active = cur.active || dist >= 5;
      if (active) {
        e.preventDefault();
      }
      const hoverSetId = active ? findTargetSetId(e.clientX, e.clientY) : null;
      const next = {
        ...cur,
        clientX: e.clientX,
        clientY: e.clientY,
        active,
        hoverSetId,
      };
      pointSetDragRef.current = next;
      setPointSetDrag(next);
    };

    const onPointerCancel = (e: PointerEvent) => {
      const cur = pointSetDragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      pointSetDragRef.current = null;
      setPointSetDrag(null);
    };

    const onPointerUp = (e: PointerEvent) => {
      const cur = pointSetDragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      pointSetDragRef.current = null;
      setPointSetDrag(null);
      if (!cur.active) return;

      justDraggedPointRef.current = true;
      window.requestAnimationFrame(() => {
        justDraggedPointRef.current = false;
      });

      const targetSetId = findTargetSetId(e.clientX, e.clientY);
      if (targetSetId) {
        handleAddPointsToJointSet(targetSetId, cur.pointIds, {
          allowReassign: Boolean(cur.fromSetId),
        });
      } else if (cur.fromSetId) {
        // Dropped outside any joint set -> return point(s) to standalone
        onUpdate(dimension.id, {
          linkedPointSets: removePointsFromLinkedSets(
            dimension.linkedPointSets ?? [],
            cur.pointIds,
          ),
        });
      }
    };

    const onWindowBlur = () => {
      pointSetDragRef.current = null;
      setPointSetDrag(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      releaseSelectionGuard();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [
    Boolean(pointSetDrag),
    dimension.id,
    dimension.linkedPointSets,
    handleAddPointsToJointSet,
    onUpdate,
  ]);

  const availablePointIdSet = new Set(allNamedPoints.map((p) => p.id));
  const visiblePointIdSet = new Set(availablePoints.map((p) => p.id));
  const availablePointGroups = pointGroups
    .filter(
      (g) =>
        showOtherPagePoints ||
        (dimPage !== null && g.page === dimPage) ||
        g.pointIds.some((pid) => linkedPointIds.includes(pid)),
    )
    .map((g) => ({
      group: g,
      memberIds: g.pointIds.filter((pid) => visiblePointIdSet.has(pid)),
    }))
    .filter((entry) => entry.memberIds.length > 0);

  const toggleLinkedNote = (noteId: string) => {
    const exists = linkedNoteIds.includes(noteId);
    const next = exists
      ? linkedNoteIds.filter((id) => id !== noteId)
      : [...linkedNoteIds, noteId];
    onUpdate(dimension.id, { linkedNoteIds: next });
  };

  useEffect(() => {
    setQtyText(
      dimension.quantity && dimension.quantity > 1
        ? String(dimension.quantity)
        : "",
    );
  }, [dimension.id, dimension.quantity]);

  // Derive known types strictly from active annotations on the current drawing (excluding self)
  const knownTypes: string[] = [];
  const seenLower = new Set<string>();
  for (const d of allDimensions) {
    if (d.id === dimension.id) continue;
    const trimmed = (d.dimensionType ?? "").trim();
    if (trimmed && !seenLower.has(trimmed.toLowerCase())) {
      seenLower.add(trimmed.toLowerCase());
      knownTypes.push(trimmed);
    }
  }

  const typedType = dimension.dimensionType ?? "";
  const typeMatch = findTypeCompletion(typedType, knownTypes);
  const ghostSuffix =
    typeMatch &&
    typedType.length > 0 &&
    typeMatch.length > typedType.length
      ? typeMatch.slice(typedType.length)
      : "";

  const focusFirstTextInput = () => {
    const target =
      kind === "linear" || kind === "gdt" || kind === "requirement"
        ? typeInputRef.current
        : idInputRef.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    const len = target.value.length;
    target.setSelectionRange(len, len);
  };

  useEffect(() => {
    // Enter edit mode in shortcut-ready state (matching new-dimension creation):
    // blur any active editable element so single-key shortcuts (G auto-recognize,
    // 1–6 kind, Tab to focus first input) work immediately without typing into a field.
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      isEditableElementTarget(active.tagName, active.isContentEditable)
    ) {
      active.blur();
    }
  }, [dimension.id, focusNameKey]);

  useEffect(() => {
    if (!kindMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        kindMenuRef.current &&
        !kindMenuRef.current.contains(e.target as Node)
      ) {
        setKindMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setKindMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [kindMenuOpen]);

  const handleKindChange = (nextKind: AnnotationKind) => {
    setKindMenuOpen(false);
    setIdError(null);
    const patch: Partial<Dimension> = { kind: nextKind };
    if (nextKind === "gdt" && !dimension.gdt) {
      patch.gdt = createDefaultGdtSpec();
    } else if (nextKind === "point" && !dimension.point) {
      patch.point = createDefaultPointSpec();
    }
    onUpdate(dimension.id, patch);
  };

  const updateGdt = (patch: Partial<GdtSpec>) => {
    onUpdate(dimension.id, { gdt: sanitizeGdtSpec({ ...gdt, ...patch }) });
  };

  const updateGdtDatum = (index: number, patch: Partial<GdtDatumRef>) => {
    const nextDatums = gdt.datums.map((d, i) =>
      i === index
        ? {
            ...d,
            ...patch,
            materialCondition:
              patch.datum === ""
                ? ""
                : (patch.materialCondition ?? d.materialCondition),
          }
        : d,
    );
    updateGdt({ datums: nextDatums });
  };

  const updatePoint = (patch: Partial<PointSpec>) => {
    onUpdate(dimension.id, { point: { ...point, ...patch } });
  };

  const updatePointDatum = (index: number, value: string) => {
    const nextDatums = point.datums.map((d, i) => (i === index ? value : d));
    updatePoint({ datums: nextDatums });
  };

  const tryConfirm = () => {
    const err = validateDimensionId(
      dimension.name,
      dimension.id,
      allDimensions,
      kind,
    );
    if (err) {
      setIdError(err);
      idInputRef.current?.focus();
      idInputRef.current?.select();
      return;
    }
    setIdError(null);
    onDone();
  };

  const handleTypeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab" && !e.shiftKey && typeMatch && typedType.length > 0) {
      if (typeMatch !== typedType) {
        onUpdate(dimension.id, { dimensionType: typeMatch });
      }
      return;
    }
    if (
      e.key === "ArrowRight" &&
      ghostSuffix &&
      typeMatch &&
      e.currentTarget.selectionStart === typedType.length
    ) {
      e.preventDefault();
      onUpdate(dimension.id, { dimensionType: typeMatch });
    }
  };

  const handleFormulaKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    value: string,
    onCommit: (computed: string) => void,
  ) => {
    if (
      e.nativeEvent.isComposing ||
      e.key !== "Enter" ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    ) {
      return;
    }
    const result = evaluateFormulaInput(value);
    if (result === null) return;
    e.preventDefault();
    e.stopPropagation();
    onCommit(result);
  };

  const triggerAutoRecognize = async () => {
    if (!dimension.marker || !onAutoRecognize || isRecognizing) return;
    setIsRecognizing(true);
    try {
      await onAutoRecognize(dimension.id);
    } finally {
      setIsRecognizing(false);
    }
  };

  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        e.stopPropagation();
        tryConfirm();
        return;
      }
      const target = e.target as HTMLElement | null;
      const action = resolveEditModeShortcut(
        {
          key: e.key,
          shiftKey: e.shiftKey,
          metaKey: e.metaKey,
          ctrlKey: e.ctrlKey,
          altKey: e.altKey,
          isComposing: e.isComposing,
          targetTagName: target?.tagName,
          isContentEditable: target?.isContentEditable,
        },
        kind,
        Boolean(dimension.marker),
      );
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      if (action.type === "kind") {
        handleKindChange(action.kind);
      } else if (action.type === "recognize") {
        void triggerAutoRecognize();
      } else if (action.type === "focusFirstInput") {
        focusFirstTextInput();
      }
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  });

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      tryConfirm();
    }
  };

  const renderDatumSelectOptions = (currentValue: string) => {
    const list =
      currentValue &&
      !availableDatums.some(
        (d) => d.toUpperCase() === currentValue.toUpperCase(),
      )
        ? [currentValue, ...availableDatums]
        : availableDatums;
    return (
      <>
        <option value="">—</option>
        {list.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
      </>
    );
  };

  return (
    <div
      onKeyDown={handleKeyDown}
      className="rounded-lg border border-neutral-600 bg-neutral-900 p-3 shadow-lg"
    >
      {/* Card Header: Annotation Kind Selector (custom menu avoids WKWebView native <select> pointer-swallow) */}
      <div className="mb-2.5 flex items-center justify-between gap-1.5">
        <div ref={kindMenuRef} className="relative min-w-0">
          <button
            type="button"
            aria-label={t("dimensions.annotationKindAria")}
            aria-haspopup="listbox"
            aria-expanded={kindMenuOpen}
            title={getKindLabel(kind, t)}
            onClick={() => setKindMenuOpen((open) => !open)}
            className="inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs font-semibold text-neutral-100 transition-colors hover:border-neutral-500 focus:border-neutral-400 focus:outline-none"
          >
            <span className="truncate">
              {kind === "requirement"
                ? t("dimensions.kindRequirementShort")
                : getKindLabel(kind, t)}
            </span>
            <ChevronDown className="h-3 w-3 shrink-0 text-neutral-400" />
          </button>

          {kindMenuOpen && (
            <div
              role="listbox"
              aria-label={t("dimensions.annotationKindOptionsAria")}
              className="absolute left-0 top-full z-50 mt-1 min-w-[164px] rounded-md border border-neutral-700 bg-neutral-900 py-1 text-xs shadow-2xl"
            >
              {ANNOTATION_KIND_OPTIONS.map((opt) => {
                const selected = opt.value === kind;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => handleKindChange(opt.value)}
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors ${
                      selected
                        ? "bg-neutral-800 font-semibold text-white"
                        : "text-neutral-300 hover:bg-neutral-800/70 hover:text-white"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-neutral-800/90 font-mono text-[10px] font-medium text-neutral-400">
                        {opt.shortcut}
                      </span>
                      <span>{getKindLabel(opt.value, t)}</span>
                    </span>
                    {selected && <Check className="h-3 w-3 text-blue-400" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            tabIndex={-1}
            onClick={() => onStartPlacing(dimension.id)}
            title={
              kind === "point"
                ? t("dimensions.placePointTitle")
                : t("dimensions.placeRegionTitle")
            }
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-1 text-[11px] font-medium transition-colors ${
              isPlacing
                ? "bg-blue-600 text-white"
                : "bg-neutral-800 text-neutral-200 hover:bg-neutral-700"
            }`}
          >
            <Crosshair className="h-3 w-3" />
            {kind === "point"
              ? dimension.marker
                ? t("dimensions.relocate")
                : t("dimensions.markPoint")
              : dimension.marker
                ? t("dimensions.redraw")
                : t("dimensions.markArea")}
          </button>

          {onAutoRecognize && (
            <button
              type="button"
              tabIndex={-1}
              disabled={!dimension.marker || isRecognizing}
              title={
                !dimension.marker
                  ? kind === "point"
                    ? t("dimensions.autoRecognizePointDisabledTitle")
                    : t("dimensions.autoRecognizeAreaDisabledTitle")
                  : kind === "point"
                    ? isCapturingPoint
                      ? t("dimensions.applyCapturedPointTitle")
                      : t("dimensions.selectPointRegionsTitle")
                    : t("dimensions.autoRecognizeAreaTitle")
              }
              onClick={() => void triggerAutoRecognize()}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                isCapturingPoint
                  ? "bg-purple-600 text-white hover:bg-purple-500"
                  : "bg-neutral-800 text-neutral-200 hover:bg-neutral-700 hover:text-white"
              }`}
            >
              <ScanText className="h-3 w-3" />
              <span>
                {isRecognizing
                  ? "…"
                  : isCapturingPoint
                    ? t("dimensions.apply")
                    : t("dimensions.auto")}
              </span>
              {!isRecognizing && (
                <span className="font-mono text-[10px] opacity-65">G</span>
              )}
            </button>
          )}

          {dimension.marker && (
            <button
              type="button"
              tabIndex={-1}
              title={t("dimensions.clearMarkerTitle")}
              onClick={() => onClearMarker(dimension.id)}
              className="rounded bg-neutral-800 p-1 text-neutral-400 hover:bg-neutral-700 hover:text-amber-300"
            >
              <MapPinOff className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-2 text-xs">
        {/* LINEAR, GD&T & REQUIREMENT: Type + ID */}
        {(kind === "linear" || kind === "gdt" || kind === "requirement") && (
          <div className="grid grid-cols-[92px_1fr] gap-1.5">
            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldType")}
              </label>
              <div className="relative rounded bg-neutral-950">
                {ghostSuffix && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre border border-transparent px-2 py-1 font-mono text-xs"
                  >
                    <span className="invisible">{typedType}</span>
                    <span className="text-neutral-500">{ghostSuffix}</span>
                  </div>
                )}
                <input
                  ref={typeInputRef}
                  type="text"
                  value={typedType}
                  placeholder={t("dimensions.typePlaceholder")}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  onKeyDown={handleTypeKeyDown}
                  onChange={(e) =>
                    onUpdate(dimension.id, {
                      dimensionType: e.target.value.toUpperCase(),
                    })
                  }
                  className="relative z-10 w-full rounded border border-neutral-700 bg-transparent px-2 py-1 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                ID <span className="text-rose-400">*</span>
              </label>
              <input
                ref={idInputRef}
                type="text"
                value={dimension.name}
                placeholder={t("dimensions.idPlaceholder")}
                onChange={(e) => {
                  if (idError) setIdError(null);
                  onUpdate(dimension.id, { name: e.target.value });
                }}
                className={`w-full rounded border bg-neutral-950 px-2 py-1 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none ${
                  idError
                    ? "border-rose-500 focus:border-rose-400"
                    : "border-neutral-700 focus:border-neutral-400"
                }`}
              />
            </div>
          </div>
        )}

        {/* LINEAR fields */}
        {kind === "linear" && (
          <>
            {idError && <p className="text-[11px] text-rose-400">{idError}</p>}

            <div className="grid grid-cols-[54px_1fr_1fr_1fr] gap-1.5">
              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldQty")}
                </label>
                <div className="flex items-center gap-0.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={qtyText}
                    placeholder="1"
                    onChange={(e) => {
                      const digits = e.target.value
                        .replace(/\D/g, "")
                        .slice(0, 3);
                      setQtyText(digits);
                      const parsed = digits
                        ? Math.max(1, parseInt(digits, 10))
                        : 1;
                      onUpdate(dimension.id, { quantity: parsed });
                    }}
                    className="w-full min-w-0 rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 text-center font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
                  />
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-neutral-400">
                    X
                  </span>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldNominal")}
                </label>
                <input
                  type="text"
                  value={dimension.nominal}
                  placeholder="25.00"
                  title={t("dimensions.formulaTipNominal")}
                  onKeyDown={(e) =>
                    handleFormulaKeyDown(e, dimension.nominal, (val) =>
                      onUpdate(dimension.id, { nominal: val }),
                    )
                  }
                  onChange={(e) =>
                    onUpdate(dimension.id, { nominal: e.target.value })
                  }
                  className={`w-full rounded border bg-neutral-950 px-2 py-1 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none ${
                    dimension.nominal.trimStart().startsWith("=")
                      ? "border-sky-500/70 focus:border-sky-400"
                      : "border-neutral-700 focus:border-neutral-400"
                  }`}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldUpperTol")}
                </label>
                <input
                  type="text"
                  value={dimension.upperTol}
                  placeholder="+0.05"
                  title={t("dimensions.formulaTip")}
                  onKeyDown={(e) =>
                    handleFormulaKeyDown(e, dimension.upperTol, (val) =>
                      onUpdate(dimension.id, { upperTol: val }),
                    )
                  }
                  onChange={(e) =>
                    onUpdate(dimension.id, { upperTol: e.target.value })
                  }
                  className={`w-full rounded border bg-neutral-950 px-2 py-1 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none ${
                    dimension.upperTol.trimStart().startsWith("=")
                      ? "border-sky-500/70 focus:border-sky-400"
                      : "border-neutral-700 focus:border-neutral-400"
                  }`}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldLowerTol")}
                </label>
                <input
                  type="text"
                  value={dimension.lowerTol}
                  placeholder="-0.05"
                  title={t("dimensions.formulaTip")}
                  onKeyDown={(e) =>
                    handleFormulaKeyDown(e, dimension.lowerTol, (val) =>
                      onUpdate(dimension.id, { lowerTol: val }),
                    )
                  }
                  onChange={(e) =>
                    onUpdate(dimension.id, { lowerTol: e.target.value })
                  }
                  className={`w-full rounded border bg-neutral-950 px-2 py-1 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none ${
                    dimension.lowerTol.trimStart().startsWith("=")
                      ? "border-sky-500/70 focus:border-sky-400"
                      : "border-neutral-700 focus:border-neutral-400"
                  }`}
                />
              </div>
            </div>

            <div className="grid grid-cols-[76px_1fr] gap-1.5">
              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldUnit")}
                </label>
                <select
                  aria-label={t("dimensions.fieldUnit")}
                  value={dimension.unit}
                  onChange={(e) =>
                    onUpdate(dimension.id, {
                      unit: e.target.value as DimensionUnit,
                    })
                  }
                  className="w-full rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 font-mono text-xs text-neutral-100 focus:border-neutral-400 focus:outline-none"
                >
                  {DIMENSION_UNIT_OPTIONS.map((opt) => (
                    <option key={opt.value || "none"} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldDescription")}
                </label>
                <input
                  type="text"
                  value={dimension.notes}
                  placeholder={t("dimensions.linearDescriptionPlaceholder")}
                  onChange={(e) =>
                    onUpdate(dimension.id, { notes: e.target.value })
                  }
                  className="w-full rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
                />
              </div>
            </div>
          </>
        )}

        {/* GD&T (AutoCAD-style Feature Control Frame editor) */}
        {kind === "gdt" && (
          <>
            {idError && <p className="text-[11px] text-rose-400">{idError}</p>}

            {/* Live FCF Preview */}
            <div className="flex items-center justify-between rounded border border-neutral-800 bg-neutral-950/80 px-2 py-1.5">
              <span className="text-[10px] uppercase tracking-wider text-neutral-500">
                FCF
              </span>
              <div className="flex items-center gap-1.5">
                {dimension.quantity > 1 && (
                  <span className="font-mono text-xs font-semibold text-neutral-200">
                    {dimension.quantity}X
                  </span>
                )}
                <FeatureControlFrame gdt={gdt} />
              </div>
            </div>

            {/* Qty (NX) + Geometric Characteristic Symbol */}
            <div className="grid grid-cols-[72px_1fr] gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldQty")}
                </label>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={t("dimensions.gdtQuantityAria")}
                    value={dimension.quantity > 1 ? String(dimension.quantity) : ""}
                    placeholder="1"
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "");
                      if (!digits) {
                        onUpdate(dimension.id, { quantity: 1 });
                        return;
                      }
                      const parsed = Math.max(
                        1,
                        Math.min(999, Number.parseInt(digits, 10) || 1),
                      );
                      onUpdate(dimension.id, { quantity: parsed });
                    }}
                    className="w-full rounded border border-neutral-700 bg-neutral-950 py-1 pl-2 pr-5 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
                  />
                  <span className="pointer-events-none absolute right-2 font-mono text-[10px] text-neutral-500">
                    X
                  </span>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldCharacteristic")}
                </label>
                <select
                  value={gdt.symbol}
                  onChange={(e) =>
                    updateGdt({ symbol: e.target.value as GdtSymbol })
                  }
                  className="w-full rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-neutral-100 focus:border-neutral-400 focus:outline-none"
                >
                  {GDT_SYMBOL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.glyph}  {getGdtSymbolLabel(opt.value, t)} ({getGdtGroupLabel(opt.group, t)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Tolerance Zone: Diameter toggle + Value + Material Condition */}
            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldToleranceMaterialCondition")}
              </label>
              <div className="grid grid-cols-[32px_1fr_92px] gap-1.5">
                <button
                  type="button"
                  disabled={!gdtRules.allowDiameterZone}
                  title={
                    gdtRules.allowDiameterZone
                      ? t("dimensions.toggleDiameterZoneTitle")
                      : t("dimensions.diameterZoneNotApplicableTitle")
                  }
                  onClick={() =>
                    updateGdt({ diameterZone: !gdt.diameterZone })
                  }
                  className={`rounded border font-mono text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:border-neutral-800 disabled:bg-neutral-950/50 disabled:text-neutral-600 disabled:opacity-45 ${
                    gdtRules.allowDiameterZone && gdt.diameterZone
                      ? "border-blue-500 bg-blue-600/20 text-blue-300"
                      : "border-neutral-700 bg-neutral-950 text-neutral-500 hover:text-neutral-200"
                  }`}
                >
                  ⌀
                </button>
                <input
                  type="text"
                  value={gdt.tolerance}
                  placeholder="0.05"
                  title={t("dimensions.formulaTip")}
                  onKeyDown={(e) =>
                    handleFormulaKeyDown(e, gdt.tolerance, (val) =>
                      updateGdt({ tolerance: val }),
                    )
                  }
                  onChange={(e) => updateGdt({ tolerance: e.target.value })}
                  className={`w-full min-w-0 rounded border bg-neutral-950 px-2 py-1 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none ${
                    gdt.tolerance.trimStart().startsWith("=")
                      ? "border-sky-500/70 focus:border-sky-400"
                      : "border-neutral-700 focus:border-neutral-400"
                  }`}
                />
                <select
                  aria-label={t("dimensions.materialConditionAria")}
                  disabled={!gdtRules.allowMaterialCondition}
                  title={
                    gdtRules.allowMaterialCondition
                      ? t("dimensions.materialConditionModifierTitle")
                      : t("dimensions.materialConditionNotApplicableTitle")
                  }
                  value={gdtRules.allowMaterialCondition ? gdt.materialCondition : ""}
                  onChange={(e) =>
                    updateGdt({
                      materialCondition: e.target.value as MaterialCondition,
                    })
                  }
                  className="w-full rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 text-xs text-neutral-100 focus:border-neutral-400 focus:outline-none disabled:cursor-not-allowed disabled:border-neutral-800 disabled:text-neutral-600 disabled:opacity-45"
                >
                  {MATERIAL_CONDITION_OPTIONS.map((mc) => (
                    <option key={mc.value} value={mc.value}>
                      {mc.value === ""
                        ? t("dimensions.materialConditionNone")
                        : mc.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Datum References (Primary / Secondary / Tertiary) */}
            <div className={!gdtRules.allowDatums ? "opacity-45" : ""}>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] text-neutral-400">
                  {t("dimensions.fieldDatumReferences")}
                </label>
                {!gdtRules.allowDatums ? (
                  <span className="text-[10px] text-neutral-500">
                    {t("dimensions.notApplicable")}
                  </span>
                ) : (
                  availableDatums.length === 0 && (
                    <span className="text-[10px] text-amber-400/90">
                      {t("dimensions.addDatumFirst")}
                    </span>
                  )
                )}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  t("dimensions.datumSlot1st"),
                  t("dimensions.datumSlot2nd"),
                  t("dimensions.datumSlot3rd"),
                ].map((slotLabel, idx) => {
                  const slot = gdt.datums[idx];
                  const datumDisabled = !gdtRules.allowDatums;
                  const mcDisabled =
                    !gdtRules.allowDatums ||
                    !gdtRules.allowDatumMaterialCondition ||
                    !slot.datum;
                  return (
                    <div
                      key={idx}
                      className="space-y-1 rounded border border-neutral-800 bg-neutral-950/60 p-1.5"
                    >
                      <div className="text-[10px] text-neutral-500">
                        {slotLabel}
                      </div>
                      <select
                        aria-label={t("dimensions.datumSlotAria", {
                          slot: slotLabel,
                        })}
                        disabled={datumDisabled}
                        value={datumDisabled ? "" : slot.datum}
                        onChange={(e) =>
                          updateGdtDatum(idx, { datum: e.target.value })
                        }
                        className="w-full rounded border border-neutral-700 bg-neutral-950 px-1 py-0.5 font-mono text-xs text-neutral-100 focus:border-neutral-400 focus:outline-none disabled:cursor-not-allowed disabled:border-neutral-800 disabled:text-neutral-600"
                      >
                        {renderDatumSelectOptions(slot.datum)}
                      </select>
                      <select
                        aria-label={t("dimensions.datumSlotConditionAria", {
                          slot: slotLabel,
                        })}
                        disabled={mcDisabled}
                        value={mcDisabled ? "" : slot.materialCondition}
                        onChange={(e) =>
                          updateGdtDatum(idx, {
                            materialCondition: e.target
                              .value as MaterialCondition,
                          })
                        }
                        className="w-full rounded border border-neutral-800 bg-neutral-950 px-1 py-0.5 text-[11px] text-neutral-300 focus:border-neutral-400 focus:outline-none disabled:cursor-not-allowed disabled:text-neutral-600 disabled:opacity-50"
                      >
                        <option value="">RFS</option>
                        <option value="MMC">Ⓜ MMC</option>
                        <option value="LMC">Ⓛ LMC</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-[76px_1fr] gap-1.5">
              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldUnit")}
                </label>
                <select
                  aria-label={t("dimensions.fieldUnit")}
                  value={dimension.unit}
                  onChange={(e) =>
                    onUpdate(dimension.id, {
                      unit: e.target.value as DimensionUnit,
                    })
                  }
                  className="w-full rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 font-mono text-xs text-neutral-100 focus:border-neutral-400 focus:outline-none"
                >
                  {DIMENSION_UNIT_OPTIONS.map((opt) => (
                    <option key={opt.value || "none"} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldDescription")}
                </label>
                <input
                  type="text"
                  value={dimension.notes}
                  placeholder={t("dimensions.gdtDescriptionPlaceholder")}
                  onChange={(e) =>
                    onUpdate(dimension.id, { notes: e.target.value })
                  }
                  className="w-full rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
                />
              </div>
            </div>
          </>
        )}

        {/* LINKED POINTS & NOTES (shared by Linear and GD&T dimensions) */}
        {/* REQUIREMENT fields (angles, weights, torques, etc.) */}
        {kind === "requirement" && (
          <>
            {idError && <p className="text-[11px] text-rose-400">{idError}</p>}

            <div className="flex items-end gap-2">
              <div className="w-[68px] shrink-0">
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldQty")}
                </label>
                <div className="flex items-center gap-0.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={qtyText}
                    placeholder="1"
                    onChange={(e) => {
                      const digits = e.target.value
                        .replace(/\D/g, "")
                        .slice(0, 3);
                      setQtyText(digits);
                      const parsed = digits
                        ? Math.max(1, parseInt(digits, 10))
                        : 1;
                      onUpdate(dimension.id, { quantity: parsed });
                    }}
                    className="w-full min-w-0 rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 text-center font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
                  />
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-neutral-400">
                    X
                  </span>
                </div>
              </div>

              <div className="min-w-0 flex-1">
                <label className="mb-1 block text-[11px] text-neutral-400">
                  {t("dimensions.fieldInputMode")}
                </label>
                <div
                  role="group"
                  aria-label={t("dimensions.fieldInputMode")}
                  className="grid grid-cols-3 rounded border border-border-control bg-surface-chrome p-0.5 font-mono text-[11px]"
                >
                  {(
                    [
                      { mode: "numeric", label: t("measurement.requirementModeNumeric") },
                      { mode: "text", label: t("measurement.requirementModeText") },
                      { mode: "boolean", label: t("measurement.requirementModeBoolean") },
                    ] as const
                  ).map(({ mode, label }) => {
                    const active = (dimension.requirementInputMode ?? "numeric") === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          onUpdate(dimension.id, {
                            requirementInputMode: mode === "numeric" ? undefined : mode,
                          })
                        }
                        className={`truncate rounded px-1.5 py-0.5 text-center transition-colors ${
                          active
                            ? "bg-surface-hover font-medium text-ink-primary"
                            : "text-ink-muted hover:text-ink-primary"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldRequirement")}
              </label>
              <textarea
                rows={3}
                value={dimension.notes}
                placeholder={t("dimensions.requirementPlaceholder")}
                onChange={(e) =>
                  onUpdate(dimension.id, { notes: e.target.value })
                }
                className="w-full resize-none rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
              />
            </div>
          </>
        )}

        {/* Linked Points & Notes (for Linear, GD&T, and Requirement) */}
        {(kind === "linear" || kind === "gdt" || kind === "requirement") && (
          <div className="space-y-2 border-t border-neutral-800/90 pt-2">
            <div>
              {(() => {
                const countSummary = countEffectiveLinkedPoints(
                  dimension,
                  availablePointIdSet,
                );
                const pointMismatch = getLinkedPointCountMismatch(
                  dimension,
                  availablePointIdSet,
                );
                return (
                  <>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-[11px] text-neutral-400">
                        {dimPage !== null
                          ? t("dimensions.linkedPointsPage", { page: dimPage })
                          : t("dimensions.linkedPoints")}
                      </label>
                      {pointMismatch ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-amber-300">
                          <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                          {t("dimensions.linkedPointsMismatchCount", {
                            linked: pointMismatch.linkedCount,
                            expected: pointMismatch.expectedQty,
                          })}
                        </span>
                      ) : (
                        countSummary.effectiveCount > 0 && (
                          <span className="font-mono text-[10px] text-purple-300">
                            {countSummary.jointSetCount > 0
                              ? t("dimensions.selectedCountWithRawPoints", {
                                  count: countSummary.effectiveCount,
                                  rawCount: countSummary.totalRawPoints,
                                })
                              : t("dimensions.selectedCount", {
                                  count: countSummary.effectiveCount,
                                })}
                          </span>
                        )
                      )}
                    </div>
                    {pointMismatch && (
                      <div
                        role="alert"
                        className="mb-1.5 flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200"
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                        <span>
                          {pointMismatch.direction === "fewer"
                            ? t("dimensions.linkedPointsFewerWarning", {
                                linked: pointMismatch.linkedCount,
                                expected: pointMismatch.expectedQty,
                              })
                            : t("dimensions.linkedPointsExceedsWarning", {
                                linked: pointMismatch.linkedCount,
                                expected: pointMismatch.expectedQty,
                              })}
                        </span>
                      </div>
                    )}
                  </>
                );
              })()}
              {availablePoints.length === 0 ? (
                <div className="flex flex-wrap items-center gap-2 text-[10px] italic text-neutral-500">
                  <span>
                    {dimPage === null
                      ? t("dimensions.markDimensionToLinkPoints")
                      : t("dimensions.noPointsOnPage", { page: dimPage })}
                  </span>
                  {otherPagePoints.length > 0 && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowOtherPagePoints(true)}
                      className="not-italic rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] font-medium text-purple-300 transition-colors hover:border-purple-500/50 hover:bg-purple-950/40 hover:text-purple-100"
                    >
                      {t("dimensions.linkedPointsMore", {
                        count: otherPagePoints.length,
                      })}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2 select-none">
                  <div className="space-y-1.5">
                    {availablePointGroups.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {availablePointGroups.map(({ group, memberIds }) => {
                          const allSelected = memberIds.every((id) =>
                            linkedPointIds.includes(id),
                          );
                          const someSelected =
                            !allSelected &&
                            memberIds.some((id) => linkedPointIds.includes(id));
                          const unassignedMemberIds = memberIds.filter(
                            (id) => !findPointLinkedSet(linkedPointSets, id),
                          );
                          const canDragGroupToSet =
                            linkedPointSets.length > 0 &&
                            unassignedMemberIds.length > 0;
                          return (
                            <button
                              key={group.id}
                              type="button"
                              tabIndex={-1}
                              title={`${group.name} — ${t(
                                linkedPointSets.length > 0 &&
                                  unassignedMemberIds.length === 0
                                  ? "dimensions.pointGroupAllAssignedTitle"
                                  : "dimensions.togglePointGroupTitle",
                                {
                                  count: memberIds.length,
                                },
                              )}`}
                              onPointerDown={(e) => {
                                if (e.button !== 0 || !canDragGroupToSet) {
                                  return;
                                }
                                e.preventDefault();
                                const nextDrag = {
                                  pointIds: unassignedMemberIds,
                                  label:
                                    unassignedMemberIds.length ===
                                    memberIds.length
                                      ? `${group.name} (${memberIds.length})`
                                      : `${group.name} (${unassignedMemberIds.length}/${memberIds.length})`,
                                  pointerId: e.pointerId,
                                  startX: e.clientX,
                                  startY: e.clientY,
                                  clientX: e.clientX,
                                  clientY: e.clientY,
                                  active: false,
                                  hoverSetId: null,
                                };
                                pointSetDragRef.current = nextDrag;
                                setPointSetDrag(nextDrag);
                              }}
                              onClick={() => {
                                if (justDraggedPointRef.current) return;
                                toggleLinkedPointGroup(memberIds);
                              }}
                              className={`inline-flex max-w-full min-w-0 select-none items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                                canDragGroupToSet ? "cursor-grab" : ""
                              } ${
                                allSelected
                                  ? "bg-purple-500/25 text-purple-100 ring-1 ring-purple-400/80"
                                  : someSelected
                                    ? "bg-purple-500/10 text-purple-200 ring-1 ring-purple-400/40"
                                    : "bg-neutral-950 text-purple-300/80 ring-1 ring-purple-500/30 hover:bg-purple-950/40 hover:text-purple-100"
                              }`}
                            >
                              <span className="min-w-0 truncate">
                                {group.name}
                              </span>
                              {dimPage !== null && group.page !== dimPage && (
                                <span className="shrink-0 rounded bg-neutral-800 px-1 text-[8px] text-neutral-300">
                                  P{group.page}
                                </span>
                              )}
                              <span className="shrink-0 text-[9px] opacity-75">
                                ({memberIds.length})
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {availablePoints.map((pt) => {
                        const selected = linkedPointIds.includes(pt.id);
                        const assignedSet = findPointLinkedSet(
                          linkedPointSets,
                          pt.id,
                        );
                        const setNum = assignedSet?.index;
                        const canDragToSet =
                          linkedPointSets.length > 0 && setNum === undefined;
                        const ptLabel = formatScopedAnnotationLabel(
                          pt,
                          allDimensions,
                        );
                        const ptTip = pt.point
                          ? `${ptLabel} (${pt.point.x || "—"}, ${pt.point.y || "—"}, ${pt.point.z || "—"})${pt.notes ? ` — ${pt.notes}` : ""}`
                          : ptLabel;
                        return (
                          <button
                            key={pt.id}
                            type="button"
                            tabIndex={-1}
                            title={
                              setNum !== undefined
                                ? t(
                                    "dimensions.pointAssignedToJointSetTitle",
                                    {
                                      tip: ptTip,
                                      index: setNum,
                                    },
                                  )
                                : linkedPointSets.length > 0
                                  ? t("dimensions.togglePointDragTitle", {
                                      tip: ptTip,
                                    })
                                  : ptTip
                            }
                            onPointerDown={(e) => {
                              if (e.button !== 0 || !canDragToSet) {
                                return;
                              }
                              e.preventDefault();
                              const nextDrag = {
                                pointIds: [pt.id],
                                label: ptLabel,
                                pointerId: e.pointerId,
                                startX: e.clientX,
                                startY: e.clientY,
                                clientX: e.clientX,
                                clientY: e.clientY,
                                active: false,
                                hoverSetId: null,
                              };
                              pointSetDragRef.current = nextDrag;
                              setPointSetDrag(nextDrag);
                            }}
                            onClick={() => {
                              if (justDraggedPointRef.current) return;
                              toggleLinkedPoint(pt.id);
                            }}
                            className={`inline-flex max-w-full min-w-0 select-none items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                              canDragToSet ? "cursor-grab" : ""
                            } ${
                              selected
                                ? setNum !== undefined
                                  ? "bg-purple-500/10 text-purple-300/90 ring-1 ring-purple-500/40"
                                  : "bg-purple-500/20 text-purple-200 ring-1 ring-purple-400/70"
                                : "bg-neutral-950 text-neutral-400 ring-1 ring-neutral-800 hover:text-neutral-200 hover:ring-neutral-600"
                            }`}
                          >
                            <span className="min-w-0 truncate">{ptLabel}</span>
                            {(() => {
                              const ptPage = getAnnotationPage(pt);
                              return ptPage !== null && ptPage !== dimPage ? (
                                <span className="shrink-0 rounded bg-neutral-800 px-1 text-[8px] text-neutral-300">
                                  P{ptPage}
                                </span>
                              ) : null;
                            })()}
                            {setNum !== undefined && (
                              <span className="shrink-0 rounded bg-purple-500/30 px-1 text-[8px] text-purple-100">
                                S{setNum}
                              </span>
                            )}
                          </button>
                        );
                      })}
                      {otherPagePoints.length > 0 && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() =>
                            setShowOtherPagePoints((prev) => !prev)
                          }
                          className="inline-flex select-none items-center rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] font-medium text-purple-300 transition-colors hover:border-purple-500/50 hover:bg-purple-950/40 hover:text-purple-100"
                        >
                          {showOtherPagePoints
                            ? t("dimensions.linkedPointsLess")
                            : t("dimensions.linkedPointsMore", {
                                count: otherPagePoints.length,
                              })}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Joint Definition Sets (points that jointly define 1 feature, e.g. Flatness) */}
                  <div className="space-y-1.5 border-t border-neutral-800/70 pt-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-medium text-neutral-400">
                          {t("dimensions.jointDefinitionSets")}
                        </span>
                        <span className="font-mono text-[9px] text-neutral-500">
                          {t("dimensions.onePerSet")}
                        </span>
                      </div>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={handleCreateJointSet}
                        title={t("dimensions.newJointSetTitle")}
                        className="inline-flex items-center gap-0.5 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[10px] font-medium text-neutral-300 transition-colors hover:border-neutral-600 hover:bg-neutral-800 hover:text-white"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        <span>{t("dimensions.newSet")}</span>
                      </button>
                    </div>

                    {linkedPointSets.length > 0 && (() => {
                      const availablePointById = new Map(
                        availablePoints.map((p) => [p.id, p]),
                      );
                      const groupedIds = new Set(
                        linkedPointSets.flatMap((s) => s.pointIds),
                      );
                      const standaloneSelectedIds = linkedPointIds.filter(
                        (id) =>
                          availablePointById.has(id) && !groupedIds.has(id),
                      );
                      return (
                        <div className="space-y-1.5">
                          {linkedPointSets.map((set, idx) => {
                            const members = set.pointIds
                              .map((pid) => availablePointById.get(pid))
                              .filter((p): p is Dimension => Boolean(p));
                            const isDropTarget =
                              pointSetDrag?.active &&
                              pointSetDrag.hoverSetId === set.id;
                            return (
                              <div
                                key={set.id}
                                data-joint-set-id={set.id}
                                className={`rounded border p-1.5 transition-colors ${
                                  isDropTarget
                                    ? "border-blue-400 bg-blue-500/15"
                                    : "border-neutral-800 bg-neutral-950/70"
                                }`}
                              >
                                <div className="mb-1 flex items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono text-[10px] font-semibold text-purple-300">
                                      {t("dimensions.jointSetLabel", {
                                        index: idx + 1,
                                      })}
                                    </span>
                                    <span className="font-mono text-[9px] text-neutral-500">
                                      {members.length > 0
                                        ? t("dimensions.jointSetMemberCount", {
                                            count: members.length,
                                          })
                                        : t("dimensions.empty")}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    {standaloneSelectedIds.length > 0 && (
                                      <button
                                        type="button"
                                        tabIndex={-1}
                                        onClick={() =>
                                          handleAddPointsToJointSet(
                                            set.id,
                                            standaloneSelectedIds,
                                          )
                                        }
                                        title={t(
                                          "dimensions.moveAllToJointSetTitle",
                                          {
                                            count: standaloneSelectedIds.length,
                                            index: idx + 1,
                                          },
                                        )}
                                        className="rounded px-1 py-0.5 font-mono text-[9px] text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
                                      >
                                        {t("dimensions.addAllToJointSet", {
                                          count: standaloneSelectedIds.length,
                                        })}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      onClick={() =>
                                        handleDeleteJointSet(set.id)
                                      }
                                      aria-label={t(
                                        "dimensions.removeJointSetAria",
                                        { index: idx + 1 },
                                      )}
                                      title={t("dimensions.removeJointSetTitle")}
                                      className="rounded p-0.5 text-neutral-500 hover:bg-rose-950 hover:text-rose-400"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>
                                {members.length === 0 ? (
                                  <div className="rounded border border-dashed border-neutral-800 px-2 py-1.5 text-center text-[10px] text-neutral-500">
                                    {t("dimensions.dragPointsHere")}
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap gap-1">
                                    {members.map((pt) => {
                                      const ptLabel =
                                        formatScopedAnnotationLabel(
                                          pt,
                                          allDimensions,
                                        );
                                      const ptTip = pt.point
                                        ? `${ptLabel} (${pt.point.x || "—"}, ${pt.point.y || "—"}, ${pt.point.z || "—"})${pt.notes ? ` — ${pt.notes}` : ""}`
                                        : ptLabel;
                                      return (
                                        <span
                                          key={pt.id}
                                          title={ptTip}
                                          onPointerDown={(e) => {
                                            if (
                                              e.button !== 0 ||
                                              (e.target as HTMLElement).closest(
                                                "button",
                                              )
                                            ) {
                                              return;
                                            }
                                            e.preventDefault();
                                            const nextDrag = {
                                              pointIds: [pt.id],
                                              label: ptLabel,
                                              fromSetId: set.id,
                                              pointerId: e.pointerId,
                                              startX: e.clientX,
                                              startY: e.clientY,
                                              clientX: e.clientX,
                                              clientY: e.clientY,
                                              active: false,
                                              hoverSetId: null,
                                            };
                                            pointSetDragRef.current = nextDrag;
                                            setPointSetDrag(nextDrag);
                                          }}
                                          className={`inline-flex max-w-full min-w-0 select-none items-center gap-0.5 rounded bg-purple-500/20 px-1.5 py-0.5 font-mono text-[10px] font-medium text-purple-200 ring-1 ring-purple-400/60 ${
                                            pointSetDrag?.active
                                              ? "cursor-grabbing"
                                              : "cursor-grab"
                                          }`}
                                        >
                                          <span className="min-w-0 truncate">
                                            {ptLabel}
                                          </span>
                                          <button
                                            type="button"
                                            tabIndex={-1}
                                            onClick={() =>
                                              handleRemovePointFromJointSet(
                                                pt.id,
                                              )
                                            }
                                            aria-label={t(
                                              "dimensions.removePointFromJointSetAria",
                                              {
                                                point: ptLabel,
                                                index: idx + 1,
                                              },
                                            )}
                                            title={t(
                                              "dimensions.returnToStandaloneTitle",
                                            )}
                                            className="ml-0.5 shrink-0 rounded text-purple-300/70 hover:text-white"
                                          >
                                            <X className="h-2.5 w-2.5" />
                                          </button>
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>

                  {pointSetDrag?.active &&
                    typeof document !== "undefined" &&
                    (() => {
                      const pos = computePointDragGhostPosition(
                        pointSetDrag.clientX,
                        pointSetDrag.clientY,
                        window.innerWidth,
                        window.innerHeight,
                      );
                      return createPortal(
                        <div
                          style={{
                            left: pos.left,
                            top: pos.top,
                            transform: pos.alignRight
                              ? "translateX(-100%)"
                              : undefined,
                          }}
                          className="pointer-events-none fixed z-[100] max-w-[200px] truncate rounded border border-purple-400/80 bg-neutral-950/95 px-2 py-0.5 font-mono text-[10px] font-medium text-purple-100 shadow-lg"
                        >
                          {pointSetDrag.label}
                        </div>,
                        document.body,
                      );
                    })()}
                </div>
              )}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] text-neutral-400">
                  {dimPage !== null
                    ? t("dimensions.linkedNotesPage", { page: dimPage })
                    : t("dimensions.linkedNotes")}
                </label>
                {linkedNoteIds.length > 0 && (
                  <span className="font-mono text-[10px] text-sky-300">
                    {t("dimensions.selectedCount", {
                      count: linkedNoteIds.length,
                    })}
                  </span>
                )}
              </div>
              {availableNotes.length === 0 ? (
                <div className="flex flex-wrap items-center gap-2 text-[10px] italic text-neutral-500">
                  <span>
                    {dimPage === null
                      ? t("dimensions.markDimensionToLinkNotes")
                      : t("dimensions.noNotesOnPage", { page: dimPage })}
                  </span>
                  {otherPageNotes.length > 0 && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowOtherPageNotes(true)}
                      className="not-italic rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-300 transition-colors hover:border-sky-500/50 hover:bg-sky-950/40 hover:text-sky-100"
                    >
                      {t("dimensions.linkedPointsMore", {
                        count: otherPageNotes.length,
                      })}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {availableNotes.map((nt) => {
                    const selected = linkedNoteIds.includes(nt.id);
                    const ntLabel = formatScopedAnnotationLabel(
                      nt,
                      allDimensions,
                    );
                    const ntPage = getAnnotationPage(nt);
                    const ntTip = nt.notes.trim()
                      ? `${ntLabel}: ${nt.notes.trim()}`
                      : ntLabel;
                    return (
                      <button
                        key={nt.id}
                        type="button"
                        tabIndex={-1}
                        title={ntTip}
                        onClick={() => toggleLinkedNote(nt.id)}
                        className={`inline-flex max-w-full min-w-0 items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                          selected
                            ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/70"
                            : "bg-neutral-950 text-neutral-400 ring-1 ring-neutral-800 hover:text-neutral-200 hover:ring-neutral-600"
                        }`}
                      >
                        <span className="min-w-0 truncate">{ntLabel}</span>
                        {ntPage !== null && ntPage !== dimPage && (
                          <span className="shrink-0 rounded bg-neutral-800 px-1 text-[8px] text-neutral-300">
                            P{ntPage}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {otherPageNotes.length > 0 && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowOtherPageNotes((prev) => !prev)}
                      className="inline-flex select-none items-center rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-300 transition-colors hover:border-sky-500/50 hover:bg-sky-950/40 hover:text-sky-100"
                    >
                      {showOtherPageNotes
                        ? t("dimensions.linkedPointsLess")
                        : t("dimensions.linkedPointsMore", {
                            count: otherPageNotes.length,
                          })}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* NOTE fields */}
        {kind === "note" && (
          <>
            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldNoteNumber")}{" "}
                <span className="text-rose-400">*</span>
              </label>
              <input
                ref={idInputRef}
                type="text"
                value={dimension.name}
                placeholder={t("dimensions.noteNumberPlaceholder")}
                onChange={(e) => {
                  if (idError) setIdError(null);
                  onUpdate(dimension.id, { name: e.target.value });
                }}
                className={`w-full rounded border bg-neutral-950 px-2 py-1 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none ${
                  idError
                    ? "border-rose-500 focus:border-rose-400"
                    : "border-neutral-700 focus:border-neutral-400"
                }`}
              />
            </div>

            {idError && <p className="text-[11px] text-rose-400">{idError}</p>}

            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldNoteText")}
              </label>
              <textarea
                rows={3}
                value={dimension.notes}
                placeholder={t("dimensions.noteTextPlaceholder")}
                onChange={(e) =>
                  onUpdate(dimension.id, { notes: e.target.value })
                }
                className="w-full resize-y rounded border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
              />
            </div>
          </>
        )}

        {/* DATUM fields */}
        {kind === "datum" && (
          <>
            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldDatumName")}{" "}
                <span className="text-rose-400">*</span>
              </label>
              <input
                ref={idInputRef}
                type="text"
                value={dimension.name}
                placeholder={t("dimensions.datumNamePlaceholder")}
                autoCapitalize="characters"
                onChange={(e) => {
                  if (idError) setIdError(null);
                  onUpdate(dimension.id, {
                    name: e.target.value.toUpperCase(),
                  });
                }}
                className={`w-full rounded border bg-neutral-950 px-2 py-1 font-mono text-xs font-semibold text-amber-200 placeholder:font-normal placeholder:text-neutral-600 focus:outline-none ${
                  idError
                    ? "border-rose-500 focus:border-rose-400"
                    : "border-neutral-700 focus:border-neutral-400"
                }`}
              />
            </div>

            {idError && <p className="text-[11px] text-rose-400">{idError}</p>}

            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldDescription")}
              </label>
              <input
                type="text"
                value={dimension.notes}
                placeholder={t("dimensions.datumDescriptionPlaceholder")}
                onChange={(e) =>
                  onUpdate(dimension.id, { notes: e.target.value })
                }
                className="w-full rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
              />
            </div>
          </>
        )}

        {/* POINT fields */}
        {kind === "point" && (
          <>
            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldPointNumber")}{" "}
                <span className="text-rose-400">*</span>
              </label>
              <input
                ref={idInputRef}
                type="text"
                value={dimension.name}
                placeholder={t("dimensions.pointNumberPlaceholder")}
                onChange={(e) => {
                  if (idError) setIdError(null);
                  onUpdate(dimension.id, { name: e.target.value });
                }}
                className={`w-full rounded border bg-neutral-950 px-2 py-1 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none ${
                  idError
                    ? "border-rose-500 focus:border-rose-400"
                    : "border-neutral-700 focus:border-neutral-400"
                }`}
              />
            </div>

            {idError && <p className="text-[11px] text-rose-400">{idError}</p>}

            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldCoordinates")}
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["x", "y", "z"] as const).map((axis) => (
                  <div key={axis} className="flex items-center gap-1">
                    <span className="font-mono text-[10px] font-semibold uppercase text-neutral-500">
                      {axis}
                    </span>
                    <input
                      type="text"
                      value={point[axis]}
                      placeholder="0.00"
                      title={t("dimensions.formulaTipPoint")}
                      onKeyDown={(e) =>
                        handleFormulaKeyDown(e, point[axis], (val) =>
                          updatePoint({ [axis]: val }),
                        )
                      }
                      onChange={(e) => updatePoint({ [axis]: e.target.value })}
                      className={`w-full min-w-0 rounded border bg-neutral-950 px-1.5 py-1 font-mono text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none ${
                        point[axis].trimStart().startsWith("=")
                          ? "border-sky-500/70 focus:border-sky-400"
                          : "border-neutral-700 focus:border-neutral-400"
                      }`}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] text-neutral-400">
                  {t("dimensions.fieldCoordinateDatums")}
                </label>
                {availableDatums.length === 0 && (
                  <span className="text-[10px] text-amber-400/90">
                    {t("dimensions.addDatumFirst")}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  t("dimensions.datumSlot1st"),
                  t("dimensions.datumSlot2nd"),
                  t("dimensions.datumSlot3rd"),
                ].map((slotLabel, idx) => (
                  <div key={idx}>
                    <span className="mb-0.5 block text-[10px] text-neutral-500">
                      {slotLabel}
                    </span>
                    <select
                      aria-label={t("dimensions.pointDatumSlotAria", {
                        slot: slotLabel,
                      })}
                      value={point.datums[idx]}
                      onChange={(e) => updatePointDatum(idx, e.target.value)}
                      className="w-full rounded border border-neutral-700 bg-neutral-950 px-1.5 py-1 font-mono text-xs text-neutral-100 focus:border-neutral-400 focus:outline-none"
                    >
                      {renderDatumSelectOptions(point.datums[idx])}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-neutral-400">
                {t("dimensions.fieldDescription")}
              </label>
              <input
                type="text"
                value={dimension.notes}
                placeholder={t("dimensions.pointDescriptionPlaceholder")}
                onChange={(e) =>
                  onUpdate(dimension.id, { notes: e.target.value })
                }
                className="w-full rounded border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-400 focus:outline-none"
              />
            </div>
          </>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-neutral-800 pt-2.5">
        <button
          type="button"
          tabIndex={-1}
          onClick={() => onDelete(dimension.id)}
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-neutral-400 hover:bg-rose-950/70 hover:text-rose-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {t("dimensions.delete")}
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={onCancel}
            title={t("dimensions.cancelShortcutTitle")}
            className="inline-flex items-center gap-1 rounded bg-neutral-800 px-2.5 py-1 text-xs text-neutral-300 hover:bg-neutral-700 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
            Esc
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={tryConfirm}
            title={t("dimensions.confirmShortcutTitle")}
            className="inline-flex items-center gap-1 rounded bg-neutral-100 px-3 py-1 text-xs font-medium text-neutral-950 hover:bg-white"
          >
            <Check className="h-3.5 w-3.5" />
            {t("dimensions.done")}
          </button>
        </div>
      </div>
    </div>
  );
}

interface SidebarPageNavRailProps {
  initialPage: number;
  pageCount: number;
  globalCount: number;
  annotationCountByPage: Map<number, number>;
  setActivePageRef: React.MutableRefObject<((page: number) => void) | null>;
  onSelectGlobal: () => void;
  onSelectPage: (page: number) => void;
}

const SidebarPageNavRail = memo(function SidebarPageNavRail({
  initialPage,
  pageCount,
  globalCount,
  annotationCountByPage,
  setActivePageRef,
  onSelectGlobal,
  onSelectPage,
}: SidebarPageNavRailProps) {
  const { t } = useI18n();
  const [activePage, setActivePage] = useState<number>(initialPage);
  const btnElsRef = useRef<Map<number, HTMLButtonElement>>(new Map());

  useEffect(() => {
    setActivePageRef.current = setActivePage;
    return () => {
      if (setActivePageRef.current === setActivePage) {
        setActivePageRef.current = null;
      }
    };
  }, [setActivePageRef]);

  useEffect(() => {
    const btn = btnElsRef.current.get(activePage);
    if (btn) {
      btn.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [activePage]);

  const isGlobalActive = activePage === 0;

  return (
    <nav
      aria-label={t("dimensions.pageNavAria")}
      className="flex w-11 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-neutral-800/90 bg-neutral-950/90 px-1 py-2 select-none"
    >
      <button
        ref={(el) => {
          if (el) {
            btnElsRef.current.set(0, el);
          } else {
            btnElsRef.current.delete(0);
          }
        }}
        type="button"
        onClick={() => {
          setActivePage(0);
          onSelectGlobal();
        }}
        title={
          globalCount > 0
            ? t("dimensions.globalDatumsCountTitle", { count: globalCount })
            : t("dimensions.globalDatumsTitle")
        }
        aria-label={t("dimensions.jumpToGlobalDatumsAria")}
        aria-current={isGlobalActive ? "page" : undefined}
        className={`relative flex w-full flex-col items-center justify-center rounded py-1.5 font-mono transition-colors ${
          isGlobalActive
            ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/50"
            : globalCount > 0
              ? "text-amber-300/80 hover:bg-neutral-800/80 hover:text-amber-200"
              : "text-neutral-600 hover:bg-neutral-900 hover:text-neutral-400"
        }`}
      >
        {isGlobalActive && (
          <span className="absolute -left-1 top-1.5 bottom-1.5 w-0.5 rounded-r bg-amber-400" />
        )}
        <span className="text-[10px] font-semibold leading-none">G</span>
        {globalCount > 0 && (
          <span
            className={`mt-0.5 text-[9px] leading-none ${
              isGlobalActive ? "text-amber-300/90" : "text-neutral-500"
            }`}
          >
            {globalCount}
          </span>
        )}
      </button>
      <div className="my-0.5 h-px w-6 bg-neutral-800" />
      {Array.from({ length: Math.max(1, pageCount) }, (_, idx) => {
        const page = idx + 1;
        const isActivePage = page === activePage;
        const count = annotationCountByPage.get(page) ?? 0;
        return (
          <button
            key={page}
            ref={(el) => {
              if (el) {
                btnElsRef.current.set(page, el);
              } else {
                btnElsRef.current.delete(page);
              }
            }}
            type="button"
            onClick={() => {
              setActivePage(page);
              onSelectPage(page);
            }}
            title={
              count > 0
                ? t("dimensions.pageAnnotationsCountTitle", { page, count })
                : t("dimensions.pageTitle", { page })
            }
            aria-label={t("dimensions.jumpToPageAria", { page })}
            aria-current={isActivePage ? "page" : undefined}
            className={`relative flex w-full flex-col items-center justify-center rounded py-1.5 font-mono transition-colors ${
              isActivePage
                ? "bg-blue-600/20 text-blue-300 ring-1 ring-blue-500/50"
                : count > 0
                  ? "text-neutral-300 hover:bg-neutral-800/80 hover:text-white"
                  : "text-neutral-600 hover:bg-neutral-900 hover:text-neutral-400"
            }`}
          >
            {isActivePage && (
              <span className="absolute -left-1 top-1.5 bottom-1.5 w-0.5 rounded-r bg-blue-500" />
            )}
            <span className="text-[10px] font-semibold leading-none">
              P{page}
            </span>
            {count > 0 && (
              <span
                className={`mt-0.5 text-[9px] leading-none ${
                  isActivePage ? "text-blue-300/90" : "text-neutral-500"
                }`}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
});

export const DimensionSidebar = memo(function DimensionSidebar({
  isActive = true,
  readOnly = false,
  onDuplicateToEdit,
  dimensions,
  dimensionFilter = DEFAULT_DIMENSION_FILTER,
  onDimensionFilterChange,
  pointGroups = [],
  selectedDimensionId,
  selectedDimensionIds,
  editingDimensionId,
  placingDimensionId,
  pointCaptureDimensionId = null,
  focusNameKey,
  hasProject,
  currentPage = 1,
  pageCount = 1,
  scrollToDimensionRequest = null,
  activeDrawingFilename,
  pageGrids,
  annotsetMode = "annotation",
  onSelectAnnotsetMode,
  openDiscussionCount,
  onBackToDrawings,
  onJumpToPage,
  onVisiblePageChange,
  onAddDimension,
  onSortDimensions,
  onReorderDimensions,
  onSelectDimension,
  onSelectDimensions,
  onStartEditing,
  onFinishEditing,
  onCancelEditing,
  onUpdateDimension,
  onDuplicateDimension,
  onDuplicateDimensions,
  onDeleteDimension,
  onStartPlacing,
  onClearMarker,
  onAutoRecognizeDimension,
  onCreatePointGroup,
  onRenamePointGroup,
  onTogglePointGroupCollapsed,
  onSetAllPointGroupsCollapsed,
  onDeletePointGroup,
  onResumePointEntryForGroup,
  onAddPointsToGroup,
  onRemovePointsFromGroups,
  reviewResults,
  onAcceptReview,
  onFlagReview,
  onDismissFlaggedReview,
  restoreScrollTop,
  onScrollTopChange,
  onOpenAnnotationsOverlay,
}: DimensionSidebarProps) {
  const { t } = useI18n();
  const [contextMenu, setContextMenu] = useState<{
    dimensionId: string;
    selectedIds: string[];
    x: number;
    y: number;
  } | null>(null);

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState<string>("");

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [searchActiveIndex, setSearchActiveIndex] = useState<number>(0);
  const [searchHighlightedId, setSearchHighlightedId] = useState<string | null>(
    null,
  );
  const [searchAnchorRect, setSearchAnchorRect] = useState<{
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const searchAnchorRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchHighlightTimerRef = useRef<number | null>(null);
  const [filterMenuPos, setFilterMenuPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const filterButtonRef = useRef<HTMLButtonElement | null>(null);

  const isFilterActive = isDimensionFilterActive(dimensionFilter);
  const activeFilterCount = countActiveDimensionFilters(dimensionFilter);
  const availableDimensionTypes = useMemo(
    () => collectAvailableDimensionTypes(dimensions),
    [dimensions],
  );

  const displayedDimensions = useMemo(() => {
    if (!isFilterActive) return dimensions;
    const alwaysInclude = new Set<string>();
    if (editingDimensionId) alwaysInclude.add(editingDimensionId);
    if (placingDimensionId) alwaysInclude.add(placingDimensionId);
    return filterDimensions(dimensions, dimensionFilter, {
      alwaysIncludeIds: alwaysInclude,
      reviewResults,
    });
  }, [
    dimensions,
    dimensionFilter,
    isFilterActive,
    editingDimensionId,
    placingDimensionId,
    reviewResults,
  ]);

  useEffect(() => {
    if (!filterMenuPos) return;
    const close = (e?: Event) => {
      if (
        e?.target instanceof HTMLElement &&
        (e.target.closest("[data-floating-menu='true']") ||
          filterButtonRef.current?.contains(e.target))
      ) {
        return;
      }
      setFilterMenuPos(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setFilterMenuPos(null);
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [filterMenuPos]);

  const [multiSelectedIds, setMultiSelectedIds] = useState<string[]>([]);
  const anchorIdRef = useRef<string | null>(null);

  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const itemElsRef = useRef<Map<string, HTMLLIElement>>(new Map());
  const groupElsRef = useRef<Map<string, HTMLLIElement>>(new Map());
  const pageSectionElsRef = useRef<Map<number, HTMLElement>>(new Map());
  const railSetActivePageRef = useRef<((page: number) => void) | null>(null);
  const suppressScrollSyncUntilRef = useRef<number>(0);
  const sidebarPageRef = useRef<number>(currentPage);
  const setSidebarPage = useCallback((page: number) => {
    sidebarPageRef.current = page;
    railSetActivePageRef.current?.(page);
  }, []);
  const suppressClickRef = useRef<boolean>(false);
  const [dragState, setDragState] = useState<{
    sourceId: string;
    sectionKey: string;
    pointerId: number;
    startX: number;
    startY: number;
    active: boolean;
    targetSlot: number;
  } | null>(null);
  const dragStateRef = useRef(dragState);
  dragStateRef.current = dragState;

  const dimensionsById = useMemo(
    () => new Map(dimensions.map((d) => [d.id, d])),
    [dimensions],
  );
  const pointGroupByPointId = useMemo(() => {
    const map = new Map<string, PointGroup>();
    for (const grp of pointGroups) {
      for (const pid of grp.pointIds) {
        map.set(pid, grp);
      }
    }
    return map;
  }, [pointGroups]);
  const commitGroupRename = (groupId: string) => {
    setEditingGroupId(null);
    onRenamePointGroup?.(groupId, editingGroupName);
  };
  const effectiveSelectedIds =
    selectedDimensionIds !== undefined
      ? selectedDimensionIds
      : multiSelectedIds;
  const linkedNoteIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const id of effectiveSelectedIds) {
      const d = dimensionsById.get(id);
      if (!d) continue;
      for (const nid of d.linkedNoteIds ?? []) {
        set.add(nid);
      }
    }
    return set;
  }, [effectiveSelectedIds, dimensionsById]);

  const { annotationCountByPage, datumItems, sections, sectionItemsByKey } =
    useMemo(() => {
      const countByPage = new Map<number, number>();
      const datums: Array<{ dim: Dimension; globalIdx: number }> = [];
      const pageMap = new Map<
        number,
        Array<{ dim: Dimension; globalIdx: number }>
      >();
      const unassigned: Array<{ dim: Dimension; globalIdx: number }> = [];
      const globalIndexById = new Map(dimensions.map((d, i) => [d.id, i]));

      displayedDimensions.forEach((d, idx) => {
        const globalIdx = globalIndexById.get(d.id) ?? idx;
        if (getAnnotationKind(d) === "datum") {
          datums.push({ dim: d, globalIdx });
          return;
        }
        const p = getAnnotationPage(d);
        if (p !== null) {
          countByPage.set(p, (countByPage.get(p) ?? 0) + 1);
          const list = pageMap.get(p) ?? [];
          list.push({ dim: d, globalIdx });
          pageMap.set(p, list);
        } else {
          unassigned.push({ dim: d, globalIdx });
        }
      });

      const nextSections: Array<{
        key: string;
        title: string;
        page: number | null;
        items: Array<{ dim: Dimension; globalIdx: number }>;
      }> = [];
      if (datums.length > 0) {
        nextSections.push({
          key: "datum",
          title: t("dimensions.sectionDatums"),
          page: null,
          items: datums,
        });
      }
      const totalP = Math.max(1, pageCount);
      for (let p = 1; p <= totalP; p += 1) {
        nextSections.push({
          key: `page:${p}`,
          title: t("dimensions.pageTitle", { page: p }),
          page: p,
          items: pageMap.get(p) ?? [],
        });
      }
      if (unassigned.length > 0) {
        nextSections.push({
          key: "unassigned",
          title: t("dimensions.sectionUnassigned"),
          page: null,
          items: unassigned,
        });
      }

      return {
        annotationCountByPage: countByPage,
        datumItems: datums,
        sections: nextSections,
        sectionItemsByKey: new Map(nextSections.map((s) => [s.key, s.items])),
      };
    }, [dimensions, displayedDimensions, pageCount, t]);

  const scrollListToElement = useCallback(
    (el: HTMLElement, block: ScrollLogicalPosition = "start") => {
      const scroller = listScrollRef.current;
      if (!scroller) return;
      const scrollerRect = scroller.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const targetTop = computeContainedScrollTop({
        scrollTop: scroller.scrollTop,
        scrollHeight: scroller.scrollHeight,
        clientHeight: scroller.clientHeight,
        containerTop: scrollerRect.top,
        elementTop: elRect.top,
        elementHeight: elRect.height,
        block,
        marginTop: 8,
        marginBottom: 8,
      });
      if (targetTop !== null) {
        scroller.scrollTo({ top: targetTop, behavior: "smooth" });
      }
    },
    [],
  );

  // Smoothly scroll the list so a clicked PDF marker / newly added / arrow-navigated / moved-to-Datum item is visible
  useEffect(() => {
    if (!scrollToDimensionRequest) return;
    const targetId = scrollToDimensionRequest.id;
    const targetDim = dimensionsById.get(targetId);
    const isDatum = targetDim && getAnnotationKind(targetDim) === "datum";
    const targetPage = targetDim ? getAnnotationPage(targetDim) : null;
    if (isDatum) {
      setSidebarPage(0);
    } else if (targetPage !== null) {
      setSidebarPage(targetPage);
    }
    const block = scrollToDimensionRequest.block ?? "start";
    suppressScrollSyncUntilRef.current = performance.now() + 750;
    const rafId = window.requestAnimationFrame(() => {
      const targetGroup = pointGroupByPointId.get(targetId);
      const el =
        itemElsRef.current.get(targetId) ??
        (targetGroup ? groupElsRef.current.get(targetGroup.id) : undefined);
      if (el) {
        scrollListToElement(el, block);
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [scrollToDimensionRequest, scrollListToElement]);

  const listScrollRafRef = useRef<number | null>(null);
  const savedListScrollTopRef = useRef<number>(0);

  useLayoutEffect(() => {
    if (!isActive) return;
    const scroller = listScrollRef.current;
    if (!scroller) return;
    scroller.scrollTop = savedListScrollTopRef.current;
  }, [isActive]);

  const syncVisibleSidebarPage = () => {
    const scroller = listScrollRef.current;
    if (!scroller) return;
    if (
      performance.now() < suppressScrollSyncUntilRef.current ||
      dragStateRef.current?.active
    ) {
      return;
    }

    const totalP = Math.max(1, pageCount);
    const atBottom =
      scroller.scrollHeight > scroller.clientHeight + 4 &&
      scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 6;
    if (atBottom) {
      if (totalP !== sidebarPageRef.current) {
        setSidebarPage(totalP);
        onVisiblePageChange?.(totalP);
      }
      return;
    }

    const thresholdTop = scroller.scrollTop + 36;
    const datumEl = pageSectionElsRef.current.get(0);
    if (datumEl && datumEl.offsetTop + datumEl.offsetHeight > thresholdTop) {
      if (sidebarPageRef.current !== 0) {
        setSidebarPage(0);
      }
      return;
    }
    for (let p = 1; p <= totalP; p += 1) {
      const secEl = pageSectionElsRef.current.get(p);
      if (!secEl) continue;
      if (secEl.offsetTop + secEl.offsetHeight > thresholdTop) {
        if (p !== sidebarPageRef.current) {
          setSidebarPage(p);
          onVisiblePageChange?.(p);
        }
        break;
      }
    }
  };

  const handleListScroll = () => {
    const scroller = listScrollRef.current;
    if (isActive && scroller && scroller.clientHeight > 0) {
      savedListScrollTopRef.current = scroller.scrollTop;
      onScrollTopChange?.(scroller.scrollTop);
    }
    if (listScrollRafRef.current === null) {
      listScrollRafRef.current = window.requestAnimationFrame(() => {
        listScrollRafRef.current = null;
        syncVisibleSidebarPage();
      });
    }
  };

  const appliedRestoreScrollKeyRef = useRef<number>(0);
  useLayoutEffect(() => {
    if (
      !restoreScrollTop ||
      restoreScrollTop.key === appliedRestoreScrollKeyRef.current
    ) {
      return;
    }
    appliedRestoreScrollKeyRef.current = restoreScrollTop.key;
    const clamped = Math.max(0, restoreScrollTop.scrollTop);
    savedListScrollTopRef.current = clamped;
    const scroller = listScrollRef.current;
    if (scroller) {
      scroller.scrollTop = clamped;
    }
  }, [restoreScrollTop]);

  useEffect(() => {
    return () => {
      if (listScrollRafRef.current !== null) {
        window.cancelAnimationFrame(listScrollRafRef.current);
      }
      if (searchHighlightTimerRef.current !== null) {
        window.clearTimeout(searchHighlightTimerRef.current);
      }
    };
  }, []);

  const searchResult = useMemo(
    () =>
      searchDimensions(displayedDimensions, searchQuery, {
        pointGroups,
        pageGrids,
        limit: 50,
      }),
    [displayedDimensions, searchQuery, pointGroups, pageGrids],
  );

  useEffect(() => {
    setSearchActiveIndex(0);
  }, [searchQuery]);

  const updateSearchAnchorRect = useCallback(() => {
    const el = searchAnchorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setSearchAnchorRect({
      left: rect.left,
      top: rect.bottom,
      width: rect.width,
    });
  }, []);

  useEffect(() => {
    if (!isSearchOpen) return;
    updateSearchAnchorRect();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (searchAnchorRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest('[data-dimension-search-menu="true"]')
      ) {
        return;
      }
      setIsSearchOpen(false);
    };
    const onResize = () => updateSearchAnchorRect();
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onResize);
    };
  }, [isSearchOpen, updateSearchAnchorRect]);

  const handleSelectSearchResult = useCallback(
    (dim: Dimension) => {
      setIsSearchOpen(false);
      searchInputRef.current?.blur();

      const group = pointGroupByPointId.get(dim.id);
      if (group?.collapsed) {
        onTogglePointGroupCollapsed?.(group.id);
      }

      anchorIdRef.current = dim.id;
      setMultiSelectedIds([dim.id]);
      if (onSelectDimensions) {
        onSelectDimensions([dim.id], dim.id);
      } else {
        onSelectDimension(dim.id);
      }

      const isDatum = getAnnotationKind(dim) === "datum";
      const targetPage = getAnnotationPage(dim);
      if (isDatum) {
        setSidebarPage(0);
      } else if (targetPage !== null) {
        setSidebarPage(targetPage);
      }
      suppressScrollSyncUntilRef.current = performance.now() + 750;

      // Double rAF ensures a newly expanded PointGroup has mounted its item ref.
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const el =
            itemElsRef.current.get(dim.id) ??
            (group ? groupElsRef.current.get(group.id) : undefined);
          if (el) {
            scrollListToElement(el, "center");
          }
        });
      });

      if (searchHighlightTimerRef.current !== null) {
        window.clearTimeout(searchHighlightTimerRef.current);
      }
      setSearchHighlightedId(dim.id);
      searchHighlightTimerRef.current = window.setTimeout(() => {
        searchHighlightTimerRef.current = null;
        setSearchHighlightedId((prev) => (prev === dim.id ? null : prev));
      }, 1800);
    },
    [
      pointGroupByPointId,
      onTogglePointGroupCollapsed,
      onSelectDimensions,
      onSelectDimension,
      setSidebarPage,
      scrollListToElement,
    ],
  );

  // Keep multi-selection pruned to existing items on the active drawing
  useEffect(() => {
    const validIds = new Set(dimensions.map((d) => d.id));
    setMultiSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [dimensions]);

  // Sync external single-selection changes (e.g. clicking a marker on the PDF)
  useEffect(() => {
    if (!selectedDimensionId) {
      setMultiSelectedIds([]);
      anchorIdRef.current = null;
      return;
    }
    setMultiSelectedIds((prev) =>
      prev.includes(selectedDimensionId) ? prev : [selectedDimensionId],
    );
    if (!anchorIdRef.current) {
      anchorIdRef.current = selectedDimensionId;
    }
  }, [selectedDimensionId]);

  const multiSelectedSet = new Set(effectiveSelectedIds);

  const commitSelection = (ids: string[], primaryId: string) => {
    setMultiSelectedIds(ids);
    if (onSelectDimensions) {
      onSelectDimensions(ids, primaryId);
    } else {
      onSelectDimension(primaryId);
    }
  };

  const handleCardClick = (e: React.MouseEvent, dimId: string) => {
    if (suppressClickRef.current) return;

    if (e.shiftKey) {
      e.preventDefault();
      const anchorId = anchorIdRef.current ?? selectedDimensionId ?? dimId;
      const anchorIdx = displayedDimensions.findIndex((d) => d.id === anchorId);
      const targetIdx = displayedDimensions.findIndex((d) => d.id === dimId);
      if (anchorIdx !== -1 && targetIdx !== -1) {
        const start = Math.min(anchorIdx, targetIdx);
        const end = Math.max(anchorIdx, targetIdx);
        const rangeIds = displayedDimensions
          .slice(start, end + 1)
          .map((d) => d.id);
        commitSelection(rangeIds, dimId);
        return;
      }
    }

    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      const base =
        effectiveSelectedIds.length > 0
          ? effectiveSelectedIds
          : selectedDimensionId
            ? [selectedDimensionId]
            : [];
      const nextIds = base.includes(dimId)
        ? base.filter((id) => id !== dimId)
        : [...base, dimId];
      anchorIdRef.current = dimId;
      commitSelection(nextIds, nextIds.includes(dimId) ? dimId : (nextIds[nextIds.length - 1] ?? ""));
      return;
    }

    anchorIdRef.current = dimId;
    commitSelection([dimId], dimId);
  };

  useEffect(() => {
    if (!dragState) return;

    const computeTargetSlot = (
      clientY: number,
      sectionKey: string,
    ): number => {
      const items = sectionItemsByKey.get(sectionKey) ?? [];
      for (let i = 0; i < items.length; i += 1) {
        const el = itemElsRef.current.get(items[i].dim.id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
          return i;
        }
      }
      return items.length;
    };

    const onPointerMove = (e: PointerEvent) => {
      const current = dragStateRef.current;
      if (!current || e.pointerId !== current.pointerId) return;
      if (e.buttons === 0) {
        setDragState(null);
        return;
      }

      const movedEnough =
        current.active ||
        Math.hypot(e.clientX - current.startX, e.clientY - current.startY) >= 6;
      if (!movedEnough) return;

      const scroller = listScrollRef.current;
      if (scroller) {
        const rect = scroller.getBoundingClientRect();
        const edge = 36;
        if (e.clientY < rect.top + edge) {
          scroller.scrollTop -= 12;
        } else if (e.clientY > rect.bottom - edge) {
          scroller.scrollTop += 12;
        }
      }

      const nextSlot = computeTargetSlot(e.clientY, current.sectionKey);
      if (!current.active || current.targetSlot !== nextSlot) {
        setDragState({
          ...current,
          active: true,
          targetSlot: nextSlot,
        });
      }
    };

    const finishDrag = (e: PointerEvent, commit: boolean) => {
      const current = dragStateRef.current;
      if (!current || e.pointerId !== current.pointerId) return;
      if (current.active) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
        if (commit) {
          onReorderDimensions(current.sourceId, current.targetSlot);
        }
      }
      setDragState(null);
    };

    const onPointerUp = (e: PointerEvent) => finishDrag(e, true);
    const onPointerCancel = (e: PointerEvent) => finishDrag(e, false);
    const onWindowBlur = () => setDragState(null);

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [dragState !== null, dimensions, onReorderDimensions]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const scroller = listScrollRef.current;
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKeyDown);
    // Only close on sidebar list scroll — NOT PDF viewer auto-scroll triggered by selecting an item
    scroller?.addEventListener("scroll", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKeyDown);
      scroller?.removeEventListener("scroll", close);
    };
  }, [contextMenu]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {onBackToDrawings && (
        <div className="flex items-center justify-between gap-2 border-b border-neutral-800 bg-neutral-900/70 px-2.5 py-1.5">
          <button
            type="button"
            onClick={onBackToDrawings}
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-neutral-300 hover:bg-neutral-800 hover:text-white"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            {t("dimensions.backToDrawings")}
          </button>
          {activeDrawingFilename && (
            <span
              title={activeDrawingFilename}
              className="truncate font-mono text-[10px] text-neutral-400"
            >
              {activeDrawingFilename}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center justify-between border-b border-neutral-800 px-3 py-2.5">
        <div className="flex items-center gap-2">
          {onSelectAnnotsetMode ? (
            <AnnotsetModeMenu
              activeMode={annotsetMode}
              onSelectMode={onSelectAnnotsetMode}
              pageCount={pageCount}
              griddedPageCount={pageGrids?.length ?? 0}
              annotationCount={dimensions.length}
              openDiscussionCount={openDiscussionCount}
            />
          ) : (
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
              {t("dimensions.panelTitle")}
            </h2>
          )}
          <span className="rounded-full bg-neutral-800 px-2 py-0.5 font-mono text-[11px] text-neutral-400">
            {dimensions.length}
          </span>
          {effectiveSelectedIds.length > 1 && (
            <span className="rounded-full bg-blue-500/20 px-2 py-0.5 font-mono text-[10px] font-medium text-blue-300 ring-1 ring-blue-500/40">
              {t("dimensions.selectedCount", {
                count: effectiveSelectedIds.length,
              })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {onOpenAnnotationsOverlay && (
            <button
              type="button"
              onClick={onOpenAnnotationsOverlay}
              title={t("dimensions.openTableView")}
              aria-label={t("dimensions.openTableView")}
              className="inline-flex items-center justify-center rounded border border-neutral-800 bg-neutral-900 p-1 text-neutral-300 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-white"
            >
              <Table2 className="h-3.5 w-3.5" />
            </button>
          )}
          {onSetAllPointGroupsCollapsed && (() => {
            const allGroupsCollapsed =
              pointGroups.length > 0 &&
              pointGroups.every((g) => Boolean(g.collapsed));
            return (
              <button
                type="button"
                onClick={() => onSetAllPointGroupsCollapsed(!allGroupsCollapsed)}
                disabled={pointGroups.length === 0}
                title={
                  pointGroups.length === 0
                    ? t("dimensions.noPointGroupsToCollapseTitle")
                    : allGroupsCollapsed
                      ? t("dimensions.expandAllPointGroups")
                      : t("dimensions.collapseAllPointGroups")
                }
                aria-label={
                  allGroupsCollapsed
                    ? t("dimensions.expandAllPointGroups")
                    : t("dimensions.collapseAllPointGroups")
                }
                className="inline-flex items-center justify-center rounded border border-neutral-800 bg-neutral-900 p-1 text-neutral-300 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                {allGroupsCollapsed ? (
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                )}
              </button>
            );
          })()}
          {!readOnly && (
            <button
              type="button"
              onClick={onSortDimensions}
              disabled={dimensions.length < 2}
              title={t("dimensions.sortTitle")}
              aria-label={t("dimensions.sortAria")}
              className="inline-flex items-center gap-1 rounded border border-neutral-800 bg-neutral-900 px-2 py-1 text-[11px] font-medium text-neutral-300 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowUpDown className="h-3 w-3" />
              <span>{t("dimensions.sort")}</span>
            </button>
          )}
        </div>
      </div>

      {hasProject && (
        <div className="border-b border-border-subtle px-2.5 py-1.5">
          <div className="flex items-center gap-1.5">
            <div ref={searchAnchorRef} className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
              <Input
                ref={searchInputRef}
                type="text"
                surface="on-chrome"
                value={searchQuery}
                onFocus={() => {
                  updateSearchAnchorRect();
                  setIsSearchOpen(true);
                }}
                onClick={() => {
                  updateSearchAnchorRect();
                  setIsSearchOpen(true);
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  updateSearchAnchorRect();
                  setIsSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "ArrowDown") {
                    if (searchResult.dimensions.length === 0) return;
                    e.preventDefault();
                    setIsSearchOpen(true);
                    setSearchActiveIndex((prev) =>
                      (prev + 1) % searchResult.dimensions.length,
                    );
                  } else if (e.key === "ArrowUp") {
                    if (searchResult.dimensions.length === 0) return;
                    e.preventDefault();
                    setIsSearchOpen(true);
                    setSearchActiveIndex((prev) =>
                      (prev - 1 + searchResult.dimensions.length) %
                      searchResult.dimensions.length,
                    );
                  } else if (e.key === "Enter") {
                    if (isSearchOpen && searchResult.dimensions.length > 0) {
                      e.preventDefault();
                      const target =
                        searchResult.dimensions[searchActiveIndex] ??
                        searchResult.dimensions[0];
                      if (target) {
                        handleSelectSearchResult(target);
                      }
                    }
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    if (isSearchOpen) {
                      setIsSearchOpen(false);
                    } else if (searchQuery.length > 0) {
                      setSearchQuery("");
                    }
                    searchInputRef.current?.blur();
                  }
                }}
                placeholder={t("dimensions.searchPlaceholder")}
                aria-label={t("dimensions.searchPlaceholder")}
                className="pl-7 pr-7"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  aria-label={t("dimensions.searchClear")}
                  title={t("dimensions.searchClear")}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setSearchQuery("");
                    setSearchActiveIndex(0);
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {onDimensionFilterChange && (
              <button
                ref={filterButtonRef}
                type="button"
                aria-label={t("dimensions.filterTitle")}
                aria-expanded={Boolean(filterMenuPos)}
                title={t("dimensions.filterTitle")}
                onClick={() => {
                  if (filterMenuPos) {
                    setFilterMenuPos(null);
                    return;
                  }
                  const rect = filterButtonRef.current?.getBoundingClientRect();
                  if (rect) {
                    setFilterMenuPos({ x: rect.left, y: rect.bottom + 6 });
                  }
                }}
                className={`inline-flex h-7 shrink-0 items-center gap-1 rounded border px-2 text-[11px] font-medium transition-colors ${
                  isFilterActive || filterMenuPos
                    ? "border-blue-500/60 bg-blue-500/15 text-blue-300"
                    : "border-border-control bg-surface-canvas text-ink-secondary hover:border-border-focus hover:bg-surface-raised hover:text-ink-primary"
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
                {activeFilterCount > 0 && (
                  <span className="rounded bg-blue-500/25 px-1 py-[0.5px] font-mono text-[10px] font-semibold text-blue-200">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {isFilterActive && onDimensionFilterChange && (
            <div className="mt-1.5 flex items-center justify-between gap-2 rounded border border-border-subtle bg-surface-canvas/70 px-2 py-1 text-[10px]">
              <span className="font-mono text-ink-muted">
                {t("dimensions.filterShowingCount", {
                  shown: displayedDimensions.length,
                  total: dimensions.length,
                })}
              </span>
              <button
                type="button"
                onClick={() => onDimensionFilterChange(DEFAULT_DIMENSION_FILTER)}
                className="font-medium text-blue-400 hover:text-blue-300"
              >
                {t("dimensions.filterClear")}
              </button>
            </div>
          )}

          {filterMenuPos && onDimensionFilterChange && (
            <FloatingMenu
              x={filterMenuPos.x}
              y={filterMenuPos.y}
              role="dialog"
              aria-label={t("dimensions.filterTitle")}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-64 rounded-md border border-neutral-700 bg-neutral-950/95 p-3 text-xs text-neutral-200 shadow-2xl backdrop-blur-md"
            >
              <div className="mb-2.5 flex items-center justify-between border-b border-neutral-800 pb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-300">
                  {t("dimensions.filterTitle")}
                </span>
                <button
                  type="button"
                  disabled={!isFilterActive}
                  onClick={() => onDimensionFilterChange(DEFAULT_DIMENSION_FILTER)}
                  className="rounded px-1.5 py-0.5 text-[10px] text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {t("dimensions.filterClear")}
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                      {t("dimensions.filterKindHeading")}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onDimensionFilterChange({
                          ...dimensionFilter,
                          kinds:
                            dimensionFilter.kinds.length === 6
                              ? []
                              : [
                                  "linear",
                                  "gdt",
                                  "requirement",
                                  "note",
                                  "point",
                                  "datum",
                                ],
                        })
                      }
                      className="text-[10px] font-medium text-blue-400 hover:text-blue-300"
                    >
                      {dimensionFilter.kinds.length === 6
                        ? t("dimensions.filterDeselectAll")
                        : t("dimensions.filterSelectAll")}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        {
                          kind: "linear" as AnnotationKind,
                          label: "Linear",
                          activeClass:
                            "border-emerald-500/60 bg-emerald-500/20 text-emerald-200",
                        },
                        {
                          kind: "gdt" as AnnotationKind,
                          label: "GD&T",
                          activeClass:
                            "border-cyan-500/60 bg-cyan-500/20 text-cyan-200",
                        },
                        {
                          kind: "requirement" as AnnotationKind,
                          label: "Req",
                          activeClass:
                            "border-neutral-400/60 bg-neutral-700/60 text-neutral-100",
                        },
                        {
                          kind: "note" as AnnotationKind,
                          label: "Note",
                          activeClass:
                            "border-sky-500/60 bg-sky-500/20 text-sky-200",
                        },
                        {
                          kind: "point" as AnnotationKind,
                          label: "Point",
                          activeClass:
                            "border-purple-500/60 bg-purple-500/20 text-purple-200",
                        },
                        {
                          kind: "datum" as AnnotationKind,
                          label: "Datum",
                          activeClass:
                            "border-amber-500/60 bg-amber-500/20 text-amber-200",
                        },
                      ] as const
                    ).map((opt) => {
                      const active = dimensionFilter.kinds.includes(opt.kind);
                      return (
                        <button
                          key={opt.kind}
                          type="button"
                          onClick={() => {
                            const nextKinds = active
                              ? dimensionFilter.kinds.filter(
                                  (k) => k !== opt.kind,
                                )
                              : [...dimensionFilter.kinds, opt.kind];
                            onDimensionFilterChange({
                              ...dimensionFilter,
                              kinds: nextKinds,
                            });
                          }}
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                            active
                              ? opt.activeClass
                              : "border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {availableDimensionTypes.length > 0 && (() => {
                  const allDimensionTypesSelected = availableDimensionTypes.every(
                    (dt) =>
                      dimensionFilter.dimensionTypes.some(
                        (s) => s.trim().toUpperCase() === dt.toUpperCase(),
                      ),
                  );
                  return (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                        {t("dimensions.filterDimensionTypeHeading")}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onDimensionFilterChange({
                            ...dimensionFilter,
                            dimensionTypes: allDimensionTypesSelected
                              ? []
                              : [...availableDimensionTypes],
                          })
                        }
                        className="text-[10px] font-medium text-blue-400 hover:text-blue-300"
                      >
                        {allDimensionTypesSelected
                          ? t("dimensions.filterDeselectAll")
                          : t("dimensions.filterSelectAll")}
                      </button>
                    </div>
                    <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                      {availableDimensionTypes.map((dimType) => {
                        const active = dimensionFilter.dimensionTypes.some(
                          (tVal) =>
                            tVal.trim().toUpperCase() === dimType.toUpperCase(),
                        );
                        return (
                          <button
                            key={dimType}
                            type="button"
                            onClick={() => {
                              const nextTypes = active
                                ? dimensionFilter.dimensionTypes.filter(
                                    (tVal) =>
                                      tVal.trim().toUpperCase() !==
                                      dimType.toUpperCase(),
                                  )
                                : [...dimensionFilter.dimensionTypes, dimType];
                              onDimensionFilterChange({
                                ...dimensionFilter,
                                dimensionTypes: nextTypes,
                              });
                            }}
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                              active
                                ? "border-blue-500/60 bg-blue-500/20 text-blue-200"
                                : "border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200"
                            }`}
                          >
                            {dimType}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  );
                })()}

                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                    {t("dimensions.filterPlacementHeading")}
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded border border-neutral-800 bg-neutral-900 p-0.5">
                    {(
                      [
                        {
                          value: "all" as DimensionPlacementFilter,
                          label: t("dimensions.filterPlacementAll"),
                        },
                        {
                          value: "placed" as DimensionPlacementFilter,
                          label: t("dimensions.filterPlacementPlaced"),
                        },
                        {
                          value: "unplaced" as DimensionPlacementFilter,
                          label: t("dimensions.filterPlacementUnplaced"),
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onDimensionFilterChange({
                            ...dimensionFilter,
                            placement: opt.value,
                          })
                        }
                        className={`rounded px-1.5 py-1 text-[10px] font-medium transition-colors ${
                          dimensionFilter.placement === opt.value
                            ? "bg-neutral-700 text-white"
                            : "text-neutral-400 hover:text-neutral-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                    {t("dimensions.filterReviewHeading")}
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded border border-neutral-800 bg-neutral-900 p-0.5">
                    {(
                      [
                        {
                          value: "all" as DimensionReviewFilter,
                          label: t("dimensions.filterReviewAll"),
                        },
                        {
                          value: "flagged" as DimensionReviewFilter,
                          label: t("dimensions.filterReviewFlagged"),
                        },
                        {
                          value: "clean" as DimensionReviewFilter,
                          label: t("dimensions.filterReviewClean"),
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onDimensionFilterChange({
                            ...dimensionFilter,
                            review: opt.value,
                          })
                        }
                        className={`rounded px-1.5 py-1 text-[10px] font-medium transition-colors ${
                          dimensionFilter.review === opt.value
                            ? "bg-neutral-700 text-white"
                            : "text-neutral-400 hover:text-neutral-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </FloatingMenu>
          )}
        </div>
      )}

      {readOnly && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          <div className="flex min-w-0 items-center gap-1.5">
            <Lock className="h-3 w-3 shrink-0 text-amber-400" />
            <span className="truncate font-medium">
              {t("drawings.lockedReadOnly")}
            </span>
          </div>
          {onDuplicateToEdit && (
            <button
              type="button"
              onClick={onDuplicateToEdit}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-100 transition-colors hover:bg-amber-500/25"
            >
              <CopyPlus className="h-3 w-3" />
              <span>{t("drawings.duplicateToEdit")}</span>
            </button>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {hasProject && pageCount > 0 && (
          <SidebarPageNavRail
            initialPage={sidebarPageRef.current}
            pageCount={pageCount}
            globalCount={datumItems.length}
            annotationCountByPage={annotationCountByPage}
            setActivePageRef={railSetActivePageRef}
            onSelectGlobal={() => {
              sidebarPageRef.current = 0;
              suppressScrollSyncUntilRef.current = performance.now() + 650;
              const datumEl = pageSectionElsRef.current.get(0);
              if (datumEl) {
                scrollListToElement(datumEl, "start");
              } else {
                listScrollRef.current?.scrollTo({
                  top: 0,
                  behavior: "smooth",
                });
              }
            }}
            onSelectPage={(page) => {
              sidebarPageRef.current = page;
              suppressScrollSyncUntilRef.current = performance.now() + 650;
              const secEl = pageSectionElsRef.current.get(page);
              if (secEl) {
                scrollListToElement(secEl, "start");
              }
              onJumpToPage?.(page);
            }}
          />
        )}

        <div
          ref={listScrollRef}
          onWheel={() => {
            suppressScrollSyncUntilRef.current = 0;
          }}
          onScroll={handleListScroll}
          className="relative min-w-0 flex-1 overflow-y-auto overscroll-contain p-2"
        >
          {!hasProject ? (
            <div className="px-3 py-8 text-center text-xs text-neutral-500">
              {t("dimensions.emptyNoProject")}
            </div>
          ) : isFilterActive &&
            dimensions.length > 0 &&
            displayedDimensions.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-neutral-400">
              <p>{t("dimensions.filterEmptyTitle")}</p>
              {onDimensionFilterChange && (
                <button
                  type="button"
                  onClick={() =>
                    onDimensionFilterChange(DEFAULT_DIMENSION_FILTER)
                  }
                  className="mt-2 rounded border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-neutral-200 hover:bg-neutral-800"
                >
                  {t("dimensions.filterClear")}
                </button>
              )}
            </div>
          ) : (
            <div className={`space-y-3 ${dragState?.active ? "select-none" : ""}`}>
              {sections.map((section) => {
                const sectionItems = section.items;
                const activeDragInSection =
                  dragState?.active === true &&
                  dragState.sectionKey === section.key;
                const activeDragSourceIdx = activeDragInSection
                  ? sectionItems.findIndex(
                      (entry) => entry.dim.id === dragState.sourceId,
                    )
                  : -1;
                const prependGlobalSlot =
                  sectionItems.length > 0
                    ? sectionItems[0].globalIdx
                    : dimensions.length;

                const renderInsertDivider = (
                  globalSlot: number,
                  targetPage: number | null,
                ) => {
                  if (readOnly || dragState?.active) return null;
                  return (
                    <div className="group/insert relative flex h-2.5 items-center justify-center">
                      <div className="pointer-events-none h-px w-full bg-blue-500/70 opacity-0 transition-opacity group-hover/insert:opacity-100" />
                      <button
                        type="button"
                        onClick={() => onAddDimension(globalSlot, targetPage)}
                        title={
                          targetPage !== null
                            ? t("dimensions.insertAnnotationOnPageTitle", {
                                page: targetPage,
                              })
                            : t("dimensions.insertAnnotationHereTitle")
                        }
                        className="absolute z-10 inline-flex items-center gap-0.5 rounded-full border border-blue-500/60 bg-neutral-950 px-2 py-0.5 text-[10px] font-medium text-blue-300 opacity-0 shadow-md transition-opacity hover:bg-blue-600 hover:text-white group-hover/insert:opacity-100 focus:opacity-100"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        <span>{t("dimensions.add")}</span>
                      </button>
                    </div>
                  );
                };

                return (
                  <section
                    key={section.key}
                    ref={(el) => {
                      const railKey =
                        section.key === "datum" ? 0 : section.page;
                      if (railKey === null) return;
                      if (el) {
                        pageSectionElsRef.current.set(railKey, el);
                      } else {
                        pageSectionElsRef.current.delete(railKey);
                      }
                    }}
                    className="scroll-mt-2"
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 border-b border-neutral-800/90 px-1 py-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                          {section.title}
                        </span>
                        <span className="rounded-full bg-neutral-800/90 px-1.5 py-[1px] font-mono text-[10px] text-neutral-500">
                          {sectionItems.length}
                        </span>
                      </div>
                      {!readOnly && section.page !== null && (
                        <button
                          type="button"
                          onClick={() =>
                            onAddDimension(prependGlobalSlot, section.page)
                          }
                          title={t("dimensions.addAnnotationOnPageTitle", {
                            page: section.page,
                          })}
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100"
                        >
                          <Plus className="h-3 w-3" />
                          <span>{t("dimensions.add")}</span>
                        </button>
                      )}
                    </div>

                    {sectionItems.length === 0 ? (
                      <div className="rounded border border-dashed border-neutral-800/80 px-2.5 py-2 text-center text-[11px] text-neutral-600">
                        {t("dimensions.noAnnotationsInSection", {
                          section: section.title,
                        })}
                      </div>
                    ) : (
                      (() => {
                        const renderAnnotationItem = (
                          dim: Dimension,
                          globalIdx: number,
                          idx: number,
                          insideGroup = false,
                        ) => {
                          const isEditing = dim.id === editingDimensionId;
                          const isMultiSelected =
                            effectiveSelectedIds.length > 1 &&
                            multiSelectedSet.has(dim.id);
                          const isSelected =
                            dim.id === selectedDimensionId || isMultiSelected;
                          const isLinkedNoteToSelected =
                            !isSelected && linkedNoteIdSet.has(dim.id);
                          const isPlacing = dim.id === placingDimensionId;
                          const isDraggingThis =
                            activeDragInSection &&
                            dragState.sourceId === dim.id;
                          const showDropBefore =
                            !insideGroup &&
                            activeDragInSection &&
                            dragState.targetSlot === idx &&
                            activeDragSourceIdx !== idx &&
                            activeDragSourceIdx !== idx - 1;
                          const showDropAfterLast =
                            !insideGroup &&
                            activeDragInSection &&
                            idx === sectionItems.length - 1 &&
                            dragState.targetSlot === sectionItems.length &&
                            activeDragSourceIdx !== sectionItems.length - 1;

                          const setItemRef = (el: HTMLLIElement | null) => {
                            if (el) {
                              itemElsRef.current.set(dim.id, el);
                            } else {
                              itemElsRef.current.delete(dim.id);
                            }
                          };

                          if (isEditing) {
                            return (
                              <li
                                key={dim.id}
                                ref={setItemRef}
                                className="relative scroll-mt-2"
                              >
                                {!insideGroup &&
                                  renderInsertDivider(globalIdx, section.page)}
                                {showDropBefore && (
                                  <div className="pointer-events-none mb-1.5 h-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.8)]" />
                                )}
                                <InlineEditCard
                                  dimension={dim}
                                  allDimensions={dimensions}
                                  pointGroups={pointGroups}
                                  isPlacing={isPlacing}
                                  isCapturingPoint={
                                    dim.id === pointCaptureDimensionId
                                  }
                                  focusNameKey={focusNameKey}
                                  onUpdate={onUpdateDimension}
                                  onDone={onFinishEditing}
                                  onCancel={onCancelEditing}
                                  onDelete={onDeleteDimension}
                                  onStartPlacing={onStartPlacing}
                                  onClearMarker={onClearMarker}
                                  onAutoRecognize={onAutoRecognizeDimension}
                                />
                                {showDropAfterLast && (
                                  <div className="pointer-events-none mt-1.5 h-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.8)]" />
                                )}
                                {!insideGroup &&
                                  idx === sectionItems.length - 1 &&
                                  renderInsertDivider(
                                    globalIdx + 1,
                                    section.page,
                                  )}
                              </li>
                            );
                          }

                          const kind = getAnnotationKind(dim);
                          const tol = formatTolerance(
                            dim.upperTol,
                            dim.lowerTol,
                          );
                          const gdt =
                            kind === "gdt" ? normalizeGdtSpec(dim.gdt) : null;
                          const point =
                            kind === "point"
                              ? normalizePointSpec(dim.point)
                              : null;

                          const markerStatus = isPlacing ? (
                            <span className="text-blue-400">
                              {t("dimensions.statusMarking")}
                            </span>
                          ) : dim.marker ? (
                            <span className="inline-flex items-center gap-0.5 text-emerald-400">
                              <MapPin className="h-3 w-3" />
                              {formatMarkerLocation(dim.marker, pageGrids)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-amber-400/90">
                              <MapPinOff className="h-3 w-3" />
                              {t("dimensions.statusUnmarked")}
                            </span>
                          );

                          return (
                            <li
                              key={dim.id}
                              ref={setItemRef}
                              className="relative scroll-mt-2"
                            >
                              {!insideGroup &&
                                renderInsertDivider(globalIdx, section.page)}
                              {showDropBefore && (
                                <div className="pointer-events-none mb-1.5 h-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.8)]" />
                              )}
                              <div
                                role="button"
                                tabIndex={0}
                                onPointerDown={(e) => {
                                  if (
                                    e.button !== 0 ||
                                    sectionItems.length < 2
                                  ) {
                                    return;
                                  }
                                  if (readOnly || isFilterActive) return;
                                  if ((e.target as HTMLElement).closest("button"))
                                    return;
                                  setDragState({
                                    sourceId: dim.id,
                                    sectionKey: getAnnotationSectionKey(dim),
                                    pointerId: e.pointerId,
                                    startX: e.clientX,
                                    startY: e.clientY,
                                    active: false,
                                    targetSlot: idx,
                                  });
                                }}
                        onClick={(e) => handleCardClick(e, dim.id)}
                        onDoubleClick={() => {
                          if (!readOnly) onStartEditing(dim.id);
                        }}
                        onContextMenu={(e) => {
                          if (readOnly) return;
                          e.preventDefault();
                          e.stopPropagation();
                          const keepMulti =
                            effectiveSelectedIds.length > 1 &&
                            multiSelectedSet.has(dim.id);
                          const targetIds = keepMulti
                            ? effectiveSelectedIds
                            : [dim.id];
                          if (!keepMulti) {
                            anchorIdRef.current = dim.id;
                            commitSelection([dim.id], dim.id);
                          }
                          const menuW = 188;
                          const menuH = keepMulti ? 82 : 112;
                          const x = Math.min(
                            e.clientX,
                            window.innerWidth - menuW - 8,
                          );
                          const y = Math.min(
                            e.clientY,
                            window.innerHeight - menuH - 8,
                          );
                          setContextMenu({
                            dimensionId: dim.id,
                            selectedIds: targetIds,
                            x,
                            y,
                          });
                        }}
                        onKeyDown={(e) => {
                          if (
                            e.nativeEvent.isComposing ||
                            e.metaKey ||
                            e.ctrlKey ||
                            e.altKey
                          ) {
                            return;
                          }
                          if (e.key === " ") {
                            e.preventDefault();
                            anchorIdRef.current = dim.id;
                            commitSelection([dim.id], dim.id);
                          }
                        }}
                        className={`group flex items-start justify-between gap-1.5 border px-2 py-2 transition-colors select-none focus:outline-none ${
                          reviewResults?.[dim.id]
                            ? "rounded-t-md rounded-b-none"
                            : "rounded-md"
                        } ${
                          isDraggingThis
                            ? "cursor-grabbing border-blue-500/70 bg-neutral-800/70 opacity-45"
                            : dragState?.active
                              ? "cursor-grabbing border-neutral-800/80 bg-neutral-900/60 text-neutral-300"
                              : searchHighlightedId === dim.id
                                ? "cursor-pointer border-blue-400 bg-blue-950/50 text-neutral-100 ring-2 ring-blue-400/80"
                                : isMultiSelected
                                  ? "cursor-pointer border-blue-500/70 bg-blue-950/35 text-neutral-100"
                                  : isSelected
                                    ? "cursor-pointer border-neutral-500 bg-neutral-800/90 text-neutral-100"
                                    : isLinkedNoteToSelected
                                      ? "cursor-pointer border-blue-500/60 bg-blue-950/25 text-neutral-100"
                                      : "cursor-pointer border-neutral-800/80 bg-neutral-900/60 text-neutral-300 hover:border-neutral-700 hover:bg-neutral-800/60"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          title={t("dimensions.dragToReorderTitle")}
                          className="mt-0.5 shrink-0 cursor-grab text-neutral-600 opacity-50 transition-opacity group-hover:text-neutral-400 group-hover:opacity-100"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          {/* Title Row */}
                          <div className="flex items-center gap-1.5">
                            {kind === "datum" ? (
                              <>
                                <span
                                  title={t("dimensions.annotationKindTitle", {
                                    kind: getKindLabel("datum", t),
                                  })}
                                  className="shrink-0 rounded bg-amber-500/15 px-1.5 py-[1px] text-[10px] font-medium text-amber-300 ring-1 ring-amber-500/40"
                                >
                                  {t("dimensions.badgeDatum")}
                                </span>
                                <span className="inline-flex items-center justify-center rounded border border-amber-400/70 bg-neutral-950 px-1.5 py-0.5 font-mono text-xs font-bold leading-none text-amber-200">
                                  {dim.name.trim() || "—"}
                                </span>
                              </>
                            ) : kind === "note" ? (
                              <>
                                <span
                                  title={t("dimensions.annotationKindTitle", {
                                    kind: getKindLabel("note", t),
                                  })}
                                  className="shrink-0 rounded bg-sky-500/15 px-1.5 py-[1px] text-[10px] font-medium text-sky-300 ring-1 ring-sky-500/40"
                                >
                                  {t("dimensions.badgeNote")}
                                </span>
                                <span className="truncate font-mono text-xs font-semibold text-neutral-100">
                                  {dim.name.trim() || "—"}
                                </span>
                              </>
                            ) : kind === "point" ? (
                              <>
                                <span
                                  title={t("dimensions.annotationKindTitle", {
                                    kind: getKindLabel("point", t),
                                  })}
                                  className="shrink-0 rounded bg-purple-500/15 px-1.5 py-[1px] text-[10px] font-medium text-purple-300 ring-1 ring-purple-500/40"
                                >
                                  {t("dimensions.badgePoint")}
                                </span>
                                <span
                                  title={dim.name.trim() || undefined}
                                  className="truncate font-mono text-xs font-semibold text-neutral-100"
                                >
                                  {dim.name.trim() || "—"}
                                </span>
                              </>
                            ) : kind === "gdt" ? (
                              <>
                                <span
                                  title={t("dimensions.annotationKindTitle", {
                                    kind: getKindLabel("gdt", t),
                                  })}
                                  className="shrink-0 rounded bg-blue-500/15 px-1.5 py-[1px] text-[10px] font-medium text-blue-300 ring-1 ring-blue-500/40"
                                >
                                  GD&T
                                </span>
                                {dim.dimensionType?.trim() && (
                                  <span
                                    title={t("dimensions.dimensionTypeTitle")}
                                    className="shrink-0 rounded bg-neutral-800 px-1.5 py-[1px] font-mono text-[10px] font-medium text-neutral-200 ring-1 ring-neutral-700/80"
                                  >
                                    {dim.dimensionType.trim()}
                                  </span>
                                )}
                                <span className="truncate font-mono text-xs font-semibold text-neutral-100">
                                  {dim.name.trim() || "—"}
                                </span>
                              </>
                            ) : kind === "requirement" ? (
                              <>
                                <span
                                  title={t("dimensions.annotationKindTitle", {
                                    kind: getKindLabel("requirement", t),
                                  })}
                                  className="shrink-0 rounded bg-neutral-500/15 px-1.5 py-[1px] text-[10px] font-medium text-neutral-300 ring-1 ring-neutral-500/40"
                                >
                                  {t("dimensions.badgeRequirement")}
                                </span>
                                {dim.dimensionType?.trim() && (
                                  <span
                                    title={t("dimensions.dimensionTypeTitle")}
                                    className="shrink-0 rounded bg-neutral-800 px-1.5 py-[1px] font-mono text-[10px] font-medium text-neutral-200 ring-1 ring-neutral-700/80"
                                  >
                                    {dim.dimensionType.trim()}
                                  </span>
                                )}
                                <span className="truncate font-mono text-xs font-semibold text-neutral-100">
                                  {dim.name.trim() || "—"}
                                </span>
                              </>
                            ) : (
                              <>
                                <span
                                  title={t("dimensions.annotationKindTitle", {
                                    kind: getKindLabel("linear", t),
                                  })}
                                  className="shrink-0 rounded bg-emerald-500/10 px-1.5 py-[1px] text-[10px] font-medium text-emerald-300 ring-1 ring-emerald-500/35"
                                >
                                  {t("dimensions.badgeLinear")}
                                </span>
                                {dim.dimensionType?.trim() && (
                                  <span
                                    title={t("dimensions.dimensionTypeTitle")}
                                    className="shrink-0 rounded bg-neutral-800 px-1.5 py-[1px] font-mono text-[10px] font-medium text-neutral-200 ring-1 ring-neutral-700/80"
                                  >
                                    {dim.dimensionType.trim()}
                                  </span>
                                )}
                                <span className="truncate font-mono text-xs font-semibold text-neutral-100">
                                  {dim.name.trim() || "—"}
                                </span>
                              </>
                            )}
                          </div>

                          {/* Spec Row */}
                          {kind === "linear" && (
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-400">
                              {dim.nominal.trim() ? (
                                <span className="font-mono text-neutral-300">
                                  {dim.quantity > 1 ? `${dim.quantity}X ` : ""}
                                  {dim.nominal.trim()}
                                  {tol ? ` ${tol}` : ""}
                                  {dim.unit ? ` ${dim.unit}` : ""}
                                </span>
                              ) : (
                                <span className="italic text-neutral-500">
                                  {t("dimensions.noNominal")}
                                </span>
                              )}
                              {markerStatus}
                            </div>
                          )}

                          {kind === "gdt" && gdt && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                              {dim.quantity > 1 && (
                                <span className="font-mono text-xs font-semibold text-neutral-300">
                                  {dim.quantity}X
                                </span>
                              )}
                              <FeatureControlFrame gdt={gdt} />
                              {markerStatus}
                            </div>
                          )}

                          {kind === "datum" && (
                            <div className="mt-1 flex items-center gap-2 text-[11px]">
                              {markerStatus}
                            </div>
                          )}

                          {kind === "requirement" && (
                            <div className="mt-1 space-y-1 text-[11px]">
                              {dim.notes.trim() ? (
                                <div
                                  className={
                                    isSelected
                                      ? "whitespace-pre-wrap break-words leading-relaxed text-neutral-200"
                                      : "line-clamp-2 text-neutral-300"
                                  }
                                >
                                  {dim.notes.trim()}
                                </div>
                              ) : (
                                <div className="italic text-neutral-500">
                                  {t("dimensions.noRequirement")}
                                </div>
                              )}
                              <div className="flex items-center gap-2">
                                {(() => {
                                  const mode = dim.requirementInputMode ?? "numeric";
                                  const badgeLabel =
                                    mode === "boolean"
                                      ? t("measurement.requirementModeShortBoolean")
                                      : mode === "text"
                                        ? t("measurement.requirementModeShortText")
                                        : t("measurement.requirementModeShortNumeric");
                                  const badgeTone =
                                    mode === "boolean"
                                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                      : mode === "text"
                                        ? "border-border-control bg-surface-canvas text-ink-muted"
                                        : "border-blue-500/40 bg-blue-500/15 text-blue-300";
                                  return (
                                    <span
                                      className={`rounded border px-1 py-[1px] font-mono text-[9px] font-medium ${badgeTone}`}
                                    >
                                      {badgeLabel}
                                    </span>
                                  );
                                })()}
                                {dim.quantity > 1 && (
                                  <span className="font-mono font-semibold text-neutral-300">
                                    {dim.quantity}X
                                  </span>
                                )}
                                {markerStatus}
                              </div>
                            </div>
                          )}

                          {kind === "note" && (
                            <div className="mt-1 space-y-1 text-[11px]">
                              {dim.notes.trim() ? (
                                <div
                                  className={
                                    isSelected
                                      ? "whitespace-pre-wrap break-words leading-relaxed text-neutral-200"
                                      : "line-clamp-2 text-neutral-300"
                                  }
                                >
                                  {dim.notes.trim()}
                                </div>
                              ) : (
                                <div className="italic text-neutral-500">
                                  {t("dimensions.emptyNote")}
                                </div>
                              )}
                              <div className="flex items-center gap-2">
                                {markerStatus}
                              </div>
                            </div>
                          )}

                          {kind === "point" && point && (
                            <div className="mt-1 space-y-1 text-[11px] text-neutral-400">
                              <div className="flex flex-wrap items-center gap-x-2 font-mono text-neutral-300">
                                <span>X:{point.x.trim() || "—"}</span>
                                <span>Y:{point.y.trim() || "—"}</span>
                                <span>Z:{point.z.trim() || "—"}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {point.datums.some((d) => d.trim()) && (
                                  <span className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                                    {point.datums
                                      .filter((d) => d.trim())
                                      .join(" | ")}
                                  </span>
                                )}
                                {markerStatus}
                              </div>
                            </div>
                          )}

                          {/* Description Row (for Linear, GD&T, Datum, Point) */}
                          {kind !== "note" &&
                            kind !== "requirement" &&
                            dim.notes.trim() && (
                              <div
                                className={`mt-1 text-[11px] ${
                                  isSelected
                                    ? "whitespace-pre-wrap break-words leading-relaxed text-neutral-300"
                                    : "line-clamp-1 text-neutral-500"
                                }`}
                              >
                                {dim.notes.trim()}
                              </div>
                            )}

                          {/* Linked Points & Notes badges (for Linear, GD&T, and Requirement) */}
                          {(kind === "linear" ||
                            kind === "gdt" ||
                            kind === "requirement") &&
                            (() => {
                              const linkedPointTokens =
                                resolveLinkedPointDisplayTokens(
                                  dim.linkedPointIds ?? [],
                                  dimensionsById,
                                  pointGroups,
                                );
                              const linkedNts = (dim.linkedNoteIds ?? [])
                                .map((id) => dimensionsById.get(id))
                                .filter((d): d is Dimension => Boolean(d));
                              if (
                                linkedPointTokens.length === 0 &&
                                linkedNts.length === 0
                              ) {
                                return null;
                              }
                              return (
                                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                  {linkedPointTokens.map((token) => {
                                    if (token.kind === "group") {
                                      const memberNames = token.points
                                        .map((pt) =>
                                          formatScopedAnnotationLabel(
                                            pt,
                                            dimensions,
                                          ),
                                        )
                                        .join(", ");
                                      return (
                                        <span
                                          key={`grp-${token.group.id}`}
                                          title={t(
                                            "dimensions.pointGroupBadgeTitle",
                                            {
                                              name: token.group.name,
                                              count: token.points.length,
                                              members: memberNames,
                                            },
                                          )}
                                          className="max-w-full truncate rounded bg-purple-500/20 px-1.5 py-[1px] font-mono text-[10px] font-semibold text-purple-200 ring-1 ring-purple-400/50"
                                        >
                                          {token.group.name}
                                        </span>
                                      );
                                    }
                                    const pt = token.point;
                                    const ptLabel = formatScopedAnnotationLabel(
                                      pt,
                                      dimensions,
                                    );
                                    return (
                                      <span
                                        key={pt.id}
                                        title={
                                          pt.point
                                            ? t(
                                                "dimensions.pointBadgeCoordsTitle",
                                                {
                                                  label: ptLabel,
                                                  x: pt.point.x || "—",
                                                  y: pt.point.y || "—",
                                                  z: pt.point.z || "—",
                                                },
                                              )
                                            : t("dimensions.pointBadgeTitle", {
                                                label: ptLabel,
                                              })
                                        }
                                        className="max-w-full truncate rounded bg-purple-500/15 px-1.5 py-[1px] font-mono text-[10px] font-medium text-purple-300 ring-1 ring-purple-500/35"
                                      >
                                        {ptLabel}
                                      </span>
                                    );
                                  })}
                                  {linkedNts.map((nt) => {
                                    const ntLabel = formatScopedAnnotationLabel(
                                      nt,
                                      dimensions,
                                    );
                                      return (
                                        <span
                                          key={nt.id}
                                          title={
                                            nt.notes.trim()
                                              ? t(
                                                  "dimensions.noteBadgeWithTextTitle",
                                                  {
                                                    label: ntLabel,
                                                    text: nt.notes.trim(),
                                                  },
                                                )
                                              : t("dimensions.noteBadgeTitle", {
                                                  label: ntLabel,
                                                })
                                          }
                                          className="max-w-full truncate rounded bg-sky-500/15 px-1.5 py-[1px] font-mono text-[10px] font-medium text-sky-300 ring-1 ring-sky-500/35"
                                        >
                                          {ntLabel}
                                        </span>
                                      );
                                    })}
                                    {(() => {
                                      const mismatch =
                                        getLinkedPointCountMismatch(
                                          dim,
                                          new Set(
                                            (dim.linkedPointIds ?? []).filter(
                                              (id) => dimensionsById.has(id),
                                            ),
                                          ),
                                        );
                                      if (!mismatch) return null;
                                      return (
                                        <span
                                          title={
                                            mismatch.direction === "fewer"
                                              ? t(
                                                  "dimensions.linkedPointsFewerTitle",
                                                  {
                                                    linked:
                                                      mismatch.linkedCount,
                                                    expected:
                                                      mismatch.expectedQty,
                                                  },
                                                )
                                              : t(
                                                  "dimensions.linkedPointsExceedsTitle",
                                                  {
                                                    linked:
                                                      mismatch.linkedCount,
                                                    expected:
                                                      mismatch.expectedQty,
                                                  },
                                                )
                                          }
                                          className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-[1px] font-mono text-[10px] font-medium text-amber-300 ring-1 ring-amber-500/45"
                                        >
                                          <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                          {mismatch.linkedCount}/
                                          {mismatch.expectedQty}
                                        </span>
                                      );
                                    })()}
                                  </div>
                              );
                            })()}
                        </div>

                        {!readOnly && (
                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                            <button
                              type="button"
                              aria-label={t("dimensions.editAnnotationAria", {
                                name: dim.name || dim.id,
                              })}
                              title={t("dimensions.editAnnotationTitle")}
                              onClick={(e) => {
                                e.stopPropagation();
                                onStartEditing(dim.id);
                              }}
                              className="rounded p-1 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={t("dimensions.deleteAnnotationAria", {
                                name: dim.name || dim.id,
                              })}
                              title={t("dimensions.deleteAnnotationTitle")}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteDimension(dim.id);
                              }}
                              className="rounded p-1 text-neutral-400 hover:bg-rose-950 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      {(() => {
                        const reviewEntry = reviewResults?.[dim.id];
                        if (!reviewEntry) return null;
                        const bannerBorderClass = isDraggingThis
                          ? "border-blue-500/70 opacity-45"
                          : dragState?.active
                            ? "border-neutral-800/80"
                            : isMultiSelected
                              ? "border-blue-500/70"
                              : isSelected
                                ? "border-neutral-500"
                                : isLinkedNoteToSelected
                                  ? "border-blue-500/60"
                                  : "border-neutral-800/80";
                        if (reviewEntry.status === "manual") {
                          const manualNote = reviewEntry.diffs.join(" · ");
                          return (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`flex items-start justify-between gap-2 rounded-b-md border border-t-0 bg-blue-500/10 px-2.5 py-1 text-[11px] text-blue-200 transition-colors ${bannerBorderClass}`}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-1.5">
                                <MessageSquare className="mt-0.5 h-3 w-3 shrink-0 text-blue-400" />
                                <span
                                  title={manualNote}
                                  className={
                                    isSelected
                                      ? "whitespace-pre-wrap break-words text-[11px] leading-relaxed text-blue-100"
                                      : "truncate text-[11px] text-blue-100"
                                  }
                                >
                                  {manualNote}
                                </span>
                              </div>
                              <button
                                type="button"
                                aria-label={t("dimensions.removeManualReview")}
                                title={t("dimensions.removeManualReview")}
                                onClick={() => onAcceptReview?.(dim.id)}
                                className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-blue-200 transition-colors hover:bg-blue-500/25 hover:text-white"
                              >
                                <X className="h-3 w-3" />
                                {t("dimensions.close")}
                              </button>
                            </div>
                          );
                        }
                        if (reviewEntry.status === "flagged") {
                          const wasModified =
                            reviewEntry.flaggedSnapshot !== undefined &&
                            computeDimensionReviewSnapshot(dim) !==
                              reviewEntry.flaggedSnapshot;
                          const diffSummary = reviewEntry.diffs.join(" · ");
                          return (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`flex items-center justify-between gap-2 rounded-b-md border border-t-0 bg-rose-950/55 px-2.5 py-1 text-[11px] text-rose-200 transition-colors ${bannerBorderClass}`}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                <AlertTriangle className="h-3 w-3 shrink-0 text-rose-400" />
                                <span className="shrink-0 font-medium text-rose-200">
                                  {t("dimensions.reviewFlagged")}
                                </span>
                                {wasModified && (
                                  <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-[0.5px] text-[9px] font-medium text-emerald-300 ring-1 ring-emerald-500/40">
                                    {t("dimensions.reviewEdited")}
                                  </span>
                                )}
                                {diffSummary && (
                                  <span
                                    title={diffSummary}
                                    className="truncate font-mono text-[10px] text-rose-300/85"
                                  >
                                    {diffSummary}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                aria-label={t("dimensions.closeFlaggedIssue")}
                                title={
                                  wasModified
                                    ? t("dimensions.closeFlaggedIssue")
                                    : t(
                                        "dimensions.closeFlaggedIssueUnmodifiedTitle",
                                      )
                                }
                                onClick={() =>
                                  onDismissFlaggedReview?.(dim.id)
                                }
                                className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-rose-200 transition-colors hover:bg-rose-500/25 hover:text-white"
                              >
                                <X className="h-3 w-3" />
                                {t("dimensions.close")}
                              </button>
                            </div>
                          );
                        }

                        const isSuspicious =
                          reviewEntry.status === "suspicious";
                        const diffSummary = reviewEntry.diffs.join(" · ");
                        return (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className={`flex items-center justify-between gap-2 rounded-b-md border border-t-0 px-2.5 py-1 text-[11px] transition-colors ${bannerBorderClass} ${
                              isSuspicious
                                ? "bg-amber-500/10 text-amber-200"
                                : "bg-emerald-500/10 text-emerald-200"
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                              {isSuspicious ? (
                                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                              ) : (
                                <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                              )}
                              <span className="shrink-0 font-medium">
                                {isSuspicious
                                  ? t("dimensions.reviewSuspicious")
                                  : t("dimensions.reviewVerified")}
                              </span>
                              {diffSummary && (
                                <span
                                  title={diffSummary}
                                  className="truncate font-mono text-[10px] text-amber-200/85"
                                >
                                  {diffSummary}
                                </span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                aria-label={t("dimensions.confirmReviewOkAria")}
                                title={t("dimensions.confirmReviewOkTitle")}
                                onClick={() => onAcceptReview?.(dim.id)}
                                className="rounded p-0.5 text-emerald-300 transition-colors hover:bg-emerald-500/25 hover:text-emerald-100"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={t("dimensions.flagReviewAria")}
                                title={t("dimensions.flagReviewTitle")}
                                onClick={() => onFlagReview?.(dim.id)}
                                className="rounded p-0.5 text-rose-300 transition-colors hover:bg-rose-500/25 hover:text-rose-100"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                      {showDropAfterLast && (
                        <div className="pointer-events-none mt-1.5 h-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.8)]" />
                      )}
                      {!insideGroup &&
                        idx === sectionItems.length - 1 &&
                        renderInsertDivider(globalIdx + 1, section.page)}
                    </li>
                          );
                        };

                        type SectionRenderEntry =
                          | {
                              type: "item";
                              dim: Dimension;
                              globalIdx: number;
                              idx: number;
                            }
                          | {
                              type: "group";
                              group: PointGroup;
                              members: Array<{
                                dim: Dimension;
                                globalIdx: number;
                                idx: number;
                              }>;
                              firstGlobalIdx: number;
                              lastGlobalIdx: number;
                              isLastInSection: boolean;
                            };

                        const renderEntries: SectionRenderEntry[] = [];
                        const emittedGroupIds = new Set<string>();

                        sectionItems.forEach(({ dim, globalIdx }, idx) => {
                          const grp =
                            section.page !== null &&
                            getAnnotationKind(dim) === "point"
                              ? pointGroupByPointId.get(dim.id)
                              : undefined;
                          if (grp && grp.page === section.page) {
                            if (emittedGroupIds.has(grp.id)) return;
                            emittedGroupIds.add(grp.id);
                            const memberSet = new Set(grp.pointIds);
                            const members = sectionItems
                              .map((entry, mIdx) => ({ ...entry, idx: mIdx }))
                              .filter((entry) => memberSet.has(entry.dim.id));
                            if (members.length > 0) {
                              renderEntries.push({
                                type: "group",
                                group: grp,
                                members,
                                firstGlobalIdx: members[0].globalIdx,
                                lastGlobalIdx:
                                  members[members.length - 1].globalIdx,
                                isLastInSection: false,
                              });
                            }
                            return;
                          }
                          renderEntries.push({
                            type: "item",
                            dim,
                            globalIdx,
                            idx,
                          });
                        });

                        if (renderEntries.length > 0) {
                          const lastEntry =
                            renderEntries[renderEntries.length - 1];
                          if (lastEntry.type === "group") {
                            lastEntry.isLastInSection = true;
                          }
                        }

                        return (
                          <ul>
                            {renderEntries.map((entry) => {
                              if (entry.type === "item") {
                                return renderAnnotationItem(
                                  entry.dim,
                                  entry.globalIdx,
                                  entry.idx,
                                  false,
                                );
                              }

                              const { group, members } = entry;
                              const memberIds = members.map((m) => m.dim.id);
                              const allMembersSelected =
                                memberIds.length > 0 &&
                                memberIds.every((id) =>
                                  multiSelectedSet.has(id),
                                );
                              const anyMemberSelected =
                                memberIds.length > 0 &&
                                memberIds.some((id) =>
                                  multiSelectedSet.has(id),
                                );
                              const anyMemberEditing =
                                editingDimensionId !== null &&
                                memberIds.includes(editingDimensionId);
                              const isCollapsed =
                                Boolean(group.collapsed) && !anyMemberEditing;
                              const isRenaming = editingGroupId === group.id;

                              return (
                                <li
                                  key={`point-group-${group.id}`}
                                  ref={(el) => {
                                    if (el) {
                                      groupElsRef.current.set(group.id, el);
                                    } else {
                                      groupElsRef.current.delete(group.id);
                                    }
                                  }}
                                  className="relative scroll-mt-2"
                                >
                                  {renderInsertDivider(
                                    entry.firstGlobalIdx,
                                    section.page,
                                  )}
                                  <div
                                    className={`rounded-md border transition-colors ${
                                      allMembersSelected ||
                                      (isCollapsed && anyMemberSelected)
                                        ? "border-purple-400/80 bg-purple-950/35"
                                        : "border-purple-500/35 bg-purple-950/15"
                                    }`}
                                  >
                                    <div
                                      onClick={() => {
                                        if (isRenaming) return;
                                        if (memberIds.length > 0) {
                                          anchorIdRef.current = memberIds[0];
                                          commitSelection(
                                            memberIds,
                                            memberIds[0],
                                          );
                                        }
                                      }}
                                      className="group/grp flex cursor-pointer items-center justify-between gap-1.5 px-2 py-1.5 select-none"
                                    >
                                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                        <button
                                          type="button"
                                          aria-label={
                                            isCollapsed
                                              ? t(
                                                  "dimensions.expandPointGroupAria",
                                                  { name: group.name },
                                                )
                                              : t(
                                                  "dimensions.collapsePointGroupAria",
                                                  { name: group.name },
                                                )
                                          }
                                          title={
                                            isCollapsed
                                              ? t("dimensions.expandGroupTitle")
                                              : t(
                                                  "dimensions.collapseGroupTitle",
                                                )
                                          }
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onTogglePointGroupCollapsed?.(
                                              group.id,
                                            );
                                          }}
                                          className="shrink-0 rounded p-0.5 text-purple-300/80 hover:bg-purple-500/20 hover:text-purple-100"
                                        >
                                          {isCollapsed ? (
                                            <ChevronRight className="h-3.5 w-3.5" />
                                          ) : (
                                            <ChevronDown className="h-3.5 w-3.5" />
                                          )}
                                        </button>
                                        <span className="shrink-0 rounded bg-purple-500/20 px-1.5 py-[1px] text-[10px] font-medium text-purple-300 ring-1 ring-purple-500/40">
                                          {t("dimensions.badgePoints")}
                                        </span>
                                        {isRenaming ? (
                                          <input
                                            type="text"
                                            autoFocus
                                            value={editingGroupName}
                                            placeholder={t(
                                              "dimensions.autoRangeNamePlaceholder",
                                            )}
                                            onClick={(e) => e.stopPropagation()}
                                            onChange={(e) =>
                                              setEditingGroupName(
                                                e.target.value,
                                              )
                                            }
                                            onBlur={() =>
                                              commitGroupRename(group.id)
                                            }
                                            onKeyDown={(e) => {
                                              if (e.nativeEvent.isComposing)
                                                return;
                                              if (e.key === "Enter") {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                commitGroupRename(group.id);
                                              } else if (e.key === "Escape") {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                setEditingGroupId(null);
                                              }
                                            }}
                                            className="min-w-0 flex-1 rounded border border-purple-400/70 bg-neutral-950 px-1.5 py-0.5 font-mono text-xs text-purple-100 focus:outline-none"
                                          />
                                        ) : (
                                          <span
                                            title={t(
                                              "dimensions.pointGroupRenameHint",
                                              {
                                                name: group.name,
                                                count: memberIds.length,
                                              },
                                            )}
                                            onDoubleClick={(e) => {
                                              e.stopPropagation();
                                              setEditingGroupId(group.id);
                                              setEditingGroupName(group.name);
                                            }}
                                            className="truncate font-mono text-xs font-semibold text-purple-100"
                                          >
                                            {group.name}
                                          </span>
                                        )}
                                        <span className="shrink-0 rounded-full bg-purple-500/15 px-1.5 py-[1px] font-mono text-[10px] text-purple-300/90">
                                          {memberIds.length}
                                        </span>
                                      </div>

                                      {!isRenaming && (
                                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/grp:opacity-100 focus-within:opacity-100">
                                          {onResumePointEntryForGroup && (
                                            <button
                                              type="button"
                                              aria-label={t(
                                                "dimensions.continueAddingPointsAria",
                                                { name: group.name },
                                              )}
                                              title={t(
                                                "dimensions.continueAddingPointsTitle",
                                              )}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                onResumePointEntryForGroup(
                                                  group.id,
                                                );
                                              }}
                                              className="rounded p-1 text-purple-300/80 hover:bg-purple-500/25 hover:text-purple-100"
                                            >
                                              <LocateFixed className="h-3 w-3" />
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            aria-label={t(
                                              "dimensions.renamePointGroupAria",
                                              { name: group.name },
                                            )}
                                            title={t(
                                              "dimensions.renamePointGroupTitle",
                                            )}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setEditingGroupId(group.id);
                                              setEditingGroupName(group.name);
                                            }}
                                            className="rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
                                          >
                                            <Pencil className="h-3 w-3" />
                                          </button>
                                          <button
                                            type="button"
                                            aria-label={t(
                                              "dimensions.ungroupAria",
                                              { name: group.name },
                                            )}
                                            title={t("dimensions.ungroupTitle")}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onDeletePointGroup?.(group.id);
                                            }}
                                            className="rounded p-1 text-neutral-400 hover:bg-rose-950/70 hover:text-rose-300"
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                        </div>
                                      )}
                                    </div>

                                    {!isCollapsed && (
                                      <ul className="space-y-1 border-t border-purple-500/20 p-1.5">
                                        {members.map((m) =>
                                          renderAnnotationItem(
                                            m.dim,
                                            m.globalIdx,
                                            m.idx,
                                            true,
                                          ),
                                        )}
                                      </ul>
                                    )}
                                  </div>
                                  {entry.isLastInSection &&
                                    renderInsertDivider(
                                      entry.lastGlobalIdx + 1,
                                      section.page,
                                    )}
                                </li>
                              );
                            })}
                          </ul>
                        );
                      })()
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {contextMenu && (() => {
        const selectedDims = contextMenu.selectedIds
          .map((id) => dimensionsById.get(id))
          .filter((d): d is Dimension => Boolean(d));
        const firstPointPage =
          selectedDims.length >= 1 ? getAnnotationPage(selectedDims[0]) : null;
        const allSamePagePoints =
          selectedDims.length >= 1 &&
          firstPointPage !== null &&
          selectedDims.every(
            (d) =>
              getAnnotationKind(d) === "point" &&
              getAnnotationPage(d) === firstPointPage,
          );
        const canCreatePointGroup =
          Boolean(onCreatePointGroup) &&
          allSamePagePoints &&
          selectedDims.length >= 2;
        const anyInGroup =
          allSamePagePoints &&
          selectedDims.some((d) => pointGroupByPointId.has(d.id));
        const targetGroupsOnPage =
          allSamePagePoints && onAddPointsToGroup && firstPointPage !== null
            ? pointGroups.filter(
                (g) =>
                  g.page === firstPointPage &&
                  !selectedDims.every((d) => g.pointIds.includes(d.id)),
              )
            : [];

        return (
        <FloatingMenu
          x={contextMenu.x}
          y={contextMenu.y}
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          className="w-52 rounded-md border border-neutral-700 bg-neutral-900 py-1 text-xs shadow-2xl"
        >
          {contextMenu.selectedIds.length > 1 ? (
            <>
              {canCreatePointGroup && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const ids = contextMenu.selectedIds;
                    setContextMenu(null);
                    onCreatePointGroup?.(ids);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-purple-200 hover:bg-purple-950/60 hover:text-purple-100"
                >
                  <FolderPlus className="h-3.5 w-3.5 text-purple-300" />
                  {t("dimensions.createPointGroupCount", {
                    count: contextMenu.selectedIds.length,
                  })}
                </button>
              )}
              {anyInGroup && onRemovePointsFromGroups && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const ids = contextMenu.selectedIds;
                    setContextMenu(null);
                    onRemovePointsFromGroups(ids);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white"
                >
                  <FolderMinus className="h-3.5 w-3.5 text-purple-300" />
                  {t("dimensions.removeFromGroupCount", {
                    count: contextMenu.selectedIds.length,
                  })}
                </button>
              )}
              {targetGroupsOnPage.length > 0 && onAddPointsToGroup && (
                <>
                  <div className="my-1 border-t border-neutral-800" />
                  <div className="px-3 py-1 text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                    {t("dimensions.addToGroup")}
                  </div>
                  {targetGroupsOnPage.map((grp) => (
                    <button
                      key={grp.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const ids = contextMenu.selectedIds;
                        setContextMenu(null);
                        onAddPointsToGroup(grp.id, ids);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-mono text-[11px] text-purple-200 hover:bg-purple-950/60 hover:text-purple-100"
                    >
                      <FolderPlus className="h-3 w-3 shrink-0 text-purple-400" />
                      <span className="truncate">{grp.name}</span>
                    </button>
                  ))}
                  <div className="my-1 border-t border-neutral-800" />
                </>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const ids = contextMenu.selectedIds;
                  setContextMenu(null);
                  setMultiSelectedIds([]);
                  onDuplicateDimensions(ids);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white"
              >
                <Copy className="h-3.5 w-3.5 text-neutral-400" />
                {t("dimensions.duplicateCount", {
                  count: contextMenu.selectedIds.length,
                })}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = contextMenu.dimensionId;
                  setContextMenu(null);
                  onDuplicateDimension(id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white"
              >
                <Copy className="h-3.5 w-3.5 text-neutral-400" />
                {t("dimensions.duplicate")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = contextMenu.dimensionId;
                  setContextMenu(null);
                  onStartEditing(id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-neutral-200 hover:bg-neutral-800 hover:text-white"
              >
                <Pencil className="h-3.5 w-3.5 text-neutral-400" />
                {t("dimensions.edit")}
              </button>
              {anyInGroup && onRemovePointsFromGroups && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const id = contextMenu.dimensionId;
                    setContextMenu(null);
                    onRemovePointsFromGroups([id]);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-purple-200 hover:bg-purple-950/60 hover:text-purple-100"
                >
                  <FolderMinus className="h-3.5 w-3.5 text-purple-300" />
                  {t("dimensions.removeFromGroup")}
                </button>
              )}
              {targetGroupsOnPage.length > 0 && onAddPointsToGroup && (
                <>
                  <div className="my-1 border-t border-neutral-800" />
                  <div className="px-3 py-1 text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                    {t("dimensions.addToGroup")}
                  </div>
                  {targetGroupsOnPage.map((grp) => (
                    <button
                      key={grp.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const id = contextMenu.dimensionId;
                        setContextMenu(null);
                        onAddPointsToGroup(grp.id, [id]);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-mono text-[11px] text-purple-200 hover:bg-purple-950/60 hover:text-purple-100"
                    >
                      <FolderPlus className="h-3 w-3 shrink-0 text-purple-400" />
                      <span className="truncate">{grp.name}</span>
                    </button>
                  ))}
                </>
              )}
              <div className="my-1 border-t border-neutral-800" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = contextMenu.dimensionId;
                  setContextMenu(null);
                  onDeleteDimension(id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-300 hover:bg-rose-950/70 hover:text-rose-200"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("dimensions.delete")}
              </button>
            </>
          )}
        </FloatingMenu>
        );
      })()}

      {isSearchOpen && searchQuery.trim().length > 0 && searchAnchorRect && (
        <FloatingMenu
          x={searchAnchorRect.left}
          y={searchAnchorRect.top + 4}
          maxHeight={Math.min(
            320,
            Math.max(120, window.innerHeight - (searchAnchorRect.top + 4) - 12),
          )}
          data-dimension-search-menu="true"
          role="listbox"
          className="w-[336px] max-w-[calc(100vw-16px)] rounded-lg border border-border-control bg-surface-chrome p-1 shadow-2xl"
        >
          {searchResult.dimensions.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-ink-subtle">
              {t("dimensions.searchNoResults")}
            </div>
          ) : (
            <div className="space-y-0.5">
              {searchResult.dimensions.map((dim, idx) => {
                const kind = getAnnotationKind(dim);
                const isActiveRow = idx === searchActiveIndex;
                const locationText = dim.marker
                  ? formatMarkerLocation(dim.marker, pageGrids)
                  : kind === "datum"
                    ? t("dimensions.badgeDatum")
                    : "—";

                let badgeLabel = t("dimensions.badgeLinear");
                let badgeClass =
                  "bg-emerald-500/10 text-emerald-300 ring-emerald-500/35";
                if (kind === "gdt") {
                  badgeLabel = "GD&T";
                  badgeClass = "bg-cyan-500/15 text-cyan-300 ring-cyan-500/40";
                } else if (kind === "point") {
                  badgeLabel = t("dimensions.badgePoint");
                  badgeClass =
                    "bg-purple-500/15 text-purple-300 ring-purple-500/40";
                } else if (kind === "note") {
                  badgeLabel = t("dimensions.badgeNote");
                  badgeClass = "bg-sky-500/15 text-sky-300 ring-sky-500/40";
                } else if (kind === "datum") {
                  badgeLabel = t("dimensions.badgeDatum");
                  badgeClass =
                    "bg-amber-500/15 text-amber-300 ring-amber-500/40";
                } else if (kind === "requirement") {
                  badgeLabel = t("dimensions.badgeRequirement");
                  badgeClass =
                    "bg-neutral-500/15 text-neutral-300 ring-neutral-500/40";
                }

                let summaryText = "";
                if (kind === "linear") {
                  const tolText = formatTolerance(dim.upperTol, dim.lowerTol);
                  const nom = dim.nominal.trim();
                  if (nom) {
                    summaryText = `${nom}${tolText ? ` ${tolText}` : ""}${dim.unit ? ` ${dim.unit}` : ""}`;
                  }
                } else if (kind === "gdt" && dim.gdt) {
                  const glyph = getGdtSymbolGlyph(dim.gdt.symbol);
                  const tolVal = dim.gdt.tolerance.trim() || "0.00";
                  summaryText = `${glyph} ${dim.gdt.diameterZone ? "⌀" : ""}${tolVal}`;
                } else if (kind === "point" && dim.point) {
                  const grp = pointGroupByPointId.get(dim.id);
                  const coords = [dim.point.x, dim.point.y, dim.point.z]
                    .map((v) => v.trim() || "—")
                    .join(", ");
                  summaryText = grp ? `${grp.name} · (${coords})` : `(${coords})`;
                }
                if (!summaryText && dim.notes.trim()) {
                  summaryText = dim.notes.trim();
                } else if (
                  summaryText &&
                  dim.notes.trim() &&
                  kind === "linear"
                ) {
                  summaryText = `${summaryText} · ${dim.notes.trim()}`;
                }

                return (
                  <button
                    key={dim.id}
                    type="button"
                    role="option"
                    aria-selected={isActiveRow}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setSearchActiveIndex(idx)}
                    onClick={() => handleSelectSearchResult(dim)}
                    className={`flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left transition-colors ${
                      isActiveRow
                        ? "bg-surface-raised text-ink-primary"
                        : "text-ink-secondary hover:bg-surface-raised/70"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`shrink-0 rounded px-1.5 py-[1px] text-[10px] font-medium ring-1 ${badgeClass}`}
                        >
                          {badgeLabel}
                        </span>
                        {dim.dimensionType?.trim() && (
                          <span className="shrink-0 rounded bg-surface-raised px-1 py-[1px] font-mono text-[10px] text-ink-secondary ring-1 ring-border-control">
                            {dim.dimensionType.trim()}
                          </span>
                        )}
                        <span className="truncate font-mono text-xs font-semibold text-ink-primary">
                          {dim.name.trim() || "—"}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                        {locationText}
                      </span>
                    </div>
                    {summaryText && (
                      <div className="truncate font-mono text-[11px] text-ink-muted">
                        {summaryText}
                      </div>
                    )}
                  </button>
                );
              })}
              {searchResult.totalCount > searchResult.dimensions.length && (
                <div className="border-t border-border-subtle px-2 py-1 text-center font-mono text-[10px] text-ink-subtle">
                  {t("dimensions.searchMoreResults", {
                    shown: searchResult.dimensions.length,
                    total: searchResult.totalCount,
                  })}
                </div>
              )}
            </div>
          )}
        </FloatingMenu>
      )}
    </div>
  );
});
