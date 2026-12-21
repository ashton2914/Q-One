import { describe, expect, it } from "vitest";
import type {
  Dimension,
  DrawingEntry,
  MeasurementDataset,
  Part,
  PointGroup,
} from "../../types/project";
import {
  addMeasurementAttributeColumn,
  applyMeasurementCellEdits,
  buildMeasurementColumnsByKind,
  buildMeasurementColumnsByTab,
  buildMeasurementHeaderLabels,
  buildMeasurementSelectionTsv,
  buildMeasurementTemplateColumns,
  changeMeasurementDatasetType,
  countMeasurementColumnsByKind,
  createMeasurementDataset,
  deleteMeasurementAttributeColumn,
  deleteMeasurementSampleRows,
  duplicateMeasurementDataset,
  duplicateMeasurementSampleRows,
  findLockedAnnotsetsForPart,
  findMeasurementDatasetsForDrawing,
  findMeasurementDatasetsForAnnotset,
  findSupplementalColumnKeysForDimension,
  getMeasurementGridCellValue,
  getMeasurementViewTabs,
  insertMeasurementSampleRows,
  normalizeBooleanMeasurementValue,
  normalizeMeasurementViewTab,
  previewMeasurementDatasetRebind,
  rebindMeasurementDatasetToAnnotset,
  renameMeasurementAttributeColumn,
  reorderMeasurementAttributeColumns,
  resolveAnnotsetById,
  setMeasurementRequirementColumnMode,
} from "../measurements";
import { renameAnnotset } from "../annotsets";

