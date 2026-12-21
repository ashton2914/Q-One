import type {
  AnnotationKind,
  Annotset,
  Dimension,
  DrawingEntry,
  GdtSymbol,
  MeasurementAttributeColumn,
  MeasurementDataset,
  MeasurementRequirementInputMode,
  MeasurementSampleRow,
  MeasurementType,
  Part,
  PointGroup,
} from "../types/project";
import {
  getAnnotationKind,
  getGdtSymbolGlyph,
  getMaterialConditionGlyph,
} from "./annotations";
import {
  compareAnnotationId,
  formatTolerance,
  getAnnotationPage,
} from "./dimensions";
import { evaluateFormulaInput } from "./mathEval";
import { resolveLinkedPointDisplayTokens } from "./pointGroups";
import { diffDimensionPair, normId } from "./annotsetCompare";
import { resolveLatestAnnotsetId } from "./annotsets";
import { resolveLatestDrawingId } from "./partTree";
import type { CellEdit } from "./annotationTable";

export type MeasurableAnnotationKind =
  | "linear"
  | "gdt"
  | "requirement"
  | "point";

export const MEASURABLE_ANNOTATION_KINDS: readonly MeasurableAnnotationKind[] = [
  "linear",
  "gdt",
  "requirement",
  "point",
] as const;

export type MeasurementColumnTab = "dimensions" | "supplemental";

export type MeasurementViewTab = "scope" | MeasurementColumnTab | "summary";

export const MEASUREMENT_VIEW_TABS: readonly MeasurementViewTab[] = [
  "scope",
  "dimensions",
  "supplemental",
  "summary",
] as const;

const NON_CPK_VIEW_TABS: readonly MeasurementViewTab[] = [
  "scope",
  "dimensions",
  "supplemental",
] as const;

export function getMeasurementViewTabs(
  datasetType: MeasurementType,
): readonly MeasurementViewTab[] {
  return datasetType === "cpk" ? MEASUREMENT_VIEW_TABS : NON_CPK_VIEW_TABS;
}

export function normalizeMeasurementViewTab(
  raw: string | undefined,
): MeasurementViewTab {
  if (raw === "scope") {
    return "scope";
  }
  if (raw === "summary") {
    return "summary";
  }
  if (raw === "supplemental" || raw === "point") {
    return "supplemental";
  }
  return "dimensions";
}

export const MEASUREMENT_TYPES: readonly MeasurementType[] = [
  "fai",
  "cpk",
  "general",
] as const;

export interface MeasurementColumnSpec {
  /** Stable key used in MeasurementSampleRow.values */
  key: string;
  dimensionId: string;
  kind: MeasurableAnnotationKind;
  /** Primary column identifier (e.g. "101", "101-1", "P1") */
  headerId: string;
  /** Secondary instance tag (e.g. "1/4", "F1", "X") */
  instanceLabel: string;
  /** Dimension type badge / label (e.g. "CTQ", "SPC") */
  dimensionType: string;
  /** Primary spec display (Nominal, GD&T FCF summary, Requirement text, or Point target) */
  specPrimary: string;
  /** Secondary spec display (Tolerance range, GD&T datums, or Point datums) */
  specSecondary: string;
  unit: string;
  isNumeric: boolean;
  /** Input mode for requirement columns ("text" | "numeric" | "boolean") */
  inputMode?: MeasurementRequirementInputMode;
  /** Resolved linked point dimension IDs belonging to this specific column */
  linkedPointIds?: string[];
  dimension: Dimension;
}

export interface LockedAnnotsetOption {
  drawingId: string;
  drawingLabel: string;
  annotsetId: string;
  annotsetName: string;
  lockedAt?: string;
  dimensionCount: number;
  isLatestDrawing?: boolean;
  isSelectedAnnotset?: boolean;
}

function makeFreshId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function isMeasurableKind(
  kind: AnnotationKind,
): kind is MeasurableAnnotationKind {
  return (
    kind === "linear" ||
    kind === "gdt" ||
    kind === "requirement" ||
    kind === "point"
  );
}

function formatGdtSummary(dim: Dimension): {
  primary: string;
  secondary: string;
} {
  const gdt = dim.gdt;
  if (!gdt) {
    return { primary: "—", secondary: "" };
  }
  const sym = getGdtSymbolGlyph(gdt.symbol);
  const dia = gdt.diameterZone ? "Ø" : "";
  const tol = gdt.tolerance.trim() || "—";
  const mc = getMaterialConditionGlyph(gdt.materialCondition);
  const primary = `${sym} ${dia}${tol}${mc}`.trim();
  const datums = gdt.datums
    .filter((d) => d.datum.trim().length > 0)
    .map((d) => `${d.datum.trim()}${getMaterialConditionGlyph(d.materialCondition)}`)
    .join(" | ");
  return { primary, secondary: datums };
}

const FORM_OR_PROFILE_GDT_SYMBOLS = new Set<GdtSymbol>([
  "straightness",
  "flatness",
  "circularity",
  "cylindricity",
  "profile_line",
  "profile_surface",
]);

function isFormOrProfileGdt(dim: Dimension): boolean {
  const symbol = dim.gdt?.symbol;
  return symbol !== undefined && FORM_OR_PROFILE_GDT_SYMBOLS.has(symbol);
}

interface ResolvedPointSlot {
  label: string;
  pointIds: string[];
}

function collectLinkedSetSlots(
  dim: Dimension,
  dimensionsById: ReadonlyMap<string, Dimension>,
  pointGroups: readonly PointGroup[],
): { slots: ResolvedPointSlot[]; groupedPointIds: Set<string> } {
  const linkedSets = (dim.linkedPointSets ?? []).filter(
    (s) => s.pointIds.length > 0,
  );
  const groupedPointIds = new Set<string>();
  const slots: ResolvedPointSlot[] = [];

  for (const set of linkedSets) {
    for (const pid of set.pointIds) groupedPointIds.add(pid);
    if (set.name?.trim()) {
      slots.push({ label: set.name.trim(), pointIds: [...set.pointIds] });
    } else {
      const setTokens = resolveLinkedPointDisplayTokens(
        set.pointIds,
        dimensionsById,
        pointGroups,
      );
      const tokenText = setTokens
        .map((t) => (t.kind === "group" ? t.group.name : t.point.name))
        .join(",");
      if (tokenText) {
        slots.push({ label: tokenText, pointIds: [...set.pointIds] });
      }
    }
  }

  return { slots, groupedPointIds };
}

function expandAllLinkedPointIds(
  dim: Dimension,
  dimensionsById: ReadonlyMap<string, Dimension>,
  pointGroupsById: ReadonlyMap<string, PointGroup>,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const pushPoint = (id: string) => {
    if (seen.has(id)) return;
    if (!dimensionsById.has(id)) return;
    seen.add(id);
    result.push(id);
  };

  for (const set of dim.linkedPointSets ?? []) {
    for (const pid of set.pointIds) pushPoint(pid);
  }
  for (const id of dim.linkedPointIds ?? []) {
    if (dimensionsById.has(id)) {
      pushPoint(id);
      continue;
    }
    const grp = pointGroupsById.get(id);
    if (grp) {
      for (const memberId of grp.pointIds) pushPoint(memberId);
    }
  }
  return result;
}

