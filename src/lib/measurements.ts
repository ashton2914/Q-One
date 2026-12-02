import type {
  AnnotationKind,
  AnnotationRevision,
  Dimension,
  DrawingEntry,
  GdtSymbol,
  MeasurementAttributeColumn,
  MeasurementDataset,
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
import { formatTolerance } from "./dimensions";
import { evaluateFormulaInput } from "./mathEval";
import { resolveLinkedPointDisplayTokens } from "./pointGroups";
import type { CellEdit } from "./annotationTable";

export type MeasurableAnnotationKind =
  | "linear"
  | "gdt"
  | "non_dimensional"
  | "point";

export const MEASURABLE_ANNOTATION_KINDS: readonly MeasurableAnnotationKind[] = [
  "linear",
  "gdt",
  "non_dimensional",
  "point",
] as const;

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
  /** Primary spec display (Nominal, GD&T FCF summary, Non-Dim requirement, or Point target) */
  specPrimary: string;
  /** Secondary spec display (Tolerance range, GD&T datums, or Point datums) */
  specSecondary: string;
  unit: string;
  isNumeric: boolean;
  /** True when this Point column is linked to a Position GD&T dimension and can expand X/Y/Z */
  supportsAxisExpansion?: boolean;
  /** True when a Position-linked Point is currently expanded into X/Y/Z columns */
  axesExpanded?: boolean;
  dimension: Dimension;
}

export interface LockedReviewOption {
  drawingId: string;
  drawingLabel: string;
  revisionId: string;
  revisionName: string;
  lockedAt?: string;
  dimensionCount: number;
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
    kind === "non_dimensional" ||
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

function collectLinkedSetLabels(
  dim: Dimension,
  dimensionsById: ReadonlyMap<string, Dimension>,
  pointGroups: readonly PointGroup[],
): { labels: string[]; groupedPointIds: Set<string> } {
  const linkedSets = (dim.linkedPointSets ?? []).filter(
    (s) => s.pointIds.length > 0,
  );
  const groupedPointIds = new Set<string>();
  const labels: string[] = [];

  for (const set of linkedSets) {
    for (const pid of set.pointIds) groupedPointIds.add(pid);
    if (set.name?.trim()) {
      labels.push(set.name.trim());
    } else {
      const setTokens = resolveLinkedPointDisplayTokens(
        set.pointIds,
        dimensionsById,
        pointGroups,
      );
      const tokenText = setTokens
        .map((t) => (t.kind === "group" ? t.group.name : t.point.name))
        .join(",");
      if (tokenText) labels.push(tokenText);
    }
  }

  return { labels, groupedPointIds };
}

function resolveLinearLinkedSlotLabels(
  dim: Dimension,
  dimensionsById: ReadonlyMap<string, Dimension>,
  pointGroups: readonly PointGroup[],
  pointGroupsById: ReadonlyMap<string, PointGroup>,
): string[] {
  const { labels, groupedPointIds } = collectLinkedSetLabels(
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
      labels.push(pt.name.trim() || `#${pt.balloonNumber}`);
      continue;
    }
    const grp = pointGroupsById.get(id);
    if (grp) {
      for (const memberId of grp.pointIds) {
        if (seenPointIds.has(memberId)) continue;
        const member = dimensionsById.get(memberId);
        if (!member) continue;
        seenPointIds.add(memberId);
        labels.push(member.name.trim() || `#${member.balloonNumber}`);
      }
    }
  }

  return labels;
}

function resolveInstanceLabels(
  dim: Dimension,
  dimensionsById: ReadonlyMap<string, Dimension>,
  pointGroups: readonly PointGroup[],
): string[] {
  const qty = Math.max(1, Math.floor(dim.quantity || 1));
  if (qty <= 1) return [];

  const { labels, groupedPointIds } = collectLinkedSetLabels(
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
      labels.push(t.kind === "group" ? t.group.name : t.point.name);
    }
  }

  if (labels.length === qty) {
    return labels;
  }
  return Array.from({ length: qty }, (_, idx) => `${idx + 1}/${qty}`);
}

function buildPointParentLinks(
  dimensions: readonly Dimension[],
  pointGroupsById: ReadonlyMap<string, PointGroup>,
): Map<string, Dimension[]> {
  const map = new Map<string, Dimension[]>();
  for (const dim of dimensions) {
    const dKind = getAnnotationKind(dim);
    if (dKind === "point" || dKind === "note" || dKind === "datum") {
      continue;
    }
    const referencedPointIds = new Set<string>();
    for (const id of dim.linkedPointIds ?? []) {
      const grp = pointGroupsById.get(id);
      if (grp) {
        for (const memberId of grp.pointIds) {
          referencedPointIds.add(memberId);
        }
      } else {
        referencedPointIds.add(id);
      }
    }
    for (const set of dim.linkedPointSets ?? []) {
      for (const pid of set.pointIds) {
        referencedPointIds.add(pid);
      }
    }
    for (const pid of referencedPointIds) {
      let list = map.get(pid);
      if (!list) {
        list = [];
        map.set(pid, list);
      }
      list.push(dim);
    }
  }
  return map;
}

