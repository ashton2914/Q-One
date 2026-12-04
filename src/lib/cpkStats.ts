import type { MeasurementSampleRow } from "../types/project";
import type { MeasurementColumnSpec } from "./measurements";

export interface ColumnSpecLimits {
  usl: number | null;
  lsl: number | null;
}

export type FaiJudgment = "PASS" | "ALERT" | "REJECT";

export interface ColumnCpkStats {
  max: number | null;
  min: number | null;
  mean: number | null;
  stdDev: number | null;
  cp: number | null;
  cpkU: number | null;
  cpkL: number | null;
  cpk: number | null;
  actualYield: number | null;
  estYield: number | null;
  maxTolPct: number | null;
  minTolPct: number | null;
  faiJudgment: FaiJudgment | null;
}

export const CPK_STAT_ROW_KEYS = [
  "max",
  "min",
  "mean",
  "stdDev",
  "cp",
  "cpkU",
  "cpkL",
  "cpk",
  "actualYield",
  "estYield",
] as const;

export const FAI_STAT_ROW_KEYS = [
  "max",
  "min",
  "mean",
  "stdDev",
  "maxTolPct",
  "minTolPct",
  "faiJudgment",
] as const;

export const GENERAL_STAT_ROW_KEYS = [
  "max",
  "min",
  "mean",
  "stdDev",
] as const;

export type CpkStatRowKey = (typeof CPK_STAT_ROW_KEYS)[number];
export type SummaryStatRowKey =
  | CpkStatRowKey
  | (typeof FAI_STAT_ROW_KEYS)[number];

const BOUNDARY_EPS = 1e-12;
const ALERT_THRESHOLD = 0.65;

function parseFiniteNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * Resolves numeric USL / LSL from a measurement column's dimension specification.
 * Follows Q-One's tolerance sign convention:
 * - `upperTol` ("0.20" -> +0.20, "-0.10" -> -0.10)
 * - `lowerTol` ("0.20" -> -0.20, "-0.05" -> +0.05)
 */
export function resolveColumnSpecLimits(
  spec: MeasurementColumnSpec,
): ColumnSpecLimits {
  const { dimension } = spec;

  if (spec.kind === "linear") {
    const nominal = parseFiniteNumber(dimension.nominal);
    if (nominal === null) return { usl: null, lsl: null };

    const upper = parseFiniteNumber(dimension.upperTol);
    const lower = parseFiniteNumber(dimension.lowerTol);
    return {
      usl: upper !== null ? nominal + upper : null,
      lsl: lower !== null ? nominal - lower : null,
    };
  }

  if (spec.kind === "gdt") {
    const gdtTol = parseFiniteNumber(dimension.gdt?.tolerance);
    if (gdtTol === null || gdtTol < 0) return { usl: null, lsl: null };
    return { usl: gdtTol, lsl: null };
  }

  return { usl: null, lsl: null };
}

/**
 * Standard normal cumulative distribution function Φ(z) using Abramowitz & Stegun
 * rational approximation (max error < 7.5e-8).
 */
