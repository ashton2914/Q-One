import { describe, expect, it } from "vitest";
import type { Dimension } from "../../types/project";
import { buildAnnotsetComparison } from "../annotsetCompare";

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
