import { describe, expect, it } from "vitest";
import type { Dimension, MeasurementSampleRow } from "../../types/project";
import type { MeasurementColumnSpec } from "../measurements";
import {
  CPK_HIGH_THRESHOLD,
  CPK_LOW_THRESHOLD,
  classifyCpkTier,
  computeCpkSummary,
  filterAndSortCpkSummaryRows,
} from "../cpkSummary";

function makeLinearSpec(
  key: string,
  headerId: string,
  nominal: string,
  upperTol: string,
  lowerTol: string,
): MeasurementColumnSpec {
  const dimension: Dimension = {
    id: `dim-${key}`,
    kind: "linear",
    balloonNumber: Number.parseInt(headerId, 10) || 1,
    name: headerId,
    dimensionType: "",
    nominal,
    upperTol,
    lowerTol,
    unit: "mm",
    quantity: 1,
    notes: "",
    marker: null,
    drawingId: "drw-1",
    annotsetId: "rev-1",
  };
  return {
    key,
    dimensionId: dimension.id,
    kind: "linear",
    headerId,
    instanceLabel: "",
    dimensionType: "",
    specPrimary: nominal,
    specSecondary: `+${upperTol} / -${lowerTol}`,
    unit: "mm",
    isNumeric: true,
    dimension,
  };
}

function makeTextReqSpec(key: string, headerId: string): MeasurementColumnSpec {
  const dimension: Dimension = {
    id: `dim-${key}`,
    kind: "requirement",
    balloonNumber: Number.parseInt(headerId, 10) || 1,
    name: headerId,
    dimensionType: "",
    nominal: "Visual pass",
    upperTol: "",
    lowerTol: "",
    unit: "",
    quantity: 1,
    notes: "",
    marker: null,
    drawingId: "drw-1",
    annotsetId: "rev-1",
  };
  return {
    key,
    dimensionId: dimension.id,
    kind: "requirement",
    headerId,
    instanceLabel: "",
    dimensionType: "",
    specPrimary: "Visual pass",
    specSecondary: "",
    unit: "",
    isNumeric: false,
    inputMode: "text",
    dimension,
  };
}

function makeRows(
  columnValues: Record<string, Array<string | undefined>>,
): MeasurementSampleRow[] {
  const keys = Object.keys(columnValues);
  const maxLen = Math.max(0, ...keys.map((k) => columnValues[k].length));
  const rows: MeasurementSampleRow[] = [];
  for (let i = 0; i < maxLen; i += 1) {
    const values: Record<string, string> = {};
    for (const k of keys) {
      const v = columnValues[k][i];
      if (v !== undefined) values[k] = v;
    }
    rows.push({
      id: `row-${i + 1}`,
      attributes: {},
      values,
    });
  }
  return rows;
}

