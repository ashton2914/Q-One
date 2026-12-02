import { describe, expect, it } from "vitest";
import type { Dimension, DrawingEntry, Part, PointGroup } from "../../types/project";
import {
  addMeasurementAttributeColumn,
  applyMeasurementCellEdits,
  buildMeasurementColumnsByKind,
  buildMeasurementTemplateColumns,
  changeMeasurementDatasetType,
  countMeasurementColumnsByKind,
  createMeasurementDataset,
  deleteMeasurementAttributeColumn,
  deleteMeasurementSampleRows,
  duplicateMeasurementDataset,
  duplicateMeasurementSampleRows,
  findLockedReviewsForPart,
  findMeasurementDatasetsForDrawing,
  findMeasurementDatasetsForReview,
  getMeasurementGridCellValue,
  insertMeasurementSampleRows,
  renameMeasurementAttributeColumn,
  reorderMeasurementAttributeColumns,
  resolveRevisionById,
  toggleMeasurementPointAxesExpansion,
} from "../measurements";
import { renameAnnotationRevision } from "../annotationRevisions";

function makeDim(overrides: Partial<Dimension> & { id: string }): Dimension {
  return {
    drawingId: "drw-1",
    annotationRevisionId: "rev-1",
    page: 1,
    kind: "linear",
    balloonNumber: 1,
    dimensionType: "",
    name: "101",
    quantity: 1,
    nominal: "10.00",
    upperTol: "0.05",
    lowerTol: "0.05",
    unit: "mm",
    notes: "",
    marker: null,
    ...overrides,
  };
}

