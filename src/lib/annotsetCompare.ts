import type { Dimension, DrawingEntry, GdtDatumRef } from "../types/project";
import { getAnnotationKind } from "./annotations";
import { makeDefaultAnnotsetId } from "./annotsets";
import { getAnnotationPage, sortDrawingAnnotations } from "./dimensions";

export interface CompareAnnotsetOption {
  drawingId: string;
  annotsetId: string;
  drawingLabel: string;
  drawingVersion?: string;
  drawingFilename: string;
  isLatestDrawing: boolean;
  annotsetLabel: string;
  annotationCount: number;
  isSameDrawing: boolean;
}

export interface CompareDrawingGroup {
  drawingId: string;
  versionLabel: string;
  drawingVersion?: string;
  filename: string;
  isCurrentDrawing: boolean;
  isLatestDrawing: boolean;
  annotsets: CompareAnnotsetOption[];
}

export interface BuildCompareDrawingGroupsParams {
  partDrawings: readonly DrawingEntry[];
  activeDrawingId: string | null;
  activeAnnotsetId: string | null;
  latestDrawingId: string | null;
  dimCountByRevision: ReadonlyMap<string, number>;
}

/**
 * Builds version-grouped candidate annotsets for Compare from the active part's
 * drawings only, excluding the currently active (drawingId, annotsetId) pair
 * and omitting drawings with no remaining candidate annotsets.
 */
export function buildCompareDrawingGroups({
  partDrawings,
  activeDrawingId,
  activeAnnotsetId,
  latestDrawingId,
  dimCountByRevision,
}: BuildCompareDrawingGroupsParams): CompareDrawingGroup[] {
  if (!activeDrawingId) return [];

  const groups: CompareDrawingGroup[] = [];
  for (const drw of partDrawings) {
    const trimmedVersion = drw.version?.trim() || undefined;
    const versionLabel = trimmedVersion
      ? `Version: ${trimmedVersion}`
      : drw.filename;
    const isCurrentDrawing = drw.id === activeDrawingId;
    const isLatestDrawing = drw.id === latestDrawingId;
    const revisions =
      drw.annotsets && drw.annotsets.length > 0
        ? drw.annotsets
        : [
            {
              id: makeDefaultAnnotsetId(drw.id),
              name: "Annotset 1",
              createdAt: "",
            },
          ];

    const annotsets: CompareAnnotsetOption[] = [];
    for (const rev of revisions) {
      if (isCurrentDrawing && rev.id === activeAnnotsetId) {
        continue;
      }
      annotsets.push({
        drawingId: drw.id,
        annotsetId: rev.id,
        drawingLabel: versionLabel,
        drawingVersion: trimmedVersion,
        drawingFilename: drw.filename,
        isLatestDrawing,
        annotsetLabel: rev.name,
        annotationCount: dimCountByRevision.get(`${drw.id}::${rev.id}`) ?? 0,
        isSameDrawing: isCurrentDrawing,
      });
    }

    if (annotsets.length > 0) {
      groups.push({
        drawingId: drw.id,
        versionLabel,
        drawingVersion: trimmedVersion,
        filename: drw.filename,
        isCurrentDrawing,
        isLatestDrawing,
        annotsets,
      });
    }
  }

  return groups;
}

/**
 * Groups flat CompareAnnotsetOption entries by drawingId while preserving order.
 */
export function groupCompareAnnotsetOptions(
  options: readonly CompareAnnotsetOption[],
): CompareDrawingGroup[] {
  const groups: CompareDrawingGroup[] = [];
  const byDrawingId = new Map<string, CompareDrawingGroup>();

  for (const opt of options) {
    let group = byDrawingId.get(opt.drawingId);
    if (!group) {
      group = {
        drawingId: opt.drawingId,
        versionLabel: opt.drawingLabel,
        drawingVersion: opt.drawingVersion,
        filename: opt.drawingFilename,
        isCurrentDrawing: opt.isSameDrawing,
        isLatestDrawing: opt.isLatestDrawing,
        annotsets: [],
      };
      byDrawingId.set(opt.drawingId, group);
      groups.push(group);
    }
    group.annotsets.push(opt);
  }

  return groups;
}

export type CompareDiffStatus = "same" | "modified" | "added" | "removed";

export interface CompareDiffRow {
  rowKey: string;
  /** 0 for Datums, 1..N for pages, -1 for unassigned */
  sectionPage: number;
  status: CompareDiffStatus;
  base: Dimension | null;
  current: Dimension | null;
  changedFields: string[];
}

export interface CompareDiffSummary {
  total: number;
  same: number;
  modified: number;
  added: number;
  removed: number;
}

export interface AnnotsetCompareResult {
  rows: CompareDiffRow[];
  summary: CompareDiffSummary;
}

export function normId(val?: string | null): string {
  return (val ?? "")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, "")
    .trim()
    .toUpperCase();
}

