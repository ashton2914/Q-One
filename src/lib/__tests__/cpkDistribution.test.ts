import { describe, expect, it } from "vitest";
import type { Dimension, MarkerPosition, MeasurementSampleRow } from "../../types/project";
import type { MeasurementColumnSpec } from "../measurements";
import {
  buildFigureFocusTargets,
  buildMultiPreviewFocusTargets,
  buildPreviewFocusTargets,
  computeCpkDistribution,
  computeFocusTargetRegion,
  computeMarkerFocusRegion,
  computeMultiBoxPlots,
  computeMultiCpkDistributions,
  extractNumericColumnSamples,
  resolveToleranceNormalization,
} from "../cpkDistribution";

function makeDim(overrides: Partial<Dimension> = {}): Dimension {
  return {
    id: "dim-1",
    drawingId: "drw-1",
    balloonNumber: 1,
    dimensionType: "SPC",
    name: "Length",
    quantity: 1,
    nominal: "10.0",
    upperTol: "0.2",
    lowerTol: "0.2",
    unit: "mm",
    notes: "",
    marker: null,
    ...overrides,
  };
}

function makeLinearSpec(overrides: Partial<Dimension> = {}): MeasurementColumnSpec {
  const dimension = makeDim(overrides);
  return {
    key: dimension.id,
    dimensionId: dimension.id,
    kind: "linear",
    headerId: "1",
    instanceLabel: "",
    dimensionType: dimension.dimensionType,
    specPrimary: dimension.nominal,
    specSecondary: `+${dimension.upperTol}/-${dimension.lowerTol}`,
    unit: dimension.unit,
    isNumeric: true,
    dimension,
  };
}

function makeRows(key: string, values: string[]): MeasurementSampleRow[] {
  return values.map((v, idx) => ({
    id: `row-${idx + 1}`,
    attributes: {},
    values: { [key]: v },
  }));
}

describe("extractNumericColumnSamples", () => {
  it("extracts finite numbers and skips blanks/non-numeric strings", () => {
    const spec = makeLinearSpec();
    const rows = makeRows(spec.key, ["10.01", " ", "abc", "9.98", "NaN", "10.05"]);
    expect(extractNumericColumnSamples(spec, rows)).toEqual([10.01, 9.98, 10.05]);
  });

  it("returns empty array for non-numeric specs", () => {
    const spec: MeasurementColumnSpec = {
      ...makeLinearSpec(),
      kind: "requirement",
      isNumeric: false,
      inputMode: "text",
    };
    const rows = makeRows(spec.key, ["10.01", "10.02"]);
    expect(extractNumericColumnSamples(spec, rows)).toEqual([]);
  });
});

