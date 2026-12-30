import { describe, expect, it } from "vitest";
import type { Annotset, Dimension, DrawingEntry, PointGroup, ProjectData } from "../../types/project";
import {
  buildAnnotsetClipboardPayload,
  duplicateAnnotsetData,
  ensureDrawingAnnotsets,
  findAnnotsetReferences,
  formatAnnotsetReferenceList,
  formatAnnotsetTimestamp,
  hasAnnotsetNameCollision,
  isAnnotsetClipboardPayload,
  isAnnotsetLocked,
  lockAnnotset,
  materializePastedAnnotset,
  nextAnnotsetName,
  renameAnnotset,
  resolveAnnotsetName,
  resolveLatestAnnotsetId,
  resolveUniqueAnnotsetName,
  touchAnnotset,
  updateAnnotsetDiscussions,
  updateAnnotsetReviewResults,
} from "../annotsets";
import { normalizeLoadedProject } from "../partTree";

describe("annotsets", () => {
  it("normalizes legacy drawings without annotsets into a default Selected Annotset 1", () => {
    const legacyDrawing: DrawingEntry = {
      id: "drw-1",
      version: "A",
      filename: "part.pdf",
      archivePath: "drawings/drw-1.pdf",
      pageCount: 3,
    };
    const { annotsets, latestAnnotsetId } = ensureDrawingAnnotsets(
      legacyDrawing,
      "2026-11-28T00:00:00Z",
    );
    expect(annotsets).toHaveLength(1);
    expect(annotsets[0].name).toBe("Annotset 1");
    expect(latestAnnotsetId).toBe(annotsets[0].id);
  });

  it("generates unique sequential annotset names and resolves selected annotset id", () => {
    const annotsets = [
      { id: "rev-1", name: "Annotset 1", createdAt: "2026-11-28T00:00:00Z" },
      { id: "rev-2", name: "Annotset 2", createdAt: "2026-11-28T00:01:00Z" },
    ];
    expect(nextAnnotsetName(annotsets)).toBe("Annotset 3");
    expect(hasAnnotsetNameCollision(annotsets, "annotset 1", "rev-2")).toBe(
      true,
    );
    expect(hasAnnotsetNameCollision(annotsets, "Annotset 1", "rev-1")).toBe(
      false,
    );
    expect(hasAnnotsetNameCollision(annotsets, "Annotset 3", "rev-2")).toBe(
      false,
    );
    expect(
      ensureDrawingAnnotsets(
        {
          id: "drw-dup",
          filename: "dup.pdf",
          archivePath: "drawings/drw-dup.pdf",
          pageCount: 1,
          annotsets: [
            { id: "r1", name: "Annotset 1", createdAt: "2026-11-28T00:00:00Z" },
            { id: "r2", name: "annotset 1", createdAt: "2026-11-28T00:01:00Z" },
          ],
        },
        "2026-11-28T00:00:00Z",
      ).annotsets.map((r) => r.name),
    ).toEqual(["Annotset 1", "annotset 1 (2)"]);
    expect(
      resolveLatestAnnotsetId({
        id: "drw-1",
        filename: "part.pdf",
        archivePath: "drawings/drw-1.pdf",
        pageCount: 1,
        annotsets,
        latestAnnotsetId: "rev-1",
      }),
    ).toBe("rev-1");
  });

  it("deep-clones dimensions and point groups with remapped IDs and full isolation", () => {
    const dims: Dimension[] = [
      {
        id: "p1",
        drawingId: "drw-1",
        annotsetId: "rev-1",
        page: 1,
        kind: "point",
        balloonNumber: 1,
        dimensionType: "",
        name: "F1",
        quantity: 1,
        nominal: "",
        upperTol: "",
        lowerTol: "",
        unit: "mm",
        notes: "",
        point: { x: "1.0", y: "2.0", z: "", datums: ["A"] },
        marker: {
          drawingId: "drw-1",
          page: 1,
          x: 0.2,
          y: 0.3,
          width: 0,
          height: 0,
        },
      },
      {
        id: "n1",
        drawingId: "drw-1",
        annotsetId: "rev-1",
        page: 1,
        kind: "note",
        balloonNumber: 2,
        dimensionType: "",
        name: "1-1",
        quantity: 1,
        nominal: "",
        upperTol: "",
        lowerTol: "",
        unit: "mm",
        notes: "Deburr edges",
        marker: null,
      },
      {
        id: "d1",
        drawingId: "drw-1",
        annotsetId: "rev-1",
        page: 1,
        kind: "linear",
        balloonNumber: 3,
        dimensionType: "CTF",
        name: "101",
        quantity: 1,
        nominal: "12.50",
        upperTol: "0.10",
        lowerTol: "0.10",
        unit: "mm",
        notes: "",
        linkedPointIds: ["p1"],
        linkedNoteIds: ["n1"],
        marker: {
          drawingId: "drw-1",
          page: 1,
          x: 0.4,
          y: 0.5,
          width: 0.05,
          height: 0.03,
        },
      },
      {
        id: "other-rev-dim",
        drawingId: "drw-1",
        annotsetId: "rev-other",
        page: 1,
        kind: "linear",
        balloonNumber: 1,
        dimensionType: "",
        name: "999",
        quantity: 1,
        nominal: "1.00",
        upperTol: "",
        lowerTol: "",
        unit: "mm",
        notes: "",
        marker: null,
      },
    ];

    const groups: PointGroup[] = [
      {
        id: "pg-1",
        drawingId: "drw-1",
        annotsetId: "rev-1",
        page: 1,
        name: "F1",
        pointIds: ["p1"],
        collapsed: false,
      },
    ];

    let seq = 1;
    const { clonedDimensions, clonedPointGroups, dimIdMap } =
      duplicateAnnotsetData({
        drawingId: "drw-1",
        sourceAnnotsetId: "rev-1",
        targetAnnotsetId: "rev-2",
        dimensions: dims,
        pointGroups: groups,
        idFactory: (prefix) => `${prefix}-copy-${seq++}`,
      });

    expect(clonedDimensions).toHaveLength(3);
    expect(clonedPointGroups).toHaveLength(1);
    expect(clonedDimensions.every((d) => d.annotsetId === "rev-2")).toBe(
      true,
    );

    const clonedPoint = clonedDimensions.find((d) => d.name === "F1")!;
    const clonedNote = clonedDimensions.find((d) => d.name === "1-1")!;
    const clonedLinear = clonedDimensions.find((d) => d.name === "101")!;

    expect(dimIdMap.get("p1")).toBe(clonedPoint.id);
    expect(dimIdMap.get("n1")).toBe(clonedNote.id);
    expect(dimIdMap.get("d1")).toBe(clonedLinear.id);
    expect(dimIdMap.has("other-rev-dim")).toBe(false);

    expect(clonedPoint.id).not.toBe("p1");
    expect(clonedLinear.linkedPointIds).toEqual([clonedPoint.id]);
    expect(clonedLinear.linkedNoteIds).toEqual([clonedNote.id]);
    expect(clonedPointGroups[0].id).not.toBe("pg-1");
    expect(clonedPointGroups[0].annotsetId).toBe("rev-2");
    expect(clonedPointGroups[0].pointIds).toEqual([clonedPoint.id]);
  });

  it("pastes a review onto a different drawing version with remapped drawingId, page clamping, and unique naming", () => {
    const dims: Dimension[] = [
      {
        id: "p1",
        drawingId: "drw-a",
        annotsetId: "rev-a1",
        page: 5,
        kind: "point",
        balloonNumber: 1,
        dimensionType: "",
        name: "F1",
        quantity: 1,
        nominal: "",
        upperTol: "",
        lowerTol: "",
        unit: "mm",
        notes: "",
        point: { x: "1.0", y: "2.0", z: "", datums: ["A"] },
        marker: {
          drawingId: "drw-a",
          page: 5,
          x: 0.2,
          y: 0.3,
          width: 0,
          height: 0,
        },
      },
    ];
    const groups: PointGroup[] = [
      {
        id: "pg-1",
        drawingId: "drw-a",
        annotsetId: "rev-a1",
        page: 5,
        name: "F1",
        pointIds: ["p1"],
        collapsed: false,
      },
    ];

    let seq = 1;
    const { clonedDimensions, clonedPointGroups } =
      duplicateAnnotsetData({
        drawingId: "drw-a",
        targetDrawingId: "drw-b",
        targetDrawingPageCount: 3,
        sourceAnnotsetId: "rev-a1",
        targetAnnotsetId: "rev-b2",
        dimensions: dims,
        pointGroups: groups,
        idFactory: (prefix) => `${prefix}-b-${seq++}`,
      });

    expect(clonedDimensions[0].drawingId).toBe("drw-b");
    expect(clonedDimensions[0].annotsetId).toBe("rev-b2");
    expect(clonedDimensions[0].page).toBe(3);
    expect(clonedDimensions[0].marker?.drawingId).toBe("drw-b");
    expect(clonedDimensions[0].marker?.page).toBe(3);
    expect(clonedPointGroups[0].drawingId).toBe("drw-b");
    expect(clonedPointGroups[0].page).toBe(3);
    expect(clonedPointGroups[0].pointIds).toEqual([clonedDimensions[0].id]);

    expect(
      resolveUniqueAnnotsetName(
        [{ id: "r1", name: "Annotset 1", createdAt: "2026-11-28T00:00:00Z" }],
        "Annotset 1",
      ),
    ).toBe("Annotset 1 (2)");
    expect(
      resolveUniqueAnnotsetName(
        [{ id: "r1", name: "Annotset 1", createdAt: "2026-11-28T00:00:00Z" }],
        "Vendor A",
      ),
    ).toBe("Vendor A");
  });

  it("updates and formats a review's updatedAt timestamp cleanly", () => {
    const drawings: DrawingEntry[] = [
      {
        id: "drw-1",
        filename: "part.pdf",
        archivePath: "drawings/drw-1.pdf",
        pageCount: 1,
        annotsets: [
          {
            id: "rev-1",
            name: "Annotset 1",
            createdAt: "2026-11-28T00:00:00Z",
            updatedAt: "2026-11-28T00:00:00Z",
          },
        ],
        latestAnnotsetId: "rev-1",
      },
    ];
    const touched = touchAnnotset(
      drawings,
      "drw-1",
      "rev-1",
      "2026-11-28T15:30:00Z",
    );
    expect(touched[0].annotsets?.[0].updatedAt).toBe(
      "2026-11-28T15:30:00Z",
    );
    expect(formatAnnotsetTimestamp("2026-11-28T15:30:00Z")).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
    );
    expect(formatAnnotsetTimestamp("invalid")).toBe("");

    const withReview = updateAnnotsetReviewResults(
      touched,
      "drw-1",
      "rev-1",
      () => ({
        "dim-1": {
          dimensionId: "dim-1",
          status: "suspicious",
          diffs: ["Nominal: 10 → 12"],
        },
      }),
    );
    expect(
      withReview[0].annotsets?.[0].reviewResults?.["dim-1"]?.status,
    ).toBe("suspicious");

    const cleared = updateAnnotsetReviewResults(
      withReview,
      "drw-1",
      "rev-1",
      () => ({}),
    );
    expect(cleared[0].annotsets?.[0].reviewResults).toBeUndefined();
  });

  it("locks an annotset immutably and preserves original lockedAt on repeat lock calls", () => {
    const drawings: DrawingEntry[] = [
      {
        id: "drw-1",
        filename: "part.pdf",
        archivePath: "drawings/drw-1.pdf",
        pageCount: 1,
        annotsets: [
          { id: "rev-1", name: "Annotset 1", createdAt: "2026-12-01T00:00:00Z" },
          { id: "rev-2", name: "Annotset 2", createdAt: "2026-12-01T00:05:00Z" },
        ],
      },
    ];
    expect(isAnnotsetLocked(drawings[0], "rev-1")).toBe(false);
    const locked = lockAnnotset(
      drawings,
      "drw-1",
      "rev-1",
      "2026-12-01T01:00:00Z",
    );
    expect(isAnnotsetLocked(locked[0], "rev-1")).toBe(true);
    expect(isAnnotsetLocked(locked[0], "rev-2")).toBe(false);
    expect(locked[0].annotsets?.[0].lockedAt).toBe(
      "2026-12-01T01:00:00Z",
    );
    const relocked = lockAnnotset(
      locked,
      "drw-1",
      "rev-1",
      "2026-12-01T02:00:00Z",
    );
    expect(relocked[0].annotsets?.[0].lockedAt).toBe(
      "2026-12-01T01:00:00Z",
    );
  });

  it("renames locked annotsets while preserving lock state and enforcing per-drawing uniqueness", () => {
    const drawings: DrawingEntry[] = [
      {
        id: "drw-1",
        version: "Rev A",
        filename: "part-a.pdf",
        archivePath: "drawings/drw-1.pdf",
        pageCount: 1,
        annotsets: [
          {
            id: "rev-1",
            name: "Annotset 1",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
            locked: true,
            lockedAt: "2026-12-01T01:00:00Z",
            reviewResults: {
              "dim-1": { dimensionId: "dim-1", status: "verified", diffs: [] },
            },
          },
          {
            id: "rev-2",
            name: "FAI Baseline",
            createdAt: "2026-12-01T00:05:00Z",
            updatedAt: "2026-12-01T00:05:00Z",
          },
        ],
      },
      {
        id: "drw-2",
        version: "Rev B",
        filename: "part-b.pdf",
        archivePath: "drawings/drw-2.pdf",
        pageCount: 1,
        annotsets: [
          {
            id: "rev-3",
            name: "PPAP Frozen",
            createdAt: "2026-12-01T00:10:00Z",
            locked: true,
            lockedAt: "2026-12-01T01:10:00Z",
          },
        ],
      },
    ];

    // Rejects case-insensitive duplicate within the same drawing version
    const collision = renameAnnotset(
      drawings,
      "drw-1",
      "rev-1",
      "  fai baseline ",
      "2026-12-01T02:00:00Z",
    );
    expect(collision).toEqual({ status: "collision", name: "fai baseline" });

    // Rejects blank names
    expect(renameAnnotset(drawings, "drw-1", "rev-1", "   ")).toEqual({
      status: "empty",
    });

    // No-op when trimmed name is unchanged
    expect(
      renameAnnotset(drawings, "drw-1", "rev-1", " Annotset 1 "),
    ).toEqual({ status: "unchanged" });

    // Allows renaming a locked annotset to a name that only exists on a different drawing version
    const renamed = renameAnnotset(
      drawings,
      "drw-1",
      "rev-1",
      "  PPAP Frozen  ",
      "2026-12-01T02:00:00Z",
    );
    expect(renamed.status).toBe("renamed");
    if (renamed.status === "renamed") {
      expect(renamed.name).toBe("PPAP Frozen");
      const updatedRev = renamed.drawings[0].annotsets?.[0];
      expect(updatedRev?.name).toBe("PPAP Frozen");
      expect(updatedRev?.locked).toBe(true);
      expect(updatedRev?.lockedAt).toBe("2026-12-01T01:00:00Z");
      expect(updatedRev?.updatedAt).toBe("2026-12-01T02:00:00Z");
      expect(updatedRev?.reviewResults?.["dim-1"]?.status).toBe("verified");
      expect(
        resolveAnnotsetName(renamed.drawings, "drw-1", "rev-1"),
      ).toBe("PPAP Frozen");
    }

    // Allows case-only rename of the same annotset without self-collision
    const caseChange = renameAnnotset(
      drawings,
      "drw-1",
      "rev-1",
      "ANNOTSET 1",
      "2026-12-01T02:05:00Z",
    );
    expect(caseChange.status).toBe("renamed");
    if (caseChange.status === "renamed") {
      expect(
        resolveAnnotsetName(caseChange.drawings, "drw-1", "rev-1"),
      ).toBe("ANNOTSET 1");
    }

    // Missing drawing or annotset resolves cleanly
    expect(resolveAnnotsetName(drawings, "drw-1", "missing")).toBeNull();
    expect(resolveAnnotsetName(drawings, "missing", "rev-1")).toBeNull();
  });

  it("migrates legacy annotationRevision keys in normalizeLoadedProject without overwriting names", () => {
    const legacyProject = {
      schemaVersion: 1,
      projectId: "proj-legacy",
      name: "Legacy",
      createdAt: "2026-11-28T00:00:00Z",
      updatedAt: "2026-11-28T00:00:00Z",
      parts: [],
      drawings: [
        {
          id: "drw-1",
          filename: "part.pdf",
          archivePath: "drawings/drw-1.pdf",
          pageCount: 1,
          annotationRevisions: [
            {
              id: "rev-1",
              name: "Review 1",
              createdAt: "2026-11-28T00:00:00Z",
            },
          ],
          latestAnnotationRevisionId: "rev-1",
        },
      ],
      dimensions: [
        {
          id: "dim-1",
          drawingId: "drw-1",
          annotationRevisionId: "rev-1",
          balloonNumber: 1,
          dimensionType: "",
          name: "101",
          quantity: 1,
          nominal: "10",
          upperTol: "0.1",
          lowerTol: "0.1",
          unit: "mm",
          notes: "",
          marker: null,
        },
      ],
      pointGroups: [
        {
          id: "pg-1",
          drawingId: "drw-1",
          annotationRevisionId: "rev-1",
          page: 1,
          name: "P",
          pointIds: [],
        },
      ],
      measurements: [
        {
          id: "m-1",
          partId: "p-1",
          drawingId: "drw-1",
          annotationRevisionId: "rev-1",
          type: "fai",
          name: "FAI-1",
          createdAt: "2026-11-28T00:00:00Z",
          attributeColumns: [],
          rows: [],
        },
      ],
      workspaceState: {
        activeAnnotationRevisionId: "rev-1",
        drawingReviewMode: "annotation",
      },
    } as unknown as ProjectData;

    const normalized = normalizeLoadedProject(legacyProject);
    expect(normalized.drawings[0].annotsets).toHaveLength(1);
    expect(normalized.drawings[0].annotsets?.[0].name).toBe("Review 1");
    expect(normalized.drawings[0].latestAnnotsetId).toBe("rev-1");
    expect(normalized.dimensions[0].annotsetId).toBe("rev-1");
    expect(normalized.pointGroups?.[0].annotsetId).toBe("rev-1");
    expect(normalized.measurements?.[0].annotsetId).toBe("rev-1");
    expect(normalized.workspaceState?.activeAnnotsetId).toBe("rev-1");
    expect(normalized.workspaceState?.drawingAnnotsetMode).toBe("annotation");
    // Legacy keys are stripped
    expect("annotationRevisions" in normalized.drawings[0]).toBe(false);
    expect("annotationRevisionId" in normalized.dimensions[0]).toBe(false);
    expect(
      "activeAnnotationRevisionId" in (normalized.workspaceState ?? {}),
    ).toBe(false);
  });

  it("finds metrology and measurement references for an annotset and formats them", () => {
    const project = {
      metrologyDesigns: [
        {
          id: "md-1",
          partId: "p-1",
          drawingId: "drw-1",
          annotsetId: "rev-1",
          name: "CMM Plan A",
          createdAt: "2026-12-01T00:00:00Z",
          entries: {},
        },
        {
          id: "md-2",
          partId: "p-1",
          drawingId: "drw-1",
          annotsetId: "rev-2",
          name: "Other Plan",
          createdAt: "2026-12-01T00:00:00Z",
          entries: {},
        },
      ],
      measurements: [
        {
          id: "m-1",
          partId: "p-1",
          drawingId: "drw-1",
          annotsetId: "rev-1",
          type: "fai" as const,
          name: "FAI Lot 1",
          createdAt: "2026-12-01T00:00:00Z",
          attributeColumns: [],
          rows: [],
        },
        {
          id: "m-2",
          partId: "p-1",
          drawingId: "drw-1",
          annotsetId: "rev-1",
          type: "cpk" as const,
          name: "CPK Run 2",
          createdAt: "2026-12-01T00:00:00Z",
          attributeColumns: [],
          rows: [],
        },
      ],
    };

    expect(findAnnotsetReferences(project, "drw-1", "rev-none")).toEqual([]);
    const refs = findAnnotsetReferences(project, "drw-1", "rev-1");
    expect(refs).toHaveLength(3);
    expect(refs.map((r) => `${r.kind}:${r.name}`)).toEqual([
      "metrology:CMM Plan A",
      "measurement:FAI Lot 1",
      "measurement:CPK Run 2",
    ]);
    expect(
      formatAnnotsetReferenceList(
        refs,
        { metrology: "Metrology", measurement: "Measurement" },
        2,
      ),
    ).toBe("Metrology: CMM Plan A, Measurement: FAI Lot 1 (+1)");
  });

  it("builds a self-contained clipboard payload and materializes it into another project", () => {
    const sourceAnnotset: Annotset = {
      id: "rev-src",
      name: "Baseline",
      createdAt: "2026-12-01T00:00:00Z",
      locked: true,
      lockedAt: "2026-12-01T01:00:00Z",
      pageGrids: [
        { page: 1, xLines: [0.2, 0.8], yLines: [0.3, 0.7] },
        { page: 4, xLines: [0.1, 0.9], yLines: [0.2, 0.8] },
      ],
      savedViews: [
        {
          id: "view-src-1",
          name: "Iso Front",
          createdAt: "2026-12-01T00:00:00Z",
          camera: {
            position: [1, 2, 3],
            target: [0, 0, 0],
            up: [0, 1, 0],
          },
          hiddenNodeIds: ["n1"],
        },
      ],
    };
    const dims: Dimension[] = [
      {
        id: "dim-p1",
        drawingId: "drw-src",
        annotsetId: "rev-src",
        page: 3,
        kind: "point",
        balloonNumber: 1,
        dimensionType: "Point",
        name: "PT-1",
        quantity: 1,
        nominal: "",
        upperTol: "",
        lowerTol: "",
        unit: "mm",
        notes: "",
        marker: { drawingId: "drw-src", page: 3, x: 0.2, y: 0.3, width: 0.05, height: 0.05 },
      },
      {
        id: "dim-lin",
        drawingId: "drw-src",
        annotsetId: "rev-src",
        page: 1,
        kind: "linear",
        balloonNumber: 2,
        dimensionType: "Linear",
        name: "Length",
        quantity: 1,
        nominal: "10",
        upperTol: "0.1",
        lowerTol: "-0.1",
        unit: "mm",
        notes: "",
        linkedPointIds: ["dim-p1"],
        marker: { drawingId: "drw-src", page: 1, x: 0.4, y: 0.5, width: 0.1, height: 0.1 },
      },
      {
        id: "dim-other",
        drawingId: "drw-src",
        annotsetId: "rev-other",
        page: 1,
        kind: "linear",
        balloonNumber: 1,
        dimensionType: "Linear",
        name: "Ignored",
        quantity: 1,
        nominal: "5",
        upperTol: "0.1",
        lowerTol: "-0.1",
        unit: "mm",
        notes: "",
        marker: null,
      },
    ];
    const groups: PointGroup[] = [
      {
        id: "pg-1",
        drawingId: "drw-src",
        annotsetId: "rev-src",
        page: 3,
        name: "Group A",
        pointIds: ["dim-p1"],
      },
    ];

    const payload = buildAnnotsetClipboardPayload({
      drawingId: "drw-src",
      annotset: sourceAnnotset,
      dimensions: dims,
      pointGroups: groups,
    });

    expect(isAnnotsetClipboardPayload(payload)).toBe(true);
    expect(payload.dimensions).toHaveLength(2);
    expect(payload.pointGroups).toHaveLength(1);

    let seq = 0;
    const materialized = materializePastedAnnotset({
      payload,
      targetDrawingId: "drw-dest",
      targetDrawingPageCount: 2,
      targetAnnotsets: [
        { id: "rev-dest-1", name: "Baseline", createdAt: "2026-12-02T00:00:00Z" },
      ],
      idFactory: (prefix) => `${prefix}-${++seq}`,
      timestamp: "2026-12-03T00:00:00Z",
    });

    expect(materialized.annotset.name).toBe("Baseline (2)");
    expect(materialized.annotset.locked).toBeUndefined();
    expect(materialized.annotset.pageGrids).toHaveLength(1);
    expect(materialized.annotset.pageGrids?.[0].page).toBe(1);
    expect(materialized.annotset.savedViews).toHaveLength(1);
    expect(materialized.annotset.savedViews?.[0].id).not.toBe("view-src-1");
    expect(materialized.annotset.savedViews?.[0].name).toBe("Iso Front");
    expect(materialized.annotset.savedViews?.[0].hiddenNodeIds).toEqual(["n1"]);
    expect(materialized.clonedDimensions).toHaveLength(2);
    expect(materialized.clonedDimensions[0].drawingId).toBe("drw-dest");
    expect(materialized.clonedDimensions[0].annotsetId).toBe(materialized.annotset.id);
    expect(materialized.clonedDimensions[0].page).toBe(2);
    expect(materialized.clonedDimensions[1].linkedPointIds).toEqual([
      materialized.clonedDimensions[0].id,
    ]);
    expect(materialized.clonedPointGroups[0].drawingId).toBe("drw-dest");
    expect(materialized.clonedPointGroups[0].page).toBe(2);
    expect(materialized.clonedPointGroups[0].pointIds).toEqual([
      materialized.clonedDimensions[0].id,
    ]);
  });

  it("does not mutate discussions or updatedAt on locked annotsets", () => {
    const existingThread = {
      id: "disc-1",
      status: "open" as const,
      content: "Check tolerance",
      mentions: [],
      comments: [],
      createdAt: "2026-12-01T00:00:00Z",
    };
    const drawings: DrawingEntry[] = [
      {
        id: "drw-1",
        filename: "part.pdf",
        archivePath: "drawings/drw-1.pdf",
        pageCount: 1,
        annotsets: [
          {
            id: "rev-locked",
            name: "Locked",
            locked: true,
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
            discussions: [existingThread],
          },
          {
            id: "rev-open",
            name: "Open",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
          },
        ],
      },
    ];

    const lockedResult = updateAnnotsetDiscussions(
      drawings,
      "drw-1",
      "rev-locked",
      (prev) => [...prev, { ...existingThread, id: "disc-2", content: "New" }],
      "2026-12-17T00:00:00Z",
    );
    expect(lockedResult[0].annotsets?.[0].discussions).toEqual([existingThread]);
    expect(lockedResult[0].annotsets?.[0].updatedAt).toBe("2026-12-01T00:00:00Z");

    const openResult = updateAnnotsetDiscussions(
      drawings,
      "drw-1",
      "rev-open",
      (prev) => [...prev, existingThread],
      "2026-12-17T00:00:00Z",
    );
    expect(openResult[0].annotsets?.[1].discussions).toEqual([existingThread]);
    expect(openResult[0].annotsets?.[1].updatedAt).toBe("2026-12-17T00:00:00Z");
  });

  it("does not fabricate a default Annotset 1 for draft drawings", () => {
    const draftDrawing: DrawingEntry = {
      id: "drw-draft",
      version: "C.2",
      filename: "assembly.dxf",
      archivePath: "drawings/drw-draft.dxf",
      pageCount: 11,
      status: "draft",
      annotsets: [],
    };
    const ensured = ensureDrawingAnnotsets(draftDrawing, "2026-12-15T14:29:00Z");
    expect(ensured.annotsets).toEqual([]);
    expect(ensured.latestAnnotsetId).toBeUndefined();
    expect(resolveLatestAnnotsetId(draftDrawing)).toBeNull();
  });
});