function normText(val?: string | null): string {
  return (val ?? "")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function normNum(val?: string | null): string {
  const cleaned = (val ?? "")
    .replace(/[–—−]/g, "-")
    .replace(/^\+/, "")
    .trim();
  if (!cleaned) return "";
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? String(parsed) : cleaned.toLowerCase();
}

function normDatums(datums?: readonly GdtDatumRef[]): string {
  if (!datums || datums.length === 0) return "";
  return datums
    .map((d) => {
      const l = normId(d.datum);
      const mc = (d.materialCondition ?? "").trim().toUpperCase();
      return mc ? `${l}(${mc})` : l;
    })
    .filter(Boolean)
    .join("|");
}

function getSectionPage(dim: Dimension): number {
  if (getAnnotationKind(dim) === "datum") return 0;
  return getAnnotationPage(dim) ?? -1;
}

function buildPrimaryKey(dim: Dimension): string {
  const kind = getAnnotationKind(dim);
  const id = normId(dim.name) || `__anon_${dim.id}`;
  if (kind === "datum") return `datum::${id}`;
  const page = getAnnotationPage(dim) ?? -1;
  if (kind === "note") return `note::p${page}::${id}`;
  if (kind === "point") return `point::p${page}::${id}`;
  // Group linear / gdt / requirement together so a kind change on the same ID/page registers as modified
  return `dim::p${page}::${id}`;
}

function resolveLinkedNames(
  ids: readonly string[] | undefined,
  byId?: ReadonlyMap<string, Dimension>,
): string {
  if (!ids || ids.length === 0) return "";
  const names = new Set<string>();
  for (const id of ids) {
    const dim = byId?.get(id);
    const label = normId(dim ? dim.name : byId ? "" : id);
    if (label) names.add(label);
  }
  return [...names]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .join("|");
}

function resolveLinkedPointSetsSignature(
  dim: Dimension,
  byId?: ReadonlyMap<string, Dimension>,
): string {
  const sets = dim.linkedPointSets ?? [];
  if (sets.length === 0) return "";
  return sets
    .map((s) => resolveLinkedNames(s.pointIds, byId))
    .filter(Boolean)
    .sort()
    .join(";");
}

export function diffDimensionPair(
  base: Dimension,
  current: Dimension,
  baseById?: ReadonlyMap<string, Dimension>,
  currentById?: ReadonlyMap<string, Dimension>,
): string[] {
  const changes: string[] = [];
  const baseKind = getAnnotationKind(base);
  const curKind = getAnnotationKind(current);
  if (baseKind !== curKind) {
    changes.push("Kind");
  }
  if (normId(base.dimensionType) !== normId(current.dimensionType)) {
    changes.push("Type");
  }
  if (normId(base.name) !== normId(current.name)) {
    changes.push("ID");
  }
  if ((getAnnotationPage(base) ?? null) !== (getAnnotationPage(current) ?? null)) {
    changes.push("Page");
  }

  if (baseKind === "linear" && curKind === "linear") {
    if ((base.quantity || 1) !== (current.quantity || 1)) {
      changes.push("Qty");
    }
    if (normNum(base.nominal) !== normNum(current.nominal)) {
      changes.push("Nominal");
    }
    if (
      normNum(base.upperTol) !== normNum(current.upperTol) ||
      normNum(base.lowerTol) !== normNum(current.lowerTol)
    ) {
      changes.push("Tol");
    }
    if ((base.unit ?? "") !== (current.unit ?? "")) {
      changes.push("Unit");
    }
    if (normText(base.notes) !== normText(current.notes)) {
      changes.push("Desc");
    }
  } else if (baseKind === "gdt" && curKind === "gdt") {
    if ((base.quantity || 1) !== (current.quantity || 1)) {
      changes.push("Qty");
    }
    const bg = base.gdt;
    const cg = current.gdt;
    if (
      !bg ||
      !cg ||
      bg.symbol !== cg.symbol ||
      Boolean(bg.diameterZone) !== Boolean(cg.diameterZone) ||
      normNum(bg.tolerance) !== normNum(cg.tolerance) ||
      (bg.materialCondition ?? "") !== (cg.materialCondition ?? "") ||
      normDatums(bg.datums) !== normDatums(cg.datums)
    ) {
      changes.push("GD&T");
    }
    if (normText(base.notes) !== normText(current.notes)) {
      changes.push("Desc");
    }
  } else if (
    (baseKind === "note" && curKind === "note") ||
    (baseKind === "requirement" && curKind === "requirement")
  ) {
    if (
      baseKind === "requirement" &&
      (base.quantity || 1) !== (current.quantity || 1)
    ) {
      changes.push("Qty");
    }
    if (normText(base.notes) !== normText(current.notes)) {
      changes.push("Text");
    }
  } else if (baseKind === "point" && curKind === "point") {
    const bp = base.point;
    const cp = current.point;
    if (
      normNum(bp?.x) !== normNum(cp?.x) ||
      normNum(bp?.y) !== normNum(cp?.y) ||
      normNum(bp?.z) !== normNum(cp?.z) ||
      (bp?.datums ?? []).map(normId).join("|") !==
        (cp?.datums ?? []).map(normId).join("|")
    ) {
      changes.push("Coords");
    }
    if (normText(base.notes) !== normText(current.notes)) {
      changes.push("Desc");
    }
  } else if (baseKind === "datum" && curKind === "datum") {
    if (normText(base.notes) !== normText(current.notes)) {
      changes.push("Desc");
    }
  }

  if (
    resolveLinkedNames(base.linkedPointIds, baseById) !==
      resolveLinkedNames(current.linkedPointIds, currentById) ||
    resolveLinkedPointSetsSignature(base, baseById) !==
      resolveLinkedPointSetsSignature(current, currentById)
  ) {
    changes.push("Points");
  }
  if (
    resolveLinkedNames(base.linkedNoteIds, baseById) !==
    resolveLinkedNames(current.linkedNoteIds, currentById)
  ) {
    changes.push("Notes");
  }

  return changes;
}

/**
 * Sorts both base and current annotation lists canonically (flattening all point groups)
 * and aligns them 1-to-1 into Git-style diff rows: same, modified, added, removed.
 */
export function buildAnnotsetComparison(
  baseDimensions: readonly Dimension[],
  currentDimensions: readonly Dimension[],
): AnnotsetCompareResult {
  const sortedBase = sortDrawingAnnotations(baseDimensions);
  const sortedCurrent = sortDrawingAnnotations(currentDimensions);

  // Build unique occurrence-indexed keys for each side
  const indexWithKeys = (list: readonly Dimension[]) => {
    const counts = new Map<string, number>();
    return list.map((dim) => {
      const baseKey = buildPrimaryKey(dim);
      const occ = (counts.get(baseKey) ?? 0) + 1;
      counts.set(baseKey, occ);
      const uniqueKey = occ === 1 ? baseKey : `${baseKey}#${occ}`;
      return { dim, key: uniqueKey };
    });
  };

  const indexedBase = indexWithKeys(sortedBase);
  const indexedCurrent = indexWithKeys(sortedCurrent);

  const baseById = new Map(baseDimensions.map((d) => [d.id, d]));
  const currentById = new Map(currentDimensions.map((d) => [d.id, d]));
  const baseByKey = new Map(indexedBase.map((e) => [e.key, e.dim]));
  const matchedBaseKeys = new Set<string>();

  interface RawAlignedRow {
    rowKey: string;
    sortAnchor: Dimension;
    sectionPage: number;
    status: CompareDiffStatus;
    base: Dimension | null;
    current: Dimension | null;
    changedFields: string[];
  }

  const rawRows: RawAlignedRow[] = [];

  for (const { dim: curDim, key } of indexedCurrent) {
    const matchedBase = baseByKey.get(key) ?? null;
    if (matchedBase) {
      matchedBaseKeys.add(key);
      const changedFields = diffDimensionPair(
        matchedBase,
        curDim,
        baseById,
        currentById,
      );
      rawRows.push({
        rowKey: key,
        sortAnchor: curDim,
        sectionPage: getSectionPage(curDim),
        status: changedFields.length > 0 ? "modified" : "same",
        base: matchedBase,
        current: curDim,
        changedFields,
      });
    } else {
      rawRows.push({
        rowKey: `add::${key}`,
        sortAnchor: curDim,
        sectionPage: getSectionPage(curDim),
        status: "added",
        base: null,
        current: curDim,
        changedFields: [],
      });
    }
  }

  for (const { dim: baseDim, key } of indexedBase) {
    if (matchedBaseKeys.has(key)) continue;
    rawRows.push({
      rowKey: `rem::${key}`,
      sortAnchor: baseDim,
      sectionPage: getSectionPage(baseDim),
      status: "removed",
      base: baseDim,
      current: null,
      changedFields: [],
    });
  }

  // Re-sort all aligned rows canonically using sortDrawingAnnotations on their sortAnchor
  const sortedAnchors = sortDrawingAnnotations(rawRows.map((r) => r.sortAnchor));
  const rowByAnchor = new Map<Dimension, RawAlignedRow>();
  for (const row of rawRows) {
    rowByAnchor.set(row.sortAnchor, row);
  }

  const rows: CompareDiffRow[] = [];
  const summary: CompareDiffSummary = {
    total: 0,
    same: 0,
    modified: 0,
    added: 0,
    removed: 0,
  };

  for (const anchor of sortedAnchors) {
    const r = rowByAnchor.get(anchor);
    if (!r) continue;
    rows.push({
      rowKey: r.rowKey,
      sectionPage: r.sectionPage,
      status: r.status,
      base: r.base,
      current: r.current,
      changedFields: r.changedFields,
    });
    summary.total += 1;
    summary[r.status] += 1;
  }

  return { rows, summary };
}
