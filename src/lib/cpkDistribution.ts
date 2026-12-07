import type { MarkerPosition, MeasurementSampleRow } from "../types/project";
import type { MeasurementColumnSpec } from "./measurements";
import { resolveColumnSpecLimits } from "./cpkStats";

export interface CpkHistogramBin {
  x0: number;
  x1: number;
  count: number;
  isOutOfSpec: boolean;
}

export interface CpkCurvePoint {
  x: number;
  y: number;
}

export interface CpkDistributionData {
  sampleCount: number;
  samples: number[];
  mean: number | null;
  stdDev: number | null;
  nominal: number | null;
  usl: number | null;
  lsl: number | null;
  domainMin: number;
  domainMax: number;
  bins: CpkHistogramBin[];
  maxBinCount: number;
  curvePoints: CpkCurvePoint[];
  maxY: number;
}

const BOUNDARY_EPS = 1e-12;
const MIN_BINS = 5;
const MAX_BINS = 24;
const CURVE_SAMPLE_COUNT = 81;

function parseFiniteNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * Extracts finite numeric sample values for a measurement column.
 */
export function extractNumericColumnSamples(
  spec: MeasurementColumnSpec,
  rows: readonly MeasurementSampleRow[],
): number[] {
  if (!spec.isNumeric) return [];
  const nums: number[] = [];
  for (const row of rows) {
    const parsed = parseFiniteNumber(row.values[spec.key]);
    if (parsed !== null) nums.push(parsed);
  }
  return nums;
}

function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function computeFallbackDomain(anchors: readonly number[]): {
  domainMin: number;
  domainMax: number;
} {
  if (anchors.length === 0) {
    return { domainMin: 0, domainMax: 1 };
  }
  const rawMin = Math.min(...anchors);
  const rawMax = Math.max(...anchors);
  if (rawMax <= rawMin) {
    const span = Math.abs(rawMin) > 0 ? Math.abs(rawMin) * 0.1 : 1;
    return { domainMin: rawMin - span, domainMax: rawMax + span };
  }
  const pad = (rawMax - rawMin) * 0.08;
  return { domainMin: rawMin - pad, domainMax: rawMax + pad };
}

function isBinOutOfSpec(
  x0: number,
  x1: number,
  usl: number | null,
  lsl: number | null,
): boolean {
  const mid = (x0 + x1) / 2;
  if (usl !== null && mid > usl + BOUNDARY_EPS) return true;
  if (lsl !== null && mid < lsl - BOUNDARY_EPS) return true;
  return false;
}

/**
 * Computes histogram bins, normal bell-curve overlay points, and x/y domains
 * for a numeric measurement column.
 */
