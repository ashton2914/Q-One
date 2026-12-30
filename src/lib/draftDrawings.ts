import type {
  DraftWorkspace,
  DrawingEntry,
  Model3dAttachment,
  Model3dSavedView,
} from "../types/project";

/**
 * Returns true if the drawing is explicitly marked as `"draft"`.
 * Missing or `"official"` status is treated as an official drawing.
 */
export function isDraftDrawing(
  drawing: Pick<DrawingEntry, "status"> | null | undefined,
): boolean {
  return drawing?.status === "draft";
}

/**
 * Returns true when 2D PDF and 3D CAD assets on `drawing` may be attached,
 * replaced, or removed (only allowed while the drawing is `"draft"`).
 */
export function canModifyDrawing2d3d(
  drawing: Pick<DrawingEntry, "status"> | null | undefined,
): boolean {
  return isDraftDrawing(drawing);
}

/**
 * Returns true when a drawing's version label may be edited.
 * Once promoted to official, versions are permanently locked.
 */
export function canEditDrawingVersion(
  drawing: Pick<DrawingEntry, "status"> | null | undefined,
): boolean {
  return isDraftDrawing(drawing);
}

/**
 * Validates an inline drawing version update against status immutability and
 * case-insensitive sibling uniqueness within the same Part.
 */
export function validateDrawingVersionUpdate(params: {
  version: string;
  drawingId: string;
  drawingStatus?: DrawingEntry["status"];
  siblingDrawings: readonly Pick<DrawingEntry, "id" | "version">[];
}):
  | { ok: true; normalized: string }
  | { ok: false; reason: "official_locked" | "empty" | "duplicate" } {
  if (!isDraftDrawing({ status: params.drawingStatus })) {
    return { ok: false, reason: "official_locked" };
  }
  return validateOfficialVersion({
    version: params.version,
    drawingId: params.drawingId,
    siblingDrawings: params.siblingDrawings,
  });
}

/**
 * Validates an official drawing version string against sibling drawings of
 * the same Part (non-empty and case-insensitively unique).
 */
export function validateOfficialVersion(params: {
  version: string;
  drawingId: string;
  siblingDrawings: readonly Pick<DrawingEntry, "id" | "version">[];
}): { ok: true; normalized: string } | { ok: false; reason: "empty" | "duplicate" } {
  const normalized = params.version.trim();
  if (!normalized) {
    return { ok: false, reason: "empty" };
  }
  const needle = normalized.toLowerCase();
  const hasDuplicate = params.siblingDrawings.some(
    (d) =>
      d.id !== params.drawingId &&
      (d.version ?? "").trim().toLowerCase() === needle,
  );
  if (hasDuplicate) {
    return { ok: false, reason: "duplicate" };
  }
  return { ok: true, normalized };
}

/**
 * Annotsets are only allowed on official drawings; draft drawings must be
 * promoted to official before annotsets can be created.
 */
export function canCreateAnnotsetOnDrawing(
  drawing: Pick<DrawingEntry, "status"> | null | undefined,
): boolean {
  if (!drawing) return false;
  return !isDraftDrawing(drawing);
}

/**
 * Checks whether a draft drawing satisfies structural preconditions to open
 * the Promote-to-Official modal (must be `"draft"` and have a 2D PDF with at
 * least one page).
 */
export function canOpenPromoteModal(
  drawing: DrawingEntry,
): { ok: true } | { ok: false; reason: string } {
  if (!isDraftDrawing(drawing)) {
    return {
      ok: false,
      reason: "Only draft drawings can be promoted to official.",
    };
  }
  if (!drawing.archivePath?.trim() || !(drawing.pageCount >= 1)) {
    return {
      ok: false,
      reason:
        "A 2D PDF drawing with at least one page is required before promoting a draft to official.",
    };
  }
  return { ok: true };
}

/**
 * Validates whether a draft drawing satisfies all preconditions to be promoted
 * to an official drawing (must currently be `"draft"`, carry a 2D PDF with
 * at least one page, and optionally pass version uniqueness validation).
 */
