import type {
  DrawingEntry,
  Part,
  ProjectWorkspaceState,
} from "../types/project";
import { resolveLatestDrawingId } from "./partTree";

/**
 * Builds a stable per-machine storage key for a project's local UI/workspace state,
 * isolating local `.qone` projects from remote Q-One Server projects.
 */
export function buildWorkspaceStateKey(params: {
  projectId: string;
  remoteServerFingerprint?: string | null;
}): string {
  const pid = params.projectId.trim();
  const fp = params.remoteServerFingerprint?.trim();
  if (fp) {
    return `remote:${fp}:${pid}`;
  }
  return `local:${pid}`;
}

/**
 * Resolves a mutually consistent active part, selected part, and active drawing
 * from persisted workspace state while handling legacy `.qone` fallback and invalid IDs.
 */
export function resolveRestoredPartAndDrawing(params: {
  parts: Part[];
  drawings: DrawingEntry[];
  workspaceState?: ProjectWorkspaceState | null;
  fallbackDrawingId?: string | null;
}): {
  activePartId: string | null;
  selectedPartId: string | null;
  activeDrawingId: string | null;
} {
  const { parts, drawings, workspaceState, fallbackDrawingId } = params;
  const validPartIds = new Set(parts.map((p) => p.id));
  const validDrawingIds = new Set(drawings.map((d) => d.id));

  const findOwnerPartId = (drawingId: string | null | undefined): string | null => {
    if (!drawingId || !validDrawingIds.has(drawingId)) return null;
    return parts.find((p) => p.drawingIds.includes(drawingId))?.id ?? null;
  };

  let activePartId: string | null = null;
  if (workspaceState?.activePartId && validPartIds.has(workspaceState.activePartId)) {
    activePartId = workspaceState.activePartId;
  } else {
    activePartId =
      findOwnerPartId(workspaceState?.activeDrawingId) ??
      findOwnerPartId(fallbackDrawingId) ??
      parts[0]?.id ??
      null;
  }

  const selectedPartId =
    workspaceState?.selectedPartId && validPartIds.has(workspaceState.selectedPartId)
      ? workspaceState.selectedPartId
      : activePartId;

  const activePart = activePartId ? parts.find((p) => p.id === activePartId) ?? null : null;
  let activeDrawingId: string | null = null;
  if (activePart) {
    if (activePart.drawingIds.length === 0) {
      activeDrawingId = null;
    } else if (
      workspaceState?.activeDrawingId &&
      activePart.drawingIds.includes(workspaceState.activeDrawingId) &&
      validDrawingIds.has(workspaceState.activeDrawingId)
    ) {
      activeDrawingId = workspaceState.activeDrawingId;
    } else {
      const latestId = resolveLatestDrawingId(activePart);
      if (latestId && validDrawingIds.has(latestId)) {
        activeDrawingId = latestId;
      } else {
        activeDrawingId =
          activePart.drawingIds.find((id) => validDrawingIds.has(id)) ?? null;
      }
    }
  } else if (workspaceState?.activeDrawingId && validDrawingIds.has(workspaceState.activeDrawingId)) {
    activeDrawingId = workspaceState.activeDrawingId;
  } else if (fallbackDrawingId && validDrawingIds.has(fallbackDrawingId)) {
    activeDrawingId = fallbackDrawingId;
  } else {
    activeDrawingId = drawings[0]?.id ?? null;
  }

  return { activePartId, selectedPartId, activeDrawingId };
}
