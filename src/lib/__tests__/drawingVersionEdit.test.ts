import { describe, expect, it } from "vitest";
import type { DrawingEntry } from "../../types/project";
import {
  resolveAutoEditDrawingVersion,
  type AutoEditDrawingVersionRequest,
} from "../drawingVersionEdit";

function makeDrawing(id: string, version = ""): DrawingEntry {
  return {
    id,
    version,
    filename: `${id}.pdf`,
    archivePath: `drawings/${id}.pdf`,
    pageCount: 1,
  };
}

describe("resolveAutoEditDrawingVersion", () => {
  it("returns null when there is no explicit upload request (e.g. project reopen or part switch)", () => {
    const drawings = [makeDrawing("drw-1", "A"), makeDrawing("drw-2", "B")];
    expect(
      resolveAutoEditDrawingVersion(null, null, drawings, true),
    ).toBeNull();
  });

  it("returns edit target when an explicit upload request matches a drawing in a visible sidebar", () => {
    const drawings = [makeDrawing("drw-1", "A"), makeDrawing("drw-2", "")];
    const request: AutoEditDrawingVersionRequest = {
      drawingId: "drw-2",
      token: 1,
    };
    expect(
      resolveAutoEditDrawingVersion(request, null, drawings, true),
    ).toEqual({
      drawingId: "drw-2",
      draftVersion: "",
      handledToken: 1,
    });
  });

  it("preserves existing version text as draftVersion if present", () => {
    const drawings = [makeDrawing("drw-1", "Rev A")];
    const request: AutoEditDrawingVersionRequest = {
      drawingId: "drw-1",
      token: 2,
    };
    expect(
      resolveAutoEditDrawingVersion(request, 1, drawings, true),
    ).toEqual({
      drawingId: "drw-1",
      draftVersion: "Rev A",
      handledToken: 2,
    });
  });

  it("does not re-trigger for an already handled request token", () => {
    const drawings = [makeDrawing("drw-1", "")];
    const request: AutoEditDrawingVersionRequest = {
      drawingId: "drw-1",
      token: 3,
    };
    expect(
      resolveAutoEditDrawingVersion(request, 3, drawings, true),
    ).toBeNull();
  });

  it("does not trigger when the sidebar is hidden (avoids stuck unfocused input)", () => {
    const drawings = [makeDrawing("drw-1", "")];
    const request: AutoEditDrawingVersionRequest = {
      drawingId: "drw-1",
      token: 4,
    };
    expect(
      resolveAutoEditDrawingVersion(request, null, drawings, false),
    ).toBeNull();
  });

  it("returns null when the requested drawing is not in the active part drawings", () => {
    const drawings = [makeDrawing("drw-1", "A")];
    const request: AutoEditDrawingVersionRequest = {
      drawingId: "drw-other",
      token: 5,
    };
    expect(
      resolveAutoEditDrawingVersion(request, null, drawings, true),
    ).toBeNull();
  });
});