function resolveLinearLinkedSlots(
  dim: Dimension,
  dimensionsById: ReadonlyMap<string, Dimension>,
  pointGroups: readonly PointGroup[],
  pointGroupsById: ReadonlyMap<string, PointGroup>,
): ResolvedPointSlot[] {
  const { slots, groupedPointIds } = collectLinkedSetSlots(
    dim,
    dimensionsById,
    pointGroups,
  );

  const ungroupedIds = (dim.linkedPointIds ?? []).filter(
    (pid) => !groupedPointIds.has(pid),
  );
  const seenPointIds = new Set<string>(groupedPointIds);

  for (const id of ungroupedIds) {
    if (seenPointIds.has(id)) continue;
    const pt = dimensionsById.get(id);
    if (pt) {
      seenPointIds.add(id);
      slots.push({
        label: pt.name.trim() || `#${pt.balloonNumber}`,
        pointIds: [id],
      });
      continue;
    }
    const grp = pointGroupsById.get(id);
    if (grp) {
      for (const memberId of grp.pointIds) {
        if (seenPointIds.has(memberId)) continue;
        const member = dimensionsById.get(memberId);
        if (!member) continue;
        seenPointIds.add(memberId);
        slots.push({
          label: member.name.trim() || `#${member.balloonNumber}`,
          pointIds: [memberId],
        });
      }
    }
  }

  return slots;
}

function resolveInstanceSlots(
  dim: Dimension,
  dimensionsById: ReadonlyMap<string, Dimension>,
  pointGroups: readonly PointGroup[],
): ResolvedPointSlot[] {
  const qty = Math.max(1, Math.floor(dim.quantity || 1));
  if (qty <= 1) return [];

  const { slots, groupedPointIds } = collectLinkedSetSlots(
    dim,
    dimensionsById,
    pointGroups,
  );

  const ungroupedIds = (dim.linkedPointIds ?? []).filter(
    (pid) => !groupedPointIds.has(pid),
  );
  if (ungroupedIds.length > 0) {
    const tokens = resolveLinkedPointDisplayTokens(
      ungroupedIds,
      dimensionsById,
      pointGroups,
    );
    for (const t of tokens) {
      if (t.kind === "group") {
        slots.push({
          label: t.group.name,
          pointIds: t.points.map((p) => p.id),
        });
      } else {
        slots.push({
          label: t.point.name,
          pointIds: [t.point.id],
        });
      }
    }
  }

  return slots.length === qty ? slots : [];
}

const BOOLEAN_PASS_TOKENS = new Set([
  "true",
  "1",
  "yes",
  "y",
  "pass",
  "ok",
  "✓",
  "✔",
  "合格",
  "是",
]);

const BOOLEAN_FAIL_TOKENS = new Set([
  "false",
  "0",
  "no",
  "n",
  "fail",
  "ng",
  "✗",
  "✘",
  "不合格",
  "否",
]);

export function normalizeBooleanMeasurementValue(
  raw: string,
): "PASS" | "FAIL" | "" | null {
  const trimmed = raw.trim();
  if (trimmed === "") return "";
  const lower = trimmed.toLowerCase();
  if (BOOLEAN_PASS_TOKENS.has(lower)) return "PASS";
  if (BOOLEAN_FAIL_TOKENS.has(lower)) return "FAIL";
  return null;
}

export function setMeasurementRequirementColumnMode(
  dataset: MeasurementDataset,
  dimensionId: string,
  mode: MeasurementRequirementInputMode,
  timestamp?: string,
): MeasurementDataset {
  const currentModes = dataset.requirementColumnModes ?? {};
  const current = currentModes[dimensionId] ?? "numeric";
  if (current === mode) return dataset;
  const nextModes: Record<string, MeasurementRequirementInputMode> = {
    ...currentModes,
  };
  if (mode === "numeric") {
    delete nextModes[dimensionId];
  } else {
    nextModes[dimensionId] = mode;
  }
  return {
    ...dataset,
    updatedAt: timestamp ?? new Date().toISOString(),
    requirementColumnModes:
      Object.keys(nextModes).length > 0 ? nextModes : undefined,
  };
}

function buildPointGdtParentLinks(
  dimensions: readonly Dimension[],
  pointGroupsById: ReadonlyMap<string, PointGroup>,
): {
  pointGdtParents: Map<string, Dimension[]>;
  positionGdtIdsWithPoints: Set<string>;
} {
  const pointGdtParents = new Map<string, Dimension[]>();
  const existingPointIds = new Set(
    dimensions
      .filter((d) => getAnnotationKind(d) === "point")
      .map((d) => d.id),
  );
  const positionGdtIdsWithPoints = new Set<string>();

  for (const dim of dimensions) {
    if (getAnnotationKind(dim) !== "gdt") {
      continue;
    }
    const referencedPointIds = new Set<string>();
    for (const id of dim.linkedPointIds ?? []) {
      const grp = pointGroupsById.get(id);
      if (grp) {
        for (const memberId of grp.pointIds) {
          if (existingPointIds.has(memberId)) referencedPointIds.add(memberId);
        }
      } else if (existingPointIds.has(id)) {
        referencedPointIds.add(id);
      }
    }
    for (const set of dim.linkedPointSets ?? []) {
      for (const pid of set.pointIds) {
        if (existingPointIds.has(pid)) referencedPointIds.add(pid);
      }
    }
    if (dim.gdt?.symbol === "position" && referencedPointIds.size > 0) {
      positionGdtIdsWithPoints.add(dim.id);
    }
    for (const pid of referencedPointIds) {
      let list = pointGdtParents.get(pid);
      if (!list) {
        list = [];
        pointGdtParents.set(pid, list);
      }
      list.push(dim);
    }
  }
  return { pointGdtParents, positionGdtIdsWithPoints };
}

function appendPositionAxisColumns(params: {
  keyPrefix: string;
  dimension: Dimension;
  headerId: string;
  dimensionTypeOverride?: string;
  specPrimaryByAxis: { x: string; y: string; z: string };
  specSecondary: string;
  cols: MeasurementColumnSpec[];
}): void {
  const {
    keyPrefix,
    dimension,
    headerId,
    dimensionTypeOverride,
    specPrimaryByAxis,
    specSecondary,
    cols,
  } = params;
  const dimType =
    dimensionTypeOverride !== undefined
      ? dimensionTypeOverride
      : (dimension.dimensionType ?? "").trim();
  const axes: ReadonlyArray<{ axis: "x" | "y" | "z"; label: "X" | "Y" | "Z" }> = [
    { axis: "x", label: "X" },
    { axis: "y", label: "Y" },
    { axis: "z", label: "Z" },
  ];
  for (const { axis, label } of axes) {
    cols.push({
      key: `${keyPrefix}:${axis}`,
      dimensionId: dimension.id,
      kind: "point",
      headerId,
      instanceLabel: label,
      dimensionType: dimType,
      specPrimary: specPrimaryByAxis[axis] || "—",
      specSecondary,
      unit: dimension.unit,
      isNumeric: true,
      dimension,
    });
  }
}

