import type {
  Dimension,
  MetrologyArrStudy,
  MetrologyArrStudySettings,
  MetrologyChannel,
  MetrologyDesign,
  MetrologyDimensionEntry,
  MetrologyGrrStudy,
  MetrologyGrrStudySettings,
  MetrologyOutputType,
  MetrologyVerifyCellValue,
  MetrologyVerifyData,
  MetrologyVerifyRow,
  PointGroup,
} from "../types/project";
import { getAnnotationKind } from "./annotations";
import {
  normalCdf,
  resolveColumnSpecLimits,
  type ColumnSpecLimits,
} from "./cpkStats";
import {
  buildMeasurementColumnsByTab,
  type MeasurementColumnSpec,
} from "./measurements";
import { getIncludedDimensionsForMetrologyDesign } from "./metrology";

export const DEFAULT_GRR_SETTINGS: MetrologyGrrStudySettings = {
  parts: 10,
  operators: 3,
  trials: 3,
  studyVarMultiplier: 6,
  passThresholdPct: 10,
  marginalThresholdPct: 30,
};

export const DEFAULT_ARR_SETTINGS: MetrologyArrStudySettings = {
  parts: 30,
  operators: 3,
  trials: 3,
  passThresholdPct: 90,
  kappaThreshold: 0.75,
  maxMissRatePct: 2,
  maxFalseAlarmRatePct: 5,
};

function makeFreshRowId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function getMetrologyChannelOutputType(
  entry: MetrologyDimensionEntry | undefined,
  channel: MetrologyChannel,
): MetrologyOutputType {
  const raw = entry?.[channel]?.outputType;
  return raw === "attribute" ? "attribute" : "variable";
}

/**
 * Builds Measurement-compatible columns (expanded per instance / linked point)
 * for all dimensions included in `design` whose `channel` outputType matches `outputType`.
 */
export function buildMetrologyVerifyColumns(params: {
  design: MetrologyDesign;
  allScopedDimensions: readonly Dimension[];
  allDimensions?: readonly Dimension[];
  pointGroups: readonly PointGroup[];
  channel: MetrologyChannel;
  outputType: MetrologyOutputType;
}): MeasurementColumnSpec[] {
  const included = getIncludedDimensionsForMetrologyDesign(
    params.design,
    params.allScopedDimensions,
  );
  const matching = included.filter(
    (d) =>
      getMetrologyChannelOutputType(params.design.entries[d.id], params.channel) ===
      params.outputType,
  );
  if (matching.length === 0) return [];

  const pointDims = (params.allDimensions ?? params.allScopedDimensions).filter(
    (d) =>
      d.drawingId === params.design.drawingId &&
      (d.annotsetId ?? null) === params.design.annotsetId &&
      getAnnotationKind(d) === "point",
  );
  return buildMeasurementColumnsByTab(
    [...matching, ...pointDims],
    params.pointGroups,
  ).dimensions;
}

/**
 * Generates structured P1..Pn x Op1..Opm x 1..r rows, preserving existing values
 * by `(part, operator, trial)` key when regenerating over existing rows.
 */
export function generateVerifyStudyRows(
  settings: { parts: number; operators: number; trials: number },
  existingRows: readonly MetrologyVerifyRow[] = [],
  idFactory: (prefix: string) => string = makeFreshRowId,
): MetrologyVerifyRow[] {
  const parts = Math.max(1, Math.min(200, Math.round(settings.parts)));
  const operators = Math.max(1, Math.min(20, Math.round(settings.operators)));
  const trials = Math.max(1, Math.min(20, Math.round(settings.trials)));

  const existingByKey = new Map<string, MetrologyVerifyRow>();
  for (const row of existingRows) {
    const key = `${row.part.trim()}||${row.operator.trim()}||${row.trial.trim()}`;
    if (!existingByKey.has(key)) {
      existingByKey.set(key, row);
    }
  }

  const nextRows: MetrologyVerifyRow[] = [];
  for (let o = 1; o <= operators; o += 1) {
    const opLabel = `Op${o}`;
    for (let p = 1; p <= parts; p += 1) {
      const partLabel = `P${p}`;
      for (let t = 1; t <= trials; t += 1) {
        const trialLabel = String(t);
        const key = `${partLabel}||${opLabel}||${trialLabel}`;
        const prev = existingByKey.get(key);
        nextRows.push({
          id: prev?.id ?? idFactory("vrow"),
          part: partLabel,
          operator: opLabel,
          trial: trialLabel,
          values: prev ? { ...prev.values } : {},
        });
      }
    }
  }
  return nextRows;
}

function parseFiniteNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function extractToleranceWidth(col: MeasurementColumnSpec): number | null {
  if (col.kind === "linear") {
    const upper = parseFiniteNumber(col.dimension.upperTol);
    const lower = parseFiniteNumber(col.dimension.lowerTol);
    if (upper !== null && lower !== null) {
      const width = upper + lower;
      return width > 0 ? width : null;
    }
    return null;
  }
  if (col.kind === "gdt" && col.dimension.gdt) {
    const tol = parseFiniteNumber(col.dimension.gdt.tolerance);
    return tol !== null && tol > 0 ? tol : null;
  }
  return null;
}

// --- Pure-TS Regularized Incomplete Beta & F-distribution p-value ---