describe("computeCpkDistribution", () => {
  it("handles empty sample sets while preserving spec limits in domain", () => {
    const spec = makeLinearSpec({ nominal: "10.0", upperTol: "0.2", lowerTol: "0.2" });
    const dist = computeCpkDistribution(spec, []);
    expect(dist.sampleCount).toBe(0);
    expect(dist.bins).toEqual([]);
    expect(dist.curvePoints).toEqual([]);
    expect(dist.nominal).toBe(10.0);
    expect(dist.usl).toBeCloseTo(10.2);
    expect(dist.lsl).toBeCloseTo(9.8);
    expect(dist.domainMin).toBeLessThan(9.8);
    expect(dist.domainMax).toBeGreaterThan(10.2);
  });

  it("computes bins, normal bell curve, and out-of-spec flags for bilateral linear spec", () => {
    const spec = makeLinearSpec({ nominal: "10.0", upperTol: "0.2", lowerTol: "0.2" });
    const samples = [
      "9.75", "9.85", "9.90", "9.94", "9.96", "9.98", "9.99", "10.00",
      "10.00", "10.01", "10.02", "10.04", "10.06", "10.10", "10.15", "10.25",
    ];
    const dist = computeCpkDistribution(spec, makeRows(spec.key, samples));

    expect(dist.sampleCount).toBe(16);
    expect(dist.mean).not.toBeNull();
    expect(dist.stdDev).not.toBeNull();
    expect(dist.bins.length).toBeGreaterThanOrEqual(5);
    expect(dist.bins.length).toBeLessThanOrEqual(24);
    const totalCount = dist.bins.reduce((sum, b) => sum + b.count, 0);
    expect(totalCount).toBe(16);
    expect(dist.bins.some((b) => b.isOutOfSpec)).toBe(true);
    expect(dist.curvePoints.length).toBeGreaterThan(20);
    expect(dist.domainMin).toBeLessThan(9.75);
    expect(dist.domainMax).toBeGreaterThan(10.25);
  });

  it("handles zero variance (all identical samples) without NaN or empty curve errors", () => {
    const spec = makeLinearSpec({ nominal: "10.0", upperTol: "0.2", lowerTol: "0.2" });
    const dist = computeCpkDistribution(
      spec,
      makeRows(spec.key, ["10.0", "10.0", "10.0", "10.0"]),
    );
    expect(dist.sampleCount).toBe(4);
    expect(dist.stdDev).toBe(0);
    expect(dist.bins).toHaveLength(1);
    expect(dist.bins[0].count).toBe(4);
    expect(dist.bins[0].isOutOfSpec).toBe(false);
    expect(dist.curvePoints).toEqual([]);
  });

  it("handles unilateral GD&T tolerance (USL only, no LSL or nominal)", () => {
    const dim = makeDim({
      kind: "gdt",
      nominal: "",
      upperTol: "",
      lowerTol: "",
      gdt: {
        symbol: "flatness",
        diameterZone: false,
        tolerance: "0.05",
        materialCondition: "",
        datums: [],
      },
    });
    const spec: MeasurementColumnSpec = {
      key: dim.id,
      dimensionId: dim.id,
      kind: "gdt",
      headerId: "2",
      instanceLabel: "",
      dimensionType: "SPC",
      specPrimary: "0.05",
      specSecondary: "",
      unit: "mm",
      isNumeric: true,
      dimension: dim,
    };
    const dist = computeCpkDistribution(
      spec,
      makeRows(spec.key, ["0.01", "0.02", "0.025", "0.03", "0.04", "0.06"]),
    );
    expect(dist.lsl).toBeNull();
    expect(dist.nominal).toBeNull();
    expect(dist.usl).toBeCloseTo(0.05);
    expect(dist.bins.some((b) => b.isOutOfSpec)).toBe(true);
    expect(dist.curvePoints.length).toBeGreaterThan(0);
  });
});

describe("computeMarkerFocusRegion", () => {
  it("expands marker with context padding and clamps within [0, 1]", () => {
    const marker: MarkerPosition = {
      drawingId: "drw-1",
      page: 1,
      x: 0.02,
      y: 0.03,
      width: 0.04,
      height: 0.02,
    };
    const region = computeMarkerFocusRegion(marker);
    expect(region.x).toBeGreaterThanOrEqual(0);
    expect(region.y).toBeGreaterThanOrEqual(0);
    expect(region.x + region.width).toBeLessThanOrEqual(1);
    expect(region.y + region.height).toBeLessThanOrEqual(1);
    expect(region.width).toBeGreaterThan(marker.width);
    expect(region.height).toBeGreaterThan(marker.height);
  });

  it("unions same-page linked markers and ignores markers on other pages", () => {
    const primary: MarkerPosition = {
      drawingId: "drw-1",
      page: 1,
      x: 0.3,
      y: 0.3,
      width: 0.05,
      height: 0.04,
    };
    const samePageLinked: MarkerPosition = {
      drawingId: "drw-1",
      page: 1,
      x: 0.5,
      y: 0.45,
      width: 0.02,
      height: 0.02,
    };
    const otherPageLinked: MarkerPosition = {
      drawingId: "drw-1",
      page: 2,
      x: 0.9,
      y: 0.9,
      width: 0.05,
      height: 0.05,
    };
    const region = computeMarkerFocusRegion(primary, [
      samePageLinked,
      otherPageLinked,
    ]);
    expect(region.x).toBeLessThan(0.3);
    expect(region.x + region.width).toBeGreaterThan(0.52);
    expect(region.y + region.height).toBeLessThan(0.9);
  });
});