function getPointLinkPolicy(
  dim: Dimension,
  pointParentLinks: ReadonlyMap<string, Dimension[]>,
): {
  includeInPointTab: boolean;
  supportsAxisExpansion: boolean;
  parentRefs: string;
} {
  const parents = pointParentLinks.get(dim.id) ?? [];
  if (
    parents.length > 0 &&
    parents.every((parent) => getAnnotationKind(parent) === "linear")
  ) {
    return {
      includeInPointTab: false,
      supportsAxisExpansion: false,
      parentRefs: "",
    };
  }
  const nonLinearParents = parents.filter(
    (parent) => getAnnotationKind(parent) !== "linear",
  );
  const supportsAxisExpansion = nonLinearParents.some(
    (parent) =>
      getAnnotationKind(parent) === "gdt" &&
      parent.gdt?.symbol === "position",
  );
  const parentRefs = Array.from(
    new Set(
      nonLinearParents.map(
        (parent) => parent.name.trim() || `#${parent.balloonNumber}`,
      ),
    ),
  ).join(", ");
  return {
    includeInPointTab: true,
    supportsAxisExpansion,
    parentRefs,
  };
}

function appendDimensionMeasurementColumns(
  dim: Dimension,
  kind: MeasurableAnnotationKind,
  dimensionsById: ReadonlyMap<string, Dimension>,
  pointGroups: readonly PointGroup[],
  pointGroupsById: ReadonlyMap<string, PointGroup>,
  pointParentLinks: ReadonlyMap<string, Dimension[]>,
  expandedPointAxisSet: ReadonlySet<string>,
  cols: MeasurementColumnSpec[],
): void {
  const baseId = dim.name.trim() || `#${dim.balloonNumber}`;
  const dimType = (dim.dimensionType ?? "").trim();

  if (kind === "point") {
    const policy = getPointLinkPolicy(dim, pointParentLinks);
    if (!policy.includeInPointTab) {
      return;
    }

    const pt = dim.point;
    const axes: Array<{ axis: "x" | "y" | "z"; label: "X" | "Y" | "Z"; value: string }> = [
      { axis: "x", label: "X", value: (pt?.x ?? "").trim() },
      { axis: "y", label: "Y", value: (pt?.y ?? "").trim() },
      { axis: "z", label: "Z", value: (pt?.z ?? "").trim() },
    ];
    const datumStr = (pt?.datums ?? [])
      .map((d) => d.trim())
      .filter(Boolean)
      .join(" | ");
    const specSecondary = [datumStr, policy.parentRefs]
      .filter(Boolean)
      .join(" · ");

    const isExpanded =
      policy.supportsAxisExpansion && expandedPointAxisSet.has(dim.id);

    if (isExpanded) {
      const populated = axes.filter((a) => a.value.length > 0);
      const activeAxes = populated.length > 0 ? populated : axes;
      for (const { axis, label, value } of activeAxes) {
        cols.push({
          key: `${dim.id}:${axis}`,
          dimensionId: dim.id,
          kind: "point",
          headerId: baseId,
          instanceLabel: label,
          dimensionType: dimType,
          specPrimary: value || "—",
          specSecondary,
          unit: dim.unit,
          isNumeric: true,
          supportsAxisExpansion: true,
          axesExpanded: true,
          dimension: dim,
        });
      }
      return;
    }

    const coordParts = axes
      .filter((a) => a.value.length > 0)
      .map((a) => `${a.label}:${a.value}`);
    const compactCoords = coordParts.length > 0 ? coordParts.join(" ") : "—";

    cols.push({
      key: dim.id,
      dimensionId: dim.id,
      kind: "point",
      headerId: baseId,
      instanceLabel: "",
      dimensionType: dimType,
      specPrimary: compactCoords,
      specSecondary,
      unit: dim.unit,
      isNumeric: true,
      supportsAxisExpansion: policy.supportsAxisExpansion,
      axesExpanded: false,
      dimension: dim,
    });
    return;
  }

  let specPrimary = "—";
  let specSecondary = "";
  let isNumeric = true;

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
  } else if (kind === "non_dimensional") {
    specPrimary = dim.notes.trim() || dim.nominal.trim() || "—";
    specSecondary = "";
    isNumeric = false;
  }

  const qty = Math.max(1, Math.floor(dim.quantity || 1));

  if (kind === "linear") {
    const linkedLabels = resolveLinearLinkedSlotLabels(
      dim,
      dimensionsById,
      pointGroups,
      pointGroupsById,
    );
    if (qty <= 1) {
      cols.push({
        key: dim.id,
        dimensionId: dim.id,
        kind,
        headerId: linkedLabels.length > 0 ? `${baseId}-${linkedLabels[0]}` : baseId,
        instanceLabel: "",
        dimensionType: dimType,
        specPrimary,
        specSecondary,
        unit: dim.unit,
        isNumeric,
        dimension: dim,
      });
      return;
    }

    const assignedLabels = linkedLabels.slice(0, qty);
    let fallbackIndex = 0;
    for (let i = 0; i < qty; i += 1) {
      const slotNum = i + 1;
      const linked = assignedLabels[i];
      let headerId: string;
      let instanceLabel: string;
      if (linked !== undefined) {
        headerId = `${baseId}-${linked}`;
        instanceLabel = "";
      } else {
        fallbackIndex += 1;
        headerId = `${baseId}-${fallbackIndex}`;
        instanceLabel = `${slotNum}/${qty}`;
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
      dimension: dim,
    });
    return;
  }

  const skipPointLabels = kind === "gdt" && isFormOrProfileGdt(dim);
  const instanceLabels = skipPointLabels
    ? []
    : resolveInstanceLabels(dim, dimensionsById, pointGroups);
  for (let i = 1; i <= qty; i += 1) {
    cols.push({
      key: `${dim.id}#${i}`,
      dimensionId: dim.id,
      kind,
      headerId: `${baseId}-${i}`,
      instanceLabel: instanceLabels[i - 1] ?? `${i}/${qty}`,
      dimensionType: dimType,
      specPrimary,
      specSecondary,
      unit: dim.unit,
      isNumeric,
      dimension: dim,
    });
  }
}