function appendSupplementalColumns(
  dim: Dimension,
  kind: MeasurableAnnotationKind,
  pointGdtParents: ReadonlyMap<string, Dimension[]>,
  positionGdtIdsWithPoints: ReadonlySet<string>,
  cols: MeasurementColumnSpec[],
): void {
  const baseId = dim.name.trim() || `#${dim.balloonNumber}`;
  const dimType = (dim.dimensionType ?? "").trim();

  if (kind === "point") {
    const gdtParents = pointGdtParents.get(dim.id) ?? [];
    if (gdtParents.length === 0) {
      return;
    }

    const pt = dim.point;
    const xVal = (pt?.x ?? "").trim();
    const yVal = (pt?.y ?? "").trim();
    const zVal = (pt?.z ?? "").trim();
    const datumStr = (pt?.datums ?? [])
      .map((d) => d.trim())
      .filter(Boolean)
      .join(" | ");
    const parentRefs = Array.from(
      new Set(
        gdtParents.map(
          (parent) => parent.name.trim() || `#${parent.balloonNumber}`,
        ),
      ),
    ).join(", ");
    const parentDimType =
      gdtParents.map((p) => (p.dimensionType ?? "").trim()).find(Boolean) ?? "";
    const resolvedDimType = dimType || parentDimType;
    const resolvedHeaderId = parentRefs ? `${parentRefs}: ${baseId}` : baseId;
    const specSecondary = datumStr;

    const hasPositionParent = gdtParents.some(
      (parent) => parent.gdt?.symbol === "position",
    );
    if (hasPositionParent) {
      appendPositionAxisColumns({
        keyPrefix: dim.id,
        dimension: dim,
        headerId: resolvedHeaderId,
        dimensionTypeOverride: resolvedDimType,
        specPrimaryByAxis: { x: xVal, y: yVal, z: zVal },
        specSecondary,
        cols,
      });
      return;
    }

    const coordParts = [
      xVal ? `X:${xVal}` : "",
      yVal ? `Y:${yVal}` : "",
      zVal ? `Z:${zVal}` : "",
    ].filter(Boolean);
    const compactCoords = coordParts.length > 0 ? coordParts.join(" ") : "—";

    cols.push({
      key: dim.id,
      dimensionId: dim.id,
      kind: "point",
      headerId: resolvedHeaderId,
      instanceLabel: "",
      dimensionType: resolvedDimType,
      specPrimary: compactCoords,
      specSecondary,
      unit: dim.unit,
      isNumeric: true,
      dimension: dim,
    });
    return;
  }

  if (
    kind === "gdt" &&
    dim.gdt?.symbol === "position" &&
    !positionGdtIdsWithPoints.has(dim.id)
  ) {
    const qty = Math.max(1, Math.floor(dim.quantity || 1));
    const gdtSummary = formatGdtSummary(dim);
    for (let i = 1; i <= qty; i += 1) {
      const keyPrefix = qty <= 1 ? dim.id : `${dim.id}#${i}`;
      const headerId = qty <= 1 ? baseId : `${baseId}-${i}`;
      appendPositionAxisColumns({
        keyPrefix,
        dimension: dim,
        headerId,
        specPrimaryByAxis: {
          x: gdtSummary.primary,
          y: gdtSummary.primary,
          z: gdtSummary.primary,
        },
        specSecondary: gdtSummary.secondary,
        cols,
      });
    }
  }
}

function appendDimensionMeasurementColumns(
  dim: Dimension,
  kind: Exclude<MeasurableAnnotationKind, "point">,
  dimensionsById: ReadonlyMap<string, Dimension>,
  pointGroups: readonly PointGroup[],
  pointGroupsById: ReadonlyMap<string, PointGroup>,
  requirementColumnModes:
    | Readonly<Record<string, MeasurementRequirementInputMode>>
    | undefined,
  cols: MeasurementColumnSpec[],
): void {
  const baseId = dim.name.trim() || `#${dim.balloonNumber}`;
  const dimType = (dim.dimensionType ?? "").trim();

  let specPrimary = "—";
  let specSecondary = "";
  let isNumeric = true;
  let inputMode: MeasurementRequirementInputMode | undefined;

  if (kind === "linear") {
    specPrimary = dim.nominal.trim() || "—";
    const tol = formatTolerance(dim.upperTol, dim.lowerTol);
    specSecondary = tol === "—" ? "" : tol;
    isNumeric = true;
  } else if (kind === "gdt") {
    const gdtSummary = formatGdtSummary(dim);
    specPrimary = gdtSummary.primary;
    specSecondary = gdtSummary.secondary;
    isNumeric = true;
  } else if (kind === "requirement") {
    specPrimary = dim.notes.trim() || dim.nominal.trim() || "—";
    specSecondary = "";
    inputMode =
      dim.requirementInputMode ?? requirementColumnModes?.[dim.id] ?? "numeric";
    isNumeric = inputMode === "numeric";
  }

  const qty = Math.max(1, Math.floor(dim.quantity || 1));
  const fallbackPointIds = expandAllLinkedPointIds(
    dim,
    dimensionsById,
    pointGroupsById,
  );

  if (kind === "linear") {
    const linkedSlots = resolveLinearLinkedSlots(
      dim,
      dimensionsById,
      pointGroups,
      pointGroupsById,
    );
    if (qty <= 1) {
      const colLinkedPointIds =
        linkedSlots.length === 1 ? linkedSlots[0].pointIds : fallbackPointIds;
      cols.push({
        key: dim.id,
        dimensionId: dim.id,
        kind,
        headerId:
          linkedSlots.length > 0 ? `${baseId}-${linkedSlots[0].label}` : baseId,
        instanceLabel: "",
        dimensionType: dimType,
        specPrimary,
        specSecondary,
        unit: dim.unit,
        isNumeric,
        ...(colLinkedPointIds.length > 0
          ? { linkedPointIds: colLinkedPointIds }
          : {}),
        dimension: dim,
      });
      return;
    }

    const assignedSlots = linkedSlots.slice(0, qty);
    let fallbackIndex = 0;
    for (let i = 0; i < qty; i += 1) {
      const slotNum = i + 1;
      const linked = assignedSlots[i];
      let headerId: string;
      let instanceLabel: string;
      let colLinkedPointIds: string[];
      if (linked !== undefined) {
        headerId = `${baseId}-${linked.label}`;
        instanceLabel = "";
        colLinkedPointIds = linked.pointIds;
      } else {
        fallbackIndex += 1;
        headerId = `${baseId}-${fallbackIndex}`;
        instanceLabel = `${slotNum}/${qty}`;
        colLinkedPointIds = fallbackPointIds;
      }
      cols.push({
        key: `${dim.id}#${slotNum}`,
        dimensionId: dim.id,
        kind,
        headerId,
        instanceLabel,
        dimensionType: dimType,
        specPrimary,
        specSecondary,
        unit: dim.unit,
        isNumeric,
        ...(colLinkedPointIds.length > 0
          ? { linkedPointIds: colLinkedPointIds }
          : {}),
        dimension: dim,
      });
    }
    return;
  }

  if (qty <= 1) {
    cols.push({
      key: dim.id,
      dimensionId: dim.id,
      kind,
      headerId: baseId,
      instanceLabel: "",
      dimensionType: dimType,
      specPrimary,
      specSecondary,
      unit: dim.unit,
      isNumeric,
      ...(inputMode !== undefined ? { inputMode } : {}),
      ...(fallbackPointIds.length > 0
        ? { linkedPointIds: fallbackPointIds }
        : {}),
      dimension: dim,
    });
    return;
  }

  const skipPointLabels = kind === "gdt" && isFormOrProfileGdt(dim);
  const instanceSlots = skipPointLabels
    ? []
    : resolveInstanceSlots(dim, dimensionsById, pointGroups);
  for (let i = 1; i <= qty; i += 1) {
    const slot = instanceSlots[i - 1];
    const colLinkedPointIds = slot ? slot.pointIds : fallbackPointIds;
    cols.push({
      key: `${dim.id}#${i}`,
      dimensionId: dim.id,
      kind,
      headerId: `${baseId}-${i}`,
      instanceLabel: slot?.label ?? `${i}/${qty}`,
      dimensionType: dimType,
      specPrimary,
      specSecondary,
      unit: dim.unit,
      isNumeric,
      ...(inputMode !== undefined ? { inputMode } : {}),
      ...(colLinkedPointIds.length > 0
        ? { linkedPointIds: colLinkedPointIds }
        : {}),
      dimension: dim,
    });
  }
}

/**
 * Generates horizontal measurement columns for a specific annotation kind from
 * an anchored (locked) review's dimensions.
 * - `linear`, `gdt`, `requirement`: expands `quantity > 1` into `N` instance columns.
 * - `point` (Supplemental): includes only GD&T-linked points (1 offset column for non-position
 *   GD&T, fixed X/Y/Z columns for position GD&T) plus fixed X/Y/Z columns for position GD&T
 *   dimensions without linked points.
 * - `note` and `datum` are excluded.
 */
