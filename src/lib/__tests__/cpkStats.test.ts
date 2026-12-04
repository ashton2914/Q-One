import { describe, expect, it } from "vitest";
import type { MeasurementColumnSpec } from "../measurements";
import type { Dimension, MeasurementSampleRow } from "../../types/project";
import {
  CPK_STAT_ROW_KEYS,
  FAI_STAT_ROW_KEYS,
  GENERAL_STAT_ROW_KEYS,
  computeColumnCpkStats,
  formatCpkStatValue,
  normalCdf,
  resolveColumnSpecLimits,
} from "../cpkStats";

function makeDim(overrides: Partial<Dimension> = {}): Dimension {
  return {
    id: "dim-1",
    drawingId: "drw-1",
    kind: "linear",
    balloonNumber: 1,
    dimensionType: "CTF",
    name: "101",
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

function makeCol(
  overrides: Partial<MeasurementColumnSpec> = {},
  dimOverrides: Partial<Dimension> = {},
): MeasurementColumnSpec {
  const dimension = makeDim(dimOverrides);
  return {
    key: dimension.id,
    dimensionId: dimension.id,
    kind: "linear",
    headerId: dimension.name,
    instanceLabel: "",
    dimensionType: dimension.dimensionType,
    specPrimary: dimension.nominal,
    specSecondary: "",
    unit: dimension.unit,
    isNumeric: true,
    dimension,
    ...overrides,
  };
}

function makeRows(key: string, values: string[]): MeasurementSampleRow[] {
  return values.map((v, i) => ({
    id: `row-${i}`,
    attributes: {},
    values: v === "" ? {} : { [key]: v },
  }));
}

describe("cpkStats", () => {
  it("resolves USL and LSL across linear, GD&T, and non-dimensional specs", () => {
    const sym = makeCol({}, { nominal: "10.0", upperTol: "0.2", lowerTol: "0.2" });
    expect(resolveColumnSpecLimits(sym)).toEqual({ usl: 10.2, lsl: 9.8 });

    const asym = makeCol({}, { nominal: "0.10", upperTol: "0.20", lowerTol: "0.10" });
    const asymLimits = resolveColumnSpecLimits(asym);
    expect(asymLimits.usl).toBeCloseTo(0.3, 10);
    expect(asymLimits.lsl).toBeCloseTo(0.0, 10);

    // Negative lowerTol ("-0.05") means +0.05 above nominal in Q-One convention
    const bothPos = makeCol({}, { nominal: "0.10", upperTol: "0.20", lowerTol: "-0.05" });
    const bothPosLimits = resolveColumnSpecLimits(bothPos);
    expect(bothPosLimits.usl).toBeCloseTo(0.3, 10);
    expect(bothPosLimits.lsl).toBeCloseTo(0.15, 10);

    const upperOnly = makeCol({}, { nominal: "0.10", upperTol: "0.20", lowerTol: "" });
    const upperOnlyLimits = resolveColumnSpecLimits(upperOnly);
    expect(upperOnlyLimits.usl).toBeCloseTo(0.3, 10);
    expect(upperOnlyLimits.lsl).toBeNull();

    const gdt = makeCol(
      { kind: "gdt" },
      {
        kind: "gdt",
        nominal: "",
        upperTol: "",
        lowerTol: "",
        gdt: {
          symbol: "position",
          tolerance: "0.10",
          diameterZone: true,
          materialCondition: "",
          datums: [],
        },
      },
    );
    expect(resolveColumnSpecLimits(gdt)).toEqual({ usl: 0.1, lsl: null });

    const nonDim = makeCol({ kind: "non_dimensional" }, { kind: "non_dimensional" });
    expect(resolveColumnSpecLimits(nonDim)).toEqual({ usl: null, lsl: null });
  });

  it("computes normalCdf accurately", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(3)).toBeCloseTo(0.99865, 4);
    expect(normalCdf(-3)).toBeCloseTo(0.00135, 4);
  });

  it("returns all null stats for empty or non-numeric rows", () => {
    const col = makeCol();
    const stats = computeColumnCpkStats(col, makeRows("dim-1", ["", "abc"]));
    for (const k of CPK_STAT_ROW_KEYS) {
      expect(stats[k]).toBeNull();
      expect(formatCpkStatValue(k, stats)).toBe("—");
    }
  });

  it("computes max, min, mean, actualYield for n=1 and leaves stdDev/cp/cpk/estYield null", () => {
    const col = makeCol({}, { nominal: "10.0", upperTol: "0.2", lowerTol: "0.2" });
    const stats = computeColumnCpkStats(col, makeRows("dim-1", ["10.1"]));
    expect(stats.max).toBeCloseTo(10.1, 6);
    expect(stats.min).toBeCloseTo(10.1, 6);
    expect(stats.mean).toBeCloseTo(10.1, 6);
    expect(stats.actualYield).toBe(1);
    expect(stats.stdDev).toBeNull();
    expect(stats.cp).toBeNull();
    expect(stats.cpkU).toBeNull();
    expect(stats.cpkL).toBeNull();
    expect(stats.cpk).toBeNull();
    expect(stats.estYield).toBeNull();
  });

  it("computes full two-sided CPK statistics and yields for n >= 2", () => {
    const col = makeCol({}, { nominal: "10.0", upperTol: "0.5", lowerTol: "0.5" });
    // Values: 9.8, 10.0, 10.2, 10.0 -> mean=10.0, sample stdDev = sqrt(0.08/3) = 0.1632993
    const stats = computeColumnCpkStats(
      col,
      makeRows("dim-1", ["9.8", "10.0", "10.2", "10.0"]),
    );
    const expectedS = Math.sqrt(0.08 / 3);
    expect(stats.max).toBeCloseTo(10.2, 6);
    expect(stats.min).toBeCloseTo(9.8, 6);
    expect(stats.mean).toBeCloseTo(10.0, 6);
    expect(stats.stdDev).toBeCloseTo(expectedS, 6);
    expect(stats.cp).toBeCloseTo(1.0 / (6 * expectedS), 5);
    expect(stats.cpkU).toBeCloseTo(0.5 / (3 * expectedS), 5);
    expect(stats.cpkL).toBeCloseTo(0.5 / (3 * expectedS), 5);
    expect(stats.cpk).toBeCloseTo(0.5 / (3 * expectedS), 5);
    expect(stats.actualYield).toBe(1);
    expect(stats.estYield).toBeCloseTo(
      normalCdf(0.5 / expectedS) - normalCdf(-0.5 / expectedS),
      5,
    );
  });

  it("computes one-sided GD&T CPK (cp=null, cpkL=null, cpk=cpkU)", () => {
    const gdt = makeCol(
      { kind: "gdt", key: "gdt-1", dimensionId: "gdt-1" },
      {
        id: "gdt-1",
        kind: "gdt",
        nominal: "",
        upperTol: "",
        lowerTol: "",
        gdt: {
          symbol: "flatness",
          tolerance: "0.10",
          diameterZone: false,
          materialCondition: "",
          datums: [],
        },
      },
    );
    const stats = computeColumnCpkStats(
      gdt,
      makeRows("gdt-1", ["0.02", "0.04", "0.06", "0.12"]),
    );
    expect(stats.cp).toBeNull();
    expect(stats.cpkL).toBeNull();
    expect(stats.cpkU).not.toBeNull();
    expect(stats.cpk).toBe(stats.cpkU);
    expect(stats.actualYield).toBeCloseTo(0.75, 6);
    expect(stats.estYield).not.toBeNull();
  });

  it("handles zero-variance samples and boolean non-dimensional columns", () => {
    const col = makeCol({}, { nominal: "10.0", upperTol: "0.2", lowerTol: "0.2" });
    const zeroVar = computeColumnCpkStats(col, makeRows("dim-1", ["10.0", "10.0"]));
    expect(zeroVar.stdDev).toBe(0);
    expect(zeroVar.cp).toBeNull();
    expect(zeroVar.cpk).toBeNull();
    expect(zeroVar.actualYield).toBe(1);
    expect(zeroVar.estYield).toBe(1);

    const boolCol = makeCol(
      {
        key: "nd-bool",
        dimensionId: "nd-bool",
        kind: "non_dimensional",
        isNumeric: false,
        inputMode: "boolean",
      },
      { id: "nd-bool", kind: "non_dimensional", nominal: "", upperTol: "", lowerTol: "" },
    );
    const boolStats = computeColumnCpkStats(
      boolCol,
      makeRows("nd-bool", ["PASS", "PASS", "FAIL", "PASS"]),
    );
    expect(boolStats.actualYield).toBeCloseTo(0.75, 6);
    expect(boolStats.max).toBeNull();
    expect(boolStats.cpk).toBeNull();
    expect(formatCpkStatValue("actualYield", boolStats)).toBe("75.00%");
    expect(boolStats.faiJudgment).toBe("REJECT");
  });

  it("computes FAI max/min % of tolerance and PASS / ALERT / REJECT judgment for symmetric, asymmetric, one-sided, and boolean specs", () => {
    expect(GENERAL_STAT_ROW_KEYS).toEqual([
      "max",
      "min",
      "mean",
      "stdDev",
    ]);
    expect(FAI_STAT_ROW_KEYS).toEqual([
      "max",
      "min",
      "mean",
      "stdDev",
      "maxTolPct",
      "minTolPct",
      "faiJudgment",
    ]);

    const sym = makeCol({}, { nominal: "10.0", upperTol: "0.2", lowerTol: "0.2" });
    const passStats = computeColumnCpkStats(sym, makeRows("dim-1", ["9.95", "10.10"]));
    expect(passStats.maxTolPct).toBeCloseTo(0.5, 6);
    expect(passStats.minTolPct).toBeCloseTo(-0.25, 6);
    expect(passStats.faiJudgment).toBe("PASS");
    expect(formatCpkStatValue("maxTolPct", passStats)).toBe("50.0%");
    expect(formatCpkStatValue("minTolPct", passStats)).toBe("-25.0%");
    expect(formatCpkStatValue("faiJudgment", passStats)).toBe("PASS");

    const alertStats = computeColumnCpkStats(sym, makeRows("dim-1", ["9.85", "10.05"]));
    expect(alertStats.minTolPct).toBeCloseTo(-0.75, 6);
    expect(alertStats.faiJudgment).toBe("ALERT");

    const rejectStats = computeColumnCpkStats(sym, makeRows("dim-1", ["10.25"]));
    expect(rejectStats.maxTolPct).toBeCloseTo(1.25, 6);
    expect(rejectStats.faiJudgment).toBe("REJECT");

    // Asymmetric: 0.10 +0.20 / -0.10 -> LSL=0.00, USL=0.30, M=0.15, H=0.15
    const asym = makeCol({}, { nominal: "0.10", upperTol: "0.20", lowerTol: "0.10" });
    const asymAlert = computeColumnCpkStats(asym, makeRows("dim-1", ["0.05", "0.20"]));
    expect(asymAlert.minTolPct).toBeCloseTo(-0.666667, 4);
    expect(asymAlert.maxTolPct).toBeCloseTo(0.333333, 4);
    expect(asymAlert.faiJudgment).toBe("ALERT");

    const asymReject = computeColumnCpkStats(asym, makeRows("dim-1", ["0.31"]));
    expect(asymReject.maxTolPct).toBeGreaterThan(1.0);
    expect(asymReject.faiJudgment).toBe("REJECT");

    // One-sided GD&T (tolerance = 0.10)
    const gdt = makeCol(
      { kind: "gdt", key: "gdt-1", dimensionId: "gdt-1" },
      {
        id: "gdt-1",
        kind: "gdt",
        nominal: "",
        upperTol: "",
        lowerTol: "",
        gdt: {
          symbol: "flatness",
          tolerance: "0.10",
          diameterZone: false,
          materialCondition: "",
          datums: [],
        },
      },
    );
    expect(computeColumnCpkStats(gdt, makeRows("gdt-1", ["0.02", "0.06"]))).toMatchObject({
      maxTolPct: expect.closeTo(0.6, 6),
      minTolPct: expect.closeTo(0.2, 6),
      faiJudgment: "PASS",
    });
    expect(computeColumnCpkStats(gdt, makeRows("gdt-1", ["0.07"])).faiJudgment).toBe("ALERT");
    expect(computeColumnCpkStats(gdt, makeRows("gdt-1", ["0.12"])).faiJudgment).toBe("REJECT");

    // Boolean all PASS -> PASS
    const boolCol = makeCol(
      {
        key: "nd-bool",
        dimensionId: "nd-bool",
        kind: "non_dimensional",
        isNumeric: false,
        inputMode: "boolean",
      },
      { id: "nd-bool", kind: "non_dimensional", nominal: "", upperTol: "", lowerTol: "" },
    );
    expect(
      computeColumnCpkStats(boolCol, makeRows("nd-bool", ["PASS", "PASS"])).faiJudgment,
    ).toBe("PASS");
  });
});
