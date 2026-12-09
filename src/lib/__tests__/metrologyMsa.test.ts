import { describe, expect, it } from "vitest";
import type {
  Dimension,
  MetrologyDesign,
  MetrologyVerifyRow,
  PointGroup,
} from "../../types/project";
import type { MeasurementColumnSpec } from "../measurements";
import {
  DEFAULT_ARR_SETTINGS,
  DEFAULT_GRR_SETTINGS,
  applyVerifyImport,
  attributeValueToBoolean,
  buildMetrologyVerifyColumns,
  computeAnovaGrr,
  computeAttributeArr,
  extractToleranceWidth,
  generateVerifyStudyRows,
  normalizeAttributeValue,
  resolveArrPartStandard,
  updateDesignGrrStudy,
} from "../metrologyMsa";
import { buildMeasurementColumnsByTab } from "../measurements";
import {
  createEmptyMetrologyDimensionEntry,
  duplicateMetrologyDesign,
  lockMetrologyDesign,
} from "../metrology";

function makeDim(overrides: Partial<Dimension> = {}): Dimension {
  return {
    id: "dim-1",
    drawingId: "drw-1",
    annotsetId: "as-1",
    page: 1,
    kind: "linear",
    balloonNumber: 1,
    dimensionType: "CTQ",
    name: "Width",
    quantity: 1,
    nominal: "10.00",
    upperTol: "+0.50",
    lowerTol: "-0.50",
    unit: "mm",
    notes: "",
    marker: null,
    ...overrides,
  };
}

