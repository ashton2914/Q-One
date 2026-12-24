import { describe, expect, it } from "vitest";
import type { Dimension, DrawingEntry } from "../../types/project";
import {
  buildAnnotsetComparison,
  buildCompareDrawingGroups,
  groupCompareAnnotsetOptions,
} from "../annotsetCompare";

function makeDim(overrides: Partial<Dimension>): Dimension {
  return {
    id: overrides.id ?? "d-1",
    drawingId: "drw-1",
    page: 1,
    kind: "linear",
    balloonNumber: 1,
    dimensionType: "CTF",
    name: "101",
    quantity: 1,
    nominal: "10.00",
    upperTol: "0.10",
    lowerTol: "0.10",
    unit: "mm",
    notes: "Width",
    marker: {
      drawingId: "drw-1",
      page: 1,
      x: 0.2,
      y: 0.3,
      width: 0.05,
      height: 0.03,
    },
    ...overrides,
  };
}

describe("annotsetCompare", () => {
  it("classifies same, modified, added, and removed dimensions in canonical sorted order", () => {
    const base: Dimension[] = [
      makeDim({ id: "b-202", name: "202", page: 2, nominal: "20.00" }),
      makeDim({ id: "b-101", name: "101", page: 1, nominal: "10.00" }),
      makeDim({ id: "b-removed", name: "102", page: 1, nominal: "15.00" }),
      makeDim({
        id: "b-datum",
        kind: "datum",
        name: "A",
        page: null,
        nominal: "",
        notes: "",
        marker: null,
      }),
    ];

    const current: Dimension[] = [
      makeDim({ id: "c-added", name: "103", page: 1, nominal: "30.00" }),
      makeDim({ id: "c-202", name: "202", page: 2, nominal: "20.50" }), // modified nominal
      makeDim({ id: "c-101", name: "101", page: 1, nominal: "10.0" }), // numerically equal -> same
      makeDim({
        id: "c-datum",
        kind: "datum",
        name: "A",
        page: null,
        nominal: "",
        notes: "",
        marker: null,
      }),
    ];

    const result = buildAnnotsetComparison(base, current);

    expect(result.summary).toEqual({
      total: 5,
      same: 2,
      modified: 1,
      added: 1,
      removed: 1,
    });

    // Datums first, then Page 1 (101, 102, 103), then Page 2 (202)
    expect(
      result.rows.map((r) => ({
        name: (r.current ?? r.base)!.name,
        status: r.status,
      })),
    ).toEqual([
      { name: "A", status: "same" },
      { name: "101", status: "same" },
      { name: "102", status: "removed" },
      { name: "103", status: "added" },
      { name: "202", status: "modified" },
    ]);

    const modRow = result.rows.find((r) => r.status === "modified")!;
    expect(modRow.changedFields).toEqual(["Nominal"]);
  });

  it("compares linked points and notes by resolved name across annotsets", () => {
    const base: Dimension[] = [
      makeDim({ id: "bp-f1", kind: "point", name: "F1", page: 1 }),
      makeDim({ id: "bp-f2", kind: "point", name: "F2", page: 1 }),
      makeDim({ id: "bn-1", kind: "note", name: "1-1", page: 1, notes: "Ref" }),
      makeDim({
        id: "b-301",
        name: "301",
        page: 1,
        linkedPointIds: ["bp-f1"],
        linkedNoteIds: ["bn-1"],
      }),
      makeDim({
        id: "b-302",
        name: "302",
        page: 1,
        linkedPointIds: ["bp-f1"],
        linkedNoteIds: ["bn-1"],
      }),
    ];

    const current: Dimension[] = [
      makeDim({ id: "cp-f1", kind: "point", name: "F1", page: 1 }),
      makeDim({ id: "cp-f2", kind: "point", name: "F2", page: 1 }),
      makeDim({ id: "cn-1", kind: "note", name: "1-1", page: 1, notes: "Ref" }),
      makeDim({ id: "cn-2", kind: "note", name: "1-2", page: 1, notes: "Extra" }),
      makeDim({
        id: "c-301",
        name: "301",
        page: 1,
        // Different internal UUIDs, same resolved point & note names -> same
        linkedPointIds: ["cp-f1"],
        linkedNoteIds: ["cn-1"],
      }),
      makeDim({
        id: "c-302",
        name: "302",
        page: 1,
        // Added F2 point and changed note 1-1 -> 1-2 -> modified ["Points", "Notes"]
        linkedPointIds: ["cp-f1", "cp-f2"],
        linkedNoteIds: ["cn-2"],
      }),
    ];

    const result = buildAnnotsetComparison(base, current);
    const row301 = result.rows.find((r) => r.current?.name === "301")!;
    const row302 = result.rows.find((r) => r.current?.name === "302")!;

    expect(row301.status).toBe("same");
    expect(row301.changedFields).toEqual([]);
    expect(row302.status).toBe("modified");
    expect(row302.changedFields).toEqual(["Points", "Notes"]);
  });
});

function makeDrawing(overrides: Partial<DrawingEntry>): DrawingEntry {
  return {
    id: overrides.id ?? "drw-1",
    filename: overrides.filename ?? "part_a.pdf",
    archivePath: overrides.archivePath ?? "drawings/part_a.pdf",
    pageCount: overrides.pageCount ?? 1,
    ...overrides,
  };
}

