import { describe, expect, it } from "vitest";
import type { Dimension, MeasurementDataset } from "../../types/project";
import {
  SCOPE_UNASSIGNED_PAGE,
  applyScopeMutation,
  buildMeasurementScopeItems,
  filterMeasurementColumnsByScope,
  filterScopeItems,
  setMeasurementDatasetExcludedIds,
} from "../measurementScope";

function makeDim(overrides: Partial<Dimension> & { id: string }): Dimension {
  return {
    drawingId: "drw-1",
    annotationRevisionId: "rev-1",
    page: 1,
    kind: "linear",
    balloonNumber: 1,
    dimensionType: "CTQ",
    name: "101",
    quantity: 1,
    nominal: "10.00",
    upperTol: "0.05",
    lowerTol: "-0.05",
    unit: "mm",
    notes: "",
    marker: null,
    ...overrides,
  };
}

function makeDataset(
  overrides: Partial<MeasurementDataset> = {},
): MeasurementDataset {
  return {
    id: "meas-1",
    partId: "part-1",
    drawingId: "drw-1",
    annotationRevisionId: "rev-1",
    type: "fai",
    name: "FAI-01",
    createdAt: "2026-12-04T00:00:00Z",
    attributeColumns: [{ id: "attr-sn", name: "SN" }],
    rows: [
      {
        id: "row-1",
        attributes: { "attr-sn": "SN-01" },
        values: {
          "dim-lin#2": "10.02",
          "pt-shared": "0.01",
          "dim-pos#1:x": "5.00",
        },
      },
    ],
    ...overrides,
  };
}