function logGamma(z: number): number {
  const cof = [
    76.18009172947146,
    -86.50532032941677,
    24.01409824083091,
    -1.231739572450155,
    0.1208650973866179e-2,
    -0.5395239384953e-5,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < cof.length; j += 1) {
    y += 1;
    ser += cof[j] / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number): number {
  const maxIt = 200;
  const eps = 3e-10;
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIt; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function betai(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) -
      logGamma(a) -
      logGamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

export function fTestPValue(f: number, df1: number, df2: number): number {
  if (!Number.isFinite(f) || f <= 0 || df1 <= 0 || df2 <= 0) return 1;
  const x = df2 / (df2 + df1 * f);
  return Math.max(0, Math.min(1, betai(df2 / 2, df1 / 2, x)));
}

// Control chart D4, D3, A2 constants for subgroup size n = 2..10
const R_CHART_D3: Record<number, number> = {
  2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0.076, 8: 0.136, 9: 0.184, 10: 0.223,
};
const R_CHART_D4: Record<number, number> = {
  2: 3.267, 3: 2.574, 4: 2.282, 5: 2.114, 6: 2.004, 7: 1.924, 8: 1.864, 9: 1.816, 10: 1.777,
};
const XBAR_CHART_A2: Record<number, number> = {
  2: 1.88, 3: 1.023, 4: 0.729, 5: 0.577, 6: 0.483, 7: 0.419, 8: 0.373, 9: 0.337, 10: 0.308,
};

export type MsaVerdict = "pass" | "marginal" | "fail" | "insufficient";

export interface AnovaGrrResult {
  verdict: MsaVerdict;
  partsCount: number;
  operatorsCount: number;
  trialsCount: number;
  totalObservations: number;
  toleranceWidth: number | null;
  // Standard deviations
  ev: number;
  av: number;
  intSd: number;
  grr: number;
  pv: number;
  tv: number;
  // Variance components
  varRepeat: number;
  varOperator: number;
  varInteraction: number;
  varRepro: number;
  varGrr: number;
  varPart: number;
  varTotal: number;
  // Percentages
  pctContrib: { repeat: number; repro: number; grr: number; part: number };
  pctStudyVar: { repeat: number; repro: number; grr: number; part: number };
  pctTol: { repeat: number; repro: number; grr: number; part: number } | null;
  pctGrrTv: number;
  pctGrrTol: number | null;
  ndc: number;
  pctTolObserved: number | null;
  pctRepeatValues: number | null;
  interactionF: number;
  interactionP: number;
  pooled: boolean;
  // Chart data
  partLabels: string[];
  operatorLabels: string[];
  byPart: { part: string; values: number[]; mean: number }[];
  byOperator: {
    operator: string;
    values: number[];
    mean: number;
    min: number;
    max: number;
  }[];
  interaction: {
    operator: string;
    points: { part: string; mean: number | null }[];
  }[];
  rChart: {
    points: { label: string; operator: string; part: string; range: number }[];
    rBar: number;
    uclR: number;
    lclR: number;
  };
  xBarChart: {
    points: { label: string; operator: string; part: string; mean: number }[];
    xDoubleBar: number;
    uclX: number;
    lclX: number;
  };
}

/**
 * Computes AIAG 4th Edition Two-Way ANOVA Gauge R&R (with interaction pooling at alpha = 0.25).
 */
export function computeAnovaGrr(
  rows: readonly MetrologyVerifyRow[],
  colKey: string,
  toleranceWidth: number | null,
  settings: MetrologyGrrStudySettings = DEFAULT_GRR_SETTINGS,
): AnovaGrrResult {
  const emptyResult: AnovaGrrResult = {
    verdict: "insufficient",
    partsCount: 0,
    operatorsCount: 0,
    trialsCount: 0,
    totalObservations: 0,
    toleranceWidth,
    ev: 0,
    av: 0,
    intSd: 0,
    grr: 0,
    pv: 0,
    tv: 0,
    varRepeat: 0,
    varOperator: 0,
    varInteraction: 0,
    varRepro: 0,
    varGrr: 0,
    varPart: 0,
    varTotal: 0,
    pctContrib: { repeat: 0, repro: 0, grr: 0, part: 0 },
    pctStudyVar: { repeat: 0, repro: 0, grr: 0, part: 0 },
    pctTol: null,
    pctGrrTv: 0,
    pctGrrTol: null,
    ndc: 0,
    pctTolObserved: null,
    pctRepeatValues: null,
    interactionF: 0,
    interactionP: 1,
    pooled: true,
    partLabels: [],
    operatorLabels: [],
    byPart: [],
    byOperator: [],
    interaction: [],
    rChart: { points: [], rBar: 0, uclR: 0, lclR: 0 },
    xBarChart: { points: [], xDoubleBar: 0, uclX: 0, lclX: 0 },
  };

  const obs: { part: string; operator: string; value: number }[] = [];
  const partOrder: string[] = [];
  const partSeen = new Set<string>();
  const opOrder: string[] = [];
  const opSeen = new Set<string>();

  for (const row of rows) {
    const part = row.part.trim();
    const op = row.operator.trim();
    const rawVal = row.values[colKey];
    const raw =
      typeof rawVal === "string"
        ? rawVal.trim()
        : typeof rawVal === "boolean"
          ? ""
          : "";
    if (!part || !op || !raw) continue;
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    obs.push({ part, operator: op, value: val });
    if (!partSeen.has(part)) {
      partSeen.add(part);
      partOrder.push(part);
    }
    if (!opSeen.has(op)) {
      opSeen.add(op);
      opOrder.push(op);
    }
  }

  let pctTolObserved: number | null = null;
  let pctRepeatValues: number | null = null;
  if (obs.length > 0) {
    const uniqueVals = new Set<number>();
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const item of obs) {
      uniqueVals.add(item.value);
      if (item.value < minVal) minVal = item.value;
      if (item.value > maxVal) maxVal = item.value;
    }
    pctRepeatValues = ((obs.length - uniqueVals.size) / obs.length) * 100;
    if (obs.length >= 2 && toleranceWidth !== null && toleranceWidth > 0) {
      pctTolObserved = ((maxVal - minVal) / toleranceWidth) * 100;
    }
  }

  const p = partOrder.length;
  const o = opOrder.length;
  if (p < 2 || o < 2) {
    return {
      ...emptyResult,
      partsCount: p,
      operatorsCount: o,
      totalObservations: obs.length,
      pctTolObserved,
      pctRepeatValues,
    };
  }

  // Group into cells[op][part] -> number[]
  const cells = new Map<string, number[]>();
  const byPartMap = new Map<string, number[]>();
  const byOpMap = new Map<string, number[]>();
  for (const part of partOrder) byPartMap.set(part, []);
  for (const op of opOrder) byOpMap.set(op, []);

  for (const item of obs) {
    const cellKey = `${item.operator}||${item.part}`;
    let list = cells.get(cellKey);
    if (!list) {
      list = [];
      cells.set(cellKey, list);
    }
    list.push(item.value);
    byPartMap.get(item.part)?.push(item.value);
    byOpMap.get(item.operator)?.push(item.value);
  }

  // Require at least 2 trials in cells for repeatability
  let minCellLen = Infinity;
  let maxCellLen = 0;
  for (const op of opOrder) {
    for (const part of partOrder) {
      const len = cells.get(`${op}||${part}`)?.length ?? 0;
      if (len < minCellLen) minCellLen = len;
      if (len > maxCellLen) maxCellLen = len;
    }
  }
  if (minCellLen < 2 || maxCellLen === 0) {
    return {
      ...emptyResult,
      partsCount: p,
      operatorsCount: o,
      totalObservations: obs.length,
      pctTolObserved,
      pctRepeatValues,
    };
  }

  const N = obs.length;
  const grandMean = obs.reduce((acc, item) => acc + item.value, 0) / N;
  const rAvg = N / (p * o);

  // Sum of Squares
  let ssPart = 0;
  for (const part of partOrder) {
    const vals = byPartMap.get(part) ?? [];
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    ssPart += vals.length * (mean - grandMean) ** 2;
  }

  let ssOp = 0;
  for (const op of opOrder) {
    const vals = byOpMap.get(op) ?? [];
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    ssOp += vals.length * (mean - grandMean) ** 2;
  }

  let ssCellsTotal = 0;
  let ssEquip = 0;
  for (const op of opOrder) {
    for (const part of partOrder) {
      const vals = cells.get(`${op}||${part}`) ?? [];
      const cellMean = vals.reduce((a, b) => a + b, 0) / vals.length;
      ssCellsTotal += vals.length * (cellMean - grandMean) ** 2;
      for (const v of vals) {
        ssEquip += (v - cellMean) ** 2;
      }
    }
  }

  const ssInt = Math.max(0, ssCellsTotal - ssPart - ssOp);
  const dfPart = p - 1;
  const dfOp = o - 1;
  const dfInt = dfPart * dfOp;
  const dfEquip = Math.max(1, N - p * o);

  const msPart = ssPart / dfPart;
  const msOp = ssOp / dfOp;
  const msInt = dfInt > 0 ? ssInt / dfInt : 0;
  const msEquip = ssEquip / dfEquip;

  const interactionF = msEquip > 0 ? msInt / msEquip : 0;
  const interactionP = fTestPValue(interactionF, dfInt, dfEquip);
  const pooled = interactionP > 0.25;

  let varRepeat: number;
  let varInteraction: number;
  let varOperator: number;
  let varPart: number;

  if (pooled) {
    const msPooled = (ssEquip + ssInt) / Math.max(1, dfEquip + dfInt);
    varRepeat = msPooled;
    varInteraction = 0;
    varOperator = Math.max(0, (msOp - msPooled) / (p * rAvg));
    varPart = Math.max(0, (msPart - msPooled) / (o * rAvg));
  } else {
    varRepeat = msEquip;
    varInteraction = Math.max(0, (msInt - msEquip) / rAvg);
    varOperator = Math.max(0, (msOp - msInt) / (p * rAvg));
    varPart = Math.max(0, (msPart - msInt) / (o * rAvg));
  }

  const varRepro = varOperator + varInteraction;
  const varGrr = varRepeat + varRepro;
  const varTotal = varGrr + varPart;

  const ev = Math.sqrt(varRepeat);
  const av = Math.sqrt(varOperator);
  const intSd = Math.sqrt(varInteraction);
  const grr = Math.sqrt(varGrr);
  const pv = Math.sqrt(varPart);
  const tv = Math.sqrt(varTotal);

  const mult = settings.studyVarMultiplier > 0 ? settings.studyVarMultiplier : 6;
  const pctContrib =
    varTotal > 0
      ? {
          repeat: (varRepeat / varTotal) * 100,
          repro: (varRepro / varTotal) * 100,
          grr: (varGrr / varTotal) * 100,
          part: (varPart / varTotal) * 100,
        }
      : { repeat: 0, repro: 0, grr: 0, part: 0 };

  const pctStudyVar =
    tv > 0
      ? {
          repeat: (ev / tv) * 100,
          repro: (Math.sqrt(varRepro) / tv) * 100,
          grr: (grr / tv) * 100,
          part: (pv / tv) * 100,
        }
      : { repeat: 0, repro: 0, grr: 0, part: 0 };

  const pctTol =
    toleranceWidth !== null && toleranceWidth > 0
      ? {
          repeat: ((mult * ev) / toleranceWidth) * 100,
          repro: ((mult * Math.sqrt(varRepro)) / toleranceWidth) * 100,
          grr: ((mult * grr) / toleranceWidth) * 100,
          part: ((mult * pv) / toleranceWidth) * 100,
        }
      : null;

  const pctGrrTv = pctStudyVar.grr;
  const pctGrrTol = pctTol ? pctTol.grr : null;
  const ndc = grr > 0 ? Math.floor(1.41 * (pv / grr)) : 0;

  const primaryPct = pctGrrTol ?? pctGrrTv;
  let verdict: MsaVerdict;
  if (primaryPct <= settings.passThresholdPct) {
    verdict = "pass";
  } else if (primaryPct <= settings.marginalThresholdPct) {
    verdict = "marginal";
  } else {
    verdict = "fail";
  }

  // Chart Series
  const byPart = partOrder.map((part) => {
    const values = byPartMap.get(part) ?? [];
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return { part, values, mean };
  });

  const byOperator = opOrder.map((operator) => {
    const values = byOpMap.get(operator) ?? [];
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return {
      operator,
      values,
      mean,
      min: Math.min(...values),
      max: Math.max(...values),
    };
  });

  const interaction = opOrder.map((operator) => ({
    operator,
    points: partOrder.map((part) => {
      const vals = cells.get(`${operator}||${part}`) ?? [];
      return {
        part,
        mean: vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
      };
    }),
  }));

  const rPoints: { label: string; operator: string; part: string; range: number }[] = [];
  const xPoints: { label: string; operator: string; part: string; mean: number }[] = [];
  for (const op of opOrder) {
    for (const part of partOrder) {
      const vals = cells.get(`${op}||${part}`) ?? [];
      if (vals.length === 0) continue;
      const range = Math.max(...vals) - Math.min(...vals);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const label = `${op}·${part}`;
      rPoints.push({ label, operator: op, part, range });
      xPoints.push({ label, operator: op, part, mean });
    }
  }
  const rBar =
    rPoints.length > 0
      ? rPoints.reduce((acc, pt) => acc + pt.range, 0) / rPoints.length
      : 0;
  const subgroupN = Math.max(2, Math.min(10, Math.round(rAvg)));
  const d3 = R_CHART_D3[subgroupN] ?? 0;
  const d4 = R_CHART_D4[subgroupN] ?? 2.574;
  const a2 = XBAR_CHART_A2[subgroupN] ?? 1.023;
  const uclR = d4 * rBar;
  const lclR = d3 * rBar;
  const uclX = grandMean + a2 * rBar;
  const lclX = grandMean - a2 * rBar;

  return {
    verdict,
    partsCount: p,
    operatorsCount: o,
    trialsCount: Math.round(rAvg),
    totalObservations: N,
    toleranceWidth,
    ev,
    av,
    intSd,
    grr,
    pv,
    tv,
    varRepeat,
    varOperator,
    varInteraction,
    varRepro,
    varGrr,
    varPart,
    varTotal,
    pctContrib,
    pctStudyVar,
    pctTol,
    pctGrrTv,
    pctGrrTol,
    ndc,
    pctTolObserved,
    pctRepeatValues,
    interactionF,
    interactionP,
    pooled,
    partLabels: partOrder,
    operatorLabels: opOrder,
    byPart,
    byOperator,
    interaction,
    rChart: { points: rPoints, rBar, uclR, lclR },
    xBarChart: { points: xPoints, xDoubleBar: grandMean, uclX, lclX },
  };
}

// --- Attribute Agreement Analysis (ARR) ---

export function normalizeAttributeValue(
  raw: MetrologyVerifyCellValue | null | undefined,
): "OK" | "NG" | null {
  if (raw === true) return "OK";
  if (raw === false) return "NG";
  if (typeof raw !== "string") return null;
  const upper = raw.trim().toUpperCase();
  if (!upper) return null;
  if (
    upper === "OK" ||
    upper === "PASS" ||
    upper === "GO" ||
    upper === "GOOD" ||
    upper === "1" ||
    upper === "TRUE" ||
    upper === "Y" ||
    upper === "YES"
  ) {
    return "OK";
  }
  if (
    upper === "NG" ||
    upper === "FAIL" ||
    upper === "NOGO" ||
    upper === "NO-GO" ||
    upper === "BAD" ||
    upper === "0" ||
    upper === "FALSE" ||
    upper === "N" ||
    upper === "NO"
  ) {
    return "NG";
  }
  return null;
}

export function attributeValueToBoolean(
  raw: MetrologyVerifyCellValue | null | undefined,
): boolean | null {
  const norm = normalizeAttributeValue(raw);
  if (norm === "OK") return true;
  if (norm === "NG") return false;
  return null;
}

export interface ArrResolvedSpecLimits extends ColumnSpecLimits {
  toleranceWidth: number | null;
  isNumeric: boolean;
  kind: MeasurementColumnSpec["kind"] | null;
}

function parseFiniteSpecNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * Resolves numeric USL / LSL / toleranceWidth for an ARR column.
 * Follows `cpkStats.resolveColumnSpecLimits` for `linear` and `gdt`,
 * and parses `nominal` + `upperTol`/`lowerTol` for numeric `requirement` columns.
 */
export function resolveArrSpecLimits(
  col?: MeasurementColumnSpec,
): ArrResolvedSpecLimits {
  if (!col || !col.isNumeric) {
    return {
      usl: null,
      lsl: null,
      toleranceWidth: null,
      isNumeric: false,
      kind: col?.kind ?? null,
    };
  }

  if (col.kind === "linear" || col.kind === "gdt") {
    const { usl, lsl } = resolveColumnSpecLimits(col);
    const toleranceWidth =
      col.kind === "gdt"
        ? usl !== null && usl > 0
          ? usl
          : null
        : usl !== null && lsl !== null && usl > lsl
          ? usl - lsl
          : null;
    return { usl, lsl, toleranceWidth, isNumeric: true, kind: col.kind };
  }

  if (col.kind === "requirement") {
    const nominal = parseFiniteSpecNumber(col.dimension.nominal);
    if (nominal === null) {
      return {
        usl: null,
        lsl: null,
        toleranceWidth: null,
        isNumeric: true,
        kind: col.kind,
      };
    }
    const upper = parseFiniteSpecNumber(col.dimension.upperTol);
    const lower = parseFiniteSpecNumber(col.dimension.lowerTol);
    const usl = upper !== null ? nominal + upper : null;
    const lsl = lower !== null ? nominal - lower : null;
    const toleranceWidth =
      usl !== null && lsl !== null && usl > lsl ? usl - lsl : null;
    return { usl, lsl, toleranceWidth, isNumeric: true, kind: col.kind };
  }

  return {
    usl: null,
    lsl: null,
    toleranceWidth: null,
    isNumeric: true,
    kind: col.kind,
  };
}

const ARR_LIMIT_EPS = 1e-12;

export function evaluateNumericStandard(
  value: number,
  limits: Pick<ArrResolvedSpecLimits, "usl" | "lsl" | "kind">,
): "OK" | "NG" | null {
  if (!Number.isFinite(value)) return null;
  if (limits.usl === null && limits.lsl === null) return null;
  if (limits.kind === "gdt" && value < -ARR_LIMIT_EPS) return "NG";
  if (limits.usl !== null && value > limits.usl + ARR_LIMIT_EPS) return "NG";
  if (limits.lsl !== null && value < limits.lsl - ARR_LIMIT_EPS) return "NG";
  return "OK";
}

/**
 * Resolves a part's reference standard for ARR.
 * When `col?.isNumeric` is true, numeric strings (including "0" and "1") are parsed as
 * numbers first and evaluated against spec limits; non-numeric / boolean values fall back
 * to `normalizeAttributeValue` for backward compatibility with legacy boolean standards.
 */
export function resolveArrPartStandard(
  raw: MetrologyVerifyCellValue | null | undefined,
  col?: MeasurementColumnSpec,
): { standard: "OK" | "NG" | null; numericRef: number | null } {
  if (col?.isNumeric) {
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (trimmed.length > 0) {
        const num = Number(trimmed);
        if (Number.isFinite(num)) {
          const limits = resolveArrSpecLimits(col);
          return {
            standard: evaluateNumericStandard(num, limits),
            numericRef: num,
          };
        }
      }
    }
    return {
      standard: normalizeAttributeValue(raw),
      numericRef: null,
    };
  }
  return {
    standard: normalizeAttributeValue(raw),
    numericRef: null,
  };
}