describe("buildMeasurementTemplateColumns", () => {
  it("expands Qty > 1 linear and GD&T annotations into instance columns and skips Note/Datum", () => {
    const p1 = makeDim({
      id: "pt-1",
      kind: "point",
      name: "P1",
      point: { x: "1.0", y: "2.0", z: "", datums: ["A"] },
    });
    const p2 = makeDim({
      id: "pt-2",
      kind: "point",
      name: "P2",
      point: { x: "3.0", y: "4.0", z: "5.0", datums: ["A", "B"] },
    });
    const p3 = makeDim({
      id: "pt-3",
      kind: "point",
      name: "P3",
      point: { x: "", y: "", z: "", datums: [] },
    });
    const linearSingle = makeDim({
      id: "lin-1",
      kind: "linear",
      name: "101",
      dimensionType: "CTQ",
      quantity: 1,
      nominal: "25.00",
      upperTol: "0.10",
      lowerTol: "0.10",
      unit: "mm",
    });
    const linearMulti = makeDim({
      id: "lin-2",
      kind: "linear",
      name: "102",
      quantity: 2,
      nominal: "5.00",
      upperTol: "+0.02",
      lowerTol: "-0.02",
      linkedPointIds: ["pt-1", "pt-2"],
    });
    const gdtMulti = makeDim({
      id: "gdt-1",
      kind: "gdt",
      name: "201",
      quantity: 2,
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.05",
        materialCondition: "MMC",
        datums: [
          { datum: "A", materialCondition: "" },
          { datum: "B", materialCondition: "MMC" },
        ],
      },
    });
    const nonDim = makeDim({
      id: "nd-1",
      kind: "non_dimensional",
      name: "N1",
      notes: "Anodize Black Matte",
    });
    const note = makeDim({ id: "note-1", kind: "note", name: "Note 1", notes: "General note" });
    const datum = makeDim({ id: "dat-1", kind: "datum", name: "A" });

    const allDims = [linearSingle, linearMulti, gdtMulti, nonDim, p1, p2, p3, note, datum];
    const pointGroups: PointGroup[] = [];

    const linearCols = buildMeasurementTemplateColumns(allDims, pointGroups, "linear");
    expect(linearCols.map((c) => c.key)).toEqual(["lin-1", "lin-2#1", "lin-2#2"]);
    expect(linearCols[0].headerId).toBe("101");
    expect(linearCols[0].specPrimary).toBe("25.00");
    expect(linearCols[0].specSecondary).toBe("±0.10");
    expect(linearCols[0].isNumeric).toBe(true);
    expect(linearCols[1].headerId).toBe("102-P1");
    expect(linearCols[1].instanceLabel).toBe("");
    expect(linearCols[2].headerId).toBe("102-P2");
    expect(linearCols[2].instanceLabel).toBe("");

    const gdtCols = buildMeasurementTemplateColumns(allDims, pointGroups, "gdt");
    expect(gdtCols.map((c) => c.key)).toEqual(["gdt-1#1", "gdt-1#2"]);
    expect(gdtCols[0].instanceLabel).toBe("1/2");
    expect(gdtCols[0].specPrimary).toContain("Ø0.05");
    expect(gdtCols[0].specSecondary).toContain("A | B");

    const nonDimCols = buildMeasurementTemplateColumns(allDims, pointGroups, "non_dimensional");
    expect(nonDimCols).toHaveLength(1);
    expect(nonDimCols[0].specPrimary).toBe("Anodize Black Matte");
    expect(nonDimCols[0].isNumeric).toBe(false);

    const pointCols = buildMeasurementTemplateColumns(allDims, pointGroups, "point");
    // P1 and P2 are linked only to linear dim 102 -> excluded from Point tab;
    // P3 is unlinked -> 1 compact summary column.
    expect(pointCols.map((c) => c.key)).toEqual(["pt-3"]);
    expect(pointCols[0].headerId).toBe("P3");
    expect(pointCols[0].instanceLabel).toBe("");
    expect(pointCols[0].specPrimary).toBe("—");
    expect(pointCols[0].specSecondary).toBe("");
    expect(pointCols[0].supportsAxisExpansion).toBe(false);

    expect(countMeasurementColumnsByKind(allDims, pointGroups)).toEqual({
      linear: 3,
      gdt: 2,
      non_dimensional: 1,
      point: 1,
    });

    const grouped = buildMeasurementColumnsByKind(allDims, pointGroups);
    expect(grouped.linear).toEqual(linearCols);
    expect(grouped.gdt).toEqual(gdtCols);
    expect(grouped.non_dimensional).toEqual(nonDimCols);
    expect(grouped.point).toEqual(pointCols);

    const sampleRow = {
      id: "row-1",
      attributes: { "attr-1": "S01" },
      values: { "lin-1": "25.02" },
    };
    const attrCols = [{ id: "attr-1", name: "Sample ID" }];
    expect(getMeasurementGridCellValue(sampleRow, 0, attrCols, linearCols)).toBe("S01");
    expect(getMeasurementGridCellValue(sampleRow, 1, attrCols, linearCols)).toBe("25.02");
    expect(getMeasurementGridCellValue(sampleRow, 2, attrCols, linearCols)).toBe("");
    expect(getMeasurementGridCellValue(sampleRow, 99, attrCols, linearCols)).toBe("");
  });

  it("applies linear linked point, PointGroup expansion, excess/partial fallback, and named set rules", () => {
    const f1 = makeDim({ id: "pt-f1", kind: "point", name: "F1" });
    const f2 = makeDim({ id: "pt-f2", kind: "point", name: "F2" });
    const f3 = makeDim({ id: "pt-f3", kind: "point", name: "F3" });
    const f4 = makeDim({ id: "pt-f4", kind: "point", name: "F4" });
    const f5 = makeDim({ id: "pt-f5", kind: "point", name: "F5" });
    const pointGroups: PointGroup[] = [
      {
        id: "grp-1",
        drawingId: "drw-1",
        page: 1,
        name: "F1~F3",
        pointIds: ["pt-f1", "pt-f2", "pt-f3"],
      },
    ];

    const singleNoLink = makeDim({ id: "l-s0", kind: "linear", name: "101", quantity: 1 });
    const singleWithLink = makeDim({
      id: "l-s1",
      kind: "linear",
      name: "102",
      quantity: 1,
      linkedPointIds: ["pt-f1", "pt-f2"],
    });
    const multiNoLink = makeDim({ id: "l-m0", kind: "linear", name: "103", quantity: 3 });
    const multiExactGroup = makeDim({
      id: "l-mg",
      kind: "linear",
      name: "104",
      quantity: 3,
      linkedPointIds: ["pt-f1", "pt-f2", "pt-f3"],
    });
    const multiExcess = makeDim({
      id: "l-me",
      kind: "linear",
      name: "105",
      quantity: 3,
      linkedPointIds: ["pt-f1", "pt-f2", "pt-f3", "pt-f4", "pt-f5"],
    });
    const multiPartial = makeDim({
      id: "l-mp",
      kind: "linear",
      name: "106",
      quantity: 5,
      linkedPointIds: ["pt-f1", "pt-f2"],
    });
    const multiWithNamedAndUnnamedSets = makeDim({
      id: "l-ms",
      kind: "linear",
      name: "107",
      quantity: 4,
      linkedPointIds: ["pt-f1", "pt-f2", "pt-f3", "pt-f4", "pt-f5"],
      linkedPointSets: [
        { id: "set-1", name: "SlotA", pointIds: ["pt-f1", "pt-f2"] },
        { id: "set-2", pointIds: ["pt-f3", "pt-f4"] },
      ],
    });
    const multiWithGroupSet = makeDim({
      id: "l-mgs",
      kind: "linear",
      name: "108",
      quantity: 2,
      linkedPointIds: ["pt-f1", "pt-f2", "pt-f3", "pt-f4"],
      linkedPointSets: [{ id: "set-g", pointIds: ["pt-f1", "pt-f2", "pt-f3"] }],
    });
    const multiWithDirectGroupId = makeDim({
      id: "l-dg",
      kind: "linear",
      name: "109",
      quantity: 4,
      linkedPointIds: ["grp-1"],
    });

    const dims = [
      f1,
      f2,
      f3,
      f4,
      f5,
      singleNoLink,
      singleWithLink,
      multiNoLink,
      multiExactGroup,
      multiExcess,
      multiPartial,
      multiWithNamedAndUnnamedSets,
      multiWithGroupSet,
      multiWithDirectGroupId,
    ];

    const cols = buildMeasurementTemplateColumns(dims, pointGroups, "linear");
    const byDim = (id: string) => cols.filter((c) => c.dimensionId === id);

    expect(byDim("l-s0").map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["l-s0", "101", ""],
    ]);
    expect(byDim("l-s1").map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["l-s1", "102-F1", ""],
    ]);
    expect(byDim("l-m0").map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["l-m0#1", "103-1", "1/3"],
      ["l-m0#2", "103-2", "2/3"],
      ["l-m0#3", "103-3", "3/3"],
    ]);
    // Group members expand individually instead of collapsing to "104-F1~F3"
    expect(byDim("l-mg").map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["l-mg#1", "104-F1", ""],
      ["l-mg#2", "104-F2", ""],
      ["l-mg#3", "104-F3", ""],
    ]);
    // Excess linked points are ignored beyond qty
    expect(byDim("l-me").map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["l-me#1", "105-F1", ""],
      ["l-me#2", "105-F2", ""],
      ["l-me#3", "105-F3", ""],
    ]);
    // Partial linked points restart fallback numbering at -1, -2, -3...
    expect(byDim("l-mp").map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["l-mp#1", "106-F1", ""],
      ["l-mp#2", "106-F2", ""],
      ["l-mp#3", "106-1", "3/5"],
      ["l-mp#4", "106-2", "4/5"],
      ["l-mp#5", "106-3", "5/5"],
    ]);
    // Named set + unnamed set + ungrouped point + fallback -1
    expect(byDim("l-ms").map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["l-ms#1", "107-SlotA", ""],
      ["l-ms#2", "107-F3,F4", ""],
      ["l-ms#3", "107-F5", ""],
      ["l-ms#4", "107-1", "4/4"],
    ]);
    // Unnamed set containing a full PointGroup uses group.name, followed by ungrouped F4
    expect(byDim("l-mgs").map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["l-mgs#1", "108-F1~F3", ""],
      ["l-mgs#2", "108-F4", ""],
    ]);
    // Direct group ID in linkedPointIds expands to member points + fallback -1
    expect(byDim("l-dg").map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["l-dg#1", "109-F1", ""],
      ["l-dg#2", "109-F2", ""],
      ["l-dg#3", "109-F3", ""],
      ["l-dg#4", "109-1", "4/4"],
    ]);

    expect(buildMeasurementColumnsByKind(dims, pointGroups).linear).toEqual(cols);
  });

  it("never appends linked point names for GD&T Form/Profile symbols while preserving other GD&T and non_dimensional rules", () => {
    const f1 = makeDim({ id: "pt-f1", kind: "point", name: "F1" });
    const f2 = makeDim({ id: "pt-f2", kind: "point", name: "F2" });
    const pointGroups: PointGroup[] = [
      {
        id: "grp-1",
        drawingId: "drw-1",
        page: 1,
        name: "F1~F2",
        pointIds: ["pt-f1", "pt-f2"],
      },
    ];

    const formSymbols = [
      "straightness",
      "flatness",
      "circularity",
      "cylindricity",
      "profile_line",
      "profile_surface",
    ] as const;

    const formSingleDims = formSymbols.map((symbol, idx) =>
      makeDim({
        id: `form-1-${symbol}`,
        kind: "gdt",
        name: `${200 + idx}`,
        quantity: 1,
        linkedPointIds: ["pt-f1", "pt-f2"],
        linkedPointSets: [{ id: `s-${symbol}`, name: "PlaneA", pointIds: ["pt-f1", "pt-f2"] }],
        gdt: {
          symbol,
          diameterZone: false,
          tolerance: "0.05",
          materialCondition: "",
          datums: [],
        },
      }),
    );

    const formMultiDims = formSymbols.map((symbol, idx) =>
      makeDim({
        id: `form-2-${symbol}`,
        kind: "gdt",
        name: `${300 + idx}`,
        quantity: 2,
        linkedPointIds: ["pt-f1", "pt-f2"],
        gdt: {
          symbol,
          diameterZone: false,
          tolerance: "0.05",
          materialCondition: "",
          datums: [],
        },
      }),
    );

    const positionMulti = makeDim({
      id: "pos-2",
      kind: "gdt",
      name: "401",
      quantity: 2,
      linkedPointIds: ["pt-f1", "pt-f2"],
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.10",
        materialCondition: "MMC",
        datums: [{ datum: "A", materialCondition: "" }],
      },
    });

    const f3 = makeDim({ id: "pt-f3", kind: "point", name: "F3" });
    const f4 = makeDim({ id: "pt-f4", kind: "point", name: "F4" });

    const positionStandalone = makeDim({
      id: "pos-standalone",
      kind: "gdt",
      name: "402",
      quantity: 2,
      linkedPointIds: ["pt-f3", "pt-f4"],
      gdt: {
        symbol: "perpendicularity",
        diameterZone: false,
        tolerance: "0.05",
        materialCondition: "",
        datums: [{ datum: "A", materialCondition: "" }],
      },
    });

    const nonDimMulti = makeDim({
      id: "nd-2",
      kind: "non_dimensional",
      name: "N2",
      quantity: 2,
      notes: "Torque",
      linkedPointIds: ["pt-f3", "pt-f4"],
    });

    const all = [
      f1,
      f2,
      f3,
      f4,
      ...formSingleDims,
      ...formMultiDims,
      positionMulti,
      positionStandalone,
      nonDimMulti,
    ];
    const byKind = buildMeasurementColumnsByKind(all, pointGroups);

    for (let i = 0; i < formSymbols.length; i += 1) {
      const sCols = byKind.gdt.filter((c) => c.dimensionId === formSingleDims[i].id);
      expect(sCols.map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
        [formSingleDims[i].id, `${200 + i}`, ""],
      ]);

      const mCols = byKind.gdt.filter((c) => c.dimensionId === formMultiDims[i].id);
      expect(mCols.map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
        [`${formMultiDims[i].id}#1`, `${300 + i}-1`, "1/2"],
        [`${formMultiDims[i].id}#2`, `${300 + i}-2`, "2/2"],
      ]);
    }

    const posCols = byKind.gdt.filter((c) => c.dimensionId === "pos-2");
    expect(posCols.map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["pos-2#1", "401-1", "1/2"],
      ["pos-2#2", "401-2", "2/2"],
    ]);

    const perpCols = byKind.gdt.filter((c) => c.dimensionId === "pos-standalone");
    expect(perpCols.map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["pos-standalone#1", "402-1", "F3"],
      ["pos-standalone#2", "402-2", "F4"],
    ]);

    expect(byKind.non_dimensional.map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["nd-2#1", "N2-1", "F3"],
      ["nd-2#2", "N2-2", "F4"],
    ]);
  });

  it("excludes linear-only points, renders Form/unlinked points as 1 column, and supports Position XYZ expansion", () => {
    const ptLinearOnly = makeDim({
      id: "pt-lin",
      kind: "point",
      name: "L1",
      point: { x: "10", y: "20", z: "", datums: [] },
    });
    const ptForm = makeDim({
      id: "pt-form",
      kind: "point",
      name: "F1",
      point: { x: "260.65", y: "25", z: "", datums: ["A"] },
    });
    const ptPos = makeDim({
      id: "pt-pos",
      kind: "point",
      name: "P1",
      point: { x: "12.5", y: "34.0", z: "", datums: ["A", "B"] },
    });
    const ptDual = makeDim({
      id: "pt-dual",
      kind: "point",
      name: "D1",
      point: { x: "5.0", y: "6.0", z: "7.0", datums: [] },
    });
    const ptUnlinked = makeDim({
      id: "pt-free",
      kind: "point",
      name: "U1",
      point: { x: "100", y: "", z: "", datums: ["C"] },
    });

    const linDim = makeDim({
      id: "dim-lin",
      kind: "linear",
      name: "101",
      linkedPointIds: ["pt-lin", "pt-dual"],
    });
    const formDim = makeDim({
      id: "dim-form",
      kind: "gdt",
      name: "201",
      linkedPointIds: ["pt-form"],
      linkedPointSets: [{ id: "set-form", name: "Plane", pointIds: ["pt-form"] }],
      gdt: {
        symbol: "flatness",
        diameterZone: false,
        tolerance: "0.05",
        materialCondition: "",
        datums: [],
      },
    });
    const posDim = makeDim({
      id: "dim-pos",
      kind: "gdt",
      name: "301",
      linkedPointIds: ["pt-pos", "pt-dual"],
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.10",
        materialCondition: "MMC",
        datums: [{ datum: "A", materialCondition: "" }],
      },
    });

    const dims = [
      ptLinearOnly,
      ptForm,
      ptPos,
      ptDual,
      ptUnlinked,
      linDim,
      formDim,
      posDim,
    ];

    // Collapsed by default: L1 excluded; F1, P1, D1, U1 each 1 column
    const collapsed = buildMeasurementTemplateColumns(dims, [], "point");
    expect(collapsed.map((c) => c.key)).toEqual([
      "pt-form",
      "pt-pos",
      "pt-dual",
      "pt-free",
    ]);
    expect(collapsed[0]).toMatchObject({
      headerId: "F1",
      instanceLabel: "",
      isNumeric: true,
      specPrimary: "X:260.65 Y:25",
      specSecondary: "A · 201",
      supportsAxisExpansion: false,
      axesExpanded: false,
    });
    expect(collapsed[1]).toMatchObject({
      headerId: "P1",
      instanceLabel: "",
      isNumeric: true,
      specPrimary: "X:12.5 Y:34.0",
      specSecondary: "A | B · 301",
      supportsAxisExpansion: true,
      axesExpanded: false,
    });
    expect(collapsed[2]).toMatchObject({
      headerId: "D1",
      specPrimary: "X:5.0 Y:6.0 Z:7.0",
      specSecondary: "301",
      supportsAxisExpansion: true,
      axesExpanded: false,
    });
    expect(collapsed[3]).toMatchObject({
      headerId: "U1",
      specPrimary: "X:100",
      specSecondary: "C",
      supportsAxisExpansion: false,
      axesExpanded: false,
    });
    expect(countMeasurementColumnsByKind(dims, []).point).toBe(4);

    // Toggle Position X/Y/Z expansion on pt-pos
    const ds0 = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotationRevisionId: "rev-1",
      type: "fai",
    });
    const dsExpanded = toggleMeasurementPointAxesExpansion(
      ds0,
      "pt-pos",
      "2026-12-02T00:00:00Z",
    );
    expect(dsExpanded.expandedPointAxisIds).toEqual(["pt-pos"]);

    const expanded = buildMeasurementColumnsByKind(
      dims,
      [],
      dsExpanded.expandedPointAxisIds,
    ).point;
    expect(expanded.map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["pt-form", "F1", ""],
      ["pt-pos:x", "P1", "X"],
      ["pt-pos:y", "P1", "Y"],
      ["pt-dual", "D1", ""],
      ["pt-free", "U1", ""],
    ]);
    expect(expanded[1]).toMatchObject({
      specPrimary: "12.5",
      specSecondary: "A | B · 301",
      supportsAxisExpansion: true,
      axesExpanded: true,
    });
    expect(
      countMeasurementColumnsByKind(dims, [], dsExpanded.expandedPointAxisIds)
        .point,
    ).toBe(5);

    // Toggle again collapses pt-pos back to 1 column
    const dsCollapsed = toggleMeasurementPointAxesExpansion(
      dsExpanded,
      "pt-pos",
      "2026-12-02T00:01:00Z",
    );
    expect(dsCollapsed.expandedPointAxisIds).toEqual([]);
    expect(
      buildMeasurementColumnsByKind(dims, [], dsCollapsed.expandedPointAxisIds)
        .point,
    ).toEqual(collapsed);
  });
});

