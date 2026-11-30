import type { DrawingEntry } from "../types/project";

export interface AutoEditDrawingVersionRequest {
  drawingId: string;
  token: number;
}

export interface AutoEditDrawingVersionResolution {
  drawingId: string;
  draftVersion: string;
  handledToken: number;
}

/**
 * Resolves whether DrawingListSidebar should auto-enter inline version edit mode.
 * Only an explicit, unhandled upload request for a drawing present in the active
 * part while the sidebar is visible should activate rename mode.
 */
export function resolveAutoEditDrawingVersion(
  request: AutoEditDrawingVersionRequest | null | undefined,
  lastHandledToken: number | null,
  drawings: readonly DrawingEntry[],
  isSidebarVisible: boolean,
): AutoEditDrawingVersionResolution | null {
  if (!request || !isSidebarVisible) return null;
  if (lastHandledToken !== null && request.token === lastHandledToken) {
    return null;
  }
  const target = drawings.find((d) => d.id === request.drawingId);
  if (!target) return null;
  return {
    drawingId: target.id,
    draftVersion: target.version ?? "",
    handledToken: request.token,
  };
}
