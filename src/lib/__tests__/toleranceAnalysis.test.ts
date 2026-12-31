import { describe, expect, it } from "vitest";
import type {
  Dimension,
  DrawingEntry,
  MeasurementDataset,
  Part,
  ToleranceAnalysis,
  ToleranceAnalysisCase,
} from "../../types/project";
import {
  collectImportableAnnotsetDimensions,
  collectLinkableMeasurementColumns,
  collectLinkableMeasurementReportsForAnnotsetRef,
  collectPartSubtree,
  computeToleranceAnalysis,
  createCaseFromDimension,
  createContributorFromDimension,
  createToleranceAnalysis,
  createToleranceAnalysisCase,
  duplicateToleranceAnalysis,
  duplicateToleranceAnalysisCase,
  linkCaseToDimension,
  solveBidirectionalToleranceAllocation,
  solveToleranceAllocation,
  syncContributorFromAnnotset,
} from "../toleranceAnalysis";

function makePart(id: string, parentId: string | null, name: string, drawingIds: string[] = []): Part {
  return {
    id,
    parentId,
    name,
    partNumber: id.toUpperCase(),
    notes: "",
    drawingIds,
    latestDrawingId: drawingIds[0] ?? null,
  };
}

function makeBaseAnalysis(overrides: Partial<ToleranceAnalysisCase> = {}): ToleranceAnalysisCase {
  return {
    id: "tac-1",
    targetId: "G-01",
    description: "Gap A",
    method: "rss",
    targetSigma: 3,
    modifiedRssFactor: 1.5,
    monteCarloSamples: 20000,
    monteCarloSeed: 42,
    targetSpec: { nominal: "2.0", lsl: "1.7", usl: "2.3" },
    contributors: [
      {
        id: "c1",
        name: "Housing",
        sign: 1,
        sensitivity: 1,
        nominal: "25",
        upperTol: "0.15",
        lowerTol: "0.15",
        distribution: "normal",
        sigmaSource: "manual",
        manualSigma: 3,
      },
      {
        id: "c2",
        name: "PCB",
        sign: -1,
        sensitivity: 1,
        nominal: "1.6",
        upperTol: "0.1",
        lowerTol: "0.1",
        distribution: "normal",
        sigmaSource: "manual",
        manualSigma: 3,
      },
      {
        id: "c3",
        name: "Standoff",
        sign: -1,
        sensitivity: 1,
        nominal: "21.4",
        upperTol: "0.2",
        lowerTol: "0.2",
        distribution: "normal",
        sigmaSource: "manual",
        manualSigma: 3,
      },
    ],
    ...overrides,
  };
}