describe("measurementScope (column-level 1-to-1)", () => {
  const ptF1 = makeDim({
    id: "pt-f1",
    kind: "point",
    balloonNumber: 9,
    dimensionType: "",
    name: "F1",
    nominal: "",
    upperTol: "",
    lowerTol: "",
    point: { x: "1", y: "2", z: "", datums: [] },
  });
  const ptShared = makeDim({
    id: "pt-shared",
    kind: "point",
    balloonNumber: 10,
    dimensionType: "",
    name: "P1",
    nominal: "",
    upperTol: "",
    lowerTol: "",
    point: { x: "10", y: "20", z: "", datums: ["A"] },
  });
  const ptExclusive = makeDim({
    id: "pt-excl",
    kind: "point",
    balloonNumber: 11,
    dimensionType: "",
    name: "P2",
    nominal: "",
    upperTol: "",
    lowerTol: "",
    point: { x: "30", y: "40", z: "", datums: ["A"] },
  });
  const dimLinearMulti = makeDim({
    id: "dim-lin",
    kind: "linear",
    balloonNumber: 1,
    name: "101",
    quantity: 3,
    dimensionType: "CTQ",
    page: 1,
    linkedPointIds: ["pt-f1", "pt-shared"],
  });
  const dimGdtLinked = makeDim({
    id: "dim-gdt-1",
    kind: "gdt",
    balloonNumber: 2,
    name: "102",
    dimensionType: "SPC",
    page: 2,
    nominal: "",
    upperTol: "",
    lowerTol: "",
    gdt: {
      symbol: "profile_surface",
      diameterZone: false,
      tolerance: "0.10",
      materialCondition: "",
      datums: [{ datum: "A", materialCondition: "" }],
    },
    linkedPointIds: ["pt-shared", "pt-excl"],
  });
  const dimGdtPosUnlinked = makeDim({
    id: "dim-pos",
    kind: "gdt",
    balloonNumber: 3,
    name: "103",
    quantity: 2,
    dimensionType: "STD",
    page: 2,
    nominal: "",
    upperTol: "",
    lowerTol: "",
    gdt: {
      symbol: "position",
      diameterZone: true,
      tolerance: "0.20",
      materialCondition: "",
      datums: [{ datum: "A", materialCondition: "" }],
    },
  });
  const dimNonDim = makeDim({
    id: "dim-nd",
    kind: "non_dimensional",
    balloonNumber: 4,
    name: "104",
    dimensionType: "",
    page: null,
    nominal: "",
    upperTol: "",
    lowerTol: "",
    notes: "Torque 5 N-m",
  });
  const dimNote = makeDim({
    id: "dim-note",
    kind: "note",
    balloonNumber: 5,
    name: "N1",
    notes: "General note",
  });

  const allDims = [
    dimLinearMulti,
    dimGdtLinked,
    dimGdtPosUnlinked,
    dimNonDim,
    dimNote,
    ptF1,
    ptShared,
    ptExclusive,
  ];

  it("expands multi-quantity dimensions 1-to-1 with Dimensions columns", () => {
    const { scoped, full } = filterMeasurementColumnsByScope(allDims, []);
    expect(scoped).toBe(full);
    expect(full.dimensions.map((c) => c.key)).toEqual([
      "dim-lin#1",
      "dim-lin#2",
      "dim-lin#3",
      "dim-gdt-1",
      "dim-pos#1",
      "dim-pos#2",
      "dim-nd",
    ]);

    const items = buildMeasurementScopeItems(allDims, [], []);
    expect(items.map((i) => ({ key: i.key, headerId: i.headerId }))).toEqual([
      { key: "dim-lin#1", headerId: "101-F1" },
      { key: "dim-lin#2", headerId: "101-P1" },
      { key: "dim-lin#3", headerId: "101-1" },
      { key: "dim-gdt-1", headerId: "102" },
      { key: "dim-pos#1", headerId: "103-1" },
      { key: "dim-pos#2", headerId: "103-2" },
      { key: "dim-nd", headerId: "104" },
    ]);
  });

  it("hides only the excluded instance column and derives supplemental columns from remaining in-scope GD&T columns", () => {
    const { scoped } = filterMeasurementColumnsByScope(allDims, [], [
      "dim-lin#2",
      "dim-pos#2",
      "dim-gdt-1",
    ]);

    expect(scoped.dimensions.map((c) => c.key)).toEqual([
      "dim-lin#1",
      "dim-lin#3",
      "dim-pos#1",
      "dim-nd",
    ]);
    // pt-shared and pt-excl were linked only to excluded dim-gdt-1, so they disappear;
    // dim-pos#2 was excluded so only dim-pos#1:x/y/z remain.
    expect(scoped.supplemental.map((c) => c.key)).toEqual([
      "dim-pos#1:x",
      "dim-pos#1:y",
      "dim-pos#1:z",
    ]);
  });

  it("preserves existing row values and reports per-column hasData accurately", () => {
    const dataset = makeDataset();
    const { full } = filterMeasurementColumnsByScope(allDims, []);
    const updated = setMeasurementDatasetExcludedIds(
      dataset,
      ["dim-lin#2", "dim-pos#1"],
      full.dimensions,
      "2026-12-04T01:00:00Z",
    );

    expect(updated.excludedDimensionIds).toEqual(["dim-lin#2", "dim-pos#1"]);
    expect(updated.rows).toEqual(dataset.rows);

    // No-op update returns the exact same reference
    const noop = setMeasurementDatasetExcludedIds(
      updated,
      ["dim-pos#1", "dim-lin#2"],
      full.dimensions,
      "2026-12-04T02:00:00Z",
    );
    expect(noop).toBe(updated);

    const items = buildMeasurementScopeItems(allDims, [], updated.rows);
    const byKey = new Map(items.map((item) => [item.key, item]));
    expect(byKey.get("dim-lin#1")?.hasData).toBe(false);
    expect(byKey.get("dim-lin#2")?.hasData).toBe(true);
    expect(byKey.get("dim-lin#3")?.hasData).toBe(false);
    expect(byKey.get("dim-gdt-1")?.hasData).toBe(true); // via pt-shared
    expect(byKey.get("dim-gdt-1")?.supplementalCount).toBe(2);
    expect(byKey.get("dim-pos#1")?.hasData).toBe(true); // via dim-pos#1:x
    expect(byKey.get("dim-pos#1")?.supplementalCount).toBe(3);
    expect(byKey.get("dim-pos#2")?.hasData).toBe(false);
    expect(byKey.get("dim-nd")?.hasData).toBe(false);
  });

  it("applies set, include, and exclude scope mutations in canonical order", () => {
    const allKeys = ["dim-lin#1", "dim-lin#2", "dim-gdt-1", "dim-nd"];

    const afterSet = applyScopeMutation(
      [],
      allKeys,
      ["dim-lin#2", "dim-nd"],
      "set",
    );
    expect(afterSet).toEqual(["dim-lin#1", "dim-gdt-1"]);

    const afterInclude = applyScopeMutation(
      afterSet,
      allKeys,
      ["dim-lin#1"],
      "include",
    );
    expect(afterInclude).toEqual(["dim-gdt-1"]);

    const afterExclude = applyScopeMutation(
      afterInclude,
      allKeys,
      ["dim-nd", "dim-lin#1"],
      "exclude",
    );
    expect(afterExclude).toEqual(["dim-lin#1", "dim-gdt-1", "dim-nd"]);
  });

  it("filters scope items by kind, dimensionType, page, status, and query", () => {
    const dataset = makeDataset({ excludedDimensionIds: ["dim-nd"] });
    const items = buildMeasurementScopeItems(allDims, [], dataset.rows);
    const excludedSet = new Set(dataset.excludedDimensionIds);

    expect(
      filterScopeItems(items, excludedSet, {
        kinds: new Set(["gdt"]),
        dimensionTypes: new Set(),
        pages: new Set(),
        status: "all",
        query: "103-2",
      }).map((i) => i.key),
    ).toEqual(["dim-pos#2"]);

    expect(
      filterScopeItems(items, excludedSet, {
        kinds: new Set(),
        dimensionTypes: new Set([""]),
        pages: new Set([SCOPE_UNASSIGNED_PAGE]),
        status: "excluded",
        query: "torque",
      }).map((i) => i.key),
    ).toEqual(["dim-nd"]);

    expect(
      filterScopeItems(items, excludedSet, {
        kinds: new Set(),
        dimensionTypes: new Set(),
        pages: new Set(),
        status: "has_data",
        query: "",
      }).map((i) => i.key),
    ).toEqual(["dim-lin#2", "dim-gdt-1", "dim-pos#1"]);
  });
});