describe("buildPreviewFocusTargets & computeFocusTargetRegion", () => {
  it("orders targets as primary dimension -> linked point(s) -> linked note(s)", () => {
    const pt1 = makeDim({
      id: "pt-1",
      kind: "point",
      name: "A1",
      balloonNumber: 1,
      marker: { drawingId: "drw-1", page: 1, x: 0.4, y: 0.4, width: 0, height: 0 },
    });
    const pt2 = makeDim({
      id: "pt-2",
      kind: "point",
      name: "A2",
      balloonNumber: 2,
      marker: { drawingId: "drw-1", page: 1, x: 0.45, y: 0.42, width: 0, height: 0 },
    });
    const note = makeDim({
      id: "note-1",
      kind: "note",
      name: "N1",
      balloonNumber: 3,
      marker: { drawingId: "drw-1", page: 2, x: 0.7, y: 0.2, width: 0.08, height: 0.05 },
    });
    const dim = makeDim({
      id: "dim-515",
      kind: "linear",
      name: "515",
      balloonNumber: 515,
      linkedPointIds: ["pt-1", "pt-2"],
      linkedNoteIds: ["note-1"],
      marker: { drawingId: "drw-1", page: 1, x: 0.1, y: 0.2, width: 0.05, height: 0.03 },
    });

    const singleTargets = buildPreviewFocusTargets({
      dimension: dim,
      allDimensions: [dim, pt1, pt2, note],
      linkedPointIds: ["pt-1"],
    });
    expect(singleTargets.map((t) => [t.kind, t.label, t.page])).toEqual([
      ["dimension", "515", 1],
      ["point", "A1", 1],
      ["note", "N1", 2],
    ]);

    const ungroupedTargets = buildPreviewFocusTargets({
      dimension: dim,
      allDimensions: [dim, pt1, pt2, note],
      linkedPointIds: ["pt-1", "pt-2"],
    });
    expect(ungroupedTargets.map((t) => [t.kind, t.label, t.page])).toEqual([
      ["dimension", "515", 1],
      ["point", "A1", 1],
      ["point", "A2", 1],
      ["note", "N1", 2],
    ]);

    const pt3 = makeDim({
      id: "pt-3",
      kind: "point",
      name: "B1",
      balloonNumber: 4,
      marker: { drawingId: "drw-1", page: 1, x: 0.6, y: 0.5, width: 0, height: 0 },
    });
    const jointDim = makeDim({
      ...dim,
      linkedPointIds: ["pt-1", "pt-2", "pt-3"],
      linkedPointSets: [
        { id: "set-unnamed", pointIds: ["pt-1", "pt-2"] },
        { id: "set-named", name: "Plane A", pointIds: ["pt-3"] },
      ],
    });
    const jointTargets = buildPreviewFocusTargets({
      dimension: jointDim,
      allDimensions: [jointDim, pt1, pt2, pt3, note],
    });
    expect(jointTargets.map((t) => [t.kind, t.label, t.page])).toEqual([
      ["dimension", "515", 1],
      ["pointGroup", "A1, A2", 1],
      ["point", "Plane A", 1],
      ["note", "N1", 2],
    ]);

    const jointRegion = computeFocusTargetRegion(jointTargets[1]);
    expect(jointRegion.x).toBeLessThan(0.4);
    expect(jointRegion.x + jointRegion.width).toBeGreaterThan(0.45);
    expect(jointRegion.y).toBeLessThan(0.4);
    expect(jointRegion.y + jointRegion.height).toBeGreaterThan(0.42);

    const ptRegion = computeFocusTargetRegion(singleTargets[1]);
    expect(ptRegion.width).toBeCloseTo(0.08, 6);
    expect(ptRegion.x).toBeLessThan(0.4);
    expect(ptRegion.x + ptRegion.width).toBeGreaterThan(0.4);
  });
});