export type ArrCapabilityDiagnosis =
  | "strong_capability"
  | "wide_sample_spread"
  | "weak_capability"
  | "insufficient_numeric_ref";

export interface ArrLimitCapabilityPoint {
  part: string;
  x: number;
  ngRate: number;
  okRate: number;
  n: number;
  standard: "OK" | "NG";
}

export interface ArrLimitCapabilityResult {
  side: "lsl" | "usl";
  specLimit: number;
  /** Plan A: Signal Detection Gray Zone [zoneLow, zoneHigh] */
  grayZoneLow: number | null;
  grayZoneHigh: number | null;
  grayZoneWidth: number | null;
  grayZonePctTol: number | null;
  /** Plan A: Distance between closest true-OK and closest true-NG reference samples */
  boundaryGap: number | null;
  boundaryGapPctTol: number | null;
  borderlineSampleCount: number;
  /** Plan B: AIAG 4th Ed. Analytic Method (Probit IRLS) */
  probitStatus: "fitted" | "step_separation" | "insufficient_transition";
  bias: number | null;
  biasPctTol: number | null;
  repeatabilitySd: number | null;
  analyticGrr6Sigma: number | null;
  analyticGrrPctTol: number | null;
  mu50: number | null;
  /** Points for S-curve plotting (sorted by x) */
  points: ArrLimitCapabilityPoint[];
}