/**
 * Generates horizontal measurement columns for a specific annotation kind from
 * an anchored (locked) review's dimensions.
 * - `linear`, `gdt`, `non_dimensional`: expands `quantity > 1` into `N` instance columns.
 * - `point`: excludes points linked ONLY to `linear` dimensions, defaults to 1 column per point,
 *   and expands Position-linked points into `X` / `Y` / `Z` columns when listed in `expandedPointAxisIds`.
 * - `note` and `datum` are excluded.
 */
export function buildMeasurementTemplateColumns(
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
  kind: MeasurableAnnotationKind,
  expandedPointAxisIds: readonly string[] = [],
): MeasurementColumnSpec[] {
  const dimensionsById = new Map(dimensions.map((d) => [d.id, d]));
  const pointGroupsById = new Map(pointGroups.map((g) => [g.id, g]));
  const pointParentLinks = buildPointParentLinks(dimensions, pointGroupsById);
  const expandedPointAxisSet = new Set(expandedPointAxisIds);
  const cols: MeasurementColumnSpec[] = [];
  for (const dim of dimensions) {
    if (getAnnotationKind(dim) !== kind) continue;
    appendDimensionMeasurementColumns(
      dim,
      kind,
      dimensionsById,
      pointGroups,
      pointGroupsById,
      pointParentLinks,
      expandedPointAxisSet,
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
  expandedPointAxisIds: readonly string[] = [],
): Record<MeasurableAnnotationKind, MeasurementColumnSpec[]> {
  const dimensionsById = new Map(dimensions.map((d) => [d.id, d]));
  const pointGroupsById = new Map(pointGroups.map((g) => [g.id, g]));
  const pointParentLinks = buildPointParentLinks(dimensions, pointGroupsById);
  const expandedPointAxisSet = new Set(expandedPointAxisIds);
  const result: Record<MeasurableAnnotationKind, MeasurementColumnSpec[]> = {
    linear: [],
    gdt: [],
    non_dimensional: [],
    point: [],
  };

  for (const dim of dimensions) {
    const kind = getAnnotationKind(dim);
    if (!isMeasurableKind(kind)) continue;
    appendDimensionMeasurementColumns(
      dim,
      kind,
      dimensionsById,
      pointGroups,
      pointGroupsById,
      pointParentLinks,
      expandedPointAxisSet,
      result[kind],
    );
  }

  return result;
}

export function countMeasurementColumnsByKind(
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[] = [],
  expandedPointAxisIds: readonly string[] = [],
): Record<MeasurableAnnotationKind, number> {
  const pointGroupsById = new Map(pointGroups.map((g) => [g.id, g]));
  const pointParentLinks = buildPointParentLinks(dimensions, pointGroupsById);
  const expandedPointAxisSet = new Set(expandedPointAxisIds);
  const counts: Record<MeasurableAnnotationKind, number> = {
    linear: 0,
    gdt: 0,
    non_dimensional: 0,
    point: 0,
  };
  for (const dim of dimensions) {
    const kind = getAnnotationKind(dim);
    if (!isMeasurableKind(kind)) continue;
    if (kind === "point") {
      const policy = getPointLinkPolicy(dim, pointParentLinks);
      if (!policy.includeInPointTab) continue;
      if (policy.supportsAxisExpansion && expandedPointAxisSet.has(dim.id)) {
        const pt = dim.point;
        let populated = 0;
        if ((pt?.x ?? "").trim().length > 0) populated += 1;
        if ((pt?.y ?? "").trim().length > 0) populated += 1;
        if ((pt?.z ?? "").trim().length > 0) populated += 1;
        counts.point += populated > 0 ? populated : 3;
      } else {
        counts.point += 1;
      }
    } else {
      counts[kind] += Math.max(1, Math.floor(dim.quantity || 1));
    }
  }
  return counts;
}

export function toggleMeasurementPointAxesExpansion(
  dataset: MeasurementDataset,
  pointDimensionId: string,
  timestamp?: string,
): MeasurementDataset {
  const existing = dataset.expandedPointAxisIds ?? [];
  const isExpanded = existing.includes(pointDimensionId);
  const nextIds = isExpanded
    ? existing.filter((id) => id !== pointDimensionId)
    : [...existing, pointDimensionId];
  return {
    ...dataset,
    updatedAt: timestamp ?? new Date().toISOString(),
    expandedPointAxisIds: nextIds,
  };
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
  annotationRevisionId: string;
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
    annotationRevisionId: params.annotationRevisionId,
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

export function duplicateMeasurementDataset(
  source: MeasurementDataset,
  existingDatasets: readonly MeasurementDataset[],
  idFactory: (prefix: string) => string = makeFreshId,
  timestamp?: string,
): MeasurementDataset {
  const now = timestamp ?? new Date().toISOString();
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
      values: { ...row.values },
    };
  });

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
    ...(source.expandedPointAxisIds && source.expandedPointAxisIds.length > 0
      ? { expandedPointAxisIds: [...source.expandedPointAxisIds] }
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
      if (spec.isNumeric && nextVal.trim().startsWith("=")) {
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

export function findMeasurementDatasetsForReview(
  datasets: readonly MeasurementDataset[] | undefined,
  drawingId: string,
  revisionId: string,
): MeasurementDataset[] {
  if (!datasets || datasets.length === 0) return [];
  return datasets.filter(
    (d) =>
      d.drawingId === drawingId && d.annotationRevisionId === revisionId,
  );
}

export function findMeasurementDatasetsForDrawing(
  datasets: readonly MeasurementDataset[] | undefined,
  drawingId: string,
): MeasurementDataset[] {
  if (!datasets || datasets.length === 0) return [];
  return datasets.filter((d) => d.drawingId === drawingId);
}

export function findLockedReviewsForPart(
  part: Part | null | undefined,
  drawings: readonly DrawingEntry[],
  dimensions: readonly Dimension[],
): LockedReviewOption[] {
  if (!part) return [];
  const drawingMap = new Map(drawings.map((d) => [d.id, d]));
  const options: LockedReviewOption[] = [];

  for (const drawingId of part.drawingIds) {
    const drw = drawingMap.get(drawingId);
    if (!drw) continue;
    const drawingLabel = drw.version?.trim() || drw.filename;
    for (const rev of drw.annotationRevisions ?? []) {
      if (!rev.locked) continue;
      const dimensionCount = dimensions.filter(
        (d) =>
          (d.drawingId ?? d.marker?.drawingId ?? null) === drw.id &&
          d.annotationRevisionId === rev.id,
      ).length;
      options.push({
        drawingId: drw.id,
        drawingLabel,
        revisionId: rev.id,
        revisionName: rev.name,
        lockedAt: rev.lockedAt,
        dimensionCount,
      });
    }
  }

  return options;
}

export function resolveRevisionById(
  drawings: readonly DrawingEntry[],
  drawingId: string,
  revisionId: string,
): { drawing: DrawingEntry; revision: AnnotationRevision } | null {
  const drawing = drawings.find((d) => d.id === drawingId);
  if (!drawing) return null;
  const revision = (drawing.annotationRevisions ?? []).find(
    (r) => r.id === revisionId,
  );
  if (!revision) return null;
  return { drawing, revision };
}
