import { describe, expect, it } from "vitest";
import type { Dimension, MarkerPosition, MeasurementSampleRow } from "../../types/project";
import type { MeasurementColumnSpec } from "../measurements";
import {
  computeCpkDistribution,
  computeMarkerFocusRegion,
  extractNumericColumnSamples,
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