export function canPromoteDraftToOfficial(
  drawing: DrawingEntry,
  options?: {
    version?: string;
    siblingDrawings?: readonly Pick<DrawingEntry, "id" | "version">[];
  },
): { ok: true } | { ok: false; reason: string } {
  const modalCheck = canOpenPromoteModal(drawing);
  if (!modalCheck.ok) {
    return modalCheck;
  }
  if (
    options?.version !== undefined ||
    options?.siblingDrawings !== undefined
  ) {
    const verCheck = validateOfficialVersion({
      version: options?.version ?? drawing.version ?? "",
      drawingId: drawing.id,
      siblingDrawings: options?.siblingDrawings ?? [],
    });
    if (!verCheck.ok) {
      return {
        ok: false,
        reason:
          verCheck.reason === "empty"
            ? "A valid version number is required before promoting a draft to official."
            : "This version number already exists in the current part.",
      };
    }
  }
  return { ok: true };
}

/**
 * Creates a blank draft drawing with an empty draft workspace and no 2D PDF,
 * 3D model, or annotsets.
 */
export function createBlankDraftDrawing(params: {
  id: string;
  version: string;
  createdBy?: string;
  nowIso: string;
}): DrawingEntry {
  const { id, version, createdBy, nowIso } = params;
  return {
    id,
    version,
    filename: "",
    archivePath: "",
    pageCount: 0,
    status: "draft",
    draftWorkspace: {
      sources: [],
      revisions: [],
      readOnly: false,
    },
    annotsets: [],
    latestAnnotsetId: null,
    model3d: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...(createdBy !== undefined ? { createdBy, updatedBy: createdBy } : {}),
  };
}