export function buildMeasurementTemplateColumns(
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
  kind: MeasurableAnnotationKind,
  requirementColumnModes?: Readonly<
    Record<string, MeasurementRequirementInputMode>
  >,
): MeasurementColumnSpec[] {
  const dimensionsById = new Map(dimensions.map((d) => [d.id, d]));
  const pointGroupsById = new Map(pointGroups.map((g) => [g.id, g]));
  const cols: MeasurementColumnSpec[] = [];

  if (kind === "point") {
    const { pointGdtParents, positionGdtIdsWithPoints } =
      buildPointGdtParentLinks(dimensions, pointGroupsById);
    for (const dim of dimensions) {
      const dimKind = getAnnotationKind(dim);
      if (dimKind === "point" || dimKind === "gdt") {
        appendSupplementalColumns(
          dim,
          dimKind,
          pointGdtParents,
          positionGdtIdsWithPoints,
          cols,
        );
      }
    }
    return cols;
  }

  for (const dim of dimensions) {
    if (getAnnotationKind(dim) !== kind) continue;
    appendDimensionMeasurementColumns(
      dim,
      kind,
      dimensionsById,
      pointGroups,
      pointGroupsById,
      requirementColumnModes,
      cols,
    );
  }
  return cols;
}

/**
 * Generates horizontal measurement columns for all measurable annotation kinds
 * in a single pass over `dimensions`.
 */
export function buildMeasurementColumnsByKind(
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
  requirementColumnModes?: Readonly<
    Record<string, MeasurementRequirementInputMode>
  >,
): Record<MeasurableAnnotationKind, MeasurementColumnSpec[]> {
  const dimensionsById = new Map(dimensions.map((d) => [d.id, d]));
  const pointGroupsById = new Map(pointGroups.map((g) => [g.id, g]));
  const { pointGdtParents, positionGdtIdsWithPoints } =
    buildPointGdtParentLinks(dimensions, pointGroupsById);
  const result: Record<MeasurableAnnotationKind, MeasurementColumnSpec[]> = {
    linear: [],
    gdt: [],
    requirement: [],
    point: [],
  };

  for (const dim of dimensions) {
    const kind = getAnnotationKind(dim);
    if (!isMeasurableKind(kind)) continue;
    if (kind !== "point") {
      appendDimensionMeasurementColumns(
        dim,
        kind,
        dimensionsById,
        pointGroups,
        pointGroupsById,
        requirementColumnModes,
        result[kind],
      );
    }
    if (kind === "point" || kind === "gdt") {
      appendSupplementalColumns(
        dim,
        kind,
        pointGdtParents,
        positionGdtIdsWithPoints,
        result.point,
      );
    }
  }

  return result;
}

/**
 * Generates horizontal measurement columns grouped into the two user-facing
 * Measurement tabs:
 * - `dimensions`: merges `linear`, `gdt`, and `requirement`, sorted naturally by dimension ID.
 * - `supplemental`: GD&T-linked points and fixed Position X/Y/Z columns.
 */
export function buildMeasurementColumnsByTab(
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
  requirementColumnModes?: Readonly<
    Record<string, MeasurementRequirementInputMode>
  >,
): Record<MeasurementColumnTab, MeasurementColumnSpec[]> {
  const dimensionsById = new Map(dimensions.map((d) => [d.id, d]));
  const pointGroupsById = new Map(pointGroups.map((g) => [g.id, g]));
  const { pointGdtParents, positionGdtIdsWithPoints } =
    buildPointGdtParentLinks(dimensions, pointGroupsById);

  const primaryEntries: Array<{
    dim: Dimension;
    kind: Exclude<MeasurableAnnotationKind, "point">;
    baseId: string;
    index: number;
  }> = [];
  const supplemental: MeasurementColumnSpec[] = [];

  dimensions.forEach((dim, index) => {
    const kind = getAnnotationKind(dim);
    if (!isMeasurableKind(kind)) return;
    if (kind !== "point") {
      primaryEntries.push({
        dim,
        kind,
        baseId: dim.name.trim() || String(dim.balloonNumber),
        index,
      });
    }
    if (kind === "point" || kind === "gdt") {
      appendSupplementalColumns(
        dim,
        kind,
        pointGdtParents,
        positionGdtIdsWithPoints,
        supplemental,
      );
    }
  });

  primaryEntries.sort((a, b) => {
    const idCmp = compareAnnotationId(a.baseId, b.baseId);
    if (idCmp !== 0) return idCmp;
    if (a.dim.balloonNumber !== b.dim.balloonNumber) {
      return a.dim.balloonNumber - b.dim.balloonNumber;
    }
    return a.index - b.index;
  });

  const mergedDimensions: MeasurementColumnSpec[] = [];
  for (const entry of primaryEntries) {
    appendDimensionMeasurementColumns(
      entry.dim,
      entry.kind,
      dimensionsById,
      pointGroups,
      pointGroupsById,
      requirementColumnModes,
      mergedDimensions,
    );
  }

  return {
    dimensions: mergedDimensions,
    supplemental,
  };
}

/**
 * Resolves the keys of all Supplemental columns associated with a given dimension
 * (either via GD&T linked points / PointGroups / linkedPointSets, or unlinked Position GD&T axes).
 */
export function findSupplementalColumnKeysForDimension(
  dimension: Dimension,
  supplementalColumns: readonly MeasurementColumnSpec[],
  pointGroups: readonly PointGroup[],
): string[] {
  if (getAnnotationKind(dimension) !== "gdt") {
    return [];
  }
  const pointGroupsById = new Map(pointGroups.map((g) => [g.id, g]));
  const linkedPointIds = new Set<string>();
  for (const id of dimension.linkedPointIds ?? []) {
    const grp = pointGroupsById.get(id);
    if (grp) {
      for (const memberId of grp.pointIds) {
        linkedPointIds.add(memberId);
      }
    } else {
      linkedPointIds.add(id);
    }
  }
  for (const set of dimension.linkedPointSets ?? []) {
    for (const pid of set.pointIds) {
      linkedPointIds.add(pid);
    }
  }
  return supplementalColumns
    .filter(
      (col) =>
        col.dimensionId === dimension.id || linkedPointIds.has(col.dimensionId),
    )
    .map((col) => col.key);
}

export function countMeasurementColumnsByKind(
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[] = [],
): Record<MeasurableAnnotationKind, number> {
  const pointGroupsById = new Map(pointGroups.map((g) => [g.id, g]));
  const { pointGdtParents, positionGdtIdsWithPoints } =
    buildPointGdtParentLinks(dimensions, pointGroupsById);
  const counts: Record<MeasurableAnnotationKind, number> = {
    linear: 0,
    gdt: 0,
    requirement: 0,
    point: 0,
  };
  for (const dim of dimensions) {
    const kind = getAnnotationKind(dim);
    if (!isMeasurableKind(kind)) continue;
    if (kind === "point") {
      const gdtParents = pointGdtParents.get(dim.id) ?? [];
      if (gdtParents.length === 0) continue;
      const hasPositionParent = gdtParents.some(
        (parent) => parent.gdt?.symbol === "position",
      );
      counts.point += hasPositionParent ? 3 : 1;
    } else {
      const qty = Math.max(1, Math.floor(dim.quantity || 1));
      counts[kind] += qty;
      if (
        kind === "gdt" &&
        dim.gdt?.symbol === "position" &&
        !positionGdtIdsWithPoints.has(dim.id)
      ) {
        counts.point += qty * 3;
      }
    }
  }
  return counts;
}

/** O(1) lookup for a measurement grid cell value without building an O(R*C) matrix. */
export function getMeasurementGridCellValue(
  row: MeasurementSampleRow | undefined,
  col: number,
  attributeColumns: readonly MeasurementAttributeColumn[],
  measurementColumns: readonly MeasurementColumnSpec[],
): string {
  if (!row || col < 0) return "";
  if (col < attributeColumns.length) {
    return row.attributes[attributeColumns[col].id] ?? "";
  }
  const measSpec = measurementColumns[col - attributeColumns.length];
  if (!measSpec) return "";
  return row.values[measSpec.key] ?? "";
}

