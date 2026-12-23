import type {
  Dimension,
  MarkerPosition,
  MeasurementSampleRow,
} from "../types/project";
import type { MeasurementColumnSpec } from "./measurements";
import { getAnnotationKind } from "./annotations";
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
  normalized?: boolean;
  normalizable?: boolean;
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
  options: { normalized?: boolean } = {},
): CpkDistributionData {
  const normalized = Boolean(options.normalized);
  const norm = resolveToleranceNormalization(spec);
  const normalizable = norm !== null;
  const rawSamples = extractNumericColumnSamples(spec, rows);
  const rawNominal =
    spec.kind === "linear"
      ? parseFiniteNumber(spec.dimension.nominal)
      : null;
  const { usl: rawUsl, lsl: rawLsl } = resolveColumnSpecLimits(spec);

  const useNorm = normalized && norm !== null;
  const samples = useNorm ? rawSamples.map(norm.toNormalized) : rawSamples;
  const nominal = useNorm ? norm.nominalNorm : rawNominal;
  const usl = useNorm ? norm.uslNorm : rawUsl;
  const lsl = useNorm ? norm.lslNorm : rawLsl;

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
      normalized: useNorm,
      normalizable,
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
    normalized: useNorm,
    normalizable,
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

export interface PreviewFocusTarget {
  id: string;
  kind: "dimension" | "point" | "pointGroup" | "note";
  label: string;
  page: number;
  markers: MarkerPosition[];
}

function formatPointGroupLabel(
  pts: ReadonlyArray<{ label: string }>,
  customName?: string,
): string {
  const trimmed = customName?.trim();
  if (trimmed) return trimmed;
  if (pts.length <= 2) {
    return pts.map((p) => p.label).join(", ");
  }
  return `${pts[0].label}…+${pts.length - 1}`;
}

/**
 * Builds the ordered list of focusable targets for the Drawing Preview focus
 * cycle button: primary dimension -> joint definition sets -> ungrouped linked
 * points -> linked notes.
 */
export function buildPreviewFocusTargets(params: {
  dimension: Dimension;
  allDimensions: readonly Dimension[];
  linkedPointIds?: readonly string[];
}): PreviewFocusTarget[] {
  const { dimension, allDimensions, linkedPointIds } = params;
  const targets: PreviewFocusTarget[] = [];
  const dimsById = new Map(allDimensions.map((d) => [d.id, d]));

  if (dimension.marker) {
    const dimKind = getAnnotationKind(dimension);
    targets.push({
      id: dimension.id,
      kind: dimKind === "point" ? "point" : "dimension",
      label: dimension.name.trim() || `#${dimension.balloonNumber}`,
      page: dimension.marker.page,
      markers: [dimension.marker],
    });
  }

  const drawingId = dimension.marker?.drawingId ?? dimension.drawingId;
  const allowedPointIds = linkedPointIds ? new Set(linkedPointIds) : null;
  const seenPointIds = new Set<string>();

  for (const set of dimension.linkedPointSets ?? []) {
    if (set.pointIds.length === 0) continue;
    const ptsByPage = new Map<
      number,
      Array<{ id: string; label: string; marker: MarkerPosition }>
    >();
    for (const pid of set.pointIds) {
      if (pid === dimension.id) continue;
      if (allowedPointIds && !allowedPointIds.has(pid)) continue;
      const pt = dimsById.get(pid);
      if (!pt || getAnnotationKind(pt) !== "point" || !pt.marker) continue;
      if (drawingId && pt.marker.drawingId !== drawingId) continue;
      seenPointIds.add(pid);
      const list = ptsByPage.get(pt.marker.page) ?? [];
      list.push({
        id: pt.id,
        label: pt.name.trim() || `#${pt.balloonNumber}`,
        marker: pt.marker,
      });
      ptsByPage.set(pt.marker.page, list);
    }
    for (const [page, pts] of ptsByPage.entries()) {
      targets.push({
        id: `set:${set.id}:${page}`,
        kind: pts.length > 1 ? "pointGroup" : "point",
        label: formatPointGroupLabel(pts, set.name),
        page,
        markers: pts.map((p) => p.marker),
      });
    }
  }

  const pointIds = linkedPointIds ?? dimension.linkedPointIds ?? [];
  for (const pid of pointIds) {
    if (pid === dimension.id || seenPointIds.has(pid)) continue;
    const pt = dimsById.get(pid);
    if (!pt || getAnnotationKind(pt) !== "point" || !pt.marker) continue;
    if (drawingId && pt.marker.drawingId !== drawingId) continue;
    seenPointIds.add(pid);
    targets.push({
      id: `pt:${pt.id}`,
      kind: "point",
      label: pt.name.trim() || `#${pt.balloonNumber}`,
      page: pt.marker.page,
      markers: [pt.marker],
    });
  }

  for (const nid of dimension.linkedNoteIds ?? []) {
    const note = dimsById.get(nid);
    if (!note || getAnnotationKind(note) !== "note" || !note.marker) continue;
    if (drawingId && note.marker.drawingId !== drawingId) continue;
    targets.push({
      id: `note:${note.id}`,
      kind: "note",
      label: note.name.trim() || `#${note.balloonNumber}`,
      page: note.marker.page,
      markers: [note.marker],
    });
  }

  return targets;
}

/**
 * Computes a tight normalized [0, 1] viewport focus box around a single
 * PreviewFocusTarget so small markers, points, or notes are clearly legible.
 */
export function computeFocusTargetRegion(
  target: PreviewFocusTarget,
): { x: number; y: number; width: number; height: number } {
  const markers = target.markers;
  if (markers.length === 0) {
    return { x: 0, y: 0, width: 1, height: 1 };
  }

  let minX = markers[0].x;
  let minY = markers[0].y;
  let maxX = markers[0].x + markers[0].width;
  let maxY = markers[0].y + markers[0].height;

  for (let i = 1; i < markers.length; i += 1) {
    const m = markers[i];
    minX = Math.min(minX, m.x);
    minY = Math.min(minY, m.y);
    maxX = Math.max(maxX, m.x + m.width);
    maxY = Math.max(maxY, m.y + m.height);
  }

  const rawW = maxX - minX;
  const rawH = maxY - minY;
  const isSinglePoint = target.kind === "point" && rawW < 0.01 && rawH < 0.01;
  const padW = isSinglePoint ? 0.04 : Math.max(0.025, rawW * 0.45);
  const padH = isSinglePoint ? 0.035 : Math.max(0.02, rawH * 0.45);

  let x = Math.max(0, minX - padW);
  let y = Math.max(0, minY - padH);
  let right = Math.min(1, maxX + padW);
  let bottom = Math.min(1, maxY + padH);

  const minWidth = isSinglePoint ? 0.08 : 0.09;
  const minHeight = isSinglePoint ? 0.07 : 0.075;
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

export interface ToleranceNormTransform {
  toNormalized: (value: number) => number;
  lslNorm: number | null;
  nominalNorm: number | null;
  uslNorm: number | null;
}

/**
 * Resolves a linear tolerance-normalization transform mapping raw values into
 * `% of Tolerance` (`-100%` LSL / `0%` mid-or-nom / `+100%` USL, or `0%–100%`
 * for unilateral GD&T). Returns `null` when spec limits cannot be normalized.
 */
export function resolveToleranceNormalization(
  spec: MeasurementColumnSpec,
): ToleranceNormTransform | null {
  if (!spec.isNumeric) return null;
  const { usl, lsl } = resolveColumnSpecLimits(spec);
  const nominal =
    spec.kind === "linear"
      ? parseFiniteNumber(spec.dimension.nominal)
      : null;

  if (usl !== null && lsl !== null && usl > lsl) {
    const mid = (usl + lsl) / 2;
    const half = (usl - lsl) / 2;
    const toNormalized = (v: number) => ((v - mid) / half) * 100;
    return {
      toNormalized,
      lslNorm: -100,
      nominalNorm: nominal !== null ? toNormalized(nominal) : 0,
      uslNorm: 100,
    };
  }

  if (spec.kind === "gdt" && usl !== null && usl > 0) {
    return {
      toNormalized: (v: number) => (v / usl) * 100,
      lslNorm: 0,
      nominalNorm: null,
      uslNorm: 100,
    };
  }

  if (usl !== null && nominal !== null && usl > nominal) {
    const span = usl - nominal;
    return {
      toNormalized: (v: number) => ((v - nominal) / span) * 100,
      lslNorm: null,
      nominalNorm: 0,
      uslNorm: 100,
    };
  }

  if (lsl !== null && nominal !== null && nominal > lsl) {
    const span = nominal - lsl;
    return {
      toNormalized: (v: number) => ((v - nominal) / span) * 100,
      lslNorm: -100,
      nominalNorm: 0,
      uslNorm: null,
    };
  }

  return null;
}

export interface CpkBoxPlotSeries {
  spec: MeasurementColumnSpec;
  sampleCount: number;
  normalizable: boolean;
  min: number | null;
  max: number | null;
  q1: number | null;
  median: number | null;
  q3: number | null;
  mean: number | null;
  whiskerLow: number | null;
  whiskerHigh: number | null;
  outliers: Array<{ value: number; isOutOfSpec: boolean }>;
  lsl: number | null;
  nominal: number | null;
  usl: number | null;
}

export interface MultiBoxPlotData {
  series: CpkBoxPlotSeries[];
  normalized: boolean;
  domainMin: number;
  domainMax: number;
  sharedLsl: number | null;
  sharedNominal: number | null;
  sharedUsl: number | null;
}

function resolveCommonLimit(values: Array<number | null>): number | null {
  let first: number | null = null;
  for (const v of values) {
    if (v === null) return null;
    if (first === null) {
      first = v;
    } else if (Math.abs(v - first) > 1e-6) {
      return null;
    }
  }
  return first;
}

/**
 * Computes horizontal Tukey box plots (1.5×IQR whiskers + out-of-spec outliers)
 * for one or more measurement columns on a shared X-axis domain.
 */
export function computeMultiBoxPlots(
  specs: readonly MeasurementColumnSpec[],
  rows: readonly MeasurementSampleRow[],
  options: { normalized?: boolean } = {},
): MultiBoxPlotData {
  const normalized = Boolean(options.normalized);
  const series: CpkBoxPlotSeries[] = [];
  const anchors: number[] = [];

  for (const spec of specs) {
    const norm = resolveToleranceNormalization(spec);
    const normalizable = norm !== null;
    const rawSamples = spec.isNumeric
      ? extractNumericColumnSamples(spec, rows)
      : [];
    const { usl: rawUsl, lsl: rawLsl } = resolveColumnSpecLimits(spec);
    const rawNominal =
      spec.kind === "linear"
        ? parseFiniteNumber(spec.dimension.nominal)
        : null;

    if (normalized && !norm) {
      series.push({
        spec,
        sampleCount: rawSamples.length,
        normalizable: false,
        min: null,
        max: null,
        q1: null,
        median: null,
        q3: null,
        mean: null,
        whiskerLow: null,
        whiskerHigh: null,
        outliers: [],
        lsl: null,
        nominal: null,
        usl: null,
      });
      continue;
    }

    const transform = normalized && norm ? norm.toNormalized : (v: number) => v;
    const samples = rawSamples.map(transform);
    const lsl = normalized && norm ? norm.lslNorm : rawLsl;
    const nominal = normalized && norm ? norm.nominalNorm : rawNominal;
    const usl = normalized && norm ? norm.uslNorm : rawUsl;

    if (lsl !== null) anchors.push(lsl);
    if (nominal !== null) anchors.push(nominal);
    if (usl !== null) anchors.push(usl);

    if (samples.length === 0) {
      series.push({
        spec,
        sampleCount: 0,
        normalizable,
        min: null,
        max: null,
        q1: null,
        median: null,
        q3: null,
        mean: null,
        whiskerLow: null,
        whiskerHigh: null,
        outliers: [],
        lsl,
        nominal,
        usl,
      });
      continue;
    }

    const sorted = [...samples].sort((a, b) => a - b);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const q1 = quantile(sorted, 0.25);
    const median = quantile(sorted, 0.5);
    const q3 = quantile(sorted, 0.75);
    const mean = sorted.reduce((acc, v) => acc + v, 0) / sorted.length;

    const iqr = q3 - q1;
    const lowerFence = q1 - 1.5 * iqr;
    const upperFence = q3 + 1.5 * iqr;

    let whiskerLow = min;
    let whiskerHigh = max;
    const outliers: Array<{ value: number; isOutOfSpec: boolean }> = [];

    if (sorted.length >= 4 && iqr > 0) {
      const inliers = sorted.filter(
        (v) => v >= lowerFence - BOUNDARY_EPS && v <= upperFence + BOUNDARY_EPS,
      );
      if (inliers.length > 0) {
        whiskerLow = inliers[0];
        whiskerHigh = inliers[inliers.length - 1];
      }
      for (const v of sorted) {
        if (v < lowerFence - BOUNDARY_EPS || v > upperFence + BOUNDARY_EPS) {
          const isOutOfSpec =
            (usl !== null && v > usl + BOUNDARY_EPS) ||
            (lsl !== null && v < lsl - BOUNDARY_EPS);
          outliers.push({ value: v, isOutOfSpec });
        }
      }
    }

    anchors.push(min, max);
    series.push({
      spec,
      sampleCount: sorted.length,
      normalizable,
      min,
      max,
      q1,
      median,
      q3,
      mean,
      whiskerLow,
      whiskerHigh,
      outliers,
      lsl,
      nominal,
      usl,
    });
  }

  const { domainMin, domainMax } = computeFallbackDomain(anchors);
  const activeSeries = normalized
    ? series.filter((s) => s.normalizable)
    : series;
  const sharedLsl =
    activeSeries.length > 0
      ? resolveCommonLimit(activeSeries.map((s) => s.lsl))
      : null;
  const sharedNominal =
    activeSeries.length > 0
      ? resolveCommonLimit(activeSeries.map((s) => s.nominal))
      : null;
  const sharedUsl =
    activeSeries.length > 0
      ? resolveCommonLimit(activeSeries.map((s) => s.usl))
      : null;

  return {
    series,
    normalized,
    domainMin,
    domainMax,
    sharedLsl,
    sharedNominal,
    sharedUsl,
  };
}

export interface MultiCpkDistributionRow {
  spec: MeasurementColumnSpec;
  normalizable: boolean;
  sampleCount: number;
  mean: number | null;
  stdDev: number | null;
  lsl: number | null;
  nominal: number | null;
  usl: number | null;
  bins: CpkHistogramBin[];
  curvePoints: CpkCurvePoint[];
}

export interface MultiCpkDistributionData {
  rows: MultiCpkDistributionRow[];
  normalized: boolean;
  domainMin: number;
  domainMax: number;
  sharedMaxY: number;
  sharedLsl: number | null;
  sharedNominal: number | null;
  sharedUsl: number | null;
}

/**
 * Computes aligned multi-row histograms + normal bell curves sharing a single
 * X-axis domain and a single Y-axis height scale (`sharedMaxY`) for direct
 * side-by-side comparison.
 */
export function computeMultiCpkDistributions(
  specs: readonly MeasurementColumnSpec[],
  rows: readonly MeasurementSampleRow[],
  options: { normalized?: boolean } = {},
): MultiCpkDistributionData {
  const normalized = Boolean(options.normalized);
  const prepared: Array<{
    spec: MeasurementColumnSpec;
    normalizable: boolean;
    samples: number[];
    mean: number | null;
    stdDev: number | null;
    lsl: number | null;
    nominal: number | null;
    usl: number | null;
  }> = [];
  const anchors: number[] = [];

  for (const spec of specs) {
    const norm = resolveToleranceNormalization(spec);
    const normalizable = norm !== null;
    const rawSamples = spec.isNumeric
      ? extractNumericColumnSamples(spec, rows)
      : [];
    const { usl: rawUsl, lsl: rawLsl } = resolveColumnSpecLimits(spec);
    const rawNominal =
      spec.kind === "linear"
        ? parseFiniteNumber(spec.dimension.nominal)
        : null;

    if (normalized && !norm) {
      prepared.push({
        spec,
        normalizable: false,
        samples: [],
        mean: null,
        stdDev: null,
        lsl: null,
        nominal: null,
        usl: null,
      });
      continue;
    }

    const transform = normalized && norm ? norm.toNormalized : (v: number) => v;
    const samples = rawSamples.map(transform);
    const lsl = normalized && norm ? norm.lslNorm : rawLsl;
    const nominal = normalized && norm ? norm.nominalNorm : rawNominal;
    const usl = normalized && norm ? norm.uslNorm : rawUsl;

    if (lsl !== null) anchors.push(lsl);
    if (nominal !== null) anchors.push(nominal);
    if (usl !== null) anchors.push(usl);

    let mean: number | null = null;
    let stdDev: number | null = null;
    if (samples.length > 0) {
      let sum = 0;
      let min = samples[0];
      let max = samples[0];
      for (const v of samples) {
        sum += v;
        if (v < min) min = v;
        if (v > max) max = v;
      }
      mean = sum / samples.length;
      anchors.push(min, max);
      if (samples.length >= 2) {
        let sq = 0;
        for (const v of samples) {
          const d = v - mean;
          sq += d * d;
        }
        stdDev = Math.sqrt(sq / (samples.length - 1));
        if (stdDev > 0) {
          anchors.push(mean - 3.5 * stdDev, mean + 3.5 * stdDev);
        }
      }
    }

    prepared.push({
      spec,
      normalizable,
      samples,
      mean,
      stdDev,
      lsl,
      nominal,
      usl,
    });
  }

  const { domainMin, domainMax } = computeFallbackDomain(anchors);
  const binCount = 16;
  const span = Math.max(1e-12, domainMax - domainMin);
  const binWidth = span / binCount;

  let sharedMaxY = 1;
  const distRows: MultiCpkDistributionRow[] = [];

  for (const item of prepared) {
    if (item.samples.length === 0) {
      distRows.push({
        spec: item.spec,
        normalizable: item.normalizable,
        sampleCount: 0,
        mean: item.mean,
        stdDev: item.stdDev,
        lsl: item.lsl,
        nominal: item.nominal,
        usl: item.usl,
        bins: [],
        curvePoints: [],
      });
      continue;
    }

    const counts = new Array<number>(binCount).fill(0);
    for (const v of item.samples) {
      const idx = Math.min(
        binCount - 1,
        Math.max(0, Math.floor((v - domainMin) / binWidth)),
      );
      counts[idx] += 1;
    }

    const bins: CpkHistogramBin[] = [];
    for (let i = 0; i < binCount; i += 1) {
      const x0 = domainMin + i * binWidth;
      const x1 = i === binCount - 1 ? domainMax : domainMin + (i + 1) * binWidth;
      if (counts[i] > sharedMaxY) sharedMaxY = counts[i];
      bins.push({
        x0,
        x1,
        count: counts[i],
        isOutOfSpec: isBinOutOfSpec(x0, x1, item.usl, item.lsl),
      });
    }

    const curvePoints: CpkCurvePoint[] = [];
    if (item.mean !== null && item.stdDev !== null && item.stdDev > 0) {
      const scale = item.samples.length * binWidth;
      const invSqrt2Pi = 1 / (item.stdDev * Math.sqrt(2 * Math.PI));
      for (let i = 0; i < CURVE_SAMPLE_COUNT; i += 1) {
        const x = domainMin + (span * i) / (CURVE_SAMPLE_COUNT - 1);
        const z = (x - item.mean) / item.stdDev;
        const y = invSqrt2Pi * Math.exp(-0.5 * z * z) * scale;
        if (y > sharedMaxY) sharedMaxY = y;
        curvePoints.push({ x, y });
      }
    }

    distRows.push({
      spec: item.spec,
      normalizable: item.normalizable,
      sampleCount: item.samples.length,
      mean: item.mean,
      stdDev: item.stdDev,
      lsl: item.lsl,
      nominal: item.nominal,
      usl: item.usl,
      bins,
      curvePoints,
    });
  }

  const activeItems = normalized
    ? prepared.filter((p) => p.normalizable)
    : prepared;
  const sharedLsl =
    activeItems.length > 0
      ? resolveCommonLimit(activeItems.map((p) => p.lsl))
      : null;
  const sharedNominal =
    activeItems.length > 0
      ? resolveCommonLimit(activeItems.map((p) => p.nominal))
      : null;
  const sharedUsl =
    activeItems.length > 0
      ? resolveCommonLimit(activeItems.map((p) => p.usl))
      : null;

  return {
    rows: distRows,
    normalized,
    domainMin,
    domainMax,
    sharedMaxY,
    sharedLsl,
    sharedNominal,
    sharedUsl,
  };
}

/**
 * Builds deduplicated focus targets across multiple selected measurement columns
 * in order: parent dimension spec markers -> joint definition sets -> ungrouped
 * linked points -> linked notes.
 */
export function buildMultiPreviewFocusTargets(
  columns: readonly MeasurementColumnSpec[],
  allDimensions: readonly Dimension[],
): PreviewFocusTarget[] {
  const dimsById = new Map(allDimensions.map((d) => [d.id, d]));
  const targets: PreviewFocusTarget[] = [];
  const seenDimIds = new Set<string>();
  const seenSetKeys = new Set<string>();
  const seenPointIds = new Set<string>();
  const seenNoteIds = new Set<string>();

  for (const col of columns) {
    const dim = col.dimension;
    if (seenDimIds.has(dim.id)) continue;
    seenDimIds.add(dim.id);
    if (!dim.marker) continue;
    const dimKind = getAnnotationKind(dim);
    targets.push({
      id: dim.id,
      kind: dimKind === "point" ? "point" : "dimension",
      label: dim.name.trim() || `#${dim.balloonNumber}`,
      page: dim.marker.page,
      markers: [dim.marker],
    });
  }

  for (const col of columns) {
    const dim = col.dimension;
    const drawingId = dim.marker?.drawingId ?? dim.drawingId;
    const allowedPointIds = col.linkedPointIds
      ? new Set(col.linkedPointIds)
      : null;
    for (const set of dim.linkedPointSets ?? []) {
      if (set.pointIds.length === 0) continue;
      const ptsByPage = new Map<
        number,
        Array<{ id: string; label: string; marker: MarkerPosition }>
      >();
      for (const pid of set.pointIds) {
        if (pid === dim.id) continue;
        if (allowedPointIds && !allowedPointIds.has(pid)) continue;
        const pt = dimsById.get(pid);
        if (!pt || getAnnotationKind(pt) !== "point" || !pt.marker) continue;
        if (drawingId && pt.marker.drawingId !== drawingId) continue;
        seenPointIds.add(pid);
        const list = ptsByPage.get(pt.marker.page) ?? [];
        list.push({
          id: pt.id,
          label: pt.name.trim() || `#${pt.balloonNumber}`,
          marker: pt.marker,
        });
        ptsByPage.set(pt.marker.page, list);
      }
      for (const [page, pts] of ptsByPage.entries()) {
        const setKey = `${set.id}:${page}`;
        if (seenSetKeys.has(setKey)) continue;
        seenSetKeys.add(setKey);
        targets.push({
          id: `set:${set.id}:${page}`,
          kind: pts.length > 1 ? "pointGroup" : "point",
          label: formatPointGroupLabel(pts, set.name),
          page,
          markers: pts.map((p) => p.marker),
        });
      }
    }
  }

  for (const col of columns) {
    const dim = col.dimension;
    const drawingId = dim.marker?.drawingId ?? dim.drawingId;
    const pointIds = col.linkedPointIds ?? dim.linkedPointIds ?? [];
    for (const pid of pointIds) {
      if (pid === dim.id || seenPointIds.has(pid)) continue;
      const pt = dimsById.get(pid);
      if (!pt || getAnnotationKind(pt) !== "point" || !pt.marker) continue;
      if (drawingId && pt.marker.drawingId !== drawingId) continue;
      seenPointIds.add(pid);
      targets.push({
        id: `pt:${pt.id}`,
        kind: "point",
        label: pt.name.trim() || `#${pt.balloonNumber}`,
        page: pt.marker.page,
        markers: [pt.marker],
      });
    }
  }

  for (const col of columns) {
    const dim = col.dimension;
    const drawingId = dim.marker?.drawingId ?? dim.drawingId;
    for (const nid of dim.linkedNoteIds ?? []) {
      if (nid === dim.id || seenNoteIds.has(nid)) continue;
      const note = dimsById.get(nid);
      if (!note || getAnnotationKind(note) !== "note" || !note.marker) continue;
      if (drawingId && note.marker.drawingId !== drawingId) continue;
      seenNoteIds.add(nid);
      targets.push({
        id: `note:${note.id}`,
        kind: "note",
        label: note.name.trim() || `#${note.balloonNumber}`,
        page: note.marker.page,
        markers: [note.marker],
      });
    }
  }

  return targets;
}

/**
 * Builds deduplicated focus targets for a single MTD PDF figure (filtered to
 * `drawingId` and `page`) in order: primary dimension marker -> joint definition
 * sets -> ungrouped linked points -> linked notes.
 */
export function buildFigureFocusTargets(params: {
  dimension: Dimension | null;
  linkedPoints?: readonly Dimension[];
  linkedNotes?: readonly Dimension[];
  drawingId?: string | null;
  page?: number | null;
}): PreviewFocusTarget[] {
  const { dimension, linkedPoints = [], linkedNotes = [], drawingId, page } =
    params;
  if (!drawingId) return [];
  const targetPage = page ?? 1;
  const targets: PreviewFocusTarget[] = [];
  const seenIds = new Set<string>();

  const matchesFigure = (
    marker: MarkerPosition | null | undefined,
  ): marker is MarkerPosition =>
    Boolean(
      marker && marker.drawingId === drawingId && marker.page === targetPage,
    );

  if (dimension && matchesFigure(dimension.marker)) {
    seenIds.add(dimension.id);
    const dimKind = getAnnotationKind(dimension);
    targets.push({
      id: dimension.id,
      kind: dimKind === "point" ? "point" : "dimension",
      label: dimension.name.trim() || `#${dimension.balloonNumber}`,
      page: dimension.marker.page,
      markers: [dimension.marker],
    });
  }

  const linkedPointsById = new Map<string, Dimension>();
  for (const pt of linkedPoints) {
    if (getAnnotationKind(pt) !== "point" || !matchesFigure(pt.marker)) {
      continue;
    }
    linkedPointsById.set(pt.id, pt);
  }

  for (const set of dimension?.linkedPointSets ?? []) {
    if (set.pointIds.length === 0) continue;
    const pts: Array<{ id: string; label: string; marker: MarkerPosition }> =
      [];
    for (const pid of set.pointIds) {
      if (seenIds.has(pid)) continue;
      const pt = linkedPointsById.get(pid);
      if (!pt || !pt.marker) continue;
      seenIds.add(pid);
      pts.push({
        id: pt.id,
        label: pt.name.trim() || `#${pt.balloonNumber}`,
        marker: pt.marker,
      });
    }
    if (pts.length > 0) {
      targets.push({
        id: `set:${set.id}:${targetPage}`,
        kind: pts.length > 1 ? "pointGroup" : "point",
        label: formatPointGroupLabel(pts, set.name),
        page: targetPage,
        markers: pts.map((p) => p.marker),
      });
    }
  }

  for (const pt of linkedPoints) {
    if (
      seenIds.has(pt.id) ||
      getAnnotationKind(pt) !== "point" ||
      !matchesFigure(pt.marker)
    ) {
      continue;
    }
    seenIds.add(pt.id);
    targets.push({
      id: `pt:${pt.id}`,
      kind: "point",
      label: pt.name.trim() || `#${pt.balloonNumber}`,
      page: pt.marker.page,
      markers: [pt.marker],
    });
  }

  for (const note of linkedNotes) {
    if (
      seenIds.has(note.id) ||
      getAnnotationKind(note) !== "note" ||
      !matchesFigure(note.marker)
    ) {
      continue;
    }
    seenIds.add(note.id);
    targets.push({
      id: `note:${note.id}`,
      kind: "note",
      label: note.name.trim() || `#${note.balloonNumber}`,
      page: note.marker.page,
      markers: [note.marker],
    });
  }

  return targets;
}