export function computeCpkDistribution(
  spec: MeasurementColumnSpec,
  rows: readonly MeasurementSampleRow[],
): CpkDistributionData {
  const samples = extractNumericColumnSamples(spec, rows);
  const nominal =
    spec.kind === "linear"
      ? parseFiniteNumber(spec.dimension.nominal)
      : null;
  const { usl, lsl } = resolveColumnSpecLimits(spec);

  const specAnchors: number[] = [];
  if (lsl !== null) specAnchors.push(lsl);
  if (nominal !== null) specAnchors.push(nominal);
  if (usl !== null) specAnchors.push(usl);

  if (samples.length === 0) {
    const { domainMin, domainMax } = computeFallbackDomain(specAnchors);
    return {
      sampleCount: 0,
      samples,
      mean: null,
      stdDev: null,
      nominal,
      usl,
      lsl,
      domainMin,
      domainMax,
      bins: [],
      maxBinCount: 0,
      curvePoints: [],
      maxY: 1,
    };
  }

  let min = samples[0];
  let max = samples[0];
  let sum = 0;
  for (const v of samples) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  const n = samples.length;
  const mean = sum / n;

  let stdDev: number | null = null;
  if (n >= 2) {
    let sqDiffSum = 0;
    for (const v of samples) {
      const d = v - mean;
      sqDiffSum += d * d;
    }
    stdDev = Math.sqrt(sqDiffSum / (n - 1));
  }

  const anchors = [min, max, ...specAnchors];
  if (stdDev !== null && stdDev > 0) {
    anchors.push(mean - 3.5 * stdDev, mean + 3.5 * stdDev);
  }
  const { domainMin, domainMax } = computeFallbackDomain(anchors);

  const bins: CpkHistogramBin[] = [];
  if (max === min) {
    const halfWidth =
      stdDev !== null && stdDev > 0
        ? stdDev * 0.5
        : Math.max(1e-4, (domainMax - domainMin) * 0.05);
    const x0 = min - halfWidth;
    const x1 = min + halfWidth;
    bins.push({
      x0,
      x1,
      count: n,
      isOutOfSpec: isBinOutOfSpec(x0, x1, usl, lsl),
    });
  } else {
    const sorted = [...samples].sort((a, b) => a - b);
    const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25);
    const fdWidth = iqr > 0 ? (2 * iqr) / Math.cbrt(n) : 0;
    const rawBinCount =
      fdWidth > 0
        ? Math.ceil((max - min) / fdWidth)
        : Math.ceil(Math.log2(n) + 1);
    const binCount = Math.max(MIN_BINS, Math.min(MAX_BINS, rawBinCount));
    const binWidth = (max - min) / binCount;

    const counts = new Array<number>(binCount).fill(0);
    for (const v of samples) {
      const idx = Math.min(
        binCount - 1,
        Math.max(0, Math.floor((v - min) / binWidth)),
      );
      counts[idx] += 1;
    }

    for (let i = 0; i < binCount; i += 1) {
      const x0 = min + i * binWidth;
      const x1 = i === binCount - 1 ? max : min + (i + 1) * binWidth;
      bins.push({
        x0,
        x1,
        count: counts[i],
        isOutOfSpec: isBinOutOfSpec(x0, x1, usl, lsl),
      });
    }
  }

  const maxBinCount = bins.reduce((m, b) => Math.max(m, b.count), 0);

  const curvePoints: CpkCurvePoint[] = [];
  if (stdDev !== null && stdDev > 0 && bins.length > 0) {
    const binWidth = bins[0].x1 - bins[0].x0;
    const scale = n * binWidth;
    const invSqrt2Pi = 1 / (stdDev * Math.sqrt(2 * Math.PI));
    const span = domainMax - domainMin;
    for (let i = 0; i < CURVE_SAMPLE_COUNT; i += 1) {
      const x = domainMin + (span * i) / (CURVE_SAMPLE_COUNT - 1);
      const z = (x - mean) / stdDev;
      const y = invSqrt2Pi * Math.exp(-0.5 * z * z) * scale;
      curvePoints.push({ x, y });
    }
  }

  const maxCurveY = curvePoints.reduce((m, p) => Math.max(m, p.y), 0);
  const maxY = Math.max(maxBinCount, maxCurveY, 1);

  return {
    sampleCount: n,
    samples,
    mean,
    stdDev,
    nominal,
    usl,
    lsl,
    domainMin,
    domainMax,
    bins,
    maxBinCount,
    curvePoints,
    maxY,
  };
}

/**
 * Computes a normalized [0, 1] viewport focus box around a dimension marker
 * (and any same-page linked markers) with surrounding drawing context padding.
 */
export function computeMarkerFocusRegion(
  marker: MarkerPosition,
  linkedMarkers: readonly MarkerPosition[] = [],
  paddingRatio = 1.2,
): { x: number; y: number; width: number; height: number } {
  let minX = marker.x;
  let minY = marker.y;
  let maxX = marker.x + marker.width;
  let maxY = marker.y + marker.height;

  for (const lm of linkedMarkers) {
    if (lm.drawingId !== marker.drawingId || lm.page !== marker.page) continue;
    minX = Math.min(minX, lm.x);
    minY = Math.min(minY, lm.y);
    maxX = Math.max(maxX, lm.x + lm.width);
    maxY = Math.max(maxY, lm.y + lm.height);
  }

  const rawW = Math.max(0.01, maxX - minX);
  const rawH = Math.max(0.01, maxY - minY);
  const padW = Math.max(0.08, rawW * paddingRatio);
  const padH = Math.max(0.06, rawH * paddingRatio);

  let x = Math.max(0, minX - padW);
  let y = Math.max(0, minY - padH);
  let right = Math.min(1, maxX + padW);
  let bottom = Math.min(1, maxY + padH);

  const minWidth = 0.16;
  const minHeight = 0.12;
  if (right - x < minWidth) {
    const deficit = minWidth - (right - x);
    x = Math.max(0, x - deficit / 2);
    right = Math.min(1, right + deficit / 2);
  }
  if (bottom - y < minHeight) {
    const deficit = minHeight - (bottom - y);
    y = Math.max(0, y - deficit / 2);
    bottom = Math.min(1, bottom + deficit / 2);
  }

  return {
    x,
    y,
    width: Math.max(0.01, right - x),
    height: Math.max(0.01, bottom - y),
  };
}
