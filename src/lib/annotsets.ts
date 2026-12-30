import type {
  Annotset,
  Dimension,
  DimensionReviewEntry,
  DiscussionThread,
  DrawingEntry,
  MeasurementType,
  Model3dSavedView,
  PageGridConfig,
  PointGroup,
  ProjectData,
} from "../types/project";
import { cloneSavedView } from "./draftDrawings";

export function makeDefaultAnnotsetId(drawingId: string): string {
  return `rev-${drawingId}-1`;
}

export function createAnnotset(
  name: string,
  id?: string,
  createdAt?: string,
): Annotset {
  const generatedId =
    id ??
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `rev-${crypto.randomUUID()}`
      : `rev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const timestamp = createdAt ?? new Date().toISOString();
  return {
    id: generatedId,
    name: name.trim() || "Annotset 1",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function touchAnnotset(
  drawings: readonly DrawingEntry[],
  drawingId: string,
  annotsetId: string,
  timestamp?: string,
): DrawingEntry[] {
  const now = timestamp ?? new Date().toISOString();
  return drawings.map((d) =>
    d.id === drawingId
      ? {
          ...d,
          annotsets: (d.annotsets ?? []).map((r) =>
            r.id === annotsetId ? { ...r, updatedAt: now } : r,
          ),
        }
      : d,
  );
}

export function isAnnotsetLocked(
  drawing: DrawingEntry | null | undefined,
  annotsetId: string | null | undefined,
): boolean {
  if (!drawing || !annotsetId) return false;
  const rev = (drawing.annotsets ?? []).find((r) => r.id === annotsetId);
  return Boolean(rev?.locked);
}

export function lockAnnotset(
  drawings: readonly DrawingEntry[],
  drawingId: string,
  annotsetId: string,
  timestamp?: string,
): DrawingEntry[] {
  const now = timestamp ?? new Date().toISOString();
  return drawings.map((d) =>
    d.id === drawingId
      ? {
          ...d,
          annotsets: (d.annotsets ?? []).map((r) =>
            r.id === annotsetId
              ? { ...r, locked: true, lockedAt: r.lockedAt ?? now }
              : r,
          ),
        }
      : d,
  );
}

export function updateAnnotsetReviewResults(
  drawings: readonly DrawingEntry[],
  drawingId: string,
  annotsetId: string,
  updater: (
    prev: Record<string, DimensionReviewEntry>,
  ) => Record<string, DimensionReviewEntry>,
): DrawingEntry[] {
  return drawings.map((d) =>
    d.id === drawingId
      ? {
          ...d,
          annotsets: (d.annotsets ?? []).map((r) => {
            if (r.id !== annotsetId || r.locked) return r;
            const next = updater(r.reviewResults ?? {});
            return {
              ...r,
              reviewResults: Object.keys(next).length > 0 ? next : undefined,
            };
          }),
        }
      : d,
  );
}

export function updateAnnotsetPageGrids(
  drawings: readonly DrawingEntry[],
  drawingId: string,
  annotsetId: string,
  updater: (prev: PageGridConfig[]) => PageGridConfig[],
  timestamp?: string,
): DrawingEntry[] {
  const now = timestamp ?? new Date().toISOString();
  return drawings.map((d) =>
    d.id === drawingId
      ? {
          ...d,
          annotsets: (d.annotsets ?? []).map((r) => {
            if (r.id !== annotsetId || r.locked) return r;
            const next = updater(r.pageGrids ?? []);
            return {
              ...r,
              updatedAt: now,
              pageGrids: next.length > 0 ? next : undefined,
            };
          }),
        }
      : d,
  );
}

export function updateAnnotsetDiscussions(
  drawings: readonly DrawingEntry[],
  drawingId: string,
  annotsetId: string,
  updater: (prev: DiscussionThread[]) => DiscussionThread[],
  timestamp?: string,
): DrawingEntry[] {
  const now = timestamp ?? new Date().toISOString();
  return drawings.map((d) =>
    d.id === drawingId
      ? {
          ...d,
          annotsets: (d.annotsets ?? []).map((r) => {
            if (r.id !== annotsetId || r.locked) return r;
            const next = updater(r.discussions ?? []);
            return {
              ...r,
              updatedAt: now,
              discussions: next.length > 0 ? next : undefined,
            };
          }),
        }
      : d,
  );
}

export function formatAnnotsetTimestamp(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function hasAnnotsetNameCollision(
  annotsets: readonly Annotset[],
  candidateName: string,
  excludeAnnotsetId?: string,
): boolean {
  const normalized = candidateName.trim().toLowerCase();
  if (!normalized) return false;
  return annotsets.some(
    (r) =>
      r.id !== excludeAnnotsetId && r.name.trim().toLowerCase() === normalized,
  );
}

export type RenameAnnotsetResult =
  | { status: "renamed"; drawings: DrawingEntry[]; name: string }
  | { status: "unchanged" }
  | { status: "empty" }
  | { status: "not_found" }
  | { status: "collision"; name: string };

/**
 * Renames an annotset (including locked annotsets, whose annotation contents remain immutable)
 * while enforcing case-insensitive uniqueness within the same drawing version.
 */
export function renameAnnotset(
  drawings: readonly DrawingEntry[],
  drawingId: string,
  annotsetId: string,
  nextName: string,
  timestamp?: string,
): RenameAnnotsetResult {
  const trimmed = nextName.trim();
  if (!trimmed) return { status: "empty" };

  const drawing = drawings.find((d) => d.id === drawingId);
  if (!drawing) return { status: "not_found" };

  const annotsets = drawing.annotsets ?? [];
  const current = annotsets.find((r) => r.id === annotsetId);
  if (!current) return { status: "not_found" };

  if (hasAnnotsetNameCollision(annotsets, trimmed, annotsetId)) {
    return { status: "collision", name: trimmed };
  }

  if (current.name === trimmed) {
    return { status: "unchanged" };
  }

  const now = timestamp ?? new Date().toISOString();
  const nextDrawings = drawings.map((d) =>
    d.id === drawingId
      ? {
          ...d,
          annotsets: (d.annotsets ?? []).map((r) =>
            r.id === annotsetId ? { ...r, name: trimmed, updatedAt: now } : r,
          ),
        }
      : d,
  );
  return { status: "renamed", drawings: nextDrawings, name: trimmed };
}

export function resolveAnnotsetName(
  drawings: readonly DrawingEntry[],
  drawingId: string | null | undefined,
  annotsetId: string | null | undefined,
): string | null {
  if (!drawingId || !annotsetId) return null;
  const drawing = drawings.find((d) => d.id === drawingId);
  if (!drawing) return null;
  const annotset = (drawing.annotsets ?? []).find((r) => r.id === annotsetId);
  return annotset ? annotset.name : null;
}

/**
 * Ensures a DrawingEntry always has at least one annotset, unique annotset names,
 * and a valid latestAnnotsetId.
 */
export function ensureDrawingAnnotsets(
  drawing: DrawingEntry,
  fallbackCreatedAt: string,
): {
  annotsets: Annotset[];
  latestAnnotsetId?: string;
} {
  if (
    drawing.status === "draft" &&
    (!Array.isArray(drawing.annotsets) || drawing.annotsets.length === 0)
  ) {
    return {
      annotsets: [],
      latestAnnotsetId: undefined,
    };
  }
  const raw =
    Array.isArray(drawing.annotsets) && drawing.annotsets.length > 0
      ? drawing.annotsets
      : [
          {
            id: makeDefaultAnnotsetId(drawing.id),
            name: "Annotset 1",
            createdAt: fallbackCreatedAt,
          },
        ];

  // Guarantee unique case-insensitive names within a drawing
  const seen = new Set<string>();
  const existing: Annotset[] = raw.map((rev, idx) => {
    const base = rev.name.trim() || `Annotset ${idx + 1}`;
    let candidate = base;
    let suffix = 2;
    while (seen.has(candidate.toLowerCase())) {
      candidate = `${base} (${suffix})`;
      suffix += 1;
    }
    seen.add(candidate.toLowerCase());
    const resolvedUpdatedAt = rev.updatedAt || rev.createdAt || fallbackCreatedAt;
    return candidate === rev.name && rev.updatedAt === resolvedUpdatedAt
      ? rev
      : { ...rev, name: candidate, updatedAt: resolvedUpdatedAt };
  });

  const hasValidLatest =
    typeof drawing.latestAnnotsetId === "string" &&
    existing.some((r) => r.id === drawing.latestAnnotsetId);
  const latestAnnotsetId = hasValidLatest
    ? drawing.latestAnnotsetId!
    : existing[existing.length - 1].id;

  return {
    annotsets: existing,
    latestAnnotsetId,
  };
}

export function resolveLatestAnnotsetId(
  drawing: DrawingEntry | null | undefined,
): string | null {
  if (!drawing) return null;
  const annotsets = drawing.annotsets ?? [];
  if (annotsets.length === 0) {
    return drawing.status === "draft" ? null : makeDefaultAnnotsetId(drawing.id);
  }
  if (
    drawing.latestAnnotsetId &&
    annotsets.some((r) => r.id === drawing.latestAnnotsetId)
  ) {
    return drawing.latestAnnotsetId;
  }
  return annotsets[annotsets.length - 1].id;
}

export function nextAnnotsetName(existing: readonly Annotset[]): string {
  const used = new Set(existing.map((r) => r.name.trim().toLowerCase()));
  let idx = existing.length + 1;
  while (used.has(`annotset ${idx}`)) {
    idx += 1;
  }
  return `Annotset ${idx}`;
}

export function resolveUniqueAnnotsetName(
  existing: readonly Annotset[],
  preferredName: string,
): string {
  const base = preferredName.trim() || nextAnnotsetName(existing);
  if (!hasAnnotsetNameCollision(existing, base)) {
    return base;
  }
  let suffix = 2;
  let candidate = `${base} (${suffix})`;
  while (hasAnnotsetNameCollision(existing, candidate)) {
    suffix += 1;
    candidate = `${base} (${suffix})`;
  }
  return candidate;
}

function makeFreshId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Deep-clones all dimensions and point groups belonging to (drawingId, sourceAnnotsetId)
 * into a brand-new isolated annotset (on the same or another drawing)
 * with fresh IDs and remapped internal links.
 */
export function duplicateAnnotsetData(params: {
  drawingId: string;
  targetDrawingId?: string;
  targetDrawingPageCount?: number;
  sourceAnnotsetId: string;
  targetAnnotsetId: string;
  dimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
  idFactory?: (prefix: string) => string;
}): {
  clonedDimensions: Dimension[];
  clonedPointGroups: PointGroup[];
  dimIdMap: Map<string, string>;
} {
  const nextId = params.idFactory ?? makeFreshId;
  const resolvedTargetDrawingId = params.targetDrawingId ?? params.drawingId;
  const maxPage =
    params.targetDrawingPageCount && params.targetDrawingPageCount > 0
      ? params.targetDrawingPageCount
      : null;
  const clampPage = (page: number): number =>
    maxPage !== null ? Math.max(1, Math.min(maxPage, page)) : page;

  const sourceDims = params.dimensions.filter(
    (d) =>
      (d.drawingId ?? d.marker?.drawingId ?? null) === params.drawingId &&
      d.annotsetId === params.sourceAnnotsetId,
  );
  const sourceGroups = params.pointGroups.filter(
    (g) =>
      g.drawingId === params.drawingId &&
      g.annotsetId === params.sourceAnnotsetId,
  );

  const dimIdMap = new Map<string, string>();
  for (const dim of sourceDims) {
    dimIdMap.set(dim.id, nextId("dim"));
  }

  const clonedDimensions: Dimension[] = sourceDims.map((dim) => ({
    ...dim,
    id: dimIdMap.get(dim.id)!,
    drawingId: resolvedTargetDrawingId,
    annotsetId: params.targetAnnotsetId,
    page:
      dim.page !== undefined && dim.page !== null
        ? clampPage(dim.page)
        : dim.page,
    gdt: dim.gdt
      ? {
          ...dim.gdt,
          datums: dim.gdt.datums.map((ref) => ({ ...ref })),
        }
      : dim.gdt,
    point: dim.point
      ? {
          ...dim.point,
          datums: [...dim.point.datums],
        }
      : dim.point,
    linkedPointIds: (dim.linkedPointIds ?? [])
      .map((pid) => dimIdMap.get(pid))
      .filter((pid): pid is string => Boolean(pid)),
    linkedPointSets:
      dim.linkedPointSets && dim.linkedPointSets.length > 0
        ? dim.linkedPointSets
            .map((set) => ({
              ...set,
              id: nextId("lps"),
              pointIds: set.pointIds
                .map((pid) => dimIdMap.get(pid))
                .filter((pid): pid is string => Boolean(pid)),
            }))
            .filter((set) => set.pointIds.length > 0)
        : undefined,
    linkedNoteIds: (dim.linkedNoteIds ?? [])
      .map((nid) => dimIdMap.get(nid))
      .filter((nid): nid is string => Boolean(nid)),
    marker: dim.marker
      ? {
          ...dim.marker,
          drawingId: resolvedTargetDrawingId,
          page: clampPage(dim.marker.page),
        }
      : null,
  }));

  const clonedPointGroups: PointGroup[] = sourceGroups.map((grp) => ({
    ...grp,
    id: nextId("pg"),
    drawingId: resolvedTargetDrawingId,
    annotsetId: params.targetAnnotsetId,
    page: clampPage(grp.page),
    pointIds: grp.pointIds
      .map((pid) => dimIdMap.get(pid))
      .filter((pid): pid is string => Boolean(pid)),
    calibration: grp.calibration ? { ...grp.calibration } : grp.calibration,
  }));

  return { clonedDimensions, clonedPointGroups, dimIdMap };
}

export interface AnnotsetReference {
  kind: "metrology" | "measurement";
  id: string;
  name: string;
  measurementType?: MeasurementType;
}

/**
 * Finds all Metrology Designs and Measurement Datasets referencing `(drawingId, annotsetId)`.
 */
export function findAnnotsetReferences(
  project: Pick<ProjectData, "metrologyDesigns" | "measurements">,
  drawingId: string,
  annotsetId: string,
): AnnotsetReference[] {
  const refs: AnnotsetReference[] = [];
  for (const design of project.metrologyDesigns ?? []) {
    if (design.drawingId === drawingId && design.annotsetId === annotsetId) {
      refs.push({
        kind: "metrology",
        id: design.id,
        name: design.name.trim() || design.id,
      });
    }
  }
  for (const meas of project.measurements ?? []) {
    if (meas.drawingId === drawingId && meas.annotsetId === annotsetId) {
      refs.push({
        kind: "measurement",
        id: meas.id,
        name: meas.name.trim() || meas.id,
        measurementType: meas.type,
      });
    }
  }
  return refs;
}

/**
 * Formats a concise human-readable list of annotset referrers for error feedback.
 */
export function formatAnnotsetReferenceList(
  refs: readonly AnnotsetReference[],
  labels: { metrology: string; measurement: string },
  maxVisible = 5,
): string {
  const visible = refs.slice(0, maxVisible).map((ref) => {
    const category =
      ref.kind === "metrology" ? labels.metrology : labels.measurement;
    return `${category}: ${ref.name}`;
  });
  const remaining = refs.length - visible.length;
  return remaining > 0 ? `${visible.join(", ")} (+${remaining})` : visible.join(", ");
}

export interface AnnotsetClipboardPayload {
  version: 1;
  sourceDrawingId: string;
  sourceAnnotsetId: string;
  name: string;
  dimensions: Dimension[];
  pointGroups: PointGroup[];
  pageGrids?: PageGridConfig[];
  savedViews?: Model3dSavedView[];
}

export function isAnnotsetClipboardPayload(
  value: unknown,
): value is AnnotsetClipboardPayload {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.version === 1 &&
    typeof candidate.sourceDrawingId === "string" &&
    typeof candidate.sourceAnnotsetId === "string" &&
    typeof candidate.name === "string" &&
    Array.isArray(candidate.dimensions) &&
    Array.isArray(candidate.pointGroups)
  );
}

function clonePageGrids(
  pageGrids: readonly PageGridConfig[] | undefined,
  maxPage?: number,
): PageGridConfig[] | undefined {
  if (!pageGrids || pageGrids.length === 0) return undefined;
  const filtered =
    maxPage && maxPage > 0
      ? pageGrids.filter((g) => g.page >= 1 && g.page <= maxPage)
      : pageGrids;
  if (filtered.length === 0) return undefined;
  return filtered.map((g) => ({
    ...g,
    xLines: [...g.xLines],
    yLines: [...g.yLines],
    bounds: g.bounds ? { ...g.bounds } : g.bounds,
    rowLabels: g.rowLabels ? [...g.rowLabels] : undefined,
    colLabels: g.colLabels ? [...g.colLabels] : undefined,
  }));
}

/**
 * Builds a self-contained clipboard payload for an annotset so it can be pasted
 * across drawings, windows, or distinct projects.
 */
export function buildAnnotsetClipboardPayload(params: {
  drawingId: string;
  annotset: Annotset;
  dimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
}): AnnotsetClipboardPayload {
  const dimensions = params.dimensions
    .filter(
      (d) =>
        (d.drawingId ?? d.marker?.drawingId ?? null) === params.drawingId &&
        d.annotsetId === params.annotset.id,
    )
    .map((d) => ({
      ...d,
      gdt: d.gdt
        ? { ...d.gdt, datums: d.gdt.datums.map((ref) => ({ ...ref })) }
        : d.gdt,
      point: d.point ? { ...d.point, datums: [...d.point.datums] } : d.point,
      linkedPointIds: d.linkedPointIds ? [...d.linkedPointIds] : d.linkedPointIds,
      linkedPointSets: d.linkedPointSets
        ? d.linkedPointSets.map((s) => ({ ...s, pointIds: [...s.pointIds] }))
        : d.linkedPointSets,
      linkedNoteIds: d.linkedNoteIds ? [...d.linkedNoteIds] : d.linkedNoteIds,
      marker: d.marker ? { ...d.marker } : d.marker,
    }));

  const pointGroups = params.pointGroups
    .filter(
      (g) =>
        g.drawingId === params.drawingId &&
        g.annotsetId === params.annotset.id,
    )
    .map((g) => ({
      ...g,
      pointIds: [...g.pointIds],
      calibration: g.calibration ? { ...g.calibration } : g.calibration,
    }));

  const savedViews = params.annotset.savedViews?.length
    ? params.annotset.savedViews.map((v) => cloneSavedView(v))
    : undefined;

  return {
    version: 1,
    sourceDrawingId: params.drawingId,
    sourceAnnotsetId: params.annotset.id,
    name: params.annotset.name,
    dimensions,
    pointGroups,
    pageGrids: clonePageGrids(params.annotset.pageGrids),
    ...(savedViews ? { savedViews } : {}),
  };
}

/**
 * Materializes a copied annotset payload into a target drawing (same or different project)
 * with fresh unlocked metadata, unique name, fresh IDs, and clamped pages.
 */
export function materializePastedAnnotset(params: {
  payload: AnnotsetClipboardPayload;
  targetDrawingId: string;
  targetDrawingPageCount?: number;
  targetAnnotsets: readonly Annotset[];
  idFactory?: (prefix: string) => string;
  timestamp?: string;
}): {
  annotset: Annotset;
  clonedDimensions: Dimension[];
  clonedPointGroups: PointGroup[];
} {
  const nextId = params.idFactory ?? makeFreshId;
  const uniqueName = resolveUniqueAnnotsetName(
    params.targetAnnotsets,
    params.payload.name,
  );
  const baseAnnotset = createAnnotset(
    uniqueName,
    nextId("rev"),
    params.timestamp,
  );
  const pageGrids = clonePageGrids(
    params.payload.pageGrids,
    params.targetDrawingPageCount,
  );
  const savedViews = params.payload.savedViews?.length
    ? params.payload.savedViews.map((v) =>
        cloneSavedView(
          v,
          nextId("view"),
          params.timestamp ?? baseAnnotset.createdAt,
        ),
      )
    : undefined;
  const annotset: Annotset = {
    ...baseAnnotset,
    ...(pageGrids ? { pageGrids } : {}),
    ...(savedViews ? { savedViews } : {}),
  };

  const { clonedDimensions, clonedPointGroups } = duplicateAnnotsetData({
    drawingId: params.payload.sourceDrawingId,
    targetDrawingId: params.targetDrawingId,
    targetDrawingPageCount: params.targetDrawingPageCount,
    sourceAnnotsetId: params.payload.sourceAnnotsetId,
    targetAnnotsetId: annotset.id,
    dimensions: params.payload.dimensions,
    pointGroups: params.payload.pointGroups,
    idFactory: nextId,
  });

  return {
    annotset,
    clonedDimensions,
    clonedPointGroups,
  };
}