describe("cpkSummary", () => {
  it("classifies Cpk tiers using 1.33 (4σ) and 1.00 thresholds", () => {
    expect(CPK_HIGH_THRESHOLD).toBe(1.33);
    expect(CPK_LOW_THRESHOLD).toBe(1.0);

    expect(classifyCpkTier(2.5)).toBe("capable");
    expect(classifyCpkTier(1.33)).toBe("capable");
    expect(classifyCpkTier(1.3299)).toBe("marginal");
    expect(classifyCpkTier(1.0)).toBe("marginal");
    expect(classifyCpkTier(0.9999)).toBe("incapable");
    expect(classifyCpkTier(-0.2)).toBe("incapable");
    expect(classifyCpkTier(null)).toBe("na");
    expect(classifyCpkTier(Number.NaN)).toBe("na");
    expect(classifyCpkTier(Number.POSITIVE_INFINITY)).toBe("na");
  });

  it("excludes N/A columns from capability ratio denominator", () => {
    // col-capable: nominal 10 ± 0.5 -> USL 10.5, LSL 9.5
    // values: [10.0, 10.02, 9.98, 10.01, 9.99] -> tiny stdDev -> Cpk >> 1.33
    // col-marginal: nominal 10 ± 0.5 -> USL 10.5, LSL 9.5
    // values: [10.15, 10.25, 10.10, 10.20, 10.18] -> mean ~ 10.176, stdDev ~ 0.056 -> CpkU ~ 1.9, wait let's pick exact values for ~1.15:
    // mean=10.15, stdDev=0.10 -> CpkU = (10.5 - 10.15) / 0.3 = 1.1667 (marginal)
    // col-incapable: mean=10.35, stdDev=0.15 -> CpkU = (10.5 - 10.35) / 0.45 = 0.33 (incapable)
    // col-na-few: only 1 sample -> Cpk null (N/A)
    // col-na-text: non-numeric requirement -> Cpk null (N/A)
    const cols = [
      makeLinearSpec("c1", "1", "10", "0.5", "0.5"),
      makeLinearSpec("c2", "2", "10", "0.5", "0.5"),
      makeLinearSpec("c3", "3", "10", "0.5", "0.5"),
      makeLinearSpec("c4", "4", "10", "0.5", "0.5"),
      makeTextReqSpec("c5", "5"),
    ];

    const rows = makeRows({
      c1: ["10.00", "10.02", "9.98", "10.01", "9.99"],
      c2: ["10.05", "10.25", "10.15", "10.05", "10.25"],
      c3: ["10.20", "10.50", "10.35", "10.20", "10.50"],
      c4: ["10.00"],
      c5: ["PASS", "PASS", "PASS", "PASS", "PASS"],
    });

    const summary = computeCpkSummary(cols, rows);
    expect(summary.totalCount).toBe(5);
    expect(summary.evaluatedCount).toBe(3);
    expect(summary.capableCount).toBe(1);
    expect(summary.marginalCount).toBe(1);
    expect(summary.incapableCount).toBe(1);
    expect(summary.naCount).toBe(2);

    expect(summary.capableRatio).toBeCloseTo(1 / 3, 6);
    expect(summary.marginalRatio).toBeCloseTo(1 / 3, 6);
    expect(summary.incapableRatio).toBeCloseTo(1 / 3, 6);
    expect(
      summary.capableRatio + summary.marginalRatio + summary.incapableRatio,
    ).toBeCloseTo(1, 6);

    expect(summary.rows.map((r) => r.tier)).toEqual([
      "capable",
      "marginal",
      "incapable",
      "na",
      "na",
    ]);
    expect(summary.rows[0].sampleCount).toBe(5);
    expect(summary.rows[3].sampleCount).toBe(1);
    expect(summary.rows[4].sampleCount).toBe(5);
  });

  it("handles all-N/A and empty column lists without NaN ratios", () => {
    const cols = [makeLinearSpec("c1", "1", "10", "0.5", "0.5")];
    const rows = makeRows({ c1: ["10.0"] });

    const allNa = computeCpkSummary(cols, rows);
    expect(allNa.totalCount).toBe(1);
    expect(allNa.evaluatedCount).toBe(0);
    expect(allNa.naCount).toBe(1);
    expect(allNa.capableRatio).toBe(0);
    expect(allNa.marginalRatio).toBe(0);
    expect(allNa.incapableRatio).toBe(0);

    const empty = computeCpkSummary([], rows);
    expect(empty.totalCount).toBe(0);
    expect(empty.evaluatedCount).toBe(0);
    expect(empty.naCount).toBe(0);
    expect(empty.rows).toEqual([]);
  });

  it("filters by tier and sorts by id, cpk, and sampleCount with nulls always last", () => {
    const cols = [
      makeLinearSpec("c1", "1", "10", "0.5", "0.5"),
      makeLinearSpec("c2", "2", "10", "0.5", "0.5"),
      makeLinearSpec("c3", "3", "10", "0.5", "0.5"),
      makeLinearSpec("c4", "4", "10", "0.5", "0.5"),
    ];
    const rows = makeRows({
      c1: ["10.00", "10.02", "9.98", "10.01", "9.99"], // capable
      c2: ["10.05", "10.25", "10.15", "10.05", "10.25"], // marginal
      c3: ["10.20", "10.50", "10.35", "10.20", "10.50"], // incapable
      c4: ["10.00"], // na
    });

    const summary = computeCpkSummary(cols, rows);

    const onlyMarginal = filterAndSortCpkSummaryRows(summary.rows, {
      tierFilter: "marginal",
      sortField: "id",
      sortDirection: "asc",
    });
    expect(onlyMarginal.map((r) => r.column.key)).toEqual(["c2"]);

    const onlyNa = filterAndSortCpkSummaryRows(summary.rows, {
      tierFilter: "na",
      sortField: "id",
      sortDirection: "asc",
    });
    expect(onlyNa.map((r) => r.column.key)).toEqual(["c4"]);

    const byCpkAsc = filterAndSortCpkSummaryRows(summary.rows, {
      tierFilter: "all",
      sortField: "cpk",
      sortDirection: "asc",
    });
    expect(byCpkAsc.map((r) => r.column.key)).toEqual(["c3", "c2", "c1", "c4"]);

    const byCpkDesc = filterAndSortCpkSummaryRows(summary.rows, {
      tierFilter: "all",
      sortField: "cpk",
      sortDirection: "desc",
    });
    expect(byCpkDesc.map((r) => r.column.key)).toEqual([
      "c1",
      "c2",
      "c3",
      "c4",
    ]);

    const byIdDesc = filterAndSortCpkSummaryRows(summary.rows, {
      tierFilter: "all",
      sortField: "id",
      sortDirection: "desc",
    });
    expect(byIdDesc.map((r) => r.column.key)).toEqual(["c4", "c3", "c2", "c1"]);
  });
});
