import type {
  AnnotationKind,
  Dimension,
  DrawingEntry,
  MetrologyAuxLine,
  MetrologyCircle,
  MetrologyConstraintState,
  MetrologyDesign,
  MetrologyDimensionEntry,
  MetrologyEllipse,
  MetrologyFigure,
  MetrologyFigureView,
  MetrologyGagePlan,
  MetrologyGageSpec,
  MetrologyLabPlan,
  MetrologyLabSpec,
  MetrologyPlane,
  MetrologyPoint,
  MetrologyStep,
  MetrologyStepMention,
  PageGridConfig,
  ProjectData,
} from "../types/project";
import {
  getAnnotationKind,
  getGdtSymbolGlyph,
  getMaterialConditionGlyph,
} from "./annotations";
import { formatTolerance, getAnnotationPage } from "./dimensions";
import { formatMarkerLocation } from "./drawingGrid";
import {
  SCOPE_UNASSIGNED_PAGE,
  type PrimaryMeasurableKind,
} from "./measurementScope";

export const METROLOGY_CONSTRAINT_STATES: readonly MetrologyConstraintState[] = [
  "free",
  "restrict",
  "constraint",
];

function makeFreshId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function clampNormalizedCoord(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

export function nextMetrologyDesignName(
  existingDesigns: readonly MetrologyDesign[],
  basePrefix = "Metrology",
): string {
  const existing = new Set(
    existingDesigns.map((d) => d.name.trim().toLowerCase()),
  );
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `${basePrefix}-${String(i).padStart(2, "0")}`;
    if (!existing.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `${basePrefix}-${Date.now().toString().slice(-4)}`;
}

export function resolveUniqueMetrologyDesignName(
  existingDesigns: readonly MetrologyDesign[],
  preferredName: string,
): string {
  const base = preferredName.trim() || nextMetrologyDesignName(existingDesigns);
  const existing = new Set(
    existingDesigns.map((d) => d.name.trim().toLowerCase()),
  );
  if (!existing.has(base.toLowerCase())) {
    return base;
  }
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base} (${i})`;
    if (!existing.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `${base} (${Date.now().toString().slice(-4)})`;
}

export function createMetrologyDesign(params: {
  partId: string;
  drawingId: string;
  annotsetId: string;
  name?: string;
  existingDesigns: readonly MetrologyDesign[];
  idFactory?: (prefix: string) => string;
  timestamp?: string;
}): MetrologyDesign {
  const idFactory = params.idFactory ?? makeFreshId;
  const now = params.timestamp ?? new Date().toISOString();
  const preferredName =
    params.name?.trim() || nextMetrologyDesignName(params.existingDesigns);
  const uniqueName = resolveUniqueMetrologyDesignName(
    params.existingDesigns,
    preferredName,
  );

  return {
    id: idFactory("mtd"),
    partId: params.partId,
    drawingId: params.drawingId,
    annotsetId: params.annotsetId,
    name: uniqueName,
    createdAt: now,
    updatedAt: now,
    includedDimensionIds: [],
    entries: {},
  };
}

function cloneFigureWithFreshIds(
  fig: MetrologyFigure,
  idFactory: (prefix: string) => string,
  entryPointIdMap?: Map<string, string>,
): MetrologyFigure {
  const pointIdMap = new Map<string, string>();
  const points = fig.points.map((pt) => {
    const nextId = entryPointIdMap?.get(pt.id) ?? idFactory("mpt");
    pointIdMap.set(pt.id, nextId);
    const remappedRefPointId = pt.refPointId
      ? entryPointIdMap?.get(pt.refPointId) ?? pt.refPointId
      : undefined;
    return {
      ...pt,
      id: nextId,
      ...(remappedRefPointId ? { refPointId: remappedRefPointId } : {}),
    };
  });

  const lineIdMap = new Map<string, string>();
  const rawLines = fig.lines.map((ln) => {
    const nextId = idFactory("mln");
    lineIdMap.set(ln.id, nextId);
    return { ...ln, id: nextId };
  });

  const remapPointIds = (ids?: string[]) =>
    ids?.map((id) => pointIdMap.get(id) ?? id);
  const remapLineIds = (ids?: string[]) =>
    ids?.map((id) => lineIdMap.get(id) ?? id);

  const lines = rawLines.map((ln) => ({
    ...ln,
    ...(ln.sourcePointIds ? { sourcePointIds: remapPointIds(ln.sourcePointIds) } : {}),
    ...(ln.sourceLineIds ? { sourceLineIds: remapLineIds(ln.sourceLineIds) } : {}),
  }));

  const circles = fig.circles?.map((c) => ({
    ...c,
    id: idFactory("mcir"),
    ...(c.sourcePointIds ? { sourcePointIds: remapPointIds(c.sourcePointIds) } : {}),
  }));

  const ellipses = fig.ellipses?.map((e) => ({
    ...e,
    id: idFactory("melp"),
    ...(e.sourcePointIds ? { sourcePointIds: remapPointIds(e.sourcePointIds) } : {}),
  }));

  const planes = fig.planes?.map((pl) => ({
    ...pl,
    id: idFactory("mpln"),
    vertices: pl.vertices.map((v) => ({ ...v })),
    ...(pl.sourcePointIds ? { sourcePointIds: remapPointIds(pl.sourcePointIds) } : {}),
  }));

  return {
    ...fig,
    id: idFactory("fig"),
    view: { ...fig.view },
    points,
    lines,
    ...(circles ? { circles } : {}),
    ...(ellipses ? { ellipses } : {}),
    ...(planes ? { planes } : {}),
  };
}

function clonePlansFigures(
  entry: MetrologyDimensionEntry,
  idFactory: (prefix: string) => string,
  entryPointIdMap: Map<string, string>,
): {
  labPlans?: MetrologyLabPlan[];
  gagePlans?: MetrologyGagePlan[];
  labFigures: MetrologyFigure[];
  gageFigures: MetrologyFigure[];
} {
  const labPlans =
    entry.labPlans && entry.labPlans.length > 0
      ? entry.labPlans.map((p) => ({
          ...p,
          id: idFactory("lplan"),
          steps: p.steps.map((s) => ({ ...s, id: idFactory("step") })),
          ...(p.figures !== undefined
            ? {
                figures: p.figures.map((f) =>
                  cloneFigureWithFreshIds(f, idFactory, entryPointIdMap),
                ),
              }
            : {}),
        }))
      : undefined;

  const gagePlans =
    entry.gagePlans && entry.gagePlans.length > 0
      ? entry.gagePlans.map((p) => ({
          ...p,
          id: idFactory("gplan"),
          steps: p.steps.map((s) => ({ ...s, id: idFactory("step") })),
          ...(p.figures !== undefined
            ? {
                figures: p.figures.map((f) =>
                  cloneFigureWithFreshIds(f, idFactory, entryPointIdMap),
                ),
              }
            : {}),
        }))
      : undefined;

  const primaryLab = labPlans?.find((p) => p.selected) ?? labPlans?.[0];
  const primaryGage = gagePlans?.find((p) => p.selected) ?? gagePlans?.[0];

  const labFigures =
    primaryLab?.figures !== undefined
      ? primaryLab.figures
      : entry.labFigures.map((f) =>
          cloneFigureWithFreshIds(f, idFactory, entryPointIdMap),
        );
  const gageFigures =
    primaryGage?.figures !== undefined
      ? primaryGage.figures
      : entry.gageFigures.map((f) =>
          cloneFigureWithFreshIds(f, idFactory, entryPointIdMap),
        );

  return { labPlans, gagePlans, labFigures, gageFigures };
}

function cloneEntryWithFreshIds(
  entry: MetrologyDimensionEntry,
  targetDimensionId: string,
  idFactory: (prefix: string) => string,
): MetrologyDimensionEntry {
  const entryPointIdMap = new Map<string, string>();
  const all = collectAllEntryFigures(entry);
  for (const fig of [...all.lab, ...all.gage]) {
    for (const pt of fig.points) {
      entryPointIdMap.set(pt.id, idFactory("mpt"));
    }
  }
  const cloned = clonePlansFigures(entry, idFactory, entryPointIdMap);
  return {
    dimensionId: targetDimensionId,
    lab: {
      equipmentName: entry.lab.equipmentName,
      fixtureName: entry.lab.fixtureName,
      ...(entry.lab.outputType ? { outputType: entry.lab.outputType } : {}),
      ...(entry.lab.constraintState ? { constraintState: entry.lab.constraintState } : {}),
      steps: entry.lab.steps.map((s) => ({ ...s, id: idFactory("step") })),
    },
    gage: {
      gageName: entry.gage.gageName,
      ...(entry.gage.fixtureName !== undefined
        ? { fixtureName: entry.gage.fixtureName }
        : {}),
      ...(entry.gage.gageType ? { gageType: entry.gage.gageType } : {}),
      ...(entry.gage.inspectionFrequency !== undefined
        ? { inspectionFrequency: entry.gage.inspectionFrequency }
        : {}),
      ...(entry.gage.outputType ? { outputType: entry.gage.outputType } : {}),
      ...(entry.gage.constraintState ? { constraintState: entry.gage.constraintState } : {}),
      steps: entry.gage.steps.map((s) => ({ ...s, id: idFactory("step") })),
    },
    ...(cloned.labPlans ? { labPlans: cloned.labPlans } : {}),
    ...(cloned.gagePlans ? { gagePlans: cloned.gagePlans } : {}),
    labFigures: cloned.labFigures,
    gageFigures: cloned.gageFigures,
    updatedAt: entry.updatedAt,
  };
}

export function duplicateMetrologyDesign(params: {
  source: MetrologyDesign;
  existingDesigns: readonly MetrologyDesign[];
  name?: string;
  idFactory?: (prefix: string) => string;
  timestamp?: string;
}): MetrologyDesign {
  const idFactory = params.idFactory ?? makeFreshId;
  const now = params.timestamp ?? new Date().toISOString();
  const preferredName = params.name?.trim() || `${params.source.name} Copy`;
  const uniqueName = resolveUniqueMetrologyDesignName(
    params.existingDesigns,
    preferredName,
  );

  const clonedEntries: Record<string, MetrologyDimensionEntry> = {};
  for (const [dimId, entry] of Object.entries(params.source.entries)) {
    clonedEntries[dimId] = cloneEntryWithFreshIds(entry, dimId, idFactory);
  }

  return {
    id: idFactory("mtd"),
    partId: params.source.partId,
    drawingId: params.source.drawingId,
    annotsetId: params.source.annotsetId,
    name: uniqueName,
    createdAt: now,
    updatedAt: now,
    locked: false,
    ...(params.source.includedDimensionIds
      ? { includedDimensionIds: [...params.source.includedDimensionIds] }
      : {}),
    entries: clonedEntries,
  };
}

export function lockMetrologyDesign(
  design: MetrologyDesign,
  timestamp?: string,
): MetrologyDesign {
  if (design.locked) return design;
  const now = timestamp ?? new Date().toISOString();
  return {
    ...design,
    locked: true,
    lockedAt: now,
    updatedAt: now,
  };
}

export function getIncludedDimensionsForMetrologyDesign(
  design: MetrologyDesign,
  allScopedDimensions: readonly Dimension[],
): Dimension[] {
  if (design.includedDimensionIds === undefined) {
    return [...allScopedDimensions];
  }
  const includedSet = new Set(design.includedDimensionIds);
  return allScopedDimensions.filter((d) => includedSet.has(d.id));
}

export function addDimensionsToMetrologyDesign(
  design: MetrologyDesign,
  dimensionIds: readonly string[],
  timestamp?: string,
): MetrologyDesign {
  if (design.includedDimensionIds === undefined) {
    return design;
  }
  const existing = new Set(design.includedDimensionIds);
  const toAdd: string[] = [];
  for (const id of dimensionIds) {
    if (!existing.has(id)) {
      existing.add(id);
      toAdd.push(id);
    }
  }
  if (toAdd.length === 0) return design;
  return {
    ...design,
    updatedAt: timestamp ?? new Date().toISOString(),
    includedDimensionIds: [...design.includedDimensionIds, ...toAdd],
  };
}

export function removeDimensionsFromMetrologyDesign(
  design: MetrologyDesign,
  dimensionIds: readonly string[],
  allScopedDimensions: readonly Dimension[],
  timestamp?: string,
): MetrologyDesign {
  const removeSet = new Set(dimensionIds);
  const baseIds =
    design.includedDimensionIds ?? allScopedDimensions.map((d) => d.id);
  const nextIds = baseIds.filter((id) => !removeSet.has(id));
  if (
    design.includedDimensionIds !== undefined &&
    nextIds.length === baseIds.length
  ) {
    return design;
  }
  return {
    ...design,
    updatedAt: timestamp ?? new Date().toISOString(),
    includedDimensionIds: nextIds,
  };
}

export function removeDimensionFromMetrologyDesign(
  design: MetrologyDesign,
  dimensionId: string,
  allScopedDimensions: readonly Dimension[],
  timestamp?: string,
): MetrologyDesign {
  return removeDimensionsFromMetrologyDesign(
    design,
    [dimensionId],
    allScopedDimensions,
    timestamp,
  );
}

export type MetrologyFilterStatus = "all" | "included" | "excluded";

export interface MetrologyDimensionFilterRule {
  query?: string;
  /** Multi-select annotation kinds; empty/omitted = all */
  kinds?: ReadonlySet<PrimaryMeasurableKind>;
  /** Multi-select dimensionType strings ("" = untyped); empty/omitted = all */
  dimensionTypes?: ReadonlySet<string>;
  /** Multi-select pages (SCOPE_UNASSIGNED_PAGE for unassigned); empty/omitted = all */
  pages?: ReadonlySet<number>;
  balloonRange?: string;
  status?: MetrologyFilterStatus;
}

export function parseBalloonRangeExpression(expr: string): Set<number> | null {
  const trimmed = expr.trim();
  if (!trimmed) return null;
  const tokens = trimmed.split(/[\s,;，]+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const result = new Set<number>();
  for (const token of tokens) {
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) continue;
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      const cappedEnd = Math.min(end, start + 10000);
      for (let n = start; n <= cappedEnd; n += 1) {
        result.add(n);
      }
      continue;
    }
    if (/^\d+$/.test(token)) {
      const n = Number(token);
      if (Number.isSafeInteger(n)) {
        result.add(n);
      }
    }
  }
  return result.size > 0 ? result : null;
}

export function filterDimensionsByMetrologyRule(
  dimensions: readonly Dimension[],
  rule: MetrologyDimensionFilterRule,
  alreadyIncludedIds?: ReadonlySet<string>,
): Dimension[] {
  const status = rule.status ?? "all";
  const balloonSet = rule.balloonRange
    ? parseBalloonRangeExpression(rule.balloonRange)
    : null;
  const query = rule.query?.trim().toLowerCase() ?? "";

  return dimensions.filter((dim) => {
    const isIncluded = alreadyIncludedIds?.has(dim.id) ?? false;
    if (status === "included" && !isIncluded) {
      return false;
    }
    if (status === "excluded" && isIncluded) {
      return false;
    }
    if (rule.kinds && rule.kinds.size > 0) {
      const kind = getAnnotationKind(dim) as PrimaryMeasurableKind;
      if (!rule.kinds.has(kind)) return false;
    }
    if (rule.dimensionTypes && rule.dimensionTypes.size > 0) {
      if (!rule.dimensionTypes.has(dim.dimensionType)) return false;
    }
    if (rule.pages && rule.pages.size > 0) {
      const pageKey = getAnnotationPage(dim) ?? SCOPE_UNASSIGNED_PAGE;
      if (!rule.pages.has(pageKey)) return false;
    }
    if (balloonSet && !balloonSet.has(dim.balloonNumber)) {
      return false;
    }
    if (query) {
      const hay =
        `#${dim.balloonNumber} ${dim.balloonNumber} ${dim.name} ${dim.dimensionType} ${dim.nominal} ${dim.notes}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

export function getMetrologyDimensionsForAnnotset(
  dimensions: readonly Dimension[],
  drawingId: string,
  annotsetId: string,
): Dimension[] {
  return dimensions.filter((d) => {
    if (d.drawingId !== drawingId) return false;
    if ((d.annotsetId ?? null) !== annotsetId) return false;
    const kind = getAnnotationKind(d);
    return kind === "linear" || kind === "gdt" || kind === "requirement";
  });
}

export function createEmptyMetrologyDimensionEntry(
  dimensionId: string,
): MetrologyDimensionEntry {
  return {
    dimensionId,
    lab: {
      equipmentName: "",
      fixtureName: "",
      steps: [],
    },
    gage: {
      gageName: "",
      fixtureName: "",
      inspectionFrequency: "",
      steps: [],
    },
    labFigures: [],
    gageFigures: [],
  };
}

export function getOrCreateMetrologyDimensionEntry(
  design: MetrologyDesign,
  dimensionId: string,
): MetrologyDimensionEntry {
  return design.entries[dimensionId] ?? createEmptyMetrologyDimensionEntry(dimensionId);
}

export function updateMetrologyDimensionEntry(
  design: MetrologyDesign,
  dimensionId: string,
  updater: (current: MetrologyDimensionEntry) => MetrologyDimensionEntry,
  timestamp?: string,
): MetrologyDesign {
  const now = timestamp ?? new Date().toISOString();
  const current = getOrCreateMetrologyDimensionEntry(design, dimensionId);
  const nextEntry = {
    ...updater(current),
    dimensionId,
    updatedAt: now,
  };
  return {
    ...design,
    updatedAt: now,
    entries: {
      ...design.entries,
      [dimensionId]: nextEntry,
    },
  };
}

export function getMetrologyEntryStatus(entry: MetrologyDimensionEntry | undefined): {
  hasLab: boolean;
  hasGage: boolean;
  figureCount: number;
  unlockedFigureCount: number;
  needsReviewCount: number;
} {
  if (!entry) {
    return {
      hasLab: false,
      hasGage: false,
      figureCount: 0,
      unlockedFigureCount: 0,
      needsReviewCount: 0,
    };
  }
  const labPlans = resolveLabPlans(entry);
  const gagePlans = resolveGagePlans(entry);
  const all = collectAllEntryFigures(entry);
  const hasLab =
    labPlans.some(
      (p) =>
        p.equipmentName.trim().length > 0 ||
        p.fixtureName.trim().length > 0 ||
        Boolean(p.constraintState) ||
        p.steps.length > 0,
    ) || all.lab.length > 0;
  const hasGage =
    gagePlans.some(
      (p) =>
        p.gageName.trim().length > 0 ||
        (p.fixtureName ?? "").trim().length > 0 ||
        (p.gageType ?? "").trim().length > 0 ||
        (p.inspectionFrequency ?? "").trim().length > 0 ||
        Boolean(p.constraintState) ||
        p.steps.length > 0,
    ) || all.gage.length > 0;
  const allFigs = [...all.lab, ...all.gage];
  const unlockedFigureCount = allFigs.filter((f) => !f.locked).length;
  const needsReviewCount = allFigs.filter((f) => Boolean(f.needsReview)).length;
  return {
    hasLab,
    hasGage,
    figureCount: allFigs.length,
    unlockedFigureCount,
    needsReviewCount,
  };
}

function toLabSpec(plan: MetrologyLabPlan): MetrologyLabSpec {
  return {
    equipmentName: plan.equipmentName,
    fixtureName: plan.fixtureName,
    ...(plan.outputType ? { outputType: plan.outputType } : {}),
    ...(plan.constraintState ? { constraintState: plan.constraintState } : {}),
    steps: [...plan.steps],
  };
}

function toGageSpec(plan: MetrologyGagePlan): MetrologyGageSpec {
  return {
    gageName: plan.gageName,
    ...(plan.fixtureName !== undefined ? { fixtureName: plan.fixtureName } : {}),
    ...(plan.gageType ? { gageType: plan.gageType } : {}),
    ...(plan.inspectionFrequency !== undefined
      ? { inspectionFrequency: plan.inspectionFrequency }
      : {}),
    ...(plan.outputType ? { outputType: plan.outputType } : {}),
    ...(plan.constraintState ? { constraintState: plan.constraintState } : {}),
    steps: [...plan.steps],
  };
}

export function resolveLabPlans(entry: MetrologyDimensionEntry): MetrologyLabPlan[] {
  if (entry.labPlans && entry.labPlans.length > 0) {
    return entry.labPlans;
  }
  return [
    {
      id: "lab-plan-1",
      name: "Plan 1",
      selected: true,
      equipmentName: entry.lab.equipmentName,
      fixtureName: entry.lab.fixtureName,
      ...(entry.lab.outputType ? { outputType: entry.lab.outputType } : {}),
      ...(entry.lab.constraintState ? { constraintState: entry.lab.constraintState } : {}),
      steps: [...entry.lab.steps],
    },
  ];
}

export function resolveGagePlans(entry: MetrologyDimensionEntry): MetrologyGagePlan[] {
  if (entry.gagePlans && entry.gagePlans.length > 0) {
    return entry.gagePlans;
  }
  return [
    {
      id: "gage-plan-1",
      name: "Plan 1",
      selected: true,
      gageName: entry.gage.gageName,
      ...(entry.gage.fixtureName !== undefined
        ? { fixtureName: entry.gage.fixtureName }
        : {}),
      ...(entry.gage.gageType ? { gageType: entry.gage.gageType } : {}),
      ...(entry.gage.inspectionFrequency !== undefined
        ? { inspectionFrequency: entry.gage.inspectionFrequency }
        : {}),
      ...(entry.gage.outputType ? { outputType: entry.gage.outputType } : {}),
      ...(entry.gage.constraintState ? { constraintState: entry.gage.constraintState } : {}),
      steps: [...entry.gage.steps],
    },
  ];
}

function getLegacyPrimaryPlanId<T extends { id: string; selected: boolean }>(
  plans: readonly T[],
): string | null {
  return (plans.find((p) => p.selected) ?? plans[0])?.id ?? null;
}

export function resolveLabPlanFigures(
  entry: MetrologyDimensionEntry,
  planId: string,
): MetrologyFigure[] {
  const plans = resolveLabPlans(entry);
  const plan = plans.find((p) => p.id === planId);
  if (!plan) return [];
  if (plan.figures !== undefined) return plan.figures;
  return getLegacyPrimaryPlanId(plans) === plan.id ? entry.labFigures : [];
}

export function resolveGagePlanFigures(
  entry: MetrologyDimensionEntry,
  planId: string,
): MetrologyFigure[] {
  const plans = resolveGagePlans(entry);
  const plan = plans.find((p) => p.id === planId);
  if (!plan) return [];
  if (plan.figures !== undefined) return plan.figures;
  return getLegacyPrimaryPlanId(plans) === plan.id ? entry.gageFigures : [];
}

export function collectAllEntryFigures(entry: MetrologyDimensionEntry): {
  lab: MetrologyFigure[];
  gage: MetrologyFigure[];
} {
  const labPlans = resolveLabPlans(entry);
  const gagePlans = resolveGagePlans(entry);
  const lab: MetrologyFigure[] = [];
  const gage: MetrologyFigure[] = [];
  const seenLab = new Set<string>();
  const seenGage = new Set<string>();

  for (const plan of labPlans) {
    for (const fig of resolveLabPlanFigures(entry, plan.id)) {
      if (!seenLab.has(fig.id)) {
        seenLab.add(fig.id);
        lab.push(fig);
      }
    }
  }
  for (const fig of entry.labFigures) {
    if (!seenLab.has(fig.id)) {
      seenLab.add(fig.id);
      lab.push(fig);
    }
  }

  for (const plan of gagePlans) {
    for (const fig of resolveGagePlanFigures(entry, plan.id)) {
      if (!seenGage.has(fig.id)) {
        seenGage.add(fig.id);
        gage.push(fig);
      }
    }
  }
  for (const fig of entry.gageFigures) {
    if (!seenGage.has(fig.id)) {
      seenGage.add(fig.id);
      gage.push(fig);
    }
  }

  return { lab, gage };
}

export function applyLabPlanFigures(
  entry: MetrologyDimensionEntry,
  planId: string,
  figures: readonly MetrologyFigure[],
): MetrologyDimensionEntry {
  const plans = resolveLabPlans(entry);
  const legacyPrimaryId = getLegacyPrimaryPlanId(plans);
  const nextPlans = plans.map((p) => {
    const resolved =
      p.id === planId
        ? [...figures]
        : p.figures !== undefined
          ? p.figures
          : p.id === legacyPrimaryId
            ? entry.labFigures
            : [];
    return { ...p, figures: resolved };
  });
  const primary = nextPlans.find((p) => p.selected) ?? nextPlans[0];
  return {
    ...entry,
    labPlans: nextPlans,
    labFigures: primary?.figures ? [...primary.figures] : [],
  };
}

export function applyGagePlanFigures(
  entry: MetrologyDimensionEntry,
  planId: string,
  figures: readonly MetrologyFigure[],
): MetrologyDimensionEntry {
  const plans = resolveGagePlans(entry);
  const legacyPrimaryId = getLegacyPrimaryPlanId(plans);
  const nextPlans = plans.map((p) => {
    const resolved =
      p.id === planId
        ? [...figures]
        : p.figures !== undefined
          ? p.figures
          : p.id === legacyPrimaryId
            ? entry.gageFigures
            : [];
    return { ...p, figures: resolved };
  });
  const primary = nextPlans.find((p) => p.selected) ?? nextPlans[0];
  return {
    ...entry,
    gagePlans: nextPlans,
    gageFigures: primary?.figures ? [...primary.figures] : [],
  };
}

function ensureAtLeastOneSelected<T extends { selected: boolean }>(plans: readonly T[]): T[] {
  if (plans.length === 0) return [];
  if (plans.some((p) => p.selected)) return [...plans];
  return plans.map((p, idx) => (idx === 0 ? { ...p, selected: true } : p));
}

export function applyLabPlans(
  entry: MetrologyDimensionEntry,
  plans: readonly MetrologyLabPlan[],
): MetrologyDimensionEntry {
  const normalized = ensureAtLeastOneSelected(plans);
  const primary = normalized.find((p) => p.selected) ?? normalized[0];
  const syncedFigures = primary
    ? primary.figures !== undefined
      ? [...primary.figures]
      : resolveLabPlanFigures(entry, primary.id)
    : [];
  return {
    ...entry,
    lab: primary ? toLabSpec(primary) : entry.lab,
    labPlans: normalized,
    labFigures: syncedFigures,
  };
}

export function applyGagePlans(
  entry: MetrologyDimensionEntry,
  plans: readonly MetrologyGagePlan[],
): MetrologyDimensionEntry {
  const normalized = ensureAtLeastOneSelected(plans);
  const primary = normalized.find((p) => p.selected) ?? normalized[0];
  const syncedFigures = primary
    ? primary.figures !== undefined
      ? [...primary.figures]
      : resolveGagePlanFigures(entry, primary.id)
    : [];
  return {
    ...entry,
    gage: primary ? toGageSpec(primary) : entry.gage,
    gagePlans: normalized,
    gageFigures: syncedFigures,
  };
}

export function nextMetrologyPlanName(
  plans: readonly { name: string }[],
  prefix = "Plan",
): string {
  const used = new Set(plans.map((p) => p.name.trim().toLowerCase()));
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `${prefix} ${i}`;
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `${prefix} ${plans.length + 1}`;
}

export function addLabPlan(
  entry: MetrologyDimensionEntry,
  idFactory: (prefix: string) => string = makeFreshId,
  name?: string,
): { entry: MetrologyDimensionEntry; planId: string } {
  const existing = resolveLabPlans(entry);
  const planId = idFactory("lplan");
  const newPlan: MetrologyLabPlan = {
    id: planId,
    name: name?.trim() || nextMetrologyPlanName(existing),
    selected: false,
    equipmentName: "",
    fixtureName: "",
    steps: [],
    figures: [],
  };
  return {
    entry: applyLabPlans(entry, [...existing, newPlan]),
    planId,
  };
}

export function addGagePlan(
  entry: MetrologyDimensionEntry,
  idFactory: (prefix: string) => string = makeFreshId,
  name?: string,
): { entry: MetrologyDimensionEntry; planId: string } {
  const existing = resolveGagePlans(entry);
  const planId = idFactory("gplan");
  const newPlan: MetrologyGagePlan = {
    id: planId,
    name: name?.trim() || nextMetrologyPlanName(existing),
    selected: false,
    gageName: "",
    fixtureName: "",
    inspectionFrequency: "",
    steps: [],
    figures: [],
  };
  return {
    entry: applyGagePlans(entry, [...existing, newPlan]),
    planId,
  };
}

export function updateLabPlan(
  entry: MetrologyDimensionEntry,
  planId: string,
  updater: (plan: MetrologyLabPlan) => MetrologyLabPlan,
): MetrologyDimensionEntry {
  const plans = resolveLabPlans(entry);
  const next = plans.map((p) => (p.id === planId ? { ...updater(p), id: p.id } : p));
  return applyLabPlans(entry, next);
}

export function updateGagePlan(
  entry: MetrologyDimensionEntry,
  planId: string,
  updater: (plan: MetrologyGagePlan) => MetrologyGagePlan,
): MetrologyDimensionEntry {
  const plans = resolveGagePlans(entry);
  const next = plans.map((p) => (p.id === planId ? { ...updater(p), id: p.id } : p));
  return applyGagePlans(entry, next);
}

export function renameLabPlan(
  entry: MetrologyDimensionEntry,
  planId: string,
  name: string,
): MetrologyDimensionEntry {
  const trimmed = name.trim();
  if (!trimmed) return entry;
  return updateLabPlan(entry, planId, (p) => ({ ...p, name: trimmed }));
}

export function renameGagePlan(
  entry: MetrologyDimensionEntry,
  planId: string,
  name: string,
): MetrologyDimensionEntry {
  const trimmed = name.trim();
  if (!trimmed) return entry;
  return updateGagePlan(entry, planId, (p) => ({ ...p, name: trimmed }));
}

export function toggleLabPlanSelected(
  entry: MetrologyDimensionEntry,
  planId: string,
): MetrologyDimensionEntry {
  const plans = resolveLabPlans(entry);
  const target = plans.find((p) => p.id === planId);
  if (!target) return entry;
  const selectedCount = plans.filter((p) => p.selected).length;
  if (target.selected && selectedCount <= 1) {
    return entry;
  }
  const next = plans.map((p) =>
    p.id === planId ? { ...p, selected: !p.selected } : p,
  );
  return applyLabPlans(entry, next);
}

export function toggleGagePlanSelected(
  entry: MetrologyDimensionEntry,
  planId: string,
): MetrologyDimensionEntry {
  const plans = resolveGagePlans(entry);
  const target = plans.find((p) => p.id === planId);
  if (!target) return entry;
  const selectedCount = plans.filter((p) => p.selected).length;
  if (target.selected && selectedCount <= 1) {
    return entry;
  }
  const next = plans.map((p) =>
    p.id === planId ? { ...p, selected: !p.selected } : p,
  );
  return applyGagePlans(entry, next);
}

export function removeLabPlan(
  entry: MetrologyDimensionEntry,
  planId: string,
): MetrologyDimensionEntry {
  const plans = resolveLabPlans(entry);
  if (plans.length <= 1) return entry;
  const next = plans.filter((p) => p.id !== planId);
  if (next.length === plans.length) return entry;
  return applyLabPlans(entry, next);
}

export function removeGagePlan(
  entry: MetrologyDimensionEntry,
  planId: string,
): MetrologyDimensionEntry {
  const plans = resolveGagePlans(entry);
  if (plans.length <= 1) return entry;
  const next = plans.filter((p) => p.id !== planId);
  if (next.length === plans.length) return entry;
  return applyGagePlans(entry, next);
}

export function addMetrologyStep(
  steps: readonly MetrologyStep[],
  text: string,
  idFactory: (prefix: string) => string = makeFreshId,
  mentions?: readonly MetrologyStepMention[],
): MetrologyStep[] {
  const trimmed = text.trim();
  if (!trimmed) return [...steps];
  const nextStep: MetrologyStep =
    mentions && mentions.length > 0
      ? { id: idFactory("step"), text: trimmed, mentions: [...mentions] }
      : { id: idFactory("step"), text: trimmed };
  return [...steps, nextStep];
}

export function updateMetrologyStep(
  steps: readonly MetrologyStep[],
  stepId: string,
  text: string,
  mentions?: readonly MetrologyStepMention[],
): MetrologyStep[] {
  return steps.map((s) => {
    if (s.id !== stepId) return s;
    if (mentions === undefined) {
      return { ...s, text };
    }
    if (mentions.length === 0) {
      const { mentions: _removed, ...rest } = s;
      return { ...rest, text };
    }
    return { ...s, text, mentions: [...mentions] };
  });
}

export function removeMetrologyStep(
  steps: readonly MetrologyStep[],
  stepId: string,
): MetrologyStep[] {
  return steps.filter((s) => s.id !== stepId);
}

export function moveMetrologyStep(
  steps: readonly MetrologyStep[],
  stepId: string,
  direction: "up" | "down",
): MetrologyStep[] {
  const idx = steps.findIndex((s) => s.id === stepId);
  if (idx < 0) return [...steps];
  const targetIdx = direction === "up" ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= steps.length) return [...steps];
  const copy = [...steps];
  const [item] = copy.splice(idx, 1);
  copy.splice(targetIdx, 0, item);
  return copy;
}

function nextSequentialLabel(existingNames: readonly string[], prefix: string): string {
  const used = new Set(existingNames.map((n) => n.trim().toUpperCase()));
  for (let i = 1; i < 10000; i += 1) {
    const candidate = `${prefix}${i}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return `${prefix}${Date.now().toString().slice(-4)}`;
}

export function isMetrologyPointReference(pt: MetrologyPoint): boolean {
  return Boolean(pt.refPointId || pt.refDrawingPointId);
}

export function resolveMetrologyPointDisplayName(
  pt: MetrologyPoint,
  allDimensionPoints: readonly MetrologyPoint[],
  allDrawingPoints?: readonly Dimension[],
): string {
  if (pt.refPointId) {
    const target = allDimensionPoints.find((p) => p.id === pt.refPointId);
    const resolved = target?.name.trim() || pt.name.trim();
    return `@${resolved}`;
  }
  if (pt.refDrawingPointId) {
    const target = allDrawingPoints?.find((d) => d.id === pt.refDrawingPointId);
    const resolved = target
      ? target.name.trim() || `#${target.balloonNumber}`
      : pt.name.trim();
    return `@${resolved}`;
  }
  return pt.name;
}

export function nextMetrologyPointName(points: readonly MetrologyPoint[]): string {
  return nextSequentialLabel(
    points.filter((p) => !isMetrologyPointReference(p)).map((p) => p.name),
    "P",
  );
}

export function nextMetrologyLineName(lines: readonly MetrologyAuxLine[]): string {
  return nextSequentialLabel(
    lines.map((l) => l.name),
    "L",
  );
}

export function collectEntryPoints(
  entry: MetrologyDimensionEntry,
): MetrologyPoint[] {
  const points: MetrologyPoint[] = [];
  const all = collectAllEntryFigures(entry);
  for (const fig of [...all.lab, ...all.gage]) {
    points.push(...fig.points);
  }
  return points;
}

export function collectEntryLines(
  entry: MetrologyDimensionEntry,
): MetrologyAuxLine[] {
  const lines: MetrologyAuxLine[] = [];
  const all = collectAllEntryFigures(entry);
  for (const fig of [...all.lab, ...all.gage]) {
    lines.push(...fig.lines);
  }
  return lines;
}

export function isMetrologyPointNameTaken(
  points: readonly MetrologyPoint[],
  candidateName: string,
  excludePointId?: string,
): boolean {
  const normalized = candidateName.trim().toLowerCase();
  if (!normalized) return false;
  return points.some(
    (p) =>
      !isMetrologyPointReference(p) &&
      p.id !== excludePointId &&
      p.name.trim().toLowerCase() === normalized,
  );
}

export interface MetrologyPointRefCandidate {
  kind: "mtdPoint" | "drawingPoint";
  id: string;
  name: string;
  token: string;
  subtitle?: string;
}

export function buildPointReferenceCandidates(params: {
  allDimensionPoints: readonly MetrologyPoint[];
  currentFigurePointIds: ReadonlySet<string>;
  allDrawingPoints?: readonly Dimension[];
  pointFigureTitleById?: ReadonlyMap<string, string>;
}): MetrologyPointRefCandidate[] {
  const out: MetrologyPointRefCandidate[] = [];
  for (const p of params.allDimensionPoints) {
    if (isMetrologyPointReference(p)) continue;
    if (params.currentFigurePointIds.has(p.id)) continue;
    const name = p.name.trim();
    if (!name) continue;
    out.push({
      kind: "mtdPoint",
      id: p.id,
      name,
      token: `@${name}`,
      subtitle: params.pointFigureTitleById?.get(p.id),
    });
  }
  for (const d of params.allDrawingPoints ?? []) {
    const name = d.name.trim();
    if (!name) continue;
    const page = getAnnotationPage(d);
    out.push({
      kind: "drawingPoint",
      id: d.id,
      name,
      token: `@${name}`,
      subtitle: ["POINT", page !== null ? `P${page}` : ""].filter(Boolean).join(" · "),
    });
  }
  return out;
}

export function filterPointReferenceCandidates(
  candidates: readonly MetrologyPointRefCandidate[],
  query: string,
): MetrologyPointRefCandidate[] {
  const q = query.trim().toLowerCase();
  const scored: Array<{ candidate: MetrologyPointRefCandidate; score: number }> = [];
  for (const c of candidates) {
    const groupBase = c.kind === "mtdPoint" ? 0 : 100;
    if (!q) {
      scored.push({ candidate: c, score: groupBase });
      continue;
    }
    const nameLower = c.name.toLowerCase();
    const subLower = (c.subtitle ?? "").toLowerCase();
    let matchScore: number | null = null;
    if (nameLower === q) matchScore = 0;
    else if (nameLower.startsWith(q)) matchScore = 1;
    else if (nameLower.includes(q) || subLower.includes(q)) matchScore = 2;
    if (matchScore === null) continue;
    scored.push({ candidate: c, score: groupBase + matchScore });
  }
  scored.sort((a, b) => a.score - b.score);
  return scored.map((s) => s.candidate);
}

export type PointRenameResolution =
  | { ok: true; mode: "plain"; name: string }
  | { ok: true; mode: "ref_mtd"; refPointId: string; name: string }
  | { ok: true; mode: "ref_drawing"; refDrawingPointId: string; name: string }
  | { ok: false; reason: "empty" }
  | { ok: false; reason: "duplicate"; name: string }
  | { ok: false; reason: "ref_same_figure"; targetName: string }
  | { ok: false; reason: "ref_not_found"; targetName: string };

export function resolvePointRenameInput(params: {
  rawValue: string;
  editingPointId: string;
  allDimensionPoints: readonly MetrologyPoint[];
  currentFigurePointIds: ReadonlySet<string>;
  allDrawingPoints?: readonly Dimension[];
}): PointRenameResolution {
  const trimmed = params.rawValue.trim();
  if (!trimmed) return { ok: false, reason: "empty" };

  if (trimmed.startsWith("@")) {
    const targetName = trimmed.slice(1).trim();
    if (!targetName) return { ok: false, reason: "ref_not_found", targetName: "" };
    const targetLower = targetName.toLowerCase();

    const mtdTarget = params.allDimensionPoints.find(
      (p) =>
        !isMetrologyPointReference(p) &&
        !params.currentFigurePointIds.has(p.id) &&
        p.name.trim().toLowerCase() === targetLower,
    );
    if (mtdTarget) {
      return {
        ok: true,
        mode: "ref_mtd",
        refPointId: mtdTarget.id,
        name: mtdTarget.name.trim(),
      };
    }

    const sameFigTarget = params.allDimensionPoints.find(
      (p) =>
        !isMetrologyPointReference(p) &&
        params.currentFigurePointIds.has(p.id) &&
        p.name.trim().toLowerCase() === targetLower,
    );
    if (sameFigTarget) {
      return {
        ok: false,
        reason: "ref_same_figure",
        targetName: sameFigTarget.name.trim(),
      };
    }

    const drwTarget = (params.allDrawingPoints ?? []).find(
      (d) => d.name.trim().toLowerCase() === targetLower,
    );
    if (drwTarget) {
      return {
        ok: true,
        mode: "ref_drawing",
        refDrawingPointId: drwTarget.id,
        name: drwTarget.name.trim(),
      };
    }

    return { ok: false, reason: "ref_not_found", targetName };
  }

  if (
    isMetrologyPointNameTaken(
      params.allDimensionPoints,
      trimmed,
      params.editingPointId,
    )
  ) {
    return { ok: false, reason: "duplicate", name: trimmed };
  }

  return { ok: true, mode: "plain", name: trimmed };
}

export function isMetrologyLineNameTaken(
  lines: readonly MetrologyAuxLine[],
  candidateName: string,
  excludeLineId?: string,
): boolean {
  const normalized = candidateName.trim().toLowerCase();
  if (!normalized) return false;
  return lines.some(
    (l) => l.id !== excludeLineId && l.name.trim().toLowerCase() === normalized,
  );
}

export function nextMetrologyCircleName(
  circles: readonly MetrologyCircle[],
): string {
  return nextSequentialLabel(
    circles.map((c) => c.name),
    "C",
  );
}

export function nextMetrologyEllipseName(
  ellipses: readonly MetrologyEllipse[],
): string {
  return nextSequentialLabel(
    ellipses.map((e) => e.name),
    "E",
  );
}

export function nextMetrologyPlaneName(
  planes: readonly MetrologyPlane[],
): string {
  return nextSequentialLabel(
    planes.map((p) => p.name),
    "PL",
  );
}

export function collectPlanPoints(
  figures: readonly MetrologyFigure[],
): MetrologyPoint[] {
  const points: MetrologyPoint[] = [];
  for (const fig of figures) {
    points.push(...fig.points);
  }
  return points;
}

export function collectPlanLines(
  figures: readonly MetrologyFigure[],
): MetrologyAuxLine[] {
  const lines: MetrologyAuxLine[] = [];
  for (const fig of figures) {
    lines.push(...fig.lines);
  }
  return lines;
}

export function collectPlanCircles(
  figures: readonly MetrologyFigure[],
): MetrologyCircle[] {
  const circles: MetrologyCircle[] = [];
  for (const fig of figures) {
    if (fig.circles) circles.push(...fig.circles);
  }
  return circles;
}

export function collectPlanEllipses(
  figures: readonly MetrologyFigure[],
): MetrologyEllipse[] {
  const ellipses: MetrologyEllipse[] = [];
  for (const fig of figures) {
    if (fig.ellipses) ellipses.push(...fig.ellipses);
  }
  return ellipses;
}

export function collectPlanPlanes(
  figures: readonly MetrologyFigure[],
): MetrologyPlane[] {
  const planes: MetrologyPlane[] = [];
  for (const fig of figures) {
    if (fig.planes) planes.push(...fig.planes);
  }
  return planes;
}

export function collectEntryCircles(
  entry: MetrologyDimensionEntry,
): MetrologyCircle[] {
  const circles: MetrologyCircle[] = [];
  const all = collectAllEntryFigures(entry);
  for (const fig of [...all.lab, ...all.gage]) {
    if (fig.circles) circles.push(...fig.circles);
  }
  return circles;
}

export function collectEntryEllipses(
  entry: MetrologyDimensionEntry,
): MetrologyEllipse[] {
  const ellipses: MetrologyEllipse[] = [];
  const all = collectAllEntryFigures(entry);
  for (const fig of [...all.lab, ...all.gage]) {
    if (fig.ellipses) ellipses.push(...fig.ellipses);
  }
  return ellipses;
}

export function collectEntryPlanes(
  entry: MetrologyDimensionEntry,
): MetrologyPlane[] {
  const planes: MetrologyPlane[] = [];
  const all = collectAllEntryFigures(entry);
  for (const fig of [...all.lab, ...all.gage]) {
    if (fig.planes) planes.push(...fig.planes);
  }
  return planes;
}

export function isMetrologyCircleNameTaken(
  circles: readonly MetrologyCircle[],
  candidateName: string,
  excludeCircleId?: string,
): boolean {
  const normalized = candidateName.trim().toLowerCase();
  if (!normalized) return false;
  return circles.some(
    (c) => c.id !== excludeCircleId && c.name.trim().toLowerCase() === normalized,
  );
}

export function isMetrologyEllipseNameTaken(
  ellipses: readonly MetrologyEllipse[],
  candidateName: string,
  excludeEllipseId?: string,
): boolean {
  const normalized = candidateName.trim().toLowerCase();
  if (!normalized) return false;
  return ellipses.some(
    (e) => e.id !== excludeEllipseId && e.name.trim().toLowerCase() === normalized,
  );
}

export function isMetrologyPlaneNameTaken(
  planes: readonly MetrologyPlane[],
  candidateName: string,
  excludePlaneId?: string,
): boolean {
  const normalized = candidateName.trim().toLowerCase();
  if (!normalized) return false;
  return planes.some(
    (p) => p.id !== excludePlaneId && p.name.trim().toLowerCase() === normalized,
  );
}

export function findOverlaysInNormalizedRect(params: {
  points: readonly MetrologyPoint[];
  lines: readonly MetrologyAuxLine[];
  circles?: readonly MetrologyCircle[];
  ellipses?: readonly MetrologyEllipse[];
  planes?: readonly MetrologyPlane[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}): {
  pointIds: string[];
  lineIds: string[];
  circleIds: string[];
  ellipseIds: string[];
  planeIds: string[];
} {
  const {
    points,
    lines,
    circles = [],
    ellipses = [],
    planes = [],
    minX,
    maxX,
    minY,
    maxY,
  } = params;
  const inRect = (x: number, y: number) =>
    x >= minX && x <= maxX && y >= minY && y <= maxY;

  const pointIds = points.filter((p) => inRect(p.x, p.y)).map((p) => p.id);
  const lineIds = lines
    .filter((l) => {
      const mx = (l.x1 + l.x2) / 2;
      const my = (l.y1 + l.y2) / 2;
      return inRect(l.x1, l.y1) || inRect(l.x2, l.y2) || inRect(mx, my);
    })
    .map((l) => l.id);
  const circleIds = circles.filter((c) => inRect(c.cx, c.cy)).map((c) => c.id);
  const ellipseIds = ellipses.filter((e) => inRect(e.cx, e.cy)).map((e) => e.id);
  const planeIds = planes
    .filter((pl) => {
      if (pl.vertices.length === 0) return false;
      const cx =
        pl.vertices.reduce((s, v) => s + v.x, 0) / pl.vertices.length;
      const cy =
        pl.vertices.reduce((s, v) => s + v.y, 0) / pl.vertices.length;
      return inRect(cx, cy) || pl.vertices.some((v) => inRect(v.x, v.y));
    })
    .map((pl) => pl.id);

  return { pointIds, lineIds, circleIds, ellipseIds, planeIds };
}

export function isMetrologyFigureTitleTaken(
  title: string,
  existingFigures: readonly MetrologyFigure[],
  excludeFigureId?: string,
): boolean {
  const normalized = title.trim().toLowerCase();
  if (!normalized) return false;
  return existingFigures.some(
    (fig) =>
      fig.id !== excludeFigureId &&
      fig.title.trim().toLowerCase() === normalized,
  );
}

export function nextMetrologyFigureTitle(
  existingFigures: readonly MetrologyFigure[],
  prefix = "Figure",
): string {
  let idx = 1;
  while (isMetrologyFigureTitleTaken(`${prefix}${idx}`, existingFigures)) {
    idx += 1;
  }
  return `${prefix}${idx}`;
}

export function resolveUniqueMetrologyFigureTitle(
  existingFigures: readonly MetrologyFigure[],
  preferredTitle: string,
): string {
  const base = preferredTitle.trim() || nextMetrologyFigureTitle(existingFigures);
  if (!isMetrologyFigureTitleTaken(base, existingFigures)) {
    return base;
  }
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base} (${i})`;
    if (!isMetrologyFigureTitleTaken(candidate, existingFigures)) {
      return candidate;
    }
  }
  return `${base} (${Date.now().toString().slice(-4)})`;
}

export interface MetrologyFigurePasteConflict {
  kind: "point" | "line" | "circle" | "ellipse" | "plane";
  name: string;
}

export function detectFigurePasteConflicts(
  copiedFigure: MetrologyFigure,
  targetPlanFigures: readonly MetrologyFigure[],
): MetrologyFigurePasteConflict[] {
  const conflicts: MetrologyFigurePasteConflict[] = [];
  const existingPointNames = new Set(
    collectPlanPoints(targetPlanFigures)
      .filter((p) => !isMetrologyPointReference(p))
      .map((p) => p.name.trim().toLowerCase())
      .filter(Boolean),
  );
  const existingLineNames = new Set(
    collectPlanLines(targetPlanFigures)
      .map((l) => l.name.trim().toLowerCase())
      .filter(Boolean),
  );
  const existingCircleNames = new Set(
    collectPlanCircles(targetPlanFigures)
      .map((c) => c.name.trim().toLowerCase())
      .filter(Boolean),
  );
  const existingEllipseNames = new Set(
    collectPlanEllipses(targetPlanFigures)
      .map((e) => e.name.trim().toLowerCase())
      .filter(Boolean),
  );
  const existingPlaneNames = new Set(
    collectPlanPlanes(targetPlanFigures)
      .map((p) => p.name.trim().toLowerCase())
      .filter(Boolean),
  );

  for (const pt of copiedFigure.points) {
    if (isMetrologyPointReference(pt)) continue;
    const n = pt.name.trim();
    if (n && existingPointNames.has(n.toLowerCase())) {
      conflicts.push({ kind: "point", name: n });
    }
  }
  for (const ln of copiedFigure.lines) {
    const n = ln.name.trim();
    if (n && existingLineNames.has(n.toLowerCase())) {
      conflicts.push({ kind: "line", name: n });
    }
  }
  for (const c of copiedFigure.circles ?? []) {
    const n = c.name.trim();
    if (n && existingCircleNames.has(n.toLowerCase())) {
      conflicts.push({ kind: "circle", name: n });
    }
  }
  for (const el of copiedFigure.ellipses ?? []) {
    const n = el.name.trim();
    if (n && existingEllipseNames.has(n.toLowerCase())) {
      conflicts.push({ kind: "ellipse", name: n });
    }
  }
  for (const pl of copiedFigure.planes ?? []) {
    const n = pl.name.trim();
    if (n && existingPlaneNames.has(n.toLowerCase())) {
      conflicts.push({ kind: "plane", name: n });
    }
  }
  return conflicts;
}

export function prepareFigureForPaste(params: {
  copiedFigure: MetrologyFigure;
  includeAnnotations: boolean;
  targetPlanFigures: readonly MetrologyFigure[];
  conflictStrategy?: "auto-rename" | "preserve";
  idFactory?: (prefix: string) => string;
}): {
  figure: MetrologyFigure;
  renamed: Array<{ kind: MetrologyFigurePasteConflict["kind"]; from: string; to: string }>;
} {
  const idFactory = params.idFactory ?? makeFreshId;
  const uniqueTitle = resolveUniqueMetrologyFigureTitle(
    params.targetPlanFigures,
    params.copiedFigure.title,
  );

  if (!params.includeAnnotations) {
    return {
      figure: {
        ...params.copiedFigure,
        id: idFactory("fig"),
        title: uniqueTitle,
        view: { ...params.copiedFigure.view },
        points: [],
        lines: [],
        circles: undefined,
        ellipses: undefined,
        planes: undefined,
        locked: false,
        needsReview: false,
      },
      renamed: [],
    };
  }

  const figurePointIdMap = new Map<string, string>();
  for (const pt of params.copiedFigure.points) {
    figurePointIdMap.set(pt.id, idFactory("mpt"));
  }
  const cloned = cloneFigureWithFreshIds(
    params.copiedFigure,
    idFactory,
    figurePointIdMap,
  );

  const validTargetPlanPointIds = new Set(
    collectPlanPoints(params.targetPlanFigures).map((p) => p.id),
  );
  const validClonedPointIds = new Set(cloned.points.map((p) => p.id));

  const cleanedPoints = cloned.points.map((pt) => {
    if (
      pt.refPointId &&
      !validClonedPointIds.has(pt.refPointId) &&
      !validTargetPlanPointIds.has(pt.refPointId)
    ) {
      const { refPointId: _dropped, ...rest } = pt;
      return rest;
    }
    return pt;
  });

  const renamed: Array<{
    kind: MetrologyFigurePasteConflict["kind"];
    from: string;
    to: string;
  }> = [];

  if (params.conflictStrategy !== "auto-rename") {
    return {
      figure: {
        ...cloned,
        title: uniqueTitle,
        points: cleanedPoints,
        locked: false,
      },
      renamed,
    };
  }

  const poolPoints: MetrologyPoint[] = [...collectPlanPoints(params.targetPlanFigures)];
  const poolLines: MetrologyAuxLine[] = [...collectPlanLines(params.targetPlanFigures)];
  const poolCircles: MetrologyCircle[] = [...collectPlanCircles(params.targetPlanFigures)];
  const poolEllipses: MetrologyEllipse[] = [...collectPlanEllipses(params.targetPlanFigures)];
  const poolPlanes: MetrologyPlane[] = [...collectPlanPlanes(params.targetPlanFigures)];

  const nextPoints = cleanedPoints.map((pt) => {
    if (isMetrologyPointReference(pt)) return pt;
    const trimmed = pt.name.trim();
    if (trimmed && isMetrologyPointNameTaken(poolPoints, trimmed)) {
      const nextName = nextMetrologyPointName(poolPoints);
      renamed.push({ kind: "point", from: trimmed, to: nextName });
      const updated = { ...pt, name: nextName };
      poolPoints.push(updated);
      return updated;
    }
    poolPoints.push(pt);
    return pt;
  });

  const nextLines = cloned.lines.map((ln) => {
    const trimmed = ln.name.trim();
    if (trimmed && isMetrologyLineNameTaken(poolLines, trimmed)) {
      const nextName = nextMetrologyLineName(poolLines);
      renamed.push({ kind: "line", from: trimmed, to: nextName });
      const updated = { ...ln, name: nextName };
      poolLines.push(updated);
      return updated;
    }
    poolLines.push(ln);
    return ln;
  });

  const nextCircles = cloned.circles?.map((c) => {
    const trimmed = c.name.trim();
    if (trimmed && isMetrologyCircleNameTaken(poolCircles, trimmed)) {
      const nextName = nextMetrologyCircleName(poolCircles);
      renamed.push({ kind: "circle", from: trimmed, to: nextName });
      const updated = { ...c, name: nextName };
      poolCircles.push(updated);
      return updated;
    }
    poolCircles.push(c);
    return c;
  });

  const nextEllipses = cloned.ellipses?.map((el) => {
    const trimmed = el.name.trim();
    if (trimmed && isMetrologyEllipseNameTaken(poolEllipses, trimmed)) {
      const nextName = nextMetrologyEllipseName(poolEllipses);
      renamed.push({ kind: "ellipse", from: trimmed, to: nextName });
      const updated = { ...el, name: nextName };
      poolEllipses.push(updated);
      return updated;
    }
    poolEllipses.push(el);
    return el;
  });

  const nextPlanes = cloned.planes?.map((pl) => {
    const trimmed = pl.name.trim();
    if (trimmed && isMetrologyPlaneNameTaken(poolPlanes, trimmed)) {
      const nextName = nextMetrologyPlaneName(poolPlanes);
      renamed.push({ kind: "plane", from: trimmed, to: nextName });
      const updated = { ...pl, name: nextName };
      poolPlanes.push(updated);
      return updated;
    }
    poolPlanes.push(pl);
    return pl;
  });

  return {
    figure: {
      ...cloned,
      title: uniqueTitle,
      points: nextPoints,
      lines: nextLines,
      ...(nextCircles ? { circles: nextCircles } : {}),
      ...(nextEllipses ? { ellipses: nextEllipses } : {}),
      ...(nextPlanes ? { planes: nextPlanes } : {}),
      locked: false,
    },
    renamed,
  };
}

export function createPdfMetrologyFigure(params: {
  drawingId: string;
  page: number;
  title?: string;
  initialView?: MetrologyFigureView;
  idFactory?: (prefix: string) => string;
}): MetrologyFigure {
  const idFactory = params.idFactory ?? makeFreshId;
  return {
    id: idFactory("fig"),
    title: params.title?.trim() || "Figure1",
    sourceKind: "pdf",
    drawingId: params.drawingId,
    page: Math.max(1, params.page),
    assetId: null,
    view: params.initialView
      ? { ...params.initialView }
      : { zoomFactor: 1, panX: 0, panY: 0 },
    points: [],
    lines: [],
    locked: false,
    needsReview: false,
  };
}

export function createImageMetrologyFigure(params: {
  assetId: string;
  title?: string;
  idFactory?: (prefix: string) => string;
}): MetrologyFigure {
  const idFactory = params.idFactory ?? makeFreshId;
  return {
    id: idFactory("fig"),
    title: params.title?.trim() || "Figure1",
    sourceKind: "image",
    drawingId: null,
    page: null,
    assetId: params.assetId,
    view: { zoomFactor: 1, panX: 0, panY: 0 },
    points: [],
    lines: [],
    locked: false,
    needsReview: false,
  };
}

export function toggleMetrologyFigureLock(
  figure: MetrologyFigure,
  locked: boolean,
): MetrologyFigure {
  return {
    ...figure,
    locked,
    ...(locked ? { needsReview: false } : {}),
  };
}

export function dismissMetrologyFigureReview(
  figure: MetrologyFigure,
): MetrologyFigure {
  if (!figure.needsReview) return figure;
  return {
    ...figure,
    needsReview: false,
  };
}

export function ensureDefaultLabDrawingFigures(params: {
  figures: readonly MetrologyFigure[];
  dimension: Dimension | null;
  boundDrawingId: string;
  titlePrefix?: string;
}): MetrologyFigure[] {
  const { figures, dimension, boundDrawingId } = params;
  if (figures.some((f) => f.sourceKind === "pdf")) {
    return [...figures];
  }
  const drawingId = dimension?.drawingId ?? boundDrawingId;
  const page = Math.max(1, dimension?.marker?.page ?? dimension?.page ?? 1);
  const defaultPdf: MetrologyFigure = {
    id: `default-pdf-${dimension?.id ?? "dim"}`,
    title: nextMetrologyFigureTitle(figures),
    sourceKind: "pdf",
    drawingId,
    page,
    assetId: null,
    view: { zoomFactor: 1, panX: 0, panY: 0 },
    points: [],
    lines: [],
    locked: false,
    needsReview: false,
  };
  return [defaultPdf, ...figures];
}

export function canRemoveMetrologyFigure(
  mode: "lab" | "gage",
  figures: readonly MetrologyFigure[],
  figureId: string,
): boolean {
  if (mode === "gage") return true;
  const target = figures.find((f) => f.id === figureId);
  if (!target || target.sourceKind !== "pdf") return true;
  const pdfCount = figures.filter((f) => f.sourceKind === "pdf").length;
  return pdfCount > 1;
}

export interface MetrologyRebindPreview {
  targetDrawingId: string;
  targetAnnotsetId: string;
  matchedCount: number;
  unmatchedCount: number;
  dimensionIdMap: Record<string, string>;
  migratedPdfFigureCount: number;
  preservedImageFigureCount: number;
}

function buildDimSignature(dim: Dimension, includeName: boolean): string {
  const kind = getAnnotationKind(dim);
  if (includeName) {
    return `${dim.balloonNumber}|${kind}|${dim.name.trim().toLowerCase()}`;
  }
  return `${dim.balloonNumber}|${kind}`;
}

export function previewMetrologyDesignRebind(params: {
  source: MetrologyDesign;
  sourceDimensions: readonly Dimension[];
  targetDimensions: readonly Dimension[];
  targetDrawingId: string;
  targetAnnotsetId: string;
}): MetrologyRebindPreview {
  const { source, sourceDimensions, targetDimensions, targetDrawingId, targetAnnotsetId } =
    params;

  const sourceScoped = getMetrologyDimensionsForAnnotset(
    sourceDimensions,
    source.drawingId,
    source.annotsetId,
  );
  const targetScoped = getMetrologyDimensionsForAnnotset(
    targetDimensions,
    targetDrawingId,
    targetAnnotsetId,
  );

  const sourceById = new Map(sourceScoped.map((d) => [d.id, d]));
  const targetById = new Map(targetScoped.map((d) => [d.id, d]));
  const usedTargetIds = new Set<string>();

  const dimensionIdMap: Record<string, string> = {};
  let matchedCount = 0;
  let unmatchedCount = 0;
  let migratedPdfFigureCount = 0;
  let preservedImageFigureCount = 0;

  const explicitSet = new Set(source.includedDimensionIds ?? []);
  const candidateIds = new Set<string>(source.includedDimensionIds ?? []);
  for (const [oldDimId, entry] of Object.entries(source.entries)) {
    const status = getMetrologyEntryStatus(entry);
    if (status.hasLab || status.hasGage) {
      candidateIds.add(oldDimId);
    }
  }

  for (const oldDimId of candidateIds) {
    const entry = source.entries[oldDimId];
    const status = entry ? getMetrologyEntryStatus(entry) : null;
    if (!explicitSet.has(oldDimId) && !(status && (status.hasLab || status.hasGage))) {
      continue;
    }

    let matchedTarget: Dimension | undefined;
    const exactId = targetById.get(oldDimId);
    if (exactId && !usedTargetIds.has(exactId.id)) {
      matchedTarget = exactId;
    }

    const srcDim = sourceById.get(oldDimId);
    if (!matchedTarget && srcDim) {
      const sigWithName = buildDimSignature(srcDim, true);
      matchedTarget = targetScoped.find(
        (t) => !usedTargetIds.has(t.id) && buildDimSignature(t, true) === sigWithName,
      );
      if (!matchedTarget) {
        const sigNoName = buildDimSignature(srcDim, false);
        matchedTarget = targetScoped.find(
          (t) => !usedTargetIds.has(t.id) && buildDimSignature(t, false) === sigNoName,
        );
      }
    }

    if (matchedTarget) {
      usedTargetIds.add(matchedTarget.id);
      dimensionIdMap[oldDimId] = matchedTarget.id;
      matchedCount += 1;
      if (entry) {
        const all = collectAllEntryFigures(entry);
        for (const fig of [...all.lab, ...all.gage]) {
          if (fig.sourceKind === "pdf") {
            migratedPdfFigureCount += 1;
          } else {
            preservedImageFigureCount += 1;
          }
        }
      }
    } else {
      unmatchedCount += 1;
    }
  }

  return {
    targetDrawingId,
    targetAnnotsetId,
    matchedCount,
    unmatchedCount,
    dimensionIdMap,
    migratedPdfFigureCount,
    preservedImageFigureCount,
  };
}

function migrateFigureOnRebind(
  fig: MetrologyFigure,
  targetDrawingId: string,
  targetPageCount: number,
  idFactory: (prefix: string) => string,
): MetrologyFigure {
  const cloned = cloneFigureWithFreshIds(fig, idFactory);
  if (cloned.sourceKind === "pdf") {
    const maxPages = Math.max(1, targetPageCount);
    const nextPage = Math.max(1, Math.min(maxPages, cloned.page ?? 1));
    return {
      ...cloned,
      drawingId: targetDrawingId,
      page: nextPage,
      needsReview: true,
    };
  }
  return cloned;
}

export function rebindMetrologyDesignToAnnotset(params: {
  source: MetrologyDesign;
  targetDrawingId: string;
  targetAnnotsetId: string;
  targetPageCount: number;
  preview: MetrologyRebindPreview;
  existingDesigns: readonly MetrologyDesign[];
  name?: string;
  idFactory?: (prefix: string) => string;
  timestamp?: string;
}): MetrologyDesign {
  const idFactory = params.idFactory ?? makeFreshId;
  const now = params.timestamp ?? new Date().toISOString();
  const preferredName = params.name?.trim() || `${params.source.name} Rebound`;
  const uniqueName = resolveUniqueMetrologyDesignName(
    params.existingDesigns,
    preferredName,
  );

  const nextEntries: Record<string, MetrologyDimensionEntry> = {};
  for (const [oldDimId, targetDimId] of Object.entries(params.preview.dimensionIdMap)) {
    const srcEntry = params.source.entries[oldDimId];
    if (!srcEntry) continue;
    const migratedLabPlans =
      srcEntry.labPlans && srcEntry.labPlans.length > 0
        ? srcEntry.labPlans.map((p) => ({
            ...p,
            id: idFactory("lplan"),
            steps: p.steps.map((s) => ({ ...s, id: idFactory("step") })),
            ...(p.figures !== undefined
              ? {
                  figures: p.figures.map((f) =>
                    migrateFigureOnRebind(
                      f,
                      params.targetDrawingId,
                      params.targetPageCount,
                      idFactory,
                    ),
                  ),
                }
              : {}),
          }))
        : undefined;
    const migratedGagePlans =
      srcEntry.gagePlans && srcEntry.gagePlans.length > 0
        ? srcEntry.gagePlans.map((p) => ({
            ...p,
            id: idFactory("gplan"),
            steps: p.steps.map((s) => ({ ...s, id: idFactory("step") })),
            ...(p.figures !== undefined
              ? {
                  figures: p.figures.map((f) =>
                    migrateFigureWithIdsOrKeep(
                      f,
                      params.targetDrawingId,
                      params.targetPageCount,
                      idFactory,
                    ),
                  ),
                }
              : {}),
          }))
        : undefined;
    const primaryLab =
      migratedLabPlans?.find((p) => p.selected) ?? migratedLabPlans?.[0];
    const primaryGage =
      migratedGagePlans?.find((p) => p.selected) ?? migratedGagePlans?.[0];

    nextEntries[targetDimId] = {
      dimensionId: targetDimId,
      lab: {
        equipmentName: srcEntry.lab.equipmentName,
        fixtureName: srcEntry.lab.fixtureName,
        ...(srcEntry.lab.outputType ? { outputType: srcEntry.lab.outputType } : {}),
        ...(srcEntry.lab.constraintState
          ? { constraintState: srcEntry.lab.constraintState }
          : {}),
        steps: srcEntry.lab.steps.map((s) => ({ ...s, id: idFactory("step") })),
      },
      gage: {
        gageName: srcEntry.gage.gageName,
        ...(srcEntry.gage.fixtureName !== undefined
          ? { fixtureName: srcEntry.gage.fixtureName }
          : {}),
        ...(srcEntry.gage.gageType ? { gageType: srcEntry.gage.gageType } : {}),
        ...(srcEntry.gage.inspectionFrequency !== undefined
          ? { inspectionFrequency: srcEntry.gage.inspectionFrequency }
          : {}),
        ...(srcEntry.gage.outputType ? { outputType: srcEntry.gage.outputType } : {}),
        ...(srcEntry.gage.constraintState
          ? { constraintState: srcEntry.gage.constraintState }
          : {}),
        steps: srcEntry.gage.steps.map((s) => ({ ...s, id: idFactory("step") })),
      },
      ...(migratedLabPlans ? { labPlans: migratedLabPlans } : {}),
      ...(migratedGagePlans ? { gagePlans: migratedGagePlans } : {}),
      labFigures:
        primaryLab?.figures !== undefined
          ? primaryLab.figures
          : srcEntry.labFigures.map((f) =>
              migrateFigureOnRebind(
                f,
                params.targetDrawingId,
                params.targetPageCount,
                idFactory,
              ),
            ),
      gageFigures:
        primaryGage?.figures !== undefined
          ? primaryGage.figures
          : srcEntry.gageFigures.map((f) =>
              migrateFigureWithIdsOrKeep(
                f,
                params.targetDrawingId,
                params.targetPageCount,
                idFactory,
              ),
            ),
      updatedAt: now,
    };
  }

  const nextIncludedIds =
    params.source.includedDimensionIds !== undefined
      ? Array.from(
          new Set(
            params.source.includedDimensionIds
              .map((oldId) => params.preview.dimensionIdMap[oldId])
              .filter((id): id is string => Boolean(id)),
          ),
        )
      : undefined;

  return {
    id: idFactory("mtd"),
    partId: params.source.partId,
    drawingId: params.targetDrawingId,
    annotsetId: params.targetAnnotsetId,
    name: uniqueName,
    createdAt: now,
    updatedAt: now,
    locked: false,
    ...(nextIncludedIds !== undefined ? { includedDimensionIds: nextIncludedIds } : {}),
    entries: nextEntries,
  };
}

function migrateFigureWithIdsOrKeep(
  fig: MetrologyFigure,
  targetDrawingId: string,
  targetPageCount: number,
  idFactory: (prefix: string) => string,
): MetrologyFigure {
  return migrateFigureOnRebind(fig, targetDrawingId, targetPageCount, idFactory);
}

/**
 * Replace the image asset of an existing image figure while preserving its ID,
 * title, lock state, and all annotated overlays (points, lines, circles, ellipses).
 * Resets the viewport transform so the replacement image auto-fits cleanly.
 */
export function replaceMetrologyFigureImage(
  figures: readonly MetrologyFigure[],
  figureId: string,
  nextAssetId: string,
): MetrologyFigure[] {
  return figures.map((fig) => {
    if (fig.id !== figureId || fig.sourceKind !== "image") return fig;
    return {
      ...fig,
      assetId: nextAssetId,
      view: { zoomFactor: 1, panX: 0, panY: 0 },
      needsReview: false,
    };
  });
}

export function reorderMetrologyFigures(
  figures: readonly MetrologyFigure[],
  sourceId: string,
  targetId: string,
): MetrologyFigure[] {
  if (sourceId === targetId) return [...figures];
  const fromIdx = figures.findIndex((f) => f.id === sourceId);
  const toIdx = figures.findIndex((f) => f.id === targetId);
  if (fromIdx === -1 || toIdx === -1) return [...figures];
  const next = [...figures];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function collectReferencedAssetIds(
  designs: readonly MetrologyDesign[],
): Set<string> {
  const ids = new Set<string>();
  for (const design of designs) {
    for (const entry of Object.values(design.entries)) {
      const all = collectAllEntryFigures(entry);
      for (const fig of [...all.lab, ...all.gage]) {
        if (fig.sourceKind === "image" && fig.assetId) {
          ids.add(fig.assetId);
        }
      }
    }
  }
  return ids;
}

/**
 * Splits pasted external text into trimmed non-empty lines for multi-line step import.
 */
export function splitPastedMetrologySteps(rawText: string): string[] {
  return rawText
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Inserts new metrology steps immediately after `afterStepId` (or appends if not found).
 */
export function insertMetrologyStepsAfter(
  steps: readonly MetrologyStep[],
  afterStepId: string,
  newTexts: readonly string[],
  idFactory: (prefix: string) => string = makeFreshId,
): MetrologyStep[] {
  const items: MetrologyStep[] = [];
  for (const raw of newTexts) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    items.push({ id: idFactory("step"), text: trimmed });
  }
  if (items.length === 0) return [...steps];
  const idx = steps.findIndex((s) => s.id === afterStepId);
  if (idx === -1) return [...steps, ...items];
  return [...steps.slice(0, idx + 1), ...items, ...steps.slice(idx + 1)];
}

function pruneUnreferencedAssets(
  project: ProjectData,
  designs: readonly MetrologyDesign[],
): { nextAssets: NonNullable<ProjectData["assets"]>; removedAssetIds: string[] } {
  const referenced = collectReferencedAssetIds(designs);
  const currentAssets = project.assets ?? [];
  const nextAssets = currentAssets.filter((a) => referenced.has(a.id));
  const removedAssetIds = currentAssets
    .filter((a) => !referenced.has(a.id))
    .map((a) => a.id);
  return { nextAssets, removedAssetIds };
}

/**
 * Pure state transition for updating a MetrologyDesign inside a ProjectData
 * snapshot and pruning any project image assets no longer referenced by any design.
 */
export function applyMetrologyDesignUpdate(
  project: ProjectData,
  updated: MetrologyDesign,
): { nextProject: ProjectData; removedAssetIds: string[] } {
  const nextDesigns = (project.metrologyDesigns ?? []).map((d) =>
    d.id === updated.id ? updated : d,
  );
  const { nextAssets, removedAssetIds } = pruneUnreferencedAssets(
    project,
    nextDesigns,
  );
  return {
    nextProject: {
      ...project,
      metrologyDesigns: nextDesigns,
      assets: nextAssets,
    },
    removedAssetIds,
  };
}

/**
 * Pure state transition for deleting a MetrologyDesign from a ProjectData
 * snapshot and pruning any project image assets no longer referenced.
 */
export function applyMetrologyDesignDelete(
  project: ProjectData,
  designId: string,
): { nextProject: ProjectData; removedAssetIds: string[] } {
  const remaining = (project.metrologyDesigns ?? []).filter(
    (d) => d.id !== designId,
  );
  const { nextAssets, removedAssetIds } = pruneUnreferencedAssets(
    project,
    remaining,
  );
  return {
    nextProject: {
      ...project,
      metrologyDesigns: remaining,
      assets: nextAssets,
    },
    removedAssetIds,
  };
}

export interface MetrologyDimensionHeaderInfo {
  idLabel: string;
  balloonLabel: string;
  showBalloonBadge: boolean;
  kind: AnnotationKind;
  categoryLabel: "LINEAR" | "GD&T" | "DATUM" | "POINT" | "NOTE" | "REQ";
  dimensionType: string;
  quantity: number;
  specPrimary: string;
  specSecondary: string;
  locationLabel: string;
  drawingLabel: string;
  notes: string;
}

const KIND_CATEGORY_LABELS: Record<
  AnnotationKind,
  MetrologyDimensionHeaderInfo["categoryLabel"]
> = {
  linear: "LINEAR",
  gdt: "GD&T",
  datum: "DATUM",
  point: "POINT",
  note: "NOTE",
  requirement: "REQ",
};

/**
 * Formats all key metadata for the active dimension in the MTD Design top
 * header bar (ID/balloon, category, type, specification, location, and notes).
 */
export function buildMetrologyDimensionHeaderInfo(params: {
  dimension: Dimension;
  drawing?: DrawingEntry | null;
  pageGrids?: readonly PageGridConfig[];
}): MetrologyDimensionHeaderInfo {
  const { dimension, drawing, pageGrids } = params;
  const kind = getAnnotationKind(dimension);
  const trimmedName = dimension.name.trim();
  const balloonLabel = `#${dimension.balloonNumber}`;
  const idLabel = trimmedName || balloonLabel;
  const showBalloonBadge = trimmedName.length > 0 && dimension.balloonNumber > 0;
  const dimensionType = (dimension.dimensionType ?? "").trim();
  const quantity = Math.max(1, Math.floor(dimension.quantity || 1));

  let specPrimary = "";
  let specSecondary = "";

  if (kind === "linear") {
    const nominal = dimension.nominal.trim();
    const unit = dimension.unit ? ` ${dimension.unit}` : "";
    specPrimary = nominal ? `${nominal}${unit}` : "";
    const tol = formatTolerance(dimension.upperTol, dimension.lowerTol);
    specSecondary = tol === "—" ? "" : tol;
  } else if (kind === "gdt") {
    if (dimension.gdt) {
      const sym = getGdtSymbolGlyph(dimension.gdt.symbol);
      const dia = dimension.gdt.diameterZone ? "Ø" : "";
      const tol = dimension.gdt.tolerance.trim() || "—";
      const mc = getMaterialConditionGlyph(dimension.gdt.materialCondition);
      specPrimary = `${sym} ${dia}${tol}${mc}`.trim();
      specSecondary = dimension.gdt.datums
        .filter((d) => d.datum.trim().length > 0)
        .map(
          (d) =>
            `${d.datum.trim()}${getMaterialConditionGlyph(d.materialCondition)}`,
        )
        .join(" | ");
    } else if (dimension.nominal.trim()) {
      specPrimary = dimension.nominal.trim();
    }
  } else if (kind === "point") {
    if (dimension.point) {
      const coords = [
        dimension.point.x.trim(),
        dimension.point.y.trim(),
        dimension.point.z.trim(),
      ].filter(Boolean);
      specPrimary =
        coords.length > 0
          ? `(${dimension.point.x.trim() || "—"}, ${dimension.point.y.trim() || "—"}, ${dimension.point.z.trim() || "—"})`
          : dimension.nominal.trim();
      if (dimension.point.datums.length > 0) {
        specSecondary = dimension.point.datums.join(" | ");
      }
    } else {
      specPrimary = dimension.nominal.trim();
    }
  } else {
    specPrimary = dimension.nominal.trim();
  }

  const markerLocation = formatMarkerLocation(dimension.marker, pageGrids);
  const fallbackPage = getAnnotationPage(dimension);
  const locationLabel =
    markerLocation || (fallbackPage !== null ? `P${fallbackPage}` : "");
  const drawingLabel = drawing
    ? drawing.version?.trim() || drawing.filename
    : "";
  const notes = dimension.notes.trim();

  return {
    idLabel,
    balloonLabel,
    showBalloonBadge,
    kind,
    categoryLabel: KIND_CATEGORY_LABELS[kind],
    dimensionType,
    quantity,
    specPrimary,
    specSecondary,
    locationLabel,
    drawingLabel,
    notes,
  };
}