export interface ArrNumericCapabilityResult {
  isNumeric: boolean;
  usl: number | null;
  lsl: number | null;
  toleranceWidth: number | null;
  numericPartCount: number;
  /** Worst-case (max) across active limits */
  grayZonePctTol: number | null;
  boundaryGapPctTol: number | null;
  borderlineSampleCount: number;
  /** Fitted Probit analytic %GRR (6σ/Tol) and bias */
  probitFitted: boolean;
  analyticGrrPctTol: number | null;
  maxAbsBias: number | null;
  diagnosis: ArrCapabilityDiagnosis;
  limits: ArrLimitCapabilityResult[];
}

function normalPdf(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

function fitProbitLimit(
  points: readonly { x: number; k: number; n: number }[],
  toleranceWidth: number | null,
): {
  status: "fitted" | "step_separation" | "insufficient_transition";
  mu: number | null;
  sigma: number | null;
} {
  if (points.length < 3) {
    return { status: "insufficient_transition", mu: null, sigma: null };
  }

  const hasZeroOrPartial = points.some((p) => p.k < p.n);
  const hasFullOrPartial = points.some((p) => p.k > 0);
  if (!hasZeroOrPartial || !hasFullOrPartial) {
    return { status: "insufficient_transition", mu: null, sigma: null };
  }

  const allPure = points.every((p) => p.k === 0 || p.k === p.n);
  if (allPure) {
    let maxZeroX = -Infinity;
    let minFullX = Infinity;
    for (const p of points) {
      if (p.k === 0 && p.x > maxZeroX) maxZeroX = p.x;
      if (p.k === p.n && p.x < minFullX) minFullX = p.x;
    }
    if (maxZeroX < minFullX) {
      return { status: "step_separation", mu: null, sigma: null };
    }
  }

  const xs = points.map((p) => p.x);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const xSpan = xMax - xMin;
  if (xSpan <= 1e-12) {
    return { status: "insufficient_transition", mu: null, sigma: null };
  }

  // Center and scale x for numerical stability during IRLS
  const xCenter = (xMin + xMax) / 2;
  const xScale = xSpan / 2;
  const scaled = points.map((p) => ({
    u: (p.x - xCenter) / xScale,
    k: p.k,
    n: p.n,
  }));

  const mixedUs = scaled.filter((p) => p.k > 0 && p.k < p.n).map((p) => p.u);
  let muU =
    mixedUs.length > 0
      ? mixedUs.reduce((a, b) => a + b, 0) / mixedUs.length
      : 0;
  let sigmaU = 0.5;
  let beta = 1 / sigmaU;
  let alpha = -muU * beta;

  const logLik = (a: number, b: number): number => {
    let ll = 0;
    for (const pt of scaled) {
      const p = Math.max(1e-9, Math.min(1 - 1e-9, normalCdf(a + b * pt.u)));
      ll += pt.k * Math.log(p) + (pt.n - pt.k) * Math.log(1 - p);
    }
    return ll;
  };

  let curLl = logLik(alpha, beta);
  for (let iter = 0; iter < 50; iter += 1) {
    let g0 = 0;
    let g1 = 0;
    let h00 = 1e-9;
    let h01 = 0;
    let h11 = 1e-9;

    for (const pt of scaled) {
      const z = alpha + beta * pt.u;
      const p = Math.max(1e-7, Math.min(1 - 1e-7, normalCdf(z)));
      const phi = normalPdf(z);
      const denom = p * (1 - p);
      const scoreWeight = (phi * (pt.k - pt.n * p)) / denom;
      const infoWeight = (pt.n * phi * phi) / denom;
      g0 += scoreWeight;
      g1 += scoreWeight * pt.u;
      h00 += infoWeight;
      h01 += infoWeight * pt.u;
      h11 += infoWeight * pt.u * pt.u;
    }

    const det = h00 * h11 - h01 * h01;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-15) break;

    const dAlpha = (h11 * g0 - h01 * g1) / det;
    const dBeta = (-h01 * g0 + h00 * g1) / det;
    if (!Number.isFinite(dAlpha) || !Number.isFinite(dBeta)) break;

    let step = 1.0;
    let accepted = false;
    for (let ls = 0; ls < 12; ls += 1) {
      const nextA = alpha + step * dAlpha;
      const nextB = beta + step * dBeta;
      if (nextB > 1e-4) {
        const nextLl = logLik(nextA, nextB);
        if (nextLl >= curLl - 1e-9) {
          alpha = nextA;
          beta = nextB;
          curLl = nextLl;
          accepted = true;
          break;
        }
      }
      step *= 0.5;
    }

    if (!accepted) break;
    if (Math.abs(step * dAlpha) < 1e-6 && Math.abs(step * dBeta) < 1e-6) {
      break;
    }
  }

  if (!Number.isFinite(beta) || beta <= 1e-6) {
    return { status: "insufficient_transition", mu: null, sigma: null };
  }

  muU = -alpha / beta;
  sigmaU = 1 / beta;
  const mu = xCenter + muU * xScale;
  const sigma = sigmaU * xScale;
  const maxAllowedSigma = (toleranceWidth ?? xSpan) * 10;

  if (
    !Number.isFinite(mu) ||
    !Number.isFinite(sigma) ||
    sigma <= 1e-9 ||
    sigma > maxAllowedSigma
  ) {
    return { status: "insufficient_transition", mu: null, sigma: null };
  }

  return { status: "fitted", mu, sigma };
}