describe("toleranceAnalysis", () => {
  it("defaults new TA study with one RSS case and sensible parameters", () => {
    const ta = createToleranceAnalysis("p1", [], "Housing Stackup");
    expect(ta.partId).toBe("p1");
    expect(ta.kind).toBe("tolerance_analysis");
    expect(ta.name).toBe("Housing Stackup");
    expect(ta.cases).toHaveLength(1);
    expect(ta.cases[0].method).toBe("rss");
    expect(ta.cases[0].targetSigma).toBe(3);
    expect(ta.cases[0].modifiedRssFactor).toBe(1.5);
  });

  it("duplicates TA study and individual cases with distinct IDs", () => {
    const srcCase = makeBaseAnalysis();
    const dupCase = duplicateToleranceAnalysisCase(srcCase);
    expect(dupCase.id).not.toBe(srcCase.id);
    expect(dupCase.contributors[0].id).not.toBe(srcCase.contributors[0].id);

    const study: ToleranceAnalysis = {
      id: "ta-1",
      partId: "p1",
      kind: "tolerance_analysis",
      name: "Housing Stackup",
      unit: "mm",
      cases: [srcCase, createToleranceAnalysisCase({ targetId: "G-02" })],
      createdAt: "2026-12-30T00:00:00Z",
    };
    const dupStudy = duplicateToleranceAnalysis(study, [study]);
    expect(dupStudy.id).not.toBe(study.id);
    expect(dupStudy.name).toBe("Housing Stackup Copy");
    expect(dupStudy.cases).toHaveLength(2);
    expect(dupStudy.cases[0].id).not.toBe(study.cases[0].id);
  });

  it("computes Worst-Case, RSS, and Modified RSS individually", () => {
    // Worst-Case: 2.0 ± (0.15 + 0.1 + 0.2) = 2.0 ± 0.45 -> FAIL [1.7, 2.3]
    const wcRes = computeToleranceAnalysis(makeBaseAnalysis({ method: "worst_case" }));
    expect(wcRes.activeMethod).toBe("worst_case");
    expect(wcRes.active.mean).toBeCloseTo(2.0, 6);
    expect(wcRes.active.halfTol).toBeCloseTo(0.45, 6);
    expect(wcRes.active.min).toBeCloseTo(1.55, 6);
    expect(wcRes.active.max).toBeCloseTo(2.45, 6);
    expect(wcRes.active.pass).toBe(false);

    // RSS: sqrt(0.15^2 + 0.1^2 + 0.2^2) = sqrt(0.0725) ≈ 0.26925824 -> PASS [1.7, 2.3]
    const expectedRss = Math.sqrt(0.15 ** 2 + 0.1 ** 2 + 0.2 ** 2);
    const rssRes = computeToleranceAnalysis(makeBaseAnalysis({ method: "rss" }));
    expect(rssRes.active.halfTol).toBeCloseTo(expectedRss, 6);
    expect(rssRes.active.pass).toBe(true);
    expect(rssRes.active.cp).toBeCloseTo(0.3 / expectedRss, 5);
    expect(rssRes.active.cpk).toBeCloseTo(0.3 / expectedRss, 5);
    expect(rssRes.active.estYield).toBeGreaterThan(0.999);

    // Variance contribution sum = 100%
    const sumShare = rssRes.contributions.reduce((acc, c) => acc + c.varianceSharePct, 0);
    expect(sumShare).toBeCloseTo(100, 5);
    expect(rssRes.contributions[2].varianceSharePct).toBeCloseTo((0.04 / 0.0725) * 100, 4);

    // Modified RSS: 1.5 * RSS ≈ 0.403887 -> FAIL [1.7, 2.3]
    const mrssRes = computeToleranceAnalysis(makeBaseAnalysis({ method: "modified_rss" }));
    expect(mrssRes.active.halfTol).toBeCloseTo(1.5 * expectedRss, 6);
    expect(mrssRes.active.pass).toBe(false);
  });

  it("returns null Cp/Cpk/Yield when LSL >= USL", () => {
    const res = computeToleranceAnalysis(
      makeBaseAnalysis({ targetSpec: { nominal: "12", lsl: "1", usl: "1" } }),
    );
    expect(res.active.cp).toBeNull();
    expect(res.active.cpk).toBeNull();
    expect(res.active.estYield).toBeNull();
    expect(res.active.pass).toBe(false);
  });

  it("resolves targetSpec from nominal + upperTol / lowerTol", () => {
    const res = computeToleranceAnalysis(
      makeBaseAnalysis({
        method: "rss",
        targetSpec: { nominal: "2", upperTol: "0.5", lowerTol: "0.5" },
      }),
    );
    expect(res.lsl).toBeCloseTo(1.5, 6);
    expect(res.usl).toBeCloseTo(2.5, 6);
    expect(res.active.pass).toBe(true);
    expect(res.active.cp).toBeGreaterThan(1.5);

    const resSigned = computeToleranceAnalysis(
      makeBaseAnalysis({
        method: "rss",
        targetSpec: { nominal: "2", upperTol: "+0.5", lowerTol: "-0.5" },
      }),
    );
    expect(resSigned.lsl).toBeCloseTo(1.5, 6);
    expect(resSigned.usl).toBeCloseTo(2.5, 6);
    expect(resSigned.active.pass).toBe(true);
  });

  it("applies meanShift (k) conservatively to RSS without affecting Worst-Case and ignores when empirical mean is active", () => {
    const base = makeBaseAnalysis({
      method: "rss",
      targetSpec: { nominal: "2", upperTol: "0.5", lowerTol: "0.5" },
      contributors: [
        {
          id: "c1",
          name: "A",
          sign: 1,
          sensitivity: 2,
          meanShift: 0.25,
          nominal: "10",
          upperTol: "0.2",
          lowerTol: "0.2",
          distribution: "normal",
          sigmaSource: "manual",
          manualSigma: 3,
        },
      ],
    });
    const wcRes = computeToleranceAnalysis({ ...base, method: "worst_case" });
    expect(wcRes.active.halfTol).toBeCloseTo(0.4, 6);

    const rssRes = computeToleranceAnalysis(base);
    // halfTol = S*k*t + S*t = 2*0.25*0.2 + 2*0.2 = 0.1 + 0.4 = 0.5
    expect(rssRes.active.halfTol).toBeCloseTo(0.5, 6);
    expect(rssRes.contributions[0].resolved.meanShift).toBeCloseTo(0.25, 6);
    expect(rssRes.contributions[0].resolved.meanShiftAmount).toBeCloseTo(0.1, 6);

    // When empirical mean is active from a resolved measurement dataset, manual meanShift is ignored
    const dims: Dimension[] = [
      {
        id: "dim-ms",
        drawingId: "drw-ms",
        annotsetId: "ann-ms",
        kind: "linear",
        balloonNumber: 1,
        dimensionType: "",
        name: "A",
        quantity: 1,
        nominal: "10",
        upperTol: "0.2",
        lowerTol: "0.2",
        unit: "mm",
        notes: "",
        marker: null,
      },
    ];
    const datasets: MeasurementDataset[] = [
      {
        id: "meas-ms",
        partId: "p1",
        drawingId: "drw-ms",
        annotsetId: "ann-ms",
        type: "cpk",
        name: "Run MS",
        createdAt: "2026-01-01",
        attributeColumns: [],
        rows: [
          { id: "r1", attributes: {}, values: { "dim-ms": "10.00" } },
          { id: "r2", attributes: {}, values: { "dim-ms": "10.04" } },
        ],
      },
    ];
    const empCols = collectLinkableMeasurementColumns(
      [makePart("p1", null, "A")],
      dims,
      [],
      datasets,
      "p1",
    );
    const empRes = computeToleranceAnalysis(
      {
        ...base,
        contributors: [
          {
            ...base.contributors[0],
            taInputMode: "measurement",
            sigmaSource: "measurement",
            measurementRef: {
              partId: "p1",
              datasetId: "meas-ms",
              columnKey: empCols[0].columnKey,
              useEmpiricalMean: true,
            },
          },
        ],
      },
      datasets,
      dims,
      [],
    );
    // In measurement mode, meanShift is derived from |empMean - center| / (rowSigma * s), not manual k=0.25
    expect(empRes.contributions[0].resolved.sigmaSourceUsed).toBe("measurement");
    expect(empRes.contributions[0].resolved.meanShift).not.toBeCloseTo(0.25, 4);
    expect(empRes.contributions[0].resolved.effectiveTolBand).toBeCloseTo(
      3 * empCols[0].stdDev!,
      6,
    );
  });

  it("handles asymmetric tolerances and sensitivity multipliers", () => {
    const ta = makeBaseAnalysis({
      method: "worst_case",
      targetSpec: null,
      contributors: [
        {
          id: "c1",
          name: "Asym",
          sign: 1,
          sensitivity: 2,
          nominal: "10",
          upperTol: "0.3",
          lowerTol: "0.1",
          distribution: "normal",
          sigmaSource: "manual",
          manualSigma: 3,
        },
      ],
    });
    const res = computeToleranceAnalysis(ta);
    // usl = 10.3, lsl = 9.9 -> center = 10.1, halfTol = 0.2; with sensitivity 2 -> mean = 20.2, halfTol = 0.4
    expect(res.active.mean).toBeCloseTo(20.2, 6);
    expect(res.active.halfTol).toBeCloseTo(0.4, 6);
  });

  it("parses signed lowerTol deviations (+0.15 / -0.15) without cancelling to zero", () => {
    const ta = makeBaseAnalysis({
      method: "rss",
      targetSpec: null,
      contributors: [
        {
          id: "c1",
          name: "203",
          sign: 1,
          sensitivity: 1,
          nominal: "4.38",
          upperTol: "+0.15",
          lowerTol: "-0.15",
          distribution: "normal",
          sigmaSource: "manual",
          manualSigma: 3,
        },
        {
          id: "c2",
          name: "205",
          sign: -1,
          sensitivity: 1,
          nominal: "13.26",
          upperTol: "+0.20",
          lowerTol: "-0.20",
          distribution: "normal",
          sigmaSource: "manual",
          manualSigma: 3,
        },
      ],
    });
    const wcRes = computeToleranceAnalysis({ ...ta, method: "worst_case" });
    expect(wcRes.active.mean).toBeCloseTo(-8.88, 6);
    expect(wcRes.active.halfTol).toBeCloseTo(0.35, 6);
    const res = computeToleranceAnalysis(ta);
    expect(res.active.halfTol).toBeCloseTo(0.25, 6);
    expect(res.contributions[0].varianceSharePct).toBeCloseTo(36, 3);
    expect(res.contributions[1].varianceSharePct).toBeCloseTo(64, 3);

    // Bilateral same-sign deviations: +0.30 / +0.10 -> [10.1, 10.3], center 10.2, halfTol 0.1
    const bilat = makeBaseAnalysis({
      method: "worst_case",
      targetSpec: null,
      contributors: [
        {
          id: "cb",
          name: "Bilateral",
          sign: 1,
          sensitivity: 1,
          nominal: "10",
          upperTol: "+0.30",
          lowerTol: "+0.10",
          distribution: "normal",
          sigmaSource: "manual",
          manualSigma: 3,
        },
      ],
    });
    const resBilat = computeToleranceAnalysis(bilat);
    expect(resBilat.active.mean).toBeCloseTo(10.2, 6);
    expect(resBilat.active.halfTol).toBeCloseTo(0.1, 6);
  });

  it("runs deterministic Monte Carlo simulation with histogram", () => {
    const ta = makeBaseAnalysis({ method: "monte_carlo", monteCarloSamples: 15000, monteCarloSeed: 7 });
    const r1 = computeToleranceAnalysis(ta);
    const r2 = computeToleranceAnalysis(ta);
    expect(r1.monteCarlo).not.toBeNull();
    expect(r1.monteCarlo?.histogram).toHaveLength(30);
    expect(r1.active.mean).toBeCloseTo(r2.active.mean, 12);
    expect(r1.active.stdDev).toBeCloseTo(r2.active.stdDev ?? 0, 12);
    expect(r1.active.mean).toBeCloseTo(2.0, 2);
    const expectedSd = Math.sqrt(0.15 ** 2 + 0.1 ** 2 + 0.2 ** 2) / 3;
    expect(r1.active.stdDev).toBeCloseTo(expectedSd, 2);
  });

  it("collects part subtree including downstream descendants with cycle safety", () => {
    const parts: Part[] = [
      makePart("p1", null, "Assembly"),
      makePart("p2", "p1", "SubAsm"),
      makePart("p3", "p2", "Leaf"),
      makePart("p4", null, "Unrelated"),
    ];
    const subtree = collectPartSubtree(parts, "p1");
    expect(subtree.map((n) => `${n.part.id}:${n.depth}`)).toEqual(["p1:0", "p2:1", "p3:2"]);

    // Cycle protection
    const cyclic: Part[] = [makePart("a", "b", "A"), makePart("b", "a", "B")];
    expect(collectPartSubtree(cyclic, "a").map((n) => n.part.id)).toEqual(["a", "b"]);
  });

  it("imports and syncs linear dimensions from annotsets across subtree", () => {
    const parts: Part[] = [
      makePart("p1", null, "Asm", ["d1"]),
      makePart("p2", "p1", "Bracket", ["d2"]),
    ];
    const drawings: DrawingEntry[] = [
      {
        id: "d1",
        filename: "asm.pdf",
        archivePath: "drawings/d1.pdf",
        pageCount: 1,
        annotsets: [{ id: "a1", name: "Set 1", createdAt: "2026-01-01" }],
      },
      {
        id: "d2",
        filename: "brk.pdf",
        archivePath: "drawings/d2.pdf",
        pageCount: 1,
        annotsets: [{ id: "a2", name: "Set 2", createdAt: "2026-01-01", locked: true }],
      },
    ];
    const dims: Dimension[] = [
      {
        id: "dim-1",
        drawingId: "d2",
        annotsetId: "a2",
        kind: "linear",
        balloonNumber: 10,
        dimensionType: "",
        name: "Height",
        quantity: 1,
        nominal: "12.5",
        upperTol: "0.08",
        lowerTol: "0.05",
        unit: "mm",
        notes: "Bracket height",
        marker: null,
      },
    ];

    const importable = collectImportableAnnotsetDimensions(parts, drawings, dims, "p1");
    expect(importable).toHaveLength(1);
    expect(importable[0].partDepth).toBe(1);
    expect(importable[0].isLockedAnnotset).toBe(true);
    expect(importable[0].dimensionLabel).toBe("Height");
    expect(importable[0].dimensionDescription).toBe("Bracket height");

    const contrib = createContributorFromDimension(importable[0]);
    expect(contrib.code).toBe("Height");
    expect(contrib.name).toBe("Bracket height");
    expect(contrib.nominal).toBe("12.5");
    expect(contrib.annotsetRef?.dimensionId).toBe("dim-1");
    expect(contrib.annotsetRef?.dimensionLabel).toBe("Height");

    const updatedDims = [
      { ...dims[0], name: "H-10", notes: "Updated height", nominal: "13.0", upperTol: "0.10" },
    ];
    const { contributor: syncedContrib, synced } = syncContributorFromAnnotset(contrib, updatedDims);
    expect(synced).toBe(true);
    expect(syncedContrib.code).toBe("H-10");
    expect(syncedContrib.name).toBe("Updated height");
    expect(syncedContrib.nominal).toBe("13.0");
    expect(syncedContrib.upperTol).toBe("0.10");
  });

  it("filters to locked annotsets only while including older drawing versions", () => {
    const parts: Part[] = [
      { ...makePart("p1", null, "Housing", ["d-old", "d-new"]), latestDrawingId: "d-new" },
    ];
    const drawings: DrawingEntry[] = [
      {
        id: "d-old",
        version: "A",
        filename: "revA.pdf",
        archivePath: "drawings/d-old.pdf",
        pageCount: 1,
        annotsets: [
          { id: "a-old-locked", name: "Rev A Locked", createdAt: "2026-01-01", locked: true },
          { id: "a-old-open", name: "Rev A Draft", createdAt: "2026-01-02", locked: false },
        ],
      },
      {
        id: "d-new",
        version: "B",
        filename: "revB.pdf",
        archivePath: "drawings/d-new.pdf",
        pageCount: 1,
        annotsets: [
          { id: "a-new-open", name: "Rev B Draft", createdAt: "2026-02-01" },
        ],
      },
    ];
    const mkDim = (id: string, drawingId: string, annotsetId: string): Dimension => ({
      id,
      drawingId,
      annotsetId,
      kind: "linear",
      balloonNumber: 1,
      dimensionType: "",
      name: id,
      quantity: 1,
      nominal: "10",
      upperTol: "0.1",
      lowerTol: "0.1",
      unit: "mm",
      notes: "",
      marker: null,
    });
    const dims = [
      mkDim("dim-old-locked", "d-old", "a-old-locked"),
      mkDim("dim-old-open", "d-old", "a-old-open"),
      mkDim("dim-new-open", "d-new", "a-new-open"),
    ];

    const lockedOnly = collectImportableAnnotsetDimensions(parts, drawings, dims, "p1");
    expect(lockedOnly.map((i) => i.dimension.id)).toEqual(["dim-old-locked"]);
    expect(lockedOnly[0].isLatestDrawing).toBe(false);
    expect(lockedOnly[0].drawingLabel).toBe("Rev A");

    const all = collectImportableAnnotsetDimensions(parts, drawings, dims, "p1", {
      lockedOnly: false,
    });
    expect(all).toHaveLength(3);
  });

  it("extracts empirical stdDev and mean from measurement dataset and falls back gracefully", () => {
    const parts = [makePart("p1", null, "Asm"), makePart("p2", "p1", "Shaft")];
    const dims: Dimension[] = [
      {
        id: "dim-m",
        drawingId: "drw-m",
        annotsetId: "ann-m",
        kind: "linear",
        balloonNumber: 1,
        dimensionType: "",
        name: "OD",
        quantity: 1,
        nominal: "10",
        upperTol: "0.2",
        lowerTol: "0.2",
        unit: "mm",
        notes: "",
        marker: null,
      },
    ];
    const datasets: MeasurementDataset[] = [
      {
        id: "meas-1",
        partId: "p2",
        drawingId: "drw-m",
        annotsetId: "ann-m",
        type: "cpk",
        name: "Run 1",
        createdAt: "2026-01-01",
        attributeColumns: [],
        rows: [
          { id: "r1", attributes: {}, values: { "dim-m": "10.00" } },
          { id: "r2", attributes: {}, values: { "dim-m": "10.05" } },
          { id: "r3", attributes: {}, values: { "dim-m": "10.10" } },
          { id: "r4", attributes: {}, values: { "dim-m": "10.05" } },
        ],
      },
    ];

    const cols = collectLinkableMeasurementColumns(parts, dims, [], datasets, "p1");
    expect(cols).toHaveLength(1);
    expect(cols[0].sampleCount).toBe(4);
    expect(cols[0].stdDev).toBeGreaterThan(0);

    const ta = makeBaseAnalysis({
      contributors: [
        {
          id: "c-meas",
          name: "OD",
          sign: 1,
          sensitivity: 1,
          nominal: "10",
          upperTol: "0.2",
          lowerTol: "0.2",
          distribution: "normal",
          sigmaSource: "measurement",
          manualSigma: 3,
          measurementRef: {
            partId: "p2",
            datasetId: "meas-1",
            columnKey: cols[0].columnKey,
            useEmpiricalMean: true,
          },
        },
      ],
    });
    const res = computeToleranceAnalysis(ta, datasets, dims, []);
    expect(res.contributions[0].resolved.sigmaSourceUsed).toBe("measurement");
    expect(res.contributions[0].resolved.empiricalMean).toBeCloseTo(10.05, 5);
    expect(res.contributions[0].resolved.stdDev).toBeCloseTo(cols[0].stdDev!, 6);
    expect(res.contributions[0].resolved.effectiveTolBand).toBeCloseTo(
      3 * cols[0].stdDev!,
      6,
    );
    expect(res.contributions[0].resolved.meanShift).toBeCloseTo(
      0.05 / (3 * cols[0].stdDev!),
      5,
    );

    // Fallback when dataset missing
    const resMissing = computeToleranceAnalysis(ta, [], dims, []);
    expect(resMissing.contributions[0].resolved.sigmaSourceUsed).toBe("manual");
    expect(resMissing.hasWarnings).toBe(true);
  });

  it("supports pooled vs individual aggregation across multiple measurement datasets", () => {
    const parts = [makePart("p1", null, "Asm")];
    const dims: Dimension[] = [
      {
        id: "dim-agg",
        drawingId: "drw-a",
        annotsetId: "ann-a",
        kind: "linear",
        balloonNumber: 1,
        dimensionType: "",
        name: "Gap",
        quantity: 1,
        nominal: "10",
        upperTol: "0.5",
        lowerTol: "0.5",
        unit: "mm",
        notes: "",
        marker: null,
      },
    ];
    const ds1: MeasurementDataset = {
      id: "ds-1",
      partId: "p1",
      drawingId: "drw-a",
      annotsetId: "ann-a",
      type: "cpk",
      name: "Lot 1",
      createdAt: "2026-01-01",
      attributeColumns: [],
      rows: [
        { id: "r1", attributes: {}, values: { "dim-agg": "9.90" } },
        { id: "r2", attributes: {}, values: { "dim-agg": "9.92" } },
        { id: "r3", attributes: {}, values: { "dim-agg": "9.91" } },
      ],
    };
    const ds2: MeasurementDataset = {
      id: "ds-2",
      partId: "p1",
      drawingId: "drw-a",
      annotsetId: "ann-a",
      type: "cpk",
      name: "Lot 2",
      createdAt: "2026-01-02",
      attributeColumns: [],
      rows: [
        { id: "r4", attributes: {}, values: { "dim-agg": "10.09" } },
        { id: "r5", attributes: {}, values: { "dim-agg": "10.11" } },
        { id: "r6", attributes: {}, values: { "dim-agg": "10.10" } },
      ],
    };

    const cols = collectLinkableMeasurementColumns(parts, dims, [], [ds1, ds2], "p1");
    const refs = cols.map((c) => ({
      partId: c.partId,
      datasetId: c.datasetId,
      columnKey: c.columnKey,
      datasetName: c.datasetName,
      useEmpiricalMean: true,
    }));

    const baseContrib = {
      id: "c-agg",
      name: "Gap",
      sign: 1 as const,
      sensitivity: 1,
      nominal: "10",
      upperTol: "0.5",
      lowerTol: "0.5",
      distribution: "normal" as const,
      sigmaSource: "measurement" as const,
      taInputMode: "measurement" as const,
      manualSigma: 3,
      measurementRefs: refs,
    };

    const pooled = computeToleranceAnalysis(
      makeBaseAnalysis({ contributors: [{ ...baseContrib, measurementAggregation: "pooled" }] }),
      [ds1, ds2],
      dims,
      [],
    );
    const individual = computeToleranceAnalysis(
      makeBaseAnalysis({ contributors: [{ ...baseContrib, measurementAggregation: "individual" }] }),
      [ds1, ds2],
      dims,
      [],
    );

    // Pooled mixes Lot 1 (~9.91) and Lot 2 (~10.10) -> larger stdDev, near-zero mean shift
    expect(pooled.contributions[0].resolved.stdDev).toBeGreaterThan(
      individual.contributions[0].resolved.stdDev * 5,
    );
    expect(pooled.contributions[0].resolved.meanShift).toBeLessThan(0.05);
    // Individual keeps tight within-lot stdDev (0.01) and captures worst offset (0.10)
    expect(individual.contributions[0].resolved.stdDev).toBeCloseTo(0.01, 5);
    expect(individual.contributions[0].resolved.effectiveTolBand).toBeCloseTo(0.03, 5);
    expect(individual.contributions[0].resolved.meanShift).toBeCloseTo(0.1 / 0.03, 4);
  });

  it("supports manual tolerance band override", () => {
    const res = computeToleranceAnalysis(
      makeBaseAnalysis({
        method: "rss",
        targetSpec: null,
        contributors: [
          {
            id: "c-man",
            name: "Manual",
            sign: 1,
            sensitivity: 1,
            meanShift: 0,
            nominal: "10",
            upperTol: "0.1",
            lowerTol: "0.1",
            distribution: "normal",
            sigmaSource: "manual",
            taInputMode: "manual",
            manualTolBand: "0.4",
            manualSigma: 4,
          },
        ],
      }),
    );
    expect(res.contributions[0].resolved.effectiveTolBand).toBeCloseTo(0.4, 6);
    expect(res.contributions[0].resolved.stdDev).toBeCloseTo(0.1, 6);
  });

  it("collects only matching (drawingId, annotsetId) measurement reports for an annotsetRef", () => {
    const dims: Dimension[] = [
      {
        id: "dim-target",
        drawingId: "drw-1",
        annotsetId: "ann-1",
        kind: "linear",
        balloonNumber: 1,
        dimensionType: "",
        name: "Width",
        quantity: 1,
        nominal: "10",
        upperTol: "0.2",
        lowerTol: "0.2",
        unit: "mm",
        notes: "",
        marker: null,
      },
      {
        id: "dim-other",
        drawingId: "drw-2",
        annotsetId: "ann-2",
        kind: "linear",
        balloonNumber: 1,
        dimensionType: "",
        name: "Width",
        quantity: 1,
        nominal: "10",
        upperTol: "0.2",
        lowerTol: "0.2",
        unit: "mm",
        notes: "",
        marker: null,
      },
    ];
    const datasets: MeasurementDataset[] = [
      {
        id: "ds-match",
        partId: "p1",
        drawingId: "drw-1",
        annotsetId: "ann-1",
        type: "cpk",
        name: "FAI Lot A",
        createdAt: "2026-01-01",
        attributeColumns: [],
        rows: [
          { id: "r1", attributes: {}, values: { "dim-target": "10.00" } },
          { id: "r2", attributes: {}, values: { "dim-target": "10.04" } },
          { id: "r3", attributes: {}, values: { "dim-target": "10.02" } },
        ],
      },
      {
        id: "ds-excluded",
        partId: "p1",
        drawingId: "drw-1",
        annotsetId: "ann-1",
        type: "cpk",
        name: "Excluded Lot",
        createdAt: "2026-01-02",
        attributeColumns: [],
        excludedDimensionIds: ["dim-target"],
        rows: [
          { id: "r4", attributes: {}, values: { "dim-target": "10.00" } },
          { id: "r5", attributes: {}, values: { "dim-target": "10.05" } },
        ],
      },
      {
        id: "ds-empty",
        partId: "p1",
        drawingId: "drw-1",
        annotsetId: "ann-1",
        type: "cpk",
        name: "Empty Lot",
        createdAt: "2026-01-02",
        attributeColumns: [],
        rows: [
          { id: "r-e1", attributes: {}, values: {} },
          { id: "r-e2", attributes: {}, values: { "dim-target": "   " } },
        ],
      },
      {
        id: "ds-other-ann",
        partId: "p1",
        drawingId: "drw-2",
        annotsetId: "ann-2",
        type: "cpk",
        name: "Other Annotset",
        createdAt: "2026-01-03",
        attributeColumns: [],
        rows: [
          { id: "r6", attributes: {}, values: { "dim-other": "10.00" } },
          { id: "r7", attributes: {}, values: { "dim-other": "10.05" } },
        ],
      },
    ];

    const reports = collectLinkableMeasurementReportsForAnnotsetRef(
      datasets,
      dims,
      [],
      {
        partId: "p1",
        drawingId: "drw-1",
        annotsetId: "ann-1",
        dimensionId: "dim-target",
      },
    );
    expect(reports).toHaveLength(1);
    expect(reports[0].datasetId).toBe("ds-match");
    expect(reports[0].datasetName).toBe("FAI Lot A");
    expect(reports[0].columnKey).toBe("dim-target");
    expect(reports[0].sampleCount).toBe(3);
    expect(reports[0].mean).toBeCloseTo(10.02, 5);
    expect(reports[0].stdDev).toBeCloseTo(0.02, 5);
    expect(reports[0].effectiveSigma).toBeCloseTo(10, 4);

    expect(
      collectLinkableMeasurementReportsForAnnotsetRef(datasets, dims, [], null),
    ).toEqual([]);
  });

  it("auto-syncs nominal and tolerances from live annotset dimensions during calculation", () => {
    const dim: Dimension = {
      id: "dim-live",
      drawingId: "drw-live",
      annotsetId: "ann-live",
      kind: "linear",
      balloonNumber: 1,
      dimensionType: "",
      name: "502",
      quantity: 1,
      nominal: "10.00",
      upperTol: "0.20",
      lowerTol: "0.20",
      unit: "mm",
      notes: "C-bucket z-step to D-cover",
      marker: null,
    };
    const ta = makeBaseAnalysis({
      method: "worst_case",
      targetSpec: null,
      contributors: [
        {
          id: "c-live",
          code: "#1",
          name: "stale name",
          sign: 1,
          sensitivity: 1,
          nominal: "1.00",
          upperTol: "0.05",
          lowerTol: "0.05",
          distribution: "normal",
          sigmaSource: "manual",
          manualSigma: 3,
          annotsetRef: {
            partId: "p1",
            drawingId: "drw-live",
            annotsetId: "ann-live",
            dimensionId: "dim-live",
          },
        },
      ],
    });
    const res = computeToleranceAnalysis(ta, [], [dim], []);
    expect(res.active.mean).toBeCloseTo(10.0, 6);
    expect(res.active.halfTol).toBeCloseTo(0.2, 6);
    expect(res.contributions[0].resolved.name).toBe("C-bucket z-step to D-cover");
  });

  it("creates and links target cases to annotset dimensions with live auto-sync", () => {
    const dim: Dimension = {
      id: "dim-tgt",
      drawingId: "drw-t",
      annotsetId: "ann-t",
      kind: "linear",
      balloonNumber: 2,
      dimensionType: "",
      name: "G-01",
      quantity: 1,
      nominal: "2.0",
      upperTol: "0.5",
      lowerTol: "0.5",
      unit: "mm",
      notes: "Main gap",
      marker: null,
    };
    const item = {
      partId: "p1",
      partName: "Asm",
      partDepth: 0,
      drawingId: "drw-t",
      drawingLabel: "Rev A",
      isLatestDrawing: true,
      annotsetId: "ann-t",
      annotsetName: "Set 1",
      isSelectedAnnotset: true,
      isLockedAnnotset: true,
      dimension: dim,
      dimensionLabel: "G-01",
      dimensionDescription: "Main gap",
    };

    const created = createCaseFromDimension(item);
    expect(created.targetId).toBe("G-01");
    expect(created.description).toBe("Main gap");
    expect(created.targetAnnotsetRef?.dimensionId).toBe("dim-tgt");

    const manual = createToleranceAnalysisCase({ targetId: "OLD", description: "old" });
    const linked = linkCaseToDimension(manual, item);
    expect(linked.targetId).toBe("G-01");
    expect(linked.targetAnnotsetRef?.dimensionId).toBe("dim-tgt");

    // Live auto-sync: shrinking the dimension tolerance in `dimensions` causes PASS -> FAIL
    const resPass = computeToleranceAnalysis(
      { ...created, method: "worst_case", contributors: makeBaseAnalysis().contributors },
      [],
      [dim],
      [],
    );
    expect(resPass.lsl).toBeCloseTo(1.5, 6);
    expect(resPass.usl).toBeCloseTo(2.5, 6);
    expect(resPass.active.pass).toBe(true);

    const tighterDim = { ...dim, upperTol: "0.2", lowerTol: "0.2" };
    const resFail = computeToleranceAnalysis(
      { ...created, method: "worst_case", contributors: makeBaseAnalysis().contributors },
      [],
      [tighterDim],
      [],
    );
    expect(resFail.lsl).toBeCloseTo(1.8, 6);
    expect(resFail.usl).toBeCloseTo(2.2, 6);
    expect(resFail.active.pass).toBe(false);
  });

  it("allocates RSS tolerances equally by sigma ratio and respects partial user locks", () => {
    const equal = solveToleranceAllocation({
      method: "rss",
      targetHalfTol: 0.5,
      targetSigma: 3,
      strategy: "equal_share",
      items: [
        { id: "a", sensitivity: 1, meanShift: 0, currentTol: 0.3, targetSigma: 3, lockedTol: null },
        { id: "b", sensitivity: 1, meanShift: 0, currentTol: 0.3, targetSigma: 6, lockedTol: null },
      ],
    });
    expect(equal.feasible).toBe(true);
    expect(equal.achievedHalfTol).toBeCloseTo(0.5, 6);
    expect(equal.rows[1].allocatedTol!).toBeCloseTo(equal.rows[0].allocatedTol! * 2, 6);

    // Partial lock: lock "a" to 0.3 -> "b" (6σ, target 3σ) absorbs remaining variance
    const partial = solveToleranceAllocation({
      method: "rss",
      targetHalfTol: 0.5,
      targetSigma: 3,
      strategy: "equal_share",
      items: [
        { id: "a", sensitivity: 1, meanShift: 0, currentTol: 0.3, targetSigma: 3, lockedTol: 0.3 },
        { id: "b", sensitivity: 1, meanShift: 0, currentTol: 0.3, targetSigma: 6, lockedTol: null },
      ],
    });
    expect(partial.feasible).toBe(true);
    expect(partial.rows[0].allocatedTol).toBeCloseTo(0.3, 6);
    // sqrt(0.3^2 + (0.5 * b)^2) = 0.5 -> 0.5*b = 0.4 -> b = 0.8
    expect(partial.rows[1].allocatedTol!).toBeCloseTo(0.8, 6);

    // Over budget detection
    const over = solveToleranceAllocation({
      method: "rss",
      targetHalfTol: 0.2,
      targetSigma: 3,
      strategy: "equal_share",
      items: [
        { id: "a", sensitivity: 1, meanShift: 0, currentTol: 0.3, targetSigma: 3, lockedTol: 0.3 },
        { id: "b", sensitivity: 1, meanShift: 0, currentTol: 0.3, targetSigma: 3, lockedTol: null },
      ],
    });
    expect(over.feasible).toBe(false);
    expect(over.overBudgetBy).toBeCloseTo(0.1, 6);
    expect(over.rows[1].allocatedTol).toBeNull();
  });

  it("allocates Worst-Case and mean-shifted RSS tolerances accurately", () => {
    const wc = solveToleranceAllocation({
      method: "worst_case",
      targetHalfTol: 1.0,
      targetSigma: 3,
      strategy: "proportional",
      items: [
        { id: "a", sensitivity: 1, meanShift: 0, currentTol: 0.2, targetSigma: 3, lockedTol: null },
        { id: "b", sensitivity: 1, meanShift: 0, currentTol: 0.6, targetSigma: 3, lockedTol: null },
      ],
    });
    expect(wc.feasible).toBe(true);
    expect(wc.rows[0].allocatedTol!).toBeCloseTo(0.25, 6);
    expect(wc.rows[1].allocatedTol!).toBeCloseTo(0.75, 6);

    const shifted = solveToleranceAllocation({
      method: "rss",
      targetHalfTol: 0.6,
      targetSigma: 3,
      strategy: "equal_share",
      items: [
        { id: "a", sensitivity: 1, meanShift: 0.2, currentTol: 0.4, targetSigma: 3, lockedTol: null },
        { id: "b", sensitivity: 1, meanShift: 0.2, currentTol: 0.4, targetSigma: 3, lockedTol: null },
      ],
    });
    expect(shifted.feasible).toBe(true);
    expect(shifted.achievedHalfTol).toBeCloseTo(0.6, 5);
  });

  it("solves bidirectional target and contributor tolerances across all pin combinations", () => {
    const baseContribs = [
      {
        id: "c1",
        sign: 1 as const,
        sensitivity: 1,
        meanShift: 0,
        currentUpper: 0.3,
        currentLower: 0.3,
        upper: null,
        lower: null,
        sigma: 3,
      },
      {
        id: "c2",
        sign: 1 as const,
        sensitivity: 1,
        meanShift: 0,
        currentUpper: 0.4,
        currentLower: 0.4,
        upper: null,
        lower: null,
        sigma: 3,
      },
    ];

    // 1. Nothing pinned -> forward mode, target = sqrt(0.3^2 + 0.4^2) = 0.5
    const forward = solveBidirectionalToleranceAllocation({
      method: "rss",
      strategy: "equal_share",
      target: { upper: null, lower: null, sigma: 3 },
      contributors: baseContribs,
    });
    expect(forward.mode).toBe("forward");
    expect(forward.feasible).toBe(true);
    expect(forward.target.upper!).toBeCloseTo(0.5, 6);
    expect(forward.target.lower!).toBeCloseTo(0.5, 6);

    // 2. Only target upper pinned -> mirrors lower and solves contributors
    const tgtUpperOnly = solveBidirectionalToleranceAllocation({
      method: "rss",
      strategy: "equal_share",
      target: { upper: 1.0, lower: null, sigma: 3 },
      contributors: baseContribs,
    });
    expect(tgtUpperOnly.mode).toBe("inverse");
    expect(tgtUpperOnly.target.lower!).toBeCloseTo(1.0, 6);
    expect(tgtUpperOnly.contributors[0].upper!).toBeCloseTo(Math.SQRT1_2, 6);
    expect(tgtUpperOnly.contributors[1].lower!).toBeCloseTo(Math.SQRT1_2, 6);

    // 3. Both target upper and lower pinned -> solves for average half-tol (0.6 + 0.4)/2 = 0.5
    const tgtBoth = solveBidirectionalToleranceAllocation({
      method: "rss",
      strategy: "equal_share",
      target: { upper: 0.6, lower: 0.4, sigma: 3 },
      contributors: baseContribs,
    });
    expect(tgtBoth.mode).toBe("inverse");
    expect(tgtBoth.contributors[0].upper!).toBeCloseTo(0.5 / Math.SQRT2, 6);

    // 4. Target unpinned, one contributor upper pinned -> forward mode recomputes target
    const oneContrib = solveBidirectionalToleranceAllocation({
      method: "rss",
      strategy: "equal_share",
      target: { upper: null, lower: null, sigma: 3 },
      contributors: [{ ...baseContribs[0], upper: 0.3 }, { ...baseContribs[1], upper: 0.4 }],
    });
    expect(oneContrib.mode).toBe("forward");
    expect(oneContrib.target.upper!).toBeCloseTo(0.5, 6);

    // 5. Target pinned AND one contributor pinned -> over-budget when contributor exceeds target
    const over = solveBidirectionalToleranceAllocation({
      method: "rss",
      strategy: "equal_share",
      target: { upper: 0.2, lower: 0.2, sigma: 3 },
      contributors: [{ ...baseContribs[0], upper: 0.3 }, baseContribs[1]],
    });
    expect(over.mode).toBe("inverse");
    expect(over.feasible).toBe(false);
    expect(over.overBudgetBy).toBeCloseTo(0.1, 6);
    expect(over.contributors[1].upper).toBeNull();
  });
});