function makeDim(overrides: Partial<Dimension> & { id: string }): Dimension {
  return {
    drawingId: "drw-1",
    annotsetId: "rev-1",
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
      kind: "requirement",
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

    const nonDimCols = buildMeasurementTemplateColumns(allDims, pointGroups, "requirement");
    expect(nonDimCols).toHaveLength(1);
    expect(nonDimCols[0].specPrimary).toBe("Anodize Black Matte");
    expect(nonDimCols[0].isNumeric).toBe(true);

    const pointCols = buildMeasurementTemplateColumns(allDims, pointGroups, "point");
    // Linear-linked (P1, P2) and unlinked (P3) points are excluded;
    // unlinked Position GD&T (201, qty=2) emits fixed X/Y/Z (3 cols per instance = 6 cols).
    expect(pointCols.map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["gdt-1#1:x", "201-1", "X"],
      ["gdt-1#1:y", "201-1", "Y"],
      ["gdt-1#1:z", "201-1", "Z"],
      ["gdt-1#2:x", "201-2", "X"],
      ["gdt-1#2:y", "201-2", "Y"],
      ["gdt-1#2:z", "201-2", "Z"],
    ]);
    expect(pointCols[0].specPrimary).toContain("Ø0.05");
    expect(pointCols[0].specSecondary).toContain("A | B");
    expect(pointCols[0].isNumeric).toBe(true);

    expect(countMeasurementColumnsByKind(allDims, pointGroups)).toEqual({
      linear: 3,
      gdt: 2,
      requirement: 1,
      point: 6,
    });

    const grouped = buildMeasurementColumnsByKind(allDims, pointGroups);
    expect(grouped.linear).toEqual(linearCols);
    expect(grouped.gdt).toEqual(gdtCols);
    expect(grouped.requirement).toEqual(nonDimCols);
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
      kind: "requirement",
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

    expect(byKind.requirement.map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["nd-2#1", "N2-1", "F3"],
      ["nd-2#2", "N2-2", "F4"],
    ]);
  });

  it("includes only GD&T-linked points and fixed Position X/Y/Z columns in Supplemental tab", () => {
    const ptLinearOnly = makeDim({
      id: "pt-lin",
      kind: "point",
      name: "L1",
      point: { x: "10", y: "20", z: "", datums: [] },
    });
    const ptNonDimOnly = makeDim({
      id: "pt-nd",
      kind: "point",
      name: "N1",
      point: { x: "30", y: "40", z: "", datums: [] },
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
    const nonDim = makeDim({
      id: "dim-nd",
      kind: "requirement",
      name: "501",
      notes: "Visual",
      linkedPointIds: ["pt-nd"],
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
    const posLinkedDim = makeDim({
      id: "dim-pos-linked",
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
    const posUnlinkedSingle = makeDim({
      id: "dim-pos-single",
      kind: "gdt",
      name: "302",
      quantity: 1,
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.08",
        materialCondition: "",
        datums: [{ datum: "B", materialCondition: "" }],
      },
    });

    const dims = [
      ptLinearOnly,
      ptNonDimOnly,
      ptForm,
      ptPos,
      ptDual,
      ptUnlinked,
      linDim,
      nonDim,
      formDim,
      posLinkedDim,
      posUnlinkedSingle,
    ];

    const supplemental = buildMeasurementTemplateColumns(dims, [], "point");
    // Expected:
    // - L1 (linear-only), N1 (non-dim-only), U1 (unlinked): excluded
    // - F1 (flatness GD&T): 1 offset column
    // - P1 (position GD&T, even with empty z): fixed 3 columns X, Y, Z
    // - D1 (linear + position GD&T): fixed 3 columns X, Y, Z referencing only 301
    // - 302 (unlinked position GD&T qty=1): fixed 3 columns X, Y, Z
    expect(supplemental.map((c) => [c.key, c.headerId, c.instanceLabel])).toEqual([
      ["pt-form", "201: F1", ""],
      ["pt-pos:x", "301: P1", "X"],
      ["pt-pos:y", "301: P1", "Y"],
      ["pt-pos:z", "301: P1", "Z"],
      ["pt-dual:x", "301: D1", "X"],
      ["pt-dual:y", "301: D1", "Y"],
      ["pt-dual:z", "301: D1", "Z"],
      ["dim-pos-single:x", "302", "X"],
      ["dim-pos-single:y", "302", "Y"],
      ["dim-pos-single:z", "302", "Z"],
    ]);

    expect(supplemental[0]).toMatchObject({
      specPrimary: "X:260.65 Y:25",
      specSecondary: "A",
      isNumeric: true,
    });
    expect(supplemental[1]).toMatchObject({
      specPrimary: "12.5",
      specSecondary: "A | B",
    });
    expect(supplemental[3]).toMatchObject({
      specPrimary: "—",
      specSecondary: "A | B",
    });
    expect(supplemental[4]).toMatchObject({
      specPrimary: "5.0",
      specSecondary: "",
    });
    expect(supplemental[7]).toMatchObject({
      specPrimary: "⌖ Ø0.08",
      specSecondary: "B",
    });

    expect(countMeasurementColumnsByKind(dims, []).point).toBe(10);
    expect(buildMeasurementColumnsByKind(dims, []).point).toEqual(supplemental);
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
      annotsetId: "rev-1",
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
      annotsetId: "rev-1",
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
      annotsetId: "rev-1",
      type: "general",
      idFactory,
    });
    const cols = buildMeasurementTemplateColumns(
      [
        makeDim({ id: "lin-1", kind: "linear", name: "101" }),
        makeDim({ id: "nd-1", kind: "requirement", name: "N1", notes: "Finish" }),
      ],
      [],
      "linear",
    );
    const nonDimCols = buildMeasurementTemplateColumns(
      [makeDim({ id: "nd-1", kind: "requirement", name: "N1", notes: "Finish" })],
      [],
      "requirement",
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
      annotsetId: "rev-1",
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
    expect(asCpk.annotsetId).toBe("rev-1");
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
      annotsetId: "rev-1",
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

  it("finds locked annotsets for a part and measurement references for annotsets/drawings", () => {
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
        annotsets: [
          { id: "rev-1", name: "Annotset 1", createdAt: "2026-12-01T00:00:00Z", locked: true, lockedAt: "2026-12-01T01:00:00Z" },
          { id: "rev-2", name: "Annotset 2", createdAt: "2026-12-01T02:00:00Z", locked: false },
        ],
        latestAnnotsetId: "rev-2",
      },
    ];
    const dims = [makeDim({ id: "d1", drawingId: "drw-1", annotsetId: "rev-1" })];
    const locked = findLockedAnnotsetsForPart(part, drawings, dims);
    expect(locked).toHaveLength(1);
    expect(locked[0].annotsetId).toBe("rev-1");
    expect(locked[0].dimensionCount).toBe(1);

    const ds = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "rev-1",
      type: "fai",
    });
    expect(findMeasurementDatasetsForAnnotset([ds], "drw-1", "rev-1")).toHaveLength(1);
    expect(findMeasurementDatasetsForAnnotset([ds], "drw-1", "rev-2")).toHaveLength(0);
    expect(findMeasurementDatasetsForDrawing([ds], "drw-1")).toHaveLength(1);

    // Renaming the locked annotset automatically updates all Measurement lookup metadata
    const renamed = renameAnnotset(
      drawings,
      "drw-1",
      "rev-1",
      "FAI Golden Rev",
    );
    expect(renamed.status).toBe("renamed");
    if (renamed.status === "renamed") {
      const updatedLocked = findLockedAnnotsetsForPart(part, renamed.drawings, dims);
      expect(updatedLocked).toHaveLength(1);
      expect(updatedLocked[0].annotsetName).toBe("FAI Golden Rev");
      const meta = resolveAnnotsetById(
        renamed.drawings,
        ds.drawingId,
        ds.annotsetId,
      );
      expect(meta?.annotset.name).toBe("FAI Golden Rev");
    }
  });

  it("previews annotset rebinding across cloned IDs and creates a non-destructive rebound copy", () => {
    let localSeq = 0;
    const idFactory = (prefix: string) => `${prefix}-${++localSeq}`;

    // Source review (rev-1 on drw-1):
    // - 101: linear 10.00 ±0.05 (unchanged in target, fresh id)
    // - 102: linear 20.00 ±0.10, qty 2 (modified nominal 20.50 and qty reduced to 1 in target)
    // - 103: linear 5.00 ±0.02 (removed in target, has 2 populated sample cells)
    // - P1: point (x=1, y=2) (unchanged on page 1, fresh id; moved to page 2 in fallback test too)
    // - G1: GD&T flatness 0.05 (unchanged)
    const srcDims: Dimension[] = [
      makeDim({ id: "s-101", drawingId: "drw-1", annotsetId: "rev-1", page: 1, name: "101", nominal: "10.00", upperTol: "0.05", lowerTol: "0.05" }),
      makeDim({ id: "s-102", drawingId: "drw-1", annotsetId: "rev-1", page: 1, name: "102", quantity: 2, nominal: "20.00", upperTol: "0.10", lowerTol: "0.10" }),
      makeDim({ id: "s-103", drawingId: "drw-1", annotsetId: "rev-1", page: 1, name: "103", nominal: "5.00", upperTol: "0.02", lowerTol: "0.02" }),
      makeDim({ id: "s-p1", drawingId: "drw-1", annotsetId: "rev-1", page: 1, kind: "point", name: "P1", point: { x: "1.0", y: "2.0", z: "", datums: ["A"] } }),
      makeDim({ id: "s-g1", drawingId: "drw-1", annotsetId: "rev-1", page: 1, kind: "gdt", name: "G1", gdt: { symbol: "flatness", diameterZone: false, tolerance: "0.05", materialCondition: "", datums: [] } }),
      makeDim({ id: "s-pos", drawingId: "drw-1", annotsetId: "rev-1", page: 1, kind: "gdt", name: "G2", linkedPointIds: ["s-p1"], gdt: { symbol: "position", diameterZone: true, tolerance: "0.10", materialCondition: "", datums: [{ datum: "A", materialCondition: "" }] } }),
    ];

    // Target review (rev-2 on drw-2, simulating cloned fresh dim IDs + spec edits):
    // - t-101 matches s-101 (same)
    // - t-102 matches s-102 (modified Nominal & Qty; 102-1 mapped, 102-2 removed)
    // - s-103 removed
    // - t-104 added (new linear dim)
    // - t-p1 matches s-p1 via unique (kind, normId(name)) fallback even though page changed 1 -> 2, and Z target changed "" -> "3.0"
    // - t-g1 matches s-g1 (modified tolerance 0.05 -> 0.03)
    // - t-pos matches s-pos (unchanged)
    const tgtDims: Dimension[] = [
      makeDim({ id: "t-101", drawingId: "drw-2", annotsetId: "rev-2", page: 1, name: "101", nominal: "10.00", upperTol: "0.05", lowerTol: "0.05" }),
      makeDim({ id: "t-102", drawingId: "drw-2", annotsetId: "rev-2", page: 1, name: " 102 ", quantity: 1, nominal: "20.50", upperTol: "0.10", lowerTol: "0.10" }),
      makeDim({ id: "t-104", drawingId: "drw-2", annotsetId: "rev-2", page: 1, name: "104", nominal: "12.00", upperTol: "0.05", lowerTol: "0.05" }),
      makeDim({ id: "t-p1", drawingId: "drw-2", annotsetId: "rev-2", page: 2, kind: "point", name: "P1", point: { x: "1.0", y: "2.0", z: "3.0", datums: ["A"] } }),
      makeDim({ id: "t-g1", drawingId: "drw-2", annotsetId: "rev-2", page: 1, kind: "gdt", name: "G1", gdt: { symbol: "flatness", diameterZone: false, tolerance: "0.03", materialCondition: "", datums: [] } }),
      makeDim({ id: "t-pos", drawingId: "drw-2", annotsetId: "rev-2", page: 1, kind: "gdt", name: "G2", linkedPointIds: ["t-p1"], gdt: { symbol: "position", diameterZone: true, tolerance: "0.10", materialCondition: "", datums: [{ datum: "A", materialCondition: "" }] } }),
    ];

    const allDims = [...srcDims, ...tgtDims];
    const baseDs = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "rev-1",
      type: "fai",
      name: "FAI 1",
      initialRowCount: 2,
      idFactory,
      timestamp: "2026-12-01T00:00:00Z",
    });
    const attrId = baseDs.attributeColumns[0].id;
    const sourceDataset: MeasurementDataset = {
      ...baseDs,
      rows: [
        {
          id: baseDs.rows[0].id,
          attributes: { [attrId]: "S-01" },
          values: {
            "s-101": "10.01",
            "s-102#1": "20.02",
            "s-102#2": "20.03",
            "s-103": "5.01",
            "s-p1:x": "1.02",
            "s-g1": "0.02",
          },
        },
        {
          id: baseDs.rows[1].id,
          attributes: { [attrId]: "S-02" },
          values: {
            "s-101": "10.02",
            "s-103": "4.99",
          },
        },
      ],
    };

    const preview = previewMeasurementDatasetRebind({
      dataset: sourceDataset,
      dimensions: allDims,
      pointGroups: [],
      targetDrawingId: "drw-2",
      targetRevisionId: "rev-2",
    });

    // Key mapping: s-101 -> t-101, s-102#1 -> t-102, s-p1:x/y/z -> t-p1:x/y/z, s-g1 -> t-g1, s-pos -> t-pos
    expect(preview.keyMapping).toEqual({
      "s-101": "t-101",
      "s-102#1": "t-102",
      "s-p1:x": "t-p1:x",
      "s-p1:y": "t-p1:y",
      "s-p1:z": "t-p1:z",
      "s-g1": "t-g1",
      "s-pos": "t-pos",
    });

    // Added: t-104 (linear) => 1
    expect(preview.addedCount).toBe(1);
    expect(preview.addedColumns.map((c) => c.key)).toEqual(["t-104"]);

    // Modified: 102-1 -> 102 (Nominal/Qty), P1:X/Y/Z (Page / Target), G1 (GD&T)
    expect(preview.modifiedCount).toBe(5);
    const mod102 = preview.modifiedColumns.find((m) => m.newCol.key === "t-102");
    expect(mod102).toBeDefined();
    expect(mod102?.changedFields).toEqual(expect.arrayContaining(["Nominal", "Qty"]));
    expect(mod102?.populatedCellCount).toBe(1);

    const modG1 = preview.modifiedColumns.find((m) => m.newCol.key === "t-g1");
    expect(modG1?.changedFields).toContain("GD&T");
    expect(modG1?.populatedCellCount).toBe(1);

    // Removed: s-102#2 (1 cell), s-103 (2 cells) => 2 columns, 3 deleted cells
    expect(preview.removedCount).toBe(2);
    expect(preview.removedColumns.map((r) => r.oldCol.key)).toEqual(["s-102#2", "s-103"]);
    expect(preview.removedColumns.find((r) => r.oldCol.key === "s-103")?.populatedCellCount).toBe(2);

    // Cells:
    // Preserved (in keyMapping): s-101 (2) + s-102#1 (1) + s-p1:x (1) + s-g1 (1) = 5
    // Affected (subset of preserved on modified columns): s-102#1 (1) + s-p1:x (1) + s-g1 (1) = 3
    // Deleted: s-102#2 (1) + s-103 (2) = 3
    expect(preview.preservedCellCount).toBe(5);
    expect(preview.affectedCellCount).toBe(3);
    expect(preview.deletedCellCount).toBe(3);

    // Non-destructive rebound copy
    const rebound = rebindMeasurementDatasetToAnnotset({
      source: sourceDataset,
      targetDrawingId: "drw-2",
      targetAnnotsetId: "rev-2",
      preview,
      existingDatasets: [sourceDataset],
      name: "FAI 1",
      idFactory,
      timestamp: "2026-12-02T00:00:00Z",
    });

    expect(rebound.id).not.toBe(sourceDataset.id);
    expect(rebound.name).toBe("FAI 1 (2)");
    expect(rebound.drawingId).toBe("drw-2");
    expect(rebound.annotsetId).toBe("rev-2");
    expect(rebound.type).toBe("fai");
    expect(rebound.attributeColumns).toHaveLength(1);
    expect(rebound.attributeColumns[0].id).not.toBe(attrId);
    expect(rebound.attributeColumns[0].name).toBe("Sample ID");
    expect(rebound.rows).toHaveLength(2);
    expect(rebound.rows[0].id).not.toBe(sourceDataset.rows[0].id);
    expect(rebound.rows[0].attributes[rebound.attributeColumns[0].id]).toBe("S-01");
    expect(rebound.rows[0].values).toEqual({
      "t-101": "10.01",
      "t-102": "20.02",
      "t-p1:x": "1.02",
      "t-g1": "0.02",
    });
    expect(rebound.rows[1].values).toEqual({
      "t-101": "10.02",
    });

    // Source dataset remains completely untouched
    expect(sourceDataset.drawingId).toBe("drw-1");
    expect(sourceDataset.annotsetId).toBe("rev-1");
    expect(sourceDataset.rows[0].values["s-103"]).toBe("5.01");
  });

  it("builds 1-row and 2-row measurement header labels and TSV exports for partial or full selections", () => {
    seq = 0;
    let ds = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "rev-1",
      type: "cpk",
      idFactory,
    });
    const gdtDim = makeDim({
      id: "gdt-1",
      kind: "gdt",
      name: "201",
      unit: "",
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.05",
        materialCondition: "MMC",
        datums: [{ datum: "A", materialCondition: "" }],
      },
    });
    const measCols = buildMeasurementTemplateColumns(
      [
        makeDim({
          id: "lin-1",
          kind: "linear",
          name: "101",
          nominal: "25.00",
          upperTol: "0.10",
          lowerTol: "0.10",
          unit: "mm",
        }),
      ],
      [],
      "linear",
    ).concat(buildMeasurementTemplateColumns([gdtDim], [], "gdt"));

    const { nextDataset } = applyMeasurementCellEdits(
      ds,
      measCols,
      [
        { row: 0, col: 0, value: "S-01" },
        { row: 0, col: 1, value: "LOT-A" },
        { row: 0, col: 2, value: "25.02" },
        { row: 0, col: 3, value: "0.03" },
        { row: 1, col: 0, value: "S-02" },
        { row: 1, col: 1, value: "LOT-B" },
        { row: 1, col: 2, value: "24.98" },
        { row: 1, col: 3, value: "0.02" },
      ],
      idFactory,
    );
    ds = nextDataset;

    // 1-row header labels
    expect(buildMeasurementHeaderLabels(ds.attributeColumns, measCols, false)).toEqual([
      ["Sample ID", "Lot / Batch", "101", "201"],
    ]);

    // 2-row header + spec labels (attribute columns get empty spec cell in row 2)
    expect(buildMeasurementHeaderLabels(ds.attributeColumns, measCols, true)).toEqual([
      ["Sample ID", "Lot / Batch", "101", "201"],
      ["", "", "25.00 ±0.10 mm", "⌖ Ø0.05Ⓜ A"],
    ]);

    // Values only ("none")
    expect(
      buildMeasurementSelectionTsv({
        rows: ds.rows,
        attributeColumns: ds.attributeColumns,
        measurementColumns: measCols,
        rowIndices: [0, 1],
        colIndices: [1, 2],
        headerMode: "none",
      }),
    ).toBe("LOT-A\t25.02\nLOT-B\t24.98");

    // Partial slice spanning last attribute column + first measurement column with 1-row headers
    expect(
      buildMeasurementSelectionTsv({
        rows: ds.rows,
        attributeColumns: ds.attributeColumns,
        measurementColumns: measCols,
        rowIndices: [0, 1],
        colIndices: [1, 2],
        headerMode: "headers",
      }),
    ).toBe("Lot / Batch\t101\nLOT-A\t25.02\nLOT-B\t24.98");

    // Partial slice spanning attribute + both measurement columns with 2-row headers & specs
    expect(
      buildMeasurementSelectionTsv({
        rows: ds.rows,
        attributeColumns: ds.attributeColumns,
        measurementColumns: measCols,
        rowIndices: [1],
        colIndices: [1, 2, 3],
        headerMode: "headers_and_specs",
      }),
    ).toBe(
      "Lot / Batch\t101\t201\n\t25.00 ±0.10 mm\t⌖ Ø0.05Ⓜ A\nLOT-B\t24.98\t0.02",
    );

    // Empty selection returns empty string
    expect(
      buildMeasurementSelectionTsv({
        rows: ds.rows,
        attributeColumns: ds.attributeColumns,
        measurementColumns: measCols,
        rowIndices: [],
        colIndices: [0],
        headerMode: "headers",
      }),
    ).toBe("");
  });

  it("supports text, numeric, and boolean input modes on non_dimensional columns", () => {
    expect(normalizeBooleanMeasurementValue("")).toBe("");
    expect(normalizeBooleanMeasurementValue("  ")).toBe("");
    for (const token of ["true", "1", "yes", "Y", "PASS", "ok", "✓", "合格", "是"]) {
      expect(normalizeBooleanMeasurementValue(token)).toBe("PASS");
    }
    for (const token of ["false", "0", "no", "N", "FAIL", "ng", "✗", "不合格", "否"]) {
      expect(normalizeBooleanMeasurementValue(token)).toBe("FAIL");
    }
    expect(normalizeBooleanMeasurementValue("maybe")).toBeNull();
    expect(normalizeBooleanMeasurementValue("12.5")).toBeNull();

    const ndText = makeDim({
      id: "nd-text",
      kind: "requirement",
      name: "N1",
      notes: "Visual Finish",
    });
    const ndNum = makeDim({
      id: "nd-num",
      kind: "requirement",
      name: "N2",
      notes: "Roughness Ra",
    });
    const ndBool = makeDim({
      id: "nd-bool",
      kind: "requirement",
      name: "N3",
      notes: "Go/No-Go Gauge",
    });

    const ds0 = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "rev-1",
      type: "general",
    });
    const ds1 = setMeasurementRequirementColumnMode(ds0, "nd-text", "text", "2026-12-02T00:00:00Z");
    const ds2 = setMeasurementRequirementColumnMode(ds1, "nd-bool", "boolean", "2026-12-02T00:01:00Z");
    expect(ds2.requirementColumnModes).toEqual({
      "nd-text": "text",
      "nd-bool": "boolean",
    });

    const cols = buildMeasurementColumnsByKind(
      [ndText, ndNum, ndBool],
      [],
      ds2.requirementColumnModes,
    ).requirement;
    expect(cols.map((c) => [c.key, c.inputMode, c.isNumeric])).toEqual([
      ["nd-text", "text", false],
      ["nd-num", "numeric", true],
      ["nd-bool", "boolean", false],
    ]);
    expect(
      buildMeasurementTemplateColumns(
        [ndText, ndNum, ndBool],
        [],
        "requirement",
        ds2.requirementColumnModes,
      ),
    ).toEqual(cols);

    // Apply edits: attr col is 0, nd-text is 1, nd-num is 2, nd-bool is 3
    const { nextDataset: edited } = applyMeasurementCellEdits(ds2, cols, [
      { row: 0, col: 1, value: "=PASS" },
      { row: 0, col: 2, value: "=1.6+0.2" },
      { row: 0, col: 3, value: "合格" },
      { row: 1, col: 3, value: "ng" },
      { row: 2, col: 3, value: "invalid-token" },
    ]);

    expect(edited.rows[0].values["nd-text"]).toBe("=PASS");
    expect(edited.rows[0].values["nd-num"]).toBe("1.8");
    expect(edited.rows[0].values["nd-bool"]).toBe("PASS");
    expect(edited.rows[1].values["nd-bool"]).toBe("FAIL");
    expect(edited.rows[2].values["nd-bool"]).toBeUndefined();

    // Clear boolean cell
    const { nextDataset: cleared } = applyMeasurementCellEdits(edited, cols, [
      { row: 0, col: 3, value: "" },
    ]);
    expect(cleared.rows[0].values["nd-bool"]).toBeUndefined();

    // Duplicate clones requirementColumnModes cleanly
    const dup = duplicateMeasurementDataset(cleared, [cleared]);
    expect(dup.requirementColumnModes).toEqual({
      "nd-text": "text",
      "nd-bool": "boolean",
    });
    expect(dup.requirementColumnModes).not.toBe(cleared.requirementColumnModes);

    // Reverting to default "numeric" removes the key and clears requirementColumnModes when empty
    const dsBack1 = setMeasurementRequirementColumnMode(ds2, "nd-text", "numeric");
    const dsBack2 = setMeasurementRequirementColumnMode(dsBack1, "nd-bool", "numeric");
    expect(dsBack2.requirementColumnModes).toBeUndefined();
  });

  it("normalizes legacy and current measurement view tabs", () => {
    expect(normalizeMeasurementViewTab("scope")).toBe("scope");
    expect(normalizeMeasurementViewTab("summary")).toBe("summary");
    expect(normalizeMeasurementViewTab("supplemental")).toBe("supplemental");
    expect(normalizeMeasurementViewTab("point")).toBe("supplemental");
    expect(normalizeMeasurementViewTab("dimensions")).toBe("dimensions");
    expect(normalizeMeasurementViewTab("linear")).toBe("dimensions");
    expect(normalizeMeasurementViewTab("gdt")).toBe("dimensions");
    expect(normalizeMeasurementViewTab("requirement")).toBe("dimensions");
    expect(normalizeMeasurementViewTab(undefined)).toBe("dimensions");
    expect(normalizeMeasurementViewTab("unknown")).toBe("dimensions");
  });

  it("exposes summary tab only for cpk datasets", () => {
    expect(getMeasurementViewTabs("cpk")).toEqual([
      "scope",
      "dimensions",
      "supplemental",
      "summary",
    ]);
    expect(getMeasurementViewTabs("fai")).toEqual([
      "scope",
      "dimensions",
      "supplemental",
    ]);
    expect(getMeasurementViewTabs("general")).toEqual([
      "scope",
      "dimensions",
      "supplemental",
    ]);
  });

  it("merges linear, gdt, and non_dimensional sorted naturally by dimension ID and preserves supplemental", () => {
    const dim10 = makeDim({
      id: "d10",
      balloonNumber: 10,
      name: "10",
      kind: "linear",
      nominal: "10.0",
    });
    const dim2 = makeDim({
      id: "d2",
      balloonNumber: 2,
      name: "2",
      kind: "linear",
      nominal: "2.0",
    });
    const dim1 = makeDim({
      id: "d1",
      balloonNumber: 1,
      name: "1",
      kind: "gdt",
      gdt: {
        symbol: "position",
        tolerance: "0.05",
        diameterZone: true,
        materialCondition: "MMC",
        datums: [{ datum: "A", materialCondition: "" }],
      },
    });
    const dim3 = makeDim({
      id: "d3",
      balloonNumber: 3,
      name: "3",
      kind: "requirement",
      notes: "No burrs",
      quantity: 2,
    });
    const noteDim = makeDim({
      id: "dn",
      balloonNumber: 99,
      name: "N1",
      kind: "note",
      notes: "General note",
    });
    const ptDim = makeDim({
      id: "dp",
      balloonNumber: 100,
      name: "P1",
      kind: "point",
      point: { x: "1.0", y: "2.0", z: "3.0", datums: ["A"] },
    });

    const inputDims = [dim10, noteDim, dim3, dim1, ptDim, dim2];
    const byTab = buildMeasurementColumnsByTab(inputDims, [], {
      d3: "boolean",
    });
    const byKind = buildMeasurementColumnsByKind(inputDims, [], {
      d3: "boolean",
    });

    // Dimensions tab merges linear + gdt + non_dimensional sorted naturally: 1, 2, 3-1, 3-2, 10
    expect(byTab.dimensions.map((c) => [c.headerId, c.kind, c.inputMode])).toEqual([
      ["1", "gdt", undefined],
      ["2", "linear", undefined],
      ["3-1", "requirement", "boolean"],
      ["3-2", "requirement", "boolean"],
      ["10", "linear", undefined],
    ]);

    // Supplemental tab matches buildMeasurementColumnsByKind(...).point
    expect(byTab.supplemental).toEqual(byKind.point);
  });

  it("resolves non_dimensional inputMode from upstream Dimension.requirementInputMode and overrides legacy requirementColumnModes", () => {
    const dimDefault = makeDim({
      id: "nd-def",
      kind: "requirement",
      name: "101",
      notes: "Torque",
    });
    const dimText = makeDim({
      id: "nd-txt",
      kind: "requirement",
      name: "102",
      notes: "Appearance",
      requirementInputMode: "text",
    });
    const dimBool = makeDim({
      id: "nd-bool",
      kind: "requirement",
      name: "103",
      notes: "Go/No-Go",
      requirementInputMode: "boolean",
    });

    const cols = buildMeasurementColumnsByTab(
      [dimDefault, dimText, dimBool],
      [],
      // Legacy overrides should be superseded by upstream Dimension.requirementInputMode
      { "nd-txt": "numeric", "nd-bool": "text" },
    ).dimensions;

    expect(cols.map((c) => [c.key, c.inputMode, c.isNumeric])).toEqual([
      ["nd-def", "numeric", true],
      ["nd-txt", "text", false],
      ["nd-bool", "boolean", false],
    ]);

    const ds = createMeasurementDataset({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "rev-1",
      type: "general",
    });
    const { nextDataset } = applyMeasurementCellEdits(ds, cols, [
      { row: 0, col: 1, value: "=2+3" },
      { row: 0, col: 2, value: "=PASS" },
      { row: 0, col: 3, value: "合格" },
    ]);
    expect(nextDataset.rows[0].values["nd-def"]).toBe("5");
    expect(nextDataset.rows[0].values["nd-txt"]).toBe("=PASS");
    expect(nextDataset.rows[0].values["nd-bool"]).toBe("PASS");
  });

  it("finds supplemental column keys for GD&T linked points, PointGroups, linkedPointSets, and unlinked Position GD&T", () => {
    const pt1 = makeDim({
      id: "pt-1",
      kind: "point",
      name: "P1",
      point: { x: "1", y: "2", z: "3", datums: ["A"] },
    });
    const pt2 = makeDim({
      id: "pt-2",
      kind: "point",
      name: "P2",
      point: { x: "4", y: "5", z: "6", datums: ["A"] },
    });
    const pt3 = makeDim({
      id: "pt-3",
      kind: "point",
      name: "P3",
      point: { x: "7", y: "8", z: "9", datums: ["A"] },
    });
    const gdtLinked = makeDim({
      id: "gdt-pos-linked",
      kind: "gdt",
      name: "201",
      linkedPointIds: ["pg-1"],
      linkedPointSets: [{ id: "set-1", pointIds: ["pt-3"] }],
      gdt: {
        symbol: "position",
        tolerance: "0.05",
        diameterZone: true,
        materialCondition: "",
        datums: [],
      },
    });
    const gdtUnlinked = makeDim({
      id: "gdt-pos-unlinked",
      kind: "gdt",
      name: "202",
      quantity: 1,
      gdt: {
        symbol: "position",
        tolerance: "0.10",
        diameterZone: true,
        materialCondition: "",
        datums: [],
      },
    });
    const linearDim = makeDim({
      id: "lin-1",
      kind: "linear",
      name: "101",
      nominal: "10",
      linkedPointIds: ["pt-1"],
    });
    const pg: PointGroup = {
      id: "pg-1",
      drawingId: "drw-1",
      page: 1,
      name: "F1~F2",
      pointIds: ["pt-1", "pt-2"],
    };

    const allDims = [pt1, pt2, pt3, gdtLinked, gdtUnlinked, linearDim];
    const supplementalCols = buildMeasurementColumnsByTab(allDims, [pg]).supplemental;

    expect(
      findSupplementalColumnKeysForDimension(gdtLinked, supplementalCols, [pg]),
    ).toEqual([
      "pt-1:x",
      "pt-1:y",
      "pt-1:z",
      "pt-2:x",
      "pt-2:y",
      "pt-2:z",
      "pt-3:x",
      "pt-3:y",
      "pt-3:z",
    ]);
    expect(
      findSupplementalColumnKeysForDimension(gdtUnlinked, supplementalCols, [pg]),
    ).toEqual([
      "gdt-pos-unlinked:x",
      "gdt-pos-unlinked:y",
      "gdt-pos-unlinked:z",
    ]);
    expect(
      findSupplementalColumnKeysForDimension(linearDim, supplementalCols, [pg]),
    ).toEqual([]);
  });

  it("resolves per-column linkedPointIds for split linear points, GD&T point groups, and qty=1 groups", () => {
    const a1 = makeDim({ id: "pt-a1", kind: "point", name: "A1", balloonNumber: 1 });
    const a2 = makeDim({ id: "pt-a2", kind: "point", name: "A2", balloonNumber: 2 });
    const b1 = makeDim({ id: "pt-b1", kind: "point", name: "B1", balloonNumber: 3 });
    const b2 = makeDim({ id: "pt-b2", kind: "point", name: "B2", balloonNumber: 4 });
    const pg1: PointGroup = {
      id: "pg-1",
      drawingId: "drw-1",
      page: 1,
      name: "G1",
      pointIds: ["pt-a1", "pt-a2"],
    };
    const pg2: PointGroup = {
      id: "pg-2",
      drawingId: "drw-1",
      page: 1,
      name: "G2",
      pointIds: ["pt-b1", "pt-b2"],
    };

    const linearSplit = makeDim({
      id: "dim-515",
      kind: "linear",
      name: "515",
      balloonNumber: 515,
      quantity: 2,
      nominal: "10",
      linkedPointIds: ["pt-a1", "pt-a2"],
    });
    const gdtGroupSplit = makeDim({
      id: "dim-520",
      kind: "gdt",
      name: "520",
      balloonNumber: 520,
      quantity: 2,
      linkedPointIds: ["pt-a1", "pt-a2", "pt-b1", "pt-b2"],
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.1",
        materialCondition: "",
        datums: [],
      },
    });
    const gdtSingleGroup = makeDim({
      id: "dim-530",
      kind: "gdt",
      name: "530",
      balloonNumber: 530,
      quantity: 1,
      linkedPointIds: ["pg-1"],
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.1",
        materialCondition: "",
        datums: [],
      },
    });

    const cols = buildMeasurementColumnsByTab(
      [a1, a2, b1, b2, linearSplit, gdtGroupSplit, gdtSingleGroup],
      [pg1, pg2],
    ).dimensions;

    const c515_1 = cols.find((c) => c.headerId === "515-A1");
    const c515_2 = cols.find((c) => c.headerId === "515-A2");
    expect(c515_1?.linkedPointIds).toEqual(["pt-a1"]);
    expect(c515_2?.linkedPointIds).toEqual(["pt-a2"]);

    const c520_1 = cols.find((c) => c.key === "dim-520#1");
    const c520_2 = cols.find((c) => c.key === "dim-520#2");
    expect(c520_1?.linkedPointIds).toEqual(["pt-a1", "pt-a2"]);
    expect(c520_2?.linkedPointIds).toEqual(["pt-b1", "pt-b2"]);

    const c530 = cols.find((c) => c.key === "dim-530");
    expect(c530?.linkedPointIds).toEqual(["pt-a1", "pt-a2"]);
  });

  it("prioritizes the Latest drawing's selected locked annotset first in findLockedAnnotsetsForPart", () => {
    const drawings: DrawingEntry[] = [
      {
        id: "drw-a",
        version: "Rev A",
        filename: "a.pdf",
        archivePath: "drawings/a.pdf",
        pageCount: 1,
        annotsets: [
          { id: "a1", name: "A1", createdAt: "", locked: true },
          { id: "a2", name: "A2", createdAt: "", locked: true },
        ],
        latestAnnotsetId: "a2",
      },
      {
        id: "drw-b",
        version: "Rev B",
        filename: "b.pdf",
        archivePath: "drawings/b.pdf",
        pageCount: 1,
        annotsets: [
          { id: "b1", name: "B1", createdAt: "", locked: true },
          { id: "b2", name: "B2", createdAt: "", locked: true },
          { id: "b3", name: "B3", createdAt: "", locked: false },
        ],
        latestAnnotsetId: "b2",
      },
      {
        id: "drw-c",
        version: "Rev C",
        filename: "c.pdf",
        archivePath: "drawings/c.pdf",
        pageCount: 1,
        annotsets: [{ id: "c1", name: "C1", createdAt: "", locked: true }],
        latestAnnotsetId: "c1",
      },
    ];

    const explicitPart: Part = {
      id: "part-1",
      parentId: null,
      name: "Housing",
      partNumber: "PN-1",
      revision: "B",
      notes: "",
      drawingIds: ["drw-a", "drw-b", "drw-c"],
      latestDrawingId: "drw-b",
    };

    const explicitOrder = findLockedAnnotsetsForPart(
      explicitPart,
      drawings,
      [],
    );
    expect(explicitOrder.map((o) => `${o.drawingId}:${o.annotsetId}`)).toEqual([
      "drw-b:b2",
      "drw-b:b1",
      "drw-a:a2",
      "drw-c:c1",
      "drw-a:a1",
    ]);
    expect(explicitOrder[0].isLatestDrawing).toBe(true);
    expect(explicitOrder[0].isSelectedAnnotset).toBe(true);
    expect(explicitOrder[1].isLatestDrawing).toBe(true);
    expect(explicitOrder[1].isSelectedAnnotset).toBe(false);

    // Fallback when latestDrawingId is unset: most recently added drawing (drw-c) is Latest
    const fallbackPart: Part = {
      ...explicitPart,
      latestDrawingId: null,
    };
    const fallbackOrder = findLockedAnnotsetsForPart(
      fallbackPart,
      drawings,
      [],
    );
    expect(fallbackOrder[0].drawingId).toBe("drw-c");
    expect(fallbackOrder[0].annotsetId).toBe("c1");
    expect(fallbackOrder[0].isLatestDrawing).toBe(true);
    expect(fallbackOrder[0].isSelectedAnnotset).toBe(true);
  });
});
