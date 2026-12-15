import { describe, expect, it } from "vitest";
import type { DrawingEntry, Part } from "../../types/project";
import {
  buildWorkspaceStateKey,
  resolveRestoredPartAndDrawing,
} from "../workspaceStateKey";

function makePart(id: string, drawingIds: string[], latestDrawingId?: string | null): Part {
  return {
    id,
    name: id,
    partNumber: "",
    revision: "",
    notes: "",
    parentId: null,
    drawingIds,
    latestDrawingId: latestDrawingId ?? null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

function makeDrawing(id: string): DrawingEntry {
  return {
    id,
    filename: `${id}.pdf`,
    archivePath: `drawings/${id}.pdf`,
    pageCount: 1,
    createdAt: "2026-01-01T00:00:00Z",
  };
}

describe("buildWorkspaceStateKey", () => {
  it("isolates local projects from remote server projects", () => {
    expect(buildWorkspaceStateKey({ projectId: "proj-1" })).toBe("local:proj-1");
    expect(
      buildWorkspaceStateKey({
        projectId: "proj-1",
        remoteServerFingerprint: "SHA256:abc",
      }),
    ).toBe("remote:SHA256:abc:proj-1");
  });
});

describe("resolveRestoredPartAndDrawing", () => {
  it("keeps restored drawing consistent with activePartId when saved drawing belongs to another part", () => {
    const parts = [
      makePart("c-cover", ["drw-c1"]),
      makePart("device", ["drw-d1", "drw-d2"], "drw-d2"),
    ];
    const drawings = [makeDrawing("drw-c1"), makeDrawing("drw-d1"), makeDrawing("drw-d2")];

    expect(
      resolveRestoredPartAndDrawing({
        parts,
        drawings,
        workspaceState: {
          activePartId: "device",
          activeDrawingId: "drw-c1",
        },
      }),
    ).toEqual({
      activePartId: "device",
      selectedPartId: "device",
      activeDrawingId: "drw-d2",
    });
  });

  it("returns activeDrawingId: null when activePart has 0 drawings", () => {
    const parts = [makePart("empty-part", []), makePart("c-cover", ["drw-c1"])];
    const drawings = [makeDrawing("drw-c1")];

    expect(
      resolveRestoredPartAndDrawing({
        parts,
        drawings,
        workspaceState: {
          activePartId: "empty-part",
          activeDrawingId: "drw-c1",
        },
      }),
    ).toEqual({
      activePartId: "empty-part",
      selectedPartId: "empty-part",
      activeDrawingId: null,
    });
  });

  it("infers owner part for legacy .qone state with activeDrawingId and no activePartId", () => {
    const parts = [makePart("device", ["drw-d1"]), makePart("c-cover", ["drw-c1"])];
    const drawings = [makeDrawing("drw-d1"), makeDrawing("drw-c1")];

    expect(
      resolveRestoredPartAndDrawing({
        parts,
        drawings,
        workspaceState: {
          activeDrawingId: "drw-c1",
        },
      }),
    ).toEqual({
      activePartId: "c-cover",
      selectedPartId: "c-cover",
      activeDrawingId: "drw-c1",
    });
  });

  it("falls back cleanly when saved part and drawing IDs are invalid or deleted", () => {
    const parts = [
      makePart("device", ["drw-d1", "drw-d2"], "drw-d2"),
      makePart("c-cover", ["drw-c1"]),
    ];
    const drawings = [makeDrawing("drw-d1"), makeDrawing("drw-d2"), makeDrawing("drw-c1")];

    expect(
      resolveRestoredPartAndDrawing({
        parts,
        drawings,
        workspaceState: {
          activePartId: "deleted-part",
          selectedPartId: "deleted-part",
          activeDrawingId: "deleted-drw",
        },
      }),
    ).toEqual({
      activePartId: "device",
      selectedPartId: "device",
      activeDrawingId: "drw-d2",
    });
  });
});