describe("metrologyMsa", () => {
  it("computes AIAG Two-Way ANOVA GRR with interaction pooling and chart series", () => {
    // 5 parts x 2 operators x 2 trials with clean part-to-part spread and tight repeatability
    const data: Record<string, Record<string, number[]>> = {
      Op1: {
        P1: [10.0, 10.02],
        P2: [10.2, 10.22],
        P3: [10.4, 10.38],
        P4: [10.6, 10.62],
        P5: [10.8, 10.78],
      },
      Op2: {
        P1: [10.01, 10.03],
        P2: [10.21, 10.19],
        P3: [10.41, 10.39],
        P4: [10.59, 10.61],
        P5: [10.81, 10.79],
      },
    };
    const rows: MetrologyVerifyRow[] = [];
    let idx = 0;
    for (const [op, parts] of Object.entries(data)) {
      for (const [part, trials] of Object.entries(parts)) {
        trials.forEach((val, tIdx) => {
          idx += 1;
          rows.push({
            id: `r-${idx}`,
            part,
            operator: op,
            trial: String(tIdx + 1),
            values: { "dim-1": String(val) },
          });
        });
      }
    }

    const res = computeAnovaGrr(rows, "dim-1", 1.0, DEFAULT_GRR_SETTINGS);
    expect(res.partsCount).toBe(5);
    expect(res.operatorsCount).toBe(2);
    expect(res.totalObservations).toBe(20);
    expect(res.ev).toBeGreaterThan(0);
    expect(res.pv).toBeGreaterThan(0.25);
    expect(res.grr).toBeLessThan(0.03);
    expect(res.pctGrrTv).toBeLessThan(10);
    expect(res.pctGrrTol).not.toBeNull();
    expect(res.pctGrrTol!).toBeLessThan(20);
    expect(res.ndc).toBeGreaterThanOrEqual(5);
    expect(res.pooled).toBe(true);
    expect(res.byPart).toHaveLength(5);
    expect(res.byOperator).toHaveLength(2);
    expect(res.rChart.points).toHaveLength(10);
    expect(res.xBarChart.points).toHaveLength(10);
  });

  it("computes Attribute Agreement Analysis (ARR) and Fleiss' Kappa", () => {
    expect(normalizeAttributeValue("pass")).toBe("OK");
    expect(normalizeAttributeValue("ng")).toBe("NG");
    expect(normalizeAttributeValue("maybe")).toBeNull();

    const standards: Record<string, Record<string, string>> = {
      P1: { "dim-2": "OK" },
      P2: { "dim-2": "OK" },
      P3: { "dim-2": "NG" },
      P4: { "dim-2": "NG" },
    };
    const rows: MetrologyVerifyRow[] = [];
    for (const op of ["Op1", "Op2"]) {
      for (const part of ["P1", "P2", "P3", "P4"]) {
        for (const trial of ["1", "2"]) {
          rows.push({
            id: `${op}-${part}-${trial}`,
            part,
            operator: op,
            trial,
            values: { "dim-2": standards[part]["dim-2"] },
          });
        }
      }
    }

    const perfect = computeAttributeArr(
      rows,
      standards,
      "dim-2",
      DEFAULT_ARR_SETTINGS,
    );
    expect(perfect.withinAvgPct).toBe(100);
    expect(perfect.betweenOperatorsPct).toBe(100);
    expect(perfect.allVsStandardPct).toBe(100);
    expect(perfect.fleissKappa).toBeCloseTo(1, 5);
    expect(perfect.verdict).toBe("pass");

    // Introduce disagreement on P2 for Op2 trial 2
    rows[rows.findIndex((r) => r.id === "Op2-P2-2")].values["dim-2"] = "NG";
    const partial = computeAttributeArr(
      rows,
      standards,
      "dim-2",
      DEFAULT_ARR_SETTINGS,
    );
    expect(partial.betweenOperatorsPct).toBe(75);
    expect(partial.allVsStandardPct).toBe(75);
    expect(partial.fleissKappa).toBeLessThan(1);
    expect(partial.partMatrix[1].allAgree).toBe(false);
  });

  it("separates Lab/Gage Variable & Attribute columns and expands multi-instance/point dimensions", () => {
    const d1 = makeDim({ id: "d1", balloonNumber: 1, quantity: 2, name: "Hole" });
    const d2 = makeDim({ id: "d2", balloonNumber: 2, kind: "gdt", name: "Flatness" });
    const pt1 = makeDim({ id: "pt1", balloonNumber: 3, kind: "point", name: "P1" });
    const pointGroups: PointGroup[] = [];

    const e1 = createEmptyMetrologyDimensionEntry("d1");
    e1.lab.outputType = "variable";
    e1.gage.outputType = "attribute";

    const e2 = createEmptyMetrologyDimensionEntry("d2");
    e2.lab.outputType = "attribute";
    e2.gage.outputType = "variable";

    const design: MetrologyDesign = {
      id: "mtd-1",
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      name: "MTD-01",
      createdAt: "2026-12-07T00:00:00Z",
      includedDimensionIds: ["d1", "d2"],
      entries: { d1: e1, d2: e2 },
    };

    const labVar = buildMetrologyVerifyColumns({
      design,
      allScopedDimensions: [d1, d2],
      allDimensions: [d1, d2, pt1],
      pointGroups,
      channel: "lab",
      outputType: "variable",
    });
    expect(labVar.map((c) => c.key)).toEqual(["d1#1", "d1#2"]);

    const gageAttr = buildMetrologyVerifyColumns({
      design,
      allScopedDimensions: [d1, d2],
      pointGroups,
      channel: "gage",
      outputType: "attribute",
    });
    expect(gageAttr.map((c) => c.key)).toEqual(["d1#1", "d1#2"]);

    const labAttr = buildMetrologyVerifyColumns({
      design,
      allScopedDimensions: [d1, d2],
      pointGroups,
      channel: "lab",
      outputType: "attribute",
    });
    expect(labAttr.map((c) => c.key)).toEqual(["d2"]);
  });

  it("locks design, creates clean unlocked duplicate, and imports matching Verify columns", () => {
    const d1 = makeDim({ id: "d1", balloonNumber: 1 });
    const d2 = makeDim({ id: "d2", balloonNumber: 2 });
    const base: MetrologyDesign = {
      id: "mtd-1",
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      name: "MTD-01",
      createdAt: "2026-12-07T00:00:00Z",
      includedDimensionIds: ["d1", "d2"],
      entries: {},
    };

    const locked = lockMetrologyDesign(base, "2026-12-07T01:00:00Z");
    expect(locked.locked).toBe(true);
    expect(locked.lockedAt).toBe("2026-12-07T01:00:00Z");

    const rows = generateVerifyStudyRows({ parts: 2, operators: 2, trials: 2 });
    rows[0].values["d1"] = "10.01";
    rows[0].values["d2"] = "10.02";
    const withVerify = updateDesignGrrStudy(locked, "lab", {
      settings: { ...DEFAULT_GRR_SETTINGS, parts: 2, operators: 2, trials: 2 },
      rows,
    });

    // Duplicate resets lock & clears verify
    const dup = duplicateMetrologyDesign({
      source: withVerify,
      existingDesigns: [withVerify],
      idFactory: (p) => `${p}-copy`,
    });
    expect(dup.locked).toBe(false);
    expect(dup.verify).toBeUndefined();

    // Remove d2 from dup, then import from withVerify -> only d1 is imported
    const dupOnlyD1: MetrologyDesign = {
      ...dup,
      includedDimensionIds: ["d1"],
    };
    const imported = applyVerifyImport({
      source: withVerify,
      target: dupOnlyD1,
      allScopedDimensions: [d1, d2],
      pointGroups: [],
    });
    expect(imported.verify?.grr?.lab?.rows[0].values).toEqual({ d1: "10.01" });
  });

  it("computes GRR % Tol Observed and % Repeat Values even before full ANOVA is ready", () => {
    // 1 operator, 2 parts -> insufficient for ANOVA, but enough for observed range & repeat values
    const partialRows: MetrologyVerifyRow[] = [
      { id: "r1", part: "P1", operator: "Op1", trial: "1", values: { "dim-1": "10.0" } },
      { id: "r2", part: "P1", operator: "Op1", trial: "2", values: { "dim-1": "10.0" } },
      { id: "r3", part: "P2", operator: "Op1", trial: "1", values: { "dim-1": "10.5" } },
      { id: "r4", part: "P2", operator: "Op1", trial: "2", values: { "dim-1": "10.2" } },
    ];
    const partial = computeAnovaGrr(partialRows, "dim-1", 1.0, DEFAULT_GRR_SETTINGS);
    expect(partial.verdict).toBe("insufficient");
    // Range = 10.5 - 10.0 = 0.5; tol = 1.0 => 50%
    expect(partial.pctTolObserved).toBeCloseTo(50, 5);
    // 4 values, 3 unique (10.0, 10.5, 10.2) => (4 - 3) / 4 = 25%
    expect(partial.pctRepeatValues).toBeCloseTo(25, 5);

    const noTol = computeAnovaGrr(partialRows, "dim-1", null, DEFAULT_GRR_SETTINGS);
    expect(noTol.pctTolObserved).toBeNull();
    expect(noTol.pctRepeatValues).toBeCloseTo(25, 5);
  });

  it("normalizes booleans for ARR and computes Miss Rate (β) and False Alarm Rate (α)", () => {
    expect(normalizeAttributeValue(true)).toBe("OK");
    expect(normalizeAttributeValue(false)).toBe("NG");
    expect(attributeValueToBoolean("1")).toBe(true);
    expect(attributeValueToBoolean("0")).toBe(false);
    expect(attributeValueToBoolean("OK")).toBe(true);
    expect(attributeValueToBoolean("NG")).toBe(false);
    expect(attributeValueToBoolean("")).toBeNull();

    const standards: Record<string, Record<string, boolean>> = {
      P1: { "dim-2": true },  // OK
      P2: { "dim-2": false }, // NG
    };
    const rows: MetrologyVerifyRow[] = [
      // P1 (std=OK): 3 OK, 1 NG => False Alarm = 1/4 = 25%
      { id: "1", part: "P1", operator: "Op1", trial: "1", values: { "dim-2": true } },
      { id: "2", part: "P1", operator: "Op1", trial: "2", values: { "dim-2": true } },
      { id: "3", part: "P1", operator: "Op2", trial: "1", values: { "dim-2": true } },
      { id: "4", part: "P1", operator: "Op2", trial: "2", values: { "dim-2": false } },
      // P2 (std=NG): 3 NG, 1 OK => Miss Rate = 1/4 = 25%
      { id: "5", part: "P2", operator: "Op1", trial: "1", values: { "dim-2": false } },
      { id: "6", part: "P2", operator: "Op1", trial: "2", values: { "dim-2": false } },
      { id: "7", part: "P2", operator: "Op2", trial: "1", values: { "dim-2": false } },
      { id: "8", part: "P2", operator: "Op2", trial: "2", values: { "dim-2": true } },
    ];

    const res = computeAttributeArr(rows, standards, "dim-2", DEFAULT_ARR_SETTINGS);
    expect(res.hasStandards).toBe(true);
    expect(res.missRatePct).toBeCloseTo(25, 5);
    expect(res.falseAlarmRatePct).toBeCloseTo(25, 5);
    expect(res.verdict).toBe("fail");

    const noStd = computeAttributeArr(rows, {}, "dim-2", DEFAULT_ARR_SETTINGS);
    expect(noStd.hasStandards).toBe(false);
    expect(noStd.missRatePct).toBeNull();
    expect(noStd.falseAlarmRatePct).toBeNull();
  });

  it("derives OK/NG from numeric ARR references for linear, gdt, and numeric requirement columns while preserving boolean/legacy compatibility", () => {
    const linDim = makeDim({
      id: "lin-1",
      kind: "linear",
      nominal: "10.0",
      upperTol: "0.5",
      lowerTol: "0.5",
    });
    const gdtDim = makeDim({
      id: "gdt-1",
      balloonNumber: 2,
      kind: "gdt",
      gdt: {
        symbol: "flatness",
        tolerance: "0.2",
        diameterZone: false,
        materialCondition: "RFS",
        datums: [],
      },
    });
    const reqNumDim = makeDim({
      id: "req-num",
      balloonNumber: 3,
      kind: "requirement",
      nominal: "5.0",
      upperTol: "1.0",
      lowerTol: "1.0",
      requirementInputMode: "numeric",
    });
    const reqBoolDim = makeDim({
      id: "req-bool",
      balloonNumber: 4,
      kind: "requirement",
      requirementInputMode: "boolean",
    });
    const cols = buildMeasurementColumnsByTab(
      [linDim, gdtDim, reqNumDim, reqBoolDim],
      [],
    ).dimensions;
    const linCol = cols.find((c) => c.key === "lin-1")!;
    const gdtCol = cols.find((c) => c.key === "gdt-1")!;
    const reqNumCol = cols.find((c) => c.key === "req-num")!;
    const reqBoolCol = cols.find((c) => c.key === "req-bool")!;

    expect(resolveArrPartStandard("10.2", linCol)).toEqual({
      standard: "OK",
      numericRef: 10.2,
    });
    expect(resolveArrPartStandard("10.6", linCol)).toEqual({
      standard: "NG",
      numericRef: 10.6,
    });
    expect(resolveArrPartStandard("9.4", linCol)).toEqual({
      standard: "NG",
      numericRef: 9.4,
    });
    // "0" and "1" in numeric columns must be parsed as numbers, not booleans!
    expect(resolveArrPartStandard("0", gdtCol)).toEqual({
      standard: "OK",
      numericRef: 0,
    });
    expect(resolveArrPartStandard("1", gdtCol)).toEqual({
      standard: "NG",
      numericRef: 1,
    });
    expect(resolveArrPartStandard("5.5", reqNumCol)).toEqual({
      standard: "OK",
      numericRef: 5.5,
    });
    // Legacy boolean fallback on numeric column
    expect(resolveArrPartStandard(true, linCol)).toEqual({
      standard: "OK",
      numericRef: null,
    });
    // Boolean requirement column keeps boolean behavior
    expect(resolveArrPartStandard("OK", reqBoolCol)).toEqual({
      standard: "OK",
      numericRef: null,
    });
    expect(resolveArrPartStandard("0", reqBoolCol)).toEqual({
      standard: "NG",
      numericRef: null,
    });
  });

  it("distinguishes wide sample spread vs. strong gage capability and fits Probit analytic GRR when transition exists", () => {
    const linDim = makeDim({
      id: "lin-1",
      kind: "linear",
      nominal: "10.0",
      upperTol: "0.5",
      lowerTol: "0.5",
    }); // LSL = 9.5, USL = 10.5, Tol = 1.0
    const linCol = buildMeasurementColumnsByTab([linDim], []).dimensions[0];

    // Case 1: Wide sample spread (100% agreement, but huge gap across USL=10.5)
    const wideStandards: Record<string, Record<string, string>> = {
      P1: { "lin-1": "10.0" },
      P2: { "lin-1": "10.1" },
      P3: { "lin-1": "10.8" },
      P4: { "lin-1": "10.9" },
    };
    const wideRows: MetrologyVerifyRow[] = [];
    for (const op of ["Op1", "Op2"]) {
      for (const part of ["P1", "P2", "P3", "P4"]) {
        const rating = Number(wideStandards[part]["lin-1"]) <= 10.5 ? "OK" : "NG";
        for (const trial of ["1", "2"]) {
          wideRows.push({
            id: `${op}-${part}-${trial}`,
            part,
            operator: op,
            trial,
            values: { "lin-1": rating },
          });
        }
      }
    }
    const wideRes = computeAttributeArr(
      wideRows,
      wideStandards,
      "lin-1",
      DEFAULT_ARR_SETTINGS,
      linCol,
    );
    expect(wideRes.verdict).toBe("pass");
    expect(wideRes.numericAnalysis?.diagnosis).toBe("wide_sample_spread");
    expect(wideRes.numericAnalysis?.boundaryGapPctTol).toBeCloseTo(70, 5);
    expect(
      wideRes.numericAnalysis?.limits.find((l) => l.side === "usl")
        ?.probitStatus,
    ).toBe("step_separation");

    // Case 2: Strong capability (borderline samples tightly bracketing USL=10.5, 100% agreement)
    const tightStandards: Record<string, Record<string, string>> = {
      P1: { "lin-1": "10.42" },
      P2: { "lin-1": "10.46" },
      P3: { "lin-1": "10.54" },
      P4: { "lin-1": "10.58" },
    };
    const tightRows: MetrologyVerifyRow[] = [];
    for (const op of ["Op1", "Op2"]) {
      for (const part of ["P1", "P2", "P3", "P4"]) {
        const rating = Number(tightStandards[part]["lin-1"]) <= 10.5 ? "OK" : "NG";
        for (const trial of ["1", "2"]) {
          tightRows.push({
            id: `${op}-${part}-${trial}`,
            part,
            operator: op,
            trial,
            values: { "lin-1": rating },
          });
        }
      }
    }
    const tightRes = computeAttributeArr(
      tightRows,
      tightStandards,
      "lin-1",
      DEFAULT_ARR_SETTINGS,
      linCol,
    );
    expect(tightRes.verdict).toBe("pass");
    expect(tightRes.numericAnalysis?.diagnosis).toBe("strong_capability");
    expect(tightRes.numericAnalysis?.boundaryGapPctTol).toBeCloseTo(8, 5);

    // Case 3: Transition zone -> Probit IRLS fits bias & repeatability
    const probitStandards: Record<string, Record<string, string>> = {
      P1: { "lin-1": "10.40" }, // 0/4 NG
      P2: { "lin-1": "10.48" }, // 1/4 NG
      P3: { "lin-1": "10.50" }, // 2/4 NG
      P4: { "lin-1": "10.52" }, // 3/4 NG
      P5: { "lin-1": "10.60" }, // 4/4 NG
    };
    const ngCounts: Record<string, number> = {
      P1: 0,
      P2: 1,
      P3: 2,
      P4: 3,
      P5: 4,
    };
    const probitRows: MetrologyVerifyRow[] = [];
    for (const part of ["P1", "P2", "P3", "P4", "P5"]) {
      let rem = ngCounts[part];
      for (const op of ["Op1", "Op2"]) {
        for (const trial of ["1", "2"]) {
          const val = rem > 0 ? "NG" : "OK";
          if (rem > 0) rem -= 1;
          probitRows.push({
            id: `${op}-${part}-${trial}`,
            part,
            operator: op,
            trial,
            values: { "lin-1": val },
          });
        }
      }
    }
    const probitRes = computeAttributeArr(
      probitRows,
      probitStandards,
      "lin-1",
      DEFAULT_ARR_SETTINGS,
      linCol,
    );
    expect(probitRes.numericAnalysis?.probitFitted).toBe(true);
    const uslLim = probitRes.numericAnalysis?.limits.find(
      (l) => l.side === "usl",
    );
    expect(uslLim?.probitStatus).toBe("fitted");
    expect(uslLim?.mu50).toBeCloseTo(10.5, 2);
    expect(uslLim?.bias).toBeCloseTo(0, 2);
    expect(uslLim?.repeatabilitySd).toBeGreaterThan(0);
    expect(uslLim?.analyticGrrPctTol).not.toBeNull();
  });

  it("extracts tolerance width using Q-One signed magnitude convention", () => {
    const makeCol = (
      kind: MeasurementColumnSpec["kind"],
      dimOverrides: Partial<Dimension>,
    ): MeasurementColumnSpec => {
      const dim = makeDim({ kind, ...dimOverrides });
      return {
        key: dim.id,
        dimensionId: dim.id,
        kind,
        headerId: dim.name,
        instanceLabel: "",
        dimensionType: dim.dimensionType,
        specPrimary: dim.nominal,
        specSecondary: "",
        unit: dim.unit,
        isNumeric: kind === "linear" || kind === "gdt",
        dimension: dim,
      };
    };

    // Symmetric bilateral tolerance: 285.65 ±0.15 -> upperTol "0.15", lowerTol "0.15" => 0.30
    expect(
      extractToleranceWidth(makeCol("linear", { nominal: "285.65", upperTol: "0.15", lowerTol: "0.15" })),
    ).toBeCloseTo(0.3, 10);

    // Asymmetric bilateral tolerance: +0.20 / -0.10 => 0.30
    expect(
      extractToleranceWidth(makeCol("linear", { upperTol: "0.20", lowerTol: "0.10" })),
    ).toBeCloseTo(0.3, 10);

    // Both-positive bilateral tolerance: +0.20 / +0.05 (upperTol "0.20", lowerTol "-0.05") => 0.15
    expect(
      extractToleranceWidth(makeCol("linear", { upperTol: "0.20", lowerTol: "-0.05" })),
    ).toBeCloseTo(0.15, 10);

    // Both-negative bilateral tolerance: -0.05 / -0.20 (upperTol "-0.05", lowerTol "0.20") => 0.15
    expect(
      extractToleranceWidth(makeCol("linear", { upperTol: "-0.05", lowerTol: "0.20" })),
    ).toBeCloseTo(0.15, 10);

    // Zero-bound bilateral tolerance: +0.15 / -0 => 0.15
    expect(
      extractToleranceWidth(makeCol("linear", { upperTol: "0.15", lowerTol: "0" })),
    ).toBeCloseTo(0.15, 10);

    // One-sided tolerances with empty string must return null
    expect(
      extractToleranceWidth(makeCol("linear", { upperTol: "0.15", lowerTol: "" })),
    ).toBeNull();
    expect(
      extractToleranceWidth(makeCol("linear", { upperTol: "", lowerTol: "0.15" })),
    ).toBeNull();

    // Zero or inverted tolerance width must return null
    expect(
      extractToleranceWidth(makeCol("linear", { upperTol: "0", lowerTol: "0" })),
    ).toBeNull();
    expect(
      extractToleranceWidth(makeCol("linear", { upperTol: "-0.20", lowerTol: "0.10" })),
    ).toBeNull();

    // GD&T tolerance
    expect(
      extractToleranceWidth(
        makeCol("gdt", {
          gdt: {
            symbol: "position",
            diameterZone: true,
            tolerance: "0.10",
            materialCondition: "",
            datums: [],
          },
        }),
      ),
    ).toBeCloseTo(0.1, 10);
    expect(
      extractToleranceWidth(
        makeCol("gdt", {
          gdt: {
            symbol: "position",
            diameterZone: true,
            tolerance: "",
            materialCondition: "",
            datums: [],
          },
        }),
      ),
    ).toBeNull();
    expect(
      extractToleranceWidth(
        makeCol("gdt", {
          gdt: {
            symbol: "position",
            diameterZone: true,
            tolerance: "0",
            materialCondition: "",
            datums: [],
          },
        }),
      ),
    ).toBeNull();

    // Non-linear/non-GD&T column kind
    expect(
      extractToleranceWidth(makeCol("requirement", { upperTol: "0.15", lowerTol: "0.15" })),
    ).toBeNull();
  });
});