export type MeasurementCopyHeaderMode = "none" | "headers" | "headers_and_specs";

function formatCompactMeasurementSpec(spec: MeasurementColumnSpec): string {
  const primary = spec.specPrimary !== "—" ? spec.specPrimary : "";
  return [primary, spec.specSecondary, spec.unit]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * Builds 1-row (column names) or 2-row (column names + compact spec/tolerance/unit)
 * header arrays aligned to `[...attributeColumns, ...measurementColumns]`.
 */
export function buildMeasurementHeaderLabels(
  attributeColumns: readonly MeasurementAttributeColumn[],
  measurementColumns: readonly MeasurementColumnSpec[],
  includeSpecRow = false,
): string[][] {
  const nameRow = [
    ...attributeColumns.map((col) => col.name),
    ...measurementColumns.map((spec) => spec.headerId),
  ];
  if (!includeSpecRow) {
    return [nameRow];
  }
  const specRow = [
    ...attributeColumns.map(() => ""),
    ...measurementColumns.map((spec) => formatCompactMeasurementSpec(spec)),
  ];
  return [nameRow, specRow];
}

/**
 * Formats a measurement grid selection directly as TSV without materializing a full matrix,
 * optionally prepending column name headers and spec rows.
 */
export function buildMeasurementSelectionTsv(params: {
  rows: readonly MeasurementSampleRow[];
  attributeColumns: readonly MeasurementAttributeColumn[];
  measurementColumns: readonly MeasurementColumnSpec[];
  rowIndices: readonly number[];
  colIndices: readonly number[];
  headerMode?: MeasurementCopyHeaderMode;
}): string {
  const {
    rows,
    attributeColumns,
    measurementColumns,
    rowIndices,
    colIndices,
    headerMode = "none",
  } = params;
  if (rowIndices.length === 0 || colIndices.length === 0) return "";

  const lines: string[] = [];
  if (headerMode !== "none") {
    const headerRows = buildMeasurementHeaderLabels(
      attributeColumns,
      measurementColumns,
      headerMode === "headers_and_specs",
    );
    for (const hdr of headerRows) {
      lines.push(colIndices.map((c) => hdr[c] ?? "").join("\t"));
    }
  }
  for (const r of rowIndices) {
    const row = rows[r];
    if (!row) continue;
    lines.push(
      colIndices
        .map((c) =>
          getMeasurementGridCellValue(
            row,
            c,
            attributeColumns,
            measurementColumns,
          ),
        )
        .join("\t"),
    );
  }
  return lines.join("\n");
}

export function nextMeasurementDatasetName(
  existing: readonly MeasurementDataset[],
  type: MeasurementType,
): string {
  const prefix =
    type === "fai" ? "FAI" : type === "cpk" ? "CPK" : "General";
  const used = new Set(existing.map((d) => d.name.trim().toLowerCase()));
  let idx = 1;
  while (used.has(`${prefix} ${idx}`.toLowerCase())) {
    idx += 1;
  }
  return `${prefix} ${idx}`;
}

export function resolveUniqueMeasurementDatasetName(
  existing: readonly MeasurementDataset[],
  preferredName: string,
  excludeId?: string,
): string {
  const base = preferredName.trim() || "Dataset 1";
  const isTaken = (name: string) =>
    existing.some(
      (d) =>
        d.id !== excludeId &&
        d.name.trim().toLowerCase() === name.trim().toLowerCase(),
    );
  if (!isTaken(base)) return base;
  let suffix = 2;
  let candidate = `${base} (${suffix})`;
  while (isTaken(candidate)) {
    suffix += 1;
    candidate = `${base} (${suffix})`;
  }
  return candidate;
}

export function createDefaultAttributeColumns(
  type: MeasurementType,
  idFactory: (prefix: string) => string = makeFreshId,
): MeasurementAttributeColumn[] {
  if (type === "cpk") {
    return [
      { id: idFactory("attr"), name: "Sample ID" },
      { id: idFactory("attr"), name: "Lot / Batch" },
    ];
  }
  return [{ id: idFactory("attr"), name: "Sample ID" }];
}

export function createMeasurementSampleRow(
  idFactory: (prefix: string) => string = makeFreshId,
): MeasurementSampleRow {
  return {
    id: idFactory("row"),
    attributes: {},
    values: {},
  };
}

export function createMeasurementDataset(params: {
  partId: string;
  drawingId: string;
  annotsetId: string;
  type: MeasurementType;
  name?: string;
  existingDatasets?: readonly MeasurementDataset[];
  initialRowCount?: number;
  idFactory?: (prefix: string) => string;
  timestamp?: string;
}): MeasurementDataset {
  const nextId = params.idFactory ?? makeFreshId;
  const now = params.timestamp ?? new Date().toISOString();
  const existing = params.existingDatasets ?? [];
  const rawName =
    params.name?.trim() || nextMeasurementDatasetName(existing, params.type);
  const name = resolveUniqueMeasurementDatasetName(existing, rawName);
  const rowCount = Math.max(1, params.initialRowCount ?? 1);

  return {
    id: nextId("meas"),
    partId: params.partId,
    drawingId: params.drawingId,
    annotsetId: params.annotsetId,
    type: params.type,
    name,
    createdAt: now,
    updatedAt: now,
    attributeColumns: createDefaultAttributeColumns(params.type, nextId),
    rows: Array.from({ length: rowCount }, () =>
      createMeasurementSampleRow(nextId),
    ),
  };
}

function cloneAttributesAndRemapRows(
  source: MeasurementDataset,
  idFactory: (prefix: string) => string,
  mapRowValues: (values: Record<string, string>) => Record<string, string>,
): {
  attributeColumns: MeasurementAttributeColumn[];
  rows: MeasurementSampleRow[];
} {
  const attrIdMap = new Map<string, string>();
  const attributeColumns = source.attributeColumns.map((col) => {
    const freshId = idFactory("attr");
    attrIdMap.set(col.id, freshId);
    return { id: freshId, name: col.name };
  });

  const rows: MeasurementSampleRow[] = source.rows.map((row) => {
    const attributes: Record<string, string> = {};
    for (const [oldId, val] of Object.entries(row.attributes)) {
      const mapped = attrIdMap.get(oldId);
      if (mapped) attributes[mapped] = val;
    }
    return {
      id: idFactory("row"),
      attributes,
      values: mapRowValues(row.values),
    };
  });

  return { attributeColumns, rows };
}

export function duplicateMeasurementDataset(
  source: MeasurementDataset,
  existingDatasets: readonly MeasurementDataset[],
  idFactory: (prefix: string) => string = makeFreshId,
  timestamp?: string,
): MeasurementDataset {
  const now = timestamp ?? new Date().toISOString();
  const { attributeColumns, rows } = cloneAttributesAndRemapRows(
    source,
    idFactory,
    (values) => ({ ...values }),
  );

  return {
    ...source,
    id: idFactory("meas"),
    name: resolveUniqueMeasurementDatasetName(
      existingDatasets,
      `${source.name} Copy`,
    ),
    createdAt: now,
    updatedAt: now,
    attributeColumns,
    rows,
    ...(source.requirementColumnModes &&
    Object.keys(source.requirementColumnModes).length > 0
      ? { requirementColumnModes: { ...source.requirementColumnModes } }
      : {}),
    ...(source.excludedDimensionIds && source.excludedDimensionIds.length > 0
      ? { excludedDimensionIds: [...source.excludedDimensionIds] }
      : {}),
  };
}

/**
 * Updates a measurement dataset's type (`fai`, `cpk`, or `general`) while preserving
 * its ID, name, anchored review reference, attribute columns, and sample rows.
 * Returns the original reference unchanged if the type is already `nextType`.
 */
export function changeMeasurementDatasetType(
  dataset: MeasurementDataset,
  nextType: MeasurementType,
  timestamp?: string,
): MeasurementDataset {
  if (dataset.type === nextType) return dataset;
  return {
    ...dataset,
    type: nextType,
    updatedAt: timestamp ?? new Date().toISOString(),
  };
}

export interface MeasurementRebindModifiedColumn {
  oldCol: MeasurementColumnSpec;
  newCol: MeasurementColumnSpec;
  changedFields: string[];
  populatedCellCount: number;
}

export interface MeasurementRebindRemovedColumn {
  oldCol: MeasurementColumnSpec;
  populatedCellCount: number;
}

export interface MeasurementRebindPreview {
  addedCount: number;
  modifiedCount: number;
  removedCount: number;
  preservedCellCount: number;
  affectedCellCount: number;
  deletedCellCount: number;
  addedColumns: MeasurementColumnSpec[];
  modifiedColumns: MeasurementRebindModifiedColumn[];
  removedColumns: MeasurementRebindRemovedColumn[];
  keyMapping: Record<string, string>;
}

function getAnnotsetDimensions(
  dimensions: readonly Dimension[],
  drawingId: string,
  annotsetId: string,
): Dimension[] {
  return dimensions.filter(
    (d) =>
      (d.drawingId ?? d.marker?.drawingId ?? null) === drawingId &&
      d.annotsetId === annotsetId,
  );
}

function getAnnotsetPointGroups(
  pointGroups: readonly PointGroup[],
  drawingId: string,
  annotsetId: string,
): PointGroup[] {
  return pointGroups.filter(
    (g) =>
      g.drawingId === drawingId && g.annotsetId === annotsetId,
  );
}

function getDimMatchNameKey(dim: Dimension): string {
  return normId(dim.name) || `__BALLOON_${dim.balloonNumber}`;
}

function matchMeasurableDimensions(
  sourceDims: readonly Dimension[],
  targetDims: readonly Dimension[],
): Map<string, Dimension> {
  const srcMeasurable = sourceDims.filter((d) =>
    isMeasurableKind(getAnnotationKind(d)),
  );
  const tgtMeasurable = targetDims.filter((d) =>
    isMeasurableKind(getAnnotationKind(d)),
  );

  const matchedTargetBySourceId = new Map<string, Dimension>();
  const usedTargetIds = new Set<string>();
  const tgtById = new Map(tgtMeasurable.map((d) => [d.id, d]));

  // Pass 1: exact ID match with same measurable kind
  for (const src of srcMeasurable) {
    const tgt = tgtById.get(src.id);
    if (tgt && getAnnotationKind(tgt) === getAnnotationKind(src)) {
      matchedTargetBySourceId.set(src.id, tgt);
      usedTargetIds.add(tgt.id);
    }
  }

  // Pass 2: occurrence-indexed (kind, page, normId(name)) match
  const tgtByPrimaryKey = new Map<string, Dimension>();
  const tgtCounts = new Map<string, number>();
  for (const tgt of tgtMeasurable) {
    if (usedTargetIds.has(tgt.id)) continue;
    const baseKey = `${getAnnotationKind(tgt)}::p${getAnnotationPage(tgt) ?? -1}::${getDimMatchNameKey(tgt)}`;
    const occ = (tgtCounts.get(baseKey) ?? 0) + 1;
    tgtCounts.set(baseKey, occ);
    tgtByPrimaryKey.set(`${baseKey}#${occ}`, tgt);
  }

  const srcCounts = new Map<string, number>();
  for (const src of srcMeasurable) {
    if (matchedTargetBySourceId.has(src.id)) continue;
    const baseKey = `${getAnnotationKind(src)}::p${getAnnotationPage(src) ?? -1}::${getDimMatchNameKey(src)}`;
    const occ = (srcCounts.get(baseKey) ?? 0) + 1;
    srcCounts.set(baseKey, occ);
    const tgt = tgtByPrimaryKey.get(`${baseKey}#${occ}`);
    if (tgt && !usedTargetIds.has(tgt.id)) {
      matchedTargetBySourceId.set(src.id, tgt);
      usedTargetIds.add(tgt.id);
    }
  }

  // Pass 3: unique (kind, normId(name)) fallback when page changed
  const unmatchedSrcByName = new Map<string, Dimension[]>();
  for (const src of srcMeasurable) {
    if (matchedTargetBySourceId.has(src.id)) continue;
    const key = `${getAnnotationKind(src)}::${getDimMatchNameKey(src)}`;
    const list = unmatchedSrcByName.get(key) ?? [];
    list.push(src);
    unmatchedSrcByName.set(key, list);
  }
  const unmatchedTgtByName = new Map<string, Dimension[]>();
  for (const tgt of tgtMeasurable) {
    if (usedTargetIds.has(tgt.id)) continue;
    const key = `${getAnnotationKind(tgt)}::${getDimMatchNameKey(tgt)}`;
    const list = unmatchedTgtByName.get(key) ?? [];
    list.push(tgt);
    unmatchedTgtByName.set(key, list);
  }
  for (const [key, srcList] of unmatchedSrcByName.entries()) {
    const tgtList = unmatchedTgtByName.get(key);
    if (srcList.length === 1 && tgtList && tgtList.length === 1) {
      matchedTargetBySourceId.set(srcList[0].id, tgtList[0]);
      usedTargetIds.add(tgtList[0].id);
    }
  }

  return matchedTargetBySourceId;
}

/**
 * Computes a column-level and cell-level impact preview for rebinding an existing
 * measurement dataset to a different Drawing Review snapshot.
 */
export function previewMeasurementDatasetRebind(params: {
  dataset: MeasurementDataset;
  dimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
  targetDrawingId: string;
  targetRevisionId: string;
}): MeasurementRebindPreview {
  const {
    dataset,
    dimensions,
    pointGroups,
    targetDrawingId,
    targetRevisionId,
  } = params;

  const sourceDims = getAnnotsetDimensions(
    dimensions,
    dataset.drawingId,
    dataset.annotsetId,
  );
  const sourcePointGroups = getAnnotsetPointGroups(
    pointGroups,
    dataset.drawingId,
    dataset.annotsetId,
  );
  const targetDims = getAnnotsetDimensions(
    dimensions,
    targetDrawingId,
    targetRevisionId,
  );
  const targetPointGroups = getAnnotsetPointGroups(
    pointGroups,
    targetDrawingId,
    targetRevisionId,
  );

  const matchedDims = matchMeasurableDimensions(sourceDims, targetDims);

  const sourceColsByKind = buildMeasurementColumnsByKind(
    sourceDims,
    sourcePointGroups,
  );
  const targetColsByKind = buildMeasurementColumnsByKind(
    targetDims,
    targetPointGroups,
  );

  const sourceFlatCols = MEASURABLE_ANNOTATION_KINDS.flatMap(
    (k) => sourceColsByKind[k],
  );
  const targetFlatCols = MEASURABLE_ANNOTATION_KINDS.flatMap(
    (k) => targetColsByKind[k],
  );

  const groupByDimId = (cols: readonly MeasurementColumnSpec[]) => {
    const map = new Map<string, MeasurementColumnSpec[]>();
    for (const col of cols) {
      const list = map.get(col.dimensionId) ?? [];
      list.push(col);
      map.set(col.dimensionId, list);
    }
    return map;
  };

  const sourceColsByDimId = groupByDimId(sourceFlatCols);
  const targetColsByDimId = groupByDimId(targetFlatCols);
  const sourceById = new Map(sourceDims.map((d) => [d.id, d]));
  const targetById = new Map(targetDims.map((d) => [d.id, d]));

  const populatedCounts = new Map<string, number>();
  for (const row of dataset.rows) {
    for (const [key, val] of Object.entries(row.values)) {
      if (val !== "") {
        populatedCounts.set(key, (populatedCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const keyMapping: Record<string, string> = {};
  const claimedTargetKeys = new Set<string>();
  const modifiedColumns: MeasurementRebindModifiedColumn[] = [];
  const removedColumns: MeasurementRebindRemovedColumn[] = [];

  for (const oldCol of sourceFlatCols) {
    const populatedCellCount = populatedCounts.get(oldCol.key) ?? 0;
    const matchedTargetDim = matchedDims.get(oldCol.dimensionId);
    if (!matchedTargetDim) {
      removedColumns.push({ oldCol, populatedCellCount });
      continue;
    }

    const targetGroup = targetColsByDimId.get(matchedTargetDim.id) ?? [];
    let newCol: MeasurementColumnSpec | undefined;

    if (oldCol.kind === "point") {
      newCol = targetGroup.find(
        (c) =>
          c.instanceLabel === oldCol.instanceLabel &&
          !claimedTargetKeys.has(c.key),
      );
    } else {
      const sourceGroup = sourceColsByDimId.get(oldCol.dimensionId) ?? [];
      const idx = sourceGroup.indexOf(oldCol);
      if (idx >= 0 && idx < targetGroup.length) {
        const candidate = targetGroup[idx];
        if (!claimedTargetKeys.has(candidate.key)) {
          newCol = candidate;
        }
      }
    }

    if (!newCol) {
      removedColumns.push({ oldCol, populatedCellCount });
      continue;
    }

    claimedTargetKeys.add(newCol.key);
    keyMapping[oldCol.key] = newCol.key;

    const changedFields = diffDimensionPair(
      oldCol.dimension,
      newCol.dimension,
      sourceById,
      targetById,
    );
    const displayChanged =
      oldCol.instanceLabel !== newCol.instanceLabel ||
      oldCol.specPrimary !== newCol.specPrimary ||
      oldCol.specSecondary !== newCol.specSecondary ||
      oldCol.unit !== newCol.unit ||
      oldCol.dimensionType !== newCol.dimensionType;

    if (changedFields.length > 0 || displayChanged) {
      modifiedColumns.push({
        oldCol,
        newCol,
        changedFields:
          changedFields.length > 0 ? changedFields : ["Spec"],
        populatedCellCount,
      });
    }
  }

  const addedColumns = targetFlatCols.filter(
    (c) => !claimedTargetKeys.has(c.key),
  );

  let preservedCellCount = 0;
  let deletedCellCount = 0;
  for (const [key, count] of populatedCounts.entries()) {
    if (key in keyMapping) {
      preservedCellCount += count;
    } else {
      deletedCellCount += count;
    }
  }
  const affectedCellCount = modifiedColumns.reduce(
    (sum, item) => sum + item.populatedCellCount,
    0,
  );

  return {
    addedCount: addedColumns.length,
    modifiedCount: modifiedColumns.length,
    removedCount: removedColumns.length,
    preservedCellCount,
    affectedCellCount,
    deletedCellCount,
    addedColumns,
    modifiedColumns,
    removedColumns,
    keyMapping,
  };
}

/**
 * Creates a brand-new measurement dataset copy anchored to `(targetDrawingId, targetRevisionId)`
 * with `row.values` remapped through `preview.keyMapping` and unmapped keys dropped.
 * The original `source` dataset is never mutated.
 */
export function rebindMeasurementDatasetToAnnotset(params: {
  source: MeasurementDataset;
  targetDrawingId: string;
  targetAnnotsetId: string;
  preview: MeasurementRebindPreview;
  existingDatasets: readonly MeasurementDataset[];
  name?: string;
  idFactory?: (prefix: string) => string;
  timestamp?: string;
}): MeasurementDataset {
  const {
    source,
    targetDrawingId,
    targetAnnotsetId,
    preview,
    existingDatasets,
  } = params;
  const idFactory = params.idFactory ?? makeFreshId;
  const now = params.timestamp ?? new Date().toISOString();
  const preferredName = params.name?.trim() || `${source.name} Rebound`;
  const uniqueName = resolveUniqueMeasurementDatasetName(
    existingDatasets,
    preferredName,
  );

  const { attributeColumns, rows } = cloneAttributesAndRemapRows(
    source,
    idFactory,
    (oldValues) => {
      const remapped: Record<string, string> = {};
      for (const [oldKey, val] of Object.entries(oldValues)) {
        const nextKey = preview.keyMapping[oldKey];
        if (nextKey) {
          remapped[nextKey] = val;
        }
      }
      return remapped;
    },
  );

  const remappedExcludedSet = new Set<string>();
  for (const oldKey of source.excludedDimensionIds ?? []) {
    const mapped =
      preview.keyMapping[oldKey] ?? preview.keyMapping[`${oldKey}#1`];
    if (mapped) {
      remappedExcludedSet.add(mapped);
    }
  }
  const remappedExcluded = Array.from(remappedExcludedSet);

  return {
    id: idFactory("meas"),
    partId: source.partId,
    drawingId: targetDrawingId,
    annotsetId: targetAnnotsetId,
    type: source.type,
    name: uniqueName,
    createdAt: now,
    updatedAt: now,
    attributeColumns,
    rows,
    ...(remappedExcluded.length > 0
      ? { excludedDimensionIds: remappedExcluded }
      : {}),
  };
}

export function addMeasurementAttributeColumn(
  dataset: MeasurementDataset,
  name: string,
  idFactory: (prefix: string) => string = makeFreshId,
  timestamp?: string,
): MeasurementDataset {
  const trimmed = name.trim() || `Attribute ${dataset.attributeColumns.length + 1}`;
  const now = timestamp ?? new Date().toISOString();
  return {
    ...dataset,
    updatedAt: now,
    attributeColumns: [
      ...dataset.attributeColumns,
      { id: idFactory("attr"), name: trimmed },
    ],
  };
}

export function renameMeasurementAttributeColumn(
  dataset: MeasurementDataset,
  columnId: string,
  nextName: string,
  timestamp?: string,
): MeasurementDataset {
  const trimmed = nextName.trim();
  if (!trimmed) return dataset;
  const now = timestamp ?? new Date().toISOString();
  return {
    ...dataset,
    updatedAt: now,
    attributeColumns: dataset.attributeColumns.map((col) =>
      col.id === columnId ? { ...col, name: trimmed } : col,
    ),
  };
}

export function deleteMeasurementAttributeColumn(
  dataset: MeasurementDataset,
  columnId: string,
  timestamp?: string,
): MeasurementDataset {
  const now = timestamp ?? new Date().toISOString();
  return {
    ...dataset,
    updatedAt: now,
    attributeColumns: dataset.attributeColumns.filter(
      (col) => col.id !== columnId,
    ),
    rows: dataset.rows.map((row) => {
      if (!(columnId in row.attributes)) return row;
      const nextAttributes = { ...row.attributes };
      delete nextAttributes[columnId];
      return { ...row, attributes: nextAttributes };
    }),
  };
}

/**
 * Reorders `dataset.attributeColumns` by moving the column at `fromIndex` to `toIndex`.
 * Sample row data (`rows[].attributes`) is keyed by `col.id`, so values stay attached.
 */
export function reorderMeasurementAttributeColumns(
  dataset: MeasurementDataset,
  fromIndex: number,
  toIndex: number,
  timestamp?: string,
): MeasurementDataset {
  const len = dataset.attributeColumns.length;
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    fromIndex >= len ||
    toIndex < 0 ||
    toIndex >= len ||
    fromIndex === toIndex
  ) {
    return dataset;
  }
  const nextColumns = [...dataset.attributeColumns];
  const [moved] = nextColumns.splice(fromIndex, 1);
  nextColumns.splice(toIndex, 0, moved);
  return {
    ...dataset,
    updatedAt: timestamp ?? new Date().toISOString(),
    attributeColumns: nextColumns,
  };
}

export function insertMeasurementSampleRows(
  dataset: MeasurementDataset,
  anchorRowId: string | null,
  position: "above" | "below",
  count = 1,
  idFactory: (prefix: string) => string = makeFreshId,
  timestamp?: string,
): MeasurementDataset {
  const n = Math.max(1, count);
  const newRows = Array.from({ length: n }, () =>
    createMeasurementSampleRow(idFactory),
  );
  const nextRows = [...dataset.rows];
  if (!anchorRowId) {
    nextRows.push(...newRows);
  } else {
    const idx = nextRows.findIndex((r) => r.id === anchorRowId);
    if (idx === -1) {
      nextRows.push(...newRows);
    } else {
      const insertAt = position === "above" ? idx : idx + 1;
      nextRows.splice(insertAt, 0, ...newRows);
    }
  }
  return {
    ...dataset,
    updatedAt: timestamp ?? new Date().toISOString(),
    rows: nextRows,
  };
}

export function duplicateMeasurementSampleRows(
  dataset: MeasurementDataset,
  rowIds: readonly string[],
  idFactory: (prefix: string) => string = makeFreshId,
  timestamp?: string,
): MeasurementDataset {
  const idSet = new Set(rowIds);
  if (idSet.size === 0) return dataset;
  let lastIdx = -1;
  const clones: MeasurementSampleRow[] = [];
  dataset.rows.forEach((row, idx) => {
    if (idSet.has(row.id)) {
      lastIdx = idx;
      clones.push({
        id: idFactory("row"),
        attributes: { ...row.attributes },
        values: { ...row.values },
      });
    }
  });
  if (clones.length === 0) return dataset;
  const nextRows = [...dataset.rows];
  nextRows.splice(lastIdx + 1, 0, ...clones);
  return {
    ...dataset,
    updatedAt: timestamp ?? new Date().toISOString(),
    rows: nextRows,
  };
}

export function deleteMeasurementSampleRows(
  dataset: MeasurementDataset,
  rowIds: readonly string[],
  timestamp?: string,
): MeasurementDataset {
  const idSet = new Set(rowIds);
  if (idSet.size === 0) return dataset;
  return {
    ...dataset,
    updatedAt: timestamp ?? new Date().toISOString(),
    rows: dataset.rows.filter((r) => !idSet.has(r.id)),
  };
}

/**
 * Applies a batch of cell edits across `[...attributeColumns, ...measurementColumns]`.
 * Automatically appends empty rows if an edit targets a row index beyond `dataset.rows.length`
 * (e.g. pasting a multi-row block from Excel/CMM).
 * Evaluates `=formula` expressions on numeric measurement cells.
 */
export function applyMeasurementCellEdits(
  dataset: MeasurementDataset,
  measurementColumns: readonly MeasurementColumnSpec[],
  edits: readonly CellEdit[],
  idFactory: (prefix: string) => string = makeFreshId,
  timestamp?: string,
): {
  nextDataset: MeasurementDataset;
  changed: boolean;
} {
  if (edits.length === 0) {
    return { nextDataset: dataset, changed: false };
  }

  const attrCols = dataset.attributeColumns;
  const attrCount = attrCols.length;
  const totalCols = attrCount + measurementColumns.length;

  let maxRow = dataset.rows.length - 1;
  for (const edit of edits) {
    if (edit.row >= 0 && edit.col >= 0 && edit.col < totalCols) {
      if (edit.row > maxRow) maxRow = edit.row;
    }
  }

  const nextRows = dataset.rows.map((r) => ({
    ...r,
    attributes: { ...r.attributes },
    values: { ...r.values },
  }));

  while (nextRows.length <= maxRow) {
    nextRows.push(createMeasurementSampleRow(idFactory));
  }

  let changed = nextRows.length !== dataset.rows.length;

  for (const edit of edits) {
    if (edit.row < 0 || edit.col < 0 || edit.col >= totalCols) continue;
    const row = nextRows[edit.row];
    if (edit.col < attrCount) {
      const colId = attrCols[edit.col].id;
      const nextVal = edit.value;
      const prevVal = row.attributes[colId] ?? "";
      if (nextVal !== prevVal) {
        if (nextVal === "") {
          delete row.attributes[colId];
        } else {
          row.attributes[colId] = nextVal;
        }
        changed = true;
      }
    } else {
      const spec = measurementColumns[edit.col - attrCount];
      let nextVal = edit.value;
      if (spec.inputMode === "boolean") {
        const normalized = normalizeBooleanMeasurementValue(nextVal);
        if (normalized === null) continue;
        nextVal = normalized;
      } else if (spec.isNumeric && nextVal.trim().startsWith("=")) {
        const evaluated = evaluateFormulaInput(nextVal);
        if (evaluated !== null) {
          nextVal = evaluated;
        }
      }
      const prevVal = row.values[spec.key] ?? "";
      if (nextVal !== prevVal) {
        if (nextVal === "") {
          delete row.values[spec.key];
        } else {
          row.values[spec.key] = nextVal;
        }
        changed = true;
      }
    }
  }

  if (!changed) {
    return { nextDataset: dataset, changed: false };
  }

  return {
    nextDataset: {
      ...dataset,
      updatedAt: timestamp ?? new Date().toISOString(),
      rows: nextRows,
    },
    changed: true,
  };
}

export function findMeasurementDatasetsForAnnotset(
  datasets: readonly MeasurementDataset[] | undefined,
  drawingId: string,
  annotsetId: string,
): MeasurementDataset[] {
  if (!datasets || datasets.length === 0) return [];
  return datasets.filter(
    (d) =>
      d.drawingId === drawingId && d.annotsetId === annotsetId,
  );
}

export function findMeasurementDatasetsForDrawing(
  datasets: readonly MeasurementDataset[] | undefined,
  drawingId: string,
): MeasurementDataset[] {
  if (!datasets || datasets.length === 0) return [];
  return datasets.filter((d) => d.drawingId === drawingId);
}

export function findLockedAnnotsetsForPart(
  part: Part | null | undefined,
  drawings: readonly DrawingEntry[],
  dimensions: readonly Dimension[],
): LockedAnnotsetOption[] {
  if (!part) return [];
  const drawingMap = new Map(drawings.map((d) => [d.id, d]));
  const latestDrawingId = resolveLatestDrawingId(part);
  const options: LockedAnnotsetOption[] = [];

  for (const drawingId of part.drawingIds) {
    const drw = drawingMap.get(drawingId);
    if (!drw) continue;
    const drawingLabel = drw.version?.trim() || drw.filename;
    const isLatestDrawing = drw.id === latestDrawingId;
    const selectedAnnotsetId = resolveLatestAnnotsetId(drw);
    for (const rev of drw.annotsets ?? []) {
      if (!rev.locked) continue;
      const dimensionCount = dimensions.filter(
        (d) =>
          (d.drawingId ?? d.marker?.drawingId ?? null) === drw.id &&
          d.annotsetId === rev.id,
      ).length;
      options.push({
        drawingId: drw.id,
        drawingLabel,
        annotsetId: rev.id,
        annotsetName: rev.name,
        lockedAt: rev.lockedAt,
        dimensionCount,
        isLatestDrawing,
        isSelectedAnnotset: rev.id === selectedAnnotsetId,
      });
    }
  }

  const getPriority = (opt: LockedAnnotsetOption): number => {
    if (opt.isLatestDrawing && opt.isSelectedAnnotset) return 0;
    if (opt.isLatestDrawing) return 1;
    if (opt.isSelectedAnnotset) return 2;
    return 3;
  };
  options.sort((a, b) => getPriority(a) - getPriority(b));

  return options;
}

export function resolveAnnotsetById(
  drawings: readonly DrawingEntry[],
  drawingId: string,
  annotsetId: string,
): { drawing: DrawingEntry; annotset: Annotset } | null {
  const drawing = drawings.find((d) => d.id === drawingId);
  if (!drawing) return null;
  const annotset = (drawing.annotsets ?? []).find(
    (r) => r.id === annotsetId,
  );
  if (!annotset) return null;
  return { drawing, annotset };
}