describe("MeasurementDataset lifecycle and grid edits", () => {
  let seq = 0;
  const idFactory = (prefix: string) => `${prefix}-${++seq}`;

  it("creates datasets with unique names, default attribute columns, and supports CRUD", () => {
    seq = 0;
    const ds1 = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotationRevisionId: "rev-1",
      type: "fai",
      idFactory,
      timestamp: "2026-12-01T00:00:00Z",
    });
    expect(ds1.name).toBe("FAI 1");
    expect(ds1.attributeColumns.map((c) => c.name)).toEqual(["Sample ID"]);
    expect(ds1.rows).toHaveLength(1);

    const ds2 = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotationRevisionId: "rev-1",
      type: "cpk",
      existingDatasets: [ds1],
      idFactory,
      timestamp: "2026-12-01T00:01:00Z",
    });
    expect(ds2.name).toBe("CPK 1");
    expect(ds2.attributeColumns.map((c) => c.name)).toEqual(["Sample ID", "Lot / Batch"]);

    const dsWithCav = addMeasurementAttributeColumn(ds1, "Cavity", idFactory);
    expect(dsWithCav.attributeColumns).toHaveLength(2);
    const cavColId = dsWithCav.attributeColumns[1].id;

    const dsRenamed = renameMeasurementAttributeColumn(dsWithCav, cavColId, "Mold Cavity");
    expect(dsRenamed.attributeColumns[1].name).toBe("Mold Cavity");

    const dsInserted = insertMeasurementSampleRows(
      dsRenamed,
      dsRenamed.rows[0].id,
      "below",
      2,
      idFactory,
    );
    expect(dsInserted.rows).toHaveLength(3);

    const dsDupRows = duplicateMeasurementSampleRows(
      dsInserted,
      [dsInserted.rows[0].id],
      idFactory,
    );
    expect(dsDupRows.rows).toHaveLength(4);

    const dsDelRows = deleteMeasurementSampleRows(dsDupRows, [dsDupRows.rows[3].id]);
    expect(dsDelRows.rows).toHaveLength(3);

    const dsClone = duplicateMeasurementDataset(dsDelRows, [ds1, ds2], idFactory);
    expect(dsClone.id).not.toBe(dsDelRows.id);
    expect(dsClone.name).toBe("FAI 1 Copy");
    expect(dsClone.rows).toHaveLength(3);
  });

  it("applies edits to attributes and measurements, evaluates formulas on numeric cells, and auto-expands rows", () => {
    seq = 0;
    const ds = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotationRevisionId: "rev-1",
      type: "general",
      idFactory,
    });
    const cols = buildMeasurementTemplateColumns(
      [
        makeDim({ id: "lin-1", kind: "linear", name: "101" }),
        makeDim({ id: "nd-1", kind: "non_dimensional", name: "N1", notes: "Finish" }),
      ],
      [],
      "linear",
    );
    const nonDimCols = buildMeasurementTemplateColumns(
      [makeDim({ id: "nd-1", kind: "non_dimensional", name: "N1", notes: "Finish" })],
      [],
      "non_dimensional",
    );

    const { nextDataset, changed } = applyMeasurementCellEdits(
      ds,
      cols,
      [
        { row: 0, col: 0, value: "SN-001" },
        { row: 0, col: 1, value: "=10+0.025" },
        { row: 2, col: 0, value: "SN-003" },
        { row: 2, col: 1, value: "10.01" },
      ],
      idFactory,
    );

    expect(changed).toBe(true);
    expect(nextDataset.rows).toHaveLength(3);
    const attrId = nextDataset.attributeColumns[0].id;
    expect(nextDataset.rows[0].attributes[attrId]).toBe("SN-001");
    expect(nextDataset.rows[0].values["lin-1"]).toBe("10.025");
    expect(nextDataset.rows[2].attributes[attrId]).toBe("SN-003");
    expect(nextDataset.rows[2].values["lin-1"]).toBe("10.01");

    // Non-dimensional cells do not evaluate formulas
    const { nextDataset: ndDataset } = applyMeasurementCellEdits(
      nextDataset,
      nonDimCols,
      [{ row: 0, col: 1, value: "=PASS" }],
      idFactory,
    );
    expect(ndDataset.rows[0].values["nd-1"]).toBe("=PASS");

    // Deleting attribute column cleans row attribute map
    const afterDeleteAttr = deleteMeasurementAttributeColumn(ndDataset, attrId);
    expect(afterDeleteAttr.attributeColumns).toHaveLength(0);
    expect(afterDeleteAttr.rows[0].attributes[attrId]).toBeUndefined();
  });

  it("changes dataset type while preserving rows, attribute columns, and metadata, and no-ops when unchanged", () => {
    seq = 0;
    const initial = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotationRevisionId: "rev-1",
      type: "fai",
      name: "First Article",
      idFactory,
      timestamp: "2026-12-01T00:00:00Z",
    });
    const withData = applyMeasurementCellEdits(
      addMeasurementAttributeColumn(initial, "Cavity", idFactory, "2026-12-01T00:01:00Z"),
      [
        ...buildMeasurementTemplateColumns(
          [makeDim({ id: "lin-1", kind: "linear", name: "101" })],
          [],
          "linear",
        ),
      ],
      [
        { row: 0, col: 0, value: "S-01" },
        { row: 0, col: 1, value: "Cav-A" },
        { row: 0, col: 2, value: "10.02" },
      ],
      idFactory,
      "2026-12-01T00:02:00Z",
    ).nextDataset;

    // No-op when type is identical (returns exact same object reference)
    const same = changeMeasurementDatasetType(withData, "fai", "2026-12-01T00:05:00Z");
    expect(same).toBe(withData);

    // fai -> cpk
    const asCpk = changeMeasurementDatasetType(withData, "cpk", "2026-12-01T00:10:00Z");
    expect(asCpk).not.toBe(withData);
    expect(asCpk.type).toBe("cpk");
    expect(asCpk.updatedAt).toBe("2026-12-01T00:10:00Z");
    expect(asCpk.id).toBe(withData.id);
    expect(asCpk.name).toBe("First Article");
    expect(asCpk.drawingId).toBe("drw-1");
    expect(asCpk.annotationRevisionId).toBe("rev-1");
    expect(asCpk.createdAt).toBe("2026-12-01T00:00:00Z");
    expect(asCpk.attributeColumns).toBe(withData.attributeColumns);
    expect(asCpk.rows).toBe(withData.rows);

    // cpk -> general
    const asGeneral = changeMeasurementDatasetType(asCpk, "general", "2026-12-01T00:20:00Z");
    expect(asGeneral.type).toBe("general");
    expect(asGeneral.updatedAt).toBe("2026-12-01T00:20:00Z");
    expect(asGeneral.id).toBe(withData.id);
    expect(asGeneral.name).toBe("First Article");
    expect(asGeneral.attributeColumns).toBe(withData.attributeColumns);
    expect(asGeneral.rows).toBe(withData.rows);
    expect(asGeneral.rows[0].values["lin-1"]).toBe("10.02");
  });

  it("reorders attribute columns forward/backward while preserving row attribute values and ignoring invalid indices", () => {
    seq = 0;
    let ds = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotationRevisionId: "rev-1",
      type: "cpk",
      idFactory,
      timestamp: "2026-12-01T00:00:00Z",
    });
    ds = addMeasurementAttributeColumn(ds, "Cavity", idFactory, "2026-12-01T00:01:00Z");
    const [colA, colB, colC] = ds.attributeColumns;

    const { nextDataset } = applyMeasurementCellEdits(
      ds,
      [],
      [
        { row: 0, col: 0, value: "S-01" },
        { row: 0, col: 1, value: "LOT-9" },
        { row: 0, col: 2, value: "CAV-2" },
        { row: 1, col: 0, value: "S-02" },
        { row: 1, col: 2, value: "CAV-4" },
      ],
      idFactory,
      "2026-12-01T00:02:00Z",
    );

    // Forward move: 0 -> 2 ([A, B, C] => [B, C, A])
    const movedForward = reorderMeasurementAttributeColumns(
      nextDataset,
      0,
      2,
      "2026-12-01T00:03:00Z",
    );
    expect(movedForward.attributeColumns.map((c) => c.id)).toEqual([
      colB.id,
      colC.id,
      colA.id,
    ]);
    expect(movedForward.updatedAt).toBe("2026-12-01T00:03:00Z");
    expect(movedForward.rows[0].attributes).toEqual({
      [colA.id]: "S-01",
      [colB.id]: "LOT-9",
      [colC.id]: "CAV-2",
    });
    expect(movedForward.rows[1].attributes).toEqual({
      [colA.id]: "S-02",
      [colC.id]: "CAV-4",
    });
    expect(getMeasurementGridCellValue(movedForward.rows[0], 0, movedForward.attributeColumns, [])).toBe("LOT-9");
    expect(getMeasurementGridCellValue(movedForward.rows[0], 1, movedForward.attributeColumns, [])).toBe("CAV-2");
    expect(getMeasurementGridCellValue(movedForward.rows[0], 2, movedForward.attributeColumns, [])).toBe("S-01");

    // Backward move: 2 -> 0 ([B, C, A] => [A, B, C])
    const movedBackward = reorderMeasurementAttributeColumns(
      movedForward,
      2,
      0,
      "2026-12-01T00:04:00Z",
    );
    expect(movedBackward.attributeColumns.map((c) => c.id)).toEqual([
      colA.id,
      colB.id,
      colC.id,
    ]);
    expect(movedBackward.updatedAt).toBe("2026-12-01T00:04:00Z");
    expect(movedBackward.rows[0].attributes).toEqual(nextDataset.rows[0].attributes);

    // Same-index and out-of-bounds / non-integer moves are no-ops returning same reference
    expect(reorderMeasurementAttributeColumns(movedBackward, 1, 1)).toBe(movedBackward);
    expect(reorderMeasurementAttributeColumns(movedBackward, -1, 1)).toBe(movedBackward);
    expect(reorderMeasurementAttributeColumns(movedBackward, 0, 3)).toBe(movedBackward);
    expect(reorderMeasurementAttributeColumns(movedBackward, 3, 0)).toBe(movedBackward);
    expect(reorderMeasurementAttributeColumns(movedBackward, 0, -1)).toBe(movedBackward);
    expect(reorderMeasurementAttributeColumns(movedBackward, 0.5, 1)).toBe(movedBackward);
  });

  it("finds locked reviews for a part and measurement references for reviews/drawings", () => {
    const part: Part = {
      id: "part-1",
      parentId: null,
      name: "Housing",
      partNumber: "PN-1",
      revision: "A",
      notes: "",
      drawingIds: ["drw-1"],
      latestDrawingId: "drw-1",
    };
    const drawings: DrawingEntry[] = [
      {
        id: "drw-1",
        version: "Rev A",
        filename: "housing.pdf",
        archivePath: "drawings/drw-1.pdf",
        pageCount: 1,
        annotationRevisions: [
          { id: "rev-1", name: "Review 1", createdAt: "2026-12-01T00:00:00Z", locked: true, lockedAt: "2026-12-01T01:00:00Z" },
          { id: "rev-2", name: "Review 2", createdAt: "2026-12-01T02:00:00Z", locked: false },
        ],
        latestAnnotationRevisionId: "rev-2",
      },
    ];
    const dims = [makeDim({ id: "d1", drawingId: "drw-1", annotationRevisionId: "rev-1" })];
    const locked = findLockedReviewsForPart(part, drawings, dims);
    expect(locked).toHaveLength(1);
    expect(locked[0].revisionId).toBe("rev-1");
    expect(locked[0].dimensionCount).toBe(1);

    const ds = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotationRevisionId: "rev-1",
      type: "fai",
    });
    expect(findMeasurementDatasetsForReview([ds], "drw-1", "rev-1")).toHaveLength(1);
    expect(findMeasurementDatasetsForReview([ds], "drw-1", "rev-2")).toHaveLength(0);
    expect(findMeasurementDatasetsForDrawing([ds], "drw-1")).toHaveLength(1);

    // Renaming the locked review automatically updates all Measurement lookup metadata
    const renamed = renameAnnotationRevision(
      drawings,
      "drw-1",
      "rev-1",
      "FAI Golden Rev",
    );
    expect(renamed.status).toBe("renamed");
    if (renamed.status === "renamed") {
      const updatedLocked = findLockedReviewsForPart(part, renamed.drawings, dims);
      expect(updatedLocked).toHaveLength(1);
      expect(updatedLocked[0].revisionName).toBe("FAI Golden Rev");
      const meta = resolveRevisionById(
        renamed.drawings,
        ds.drawingId,
        ds.annotationRevisionId,
      );
      expect(meta?.revision.name).toBe("FAI Golden Rev");
    }
  });
});
