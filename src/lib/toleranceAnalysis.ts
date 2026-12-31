import type {
  Dimension,
  DrawingEntry,
  MeasurementDataset,
  Part,
  PointGroup,
  ToleranceAnalysis,
  ToleranceAnalysisCase,
  ToleranceAnnotsetRef,
  ToleranceAnalysisMethod,
  ToleranceContributor,
  ToleranceDistributionType,
  ToleranceMeasurementAggregation,
  ToleranceTaInputMode,
} from "../types/project";
import { getAnnotationKind } from "./annotations";
import { computeColumnCpkStats, normalCdf } from "./cpkStats";
import { buildMeasurementColumnsByKind, type MeasurementColumnSpec } from "./measurements";
import { resolveLatestAnnotsetId } from "./annotsets";
import { resolveLatestDrawingId } from "./partTree";

const EPS = 1e-12;
const PASS_EPS = 1e-9;

export const TOLERANCE_METHODS: readonly ToleranceAnalysisMethod[] = [
  "rss",
  "worst_case",
  "modified_rss",
  "monte_carlo",
] as const;

export const TOLERANCE_DISTRIBUTIONS: readonly ToleranceDistributionType[] = [
  "normal",
  "uniform",
  "triangular",
] as const;

export const DEFAULT_TARGET_SIGMA = 3;
export const DEFAULT_MODIFIED_RSS_FACTOR = 1.5;
export const DEFAULT_MONTE_CARLO_SAMPLES = 50000;
export const MIN_MONTE_CARLO_SAMPLES = 1000;
export const MAX_MONTE_CARLO_SAMPLES = 200000;