function analyzeLimitSide(params: {
  side: "lsl" | "usl";
  specLimit: number;
  toleranceWidth: number | null;
  partPoints: readonly {
    part: string;
    x: number;
    okCount: number;
    ngCount: number;
    n: number;
    standard: "OK" | "NG";
  }[];
}): ArrLimitCapabilityResult {
  const sorted = [...params.partPoints].sort((a, b) => a.x - b.x);
  const points: ArrLimitCapabilityPoint[] = sorted.map((p) => ({
    part: p.part,
    x: p.x,
    ngRate: p.ngCount / p.n,
    okRate: p.okCount / p.n,
    n: p.n,
    standard: p.standard,
  }));

  const refSpan =
    sorted.length >= 2 ? sorted[sorted.length - 1].x - sorted[0].x : 0;
  const borderlineBand =
    params.toleranceWidth !== null
      ? params.toleranceWidth * 0.15
      : refSpan * 0.15;
  const borderlineSampleCount = sorted.filter(
    (p) => Math.abs(p.x - params.specLimit) <= borderlineBand,
  ).length;

  // Plan A: Gray Zone (transition band from 0% to 100% response)
  // For USL: response is ngRate (increases with x). For LSL: response is okRate (increases with x).
  const response = (p: ArrLimitCapabilityPoint) =>
    params.side === "usl" ? p.ngRate : p.okRate;

  const nonZero = points.filter((p) => response(p) > 0);
  const nonOne = points.filter((p) => response(p) < 1);
  let grayZoneLow: number | null = null;
  let grayZoneHigh: number | null = null;
  let grayZoneWidth: number | null = null;
  let grayZonePctTol: number | null = null;

  if (nonZero.length > 0 && nonOne.length > 0) {
    const firstNonZeroX = nonZero[0].x;
    const lastNonOneX = nonOne[nonOne.length - 1].x;
    const pureZeroBefore = points.filter(
      (p) => response(p) === 0 && p.x < firstNonZeroX,
    );
    const pureOneAfter = points.filter(
      (p) => response(p) === 1 && p.x > lastNonOneX,
    );
    const startX =
      pureZeroBefore.length > 0
        ? pureZeroBefore[pureZeroBefore.length - 1].x
        : firstNonZeroX;
    const endX =
      pureOneAfter.length > 0 ? pureOneAfter[0].x : lastNonOneX;
    grayZoneLow = Math.min(startX, endX);
    grayZoneHigh = Math.max(startX, endX);
    grayZoneWidth = Math.max(0, grayZoneHigh - grayZoneLow);
    grayZonePctTol =
      params.toleranceWidth !== null && params.toleranceWidth > 0
        ? (grayZoneWidth / params.toleranceWidth) * 100
        : null;
  }

  // Plan A: Boundary Gap between closest true-OK and closest true-NG reference parts
  let boundaryGap: number | null = null;
  let boundaryGapPctTol: number | null = null;
  const okXs = sorted.filter((p) => p.standard === "OK").map((p) => p.x);
  const ngXs = sorted.filter((p) => p.standard === "NG").map((p) => p.x);
  if (okXs.length > 0 && ngXs.length > 0) {
    if (params.side === "usl") {
      const closestOk = Math.max(...okXs);
      const closestNg = Math.min(...ngXs);
      if (closestNg >= closestOk) {
        boundaryGap = closestNg - closestOk;
      }
    } else {
      const closestNg = Math.max(...ngXs);
      const closestOk = Math.min(...okXs);
      if (closestOk >= closestNg) {
        boundaryGap = closestOk - closestNg;
      }
    }
    if (
      boundaryGap !== null &&
      params.toleranceWidth !== null &&
      params.toleranceWidth > 0
    ) {
      boundaryGapPctTol = (boundaryGap / params.toleranceWidth) * 100;
    }
  }

  // Plan B: Probit IRLS
  const probit = fitProbitLimit(
    sorted.map((p) => ({
      x: p.x,
      k: params.side === "usl" ? p.ngCount : p.okCount,
      n: p.n,
    })),
    params.toleranceWidth,
  );

  let bias: number | null = null;
  let biasPctTol: number | null = null;
  let repeatabilitySd: number | null = null;
  let analyticGrr6Sigma: number | null = null;
  let analyticGrrPctTol: number | null = null;

  if (probit.status === "fitted" && probit.mu !== null && probit.sigma !== null) {
    bias =
      params.side === "usl"
        ? probit.mu - params.specLimit
        : params.specLimit - probit.mu;
    repeatabilitySd = probit.sigma;
    analyticGrr6Sigma = 6 * probit.sigma;
    if (params.toleranceWidth !== null && params.toleranceWidth > 0) {
      biasPctTol = (bias / params.toleranceWidth) * 100;
      analyticGrrPctTol = (analyticGrr6Sigma / params.toleranceWidth) * 100;
    }
  }

  return {
    side: params.side,
    specLimit: params.specLimit,
    grayZoneLow,
    grayZoneHigh,
    grayZoneWidth,
    grayZonePctTol,
    boundaryGap,
    boundaryGapPctTol,
    borderlineSampleCount,
    probitStatus: probit.status,
    bias,
    biasPctTol,
    repeatabilitySd,
    analyticGrr6Sigma,
    analyticGrrPctTol,
    mu50: probit.mu,
    points,
  };
}