describe("normalization, box plots, multi-distribution & multi-focus", () => {
  it("normalizes bilateral and unilateral specs to % of tolerance", () => {
    const dimBilat = makeDim({
      id: "d1",
      kind: "linear",
      nominal: "10.0",
      upperTol: "0.2",
      lowerTol: "0.2",
    });
    const specBilat: MeasurementColumnSpec = {
      key: "d1",
      dimensionId: "d1",
      kind: "linear",
      headerId: "1",
      instanceLabel: "",
      dimensionType: "SPC",
      specPrimary: "10.0",
      specSecondary: "±0.2",
      unit: "mm",
      isNumeric: true,
      dimension: dimBilat,
    };
    const norm = resolveToleranceNormalization(specBilat);
    expect(norm).not.toBeNull();
    expect(norm!.lslNorm).toBe(-100);
    expect(norm!.nominalNorm).toBeCloseTo(0);
    expect(norm!.uslNorm).toBe(100);
    expect(norm!.toNormalized(10.1)).toBeCloseTo(50);

    const dimNoTol = makeDim({
      id: "d2",
      kind: "linear",
      nominal: "10.0",
      upperTol: "",
      lowerTol: "",
    });
    const specNoTol: MeasurementColumnSpec = {
      ...specBilat,
      key: "d2",
      dimensionId: "d2",
      dimension: dimNoTol,
    };
    expect(resolveToleranceNormalization(specNoTol)).toBeNull();
  });

  it("computes Tukey box plots and shared-axis multi-row distributions", () => {
    const dim1 = makeDim({
      id: "d1",
      kind: "linear",
      nominal: "10.0",
      upperTol: "0.5",
      lowerTol: "0.5",
    });
    const dim2 = makeDim({
      id: "d2",
      kind: "linear",
      nominal: "20.0",
      upperTol: "1.0",
      lowerTol: "1.0",
    });
    const spec1: MeasurementColumnSpec = {
      key: "d1",
      dimensionId: "d1",
      kind: "linear",
      headerId: "101-A",
      instanceLabel: "",
      dimensionType: "SPC",
      specPrimary: "10.0",
      specSecondary: "±0.5",
      unit: "mm",
      isNumeric: true,
      dimension: dim1,
    };
    const spec2: MeasurementColumnSpec = {
      key: "d2",
      dimensionId: "d2",
      kind: "linear",
      headerId: "102-B",
      instanceLabel: "",
      dimensionType: "SPC",
      specPrimary: "20.0",
      specSecondary: "±1.0",
      unit: "mm",
      isNumeric: true,
      dimension: dim2,
    };
    const rows: MeasurementSampleRow[] = [
      { id: "r1", attributes: {}, values: { d1: "9.8", d2: "19.5" } },
      { id: "r2", attributes: {}, values: { d1: "9.9", d2: "19.9" } },
      { id: "r3", attributes: {}, values: { d1: "10.0", d2: "20.0" } },
      { id: "r4", attributes: {}, values: { d1: "10.1", d2: "20.1" } },
      { id: "r5", attributes: {}, values: { d1: "10.2", d2: "20.2" } },
      { id: "r6", attributes: {}, values: { d1: "10.8", d2: "20.3" } },
    ];

    const boxNorm = computeMultiBoxPlots([spec1, spec2], rows, {
      normalized: true,
    });
    expect(boxNorm.normalized).toBe(true);
    expect(boxNorm.sharedLsl).toBe(-100);
    expect(boxNorm.sharedUsl).toBe(100);
    expect(boxNorm.series[0].outliers.length).toBeGreaterThan(0);
    expect(boxNorm.series[0].outliers[0].isOutOfSpec).toBe(true);

    const multiDist = computeMultiCpkDistributions([spec1, spec2], rows, {
      normalized: true,
    });
    expect(multiDist.rows).toHaveLength(2);
    expect(multiDist.sharedMaxY).toBeGreaterThanOrEqual(1);
    expect(multiDist.sharedLsl).toBe(-100);
    expect(multiDist.sharedUsl).toBe(100);
  });

  it("deduplicates parent dimension and lists individual linked points in multi-focus", () => {
    const pt1 = makeDim({
      id: "pt-1",
      kind: "point",
      name: "F1",
      balloonNumber: 1,
      marker: { drawingId: "drw-1", page: 1, x: 0.2, y: 0.2, width: 0, height: 0 },
    });
    const pt2 = makeDim({
      id: "pt-2",
      kind: "point",
      name: "F2",
      balloonNumber: 2,
      marker: { drawingId: "drw-1", page: 1, x: 0.4, y: 0.4, width: 0, height: 0 },
    });
    const parent = makeDim({
      id: "dim-302",
      kind: "linear",
      name: "302",
      balloonNumber: 302,
      quantity: 2,
      linkedPointIds: ["pt-1", "pt-2"],
      marker: { drawingId: "drw-1", page: 1, x: 0.1, y: 0.1, width: 0.05, height: 0.03 },
    });
    const col1: MeasurementColumnSpec = {
      key: "dim-302#1",
      dimensionId: parent.id,
      kind: "linear",
      headerId: "302-F1",
      instanceLabel: "",
      dimensionType: "SPC",
      specPrimary: "0.15",
      specSecondary: "±0.14",
      unit: "mm",
      isNumeric: true,
      linkedPointIds: ["pt-1"],
      dimension: parent,
    };
    const col2: MeasurementColumnSpec = {
      ...col1,
      key: "dim-302#2",
      headerId: "302-F2",
      linkedPointIds: ["pt-2"],
    };

    const targets = buildMultiPreviewFocusTargets(
      [col1, col2],
      [parent, pt1, pt2],
    );
    expect(targets.map((t) => [t.kind, t.label])).toEqual([
      ["dimension", "302"],
      ["point", "F1"],
      ["point", "F2"],
    ]);
  });

  it("buildFigureFocusTargets filters by drawingId/page and orders dimension -> linked points -> linked notes", () => {
    const dim = makeDim({
      id: "dim-1",
      kind: "linear",
      name: "101",
      balloonNumber: 101,
      marker: { drawingId: "drw-1", page: 1, x: 0.2, y: 0.2, width: 0.05, height: 0.03 },
    });
    const ptSamePage = makeDim({
      id: "pt-1",
      kind: "point",
      name: "P1",
      balloonNumber: 1,
      marker: { drawingId: "drw-1", page: 1, x: 0.5, y: 0.5, width: 0, height: 0 },
    });
    const ptOtherPage = makeDim({
      id: "pt-2",
      kind: "point",
      name: "P2",
      balloonNumber: 2,
      marker: { drawingId: "drw-1", page: 2, x: 0.6, y: 0.6, width: 0, height: 0 },
    });
    const noteSamePage = makeDim({
      id: "note-1",
      kind: "note",
      name: "N1",
      balloonNumber: 3,
      marker: { drawingId: "drw-1", page: 1, x: 0.8, y: 0.3, width: 0.06, height: 0.04 },
    });
    const noteOtherDrawing = makeDim({
      id: "note-2",
      kind: "note",
      name: "N2",
      balloonNumber: 4,
      marker: { drawingId: "drw-2", page: 1, x: 0.1, y: 0.1, width: 0.06, height: 0.04 },
    });

    const targets = buildFigureFocusTargets({
      dimension: dim,
      linkedPoints: [ptSamePage, ptSamePage, ptOtherPage],
      linkedNotes: [noteSamePage, noteOtherDrawing],
      drawingId: "drw-1",
      page: 1,
    });
    expect(targets.map((t) => [t.kind, t.label, t.page])).toEqual([
      ["dimension", "101", 1],
      ["point", "P1", 1],
      ["note", "N1", 1],
    ]);

    // When dimension marker is on page 2, page 1 figure still includes linked points/notes on page 1
    const page1OnlyLinked = buildFigureFocusTargets({
      dimension: {
        ...dim,
        marker: { drawingId: "drw-1", page: 2, x: 0.2, y: 0.2, width: 0.05, height: 0.03 },
      },
      linkedPoints: [ptSamePage],
      linkedNotes: [noteSamePage],
      drawingId: "drw-1",
      page: 1,
    });
    expect(page1OnlyLinked.map((t) => [t.kind, t.label])).toEqual([
      ["point", "P1"],
      ["note", "N1"],
    ]);

    expect(
      buildFigureFocusTargets({
        dimension: dim,
        linkedPoints: [ptSamePage],
        linkedNotes: [noteSamePage],
        drawingId: undefined,
        page: 1,
      }),
    ).toEqual([]);
  });

  it("buildMultiPreviewFocusTargets and buildFigureFocusTargets group joint definition sets", () => {
    const pt1 = makeDim({
      id: "pt-1",
      kind: "point",
      name: "P1",
      balloonNumber: 1,
      marker: { drawingId: "drw-1", page: 1, x: 0.2, y: 0.3, width: 0, height: 0 },
    });
    const pt2 = makeDim({
      id: "pt-2",
      kind: "point",
      name: "P2",
      balloonNumber: 2,
      marker: { drawingId: "drw-1", page: 1, x: 0.35, y: 0.4, width: 0, height: 0 },
    });
    const pt3 = makeDim({
      id: "pt-3",
      kind: "point",
      name: "P3",
      balloonNumber: 3,
      marker: { drawingId: "drw-1", page: 1, x: 0.7, y: 0.7, width: 0, height: 0 },
    });
    const dim = makeDim({
      id: "dim-j",
      kind: "gdt",
      name: "Flatness",
      balloonNumber: 401,
      linkedPointIds: ["pt-1", "pt-2", "pt-3"],
      linkedPointSets: [{ id: "set-plane", name: "Datum Plane", pointIds: ["pt-1", "pt-2"] }],
      marker: { drawingId: "drw-1", page: 1, x: 0.1, y: 0.1, width: 0.05, height: 0.03 },
    });

    const colSet: MeasurementColumnSpec = {
      key: "dim-j#set-plane",
      dimensionId: "dim-j",
      kind: "gdt",
      headerId: "401-Plane",
      instanceLabel: "Datum Plane",
      dimensionType: "SPC",
      specPrimary: "0.05",
      specSecondary: "",
      unit: "mm",
      isNumeric: true,
      linkedPointIds: ["pt-1", "pt-2"],
      dimension: dim,
    };
    const colSingle: MeasurementColumnSpec = {
      ...colSet,
      key: "dim-j#pt-3",
      headerId: "401-P3",
      instanceLabel: "P3",
      linkedPointIds: ["pt-3"],
    };

    const multiTargets = buildMultiPreviewFocusTargets(
      [colSet, colSingle],
      [dim, pt1, pt2, pt3],
    );
    expect(multiTargets.map((t) => [t.kind, t.label])).toEqual([
      ["dimension", "Flatness"],
      ["pointGroup", "Datum Plane"],
      ["point", "P3"],
    ]);

    const figTargets = buildFigureFocusTargets({
      dimension: dim,
      linkedPoints: [pt1, pt2, pt3],
      linkedNotes: [],
      drawingId: "drw-1",
      page: 1,
    });
    expect(figTargets.map((t) => [t.kind, t.label])).toEqual([
      ["dimension", "Flatness"],
      ["pointGroup", "Datum Plane"],
      ["point", "P3"],
    ]);
  });
});
