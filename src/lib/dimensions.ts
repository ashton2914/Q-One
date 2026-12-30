import type {
  AnnotationKind,
  Dimension,
  LinkedPointSet,
  PageGridConfig,
  PointGroup,
  ProjectData,
} from "../types/project";
import { getAnnotationKind } from "./annotations";
import { formatMarkerLocation } from "./drawingGrid";

export const CURRENT_SCHEMA_VERSION = 1;

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function nextBalloonNumber(dimensions: readonly Dimension[]): number {
  let max = 0;
  for (const dim of dimensions) {
    if (dim.balloonNumber > max) {
      max = dim.balloonNumber;
    }
  }
  return max + 1;
}

export function getAnnotationPage(dim: Dimension): number | null {
  return dim.marker?.page ?? dim.page ?? null;
}

export function getAnnotationSectionKey(dim: Dimension): string {
  if (getAnnotationKind(dim) === "datum") return "datum";
  const page = getAnnotationPage(dim);
  return page !== null ? `page:${page}` : "unassigned";
}

export function createDimension(
  existing: readonly Dimension[],
  drawingId: string | null = null,
  page: number | null = null,
): Dimension {
  return {
    id: generateId(),
    drawingId,
    page,
    kind: "linear",
    balloonNumber: nextBalloonNumber(existing),
    dimensionType: "",
    name: "",
    quantity: 1,
    nominal: "",
    upperTol: "",
    lowerTol: "",
    unit: "mm",
    notes: "",
    gdt: null,
    point: null,
    linkedPointIds: [],
    linkedNoteIds: [],
    marker: null,
  };
}