function computeArrNumericCapability(params: {
  col: MeasurementColumnSpec;
  parts: readonly {
    part: string;
    numericRef: number | null;
    standard: "OK" | "NG" | null;
    okCount: number;
    ngCount: number;
    n: number;
  }[];
  verdict: MsaVerdict;
}): ArrNumericCapabilityResult {
  const spec = resolveArrSpecLimits(params.col);
  const validParts = params.parts.filter(
    (
      p,
    ): p is {
      part: string;
      numericRef: number;
      standard: "OK" | "NG";
      okCount: number;
      ngCount: number;
      n: number;
    } => p.numericRef !== null && p.standard !== null && p.n > 0,
  );

  if (
    validParts.length < 2 ||
    (spec.lsl === null && spec.usl === null)
  ) {
    return {
      isNumeric: true,
      usl: spec.usl,
      lsl: spec.lsl,
      toleranceWidth: spec.toleranceWidth,
      numericPartCount: validParts.length,
      grayZonePctTol: null,
      boundaryGapPctTol: null,
      borderlineSampleCount: 0,
      probitFitted: false,
      analyticGrrPctTol: null,
      maxAbsBias: null,
      diagnosis: "insufficient_numeric_ref",
      limits: [],
    };
  }

  const limits: ArrLimitCapabilityResult[] = [];
  const midpoint =
    spec.lsl !== null && spec.usl !== null
      ? (spec.lsl + spec.usl) / 2
      : null;

  if (spec.lsl !== null) {
    const lslParts =
      midpoint !== null
        ? validParts.filter((p) => p.numericRef <= midpoint)
        : validParts;
    if (lslParts.length > 0) {
      limits.push(
        analyzeLimitSide({
          side: "lsl",
          specLimit: spec.lsl,
          toleranceWidth: spec.toleranceWidth,
          partPoints: lslParts.map((p) => ({
            part: p.part,
            x: p.numericRef,
            okCount: p.okCount,
            ngCount: p.ngCount,
            n: p.n,
            standard: p.standard,
          })),
        }),
      );
    }
  }

  if (spec.usl !== null) {
    const uslParts =
      midpoint !== null
        ? validParts.filter((p) => p.numericRef >= midpoint)
        : validParts;
    if (uslParts.length > 0) {
      limits.push(
        analyzeLimitSide({
          side: "usl",
          specLimit: spec.usl,
          toleranceWidth: spec.toleranceWidth,
          partPoints: uslParts.map((p) => ({
            part: p.part,
            x: p.numericRef,
            okCount: p.okCount,
            ngCount: p.ngCount,
            n: p.n,
            standard: p.standard,
          })),
        }),
      );
    }
  }

  const grayZoneVals = limits
    .map((l) => l.grayZonePctTol)
    .filter((v): v is number => v !== null);
  const boundaryGapVals = limits
    .map((l) => l.boundaryGapPctTol)
    .filter((v): v is number => v !== null);
  const analyticGrrVals = limits
    .map((l) => l.analyticGrrPctTol)
    .filter((v): v is number => v !== null);
  const biasVals = limits
    .map((l) => (l.bias !== null ? Math.abs(l.bias) : null))
    .filter((v): v is number => v !== null);

  const grayZonePctTol =
    grayZoneVals.length > 0 ? Math.max(...grayZoneVals) : null;
  const boundaryGapPctTol =
    boundaryGapVals.length > 0 ? Math.max(...boundaryGapVals) : null;
  const analyticGrrPctTol =
    analyticGrrVals.length > 0 ? Math.max(...analyticGrrVals) : null;
  const maxAbsBias = biasVals.length > 0 ? Math.max(...biasVals) : null;
  const probitFitted = limits.some((l) => l.probitStatus === "fitted");
  const borderlineSampleCount = limits.reduce(
    (sum, l) => sum + l.borderlineSampleCount,
    0,
  );

  const hasBothOkAndNg = limits.some(
    (l) =>
      l.points.some((pt) => pt.standard === "OK") &&
      l.points.some((pt) => pt.standard === "NG"),
  );
  const hasMixedRatings = validParts.some(
    (p) => p.okCount > 0 && p.ngCount > 0,
  );

  let diagnosis: ArrCapabilityDiagnosis;
  if (!hasBothOkAndNg) {
    diagnosis = "insufficient_numeric_ref";
  } else if (
    params.verdict === "fail" ||
    (probitFitted && analyticGrrPctTol !== null && analyticGrrPctTol > 30) ||
    (hasMixedRatings && grayZonePctTol !== null && grayZonePctTol > 30)
  ) {
    diagnosis = "weak_capability";
  } else if (
    params.verdict === "pass" &&
    (boundaryGapPctTol === null ||
      boundaryGapPctTol > 30 ||
      borderlineSampleCount === 0)
  ) {
    diagnosis = "wide_sample_spread";
  } else if (
    params.verdict === "pass" &&
    boundaryGapPctTol !== null &&
    boundaryGapPctTol <= 30 &&
    (grayZonePctTol === null || grayZonePctTol <= 30)
  ) {
    diagnosis = "strong_capability";
  } else {
    diagnosis = "weak_capability";
  }

  return {
    isNumeric: true,
    usl: spec.usl,
    lsl: spec.lsl,
    toleranceWidth: spec.toleranceWidth,
    numericPartCount: validParts.length,
    grayZonePctTol,
    boundaryGapPctTol,
    borderlineSampleCount,
    probitFitted,
    analyticGrrPctTol,
    maxAbsBias,
    diagnosis,
    limits,
  };
}

export interface AttributeArrResult {
  verdict: MsaVerdict;
  partsCount: number;
  operatorsCount: number;
  trialsCount: number;
  hasStandards: boolean;
  withinByOperator: { operator: string; matched: number; total: number; pct: number }[];
  vsStandardByOperator: {
    operator: string;
    matched: number;
    total: number;
    pct: number;
  }[];
  withinAvgPct: number;
  vsStandardAvgPct: number;
  betweenOperatorsPct: number;
  allVsStandardPct: number;
  fleissKappa: number;
  /** Miss Rate (β): % of individual ratings on NG-standard parts mistakenly rated OK */
  missRatePct: number | null;
  /** False Alarm Rate (α): % of individual ratings on OK-standard parts mistakenly rated NG */
  falseAlarmRatePct: number | null;
  partMatrix: {
    part: string;
    standard: "OK" | "NG" | null;
    numericRef: number | null;
    okRate: number | null;
    allAgree: boolean;
    allMatchStandard: boolean;
    byOperator: {
      operator: string;
      trials: ("OK" | "NG" | null)[];
      withinConsistent: boolean;
      matchesStandard: boolean;
    }[];
  }[];
  numericAnalysis: ArrNumericCapabilityResult | null;
}

