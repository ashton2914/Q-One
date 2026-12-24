import type { MeasurementSampleRow } from "../types/project";
import type { MeasurementColumnSpec } from "./measurements";
import { computeColumnCpkStats, type ColumnCpkStats } from "./cpkStats";
import { extractNumericColumnSamples } from "./cpkDistribution";

export const CPK_HIGH_THRESHOLD = 1.33;
export const CPK_LOW_THRESHOLD = 1.0;
const CPK_BOUNDARY_EPS = 1e-12;

export type CpkTier = "capable" | "marginal" | "incapable" | "na";

export type CpkSummarySortField =
  | "id"
  | "cpk"
  | "cp"
  | "mean"
  | "stdDev"
  | "actualYield"
  | "estYield"
  | "sampleCount";

export interface CpkSummaryRow {
  column: MeasurementColumnSpec;
  index: number;
  sampleCount: number;
  stats: ColumnCpkStats;
  tier: CpkTier;
}

export interface CpkSummaryAggregation {
  rows: CpkSummaryRow[];
  totalCount: number;
  evaluatedCount: number;
  capableCount: number;
  marginalCount: number;
  incapableCount: number;
  naCount: number;
  capableRatio: number;
  marginalRatio: number;
  incapableRatio: number;
}

export function classifyCpkTier(cpk: number | null): CpkTier {
  if (cpk === null || !Number.isFinite(cpk)) return "na";
  if (cpk + CPK_BOUNDARY_EPS >= CPK_HIGH_THRESHOLD) return "capable";
  if (cpk + CPK_BOUNDARY_EPS >= CPK_LOW_THRESHOLD) return "marginal";
  return "incapable";
}

function countColumnSamples(
  spec: MeasurementColumnSpec,
  rows: readonly MeasurementSampleRow[],
): number {
  if (spec.isNumeric) {
    return extractNumericColumnSamples(spec, rows).length;
  }
  let count = 0;
  for (const row of rows) {
    if ((row.values[spec.key] ?? "").trim() !== "") {
      count += 1;
    }
  }
  return count;
}

/**
 * Aggregates CPK capability tiers and per-dimension statistics across all
 * in-scope dimension columns. Columns without a valid Cpk ("na") are counted
 * separately and excluded from the capability ratio denominator.
 */
export function computeCpkSummary(
  columns: readonly MeasurementColumnSpec[],
  rows: readonly MeasurementSampleRow[],
): CpkSummaryAggregation {
  const summaryRows: CpkSummaryRow[] = [];
  let capableCount = 0;
  let marginalCount = 0;
  let incapableCount = 0;
  let naCount = 0;

  for (let i = 0; i < columns.length; i += 1) {
    const column = columns[i];
    const stats = computeColumnCpkStats(column, rows);
    const tier = classifyCpkTier(stats.cpk);
    const sampleCount = countColumnSamples(column, rows);

    if (tier === "capable") capableCount += 1;
    else if (tier === "marginal") marginalCount += 1;
    else if (tier === "incapable") incapableCount += 1;
    else naCount += 1;

    summaryRows.push({
      column,
      index: i,
      sampleCount,
      stats,
      tier,
    });
  }

  const evaluatedCount = capableCount + marginalCount + incapableCount;

  return {
    rows: summaryRows,
    totalCount: columns.length,
    evaluatedCount,
    capableCount,
    marginalCount,
    incapableCount,
    naCount,
    capableRatio: evaluatedCount > 0 ? capableCount / evaluatedCount : 0,
    marginalRatio: evaluatedCount > 0 ? marginalCount / evaluatedCount : 0,
    incapableRatio: evaluatedCount > 0 ? incapableCount / evaluatedCount : 0,
  };
}

function getNumericSortValue(
  row: CpkSummaryRow,
  field: Exclude<CpkSummarySortField, "id">,
): number | null {
  if (field === "sampleCount") return row.sampleCount;
  return row.stats[field];
}

export function filterAndSortCpkSummaryRows(
  rows: readonly CpkSummaryRow[],
  options: {
    tierFilter: CpkTier | "all";
    sortField: CpkSummarySortField;
    sortDirection: "asc" | "desc";
  },
): CpkSummaryRow[] {
  const { tierFilter, sortField, sortDirection } = options;
  const filtered =
    tierFilter === "all" ? [...rows] : rows.filter((r) => r.tier === tierFilter);

  const dir = sortDirection === "asc" ? 1 : -1;

  filtered.sort((a, b) => {
    if (sortField === "id") {
      return (a.index - b.index) * dir;
    }

    const va = getNumericSortValue(a, sortField);
    const vb = getNumericSortValue(b, sortField);
    const aValid = va !== null && Number.isFinite(va);
    const bValid = vb !== null && Number.isFinite(vb);

    if (!aValid && !bValid) return a.index - b.index;
    if (!aValid) return 1;
    if (!bValid) return -1;

    if (va !== vb) {
      return (va - vb) * dir;
    }
    return a.index - b.index;
  });

  return filtered;
}
