import type {
  Dimension,
  MeasurementDataset,
  MeasurementRequirementInputMode,
  MeasurementSampleRow,
  PointGroup,
} from "../types/project";
import {
  getAnnotationKind,
  getGdtSymbolGlyph,
  getMaterialConditionGlyph,
} from "./annotations";
import { formatTolerance, getAnnotationPage } from "./dimensions";
import {
  buildMeasurementColumnsByTab,
  findSupplementalColumnKeysForDimension,
  type MeasurableAnnotationKind,
  type MeasurementColumnSpec,
  type MeasurementColumnTab,
} from "./measurements";

export type PrimaryMeasurableKind = Exclude<MeasurableAnnotationKind, "point">;

export const PRIMARY_MEASURABLE_KINDS: readonly PrimaryMeasurableKind[] = [
  "linear",
  "gdt",
  "requirement",
] as const;

export type ScopeStatusFilter = "all" | "included" | "excluded" | "has_data";

export const SCOPE_UNASSIGNED_PAGE = -1;

export interface MeasurementScopeItem {
  /** Exact column key matching MeasurementColumnSpec.key (e.g. `dim-1` or `dim-1#2`). */
  key: string;
  headerId: string;
  instanceLabel: string;
  dimension: Dimension;
  kind: PrimaryMeasurableKind;
  dimensionType: string;
  page: number | null;
  specSummary: string;
  supplementalCount: number;
  hasData: boolean;
}

export interface MeasurementScopeFilter {
  kinds: ReadonlySet<PrimaryMeasurableKind>;
  dimensionTypes: ReadonlySet<string>;
  pages: ReadonlySet<number>;
  status: ScopeStatusFilter;
  query: string;
}

function formatScopeSpecSummary(
  dim: Dimension,
  kind: PrimaryMeasurableKind,
): string {
  if (kind === "linear") {
    const nominal = dim.nominal.trim() || "—";
    const tol = formatTolerance(dim.upperTol, dim.lowerTol);
    const unit = dim.unit ? ` ${dim.unit}` : "";
    return tol === "—" ? `${nominal}${unit}` : `${nominal} ${tol}${unit}`;
  }
  if (kind === "gdt") {
    const gdt = dim.gdt;
    if (!gdt) return "—";
    const sym = getGdtSymbolGlyph(gdt.symbol);
    const dia = gdt.diameterZone ? "Ø" : "";
    const tol = gdt.tolerance.trim() || "—";
    const mc = getMaterialConditionGlyph(gdt.materialCondition);
    const datums = gdt.datums
      .filter((d) => d.datum.trim().length > 0)
      .map(
        (d) =>
          `${d.datum.trim()}${getMaterialConditionGlyph(d.materialCondition)}`,
      )
      .join(" | ");
    const base = `${sym} ${dia}${tol}${mc}`.trim();
    return datums ? `${base} [${datums}]` : base;
  }
  return dim.notes.trim() || dim.nominal.trim() || "—";
}

function collectNonEmptyRowKeys(
  rows: readonly MeasurementSampleRow[],
): Set<string> {
  const nonEmptyKeys = new Set<string>();
  for (const row of rows) {
    for (const [key, value] of Object.entries(row.values)) {
      if (value.trim().length > 0) {
        nonEmptyKeys.add(key);
      }
    }
  }
  return nonEmptyKeys;
}

/**
 * Checks whether a measurement column is excluded by either its exact column key
 * or a legacy dimension-level ID.
 */
export function isMeasurementColumnExcluded(
  col: Pick<MeasurementColumnSpec, "key" | "dimensionId">,
  excludedSet: ReadonlySet<string>,
): boolean {
  return excludedSet.has(col.key) || excludedSet.has(col.dimensionId);
}

/**
 * Resolves the set of excluded column keys (expanding any legacy dimension-level
 * IDs in `rawExcluded` to all matching column keys in `columns`).
 */
export function resolveExcludedColumnKeySet(
  columns: readonly Pick<MeasurementColumnSpec, "key" | "dimensionId">[],
  rawExcluded?: readonly string[],
): Set<string> {
  if (!rawExcluded || rawExcluded.length === 0) return new Set();
  const rawSet = new Set(rawExcluded);
  const resolved = new Set<string>();
  for (const col of columns) {
    if (isMeasurementColumnExcluded(col, rawSet)) {
      resolved.add(col.key);
    }
  }
  return resolved;
}

