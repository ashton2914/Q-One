import { describe, expect, it } from "vitest";
import {
  applyTableCellEdits,
  buildGridTsv,
  computePasteEdits,
  findPasteOverwrites,
  formatMarkerPosition,
  getColumnsForKind,
  parseClipboardTsv,
  parseMarkerPosition,
} from "../annotationTable";
import type { Dimension } from "../../types/project";

function makeDim(overrides: Partial<Dimension> = {}): Dimension {
  return {
    id: "d1",
    drawingId: "drw-1",
    page: 1,
    kind: "linear",
    balloonNumber: 1,
    dimensionType: "Linear",
    name: "101",
    quantity: 1,
    nominal: "10.00",
    upperTol: "0.05",
    lowerTol: "0.05",
    unit: "mm",
    notes: "",
    gdt: null,
    point: null,
    marker: null,
    ...overrides,
  };
}

describe("annotationTable", () => {
  it("parses and builds TSV clipboard content cleanly", () => {
    const matrix = parseClipboardTsv("10.0\t0.05\r\n20.0\t0.10\r\n");
    expect(matrix).toEqual([
      ["10.0", "0.05"],
      ["20.0", "0.10"],
    ]);

    const tsv = buildGridTsv(matrix, [0, 1], [0, 1], ["Nominal", "+Tol"]);
    expect(tsv).toBe("Nominal\t+Tol\n10.0\t0.05\n20.0\t0.10");
  });

  it("broadcasts a 1x1 clipboard paste across a multi-cell selection range", () => {
    const edits = computePasteEdits(
      [["0.10"]],
      { row: 0, col: 4 },
      { startRow: 0, startCol: 4, endRow: 2, endCol: 5 },
      5,
      8,
    );
    expect(edits).toHaveLength(6);
    expect(edits.every((e) => e.value === "0.10")).toBe(true);
    expect(edits[0]).toEqual({ row: 0, col: 4, value: "0.10" });
    expect(edits[5]).toEqual({ row: 2, col: 5, value: "0.10" });
  });

  it("tiles a multi-cell copied block across a larger selected target range like Excel", () => {
    // Copy 1x3 row slice [1, 1.17, +0.30] and paste into a 4x3 target selection (rows 2..5, cols 1..3)
    const rowTile = computePasteEdits(
      [["1", "1.17", "+0.30"]],
      { row: 2, col: 1 },
      { startRow: 2, startCol: 1, endRow: 5, endCol: 3 },
      10,
      8,
    );
    expect(rowTile).toHaveLength(12);
    expect(rowTile.filter((e) => e.row === 5)).toEqual([
      { row: 5, col: 1, value: "1" },
      { row: 5, col: 2, value: "1.17" },
      { row: 5, col: 3, value: "+0.30" },
    ]);

    // Copy 2x2 block and paste into 4x2 target selection -> repeats twice
    const blockTile = computePasteEdits(
      [
        ["A", "1"],
        ["B", "2"],
      ],
      { row: 0, col: 0 },
      { startRow: 0, startCol: 0, endRow: 3, endCol: 1 },
      10,
      8,
    );
    expect(blockTile).toEqual([
      { row: 0, col: 0, value: "A" },
      { row: 0, col: 1, value: "1" },
      { row: 1, col: 0, value: "B" },
      { row: 1, col: 1, value: "2" },
      { row: 2, col: 0, value: "A" },
      { row: 2, col: 1, value: "1" },
      { row: 3, col: 0, value: "B" },
      { row: 3, col: 1, value: "2" },
    ]);
  });

  it("evaluates math formulas on numeric columns and sanitizes GD&T specs", () => {
    const linearCols = getColumnsForKind("linear");
    const nominalColIdx = linearCols.findIndex((c) => c.key === "nominal");
    const typeColIdx = linearCols.findIndex((c) => c.key === "dimensionType");
    const d1 = makeDim({ id: "d1", kind: "linear", nominal: "10" });

    const linearRes = applyTableCellEdits([d1], [d1], linearCols, [
      { row: 0, col: nominalColIdx, value: "=12.5+2.5" },
      { row: 0, col: typeColIdx, value: "ctf" },
    ]);
    expect(linearRes.updatedDimensions[0].nominal).toBe("15");
    expect(linearRes.updatedDimensions[0].dimensionType).toBe("CTF");

    const gdtCols = getColumnsForKind("gdt");
    const symbolColIdx = gdtCols.findIndex((c) => c.key === "gdtSymbol");
    const g1 = makeDim({
      id: "g1",
      kind: "gdt",
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.05",
        materialCondition: "MMC",
        datums: [
          { datum: "A", materialCondition: "" },
          { datum: "", materialCondition: "" },
          { datum: "", materialCondition: "" },
        ],
      },
    });

    const gdtRes = applyTableCellEdits([g1], [g1], gdtCols, [
      { row: 0, col: symbolColIdx, value: "flatness" },
    ]);
    expect(gdtRes.updatedDimensions[0].gdt?.symbol).toBe("flatness");
    expect(gdtRes.updatedDimensions[0].gdt?.diameterZone).toBe(false);
    expect(gdtRes.updatedDimensions[0].gdt?.materialCondition).toBe("");
    expect(gdtRes.updatedDimensions[0].gdt?.datums[0].datum).toBe("");
  });

  it("enforces same-page Point ID uniqueness during batch edits", () => {
    const pointCols = getColumnsForKind("point");
    const idColIdx = pointCols.findIndex((c) => c.key === "name");
    const p1 = makeDim({
      id: "p1",
      kind: "point",
      page: 1,
      name: "A1",
      point: { x: "1", y: "2", z: "0", datums: ["", "", ""] },
    });
    const p2 = makeDim({
      id: "p2",
      kind: "point",
      page: 1,
      name: "A2",
      point: { x: "3", y: "4", z: "0", datums: ["", "", ""] },
    });

    const res = applyTableCellEdits([p1, p2], [p1, p2], pointCols, [
      { row: 1, col: idColIdx, value: "A1" },
    ]);
    expect(res.updatedDimensions[1].name).toBe("A2");
    expect(res.skippedDuplicatePointIds).toEqual(["A1"]);
  });

  it("allows pasting existing Linked Points, Linked Notes, Page, and Point Group values while ignoring nonexistent entries", () => {
    const p1 = makeDim({
      id: "p1",
      kind: "point",
      page: 2,
      name: "A1",
      point: { x: "1", y: "2", z: "0", datums: ["", "", ""] },
    });
    const p2 = makeDim({
      id: "p2",
      kind: "point",
      page: 2,
      name: "A2",
      point: { x: "3", y: "4", z: "0", datums: ["", "", ""] },
    });
    const n1 = makeDim({
      id: "n1",
      kind: "note",
      page: 2,
      name: "N1",
      notes: "Critical",
    });
    const d1 = makeDim({ id: "d1", kind: "linear", page: 2, name: "101" });
    const allDims = [d1, p1, p2, n1];
    const linearCols = getColumnsForKind("linear");
    const pageCol = linearCols.findIndex((c) => c.key === "page");
    const lpCol = linearCols.findIndex((c) => c.key === "linkedPoints");
    const lnCol = linearCols.findIndex((c) => c.key === "linkedNotes");

    const res = applyTableCellEdits(
      allDims,
      [d1],
      linearCols,
      [
        { row: 0, col: pageCol, value: "P3" },
        { row: 0, col: lpCol, value: "A1, A2, DOES_NOT_EXIST" },
        { row: 0, col: lnCol, value: "N1" },
      ],
      [],
      5,
    );
    expect(res.updatedDimensions[0].page).toBe(3);
    expect(res.updatedDimensions[0].linkedPointIds).toEqual(["p1", "p2"]);
    expect(res.updatedDimensions[0].linkedNoteIds).toEqual(["n1"]);

    // Nonexistent page (> pageCount) should be ignored
    const invalidPageRes = applyTableCellEdits(
      allDims,
      [d1],
      linearCols,
      [{ row: 0, col: pageCol, value: "P99" }],
      [],
      5,
    );
    expect(invalidPageRes.updatedDimensions[0].page).toBe(2);

    // Pasting an existing Point Group name moves the point into that group
    const pointCols = getColumnsForKind("point");
    const groupCol = pointCols.findIndex((c) => c.key === "pointGroup");
    const groups = [
      {
        id: "g1",
        drawingId: "drw-1",
        page: 2,
        name: "A1~A2",
        pointIds: ["p1"],
      },
    ];
    const groupRes = applyTableCellEdits(
      allDims,
      [p1, p2],
      pointCols,
      [{ row: 1, col: groupCol, value: "A1~A2" }],
      groups,
      5,
    );
    expect(groupRes.updatedPointGroups[0].pointIds).toEqual(["p1", "p2"]);
  });

  it("formats and batch-pastes annotation PDF marker positions across rows", () => {
    const marker = {
      drawingId: "drw-1",
      page: 7,
      x: 0.425,
      y: 0.6125,
      width: 0.084,
      height: 0.031,
    };
    const formatted = formatMarkerPosition(marker);
    expect(formatted).toBe("P7 (42.50%, 61.25%, 8.40%×3.10%)");
    expect(parseMarkerPosition(formatted, "drw-1", 12)).toEqual(marker);

    const d1 = makeDim({ id: "d1", page: 7, marker });
    const d2 = makeDim({ id: "d2", page: null, marker: null });
    const linearCols = getColumnsForKind("linear");
    const posCol = linearCols.findIndex((c) => c.key === "markerPosition");

    const pasted = applyTableCellEdits(
      [d1, d2],
      [d1, d2],
      linearCols,
      [{ row: 1, col: posCol, value: formatted }],
      [],
      12,
    );
    expect(pasted.updatedDimensions[1].marker).toEqual(marker);
    expect(pasted.updatedDimensions[1].page).toBe(7);

    // Clearing position removes the marker
    const cleared = applyTableCellEdits(
      pasted.updatedDimensions,
      pasted.updatedDimensions,
      linearCols,
      [{ row: 1, col: posCol, value: "" }],
      [],
      12,
    );
    expect(cleared.updatedDimensions[1].marker).toBeNull();
  });

  it("formats joint definition sets with brackets in Linked Points and round-trips paste", () => {
    const p1 = makeDim({ id: "p1", kind: "point", name: "D1", page: 2 });
    const p2 = makeDim({ id: "p2", kind: "point", name: "D2", page: 2 });
    const p3 = makeDim({ id: "p3", kind: "point", name: "F1", page: 2 });
    const src = makeDim({
      id: "g1",
      kind: "gdt",
      name: "210",
      page: 2,
      linkedPointIds: ["p1", "p2", "p3"],
      linkedPointSets: [{ id: "s1", pointIds: ["p1", "p2"] }],
    });
    const dst = makeDim({
      id: "g2",
      kind: "gdt",
      name: "211",
      page: 2,
      linkedPointIds: [],
    });

    const all = [p1, p2, p3, src, dst];
    const cols = getColumnsForKind("gdt");
    const lpCol = cols.findIndex((c) => c.key === "linkedPoints");
    const formatted = cols[lpCol].getValue(src, {
      allDrawingDimensions: all,
      pointGroups: [],
      pageCount: 5,
    });
    expect(formatted).toBe("[D1, D2], F1");

    const pasted = applyTableCellEdits(
      all,
      [src, dst],
      cols,
      [{ row: 1, col: lpCol, value: formatted }],
      [],
      5,
    );
    const updatedDst = pasted.updatedDimensions.find((d) => d.id === "g2")!;
    expect(updatedDst.linkedPointIds).toEqual(["p1", "p2", "p3"]);
    expect(updatedDst.linkedPointSets?.map((s) => s.pointIds)).toEqual([
      ["p1", "p2"],
    ]);
  });

  it("rejects duplicate annotation IDs across linear, gdt, datum, requirement, and same-page note", () => {
    const l1 = makeDim({ id: "l1", kind: "linear", name: "319-CL5", page: 1 });
    const l2 = makeDim({ id: "l2", kind: "linear", name: "319-CL6", page: 1 });
    const g1 = makeDim({ id: "g1", kind: "gdt", name: "201", page: 1 });
    const g2 = makeDim({ id: "g2", kind: "gdt", name: "202", page: 2 });
    const n1 = makeDim({ id: "n1", kind: "note", name: "N1", page: 1 });
    const n2 = makeDim({ id: "n2", kind: "note", name: "N2", page: 1 });
    const n3 = makeDim({ id: "n3", kind: "note", name: "N3", page: 2 });

    const all = [l1, l2, g1, g2, n1, n2, n3];

    // Linear duplicate (case-insensitive) is skipped
    const linearCols = getColumnsForKind("linear");
    const linearNameCol = linearCols.findIndex((c) => c.key === "name");
    const linearRes = applyTableCellEdits(
      all,
      [l1, l2],
      linearCols,
      [{ row: 1, col: linearNameCol, value: "319-cl5" }],
      [],
      5,
    );
    expect(linearRes.changedCount).toBe(0);
    expect(linearRes.skippedDuplicateIds).toEqual(["319-cl5"]);
    expect(linearRes.updatedDimensions.find((d) => d.id === "l2")?.name).toBe("319-CL6");

    // Unique linear rename succeeds
    const linearOk = applyTableCellEdits(
      all,
      [l1, l2],
      linearCols,
      [{ row: 1, col: linearNameCol, value: "319-CL7" }],
      [],
      5,
    );
    expect(linearOk.changedCount).toBe(1);
    expect(linearOk.skippedDuplicateIds).toEqual([]);
    expect(linearOk.updatedDimensions.find((d) => d.id === "l2")?.name).toBe("319-CL7");

    // GD&T duplicate across pages is skipped (drawing-scoped)
    const gdtCols = getColumnsForKind("gdt");
    const gdtNameCol = gdtCols.findIndex((c) => c.key === "name");
    const gdtRes = applyTableCellEdits(
      all,
      [g1, g2],
      gdtCols,
      [{ row: 1, col: gdtNameCol, value: "201" }],
      [],
      5,
    );
    expect(gdtRes.changedCount).toBe(0);
    expect(gdtRes.skippedDuplicateIds).toEqual(["201"]);

    // Note duplicate on same page is skipped, but same note ID on different page is allowed
    const noteCols = getColumnsForKind("note");
    const noteNameCol = noteCols.findIndex((c) => c.key === "name");
    const noteSamePage = applyTableCellEdits(
      all,
      [n1, n2, n3],
      noteCols,
      [{ row: 1, col: noteNameCol, value: "N1" }],
      [],
      5,
    );
    expect(noteSamePage.changedCount).toBe(0);
    expect(noteSamePage.skippedDuplicateIds).toEqual(["N1"]);

    const noteDiffPage = applyTableCellEdits(
      all,
      [n1, n2, n3],
      noteCols,
      [{ row: 2, col: noteNameCol, value: "N1" }],
      [],
      5,
    );
    expect(noteDiffPage.changedCount).toBe(0);
    expect(noteDiffPage.skippedDuplicateIds).toEqual(["N1"]);
    expect(noteDiffPage.duplicateIdConflicts).toHaveLength(1);
    expect(noteDiffPage.updatedDimensions.find((d) => d.id === "n3")?.name).toBe("N3");
  });

  it("reports duplicate ID conflicts with sequential suggestions and supports auto-rename strategy", () => {
    const l1 = makeDim({ id: "l1", kind: "linear", name: "319-CL5", page: 1 });
    const l2 = makeDim({ id: "l2", kind: "linear", name: "319-CL6", page: 1 });
    const l3 = makeDim({ id: "l3", kind: "linear", name: "319-CL8", page: 1 });
    const l4 = makeDim({ id: "l4", kind: "linear", name: "319-CL9", page: 1 });
    const all = [l1, l2, l3, l4];
    const cols = getColumnsForKind("linear");
    const nameCol = cols.findIndex((c) => c.key === "name");

    // Batch paste setting l3 and l4 to "319-CL5" (with 319-CL6 already taken)
    const edits = [
      { row: 2, col: nameCol, value: "319-CL5" },
      { row: 3, col: nameCol, value: "319-CL5" },
    ];

    const rejected = applyTableCellEdits(all, all, cols, edits, [], 5, {
      duplicateIdStrategy: "reject",
    });
    expect(rejected.changedCount).toBe(0);
    expect(rejected.duplicateIdConflicts).toHaveLength(2);
    expect(rejected.duplicateIdConflicts[0]).toMatchObject({
      dimensionId: "l3",
      attemptedName: "319-CL5",
      suggestedName: "319-CL7",
    });
    expect(rejected.duplicateIdConflicts[1]).toMatchObject({
      dimensionId: "l4",
      attemptedName: "319-CL5",
      suggestedName: "319-CL8",
    });

    const renamed = applyTableCellEdits(all, all, cols, edits, [], 5, {
      duplicateIdStrategy: "auto-rename",
    });
    expect(renamed.changedCount).toBe(2);
    expect(renamed.duplicateIdConflicts).toEqual([]);
    expect(renamed.autoRenamedIds).toEqual([
      { from: "319-CL5", to: "319-CL7" },
      { from: "319-CL5", to: "319-CL8" },
    ]);
    expect(renamed.updatedDimensions.find((d) => d.id === "l3")?.name).toBe("319-CL7");
    expect(renamed.updatedDimensions.find((d) => d.id === "l4")?.name).toBe("319-CL8");
  });

  it("enforces global point uniqueness across pages and auto-renames past cross-page collisions", () => {
    const p1 = makeDim({ id: "p1", kind: "point", name: "P1", page: 1 });
    const p2 = makeDim({ id: "p2", kind: "point", name: "P2", page: 1 });
    const p3 = makeDim({ id: "p3", kind: "point", name: "P4", page: 1 });
    const p4 = makeDim({ id: "p4", kind: "point", name: "P3", page: 2 });
    const all = [p1, p2, p3, p4];
    const cols = getColumnsForKind("point");
    const nameCol = cols.findIndex((c) => c.key === "name");

    // Rejecting cross-page duplicate produces a conflict for user prompt
    const rejected = applyTableCellEdits(
      all,
      all,
      cols,
      [{ row: 2, col: nameCol, value: "P3" }],
      [],
      5,
      { duplicateIdStrategy: "reject" },
    );
    expect(rejected.changedCount).toBe(0);
    expect(rejected.duplicateIdConflicts).toHaveLength(1);
    expect(rejected.duplicateIdConflicts[0].attemptedName).toBe("P3");

    // Auto-rename skips P1, P2, and P3 (on P2) and picks P4
    const renamed = applyTableCellEdits(
      all,
      all,
      cols,
      [{ row: 2, col: nameCol, value: "P1" }],
      [],
      5,
      { duplicateIdStrategy: "auto-rename" },
    );
    expect(renamed.changedCount).toBe(1);
    expect(renamed.autoRenamedIds).toEqual([{ from: "P1", to: "P4" }]);
    expect(renamed.updatedDimensions.find((d) => d.id === "p3")?.name).toBe("P4");
  });

  it("enforces global note uniqueness across pages and auto-renames past cross-page collisions", () => {
    const n1 = makeDim({ id: "n1", kind: "note", name: "N1", page: 1 });
    const n2 = makeDim({ id: "n2", kind: "note", name: "N3", page: 1 });
    const n3 = makeDim({ id: "n3", kind: "note", name: "N2", page: 2 });
    const all = [n1, n2, n3];
    const cols = getColumnsForKind("note");
    const nameCol = cols.findIndex((c) => c.key === "name");

    const rejected = applyTableCellEdits(
      all,
      all,
      cols,
      [{ row: 1, col: nameCol, value: "N2" }],
      [],
      5,
      { duplicateIdStrategy: "reject" },
    );
    expect(rejected.changedCount).toBe(0);
    expect(rejected.duplicateIdConflicts).toHaveLength(1);
    expect(rejected.duplicateIdConflicts[0].attemptedName).toBe("N2");

    const renamed = applyTableCellEdits(
      all,
      all,
      cols,
      [{ row: 1, col: nameCol, value: "N1" }],
      [],
      5,
      { duplicateIdStrategy: "auto-rename" },
    );
    expect(renamed.changedCount).toBe(1);
    expect(renamed.autoRenamedIds).toEqual([{ from: "N1", to: "N3" }]);
    expect(renamed.updatedDimensions.find((d) => d.id === "n2")?.name).toBe("N3");
  });

  it("detects paste overwrites only when writable non-empty cells change value", () => {
    const cols = getColumnsForKind("linear");
    const nameCol = cols.findIndex((c) => c.key === "name");
    const nominalCol = cols.findIndex((c) => c.key === "nominal");
    const notesCol = cols.findIndex((c) => c.key === "notes");
    const typeCol = cols.findIndex((c) => c.key === "dimensionType");
    const readonlyCol = cols.findIndex((c) => !c.editable && !c.pasteable);

    const rows: string[][] = [
      cols.map((c) => {
        if (c.key === "name") return "101";
        if (c.key === "nominal") return "10.00";
        if (c.key === "notes") return "";
        if (c.key === "dimensionType") return "Linear";
        return "locked";
      }),
    ];

    const overwrites = findPasteOverwrites(
      [
        { row: 0, col: nameCol, value: " 101 " },
        { row: 0, col: nominalCol, value: "12.50" },
        { row: 0, col: notesCol, value: "Chamfer" },
        { row: 0, col: typeCol, value: "" },
        ...(readonlyCol >= 0
          ? [{ row: 0, col: readonlyCol, value: "changed" }]
          : []),
      ],
      rows,
      cols,
    );

    expect(overwrites).toEqual([
      {
        row: 0,
        col: nominalCol,
        currentValue: "10.00",
        nextValue: "12.50",
      },
      {
        row: 0,
        col: typeCol,
        currentValue: "Linear",
        nextValue: "",
      },
    ]);
  });

  it("accepts free-text custom units and empty unit values in UNIT_COL", () => {
    const d1 = makeDim({ id: "d1", kind: "linear", unit: "mm" });
    const cols = getColumnsForKind("linear");
    const unitCol = cols.findIndex((c) => c.key === "unit");
    expect(unitCol).toBeGreaterThanOrEqual(0);
    expect(cols[unitCol].editorType).toBe("text");

    const custom = applyTableCellEdits(
      [d1],
      [d1],
      cols,
      [{ row: 0, col: unitCol, value: " um " }],
      [],
      1,
    );
    expect(custom.updatedDimensions[0].unit).toBe("um");

    const cleared = applyTableCellEdits(
      custom.updatedDimensions,
      custom.updatedDimensions,
      cols,
      [{ row: 0, col: unitCol, value: "" }],
      [],
      1,
    );
    expect(cleared.updatedDimensions[0].unit).toBe("");
  });
});