export function cloneSavedView(
  view: Model3dSavedView,
  newId?: string,
  createdAt?: string,
): Model3dSavedView {
  return {
    ...view,
    ...(newId !== undefined ? { id: newId } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    camera: {
      ...view.camera,
      position: [...view.camera.position],
      target: [...view.camera.target],
      up: [...view.camera.up],
    },
    ...(view.hiddenNodeIds ? { hiddenNodeIds: [...view.hiddenNodeIds] } : {}),
    ...(view.partTransforms
      ? {
          partTransforms: Object.fromEntries(
            Object.entries(view.partTransforms).map(([k, t]) => [
              k,
              {
                position: [...t.position],
                quaternion: [...t.quaternion],
              },
            ]),
          ),
        }
      : {}),
    ...(view.sectionPlane !== undefined
      ? {
          sectionPlane: view.sectionPlane
            ? {
                ...view.sectionPlane,
                normal: [...view.sectionPlane.normal],
              }
            : null,
        }
      : {}),
  };
}

/**
 * Deep-clones a Model View into an Annotset's `savedViews` list with a fresh ID
 * and deduplicated name if needed.
 */
export function addModelViewToAnnotset(
  existingViews: readonly Model3dSavedView[],
  sourceView: Model3dSavedView,
  newId: string,
  nowIso: string,
): Model3dSavedView[] {
  const existingNames = new Set(
    existingViews.map((v) => v.name.trim().toLowerCase()),
  );
  const baseName = sourceView.name.trim() || "View";
  let uniqueName = baseName;
  let suffix = 2;
  while (existingNames.has(uniqueName.toLowerCase())) {
    uniqueName = `${baseName} (${suffix})`;
    suffix += 1;
  }
  const cloned = cloneSavedView(sourceView, newId, nowIso);
  return [...existingViews, { ...cloned, name: uniqueName }];
}

function cloneModel3dForDrawing(
  model3d: Model3dAttachment | null | undefined,
  newDrawingId: string,
): Model3dAttachment | null {
  if (!model3d) return null;
  const lastSlash = model3d.archivePath.lastIndexOf("/");
  const lastDot = model3d.archivePath.lastIndexOf(".");
  const extFromPath =
    lastDot > lastSlash ? model3d.archivePath.slice(lastDot + 1) : "";
  const ext = extFromPath || model3d.format;
  const archivePath = model3d.archivePath.trim()
    ? ext
      ? `models/${newDrawingId}.${ext}`
      : `models/${newDrawingId}`
    : "";
  const qmeshArchivePath = model3d.qmeshArchivePath?.trim()
    ? `models/${newDrawingId}.qmesh`
    : model3d.qmeshArchivePath;

  return {
    ...model3d,
    archivePath,
    ...(qmeshArchivePath !== undefined ? { qmeshArchivePath } : {}),
    ...(model3d.savedViews
      ? { savedViews: model3d.savedViews.map((v) => cloneSavedView(v)) }
      : {}),
  };
}

function cloneDraftWorkspaceForDraft(
  ws: DraftWorkspace | null | undefined,
  newDrawingId: string,
): DraftWorkspace {
  if (!ws) {
    return {
      sources: [],
      revisions: [],
      readOnly: false,
    };
  }
  return {
    ...(ws.adapterId !== undefined ? { adapterId: ws.adapterId } : {}),
    ...(ws.entryPath !== undefined ? { entryPath: ws.entryPath } : {}),
    sources: ws.sources.map((src) => ({
      ...src,
      archivePath: `drafts/${newDrawingId}/${src.path.replace(/^\/+/, "")}`,
    })),
    ...(ws.buildMetadata ? { buildMetadata: { ...ws.buildMetadata } } : {}),
    revisions: ws.revisions.map((rev) => ({ ...rev })),
    readOnly: false,
  };
}

/**
 * Clones an existing drawing into a new editable draft drawing, copying its
 * 2D PDF metadata, 3D model attachment, and parametric draft sources while
 * stripping all annotsets and remapping archive paths under `newId`.
 */
export function cloneOfficialToDraft(params: {
  source: DrawingEntry;
  newId: string;
  version: string;
  createdBy?: string;
  nowIso: string;
}): DrawingEntry {
  const { source, newId, version, createdBy, nowIso } = params;
  const archivePath = source.archivePath.trim()
    ? `drawings/${newId}.${source.archivePath.trim().toLowerCase().endsWith(".dxf") ? "dxf" : "pdf"}`
    : "";

  return {
    id: newId,
    version,
    filename: source.filename,
    archivePath,
    pageCount: source.pageCount,
    status: "draft",
    draftWorkspace: cloneDraftWorkspaceForDraft(source.draftWorkspace, newId),
    annotsets: [],
    latestAnnotsetId: null,
    model3d: cloneModel3dForDrawing(source.model3d, newId),
    createdAt: nowIso,
    updatedAt: nowIso,
    ...(createdBy !== undefined ? { createdBy, updatedBy: createdBy } : {}),
  };
}

/**
 * Promotes a valid draft drawing to `"official"`, validates and applies the
 * official version, freezes its draft workspace as read-only, and leaves
 * `annotsets` empty so users can manually create or paste annotsets.
 */
export function promoteDraftToOfficial(params: {
  drawing: DrawingEntry;
  version?: string;
  siblingDrawings?: readonly Pick<DrawingEntry, "id" | "version">[];
  nowIso: string;
  updatedBy?: string;
}): DrawingEntry {
  const { drawing, version, siblingDrawings, nowIso, updatedBy } = params;
  const effectiveVersion = version ?? drawing.version ?? "";
  const check = canPromoteDraftToOfficial(drawing, {
    version: effectiveVersion,
    siblingDrawings: siblingDrawings ?? [],
  });
  if (!check.ok) {
    throw new Error(check.reason);
  }

  const prevWs = drawing.draftWorkspace;
  const frozenWorkspace: DraftWorkspace = prevWs
    ? {
        ...prevWs,
        sources: prevWs.sources.map((src) => ({ ...src })),
        ...(prevWs.buildMetadata
          ? { buildMetadata: { ...prevWs.buildMetadata } }
          : {}),
        revisions: prevWs.revisions.map((rev) => ({ ...rev })),
        readOnly: true,
      }
    : {
        sources: [],
        revisions: [],
        readOnly: true,
      };

  return {
    ...drawing,
    version: effectiveVersion.trim(),
    status: "official",
    draftWorkspace: frozenWorkspace,
    annotsets: [],
    latestAnnotsetId: null,
    updatedAt: nowIso,
    ...(updatedBy !== undefined ? { updatedBy } : {}),
  };
}

export interface DraftSidebarState {
  isDraft: boolean;
  showDraftBadge: boolean;
  canCreateAnnotset: boolean;
  annotsetDisabledReason: "draft" | "no_2d" | "permission" | null;
}

/**
 * Computes Draft badge visibility and annotset creation eligibility for a
 * drawing item in `DrawingListSidebar`.
 */
export function getDraftSidebarState(
  drawing: Pick<DrawingEntry, "status" | "archivePath"> | null | undefined,
  canManageAnnotsets: boolean,
): DraftSidebarState {
  const isDraft = isDraftDrawing(drawing);
  if (isDraft) {
    return {
      isDraft: true,
      showDraftBadge: true,
      canCreateAnnotset: false,
      annotsetDisabledReason: "draft",
    };
  }
  if (!canManageAnnotsets) {
    return {
      isDraft: false,
      showDraftBadge: false,
      canCreateAnnotset: false,
      annotsetDisabledReason: "permission",
    };
  }
  if (!drawing?.archivePath?.trim()) {
    return {
      isDraft: false,
      showDraftBadge: false,
      canCreateAnnotset: false,
      annotsetDisabledReason: "no_2d",
    };
  }
  return {
    isDraft: false,
    showDraftBadge: false,
    canCreateAnnotset: true,
    annotsetDisabledReason: null,
  };
}

/**
 * Computes whether the `MenuBar` breadcrumb should show the `DRAFT` badge.
 */
export function getBreadcrumbDraftState(
  drawing: Pick<DrawingEntry, "status"> | null | undefined,
): { showDraftBadge: boolean } {
  return { showDraftBadge: isDraftDrawing(drawing) };
}

/**
 * Clamps a 1-indexed page number within the updated drawing's page count.
 */
export function clampPageForUpdatedDrawing(
  currentPage: number,
  pageCount: number,
): number {
  if (!(pageCount >= 1)) return 1;
  if (!Number.isFinite(currentPage) || currentPage < 1) return 1;
  return Math.min(Math.floor(currentPage), Math.floor(pageCount));
}

/**
 * Applies an incoming `mcp://draft-updated` `DrawingEntry` to an existing
 * drawings array (updating in-place by `id` or appending if newly created).
 */
export function applyDraftUpdatedToDrawingList(
  drawings: DrawingEntry[],
  updatedDrawing: DrawingEntry,
): DrawingEntry[] {
  const idx = drawings.findIndex((d) => d.id === updatedDrawing.id);
  if (idx === -1) {
    return [...drawings, updatedDrawing];
  }
  const next = [...drawings];
  next[idx] = updatedDrawing;
  return next;
}

export interface RemoteCloneBlobTransfer {
  kind: "pdf" | "model3d" | "qmesh" | "draftSource";
  sourcePath: string;
  targetPath: string;
}

/**
 * Lists all archive blob paths (`pdf`, `model3d`, `qmesh`, `draftSource`) that
 * must be copied on the remote server when cloning `source` into `cloned`.
 */
export function collectRemoteCloneBlobTransfers(
  source: DrawingEntry,
  cloned: DrawingEntry,
): RemoteCloneBlobTransfer[] {
  const transfers: RemoteCloneBlobTransfer[] = [];
  if (source.archivePath?.trim() && cloned.archivePath?.trim()) {
    transfers.push({
      kind: "pdf",
      sourcePath: source.archivePath,
      targetPath: cloned.archivePath,
    });
  }
  if (
    source.model3d?.archivePath?.trim() &&
    cloned.model3d?.archivePath?.trim()
  ) {
    transfers.push({
      kind: "model3d",
      sourcePath: source.model3d.archivePath,
      targetPath: cloned.model3d.archivePath,
    });
  }
  if (
    source.model3d?.qmeshArchivePath?.trim() &&
    cloned.model3d?.qmeshArchivePath?.trim()
  ) {
    transfers.push({
      kind: "qmesh",
      sourcePath: source.model3d.qmeshArchivePath,
      targetPath: cloned.model3d.qmeshArchivePath,
    });
  }
  const srcFiles = source.draftWorkspace?.sources ?? [];
  const dstFiles = cloned.draftWorkspace?.sources ?? [];
  for (let i = 0; i < Math.min(srcFiles.length, dstFiles.length); i += 1) {
    if (srcFiles[i].archivePath?.trim() && dstFiles[i].archivePath?.trim()) {
      transfers.push({
        kind: "draftSource",
        sourcePath: srcFiles[i].archivePath,
        targetPath: dstFiles[i].archivePath,
      });
    }
  }
  return transfers;
}