export function normalCdf(z: number): number {
  if (!Number.isFinite(z)) return z > 0 ? 1 : 0;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

function emptyStats(): ColumnCpkStats {
  return {
    max: null,
    min: null,
    mean: null,
    stdDev: null,
    cp: null,
    cpkU: null,
    cpkL: null,
    cpk: null,
    actualYield: null,
    estYield: null,
    maxTolPct: null,
    minTolPct: null,
    faiJudgment: null,
  };
}

function computeFaiToleranceAndJudgment(
  spec: MeasurementColumnSpec,
  max: number,
  min: number,
  usl: number | null,
  lsl: number | null,
): {
  maxTolPct: number | null;
  minTolPct: number | null;
  faiJudgment: FaiJudgment | null;
} {
  if (usl !== null && lsl !== null && usl > lsl) {
    const mid = (usl + lsl) / 2;
    const half = (usl - lsl) / 2;
    const maxTolPct = (max - mid) / half;
    const minTolPct = (min - mid) / half;
    const worst = Math.max(Math.abs(maxTolPct), Math.abs(minTolPct));
    const faiJudgment: FaiJudgment =
      !isWithinSpec(max, usl, lsl) || !isWithinSpec(min, usl, lsl)
        ? "REJECT"
        : worst > ALERT_THRESHOLD + BOUNDARY_EPS
          ? "ALERT"
          : "PASS";
    return { maxTolPct, minTolPct, faiJudgment };
  }

  if (spec.kind === "gdt" && usl !== null && usl > 0) {
    const maxTolPct = max / usl;
    const minTolPct = min / usl;
    const faiJudgment: FaiJudgment =
      max > usl + BOUNDARY_EPS
        ? "REJECT"
        : maxTolPct > ALERT_THRESHOLD + BOUNDARY_EPS
          ? "ALERT"
          : "PASS";
    return { maxTolPct, minTolPct, faiJudgment };
  }

  const nominal = parseFiniteNumber(spec.dimension.nominal);
  if (usl !== null && nominal !== null && usl > nominal) {
    const maxTolPct = (max - nominal) / (usl - nominal);
    const minTolPct = (min - nominal) / (usl - nominal);
    const faiJudgment: FaiJudgment =
      max > usl + BOUNDARY_EPS
        ? "REJECT"
        : maxTolPct > ALERT_THRESHOLD + BOUNDARY_EPS
          ? "ALERT"
          : "PASS";
    return { maxTolPct, minTolPct, faiJudgment };
  }

  if (lsl !== null && nominal !== null && nominal > lsl) {
    const maxTolPct = (max - nominal) / (nominal - lsl);
    const minTolPct = (min - nominal) / (nominal - lsl);
    const faiJudgment: FaiJudgment =
      min < lsl - BOUNDARY_EPS
        ? "REJECT"
        : minTolPct < -ALERT_THRESHOLD - BOUNDARY_EPS
          ? "ALERT"
          : "PASS";
    return { maxTolPct, minTolPct, faiJudgment };
  }

  return { maxTolPct: null, minTolPct: null, faiJudgment: null };
}

function isWithinSpec(
  val: number,
  usl: number | null,
  lsl: number | null,
): boolean {
  if (usl !== null && val > usl + BOUNDARY_EPS) return false;
  if (lsl !== null && val < lsl - BOUNDARY_EPS) return false;
  return true;
}

/**
 * Computes sample statistics, capability indices (Cp, CpkU, CpkL, Cpk),
 * actual yield, and normal-distribution estimated yield for a measurement column.
 */
export function computeColumnCpkStats(
  spec: MeasurementColumnSpec,
  rows: readonly MeasurementSampleRow[],
): ColumnCpkStats {
  if (spec.kind === "non_dimensional" && spec.inputMode === "boolean") {
    let passCount = 0;
    let failCount = 0;
    for (const row of rows) {
      const val = (row.values[spec.key] ?? "").trim().toUpperCase();
      if (val === "PASS") {
        passCount += 1;
      } else if (val === "FAIL") {
        failCount += 1;
      }
    }
    const totalCount = passCount + failCount;
    return {
      ...emptyStats(),
      actualYield: totalCount > 0 ? passCount / totalCount : null,
      faiJudgment:
        totalCount === 0 ? null : failCount > 0 ? "REJECT" : "PASS",
    };
  }

  if (!spec.isNumeric) {
    return emptyStats();
  }

  const nums: number[] = [];
  for (const row of rows) {
    const parsed = parseFiniteNumber(row.values[spec.key]);
    if (parsed !== null) nums.push(parsed);
  }

  const n = nums.length;
  if (n === 0) return emptyStats();

  let max = nums[0];
  let min = nums[0];
  let sum = 0;
  for (const v of nums) {
    if (v > max) max = v;
    if (v < min) min = v;
    sum += v;
  }
  const mean = sum / n;

  const { usl, lsl } = resolveColumnSpecLimits(spec);
  const hasAnyLimit = usl !== null || lsl !== null;
  const { maxTolPct, minTolPct, faiJudgment } = computeFaiToleranceAndJudgment(
    spec,
    max,
    min,
    usl,
    lsl,
  );

  let actualYield: number | null = null;
  if (hasAnyLimit) {
    let passCount = 0;
    for (const v of nums) {
      if (isWithinSpec(v, usl, lsl)) passCount += 1;
    }
    actualYield = passCount / n;
  }

  if (n < 2) {
    return {
      max,
      min,
      mean,
      stdDev: null,
      cp: null,
      cpkU: null,
      cpkL: null,
      cpk: null,
      actualYield,
      estYield: null,
      maxTolPct,
      minTolPct,
      faiJudgment,
    };
  }

  let sqDiffSum = 0;
  for (const v of nums) {
    const d = v - mean;
    sqDiffSum += d * d;
  }
  const stdDev = Math.sqrt(sqDiffSum / (n - 1));

  if (stdDev === 0) {
    const estYield = hasAnyLimit
      ? isWithinSpec(mean, usl, lsl)
        ? 1
        : 0
      : null;
    return {
      max,
      min,
      mean,
      stdDev: 0,
      cp: null,
      cpkU: null,
      cpkL: null,
      cpk: null,
      actualYield,
      estYield,
      maxTolPct,
      minTolPct,
      faiJudgment,
    };
  }

  const cp =
    usl !== null && lsl !== null ? (usl - lsl) / (6 * stdDev) : null;
  const cpkU = usl !== null ? (usl - mean) / (3 * stdDev) : null;
  const cpkL = lsl !== null ? (mean - lsl) / (3 * stdDev) : null;
  const cpk =
    cpkU !== null && cpkL !== null
      ? Math.min(cpkU, cpkL)
      : (cpkU ?? cpkL ?? null);

  let estYield: number | null = null;
  if (usl !== null && lsl !== null) {
    estYield = Math.max(
      0,
      Math.min(
        1,
        normalCdf((usl - mean) / stdDev) - normalCdf((lsl - mean) / stdDev),
      ),
    );
  } else if (usl !== null) {
    estYield = normalCdf((usl - mean) / stdDev);
  } else if (lsl !== null) {
    estYield = 1 - normalCdf((lsl - mean) / stdDev);
  }

  return {
    max,
    min,
    mean,
    stdDev,
    cp,
    cpkU,
    cpkL,
    cpk,
    actualYield,
    estYield,
    maxTolPct,
    minTolPct,
    faiJudgment,
  };
}

export function formatCpkStatValue(
  key: SummaryStatRowKey,
  stats: ColumnCpkStats,
): string {
  if (key === "faiJudgment") {
    return stats.faiJudgment ?? "—";
  }
  const val = stats[key];
  if (val === null || !Number.isFinite(val)) return "—";
  if (key === "actualYield" || key === "estYield") {
    return `${(val * 100).toFixed(2)}%`;
  }
  if (key === "maxTolPct" || key === "minTolPct") {
    return `${(val * 100).toFixed(1)}%`;
  }
  if (key === "cp" || key === "cpkU" || key === "cpkL" || key === "cpk") {
    return val.toFixed(2);
  }
  return Number(val.toFixed(4)).toString();
}