function generateId(prefix = "ta"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function parseNumericValue(raw: string | undefined | null): number | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parses `lowerTol` supporting both signed deviation strings (e.g. "-0.15", "+0.05")
 * and unsigned magnitude strings (e.g. "0.15" meaning -0.15).
 */
export function parseSignedLowerDeviation(raw: string | undefined | null): number {
  if (raw === undefined || raw === null) return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return 0;
  if (trimmed.startsWith("-") || trimmed.startsWith("+")) {
    return n;
  }
  return -Math.abs(n);
}

export function formatNumber(value: number | null | undefined, decimals = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.abs(value) < 1e-12 ? 0 : value;
  return rounded.toFixed(decimals);
}

export function formatSigned(value: number | null | undefined, decimals = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.abs(value) < 1e-12 ? 0 : value;
  return `${rounded >= 0 ? "+" : ""}${rounded.toFixed(decimals)}`;
}

// ---------------------------------------------------------------------------
// Part Subtree Discovery (Active Part + Downstream Descendants)
// ---------------------------------------------------------------------------

export interface PartSubtreeNode {
  part: Part;
  depth: number;
}

export function collectPartSubtree(
  parts: readonly Part[],
  rootPartId: string,
): PartSubtreeNode[] {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const root = byId.get(rootPartId);
  if (!root) return [];

  const childrenMap = new Map<string, Part[]>();
  for (const p of parts) {
    if (!p.parentId) continue;
    const list = childrenMap.get(p.parentId);
    if (list) {
      list.push(p);
    } else {
      childrenMap.set(p.parentId, [p]);
    }
  }

  const visited = new Set<string>();
  const result: PartSubtreeNode[] = [];

  const visit = (part: Part, depth: number) => {
    if (visited.has(part.id)) return;
    visited.add(part.id);
    result.push({ part, depth });
    const children = childrenMap.get(part.id) ?? [];
    for (const child of children) {
      visit(child, depth + 1);
    }
  };

  visit(root, 0);
  return result;
}

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

function nextAnalysisName(
  existing: readonly ToleranceAnalysis[],
  baseName: string,
): string {
  const used = new Set(existing.map((a) => a.name.trim().toLowerCase()));
  if (!used.has(baseName.trim().toLowerCase())) return baseName;
  let i = 2;
  while (used.has(`${baseName} ${i}`.toLowerCase())) {
    i += 1;
  }
  return `${baseName} ${i}`;
}

export function createToleranceAnalysisCase(
  overrides: Partial<ToleranceAnalysisCase> = {},
): ToleranceAnalysisCase {
  return {
    id: generateId("tac"),
    targetId: "",
    description: "",
    method: "rss",
    targetSigma: DEFAULT_TARGET_SIGMA,
    modifiedRssFactor: DEFAULT_MODIFIED_RSS_FACTOR,
    monteCarloSamples: DEFAULT_MONTE_CARLO_SAMPLES,
    monteCarloSeed: 1,
    targetSpec: { nominal: "", upperTol: "", lowerTol: "" },
    targetAnnotsetRef: null,
    contributors: [],
    ...overrides,
  };
}

export function createCaseFromDimension(
  item: ImportableAnnotsetDimension,
): ToleranceAnalysisCase {
  const { dimension } = item;
  const code = getDimensionCode(dimension);
  const description = getDimensionDescription(dimension);
  return createToleranceAnalysisCase({
    targetId: code,
    description,
    targetSpec: {
      nominal: dimension.nominal ?? "",
      upperTol: dimension.upperTol ?? "",
      lowerTol: dimension.lowerTol ?? "",
    },
    targetAnnotsetRef: {
      partId: item.partId,
      drawingId: item.drawingId,
      annotsetId: item.annotsetId,
      dimensionId: dimension.id,
      partName: item.partName,
      drawingLabel: item.drawingLabel,
      annotsetName: item.annotsetName,
      dimensionLabel: code,
    },
  });
}

export function linkCaseToDimension(
  tc: ToleranceAnalysisCase,
  item: ImportableAnnotsetDimension,
): ToleranceAnalysisCase {
  const { dimension } = item;
  const code = getDimensionCode(dimension);
  const description = getDimensionDescription(dimension);
  return {
    ...tc,
    targetId: code,
    description,
    targetSpec: {
      nominal: dimension.nominal ?? "",
      upperTol: dimension.upperTol ?? "",
      lowerTol: dimension.lowerTol ?? "",
    },
    targetAnnotsetRef: {
      partId: item.partId,
      drawingId: item.drawingId,
      annotsetId: item.annotsetId,
      dimensionId: dimension.id,
      partName: item.partName,
      drawingLabel: item.drawingLabel,
      annotsetName: item.annotsetName,
      dimensionLabel: code,
    },
  };
}

export function duplicateToleranceAnalysisCase(
  source: ToleranceAnalysisCase,
): ToleranceAnalysisCase {
  return {
    ...source,
    id: generateId("tac"),
    targetId: source.targetId ? `${source.targetId}-copy` : "",
    contributors: source.contributors.map((c) => ({
      ...c,
      id: generateId("tc"),
      annotsetRef: c.annotsetRef ? { ...c.annotsetRef } : null,
      measurementRef: c.measurementRef ? { ...c.measurementRef } : null,
    })),
    targetSpec: source.targetSpec ? { ...source.targetSpec } : null,
    targetAnnotsetRef: source.targetAnnotsetRef
      ? { ...source.targetAnnotsetRef }
      : null,
  };
}

export function createToleranceAnalysis(
  partId: string,
  existingAnalyses: readonly ToleranceAnalysis[] = [],
  defaultName = "Tolerance Analysis",
): ToleranceAnalysis {
  const now = new Date().toISOString();
  const partAnalyses = existingAnalyses.filter((a) => a.partId === partId);
  const base =
    defaultName.trim() || `Tolerance Analysis ${partAnalyses.length + 1}`;
  return {
    id: generateId("ta"),
    partId,
    kind: "tolerance_analysis",
    name: nextAnalysisName(partAnalyses, base),
    unit: "mm",
    cases: [createToleranceAnalysisCase()],
    createdAt: now,
    updatedAt: now,
  };
}

export function createManualContributor(_index = 1): ToleranceContributor {
  return {
    id: generateId("tc"),
    code: "",
    name: "",
    sign: 1,
    sensitivity: 1,
    meanShift: 0,
    nominal: "10",
    upperTol: "0.1",
    lowerTol: "0.1",
    distribution: "normal",
    sigmaSource: "manual",
    taInputMode: "dimension",
    manualTolBand: "0.1",
    manualSigma: DEFAULT_TARGET_SIGMA,
    annotsetRef: null,
    measurementRef: null,
    measurementRefs: [],
    measurementAggregation: "pooled",
  };
}

export function duplicateToleranceAnalysis(
  source: ToleranceAnalysis,
  existingAnalyses: readonly ToleranceAnalysis[] = [],
): ToleranceAnalysis {
  const now = new Date().toISOString();
  const partAnalyses = existingAnalyses.filter((a) => a.partId === source.partId);
  return {
    ...source,
    id: generateId("ta"),
    name: nextAnalysisName(partAnalyses, `${source.name} Copy`),
    cases: source.cases.map((tc) => ({
      ...duplicateToleranceAnalysisCase(tc),
      targetId: tc.targetId ?? "",
    })),
    createdAt: now,
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// Annotset Dimension Import & Sync
// ---------------------------------------------------------------------------

export interface ImportableAnnotsetDimension {
  partId: string;
  partName: string;
  partDepth: number;
  drawingId: string;
  drawingLabel: string;
  isLatestDrawing: boolean;
  annotsetId: string;
  annotsetName: string;
  isSelectedAnnotset: boolean;
  isLockedAnnotset: boolean;
  dimension: Dimension;
  dimensionLabel: string;
  dimensionDescription: string;
}

export function formatDrawingVersionLabel(drawing: DrawingEntry): string {
  const v = drawing.version?.trim();
  if (v) return /^rev\b/i.test(v) ? v : `Rev ${v}`;
  return drawing.filename.trim() || drawing.id;
}

export function getDimensionCode(dim: Dimension): string {
  return dim.name?.trim() || `#${dim.balloonNumber}`;
}

export function getDimensionDescription(dim: Dimension): string {
  return dim.notes?.trim() || "";
}

export function collectImportableAnnotsetDimensions(
  parts: readonly Part[],
  drawings: readonly DrawingEntry[],
  dimensions: readonly Dimension[],
  rootPartId: string,
  options: { lockedOnly?: boolean } = {},
): ImportableAnnotsetDimension[] {
  const lockedOnly = options.lockedOnly ?? true;
  const subtree = collectPartSubtree(parts, rootPartId);
  const drawingsById = new Map(drawings.map((d) => [d.id, d]));
  const result: ImportableAnnotsetDimension[] = [];

  for (const { part, depth } of subtree) {
    const latestDrawingId = resolveLatestDrawingId(part);
    for (const drawingId of part.drawingIds) {
      const drawing = drawingsById.get(drawingId);
      if (!drawing) continue;
      const drawingLabel = formatDrawingVersionLabel(drawing);
      const selectedAnnotsetId = resolveLatestAnnotsetId(drawing);
      for (const ann of drawing.annotsets ?? []) {
        if (lockedOnly && !ann.locked) continue;
        const dims = dimensions.filter(
          (d) => d.drawingId === drawing.id && d.annotsetId === ann.id,
        );
        for (const dim of dims) {
          const kind = getAnnotationKind(dim);
          if (kind !== "linear") continue;
          result.push({
            partId: part.id,
            partName: part.name,
            partDepth: depth,
            drawingId: drawing.id,
            drawingLabel,
            isLatestDrawing: drawing.id === latestDrawingId,
            annotsetId: ann.id,
            annotsetName: ann.name,
            isSelectedAnnotset: ann.id === selectedAnnotsetId,
            isLockedAnnotset: Boolean(ann.locked),
            dimension: dim,
            dimensionLabel: getDimensionCode(dim),
            dimensionDescription: getDimensionDescription(dim),
          });
        }
      }
    }
  }

  return result;
}

export function createContributorFromDimension(
  item: ImportableAnnotsetDimension,
): ToleranceContributor {
  const { dimension } = item;
  const code = getDimensionCode(dimension);
  const description = getDimensionDescription(dimension);
  return {
    id: generateId("tc"),
    code,
    name: description,
    sign: 1,
    sensitivity: 1,
    meanShift: 0,
    nominal: dimension.nominal ?? "0",
    upperTol: dimension.upperTol ?? "0",
    lowerTol: dimension.lowerTol ?? "0",
    distribution: "normal",
    sigmaSource: "manual",
    taInputMode: "dimension",
    manualSigma: DEFAULT_TARGET_SIGMA,
    annotsetRef: {
      partId: item.partId,
      drawingId: item.drawingId,
      annotsetId: item.annotsetId,
      dimensionId: dimension.id,
      partName: item.partName,
      drawingLabel: item.drawingLabel,
      annotsetName: item.annotsetName,
      dimensionLabel: code,
    },
    measurementRef: null,
    measurementRefs: [],
    measurementAggregation: "pooled",
  };
}

export function syncContributorFromAnnotset(
  contributor: ToleranceContributor,
  dimensions: readonly Dimension[],
): { contributor: ToleranceContributor; synced: boolean } {
  const ref = contributor.annotsetRef;
  if (!ref) return { contributor, synced: false };
  const dim = dimensions.find((d) => d.id === ref.dimensionId);
  if (!dim) return { contributor, synced: false };
  const code = getDimensionCode(dim);
  const description = getDimensionDescription(dim);
  return {
    synced: true,
    contributor: {
      ...contributor,
      code,
      name: description,
      nominal: dim.nominal ?? contributor.nominal,
      upperTol: dim.upperTol ?? contributor.upperTol,
      lowerTol: dim.lowerTol ?? contributor.lowerTol,
      annotsetRef: {
        ...ref,
        dimensionLabel: code,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Measurement Empirical Sigma Extraction
// ---------------------------------------------------------------------------

export interface LinkableMeasurementColumn {
  partId: string;
  partName: string;
  partDepth: number;
  datasetId: string;
  datasetName: string;
  datasetType: string;
  columnKey: string;
  dimensionId: string;
  headerId: string;
  label: string;
  specText: string;
  sampleCount: number;
  mean: number | null;
  stdDev: number | null;
  cp: number | null;
  cpk: number | null;
  effectiveSigma: number | null;
}

function getDatasetColumnSpecs(
  dataset: MeasurementDataset,
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
): MeasurementColumnSpec[] {
  const annotsetDims = dimensions.filter(
    (d) => d.drawingId === dataset.drawingId && d.annotsetId === dataset.annotsetId,
  );
  const annotsetGroups = pointGroups.filter(
    (g) => g.drawingId === dataset.drawingId && g.annotsetId === dataset.annotsetId,
  );
  const byKind = buildMeasurementColumnsByKind(
    annotsetDims,
    annotsetGroups,
    dataset.requirementColumnModes,
  );
  const excluded = new Set(dataset.excludedDimensionIds ?? []);
  return [
    ...byKind.linear,
    ...byKind.gdt,
    ...byKind.requirement,
    ...byKind.point,
  ].filter((c) => c.isNumeric && !excluded.has(c.dimensionId));
}

function countNumericSamples(
  rows: MeasurementDataset["rows"],
  columnKey: string,
): number {
  let count = 0;
  for (const row of rows) {
    if (parseNumericValue(row.values[columnKey]) !== null) count += 1;
  }
  return count;
}

export function collectLinkableMeasurementColumns(
  parts: readonly Part[],
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
  datasets: readonly MeasurementDataset[],
  rootPartId: string,
): LinkableMeasurementColumn[] {
  const subtree = collectPartSubtree(parts, rootPartId);
  const partMap = new Map(subtree.map((n) => [n.part.id, n]));
  const result: LinkableMeasurementColumn[] = [];

  for (const ds of datasets) {
    const node = partMap.get(ds.partId);
    if (!node) continue;
    const specs = getDatasetColumnSpecs(ds, dimensions, pointGroups);
    for (const spec of specs) {
      const sampleCount = countNumericSamples(ds.rows, spec.key);
      const stats = computeColumnCpkStats(spec, ds.rows);
      const halfTol = (() => {
        const u = parseNumericValue(spec.dimension.upperTol);
        const l = parseNumericValue(spec.dimension.lowerTol);
        if (spec.kind === "linear" && u !== null && l !== null) {
          return (u + l) / 2;
        }
        return null;
      })();
      const effectiveSigma =
        halfTol !== null && halfTol > 0 && stats.stdDev !== null && stats.stdDev > 0
          ? halfTol / stats.stdDev
          : null;
      result.push({
        partId: node.part.id,
        partName: node.part.name,
        partDepth: node.depth,
        datasetId: ds.id,
        datasetName: ds.name,
        datasetType: ds.type,
        columnKey: spec.key,
        dimensionId: spec.dimensionId,
        headerId: spec.headerId,
        label: spec.dimension.name?.trim()
          ? `${spec.headerId} ${spec.dimension.name.trim()}`
          : spec.headerId,
        specText: [spec.specPrimary, spec.specSecondary].filter(Boolean).join(" "),
        sampleCount,
        mean: stats.mean,
        stdDev: stats.stdDev,
        cp: stats.cp,
        cpk: stats.cpk,
        effectiveSigma,
      });
    }
  }

  return result;
}

export interface LinkableMeasurementReport {
  partId: string;
  datasetId: string;
  datasetName: string;
  datasetType: string;
  columnKey: string;
  sampleCount: number;
  mean: number | null;
  stdDev: number | null;
  cp: number | null;
  effectiveSigma: number | null;
}

export function collectLinkableMeasurementReportsForAnnotsetRef(
  datasets: readonly MeasurementDataset[],
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
  annotsetRef: ToleranceAnnotsetRef | null | undefined,
): LinkableMeasurementReport[] {
  if (!annotsetRef) return [];
  const result: LinkableMeasurementReport[] = [];

  for (const ds of datasets) {
    if (
      ds.drawingId !== annotsetRef.drawingId ||
      ds.annotsetId !== annotsetRef.annotsetId
    ) {
      continue;
    }
    const excluded = new Set(ds.excludedDimensionIds ?? []);
    if (excluded.has(annotsetRef.dimensionId)) continue;

    const specs = getDatasetColumnSpecs(ds, dimensions, pointGroups);
    const spec = specs.find((s) => s.dimensionId === annotsetRef.dimensionId);
    if (!spec) continue;

    const sampleCount = countNumericSamples(ds.rows, spec.key);
    if (sampleCount === 0) continue;
    const stats = computeColumnCpkStats(spec, ds.rows);
    const halfTol = (() => {
      const u = parseNumericValue(spec.dimension.upperTol);
      const l = parseNumericValue(spec.dimension.lowerTol);
      if (spec.kind === "linear" && u !== null && l !== null) {
        return (u + l) / 2;
      }
      return null;
    })();
    const effectiveSigma =
      halfTol !== null && halfTol > 0 && stats.stdDev !== null && stats.stdDev > 0
        ? halfTol / stats.stdDev
        : null;

    result.push({
      partId: ds.partId,
      datasetId: ds.id,
      datasetName: ds.name,
      datasetType: ds.type,
      columnKey: spec.key,
      sampleCount,
      mean: stats.mean,
      stdDev: stats.stdDev,
      cp: stats.cp,
      effectiveSigma,
    });
  }

  return result;
}

function computeSampleStats(values: readonly number[]): {
  mean: number;
  stdDev: number;
} | null {
  const n = values.length;
  if (n < 2) return null;
  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / n;
  let sq = 0;
  for (const v of values) {
    const d = v - mean;
    sq += d * d;
  }
  const stdDev = Math.sqrt(sq / (n - 1));
  if (!Number.isFinite(stdDev) || stdDev <= 0) return null;
  return { mean, stdDev };
}

export interface ResolvedContributorValues {
  id: string;
  name: string;
  sign: 1 | -1;
  sensitivity: number;
  signedSensitivity: number;
  nominal: number;
  upperTol: number;
  lowerTol: number;
  usl: number;
  lsl: number;
  center: number;
  halfTol: number;
  taInputMode: ToleranceTaInputMode;
  effectiveTolBand: number;
  meanShift: number;
  meanShiftAmount: number;
  mean: number;
  stdDev: number;
  effectiveSigma: number;
  sigmaSourceUsed: "manual" | "measurement";
  measurementAggregation: ToleranceMeasurementAggregation;
  linkedDatasetCount: number;
  empiricalSampleCount: number | null;
  empiricalMean: number | null;
  measurementWarning: string | null;
  distribution: ToleranceDistributionType;
}

export function resolveContributorValues(
  contributor: ToleranceContributor,
  datasets: readonly MeasurementDataset[],
  dimensions: readonly Dimension[],
  pointGroups: readonly PointGroup[],
): ResolvedContributorValues {
  const linkedDim = contributor.annotsetRef
    ? dimensions.find((d) => d.id === contributor.annotsetRef!.dimensionId)
    : undefined;
  const resolvedNominalRaw = linkedDim ? linkedDim.nominal : contributor.nominal;
  const resolvedUpperTolRaw = linkedDim ? linkedDim.upperTol : contributor.upperTol;
  const resolvedLowerTolRaw = linkedDim ? linkedDim.lowerTol : contributor.lowerTol;
  const resolvedName = linkedDim
    ? getDimensionDescription(linkedDim) || getDimensionCode(linkedDim)
    : contributor.name;

  const nominal = parseNumericValue(resolvedNominalRaw) ?? 0;
  const upperTol = parseNumericValue(resolvedUpperTolRaw) ?? 0;
  const lowerDev = parseSignedLowerDeviation(resolvedLowerTolRaw);
  const lowerTol = -lowerDev;
  const rawUsl = nominal + upperTol;
  const rawLsl = nominal + lowerDev;
  const usl = Math.max(rawUsl, rawLsl);
  const lsl = Math.min(rawUsl, rawLsl);
  const center = (usl + lsl) / 2;
  const halfTol = Math.max(0, (usl - lsl) / 2);

  const sensitivity =
    Number.isFinite(contributor.sensitivity) && contributor.sensitivity !== 0
      ? Math.abs(contributor.sensitivity)
      : 1;
  const sign: 1 | -1 = contributor.sign === -1 ? -1 : 1;
  const signedSensitivity = sign * sensitivity;

  const rowSigma =
    Number.isFinite(contributor.manualSigma) && contributor.manualSigma > 0
      ? contributor.manualSigma
      : DEFAULT_TARGET_SIGMA;

  const taInputMode: ToleranceTaInputMode =
    contributor.taInputMode ??
    (contributor.sigmaSource === "measurement" ? "measurement" : "dimension");
  const measurementAggregation: ToleranceMeasurementAggregation =
    contributor.measurementAggregation ?? "pooled";
  const refs =
    contributor.measurementRefs && contributor.measurementRefs.length > 0
      ? contributor.measurementRefs
      : contributor.measurementRef
        ? [contributor.measurementRef]
        : [];
  const linkedDatasetCount = refs.length;

  const rawManualShift = Number.isFinite(contributor.meanShift)
    ? (contributor.meanShift as number)
    : 0;
  const clampedManualShift = Math.max(0, Math.min(1, rawManualShift));

  let mean = center;
  let effectiveTolBand =
    taInputMode === "manual"
      ? Math.max(0, parseNumericValue(contributor.manualTolBand) ?? halfTol)
      : halfTol;
  let meanShift = clampedManualShift;
  let stdDev = effectiveTolBand / rowSigma;
  let effectiveSigma = rowSigma;
  let sigmaSourceUsed: "manual" | "measurement" = "manual";
  let empiricalSampleCount: number | null = null;
  let empiricalMean: number | null = null;
  let measurementWarning: string | null = null;

  if (taInputMode === "measurement") {
    if (refs.length === 0) {
      measurementWarning = "No measurement report linked; using dimension tolerance.";
      effectiveTolBand = halfTol;
      meanShift = 0;
      stdDev = halfTol / rowSigma;
    } else {
      const groupSamples: number[][] = [];
      let totalCount = 0;
      for (const ref of refs) {
        const ds = datasets.find((d) => d.id === ref.datasetId);
        if (!ds) continue;
        const specs = getDatasetColumnSpecs(ds, dimensions, pointGroups);
        const spec = specs.find((s) => s.key === ref.columnKey);
        if (!spec) continue;
        const vals: number[] = [];
        for (const row of ds.rows) {
          const v = parseNumericValue(row.values[spec.key]);
          if (v !== null) vals.push(v);
        }
        totalCount += vals.length;
        if (vals.length > 0) groupSamples.push(vals);
      }
      empiricalSampleCount = totalCount;

      if (measurementAggregation === "pooled") {
        const combined = groupSamples.flat();
        const stats = computeSampleStats(combined);
        if (!stats) {
          measurementWarning =
            "Need at least 2 numeric samples with variance; using dimension tolerance.";
          effectiveTolBand = halfTol;
          meanShift = 0;
          stdDev = halfTol / rowSigma;
        } else {
          empiricalMean = stats.mean;
          stdDev = stats.stdDev;
          effectiveTolBand = rowSigma * stats.stdDev;
          meanShift =
            effectiveTolBand > 0
              ? Math.abs(stats.mean - center) / effectiveTolBand
              : 0;
          effectiveSigma = rowSigma;
          sigmaSourceUsed = "measurement";
        }
      } else {
        // Individual: evaluate each dataset separately, take worst stdDev & worst mean offset
        let worstStdDev = 0;
        let worstShift = 0;
        let worstMean: number | null = null;
        let validGroups = 0;
        for (const vals of groupSamples) {
          const stats = computeSampleStats(vals);
          if (!stats) continue;
          validGroups += 1;
          if (stats.stdDev > worstStdDev) {
            worstStdDev = stats.stdDev;
          }
          const offset = Math.abs(stats.mean - center);
          if (offset >= worstShift) {
            worstShift = offset;
            worstMean = stats.mean;
          }
        }
        if (validGroups === 0 || worstStdDev <= 0) {
          measurementWarning =
            "Need at least 2 numeric samples with variance in a report; using dimension tolerance.";
          effectiveTolBand = halfTol;
          meanShift = 0;
          stdDev = halfTol / rowSigma;
        } else {
          empiricalMean = worstMean;
          stdDev = worstStdDev;
          effectiveTolBand = rowSigma * worstStdDev;
          meanShift =
            effectiveTolBand > 0 ? worstShift / effectiveTolBand : 0;
          effectiveSigma = rowSigma;
          sigmaSourceUsed = "measurement";
        }
      }
    }
  }

  const meanShiftAmount = sensitivity * meanShift * effectiveTolBand;

  return {
    id: contributor.id,
    name: resolvedName,
    sign,
    sensitivity,
    signedSensitivity,
    nominal,
    upperTol,
    lowerTol,
    usl,
    lsl,
    center,
    halfTol,
    taInputMode,
    effectiveTolBand,
    meanShift,
    meanShiftAmount,
    mean,
    stdDev,
    effectiveSigma,
    sigmaSourceUsed,
    measurementAggregation,
    linkedDatasetCount,
    empiricalSampleCount,
    empiricalMean,
    measurementWarning,
    distribution: contributor.distribution || "normal",
  };
}

// ---------------------------------------------------------------------------
// Deterministic PRNG & Monte Carlo Sampling
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleNormal(rand: () => number, mean: number, stdDev: number): number {
  if (stdDev <= 0) return mean;
  let u1 = rand();
  while (u1 <= 1e-15) u1 = rand();
  const u2 = rand();
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return mean + z * stdDev;
}

function sampleUniform(rand: () => number, min: number, max: number): number {
  if (max <= min) return min;
  return min + rand() * (max - min);
}

function sampleTriangular(
  rand: () => number,
  min: number,
  mode: number,
  max: number,
): number {
  if (max <= min) return min;
  const clampedMode = Math.max(min, Math.min(max, mode));
  const f = (clampedMode - min) / (max - min);
  const u = rand();
  if (u < f) {
    return min + Math.sqrt(u * (max - min) * (clampedMode - min));
  }
  return max - Math.sqrt((1 - u) * (max - min) * (max - clampedMode));
}

function quantile(sorted: Float64Array, p: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const pos = p * (n - 1);
  const base = Math.floor(pos);
  const rest = pos - base;
  if (base + 1 < n) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

// ---------------------------------------------------------------------------
// Method Calculations
// ---------------------------------------------------------------------------

export interface HistogramBin {
  binStart: number;
  binEnd: number;
  count: number;
  outOfSpec: boolean;
}

export interface MethodResultSummary {
  method: ToleranceAnalysisMethod;
  mean: number;
  halfTol: number;
  min: number;
  max: number;
  stdDev: number | null;
  cp: number | null;
  cpk: number | null;
  estYield: number | null;
  pass: boolean | null;
}

export interface ContributorContribution {
  id: string;
  name: string;
  sharePct: number;
  wcSharePct: number;
  varianceSharePct: number;
  resolved: ResolvedContributorValues;
}

export interface MonteCarloDetails {
  samples: number;
  seed: number;
  sampleMin: number;
  sampleMax: number;
  p00135: number;
  p05: number;
  p50: number;
  p95: number;
  p99865: number;
  histogram: HistogramBin[];
  simulatedYield: number | null;
}

export interface ToleranceAnalysisResult {
  activeMethod: ToleranceAnalysisMethod;
  active: MethodResultSummary;
  contributions: ContributorContribution[];
  monteCarlo: MonteCarloDetails | null;
  lsl: number | null;
  usl: number | null;
  targetNominal: number | null;
  hasWarnings: boolean;
}

function evaluateSpecMetrics(
  mean: number,
  min: number,
  max: number,
  stdDev: number | null,
  lsl: number | null,
  usl: number | null,
  meanShiftOffset = 0,
): {
  cp: number | null;
  cpk: number | null;
  estYield: number | null;
  pass: boolean | null;
} {
  let pass: boolean | null = null;
  if (lsl !== null || usl !== null) {
    const lowOk = lsl === null || min >= lsl - PASS_EPS;
    const highOk = usl === null || max <= usl + PASS_EPS;
    pass = lowOk && highOk;
  }

  if (stdDev === null || stdDev <= EPS) {
    return { cp: null, cpk: null, estYield: null, pass };
  }

  let cp: number | null = null;
  let cpk: number | null = null;
  let estYield: number | null = null;
  const shift = Math.max(0, meanShiftOffset);

  if (lsl !== null && usl !== null) {
    if (usl <= lsl) {
      return { cp: null, cpk: null, estYield: null, pass };
    }
    cp = (usl - lsl) / (6 * stdDev);
    const cpku = (usl - (mean + shift)) / (3 * stdDev);
    const cpkl = (mean - shift - lsl) / (3 * stdDev);
    cpk = Math.min(cpku, cpkl);
    const yieldHigh = normalCdf((usl - (mean + shift)) / stdDev) - normalCdf((lsl - (mean + shift)) / stdDev);
    const yieldLow = normalCdf((usl - (mean - shift)) / stdDev) - normalCdf((lsl - (mean - shift)) / stdDev);
    estYield = shift > 0 ? Math.min(yieldHigh, yieldLow) : yieldHigh;
  } else if (usl !== null) {
    cpk = (usl - (mean + shift)) / (3 * stdDev);
    estYield = normalCdf((usl - (mean + shift)) / stdDev);
  } else if (lsl !== null) {
    cpk = (mean - shift - lsl) / (3 * stdDev);
    estYield = 1 - normalCdf((lsl - (mean - shift)) / stdDev);
  }

  return { cp, cpk, estYield, pass };
}

export function computeToleranceAnalysis(
  analysis: ToleranceAnalysisCase,
  datasets: readonly MeasurementDataset[] = [],
  dimensions: readonly Dimension[] = [],
  pointGroups: readonly PointGroup[] = [],
): ToleranceAnalysisResult {
  const method = analysis.method;
  const targetSigma =
    Number.isFinite(analysis.targetSigma) && analysis.targetSigma > 0
      ? analysis.targetSigma
      : DEFAULT_TARGET_SIGMA;
  const modifiedRssFactor =
    Number.isFinite(analysis.modifiedRssFactor) && analysis.modifiedRssFactor > 0
      ? analysis.modifiedRssFactor
      : DEFAULT_MODIFIED_RSS_FACTOR;
  const mcSamples = Math.max(
    MIN_MONTE_CARLO_SAMPLES,
    Math.min(
      MAX_MONTE_CARLO_SAMPLES,
      Math.round(analysis.monteCarloSamples || DEFAULT_MONTE_CARLO_SAMPLES),
    ),
  );
  const mcSeed = Number.isFinite(analysis.monteCarloSeed)
    ? Math.trunc(analysis.monteCarloSeed)
    : 1;

  const resolvedList = analysis.contributors.map((c) =>
    resolveContributorValues(c, datasets, dimensions, pointGroups),
  );
  const hasWarnings = resolvedList.some((r) => r.measurementWarning !== null);

  let mean = 0;
  for (const r of resolvedList) {
    mean += r.signedSensitivity * r.mean;
  }

  // Resolve target spec limits from live linked annotset dimension (if any), else analysis.targetSpec
  const linkedTargetDim = analysis.targetAnnotsetRef
    ? dimensions.find((d) => d.id === analysis.targetAnnotsetRef!.dimensionId)
    : undefined;
  const effectiveTargetSpec = linkedTargetDim
    ? {
        nominal: linkedTargetDim.nominal,
        upperTol: linkedTargetDim.upperTol,
        lowerTol: linkedTargetDim.lowerTol,
      }
    : analysis.targetSpec;
  const targetNominal = parseNumericValue(effectiveTargetSpec?.nominal);
  const upperSpec = parseNumericValue(effectiveTargetSpec?.upperTol);
  const hasLowerSpec = Boolean(effectiveTargetSpec?.lowerTol?.trim());
  const lowerSpecDev = hasLowerSpec
    ? parseSignedLowerDeviation(effectiveTargetSpec?.lowerTol)
    : null;
  let lsl: number | null;
  let usl: number | null;
  if (upperSpec !== null || lowerSpecDev !== null) {
    const base = targetNominal ?? mean;
    usl = upperSpec !== null ? base + upperSpec : null;
    lsl = lowerSpecDev !== null ? base + lowerSpecDev : null;
  } else {
    lsl = parseNumericValue(effectiveTargetSpec?.lsl);
    usl = parseNumericValue(effectiveTargetSpec?.usl);
  }

  let wcHalfTol = 0;
  let totalVariance = 0;

  if (method === "worst_case") {
    for (const r of resolvedList) {
      wcHalfTol += r.sensitivity * r.effectiveTolBand;
    }
    const active: MethodResultSummary = {
      method: "worst_case",
      mean,
      halfTol: wcHalfTol,
      min: mean - wcHalfTol,
      max: mean + wcHalfTol,
      stdDev: null,
      ...evaluateSpecMetrics(
        mean,
        mean - wcHalfTol,
        mean + wcHalfTol,
        null,
        lsl,
        usl,
      ),
    };
    const contributions: ContributorContribution[] = resolvedList.map((r) => {
      const wcSharePct =
        wcHalfTol > EPS ? ((r.sensitivity * r.effectiveTolBand) / wcHalfTol) * 100 : 0;
      return {
        id: r.id,
        name: r.name,
        sharePct: wcSharePct,
        wcSharePct,
        varianceSharePct: 0,
        resolved: r,
      };
    });
    return {
      activeMethod: "worst_case",
      active,
      contributions,
      monteCarlo: null,
      lsl,
      usl,
      targetNominal,
      hasWarnings,
    };
  }

  if (method === "rss" || method === "modified_rss") {
    let totalMeanShift = 0;
    for (const r of resolvedList) {
      const term = r.sensitivity * r.stdDev;
      totalVariance += term * term;
      totalMeanShift += r.meanShiftAmount;
    }
    const rssStdDev = Math.sqrt(totalVariance);
    const effectiveStdDev =
      method === "modified_rss" ? modifiedRssFactor * rssStdDev : rssStdDev;
    const halfTol = totalMeanShift + targetSigma * effectiveStdDev;
    const active: MethodResultSummary = {
      method,
      mean,
      halfTol,
      min: mean - halfTol,
      max: mean + halfTol,
      stdDev: effectiveStdDev,
      ...evaluateSpecMetrics(
        mean,
        mean - halfTol,
        mean + halfTol,
        effectiveStdDev,
        lsl,
        usl,
        totalMeanShift,
      ),
    };
    const contributions: ContributorContribution[] = resolvedList.map((r) => {
      const varTerm = r.sensitivity * r.stdDev;
      const varianceSharePct =
        totalVariance > EPS ? ((varTerm * varTerm) / totalVariance) * 100 : 0;
      return {
        id: r.id,
        name: r.name,
        sharePct: varianceSharePct,
        wcSharePct: 0,
        varianceSharePct,
        resolved: r,
      };
    });
    return {
      activeMethod: method,
      active,
      contributions,
      monteCarlo: null,
      lsl,
      usl,
      targetNominal,
      hasWarnings,
    };
  }

  // Monte Carlo only
  let mcSummary: MethodResultSummary = {
    method: "monte_carlo",
    mean: 0,
    halfTol: 0,
    min: 0,
    max: 0,
    stdDev: 0,
    ...evaluateSpecMetrics(0, 0, 0, 0, lsl, usl),
  };
  let mcDetails: MonteCarloDetails | null = null;
  let mcVarShares: number[] | null = null;

  if (resolvedList.length > 0) {
    const rand = mulberry32(mcSeed);
    const results = new Float64Array(mcSamples);
    const k = resolvedList.length;
    const contribMeans = new Float64Array(k);
    const contribVars = new Float64Array(k);
    let inSpecCount = 0;
    let sum = 0;

    for (let i = 0; i < mcSamples; i += 1) {
      let total = 0;
      for (let j = 0; j < k; j += 1) {
        const r = resolvedList[j];
        let x: number;
        if (r.distribution === "uniform") {
          x = sampleUniform(rand, r.mean - r.halfTol, r.mean + r.halfTol);
        } else if (r.distribution === "triangular") {
          x = sampleTriangular(
            rand,
            r.mean - r.halfTol,
            r.nominal,
            r.mean + r.halfTol,
          );
        } else {
          x = sampleNormal(rand, r.mean, r.stdDev);
        }
        if (r.meanShift > 0) {
          x += (rand() * 2 - 1) * (r.meanShift * r.effectiveTolBand);
        }
        const y = r.signedSensitivity * x;
        total += y;
        contribMeans[j] += y;
        contribVars[j] += y * y;
      }
      results[i] = total;
      sum += total;
      if (lsl !== null || usl !== null) {
        const lowOk = lsl === null || total >= lsl - PASS_EPS;
        const highOk = usl === null || total <= usl + PASS_EPS;
        if (lowOk && highOk) inSpecCount += 1;
      }
    }

    const mcMean = sum / mcSamples;
    let sqDiff = 0;
    let sampleMin = results[0];
    let sampleMax = results[0];
    for (let i = 0; i < mcSamples; i += 1) {
      const v = results[i];
      const d = v - mcMean;
      sqDiff += d * d;
      if (v < sampleMin) sampleMin = v;
      if (v > sampleMax) sampleMax = v;
    }
    const mcStdDev = Math.sqrt(mcSamples > 1 ? sqDiff / (mcSamples - 1) : 0);
    const mcHalfTol = targetSigma * mcStdDev;

    // Variance contribution per contributor from simulated samples
    let sumVar = 0;
    const rawVars = new Array<number>(k);
    for (let j = 0; j < k; j += 1) {
      const m = contribMeans[j] / mcSamples;
      const v = Math.max(0, contribVars[j] / mcSamples - m * m);
      rawVars[j] = v;
      sumVar += v;
    }
    mcVarShares = rawVars.map((v) => (sumVar > EPS ? (v / sumVar) * 100 : 0));

    const sorted = new Float64Array(results);
    sorted.sort();

    // 30-bin histogram
    const binCount = 30;
    const span = sampleMax - sampleMin;
    const binWidth = span > EPS ? span / binCount : 1;
    const bins: HistogramBin[] = [];
    for (let b = 0; b < binCount; b += 1) {
      const binStart = sampleMin + b * binWidth;
      const binEnd = binStart + binWidth;
      const mid = (binStart + binEnd) / 2;
      const outOfSpec =
        (lsl !== null && mid < lsl) || (usl !== null && mid > usl);
      bins.push({ binStart, binEnd, count: 0, outOfSpec });
    }
    for (let i = 0; i < mcSamples; i += 1) {
      const v = results[i];
      const idx =
        span > EPS
          ? Math.min(binCount - 1, Math.max(0, Math.floor((v - sampleMin) / binWidth)))
          : Math.floor(binCount / 2);
      bins[idx].count += 1;
    }

    const simulatedYield =
      lsl !== null || usl !== null ? inSpecCount / mcSamples : null;

    const specMetrics = evaluateSpecMetrics(
      mcMean,
      mcMean - mcHalfTol,
      mcMean + mcHalfTol,
      mcStdDev,
      lsl,
      usl,
    );

    mcSummary = {
      method: "monte_carlo",
      mean: mcMean,
      halfTol: mcHalfTol,
      min: mcMean - mcHalfTol,
      max: mcMean + mcHalfTol,
      stdDev: mcStdDev,
      cp: specMetrics.cp,
      cpk: specMetrics.cpk,
      estYield: simulatedYield ?? specMetrics.estYield,
      pass: specMetrics.pass,
    };

    mcDetails = {
      samples: mcSamples,
      seed: mcSeed,
      sampleMin,
      sampleMax,
      p00135: quantile(sorted, 0.00135),
      p05: quantile(sorted, 0.05),
      p50: quantile(sorted, 0.5),
      p95: quantile(sorted, 0.95),
      p99865: quantile(sorted, 0.99865),
      histogram: bins,
      simulatedYield,
    };
  }

  const contributions: ContributorContribution[] = resolvedList.map((r, idx) => {
    const sharePct = mcVarShares ? mcVarShares[idx] : 0;
    return {
      id: r.id,
      name: r.name,
      sharePct,
      wcSharePct: 0,
      varianceSharePct: sharePct,
      resolved: r,
    };
  });

  return {
    activeMethod: "monte_carlo",
    active: mcSummary,
    contributions,
    monteCarlo: mcDetails,
    lsl,
    usl,
    targetNominal,
    hasWarnings,
  };
}

// ---------------------------------------------------------------------------
// Tolerance Allocation Calculator (Inverse Stackup Solver)
// ---------------------------------------------------------------------------

export type ToleranceAllocationStrategy = "equal_share" | "proportional";

export interface ToleranceAllocationItemInput {
  id: string;
  sensitivity: number;
  meanShift: number;
  currentTol: number;
  targetSigma: number;
  lockedTol: number | null;
}

export interface ToleranceAllocationRowResult {
  id: string;
  locked: boolean;
  targetSigma: number;
  currentTol: number;
  allocatedTol: number | null;
  deltaTol: number | null;
  sharePct: number;
}

export interface ToleranceAllocationResult {
  feasible: boolean;
  overBudgetBy: number;
  achievedHalfTol: number;
  targetHalfTol: number;
  rows: ToleranceAllocationRowResult[];
}

export function solveToleranceAllocation(params: {
  method: ToleranceAnalysisMethod;
  targetHalfTol: number;
  targetSigma: number;
  modifiedRssFactor?: number;
  strategy: ToleranceAllocationStrategy;
  items: readonly ToleranceAllocationItemInput[];
}): ToleranceAllocationResult {
  const { method, strategy, items } = params;
  const targetHalfTol =
    Number.isFinite(params.targetHalfTol) && params.targetHalfTol >= 0
      ? params.targetHalfTol
      : 0;
  const targetSigma =
    Number.isFinite(params.targetSigma) && params.targetSigma > 0
      ? params.targetSigma
      : DEFAULT_TARGET_SIGMA;
  const cf =
    method === "modified_rss" &&
    params.modifiedRssFactor !== undefined &&
    Number.isFinite(params.modifiedRssFactor) &&
    params.modifiedRssFactor > 0
      ? params.modifiedRssFactor
      : 1;

  if (items.length === 0) {
    return {
      feasible: true,
      overBudgetBy: 0,
      achievedHalfTol: 0,
      targetHalfTol,
      rows: [],
    };
  }

  const normalized = items.map((item) => {
    const s =
      Number.isFinite(item.sensitivity) && item.sensitivity !== 0
        ? Math.abs(item.sensitivity)
        : 1;
    const k =
      Number.isFinite(item.meanShift) && item.meanShift > 0
        ? Math.min(1, item.meanShift)
        : 0;
    const z =
      Number.isFinite(item.targetSigma) && item.targetSigma > 0
        ? item.targetSigma
        : DEFAULT_TARGET_SIGMA;
    const cur =
      Number.isFinite(item.currentTol) && item.currentTol >= 0
        ? item.currentTol
        : 0;
    const locked =
      item.lockedTol !== null &&
      Number.isFinite(item.lockedTol) &&
      item.lockedTol >= 0;
    const lockedTol = locked ? (item.lockedTol as number) : null;
    return { id: item.id, s, k, z, cur, locked, lockedTol };
  });

  if (method === "worst_case") {
    let fixedBudget = 0;
    for (const it of normalized) {
      if (it.locked && it.lockedTol !== null) {
        fixedBudget += it.s * it.lockedTol;
      }
    }
    const over = fixedBudget - targetHalfTol;
    if (over > 1e-9) {
      return {
        feasible: false,
        overBudgetBy: over,
        achievedHalfTol: fixedBudget,
        targetHalfTol,
        rows: normalized.map((it) => ({
          id: it.id,
          locked: it.locked,
          targetSigma: it.z,
          currentTol: it.cur,
          allocatedTol: it.locked ? it.lockedTol : null,
          deltaTol: it.locked && it.lockedTol !== null ? it.lockedTol - it.cur : null,
          sharePct:
            it.locked && it.lockedTol !== null && fixedBudget > EPS
              ? ((it.s * it.lockedTol) / fixedBudget) * 100
              : 0,
        })),
      };
    }

    const free = normalized.filter((it) => !it.locked);
    const remaining = Math.max(0, targetHalfTol - fixedBudget);
    const allocatedMap = new Map<string, number>();
    if (free.length > 0) {
      if (strategy === "equal_share") {
        const perItemBudget = remaining / free.length;
        for (const it of free) {
          allocatedMap.set(it.id, perItemBudget / it.s);
        }
      } else {
        let weightedSensSum = 0;
        const weights = free.map((it) => (it.cur > 0 ? it.cur : 1));
        for (let i = 0; i < free.length; i += 1) {
          weightedSensSum += free[i].s * weights[i];
        }
        for (let i = 0; i < free.length; i += 1) {
          const tVal =
            weightedSensSum > EPS
              ? (remaining * weights[i]) / weightedSensSum
              : 0;
          allocatedMap.set(free[i].id, tVal);
        }
      }
    }

    let achieved = 0;
    const rows = normalized.map((it) => {
      const tol = it.locked ? (it.lockedTol ?? 0) : (allocatedMap.get(it.id) ?? 0);
      achieved += it.s * tol;
      return {
        id: it.id,
        locked: it.locked,
        targetSigma: it.z,
        currentTol: it.cur,
        allocatedTol: tol,
        deltaTol: tol - it.cur,
        sharePct: 0,
      };
    });
    for (let i = 0; i < rows.length; i += 1) {
      const tol = rows[i].allocatedTol ?? 0;
      rows[i].sharePct =
        achieved > EPS ? ((normalized[i].s * tol) / achieved) * 100 : 0;
    }

    return {
      feasible: true,
      overBudgetBy: 0,
      achievedHalfTol: achieved,
      targetHalfTol,
      rows,
    };
  }

  // Statistical methods (rss, modified_rss, monte_carlo)
  // T = sum(a_i * t_i) + sqrt(sum((b_i * t_i)^2))
  const coeffs = normalized.map((it) => ({
    ...it,
    a: it.s * it.k,
    b: (cf * targetSigma * it.s) / it.z,
  }));

  let aFixed = 0;
  let vFixed = 0;
  for (const it of coeffs) {
    if (it.locked && it.lockedTol !== null) {
      aFixed += it.a * it.lockedTol;
      const bt = it.b * it.lockedTol;
      vFixed += bt * bt;
    }
  }
  const fixedTotal = aFixed + Math.sqrt(vFixed);
  const over = fixedTotal - targetHalfTol;
  if (over > 1e-9) {
    return {
      feasible: false,
      overBudgetBy: over,
      achievedHalfTol: fixedTotal,
      targetHalfTol,
      rows: coeffs.map((it) => ({
        id: it.id,
        locked: it.locked,
        targetSigma: it.z,
        currentTol: it.cur,
        allocatedTol: it.locked ? it.lockedTol : null,
        deltaTol: it.locked && it.lockedTol !== null ? it.lockedTol - it.cur : null,
        sharePct:
          it.locked && it.lockedTol !== null && vFixed > EPS
            ? (((it.b * it.lockedTol) ** 2) / vFixed) * 100
            : 0,
      })),
    };
  }

  const free = coeffs.filter((it) => !it.locked);
  const allocatedMap = new Map<string, number>();

  if (free.length > 0) {
    const weights = free.map((it) =>
      strategy === "equal_share"
        ? it.z / it.s
        : it.cur > 0
          ? it.cur
          : it.z / it.s,
    );
    let aFree = 0;
    let vFree = 0;
    for (let i = 0; i < free.length; i += 1) {
      aFree += free[i].a * weights[i];
      const bw = free[i].b * weights[i];
      vFree += bw * bw;
    }
    const rem = Math.max(0, targetHalfTol - aFixed);
    let lambda = 0;
    if (aFree <= EPS) {
      const vRem = Math.max(0, rem * rem - vFixed);
      lambda = vFree > 1e-18 ? Math.sqrt(vRem / vFree) : 0;
    } else {
      let lo = 0;
      let hi = rem / Math.max(aFree, Math.sqrt(vFree), 1e-12);
      // Expand hi slightly if needed for numerical safety
      while (hi * aFree + Math.sqrt(vFixed + hi * hi * vFree) < rem && hi < 1e12) {
        hi *= 2;
      }
      for (let iter = 0; iter < 60; iter += 1) {
        const mid = (lo + hi) * 0.5;
        const val = mid * aFree + Math.sqrt(vFixed + mid * mid * vFree);
        if (val <= rem) lo = mid;
        else hi = mid;
      }
      lambda = (lo + hi) * 0.5;
    }
    for (let i = 0; i < free.length; i += 1) {
      allocatedMap.set(free[i].id, lambda * weights[i]);
    }
  }

  let aTotal = 0;
  let vTotal = 0;
  const rows = coeffs.map((it) => {
    const tol = it.locked ? (it.lockedTol ?? 0) : (allocatedMap.get(it.id) ?? 0);
    aTotal += it.a * tol;
    const bt = it.b * tol;
    vTotal += bt * bt;
    return {
      id: it.id,
      locked: it.locked,
      targetSigma: it.z,
      currentTol: it.cur,
      allocatedTol: tol,
      deltaTol: tol - it.cur,
      sharePct: 0,
    };
  });
  for (let i = 0; i < rows.length; i += 1) {
    const tol = rows[i].allocatedTol ?? 0;
    const bt = coeffs[i].b * tol;
    rows[i].sharePct = vTotal > EPS ? ((bt * bt) / vTotal) * 100 : 0;
  }

  return {
    feasible: true,
    overBudgetBy: 0,
    achievedHalfTol: aTotal + Math.sqrt(vTotal),
    targetHalfTol,
    rows,
  };
}

// ---------------------------------------------------------------------------
// Bidirectional Tolerance Allocation Solver (Unified Target + Contributors)
// ---------------------------------------------------------------------------

export interface BidirectionalTolInput {
  upper: number | null;
  lower: number | null;
  sigma: number;
}

export interface BidirectionalContributorInput {
  id: string;
  sign: 1 | -1;
  sensitivity: number;
  meanShift: number;
  currentUpper: number;
  currentLower: number;
  upper: number | null;
  lower: number | null;
  sigma: number;
}

export interface BidirectionalResolvedTol {
  upper: number | null;
  lower: number | null;
  upperPinned: boolean;
  lowerPinned: boolean;
  sigma: number;
}

export interface BidirectionalAllocationResult {
  mode: "forward" | "inverse";
  feasible: boolean;
  overBudgetBy: number;
  target: BidirectionalResolvedTol;
  contributors: Array<BidirectionalResolvedTol & { id: string }>;
}

function normNonNeg(v: number | null | undefined): number | null {
  if (v === null || v === undefined || !Number.isFinite(v) || v < 0) return null;
  return v;
}

export function solveBidirectionalToleranceAllocation(params: {
  method: ToleranceAnalysisMethod;
  modifiedRssFactor?: number;
  strategy: ToleranceAllocationStrategy;
  target: BidirectionalTolInput;
  contributors: readonly BidirectionalContributorInput[];
}): BidirectionalAllocationResult {
  const { method, modifiedRssFactor, strategy, contributors } = params;
  const targetSigma =
    Number.isFinite(params.target.sigma) && params.target.sigma > 0
      ? params.target.sigma
      : DEFAULT_TARGET_SIGMA;
  const targetUpperPinnedVal = normNonNeg(params.target.upper);
  const targetLowerPinnedVal = normNonNeg(params.target.lower);
  const targetHasPin =
    targetUpperPinnedVal !== null || targetLowerPinnedVal !== null;

  const cf =
    method === "modified_rss" &&
    modifiedRssFactor !== undefined &&
    Number.isFinite(modifiedRssFactor) &&
    modifiedRssFactor > 0
      ? modifiedRssFactor
      : 1;

  if (targetHasPin) {
    // Inverse mode: solve unlocked contributors to meet constrained target
    const tUpper = targetUpperPinnedVal ?? targetLowerPinnedVal!;
    const tLower = targetLowerPinnedVal ?? targetUpperPinnedVal!;
    const targetHalfTol = (tUpper + tLower) / 2;

    const solved = solveToleranceAllocation({
      method,
      targetHalfTol,
      targetSigma,
      modifiedRssFactor,
      strategy,
      items: contributors.map((c) => {
        const cu = normNonNeg(c.upper);
        const cl = normNonNeg(c.lower);
        const hasPin = cu !== null || cl !== null;
        const lockedTol = hasPin
          ? ((cu ?? cl!) + (cl ?? cu!)) / 2
          : null;
        return {
          id: c.id,
          sensitivity: c.sensitivity,
          meanShift: c.meanShift,
          currentTol: (Math.max(0, c.currentUpper) + Math.max(0, c.currentLower)) / 2,
          targetSigma: c.sigma,
          lockedTol,
        };
      }),
    });

    return {
      mode: "inverse",
      feasible: solved.feasible,
      overBudgetBy: solved.overBudgetBy,
      target: {
        upper: tUpper,
        lower: tLower,
        upperPinned: targetUpperPinnedVal !== null,
        lowerPinned: targetLowerPinnedVal !== null,
        sigma: targetSigma,
      },
      contributors: contributors.map((c, idx) => {
        const cu = normNonNeg(c.upper);
        const cl = normNonNeg(c.lower);
        const row = solved.rows[idx];
        const fallback = row ? row.allocatedTol : null;
        const upper = cu !== null ? cu : cl !== null ? cl : fallback;
        const lower = cl !== null ? cl : cu !== null ? cu : fallback;
        return {
          id: c.id,
          upper,
          lower,
          upperPinned: cu !== null,
          lowerPinned: cl !== null,
          sigma:
            Number.isFinite(c.sigma) && c.sigma > 0
              ? c.sigma
              : DEFAULT_TARGET_SIGMA,
        };
      }),
    };
  }

  // Forward mode: Target is free; compute Target from pinned (or current) contributor tolerances
  let wcSum = 0;
  let shiftSum = 0;
  let varSum = 0;
  let centerShift = 0;

  const resolvedContributors = contributors.map((c) => {
    const cu = normNonNeg(c.upper);
    const cl = normNonNeg(c.lower);
    const curU = Math.max(0, c.currentUpper);
    const curL = Math.max(0, c.currentLower);
    const u = cu !== null ? cu : cl !== null ? cl : curU;
    const l = cl !== null ? cl : cu !== null ? cu : curL;
    const s =
      Number.isFinite(c.sensitivity) && c.sensitivity !== 0
        ? Math.abs(c.sensitivity)
        : 1;
    const k =
      Number.isFinite(c.meanShift) && c.meanShift > 0
        ? Math.min(1, c.meanShift)
        : 0;
    const z =
      Number.isFinite(c.sigma) && c.sigma > 0
        ? c.sigma
        : DEFAULT_TARGET_SIGMA;
    const half = (u + l) / 2;
    const asymShift = ((u - l) / 2) * (c.sign === -1 ? -1 : 1) * s;
    centerShift += asymShift;

    if (method === "worst_case") {
      wcSum += s * half;
    } else {
      shiftSum += s * k * half;
      const term = (cf * targetSigma * s * half) / z;
      varSum += term * term;
    }

    return {
      id: c.id,
      upper: u,
      lower: l,
      upperPinned: cu !== null,
      lowerPinned: cl !== null,
      sigma: z,
    };
  });

  const tHalf =
    method === "worst_case" ? wcSum : shiftSum + Math.sqrt(varSum);
  return {
    mode: "forward",
    feasible: true,
    overBudgetBy: 0,
    target: {
      upper: Math.max(0, tHalf + centerShift),
      lower: Math.max(0, tHalf - centerShift),
      upperPinned: false,
      lowerPinned: false,
      sigma: targetSigma,
    },
    contributors: resolvedContributors,
  };
}