export function suggestDuplicateName(
  sourceName: string,
  existing: readonly Dimension[],
  kind: AnnotationKind,
): string {
  const trimmed = sourceName.trim();
  if (!trimmed) return "";

  const taken = new Set(
    existing
      .filter((d) => getAnnotationKind(d) === kind)
      .map((d) => d.name.trim().toLowerCase()),
  );

  // Trailing integer: e.g. "209" -> "210", "P1" -> "P2", "N01" -> "N02"
  const numMatch = trimmed.match(/^(.*?)(\d+)$/);
  if (numMatch) {
    const prefix = numMatch[1];
    const numStr = numMatch[2];
    const width = numStr.length;
    let n = parseInt(numStr, 10) + 1;
    while (n < 100000) {
      const candidate = `${prefix}${String(n).padStart(width, "0")}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
      n += 1;
    }
  }

  // Single ASCII letter (e.g. Datum "A" -> "B")
  if (/^[A-Za-z]$/.test(trimmed)) {
    const isUpper = trimmed === trimmed.toUpperCase();
    let code = trimmed.toUpperCase().charCodeAt(0) + 1;
    while (code <= 90) {
      const ch = String.fromCharCode(code);
      const candidate = isUpper ? ch : ch.toLowerCase();
      if (!taken.has(candidate.toLowerCase())) return candidate;
      code += 1;
    }
  }

  let suffix = 2;
  while (suffix < 1000) {
    const candidate = `${trimmed}-${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
    suffix += 1;
  }
  return "";
}

export function duplicateDimension(
  source: Dimension,
  existing: readonly Dimension[],
): Dimension {
  const kind = getAnnotationKind(source);
  return {
    ...source,
    id: generateId(),
    page: getAnnotationPage(source),
    kind,
    balloonNumber: nextBalloonNumber(existing),
    name: suggestDuplicateName(source.name, existing, kind),
    gdt: source.gdt
      ? {
          ...source.gdt,
          datums: source.gdt.datums.map((d) => ({ ...d })),
        }
      : null,
    point: source.point
      ? {
          ...source.point,
          datums: [...source.point.datums],
        }
      : null,
    linkedPointIds: [...(source.linkedPointIds ?? [])],
    linkedNoteIds: [...(source.linkedNoteIds ?? [])],
    marker: null,
  };
}

/**
 * Suggests the next sequential ID after the highest existing number for the
 * same kind & prefix (e.g. with C1..C5 existing, C1 -> C6, C2 -> C7, C3 -> C8).
 */
function suggestNextSequentialName(
  sourceName: string,
  existing: readonly Dimension[],
  kind: AnnotationKind,
): string {
  const trimmed = sourceName.trim();
  const numMatch = trimmed.match(/^(.*?)(\d+)$/);
  if (numMatch) {
    const prefix = numMatch[1];
    const prefixLower = prefix.toLowerCase();
    const width = numMatch[2].length;
    let maxNum = parseInt(numMatch[2], 10);

    for (const d of existing) {
      if (getAnnotationKind(d) !== kind) continue;
      const m = d.name.trim().match(/^(.*?)(\d+)$/);
      if (!m) continue;
      if (m[1].toLowerCase() === prefixLower) {
        const val = parseInt(m[2], 10);
        if (val > maxNum) maxNum = val;
      }
    }

    const taken = new Set(
      existing
        .filter((d) => getAnnotationKind(d) === kind)
        .map((d) => d.name.trim().toLowerCase()),
    );
    let n = maxNum + 1;
    while (n < 100000) {
      const candidate = `${prefix}${String(n).padStart(width, "0")}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
      n += 1;
    }
  }
  return suggestDuplicateName(sourceName, existing, kind);
}

/**
 * Duplicates multiple selected annotations in ascending natural ID order,
 * assigning sequential IDs continuing after the highest existing number
 * for each prefix (e.g. C1, C2, C3 with C1..C5 existing -> C6, C7, C8).
 */
export function duplicateDimensionsBatch(
  sources: readonly Dimension[],
  existing: readonly Dimension[],
): Dimension[] {
  const orderedSources = [...sources].sort((a, b) =>
    compareAnnotationId(a.name, b.name),
  );
  const workingExisting: Dimension[] = [...existing];
  const created: Dimension[] = [];

  for (const source of orderedSources) {
    const kind = getAnnotationKind(source);
    const nextName = suggestNextSequentialName(
      source.name,
      workingExisting,
      kind,
    );
    const dup: Dimension = {
      ...source,
      id: generateId(),
      page: getAnnotationPage(source),
      kind,
      balloonNumber: nextBalloonNumber(workingExisting),
      name: nextName,
      gdt: source.gdt
        ? {
            ...source.gdt,
            datums: source.gdt.datums.map((d) => ({ ...d })),
          }
        : null,
      point: source.point
        ? {
            ...source.point,
            datums: [...source.point.datums],
          }
        : null,
      linkedPointIds: [...(source.linkedPointIds ?? [])],
      linkedNoteIds: [...(source.linkedNoteIds ?? [])],
      marker: null,
    };
    workingExisting.push(dup);
    created.push(dup);
  }

  return created;
}

export function rememberDimensionType(
  history: readonly string[],
  rawType: string,
): string[] {
  const trimmed = rawType.trim();
  if (!trimmed) return [...history];
  const lower = trimmed.toLowerCase();
  const existing = history.find((item) => item.toLowerCase() === lower);
  const canonical = existing ?? trimmed;
  const rest = history.filter((item) => item.toLowerCase() !== lower);
  return [canonical, ...rest];
}

export function findTypeCompletion(
  input: string,
  history: readonly string[],
): string | null {
  const trimmedStart = input.trimStart();
  if (!trimmedStart) return null;
  const lower = trimmedStart.toLowerCase();
  for (const candidate of history) {
    if (candidate.toLowerCase().startsWith(lower)) {
      return candidate;
    }
  }
  return null;
}

const KIND_ID_LABEL: Record<AnnotationKind, string> = {
  linear: "Dimension ID",
  gdt: "GD&T ID",
  requirement: "Req ID",
  note: "Note #",
  datum: "Datum name",
  point: "Point #",
};

export function isPageScopedKind(_kind: AnnotationKind): boolean {
  return false;
}

/**
 * Deduplicates IDs for a given annotation kind (`"point"` or `"note"`) within
 * each `(drawingId, annotsetId)` scope so IDs are globally unique across pages.
 * Any ID that appears 2+ times (case-insensitively) is renamed to
 * `P<page>-<id>` when a page is known, or `<id>-<n>` when unmarked or when
 * `P<page>-<id>` would collide. Internal `id` UUIDs are preserved so links
 * remain intact.
 */
function deduplicateDrawingIdsByKind(
  dimensions: readonly Dimension[],
  targetKind: "point" | "note",
): { dimensions: Dimension[]; renamedCount: number } {
  // scopeKey -> lowerName -> indices in `dimensions`
  const groupsByScope = new Map<string, Map<string, number[]>>();
  const takenByScope = new Map<string, Set<string>>();

  dimensions.forEach((dim, idx) => {
    if (getAnnotationKind(dim) !== targetKind) return;
    const trimmed = dim.name.trim();
    if (!trimmed) return;
    const scopeKey = `${dim.drawingId ?? dim.marker?.drawingId ?? ""}::${dim.annotsetId ?? ""}`;
    const lower = trimmed.toLowerCase();

    let scopeMap = groupsByScope.get(scopeKey);
    if (!scopeMap) {
      scopeMap = new Map();
      groupsByScope.set(scopeKey, scopeMap);
    }
    const list = scopeMap.get(lower) ?? [];
    list.push(idx);
    scopeMap.set(lower, list);

    let taken = takenByScope.get(scopeKey);
    if (!taken) {
      taken = new Set();
      takenByScope.set(scopeKey, taken);
    }
    taken.add(lower);
  });

  const renamedByIdx = new Map<number, string>();

  for (const [scopeKey, scopeMap] of groupsByScope.entries()) {
    const taken = takenByScope.get(scopeKey)!;
    for (const indices of scopeMap.values()) {
      if (indices.length < 2) continue;
      for (const idx of indices) {
        const item = dimensions[idx];
        const origName = item.name.trim();
        const page = getAnnotationPage(item);
        const baseCandidate = page !== null ? `P${page}-${origName}` : origName;
        let candidate = baseCandidate;
        if (taken.has(candidate.toLowerCase())) {
          let suffix = 2;
          while (taken.has(`${baseCandidate}-${suffix}`.toLowerCase())) {
            suffix += 1;
          }
          candidate = `${baseCandidate}-${suffix}`;
        }
        taken.add(candidate.toLowerCase());
        renamedByIdx.set(idx, candidate);
      }
    }
  }

  if (renamedByIdx.size === 0) {
    return { dimensions: dimensions as Dimension[], renamedCount: 0 };
  }

  const next = dimensions.map((dim, idx) => {
    const nextName = renamedByIdx.get(idx);
    return nextName !== undefined ? { ...dim, name: nextName } : dim;
  });
  return { dimensions: next, renamedCount: renamedByIdx.size };
}

export function deduplicateDrawingPointIds(
  dimensions: readonly Dimension[],
): { dimensions: Dimension[]; renamedCount: number } {
  return deduplicateDrawingIdsByKind(dimensions, "point");
}

export function deduplicateDrawingNoteIds(
  dimensions: readonly Dimension[],
): { dimensions: Dimension[]; renamedCount: number } {
  return deduplicateDrawingIdsByKind(dimensions, "note");
}

/**
 * Canonical unique key for an annotation within a drawing.
 * Page-scoped kinds (Point, Note) include their page scope so identical
 * per-page numbers (e.g. Note 1 on P1 vs Note 1 on P2) remain uniquely identifiable.
 */
export function getAnnotationScopedKey(dim: Dimension): string {
  const kind = getAnnotationKind(dim);
  const name = dim.name.trim().toLowerCase();
  if (isPageScopedKind(kind)) {
    const pageTag = dim.marker ? `p${dim.marker.page}` : "unmarked";
    return `${kind}:${pageTag}:${name}`;
  }
  return `${kind}:${name}`;
}

/**
 * Formats an annotation's display label for selectors/badges.
 * Appends the page tag (e.g. "1 (P2)") when another annotation of the same
 * page-scoped kind shares the same ID on the drawing.
 */
export function formatScopedAnnotationLabel(
  dim: Dimension,
  allDimensions: readonly Dimension[],
): string {
  const trimmed = dim.name.trim();
  if (!trimmed) return "—";
  const kind = getAnnotationKind(dim);
  if (!isPageScopedKind(kind)) return trimmed;

  const lower = trimmed.toLowerCase();
  const hasSameNameSibling = allDimensions.some(
    (other) =>
      other.id !== dim.id &&
      getAnnotationKind(other) === kind &&
      other.name.trim().toLowerCase() === lower,
  );
  if (!hasSameNameSibling) return trimmed;

  const pageLabel = dim.marker ? `P${dim.marker.page}` : "Unmarked";
  return `${trimmed} (${pageLabel})`;
}

export function validateDimensionId(
  idText: string,
  editingInternalId: string,
  dimensions: readonly Dimension[],
  kind?: AnnotationKind,
): string | null {
  const editing = dimensions.find((d) => d.id === editingInternalId);
  const resolvedKind: AnnotationKind =
    kind ?? (editing ? getAnnotationKind(editing) : "linear");
  const label = KIND_ID_LABEL[resolvedKind];
  const trimmed = idText.trim();
  if (!trimmed) {
    return `${label} is required.`;
  }
  const lower = trimmed.toLowerCase();
  const pageScoped = isPageScopedKind(resolvedKind);
  const editingPage = editing ? getAnnotationPage(editing) : null;

  const duplicate = dimensions.find((d) => {
    if (d.id === editingInternalId) return false;
    if (getAnnotationKind(d) !== resolvedKind) return false;
    if (d.name.trim().toLowerCase() !== lower) return false;
    if (pageScoped) {
      const otherPage = getAnnotationPage(d);
      return otherPage === editingPage;
    }
    return true;
  });
  if (duplicate) {
    if (pageScoped) {
      return editingPage !== null
        ? `${label} "${trimmed}" already exists on P${editingPage}.`
        : `${label} "${trimmed}" already exists (unmarked).`;
    }
    return `${label} "${trimmed}" already exists.`;
  }
  return null;
}

/**
 * Formats stored tolerance magnitudes (`+Tol` = upperTol, `-Tol` = lowerTol).
 * Convention:
 * - Positive `upperTol` ("0.25") displays as "+0.25"; negative ("-0.10") displays as "-0.10".
 * - Positive `lowerTol` ("0.25") displays as "-0.25"; negative ("-0.10") displays as "+0.10".
 */
export function formatTolerance(upperTol: string, lowerTol: string): string {
  const upper = upperTol.trim();
  const lower = lowerTol.trim();
  if (!upper && !lower) return "";

  const formatUpper = (val: string): string => {
    if (val.startsWith("-")) return val;
    return `+${val.replace(/^\+/, "")}`;
  };

  const formatLower = (val: string): string => {
    if (val.startsWith("-")) return `+${val.slice(1)}`;
    return `-${val.replace(/^\+/, "")}`;
  };

  if (upper && lower) {
    const uMag = upper.replace(/^[+-]/, "");
    const lMag = lower.replace(/^[+-]/, "");
    if (
      uMag &&
      uMag === lMag &&
      !upper.startsWith("-") &&
      !lower.startsWith("-")
    ) {
      return `±${uMag}`;
    }
    return `${formatUpper(upper)} / ${formatLower(lower)}`;
  }
  return upper ? formatUpper(upper) : formatLower(lower);
}

export function compareAnnotationId(a: string, b: string): number {
  const ta = a.trim();
  const tb = b.trim();
  const primary = ta.localeCompare(tb, undefined, {
    numeric: true,
    sensitivity: "base",
  });
  if (primary !== 0) return primary;
  return ta.localeCompare(tb, undefined, { numeric: true });
}

function getPageCategoryRank(kind: AnnotationKind): number {
  switch (kind) {
    case "note":
      return 0;
    case "linear":
    case "gdt":
    case "requirement":
      return 1;
    case "point":
      return 2;
    case "datum":
      return -1;
  }
}

/**
 * Sorts a drawing's annotations:
 * 1. All Datums first (across all pages), naturally sorted by ID.
 * 2. Remaining annotations grouped by page ascending (unplaced last),
 *    within each page: Notes -> Dimensions (Linear & GD&T together) -> Points,
 *    each naturally sorted by ID (so 1, 2, 3 precede 10, 11, 12).
 */
export function sortDrawingAnnotations(
  dimensions: readonly Dimension[],
): Dimension[] {
  return [...dimensions].sort((a, b) => {
    const kindA = getAnnotationKind(a);
    const kindB = getAnnotationKind(b);
    const isDatumA = kindA === "datum";
    const isDatumB = kindB === "datum";

    if (isDatumA !== isDatumB) {
      return isDatumA ? -1 : 1;
    }
    if (isDatumA && isDatumB) {
      return compareAnnotationId(a.name, b.name);
    }

    const pageA = getAnnotationPage(a) ?? Number.POSITIVE_INFINITY;
    const pageB = getAnnotationPage(b) ?? Number.POSITIVE_INFINITY;
    if (pageA !== pageB) {
      return pageA - pageB;
    }

    const catA = getPageCategoryRank(kindA);
    const catB = getPageCategoryRank(kindB);
    if (catA !== catB) {
      return catA - catB;
    }

    return compareAnnotationId(a.name, b.name);
  });
}

/**
 * Moves the dimension with `sourceId` to insertion slot `targetSlot` (0..dimensions.length).
 */
export function reorderDimensionList(
  dimensions: readonly Dimension[],
  sourceId: string,
  targetSlot: number,
): Dimension[] {
  const fromIndex = dimensions.findIndex((d) => d.id === sourceId);
  if (fromIndex === -1) return [...dimensions];

  const clampedSlot = Math.max(0, Math.min(dimensions.length, targetSlot));
  if (clampedSlot === fromIndex || clampedSlot === fromIndex + 1) {
    return [...dimensions];
  }

  const next = [...dimensions];
  const [moved] = next.splice(fromIndex, 1);
  const insertAt = fromIndex < clampedSlot ? clampedSlot - 1 : clampedSlot;
  next.splice(insertAt, 0, moved);
  return next;
}

/**
 * Reorders `sourceId` strictly within its own page/datum section (`targetSectionSlot`),
 * guaranteeing cross-page dragging is impossible.
 */
export function reorderWithinSection(
  dimensions: readonly Dimension[],
  sourceId: string,
  targetSectionSlot: number,
): Dimension[] {
  const source = dimensions.find((d) => d.id === sourceId);
  if (!source) return [...dimensions];

  const sectionKey = getAnnotationSectionKey(source);
  const sectionItems = dimensions.filter(
    (d) => getAnnotationSectionKey(d) === sectionKey,
  );
  const reorderedSection = reorderDimensionList(
    sectionItems,
    sourceId,
    targetSectionSlot,
  );

  let sectionIdx = 0;
  return dimensions.map((dim) => {
    if (getAnnotationSectionKey(dim) !== sectionKey) return dim;
    const replacement = reorderedSection[sectionIdx];
    sectionIdx += 1;
    return replacement ?? dim;
  });
}

/**
 * Replaces the order of dimensions belonging to `activeDrawingId` within the
 * full project dimensions array while leaving other drawings untouched.
 */
export function replaceDrawingDimensionsOrder(
  allDimensions: readonly Dimension[],
  activeDrawingId: string,
  orderedActiveDimensions: readonly Dimension[],
  activeAnnotsetId?: string | null,
): Dimension[] {
  const belongsToActive = (d: Dimension) => {
    if ((d.drawingId ?? d.marker?.drawingId ?? null) !== activeDrawingId) {
      return false;
    }
    if (
      activeAnnotsetId !== undefined &&
      activeAnnotsetId !== null
    ) {
      return (d.annotsetId ?? null) === activeAnnotsetId;
    }
    return true;
  };

  let activeCount = 0;
  for (const dim of allDimensions) {
    if (belongsToActive(dim)) activeCount += 1;
  }

  if (activeCount === orderedActiveDimensions.length) {
    let activeIdx = 0;
    return allDimensions.map((dim) => {
      if (!belongsToActive(dim)) return dim;
      const replacement = orderedActiveDimensions[activeIdx];
      activeIdx += 1;
      return replacement ?? dim;
    });
  }

  const firstActiveIdx = allDimensions.findIndex(belongsToActive);
  const others = allDimensions.filter((d) => !belongsToActive(d));
  if (firstActiveIdx === -1) {
    return [...others, ...orderedActiveDimensions];
  }
  let insertPos = 0;
  for (let i = 0; i < firstActiveIdx; i += 1) {
    if (!belongsToActive(allDimensions[i])) insertPos += 1;
  }
  others.splice(insertPos, 0, ...orderedActiveDimensions);
  return others;
}

/**
 * Inserts one or more `newDimensions` at `activeSlot` (0..activeCount) within
 * the active drawing's annotations while preserving all other drawings' annotations.
 */
export function insertDimensionsAtSlot(
  allDimensions: readonly Dimension[],
  activeDrawingId: string,
  newDimensions: readonly Dimension[],
  activeSlot: number,
  activeAnnotsetId?: string | null,
): Dimension[] {
  if (newDimensions.length === 0) return [...allDimensions];
  const belongsToActive = (d: Dimension) => {
    if ((d.drawingId ?? d.marker?.drawingId ?? null) !== activeDrawingId) {
      return false;
    }
    if (
      activeAnnotsetId !== undefined &&
      activeAnnotsetId !== null
    ) {
      return (d.annotsetId ?? null) === activeAnnotsetId;
    }
    return true;
  };

  const activeIndices: number[] = [];
  for (let i = 0; i < allDimensions.length; i += 1) {
    if (belongsToActive(allDimensions[i])) {
      activeIndices.push(i);
    }
  }

  const clampedSlot = Math.max(0, Math.min(activeIndices.length, activeSlot));
  const next = [...allDimensions];
  if (activeIndices.length === 0 || clampedSlot === 0) {
    const insertIdx = activeIndices.length > 0 ? activeIndices[0] : next.length;
    next.splice(insertIdx, 0, ...newDimensions);
    return next;
  }
  if (clampedSlot >= activeIndices.length) {
    const lastIdx = activeIndices[activeIndices.length - 1];
    next.splice(lastIdx + 1, 0, ...newDimensions);
    return next;
  }
  const targetIdx = activeIndices[clampedSlot];
  next.splice(targetIdx, 0, ...newDimensions);
  return next;
}

export function insertDimensionAtSlot(
  allDimensions: readonly Dimension[],
  activeDrawingId: string,
  newDimension: Dimension,
  activeSlot: number,
  activeAnnotsetId?: string | null,
): Dimension[] {
  return insertDimensionsAtSlot(
    allDimensions,
    activeDrawingId,
    [newDimension],
    activeSlot,
    activeAnnotsetId,
  );
}

/**
 * Resolves the next/previous dimension ID when stepping with ArrowUp / ArrowDown.
 */
export function resolveAdjacentDimensionId(
  dimensions: readonly Dimension[],
  currentId: string | null,
  direction: "up" | "down",
): string | null {
  if (dimensions.length === 0) return null;
  if (!currentId) {
    return direction === "down"
      ? dimensions[0].id
      : dimensions[dimensions.length - 1].id;
  }
  const idx = dimensions.findIndex((d) => d.id === currentId);
  if (idx === -1) {
    return direction === "down"
      ? dimensions[0].id
      : dimensions[dimensions.length - 1].id;
  }
  const nextIdx =
    direction === "down"
      ? Math.min(dimensions.length - 1, idx + 1)
      : Math.max(0, idx - 1);
  return dimensions[nextIdx].id;
}

export function getDrawing2dArchivePath(
  drawingId: string,
  filename: string,
): string {
  const isDxf = filename.trim().toLowerCase().endsWith(".dxf");
  return `drawings/${drawingId}.${isDxf ? "dxf" : "pdf"}`;
}

export function createProjectFromPdf(
  drawingId: string,
  filename: string,
  pageCount: number,
): ProjectData {
  const now = new Date().toISOString();
  const baseName =
    filename.replace(/\.(pdf|dxf)$/i, "").trim() || "Untitled Project";
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    projectId: generateId(),
    name: baseName,
    createdAt: now,
    updatedAt: now,
    parts: [
      {
        id: generateId(),
        parentId: null,
        name: baseName,
        partNumber: "",
        notes: "",
        drawingIds: [drawingId],
      },
    ],
    drawings: [
      {
        id: drawingId,
        filename,
        archivePath: getDrawing2dArchivePath(drawingId, filename),
        pageCount,
      },
    ],
    dimensions: [],
  };
}

export interface LinkedPointCountSummary {
  /** Effective count toward Qty: standalone points + non-empty joint definition sets */
  effectiveCount: number;
  /** Number of linked points not inside any joint set */
  standaloneCount: number;
  /** Number of non-empty joint definition sets (each counts as 1) */
  jointSetCount: number;
  /** Total raw linked points */
  totalRawPoints: number;
}

export interface LinkedPointCountMismatch {
  linkedCount: number;
  expectedQty: number;
  direction: "fewer" | "more";
}

/**
 * Counts effective linked points for Qty comparison:
 * - Each non-empty `linkedPointSets` group jointly defines 1 feature and counts as 1.
 * - Each remaining standalone linked point counts as 1.
 */
export function countEffectiveLinkedPoints(
  dim: Pick<Dimension, "linkedPointIds" | "linkedPointSets">,
  validPointIds?: ReadonlySet<string>,
): LinkedPointCountSummary {
  const validLinked = new Set<string>();
  for (const id of dim.linkedPointIds ?? []) {
    if (!validPointIds || validPointIds.has(id)) {
      validLinked.add(id);
    }
  }

  const claimed = new Set<string>();
  let jointSetCount = 0;
  for (const set of dim.linkedPointSets ?? []) {
    let hasMember = false;
    for (const pid of set.pointIds) {
      if (validLinked.has(pid) && !claimed.has(pid)) {
        claimed.add(pid);
        hasMember = true;
      }
    }
    if (hasMember) {
      jointSetCount += 1;
    }
  }

  const standaloneCount = validLinked.size - claimed.size;
  return {
    effectiveCount: standaloneCount + jointSetCount,
    standaloneCount,
    jointSetCount,
    totalRawPoints: validLinked.size,
  };
}

/**
 * Checks whether a dimension that has linked Points selects fewer or more effective
 * points/sets than its declared Quantity (e.g. Qty 3X with 2 or 5 standalone points,
 * or Qty 1X Flatness with 1 joint set of 15 points -> matches 1/1).
 * Returns null if no points are linked, if the kind has no quantity, or if counts match.
 */
export function getLinkedPointCountMismatch(
  dim: Pick<Dimension, "kind" | "quantity" | "linkedPointIds" | "linkedPointSets">,
  validPointIds?: ReadonlySet<string>,
): LinkedPointCountMismatch | null {
  const kind = getAnnotationKind(dim);
  if (kind !== "linear" && kind !== "gdt" && kind !== "requirement") {
    return null;
  }

  const { effectiveCount } = countEffectiveLinkedPoints(dim, validPointIds);
  if (effectiveCount === 0) return null;

  const expectedQty = Math.max(1, dim.quantity || 1);
  if (effectiveCount === expectedQty) return null;

  return {
    linkedCount: effectiveCount,
    expectedQty,
    direction: effectiveCount < expectedQty ? "fewer" : "more",
  };
}

/**
 * Returns the Joint Definition Set (and 1-based set index) that contains `pointId`,
 * or `null` if the point is not assigned to any Joint Definition Set.
 */
export function findPointLinkedSet(
  linkedPointSets: readonly LinkedPointSet[],
  pointId: string,
): { set: LinkedPointSet; index: number } | null {
  for (let i = 0; i < linkedPointSets.length; i += 1) {
    if (linkedPointSets[i].pointIds.includes(pointId)) {
      return { set: linkedPointSets[i], index: i + 1 };
    }
  }
  return null;
}

/**
 * Adds one or more point IDs into a target joint definition set and ensures
 * those point IDs are also present in `linkedPointIds`.
 *
 * By default (`allowReassign: false`), points that already belong to another
 * Joint Definition Set are skipped so each point remains in at most one set.
 * Pass `{ allowReassign: true }` when explicitly moving points from another set.
 */
export function assignPointsToLinkedSet(
  linkedPointIds: readonly string[],
  linkedPointSets: readonly LinkedPointSet[],
  targetSetId: string,
  pointIdsToAdd: readonly string[],
  options?: { allowReassign?: boolean },
): { linkedPointIds: string[]; linkedPointSets: LinkedPointSet[] } {
  if (
    pointIdsToAdd.length === 0 ||
    !linkedPointSets.some((set) => set.id === targetSetId)
  ) {
    return {
      linkedPointIds: [...linkedPointIds],
      linkedPointSets: [...linkedPointSets],
    };
  }

  const allowReassign = options?.allowReassign ?? false;
  const eligibleIds: string[] = [];
  const seenEligible = new Set<string>();

  for (const pid of pointIdsToAdd) {
    if (seenEligible.has(pid)) continue;
    if (!allowReassign) {
      const existing = findPointLinkedSet(linkedPointSets, pid);
      if (existing && existing.set.id !== targetSetId) continue;
    }
    seenEligible.add(pid);
    eligibleIds.push(pid);
  }

  if (eligibleIds.length === 0) {
    return {
      linkedPointIds: [...linkedPointIds],
      linkedPointSets: [...linkedPointSets],
    };
  }

  const nextLinkedIds = [...linkedPointIds];
  for (const pid of eligibleIds) {
    if (!nextLinkedIds.includes(pid)) {
      nextLinkedIds.push(pid);
    }
  }
  const nextSets = linkedPointSets.map((set) => {
    if (set.id === targetSetId) {
      const merged = [...set.pointIds];
      for (const pid of eligibleIds) {
        if (!merged.includes(pid)) merged.push(pid);
      }
      return { ...set, pointIds: merged };
    }
    if (!allowReassign) return set;
    return {
      ...set,
      pointIds: set.pointIds.filter((pid) => !seenEligible.has(pid)),
    };
  });
  return { linkedPointIds: nextLinkedIds, linkedPointSets: nextSets };
}

/** Removes a point ID from all joint definition sets (returning it to standalone). */
export function removePointsFromLinkedSets(
  linkedPointSets: readonly LinkedPointSet[],
  pointIdsToRemove: readonly string[],
): LinkedPointSet[] {
  const rem = new Set(pointIdsToRemove);
  return linkedPointSets.map((set) => ({
    ...set,
    pointIds: set.pointIds.filter((pid) => !rem.has(pid)),
  }));
}

export interface PointDragGhostPosition {
  left: number;
  top: number;
  alignRight: boolean;
}

/**
 * Computes viewport coordinates for the floating point/group drag ghost.
 * Offsets slightly to the top-right of the pointer, flipping to the left near
 * the right viewport edge and clamping vertically so the tag stays visible.
 */
export function computePointDragGhostPosition(
  clientX: number,
  clientY: number,
  viewportWidth: number,
  viewportHeight: number,
): PointDragGhostPosition {
  const offset = 12;
  const edgeMargin = 4;
  const flipReserveWidth = 120;
  const ghostHeightEstimate = 28;

  const alignRight =
    viewportWidth > 0 && clientX + offset + flipReserveWidth > viewportWidth;
  const left = alignRight
    ? Math.max(edgeMargin, clientX - offset)
    : Math.max(edgeMargin, clientX + offset);
  const rawTop = Math.max(edgeMargin, clientY - offset);
  const top =
    viewportHeight > 0
      ? Math.min(rawTop, Math.max(edgeMargin, viewportHeight - ghostHeightEstimate))
      : rawTop;

  return { left, top, alignRight };
}

export interface DimensionSearchOptions {
  pointGroups?: readonly PointGroup[];
  pageGrids?: readonly PageGridConfig[];
  limit?: number;
}

export interface DimensionSearchResult {
  dimensions: Dimension[];
  totalCount: number;
}

/**
 * Searches annotations across name, type, kind, nominal/tolerance, notes,
 * GD&T/point specs, point group names, and marker location, ranking exact/prefix
 * name matches ahead of substring and secondary field matches.
 */
export function searchDimensions(
  dimensions: readonly Dimension[],
  query: string,
  options?: DimensionSearchOptions,
): DimensionSearchResult {
  const trimmed = query.trim();
  if (!trimmed) {
    return { dimensions: [], totalCount: 0 };
  }

  const trimmedLower = trimmed.toLowerCase();
  const tokens = trimmedLower.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return { dimensions: [], totalCount: 0 };
  }

  const groupNameByPointId = new Map<string, string>();
  if (options?.pointGroups) {
    for (const grp of options.pointGroups) {
      for (const pid of grp.pointIds) {
        groupNameByPointId.set(pid, grp.name);
      }
    }
  }

  const matches: Array<{ dim: Dimension; rank: number; index: number }> = [];

  for (let index = 0; index < dimensions.length; index += 1) {
    const dim = dimensions[index];
    const kind = getAnnotationKind(dim);
    const fields: string[] = [
      dim.name,
      dim.dimensionType ?? "",
      kind,
      dim.nominal,
      dim.upperTol,
      dim.lowerTol,
      formatTolerance(dim.upperTol, dim.lowerTol),
      dim.notes,
    ];

    if (dim.gdt) {
      fields.push(dim.gdt.symbol, dim.gdt.tolerance);
      for (const d of dim.gdt.datums) {
        if (d.datum) fields.push(d.datum);
      }
    }

    if (dim.point) {
      fields.push(dim.point.x, dim.point.y, dim.point.z);
      for (const d of dim.point.datums) {
        if (d) fields.push(d);
      }
    }

    const groupName = groupNameByPointId.get(dim.id);
    if (groupName) {
      fields.push(groupName);
    }

    if (dim.marker) {
      fields.push(formatMarkerLocation(dim.marker, options?.pageGrids));
    }

    const haystack = fields.join(" ").toLowerCase();
    if (!tokens.every((token) => haystack.includes(token))) {
      continue;
    }

    const nameLower = dim.name.trim().toLowerCase();
    let rank = 3;
    if (nameLower === trimmedLower) {
      rank = 0;
    } else if (nameLower.startsWith(trimmedLower)) {
      rank = 1;
    } else if (nameLower.includes(trimmedLower)) {
      rank = 2;
    }

    matches.push({ dim, rank, index });
  }

  matches.sort((a, b) => a.rank - b.rank || a.index - b.index);
  const limit = options?.limit ?? 50;
  return {
    dimensions: matches.slice(0, Math.max(0, limit)).map((m) => m.dim),
    totalCount: matches.length,
  };
}

export type DimensionPlacementFilter = "all" | "placed" | "unplaced";
export type DimensionReviewFilter = "all" | "flagged" | "clean";

export interface DimensionFilterState {
  kinds: AnnotationKind[];
  dimensionTypes: string[];
  placement: DimensionPlacementFilter;
  review: DimensionReviewFilter;
}

export const DEFAULT_DIMENSION_FILTER: DimensionFilterState = {
  kinds: [],
  dimensionTypes: [],
  placement: "all",
  review: "all",
};

export function collectAvailableDimensionTypes(
  dimensions: readonly Dimension[],
): string[] {
  const seen = new Map<string, string>();
  for (const dim of dimensions) {
    const trimmed = (dim.dimensionType ?? "").trim();
    if (!trimmed) continue;
    const key = trimmed.toUpperCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export function isDimensionFilterActive(filter: DimensionFilterState): boolean {
  return (
    filter.kinds.length > 0 ||
    filter.dimensionTypes.length > 0 ||
    filter.placement !== "all" ||
    filter.review !== "all"
  );
}

export function countActiveDimensionFilters(
  filter: DimensionFilterState,
): number {
  let count = filter.kinds.length + filter.dimensionTypes.length;
  if (filter.placement !== "all") count += 1;
  if (filter.review !== "all") count += 1;
  return count;
}

/**
 * Filters annotations by kind, dimensionType, marker placement, and review-issue
 * status while always preserving any IDs in `alwaysIncludeIds` (e.g. currently
 * editing or placing annotations).
 */
export function filterDimensions(
  dimensions: readonly Dimension[],
  filter: DimensionFilterState,
  options?: {
    alwaysIncludeIds?: ReadonlySet<string>;
    reviewResults?: Record<string, { status?: string }>;
  },
): Dimension[] {
  if (!isDimensionFilterActive(filter)) {
    return dimensions as Dimension[];
  }
  const kindSet = filter.kinds.length > 0 ? new Set(filter.kinds) : null;
  const typeSet =
    filter.dimensionTypes.length > 0
      ? new Set(filter.dimensionTypes.map((t) => t.trim().toUpperCase()))
      : null;
  const alwaysIncludeIds = options?.alwaysIncludeIds;
  const reviewResults = options?.reviewResults;
  return dimensions.filter((dim) => {
    if (alwaysIncludeIds?.has(dim.id)) return true;
    if (kindSet && !kindSet.has(getAnnotationKind(dim))) {
      return false;
    }
    if (typeSet) {
      const dimType = (dim.dimensionType ?? "").trim().toUpperCase();
      if (!dimType || !typeSet.has(dimType)) {
        return false;
      }
    }
    if (filter.placement === "placed" && dim.marker === null) {
      return false;
    }
    if (filter.placement === "unplaced" && dim.marker !== null) {
      return false;
    }
    const isFlagged = reviewResults?.[dim.id]?.status === "flagged";
    if (filter.review === "flagged" && !isFlagged) {
      return false;
    }
    if (filter.review === "clean" && isFlagged) {
      return false;
    }
    return true;
  });
}
