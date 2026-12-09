import { describe, expect, it } from "vitest";
import type { Dimension, MetrologyVerifyRow } from "../../types/project";
import { buildMeasurementColumnsByTab } from "../measurements";
import {
  applyVerifyBatchEdits,
  buildVerifySelectionTsv,
  computeVerifyFillEdits,
  isVerifyCellEditable,
} from "../metrologyVerifyGrid";

function makeDim(overrides: Partial<Dimension> = {}): Dimension {
  return {
    id: "d1",
    drawingId: "drw-1",
    annotsetId: "as-1",
    page: 1,
    kind: "linear",
    balloonNumber: 1,
    dimensionType: "CTQ",
    name: "Width",
    quantity: 1,
    nominal: "10.0",
    upperTol: "0.5",
    lowerTol: "0.5",
    unit: "mm",
    notes: "",
    marker: null,
    ...overrides,
  };
}

describe("metrologyVerifyGrid", () => {
  it("builds TSV with and without headers for GRR and ARR", () => {
    const cols = buildMeasurementColumnsByTab([makeDim()], []).dimensions;
    const rows: MetrologyVerifyRow[] = [
      { id: "r1", part: "P1", operator: "Op1", trial: "1", values: { d1: "10.1" } },
      { id: "r2", part: "P1", operator: "Op1", trial: "2", values: { d1: "10.2" } },
    ];
    const tsv = buildVerifySelectionTsv({
      verifyKind: "grr",
      rows,
      standards: {},
      arrParts: [],
      columns: cols,
      rowIndices: [0, 1],
      colIndices: [0, 3],
      headerMode: "headers",
    });
    expect(tsv).toBe("Part\tWidth\nP1\t10.1\nP1\t10.2");

    const tsvNoHdr = buildVerifySelectionTsv({
      verifyKind: "grr",
      rows,
      standards: {},
      arrParts: [],
      columns: cols,
      rowIndices: [0],
      colIndices: [3],
      headerMode: "none",
    });
    expect(tsvNoHdr).toBe("10.1");
  });

  it("handles batch edits across ARR reference rows (numeric & boolean) and auto-expands trial rows", () => {
    const linDim = makeDim({ id: "d1", name: "Width" });
    const boolDim = makeDim({
      id: "d2",
      balloonNumber: 2,
      kind: "requirement",
      name: "Surface",
      requirementInputMode: "boolean",
    });
    const cols = buildMeasurementColumnsByTab([linDim, boolDim], []).dimensions;
    const d1Col = 3 + cols.findIndex((c) => c.key === "d1");
    const d2Col = 3 + cols.findIndex((c) => c.key === "d2");
    const rows: MetrologyVerifyRow[] = [
      { id: "r1", part: "P1", operator: "Op1", trial: "1", values: {} },
    ];

    expect(isVerifyCellEditable(0, 0, 1)).toBe(false);
    expect(isVerifyCellEditable(0, d1Col, 1)).toBe(true);
    expect(isVerifyCellEditable(1, 0, 1)).toBe(true);

    const applied = applyVerifyBatchEdits({
      verifyKind: "arr",
      rows,
      standards: {},
      arrParts: ["P1"],
      columns: cols,
      edits: [
        // Attempt to edit read-only ref metadata col 0 -> ignored
        { visualRow: 0, col: 0, value: "HACK" },
        // Numeric ref col d1 -> stored as trimmed string "10.25"
        { visualRow: 0, col: d1Col, value: " 10.25 " },
        // Boolean ref col d2 -> normalized to boolean true
        { visualRow: 0, col: d2Col, value: "OK" },
        // Trial row 0 -> batch set boolean
        { visualRow: 1, col: d1Col, value: true },
        // Trial row 1 (out of bounds) -> auto-expands rows
        { visualRow: 2, col: d2Col, value: "0" },
      ],
    });

    expect(applied.standardsChanged).toBe(true);
    expect(applied.rowsChanged).toBe(true);
    expect(applied.nextStandards.P1).toEqual({ d1: "10.25", d2: true });
    expect(applied.nextRows).toHaveLength(2);
    expect(applied.nextRows[0].values.d1).toBe(true);
    expect(applied.nextRows[1].values.d2).toBe(false);
  });

  it("computes fill-handle tiled edits skipping source range and non-editable cells", () => {
    const edits = computeVerifyFillEdits({
      sourceRange: { r1: 1, c1: 3, r2: 1, c2: 3 },
      targetRange: { r1: 1, c1: 3, r2: 3, c2: 3 },
      visualRefCount: 1,
      readCell: () => "10.5",
    });
    expect(edits).toEqual([
      { visualRow: 2, col: 3, value: "10.5" },
      { visualRow: 3, col: 3, value: "10.5" },
    ]);
  });
});