/**
 * Builds the Scope checklist items 1-to-1 with the `Dimensions` table columns
 * (expanded per instance, sorted identically to `Dimensions`).
 */
export function buildMeasurementScopeItems(
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
  rows: readonly MeasurementSampleRow[],
): MeasurementScopeItem[] {
  const columnsByTab = buildMeasurementColumnsByTab(dimensions, pointGroups);
  const nonEmptyKeys = collectNonEmptyRowKeys(rows);

  const suppKeysByDimId = new Map<string, string[]>();
  const unlinkedAxisKeysBySlotKey = new Map<string, string[]>();

  for (const suppCol of columnsByTab.supplemental) {
    const slotMatch = suppCol.key.match(/^(.+?):[xyz]$/);
    if (slotMatch && suppCol.dimensionId === slotMatch[1].replace(/#\d+$/, "")) {
      const slotKey = slotMatch[1];
      let list = unlinkedAxisKeysBySlotKey.get(slotKey);
      if (!list) {
        list = [];
        unlinkedAxisKeysBySlotKey.set(slotKey, list);
      }
      list.push(suppCol.key);
    }
  }

  for (const col of columnsByTab.dimensions) {
    if (col.kind !== "gdt") continue;
    if (!suppKeysByDimId.has(col.dimensionId)) {
      suppKeysByDimId.set(
        col.dimensionId,
        findSupplementalColumnKeysForDimension(
          col.dimension,
          columnsByTab.supplemental,
          pointGroups,
        ),
      );
    }
  }

  return columnsByTab.dimensions.map((col) => {
    const kind = col.kind as PrimaryMeasurableKind;
    const slotAxisKeys = unlinkedAxisKeysBySlotKey.get(col.key);
    const linkedSuppKeys =
      col.kind === "gdt" ? (suppKeysByDimId.get(col.dimensionId) ?? []) : [];
    const relevantSuppKeys = slotAxisKeys ?? linkedSuppKeys;

    let hasData = nonEmptyKeys.has(col.key);
    if (!hasData && relevantSuppKeys.length > 0) {
      for (const suppKey of relevantSuppKeys) {
        if (nonEmptyKeys.has(suppKey)) {
          hasData = true;
          break;
        }
      }
    }

    return {
      key: col.key,
      headerId: col.headerId,
      instanceLabel: col.instanceLabel,
      dimension: col.dimension,
      kind,
      dimensionType: col.dimensionType,
      page: getAnnotationPage(col.dimension),
      specSummary: formatScopeSpecSummary(col.dimension, kind),
      supplementalCount: relevantSuppKeys.length,
      hasData,
    };
  });
}

/**
 * Computes both the full (unscoped) and active (scoped) `Dimensions` + `Supplemental`
 * column lists without ever mutating `dataset.rows`.
 * - Excluding a column key hides ONLY that column in `Dimensions`.
 * - `Supplemental` points/axes are automatically derived from the remaining in-scope GD&T columns.
 */
export function filterMeasurementColumnsByScope(
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
  excludedKeys?: readonly string[],
  requirementColumnModes?: Readonly<
    Record<string, MeasurementRequirementInputMode>
  >,
): {
  scoped: Record<MeasurementColumnTab, MeasurementColumnSpec[]>;
  full: Record<MeasurementColumnTab, MeasurementColumnSpec[]>;
} {
  const full = buildMeasurementColumnsByTab(
    dimensions,
    pointGroups,
    requirementColumnModes,
  );
  if (!excludedKeys || excludedKeys.length === 0) {
    return { scoped: full, full };
  }

  const excludedSet = new Set(excludedKeys);
  const scopedDimensionsCols = full.dimensions.filter(
    (col) => !isMeasurementColumnExcluded(col, excludedSet),
  );

  const activeDimIds = new Set(
    scopedDimensionsCols.map((col) => col.dimensionId),
  );
  const activeDimsForSupp = dimensions.filter(
    (dim) => getAnnotationKind(dim) === "point" || activeDimIds.has(dim.id),
  );
  const suppCandidates = buildMeasurementColumnsByTab(
    activeDimsForSupp,
    pointGroups,
    requirementColumnModes,
  ).supplemental;

  const scopedSupplementalCols = suppCandidates.filter((suppCol) => {
    const slotMatch = suppCol.key.match(/^(.+?):[xyz]$/);
    if (!slotMatch) return true;
    const slotKey = slotMatch[1];
    // For unlinked Position GD&T axes (`dimId:x` or `dimId#2:x`), check if that slot is excluded.
    const slotBaseDimId = slotKey.replace(/#\d+$/, "");
    if (suppCol.dimensionId === slotBaseDimId && excludedSet.has(slotKey)) {
      return false;
    }
    return true;
  });

  return {
    scoped: {
      dimensions: scopedDimensionsCols,
      supplemental: scopedSupplementalCols,
    },
    full,
  };
}

function normalizeExcludedKeys(
  excludedKeys: Iterable<string>,
  allColumnKeys: readonly string[],
): string[] {
  const excludedSet = new Set(excludedKeys);
  const normalized: string[] = [];
  for (const key of allColumnKeys) {
    if (excludedSet.has(key)) {
      normalized.push(key);
    }
  }
  return normalized;
}

/**
 * Computes the next `excludedDimensionIds` list after a bulk scope action:
 * - `"set"`: include ONLY `targetKeys` (exclude everything else in `allColumnKeys`).
 * - `"include"`: remove `targetKeys` from `currentExcludedKeys`.
 * - `"exclude"`: add `targetKeys` to `currentExcludedKeys`.
 */
export function applyScopeMutation(
  currentExcludedKeys: readonly string[],
  allColumnKeys: readonly string[],
  targetKeys: readonly string[],
  mode: "set" | "include" | "exclude",
): string[] {
  if (mode === "set") {
    const targetSet = new Set(targetKeys);
    return allColumnKeys.filter((key) => !targetSet.has(key));
  }
  const next = new Set(currentExcludedKeys);
  if (mode === "include") {
    for (const key of targetKeys) {
      next.delete(key);
    }
  } else {
    for (const key of targetKeys) {
      next.add(key);
    }
  }
  return normalizeExcludedKeys(next, allColumnKeys);
}

/**
 * Updates `dataset.excludedDimensionIds` (storing exact column keys) without ever
 * modifying `dataset.rows`. Returns the original `dataset` reference if unchanged.
 */
export function setMeasurementDatasetExcludedIds(
  dataset: MeasurementDataset,
  excludedKeys: readonly string[],
  validColumns: readonly Pick<MeasurementColumnSpec, "key" | "dimensionId">[],
  timestamp?: string,
): MeasurementDataset {
  const validKeys = validColumns.map((c) => c.key);
  const normalized = normalizeExcludedKeys(excludedKeys, validKeys);
  const currentResolved = resolveExcludedColumnKeySet(
    validColumns,
    dataset.excludedDimensionIds,
  );
  const current = normalizeExcludedKeys(currentResolved, validKeys);
  if (
    normalized.length === current.length &&
    normalized.every((key, idx) => key === current[idx])
  ) {
    return dataset;
  }
  return {
    ...dataset,
    updatedAt: timestamp ?? new Date().toISOString(),
    excludedDimensionIds: normalized.length > 0 ? normalized : undefined,
  };
}

/**
 * Filters scope checklist items by facet selections, status, and search query.
 */
export function filterScopeItems(
  items: readonly MeasurementScopeItem[],
  excludedSet: ReadonlySet<string>,
  filter: MeasurementScopeFilter,
): MeasurementScopeItem[] {
  const q = filter.query.trim().toLowerCase();
  return items.filter((item) => {
    if (filter.kinds.size > 0 && !filter.kinds.has(item.kind)) {
      return false;
    }
    if (
      filter.dimensionTypes.size > 0 &&
      !filter.dimensionTypes.has(item.dimensionType)
    ) {
      return false;
    }
    if (filter.pages.size > 0) {
      const pageKey = item.page ?? SCOPE_UNASSIGNED_PAGE;
      if (!filter.pages.has(pageKey)) {
        return false;
      }
    }
    const isExcluded = excludedSet.has(item.key);
    if (filter.status === "included" && isExcluded) return false;
    if (filter.status === "excluded" && !isExcluded) return false;
    if (filter.status === "has_data" && !item.hasData) return false;

    if (q.length > 0) {
      const haystack = `${item.headerId} ${item.instanceLabel} ${item.dimensionType} ${item.specSummary} ${item.dimension.notes}`.toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }
    return true;
  });
}