export function computeAttributeArr(
  rows: readonly MetrologyVerifyRow[],
  standards: Readonly<Record<string, Readonly<Record<string, MetrologyVerifyCellValue>>>>,
  colKey: string,
  settings: MetrologyArrStudySettings = DEFAULT_ARR_SETTINGS,
  col?: MeasurementColumnSpec,
): AttributeArrResult {
  const empty: AttributeArrResult = {
    verdict: "insufficient",
    partsCount: 0,
    operatorsCount: 0,
    trialsCount: 0,
    hasStandards: false,
    withinByOperator: [],
    vsStandardByOperator: [],
    withinAvgPct: 0,
    vsStandardAvgPct: 0,
    betweenOperatorsPct: 0,
    allVsStandardPct: 0,
    fleissKappa: 0,
    missRatePct: null,
    falseAlarmRatePct: null,
    partMatrix: [],
    numericAnalysis: null,
  };

  const partOrder: string[] = [];
  const partSeen = new Set<string>();
  const opOrder: string[] = [];
  const opSeen = new Set<string>();
  const cells = new Map<string, ("OK" | "NG")[]>();

  for (const row of rows) {
    const part = row.part.trim();
    const op = row.operator.trim();
    if (!part || !op) continue;
    if (!partSeen.has(part)) {
      partSeen.add(part);
      partOrder.push(part);
    }
    if (!opSeen.has(op)) {
      opSeen.add(op);
      opOrder.push(op);
    }
    const norm = normalizeAttributeValue(row.values[colKey] ?? "");
    if (norm) {
      const key = `${op}||${part}`;
      let list = cells.get(key);
      if (!list) {
        list = [];
        cells.set(key, list);
      }
      list.push(norm);
    }
  }

  if (partOrder.length === 0 || opOrder.length === 0 || cells.size === 0) {
    return empty;
  }

  let maxTrials = 0;
  for (const list of cells.values()) {
    if (list.length > maxTrials) maxTrials = list.length;
  }

  const withinByOperator = opOrder.map((op) => {
    let matched = 0;
    let total = 0;
    for (const part of partOrder) {
      const list = cells.get(`${op}||${part}`) ?? [];
      if (list.length === 0) continue;
      total += 1;
      if (list.every((v) => v === list[0])) {
        matched += 1;
      }
    }
    return {
      operator: op,
      matched,
      total,
      pct: total > 0 ? (matched / total) * 100 : 0,
    };
  });

  const partStandardByPart = new Map<
    string,
    { standard: "OK" | "NG" | null; numericRef: number | null }
  >();
  for (const part of partOrder) {
    partStandardByPart.set(
      part,
      resolveArrPartStandard(standards[part]?.[colKey], col),
    );
  }

  const vsStandardByOperator = opOrder.map((op) => {
    let matched = 0;
    let total = 0;
    for (const part of partOrder) {
      const std = partStandardByPart.get(part)?.standard ?? null;
      const list = cells.get(`${op}||${part}`) ?? [];
      if (!std || list.length === 0) continue;
      total += 1;
      if (list.every((v) => v === std)) {
        matched += 1;
      }
    }
    return {
      operator: op,
      matched,
      total,
      pct: total > 0 ? (matched / total) * 100 : 0,
    };
  });

  let betweenMatched = 0;
  let betweenTotal = 0;
  let allVsStdMatched = 0;
  let allVsStdTotal = 0;
  let missDenominator = 0;
  let missCount = 0;
  let falseAlarmDenominator = 0;
  let falseAlarmCount = 0;

  // Fleiss' Kappa across all ratings per part
  let totalOk = 0;
  let totalNg = 0;
  let totalRatings = 0;
  const partAgreementP: number[] = [];
  const numericCapabilityParts: {
    part: string;
    numericRef: number | null;
    standard: "OK" | "NG" | null;
    okCount: number;
    ngCount: number;
    n: number;
  }[] = [];

  const partMatrix = partOrder.map((part) => {
    const resolvedStd = partStandardByPart.get(part) ?? {
      standard: null,
      numericRef: null,
    };
    const std = resolvedStd.standard;
    const numericRef = resolvedStd.numericRef;
    const allPartValues: ("OK" | "NG")[] = [];
    const byOperator = opOrder.map((op) => {
      const list = cells.get(`${op}||${part}`) ?? [];
      allPartValues.push(...list);
      const withinConsistent =
        list.length > 0 && list.every((v) => v === list[0]);
      const matchesStandard =
        std !== null && list.length > 0 && list.every((v) => v === std);
      return {
        operator: op,
        trials: list as ("OK" | "NG" | null)[],
        withinConsistent,
        matchesStandard,
      };
    });

    const allAgree =
      allPartValues.length > 0 &&
      allPartValues.every((v) => v === allPartValues[0]);
    if (allPartValues.length > 0) {
      betweenTotal += 1;
      if (allAgree) betweenMatched += 1;
    }

    const allMatchStandard =
      std !== null &&
      allPartValues.length > 0 &&
      allPartValues.every((v) => v === std);
    if (std !== null && allPartValues.length > 0) {
      allVsStdTotal += 1;
      if (allMatchStandard) allVsStdMatched += 1;
      if (std === "NG") {
        missDenominator += allPartValues.length;
        missCount += allPartValues.filter((v) => v === "OK").length;
      } else if (std === "OK") {
        falseAlarmDenominator += allPartValues.length;
        falseAlarmCount += allPartValues.filter((v) => v === "NG").length;
      }
    }

    const n = allPartValues.length;
    const okCount = allPartValues.filter((v) => v === "OK").length;
    const ngCount = n - okCount;
    const okRate = n > 0 ? okCount / n : null;
    numericCapabilityParts.push({
      part,
      numericRef,
      standard: std,
      okCount,
      ngCount,
      n,
    });
    if (n >= 2) {
      totalOk += okCount;
      totalNg += ngCount;
      totalRatings += n;
      const pi =
        (okCount * (okCount - 1) + ngCount * (ngCount - 1)) / (n * (n - 1));
      partAgreementP.push(pi);
    }

    return {
      part,
      standard: std,
      numericRef,
      okRate,
      allAgree,
      allMatchStandard,
      byOperator,
    };
  });

  const withinAvgPct =
    withinByOperator.length > 0
      ? withinByOperator.reduce((a, b) => a + b.pct, 0) / withinByOperator.length
      : 0;
  const vsStandardAvgPct =
    vsStandardByOperator.filter((x) => x.total > 0).length > 0
      ? vsStandardByOperator
          .filter((x) => x.total > 0)
          .reduce((a, b) => a + b.pct, 0) /
        vsStandardByOperator.filter((x) => x.total > 0).length
      : 0;
  const betweenOperatorsPct =
    betweenTotal > 0 ? (betweenMatched / betweenTotal) * 100 : 0;
  const allVsStandardPct =
    allVsStdTotal > 0 ? (allVsStdMatched / allVsStdTotal) * 100 : 0;

  let fleissKappa = 0;
  if (partAgreementP.length > 0 && totalRatings > 0) {
    const pBar =
      partAgreementP.reduce((a, b) => a + b, 0) / partAgreementP.length;
    const pOk = totalOk / totalRatings;
    const pNg = totalNg / totalRatings;
    const pe = pOk * pOk + pNg * pNg;
    if (1 - pe > 1e-9) {
      fleissKappa = (pBar - pe) / (1 - pe);
    } else if (Math.abs(pBar - 1) < 1e-9) {
      fleissKappa = 1;
    }
  }

  const missRatePct =
    missDenominator > 0 ? (missCount / missDenominator) * 100 : null;
  const falseAlarmRatePct =
    falseAlarmDenominator > 0
      ? (falseAlarmCount / falseAlarmDenominator) * 100
      : null;
  const hasStandards = allVsStdTotal > 0;

  const maxMiss = settings.maxMissRatePct ?? DEFAULT_ARR_SETTINGS.maxMissRatePct ?? 2;
  const maxFalseAlarm =
    settings.maxFalseAlarmRatePct ?? DEFAULT_ARR_SETTINGS.maxFalseAlarmRatePct ?? 5;

  let verdict: MsaVerdict;
  if (betweenTotal === 0) {
    verdict = "insufficient";
  } else {
    const refPct = hasStandards ? allVsStandardPct : betweenOperatorsPct;
    const missOk = missRatePct === null || missRatePct <= maxMiss;
    const falseAlarmOk =
      falseAlarmRatePct === null || falseAlarmRatePct <= maxFalseAlarm;
    if (
      refPct >= settings.passThresholdPct &&
      fleissKappa >= settings.kappaThreshold &&
      missOk &&
      falseAlarmOk
    ) {
      verdict = "pass";
    } else if (refPct >= settings.passThresholdPct * 0.8 || fleissKappa >= 0.4) {
      verdict = "marginal";
    } else {
      verdict = "fail";
    }
  }

  const numericAnalysis =
    col?.isNumeric
      ? computeArrNumericCapability({
          col,
          parts: numericCapabilityParts,
          verdict,
        })
      : null;

  return {
    verdict,
    partsCount: partOrder.length,
    operatorsCount: opOrder.length,
    trialsCount: maxTrials,
    hasStandards,
    withinByOperator,
    vsStandardByOperator,
    withinAvgPct,
    vsStandardAvgPct,
    betweenOperatorsPct,
    allVsStandardPct,
    fleissKappa,
    missRatePct,
    falseAlarmRatePct,
    partMatrix,
    numericAnalysis,
  };
}