describe("buildCompareDrawingGroups", () => {
  it("groups candidate annotsets by drawing version, excludes active pair, and omits empty drawings", () => {
    const partDrawings: DrawingEntry[] = [
      makeDrawing({
        id: "drw-v1",
        version: "X01",
        filename: "housing_x01.pdf",
        // Only 1 annotset, which is the active one -> omitted after exclusion
        annotsets: [{ id: "rev-1", name: "Initial", createdAt: "" }],
      }),
      makeDrawing({
        id: "drw-v2",
        version: " X02 ",
        filename: "housing_x02.pdf",
        annotsets: [
          { id: "rev-2a", name: "Annotset 1", createdAt: "" },
          { id: "rev-2b", name: "Final", createdAt: "" },
        ],
      }),
      makeDrawing({
        id: "drw-v3",
        filename: "housing_unversioned.pdf",
        // No explicit annotsets -> defaults to Annotset 1 via makeDefaultAnnotsetId
      }),
    ];

    const dimCountByRevision = new Map<string, number>([
      ["drw-v1::rev-1", 12],
      ["drw-v2::rev-2a", 8],
      ["drw-v2::rev-2b", 15],
      ["drw-v3::rev-drw-v3-1", 4],
    ]);

    const groups = buildCompareDrawingGroups({
      partDrawings,
      activeDrawingId: "drw-v1",
      activeAnnotsetId: "rev-1",
      latestDrawingId: "drw-v2",
      dimCountByRevision,
    });

    expect(groups).toHaveLength(2);

    expect(groups[0]).toEqual({
      drawingId: "drw-v2",
      versionLabel: "Version: X02",
      drawingVersion: "X02",
      filename: "housing_x02.pdf",
      isCurrentDrawing: false,
      isLatestDrawing: true,
      annotsets: [
        {
          drawingId: "drw-v2",
          annotsetId: "rev-2a",
          drawingLabel: "Version: X02",
          drawingVersion: "X02",
          drawingFilename: "housing_x02.pdf",
          isLatestDrawing: true,
          annotsetLabel: "Annotset 1",
          annotationCount: 8,
          isSameDrawing: false,
        },
        {
          drawingId: "drw-v2",
          annotsetId: "rev-2b",
          drawingLabel: "Version: X02",
          drawingVersion: "X02",
          drawingFilename: "housing_x02.pdf",
          isLatestDrawing: true,
          annotsetLabel: "Final",
          annotationCount: 15,
          isSameDrawing: false,
        },
      ],
    });

    expect(groups[1]).toEqual({
      drawingId: "drw-v3",
      versionLabel: "housing_unversioned.pdf",
      drawingVersion: undefined,
      filename: "housing_unversioned.pdf",
      isCurrentDrawing: false,
      isLatestDrawing: false,
      annotsets: [
        {
          drawingId: "drw-v3",
          annotsetId: "rev-drw-v3-1",
          drawingLabel: "housing_unversioned.pdf",
          drawingVersion: undefined,
          drawingFilename: "housing_unversioned.pdf",
          isLatestDrawing: false,
          annotsetLabel: "Annotset 1",
          annotationCount: 4,
          isSameDrawing: false,
        },
      ],
    });
  });

  it("retains the current drawing when it has other annotsets and marks isCurrentDrawing", () => {
    const partDrawings: DrawingEntry[] = [
      makeDrawing({
        id: "drw-cur",
        version: "B",
        filename: "bracket_b.pdf",
        annotsets: [
          { id: "rev-a", name: "Draft", createdAt: "" },
          { id: "rev-b", name: "Released", createdAt: "" },
        ],
      }),
    ];

    const groups = buildCompareDrawingGroups({
      partDrawings,
      activeDrawingId: "drw-cur",
      activeAnnotsetId: "rev-b",
      latestDrawingId: "drw-cur",
      dimCountByRevision: new Map([["drw-cur::rev-a", 7]]),
    });

    expect(groups).toHaveLength(1);
    expect(groups[0].isCurrentDrawing).toBe(true);
    expect(groups[0].isLatestDrawing).toBe(true);
    expect(groups[0].annotsets.map((a) => a.annotsetId)).toEqual(["rev-a"]);
    expect(groups[0].annotsets[0].isSameDrawing).toBe(true);
    expect(groups[0].annotsets[0].annotationCount).toBe(7);
  });

  it("returns empty array when activeDrawingId is null", () => {
    const groups = buildCompareDrawingGroups({
      partDrawings: [makeDrawing({ id: "drw-1", version: "A" })],
      activeDrawingId: null,
      activeAnnotsetId: null,
      latestDrawingId: "drw-1",
      dimCountByRevision: new Map(),
    });
    expect(groups).toEqual([]);
  });

  it("round-trips flat options back into drawing groups via groupCompareAnnotsetOptions", () => {
    const partDrawings: DrawingEntry[] = [
      makeDrawing({
        id: "drw-1",
        version: "A",
        filename: "a.pdf",
        annotsets: [
          { id: "r1", name: "S1", createdAt: "" },
          { id: "r2", name: "S2", createdAt: "" },
        ],
      }),
      makeDrawing({
        id: "drw-2",
        version: "B",
        filename: "b.pdf",
        annotsets: [{ id: "r3", name: "S3", createdAt: "" }],
      }),
    ];

    const groups = buildCompareDrawingGroups({
      partDrawings,
      activeDrawingId: "drw-1",
      activeAnnotsetId: "r1",
      latestDrawingId: "drw-2",
      dimCountByRevision: new Map([
        ["drw-1::r2", 3],
        ["drw-2::r3", 9],
      ]),
    });

    const flat = groups.flatMap((g) => g.annotsets);
    expect(groupCompareAnnotsetOptions(flat)).toEqual(groups);
  });
});