// --- Verify Study Accessors & Cross-Design Import ---

export function getOrCreateGrrStudy(
  design: MetrologyDesign,
  channel: MetrologyChannel,
): MetrologyGrrStudy {
  const existing = design.verify?.grr?.[channel];
  if (existing) return existing;
  return {
    settings: { ...DEFAULT_GRR_SETTINGS },
    rows: generateVerifyStudyRows(DEFAULT_GRR_SETTINGS),
  };
}

export function getOrCreateArrStudy(
  design: MetrologyDesign,
  channel: MetrologyChannel,
): MetrologyArrStudy {
  const existing = design.verify?.arr?.[channel];
  if (existing) return existing;
  return {
    settings: { ...DEFAULT_ARR_SETTINGS },
    standards: {},
    rows: generateVerifyStudyRows(DEFAULT_ARR_SETTINGS),
  };
}

export function updateDesignGrrStudy(
  design: MetrologyDesign,
  channel: MetrologyChannel,
  study: MetrologyGrrStudy,
  timestamp?: string,
): MetrologyDesign {
  const now = timestamp ?? new Date().toISOString();
  const nextVerify: MetrologyVerifyData = {
    ...design.verify,
    grr: {
      ...design.verify?.grr,
      [channel]: study,
    },
  };
  return {
    ...design,
    updatedAt: now,
    verify: nextVerify,
  };
}

export function updateDesignArrStudy(
  design: MetrologyDesign,
  channel: MetrologyChannel,
  study: MetrologyArrStudy,
  timestamp?: string,
): MetrologyDesign {
  const now = timestamp ?? new Date().toISOString();
  const nextVerify: MetrologyVerifyData = {
    ...design.verify,
    arr: {
      ...design.verify?.arr,
      [channel]: study,
    },
  };
  return {
    ...design,
    updatedAt: now,
    verify: nextVerify,
  };
}

export function hasAnyVerifyData(design: MetrologyDesign): boolean {
  const v = design.verify;
  if (!v) return false;
  const hasNonEmptyValues = (rows?: readonly MetrologyVerifyRow[]) =>
    Boolean(
      rows?.some((r) =>
        Object.values(r.values).some((val) =>
          typeof val === "boolean" ? true : val.trim().length > 0,
        ),
      ),
    );
  return (
    hasNonEmptyValues(v.grr?.lab?.rows) ||
    hasNonEmptyValues(v.grr?.gage?.rows) ||
    hasNonEmptyValues(v.arr?.lab?.rows) ||
    hasNonEmptyValues(v.arr?.gage?.rows)
  );
}

export function previewVerifyImport(params: {
  source: MetrologyDesign;
  target: MetrologyDesign;
  allScopedDimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
}): {
  grrLabKeys: string[];
  grrGageKeys: string[];
  arrLabKeys: string[];
  arrGageKeys: string[];
  totalMatchedKeys: number;
} {
  const matchKeys = (
    channel: MetrologyChannel,
    outputType: MetrologyOutputType,
  ): string[] => {
    const srcCols = buildMetrologyVerifyColumns({
      design: params.source,
      allScopedDimensions: params.allScopedDimensions,
      pointGroups: params.pointGroups,
      channel,
      outputType,
    });
    const tgtCols = buildMetrologyVerifyColumns({
      design: params.target,
      allScopedDimensions: params.allScopedDimensions,
      pointGroups: params.pointGroups,
      channel,
      outputType,
    });
    const srcSet = new Set(srcCols.map((c) => c.key));
    return tgtCols.map((c) => c.key).filter((k) => srcSet.has(k));
  };

  const grrLabKeys = params.source.verify?.grr?.lab
    ? matchKeys("lab", "variable")
    : [];
  const grrGageKeys = params.source.verify?.grr?.gage
    ? matchKeys("gage", "variable")
    : [];
  const arrLabKeys = params.source.verify?.arr?.lab
    ? matchKeys("lab", "attribute")
    : [];
  const arrGageKeys = params.source.verify?.arr?.gage
    ? matchKeys("gage", "attribute")
    : [];

  return {
    grrLabKeys,
    grrGageKeys,
    arrLabKeys,
    arrGageKeys,
    totalMatchedKeys:
      grrLabKeys.length +
      grrGageKeys.length +
      arrLabKeys.length +
      arrGageKeys.length,
  };
}

export function applyVerifyImport(params: {
  source: MetrologyDesign;
  target: MetrologyDesign;
  allScopedDimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
  timestamp?: string;
}): MetrologyDesign {
  const preview = previewVerifyImport(params);
  if (preview.totalMatchedKeys === 0) return params.target;

  const copyRowsForKeys = (
    srcRows: readonly MetrologyVerifyRow[],
    keys: readonly string[],
  ): MetrologyVerifyRow[] => {
    const keySet = new Set(keys);
    return srcRows.map((row) => {
      const nextValues: Record<string, MetrologyVerifyCellValue> = {};
      for (const [k, v] of Object.entries(row.values)) {
        if (keySet.has(k)) nextValues[k] = v;
      }
      return {
        ...row,
        id: makeFreshRowId("vrow"),
        values: nextValues,
      };
    });
  };

  let next = params.target;
  if (preview.grrLabKeys.length > 0 && params.source.verify?.grr?.lab) {
    const src = params.source.verify.grr.lab;
    next = updateDesignGrrStudy(
      next,
      "lab",
      {
        settings: { ...src.settings },
        rows: copyRowsForKeys(src.rows, preview.grrLabKeys),
      },
      params.timestamp,
    );
  }
  if (preview.grrGageKeys.length > 0 && params.source.verify?.grr?.gage) {
    const src = params.source.verify.grr.gage;
    next = updateDesignGrrStudy(
      next,
      "gage",
      {
        settings: { ...src.settings },
        rows: copyRowsForKeys(src.rows, preview.grrGageKeys),
      },
      params.timestamp,
    );
  }
  if (preview.arrLabKeys.length > 0 && params.source.verify?.arr?.lab) {
    const src = params.source.verify.arr.lab;
    const keySet = new Set(preview.arrLabKeys);
    const nextStandards: Record<string, Record<string, MetrologyVerifyCellValue>> = {};
    for (const [part, cols] of Object.entries(src.standards)) {
      const filtered: Record<string, MetrologyVerifyCellValue> = {};
      for (const [k, v] of Object.entries(cols)) {
        if (keySet.has(k)) filtered[k] = v;
      }
      if (Object.keys(filtered).length > 0) nextStandards[part] = filtered;
    }
    next = updateDesignArrStudy(
      next,
      "lab",
      {
        settings: { ...src.settings },
        standards: nextStandards,
        rows: copyRowsForKeys(src.rows, preview.arrLabKeys),
      },
      params.timestamp,
    );
  }
  if (preview.arrGageKeys.length > 0 && params.source.verify?.arr?.gage) {
    const src = params.source.verify.arr.gage;
    const keySet = new Set(preview.arrGageKeys);
    const nextStandards: Record<string, Record<string, MetrologyVerifyCellValue>> = {};
    for (const [part, cols] of Object.entries(src.standards)) {
      const filtered: Record<string, MetrologyVerifyCellValue> = {};
      for (const [k, v] of Object.entries(cols)) {
        if (keySet.has(k)) filtered[k] = v;
      }
      if (Object.keys(filtered).length > 0) nextStandards[part] = filtered;
    }
    next = updateDesignArrStudy(
      next,
      "gage",
      {
        settings: { ...src.settings },
        standards: nextStandards,
        rows: copyRowsForKeys(src.rows, preview.arrGageKeys),
      },
      params.timestamp,
    );
  }

  return next;
}
