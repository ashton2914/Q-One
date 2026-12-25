import { describe, expect, it } from "vitest";
import type { Dimension, ProjectAssetEntry, ProjectData } from "../../types/project";
import { SCOPE_UNASSIGNED_PAGE } from "../measurementScope";
import {
  METROLOGY_CONSTRAINT_STATES,
  addDimensionsToMetrologyDesign,
  addGagePlan,
  addLabPlan,
  addMetrologyStep,
  applyGagePlanFigures,
  applyLabPlanFigures,
  applyMetrologyDesignDelete,
  applyMetrologyDesignUpdate,
  buildMetrologyDimensionHeaderInfo,
  buildPointReferenceCandidates,
  clampNormalizedCoord,
  collectEntryLines,
  collectEntryPoints,
  collectPlanPlanes,
  collectPlanPoints,
  collectReferencedAssetIds,
  createEmptyMetrologyDimensionEntry,
  createImageMetrologyFigure,
  createMetrologyDesign,
  createPdfMetrologyFigure,
  detectFigurePasteConflicts,
  duplicateMetrologyDesign,
  ensureDefaultLabDrawingFigures,
  canRemoveMetrologyFigure,
  filterDimensionsByMetrologyRule,
  filterPointReferenceCandidates,
  findOverlaysInNormalizedRect,
  getIncludedDimensionsForMetrologyDesign,
  getMetrologyDimensionsForAnnotset,
  getMetrologyEntryStatus,
  getOrCreateMetrologyDimensionEntry,
  insertMetrologyStepsAfter,
  isMetrologyFigureTitleTaken,
  isMetrologyLineNameTaken,
  isMetrologyPlaneNameTaken,
  isMetrologyPointNameTaken,
  isMetrologyPointReference,
  moveMetrologyStep,
  nextMetrologyDesignName,
  nextMetrologyFigureTitle,
  nextMetrologyLineName,
  nextMetrologyPlaneName,
  nextMetrologyPointName,
  parseBalloonRangeExpression,
  prepareFigureForPaste,
  previewMetrologyDesignRebind,
  rebindMetrologyDesignToAnnotset,
  reorderMetrologyFigures,
  removeGagePlan,
  removeLabPlan,
  renameGagePlan,
  renameLabPlan,
  resolveGagePlanFigures,
  resolveGagePlans,
  resolveLabPlanFigures,
  resolveLabPlans,
  splitPastedMetrologySteps,
  toggleGagePlanSelected,
  toggleLabPlanSelected,
  updateGagePlan,
  updateLabPlan,
  removeDimensionFromMetrologyDesign,
  removeDimensionsFromMetrologyDesign,
  replaceMetrologyFigureImage,
  removeMetrologyStep,
  resolveMetrologyPointDisplayName,
  resolvePointRenameInput,
  toggleMetrologyFigureLock,
  dismissMetrologyFigureReview,
  updateMetrologyDimensionEntry,
  updateMetrologyStep,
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
    name: "Outer Width",
    quantity: 1,
    nominal: "25.00",
    upperTol: "+0.05",
    lowerTol: "-0.05",
    unit: "mm",
    notes: "",
    marker: {
      drawingId: "drw-1",
      page: 1,
      x: 0.4,
      y: 0.3,
      width: 0.1,
      height: 0.05,
    },
    ...overrides,
  };
}

describe("metrology domain helpers", () => {
  it("generates unique design names and creates designs", () => {
    const first = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      name: "",
      existingDesigns: [],
      idFactory: (p) => `${p}-1`,
      timestamp: "2026-12-07T00:00:00Z",
    });
    expect(first.name).toBe("Metrology-01");
    expect(nextMetrologyDesignName([first])).toBe("Metrology-02");

    const dup = duplicateMetrologyDesign({
      source: first,
      existingDesigns: [first],
      idFactory: (p) => `${p}-2`,
      timestamp: "2026-12-07T01:00:00Z",
    });
    expect(dup.id).toBe("mtd-2");
    expect(dup.name).toBe("Metrology-01 Copy");
    expect(dup.annotsetId).toBe("as-1");
  });

  it("filters measurable dimensions for a drawing + annotset preserving annotset order", () => {
    const dims: Dimension[] = [
      makeDim({ id: "d-note", kind: "note", balloonNumber: 1 }),
      makeDim({ id: "d-pt", kind: "point", balloonNumber: 2 }),
      makeDim({ id: "d-datum", kind: "datum", balloonNumber: 3 }),
      makeDim({ id: "d-req", kind: "requirement", balloonNumber: 10 }),
      makeDim({ id: "d-gdt", kind: "gdt", balloonNumber: 4 }),
      makeDim({ id: "d-lin", kind: "linear", balloonNumber: 2 }),
      makeDim({
        id: "d-other-as",
        annotsetId: "as-2",
        kind: "linear",
        balloonNumber: 1,
      }),
    ];

    const result = getMetrologyDimensionsForAnnotset(dims, "drw-1", "as-1");
    expect(result.map((d) => d.id)).toEqual(["d-req", "d-gdt", "d-lin"]);
  });

  it("manages steps (add, update, move, remove) immutably", () => {
    let steps = addMetrologyStep([], "Mount part on Datum A", () => "s1");
    steps = addMetrologyStep(steps, "Probe 4 points", () => "s2");
    steps = addMetrologyStep(steps, "Record flatness", () => "s3");
    expect(steps.map((s) => s.text)).toEqual([
      "Mount part on Datum A",
      "Probe 4 points",
      "Record flatness",
    ]);

    steps = updateMetrologyStep(steps, "s2", "Probe 6 points");
    expect(steps[1].text).toBe("Probe 6 points");

    steps = moveMetrologyStep(steps, "s3", "up");
    expect(steps.map((s) => s.id)).toEqual(["s1", "s3", "s2"]);

    steps = removeMetrologyStep(steps, "s1");
    expect(steps.map((s) => s.id)).toEqual(["s3", "s2"]);
  });

  it("generates P1..Pn and L1..Ln default names and clamps normalized coordinates", () => {
    expect(nextMetrologyPointName([])).toBe("P1");
    expect(
      nextMetrologyPointName([
        { id: "1", name: "P1", x: 0.1, y: 0.1 },
        { id: "2", name: "P3", x: 0.2, y: 0.2 },
      ]),
    ).toBe("P2");

    expect(nextMetrologyLineName([])).toBe("L1");
    expect(
      nextMetrologyLineName([
        { id: "1", name: "L1", x1: 0, y1: 0, x2: 1, y2: 1 },
        { id: "2", name: "L2", x1: 0, y1: 0, x2: 1, y2: 1 },
      ]),
    ).toBe("L3");

    expect(clampNormalizedCoord(-0.25)).toBe(0);
    expect(clampNormalizedCoord(1.4)).toBe(1);
    expect(clampNormalizedCoord(0.55)).toBe(0.55);
  });

  it("clears needsReview when locking a figure", () => {
    const fig = createPdfMetrologyFigure({
      drawingId: "drw-1",
      page: 2,
      idFactory: () => "fig-1",
    });
    const flagged = { ...fig, locked: false, needsReview: true };
    const locked = toggleMetrologyFigureLock(flagged, true);
    expect(locked.locked).toBe(true);
    expect(locked.needsReview).toBe(false);

    const unlocked = toggleMetrologyFigureLock(locked, false);
    expect(unlocked.locked).toBe(false);
  });

  it("dismisses needsReview without unlocking a locked figure", () => {
    const fig = createPdfMetrologyFigure({
      drawingId: "drw-1",
      page: 1,
      idFactory: () => "fig-review",
    });
    const lockedWithReview = { ...fig, locked: true, needsReview: true };
    const dismissed = dismissMetrologyFigureReview(lockedWithReview);
    expect(dismissed.locked).toBe(true);
    expect(dismissed.needsReview).toBe(false);
    expect(dismissMetrologyFigureReview(dismissed)).toBe(dismissed);
  });

  it("rebinds to a new locked annotset using Option A (remaps PDF figures unlocked+needsReview, keeps images intact)", () => {
    const sourceDims: Dimension[] = [
      makeDim({ id: "dim-a1", drawingId: "drw-1", annotsetId: "as-1", balloonNumber: 1, name: "Width" }),
      makeDim({ id: "dim-a2", drawingId: "drw-1", annotsetId: "as-1", balloonNumber: 2, name: "Height" }),
    ];
    const targetDims: Dimension[] = [
      makeDim({ id: "dim-b1", drawingId: "drw-2", annotsetId: "as-2", balloonNumber: 1, name: "Width" }),
    ];

    let source = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      name: "MTD-01",
      existingDesigns: [],
      idFactory: () => "mtd-1",
      timestamp: "2026-12-07T00:00:00Z",
    });

    const pdfFig = {
      ...createPdfMetrologyFigure({
        drawingId: "drw-1",
        page: 5,
        initialView: { zoomFactor: 2.2, panX: -40, panY: 25 },
        idFactory: () => "fig-pdf",
      }),
      points: [{ id: "p1", name: "P1", x: 0.42, y: 0.31 }],
      lines: [{ id: "l1", name: "L1", x1: 0.2, y1: 0.3, x2: 0.6, y2: 0.3 }],
      locked: true,
    };

    const imgFig = {
      ...createImageMetrologyFigure({
        assetId: "asset-99",
        title: "Gage Photo",
        idFactory: () => "fig-img",
      }),
      points: [{ id: "p2", name: "P1", x: 0.5, y: 0.5 }],
      locked: true,
    };

    source = updateMetrologyDimensionEntry(source, "dim-a1", (entry) => ({
      ...entry,
      lab: {
        equipmentName: "CMM",
        fixtureName: "Nest-1",
        constraintState: "restrict",
        steps: [{ id: "s1", text: "Probe top" }],
      },
      gage: {
        gageName: "Calipers",
        inspectionFrequency: "5 pcs / shift",
        constraintState: "free",
        steps: [{ id: "g1", text: "Measure outer" }],
      },
      labFigures: [pdfFig],
      gageFigures: [imgFig],
    }));

    source = updateMetrologyDimensionEntry(source, "dim-a2", (entry) => ({
      ...entry,
      lab: { equipmentName: "OGP", fixtureName: "", steps: [] },
    }));

    const preview = previewMetrologyDesignRebind({
      source,
      sourceDimensions: sourceDims,
      targetDimensions: targetDims,
      targetDrawingId: "drw-2",
      targetAnnotsetId: "as-2",
    });

    expect(preview.matchedCount).toBe(1);
    expect(preview.unmatchedCount).toBe(1);
    expect(preview.migratedPdfFigureCount).toBe(1);
    expect(preview.preservedImageFigureCount).toBe(1);

    let seq = 0;
    const rebound = rebindMetrologyDesignToAnnotset({
      source,
      targetDrawingId: "drw-2",
      targetAnnotsetId: "as-2",
      targetPageCount: 3,
      preview,
      existingDesigns: [source],
      idFactory: (p) => `${p}-new-${++seq}`,
      timestamp: "2026-12-07T02:00:00Z",
    });

    expect(rebound.id).not.toBe(source.id);
    expect(rebound.drawingId).toBe("drw-2");
    expect(rebound.annotsetId).toBe("as-2");
    expect(rebound.entries["dim-b1"]).toBeDefined();
    expect(rebound.entries["dim-a2"]).toBeUndefined();

    const migratedEntry = rebound.entries["dim-b1"];
    expect(migratedEntry.lab.equipmentName).toBe("CMM");
    expect(migratedEntry.lab.constraintState).toBe("restrict");
    expect(migratedEntry.gage.gageName).toBe("Calipers");
    expect(migratedEntry.gage.inspectionFrequency).toBe("5 pcs / shift");
    expect(migratedEntry.gage.constraintState).toBe("free");

    // PDF figure migrated: targetDrawingId, page clamped to 3, view & P1/L1 preserved, lock state preserved + needsReview
    const migratedPdf = migratedEntry.labFigures[0];
    expect(migratedPdf.drawingId).toBe("drw-2");
    expect(migratedPdf.page).toBe(3);
    expect(migratedPdf.view).toEqual({ zoomFactor: 2.2, panX: -40, panY: 25 });
    expect(migratedPdf.points).toHaveLength(1);
    expect(migratedPdf.lines).toHaveLength(1);
    expect(migratedPdf.locked).toBe(true);
    expect(migratedPdf.needsReview).toBe(true);

    // Pasted image figure preserved intact
    const preservedImg = migratedEntry.gageFigures[0];
    expect(preservedImg.assetId).toBe("asset-99");
    expect(preservedImg.locked).toBe(true);
    expect(preservedImg.needsReview).toBeFalsy();

    // Status & asset collection
    const status = getMetrologyEntryStatus(migratedEntry);
    expect(status).toEqual({
      hasLab: true,
      hasGage: true,
      figureCount: 2,
      unlockedFigureCount: 0,
      needsReviewCount: 1,
    });

    const refs = collectReferencedAssetIds([source, rebound]);
    expect(Array.from(refs)).toEqual(["asset-99"]);
    expect(METROLOGY_CONSTRAINT_STATES).toEqual(["free", "restrict", "constraint"]);
    expect(getOrCreateMetrologyDimensionEntry(rebound, "missing").dimensionId).toBe(
      "missing",
    );
  });

  it("enforces unique P1..Pn and L1..Ln names across all lab and gage figures of a dimension", () => {
    const entry = createEmptyMetrologyDimensionEntry("dim-1");
    entry.labFigures = [
      {
        ...createPdfMetrologyFigure({ drawingId: "drw-1", page: 1, idFactory: () => "f1" }),
        points: [{ id: "p1", name: "P1", x: 0.2, y: 0.2 }],
        lines: [{ id: "l1", name: "L1", x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.1 }],
      },
    ];
    entry.gageFigures = [
      {
        ...createImageMetrologyFigure({ assetId: "a1", idFactory: () => "f2" }),
        points: [{ id: "p2", name: "P2", x: 0.4, y: 0.4 }],
        lines: [{ id: "l2", name: "L2", x1: 0.2, y1: 0.2, x2: 0.8, y2: 0.2 }],
      },
    ];

    const allPoints = collectEntryPoints(entry);
    const allLines = collectEntryLines(entry);

    expect(nextMetrologyPointName(allPoints)).toBe("P3");
    expect(nextMetrologyLineName(allLines)).toBe("L3");

    expect(isMetrologyPointNameTaken(allPoints, "p1", "p2")).toBe(true);
    expect(isMetrologyPointNameTaken(allPoints, "P2", "p2")).toBe(false);
    expect(isMetrologyPointNameTaken(allPoints, "P3", "p2")).toBe(false);

    expect(isMetrologyLineNameTaken(allLines, "l1", "l2")).toBe(true);
    expect(isMetrologyLineNameTaken(allLines, "L2", "l2")).toBe(false);
    expect(isMetrologyLineNameTaken(allLines, "L3", "l2")).toBe(false);
  });

  it("finds points and auxiliary lines inside a normalized marquee rect", () => {
    const points = [
      { id: "p1", name: "P1", x: 0.2, y: 0.2 },
      { id: "p2", name: "P2", x: 0.8, y: 0.8 },
    ];
    const lines = [
      { id: "l1", name: "L1", x1: 0.15, y1: 0.25, x2: 0.35, y2: 0.25 },
      { id: "l2", name: "L2", x1: 0.7, y1: 0.7, x2: 0.9, y2: 0.9 },
    ];
    const hit = findOverlaysInNormalizedRect({
      points,
      lines,
      minX: 0.1,
      maxX: 0.4,
      minY: 0.1,
      maxY: 0.4,
    });
    expect(hit).toEqual({
      pointIds: ["p1"],
      lineIds: ["l1"],
      circleIds: [],
      ellipseIds: [],
      planeIds: [],
    });
  });

  it("ensures at least one PDF drawing in Lab figures and prevents deleting the last one", () => {
    const dim = makeDim({ id: "dim-9", drawingId: "drw-1", page: 2, marker: null });
    const imgOnly = createImageMetrologyFigure({ assetId: "a1", idFactory: () => "img-1" });

    const ensured = ensureDefaultLabDrawingFigures({
      figures: [imgOnly],
      dimension: dim,
      boundDrawingId: "drw-1",
    });
    expect(ensured).toHaveLength(2);
    expect(ensured[0].sourceKind).toBe("pdf");
    expect(ensured[0].drawingId).toBe("drw-1");
    expect(ensured[0].page).toBe(2);

    // Cannot delete the only PDF figure in Lab mode, but can delete the image figure
    expect(canRemoveMetrologyFigure("lab", ensured, ensured[0].id)).toBe(false);
    expect(canRemoveMetrologyFigure("lab", ensured, imgOnly.id)).toBe(true);

    // With 2 PDF figures in Lab mode, either can be deleted
    const secondPdf = createPdfMetrologyFigure({
      drawingId: "drw-1",
      page: 1,
      idFactory: () => "pdf-2",
    });
    expect(canRemoveMetrologyFigure("lab", [...ensured, secondPdf], ensured[0].id)).toBe(true);

    // In Gage mode, any figure can be deleted
    expect(canRemoveMetrologyFigure("gage", [ensured[0]], ensured[0].id)).toBe(true);
  });

  it("initializes new MTD designs empty, supports opt-in add/remove, and preserves legacy designs", () => {
    const d1 = makeDim({ id: "d1", balloonNumber: 1, kind: "linear", name: "Width", page: 1 });
    const d2 = makeDim({ id: "d2", balloonNumber: 2, kind: "gdt", name: "Flatness", page: 2, marker: null });
    const d3 = makeDim({ id: "d3", balloonNumber: 5, kind: "requirement", name: "Material", page: 1 });
    const scoped = [d1, d2, d3];

    const fresh = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [],
      idFactory: (p) => `${p}-fresh`,
    });
    expect(fresh.includedDimensionIds).toEqual([]);
    expect(getIncludedDimensionsForMetrologyDesign(fresh, scoped)).toEqual([]);

    // Legacy design without includedDimensionIds shows all scoped dimensions
    const legacy = { ...fresh, includedDimensionIds: undefined };
    expect(getIncludedDimensionsForMetrologyDesign(legacy, scoped).map((d) => d.id)).toEqual([
      "d1",
      "d2",
      "d3",
    ]);

    // Add deduplicates & preserves balloon order when resolved
    const added = addDimensionsToMetrologyDesign(fresh, ["d3", "d1", "d3"]);
    expect(added.includedDimensionIds).toEqual(["d3", "d1"]);
    expect(getIncludedDimensionsForMetrologyDesign(added, scoped).map((d) => d.id)).toEqual([
      "d1",
      "d3",
    ]);

    // Remove drops from includedDimensionIds while preserving entries
    const withEntry = updateMetrologyDimensionEntry(added, "d1", (e) => ({
      ...e,
      lab: { ...e.lab, equipmentName: "CMM" },
    }));
    const removed = removeDimensionFromMetrologyDesign(withEntry, "d1", scoped);
    expect(removed.includedDimensionIds).toEqual(["d3"]);
    expect(removed.entries["d1"]?.lab.equipmentName).toBe("CMM");

    // Batch remove drops multiple dimensions while preserving entries
    const withAll = addDimensionsToMetrologyDesign(withEntry, ["d2"]);
    const batchRemoved = removeDimensionsFromMetrologyDesign(
      withAll,
      ["d1", "d2"],
      scoped,
    );
    expect(batchRemoved.includedDimensionIds).toEqual(["d3"]);
    expect(batchRemoved.entries["d1"]?.lab.equipmentName).toBe("CMM");

    // Duplicate & Rebind preserve/remap includedDimensionIds
    const dup = duplicateMetrologyDesign({
      source: removed,
      existingDesigns: [removed],
      idFactory: (p) => `${p}-dup`,
    });
    expect(dup.includedDimensionIds).toEqual(["d3"]);

    const targetD3 = makeDim({ id: "d3-target", annotsetId: "as-2", balloonNumber: 5, kind: "requirement", name: "Material", page: 1 });
    const preview = previewMetrologyDesignRebind({
      source: removed,
      sourceDimensions: scoped,
      targetDimensions: [targetD3],
      targetDrawingId: "drw-1",
      targetAnnotsetId: "as-2",
    });
    expect(preview.dimensionIdMap["d3"]).toBe("d3-target");
    const rebound = rebindMetrologyDesignToAnnotset({
      source: removed,
      targetDrawingId: "drw-1",
      targetAnnotsetId: "as-2",
      targetPageCount: 2,
      preview,
      existingDesigns: [removed],
      idFactory: (p) => `${p}-reb`,
    });
    expect(rebound.includedDimensionIds).toEqual(["d3-target"]);
  });

  it("parses balloon range expressions and filters dimensions by rule", () => {
    const parsed = parseBalloonRangeExpression("1-3, 5; 10-8");
    expect(parsed).toEqual(new Set([1, 2, 3, 5, 8, 9, 10]));
    expect(parseBalloonRangeExpression("   ")).toBeNull();

    const d1 = makeDim({ id: "d1", balloonNumber: 1, kind: "linear", dimensionType: "CTQ", name: "Width", page: 1 });
    const d2 = makeDim({ id: "d2", balloonNumber: 2, kind: "gdt", dimensionType: "SPC", name: "Flatness", page: 2, marker: null });
    const d3 = makeDim({ id: "d3", balloonNumber: 4, kind: "linear", dimensionType: "", name: "Height", page: null, marker: null });
    const d4 = makeDim({ id: "d4", balloonNumber: 6, kind: "requirement", dimensionType: "CTQ", name: "Finish", page: 2, marker: null });
    const dims = [d1, d2, d3, d4];

    expect(
      filterDimensionsByMetrologyRule(
        dims,
        {
          kinds: new Set(["linear", "requirement"]),
          dimensionTypes: new Set(["CTQ", ""]),
          pages: new Set([2, SCOPE_UNASSIGNED_PAGE]),
          balloonRange: "1-6",
          status: "excluded",
        },
        new Set(["d1"]),
      ).map((d) => d.id),
    ).toEqual(["d3", "d4"]);

    expect(
      filterDimensionsByMetrologyRule(
        dims,
        { status: "included" },
        new Set(["d1"]),
      ).map((d) => d.id),
    ).toEqual(["d1"]);

    expect(
      filterDimensionsByMetrologyRule(dims, { query: "flat" }).map((d) => d.id),
    ).toEqual(["d2"]);
  });

  it("auto-names new figures sequentially as Figure1, Figure2... and detects duplicate titles", () => {
    const f1 = createPdfMetrologyFigure({
      drawingId: "drw-1",
      page: 1,
      title: "Figure1",
      idFactory: () => "f1",
    });
    const f2 = createImageMetrologyFigure({
      assetId: "a1",
      title: "Figure3",
      idFactory: () => "f2",
    });
    expect(nextMetrologyFigureTitle([])).toBe("Figure1");
    expect(nextMetrologyFigureTitle([f1])).toBe("Figure2");
    expect(nextMetrologyFigureTitle([f1, f2])).toBe("Figure2");

    expect(isMetrologyFigureTitleTaken("figure1", [f1, f2])).toBe(true);
    expect(isMetrologyFigureTitleTaken("figure1", [f1, f2], "f1")).toBe(false);
    expect(isMetrologyFigureTitleTaken("Figure4", [f1, f2])).toBe(false);

    const defaulted = ensureDefaultLabDrawingFigures({
      figures: [],
      dimension: null,
      boundDrawingId: "drw-1",
    });
    expect(defaulted[0].title).toBe("Figure1");
  });

  it("handles constraintState and inspectionFrequency in empty entries, status, and duplicate", () => {
    const empty = createEmptyMetrologyDimensionEntry("dim-empty");
    expect(empty.lab.constraintState).toBeUndefined();
    expect(empty.gage.inspectionFrequency).toBe("");
    expect(empty.gage.constraintState).toBeUndefined();
    expect(getMetrologyEntryStatus(empty)).toEqual({
      hasLab: false,
      hasGage: false,
      figureCount: 0,
      unlockedFigureCount: 0,
      needsReviewCount: 0,
    });
    expect(getMetrologyEntryStatus(undefined)).toEqual({
      hasLab: false,
      hasGage: false,
      figureCount: 0,
      unlockedFigureCount: 0,
      needsReviewCount: 0,
    });

    const withUnlockedFigures = {
      ...createEmptyMetrologyDimensionEntry("dim-unlocked"),
      labFigures: [
        createPdfMetrologyFigure({
          drawingId: "drw-1",
          page: 1,
          idFactory: () => "fig-lab-1",
        }),
      ],
      gageFigures: [
        toggleMetrologyFigureLock(
          createImageMetrologyFigure({
            assetId: "asset-1",
            idFactory: () => "fig-gage-1",
          }),
          true,
        ),
        createImageMetrologyFigure({
          assetId: "asset-2",
          idFactory: () => "fig-gage-2",
        }),
      ],
    };
    expect(getMetrologyEntryStatus(withUnlockedFigures)).toEqual({
      hasLab: true,
      hasGage: true,
      figureCount: 3,
      unlockedFigureCount: 2,
      needsReviewCount: 0,
    });

    const withAllLockedFigures = {
      ...withUnlockedFigures,
      labFigures: withUnlockedFigures.labFigures.map((f) =>
        toggleMetrologyFigureLock(f, true),
      ),
      gageFigures: withUnlockedFigures.gageFigures.map((f) =>
        toggleMetrologyFigureLock(f, true),
      ),
    };
    expect(getMetrologyEntryStatus(withAllLockedFigures)).toEqual({
      hasLab: true,
      hasGage: true,
      figureCount: 3,
      unlockedFigureCount: 0,
      needsReviewCount: 0,
    });

    const labConstraintOnly = {
      ...createEmptyMetrologyDimensionEntry("dim-lab"),
      lab: { equipmentName: "", fixtureName: "", constraintState: "constraint" as const, steps: [] },
    };
    expect(getMetrologyEntryStatus(labConstraintOnly).hasLab).toBe(true);

    const gageFreqOnly = {
      ...createEmptyMetrologyDimensionEntry("dim-freq"),
      gage: { gageName: "", inspectionFrequency: "100%", steps: [] },
    };
    expect(getMetrologyEntryStatus(gageFreqOnly).hasGage).toBe(true);

    const gageConstraintOnly = {
      ...createEmptyMetrologyDimensionEntry("dim-gconst"),
      gage: { gageName: "", constraintState: "free" as const, steps: [] },
    };
    expect(getMetrologyEntryStatus(gageConstraintOnly).hasGage).toBe(true);

    let source = createMetrologyDesign({
      partId: "part-1",
      name: "D1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [],
      idFactory: () => "d-src",
      timestamp: "2026-12-09T00:00:00Z",
    });
    source = updateMetrologyDimensionEntry(source, "dim-1", (entry) => ({
      ...entry,
      lab: { ...entry.lab, constraintState: "restrict" },
      gage: { ...entry.gage, inspectionFrequency: "5 pcs / shift", constraintState: "constraint" },
    }));
    const dup = duplicateMetrologyDesign({
      source,
      existingDesigns: [source],
      idFactory: (p) => `${p}-dup`,
      timestamp: "2026-12-09T01:00:00Z",
    });
    expect(dup.entries["dim-1"].lab.constraintState).toBe("restrict");
    expect(dup.entries["dim-1"].gage.inspectionFrequency).toBe("5 pcs / shift");
    expect(dup.entries["dim-1"].gage.constraintState).toBe("constraint");
  });

  it("supports cross-view @point references, live display name resolution, and cloning ID remap", () => {
    const p1 = { id: "pt-1", name: "P1", x: 0.2, y: 0.2 };
    const p2Ref = { id: "pt-2", name: "P1", x: 0.5, y: 0.5, refPointId: "pt-1" };
    const p3DrwRef = { id: "pt-3", name: "Y1", x: 0.7, y: 0.7, refDrawingPointId: "drw-pt-1" };
    const drwPt = makeDim({
      id: "drw-pt-1",
      kind: "point",
      balloonNumber: 12,
      name: "Y1",
      page: 1,
      marker: null,
    });

    expect(isMetrologyPointReference(p1)).toBe(false);
    expect(isMetrologyPointReference(p2Ref)).toBe(true);
    expect(isMetrologyPointReference(p3DrwRef)).toBe(true);

    // Reference points do not occupy canonical point names or increment P1..Pn
    const allPts = [p1, p2Ref, p3DrwRef];
    expect(isMetrologyPointNameTaken(allPts, "P1", "pt-new")).toBe(true);
    expect(isMetrologyPointNameTaken([p2Ref], "P1", "pt-new")).toBe(false);
    expect(nextMetrologyPointName(allPts)).toBe("P2");

    // Display name syncs automatically when canonical point or drawing point renames
    const renamedP1 = { ...p1, name: "A1" };
    const renamedDrw = { ...drwPt, name: "Y1-Datum" };
    expect(resolveMetrologyPointDisplayName(p2Ref, [renamedP1, p2Ref], [renamedDrw])).toBe("@A1");
    expect(resolveMetrologyPointDisplayName(p3DrwRef, [renamedP1, p2Ref], [renamedDrw])).toBe("@Y1-Datum");
    expect(resolveMetrologyPointDisplayName(p1, allPts, [drwPt])).toBe("P1");
    // Deleted target falls back to @<cached name>
    expect(resolveMetrologyPointDisplayName(p2Ref, [p2Ref], [])).toBe("@P1");

    // Candidates exclude current figure points and reference points, include other figure + drawing points
    const candidates = buildPointReferenceCandidates({
      allDimensionPoints: [p1, p2Ref, p3DrwRef],
      currentFigurePointIds: new Set(["pt-2", "pt-3"]),
      allDrawingPoints: [drwPt],
      pointFigureTitleById: new Map([["pt-1", "Figure1"]]),
    });
    expect(candidates).toEqual([
      { kind: "mtdPoint", id: "pt-1", name: "P1", token: "@P1", subtitle: "Figure1" },
      { kind: "drawingPoint", id: "drw-pt-1", name: "Y1", token: "@Y1", subtitle: "POINT · P1" },
    ]);
    expect(filterPointReferenceCandidates(candidates, "y1").map((c) => c.id)).toEqual(["drw-pt-1"]);
    expect(filterPointReferenceCandidates(candidates, "").map((c) => c.id)).toEqual(["pt-1", "drw-pt-1"]);

    // Resolve rename inputs
    expect(
      resolvePointRenameInput({
        rawValue: "  ",
        editingPointId: "pt-2",
        allDimensionPoints: allPts,
        currentFigurePointIds: new Set(["pt-2"]),
        allDrawingPoints: [drwPt],
      }),
    ).toEqual({ ok: false, reason: "empty" });

    expect(
      resolvePointRenameInput({
        rawValue: "@p1",
        editingPointId: "pt-2",
        allDimensionPoints: allPts,
        currentFigurePointIds: new Set(["pt-2"]),
        allDrawingPoints: [drwPt],
      }),
    ).toEqual({ ok: true, mode: "ref_mtd", refPointId: "pt-1", name: "P1" });

    expect(
      resolvePointRenameInput({
        rawValue: "@P1",
        editingPointId: "pt-other",
        allDimensionPoints: allPts,
        currentFigurePointIds: new Set(["pt-1", "pt-other"]),
        allDrawingPoints: [drwPt],
      }),
    ).toEqual({ ok: false, reason: "ref_same_figure", targetName: "P1" });

    expect(
      resolvePointRenameInput({
        rawValue: "@y1",
        editingPointId: "pt-2",
        allDimensionPoints: allPts,
        currentFigurePointIds: new Set(["pt-2"]),
        allDrawingPoints: [drwPt],
      }),
    ).toEqual({ ok: true, mode: "ref_drawing", refDrawingPointId: "drw-pt-1", name: "Y1" });

    expect(
      resolvePointRenameInput({
        rawValue: "@Missing",
        editingPointId: "pt-2",
        allDimensionPoints: allPts,
        currentFigurePointIds: new Set(["pt-2"]),
        allDrawingPoints: [drwPt],
      }),
    ).toEqual({ ok: false, reason: "ref_not_found", targetName: "Missing" });

    expect(
      resolvePointRenameInput({
        rawValue: "P1",
        editingPointId: "pt-2",
        allDimensionPoints: allPts,
        currentFigurePointIds: new Set(["pt-2"]),
        allDrawingPoints: [drwPt],
      }),
    ).toEqual({ ok: false, reason: "duplicate", name: "P1" });

    expect(
      resolvePointRenameInput({
        rawValue: "P9",
        editingPointId: "pt-2",
        allDimensionPoints: allPts,
        currentFigurePointIds: new Set(["pt-2"]),
        allDrawingPoints: [drwPt],
      }),
    ).toEqual({ ok: true, mode: "plain", name: "P9" });

    // Cloning a MetrologyDesign remaps refPointId across figures in the same entry
    const sourceDesign = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [],
      idFactory: (p) => `${p}-src`,
    });
    const entry = createEmptyMetrologyDimensionEntry("d1");
    entry.labFigures = [
      {
        ...createPdfMetrologyFigure({ drawingId: "drw-1", page: 1, idFactory: () => "f1" }),
        points: [p1],
      },
      {
        ...createImageMetrologyFigure({ assetId: "a1", idFactory: () => "f2" }),
        points: [p2Ref],
      },
    ];
    sourceDesign.entries["d1"] = entry;
    let seq = 0;
    const dup = duplicateMetrologyDesign({
      source: sourceDesign,
      existingDesigns: [sourceDesign],
      idFactory: (p) => `${p}-${++seq}`,
    });
    const clonedFigs = dup.entries["d1"].labFigures;
    expect(clonedFigs[1].points[0].refPointId).toBe(clonedFigs[0].points[0].id);
    expect(clonedFigs[1].points[0].refPointId).not.toBe("pt-1");
  });
});

describe("applyMetrologyDesignUpdate & applyMetrologyDesignDelete", () => {
  const makeBaseProject = (): ProjectData => ({
    schemaVersion: 1,
    projectId: "proj-1",
    name: "Demo",
    createdAt: "2026-12-09T00:00:00Z",
    updatedAt: "2026-12-09T00:00:00Z",
    parts: [],
    drawings: [],
    dimensions: [],
    pointGroups: [],
    assets: [],
    metrologyDesigns: [],
  });

  it("preserves a newly appended ProjectAssetEntry when design update runs immediately after import", () => {
    const design = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [],
      idFactory: (p) => `${p}-1`,
    });
    const baseProject: ProjectData = {
      ...makeBaseProject(),
      metrologyDesigns: [design],
    };
    const importedAsset: ProjectAssetEntry = {
      id: "asset-new",
      filename: "fixture.png",
      mimeType: "image/png",
      archivePath: "assets/asset-new.png",
    };
    // Simulate functional updater 1: import appends asset to prev.assets
    const afterImport: ProjectData = {
      ...baseProject,
      assets: [...(baseProject.assets ?? []), importedAsset],
    };
    // Simulate functional updater 2: figure quadrant attaches image figure
    const entry = createEmptyMetrologyDimensionEntry("d1");
    entry.labFigures = [
      createImageMetrologyFigure({ assetId: "asset-new", idFactory: () => "fig-img" }),
    ];
    const updatedDesign = {
      ...design,
      entries: { ...design.entries, d1: entry },
    };

    const { nextProject, removedAssetIds } = applyMetrologyDesignUpdate(
      afterImport,
      updatedDesign,
    );
    expect(nextProject.assets).toEqual([importedAsset]);
    expect(removedAssetIds).toEqual([]);
  });

  it("prunes unreferenced assets on design update while keeping assets used elsewhere", () => {
    const assetKeep: ProjectAssetEntry = {
      id: "asset-keep",
      filename: "keep.png",
      mimeType: "image/png",
      archivePath: "assets/asset-keep.png",
    };
    const assetDrop: ProjectAssetEntry = {
      id: "asset-drop",
      filename: "drop.png",
      mimeType: "image/png",
      archivePath: "assets/asset-drop.png",
    };
    const d1 = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [],
      idFactory: (p) => `${p}-1`,
    });
    const d2 = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [d1],
      idFactory: (p) => `${p}-2`,
    });
    const e1 = createEmptyMetrologyDimensionEntry("dim-1");
    e1.labFigures = [
      createImageMetrologyFigure({ assetId: "asset-keep", idFactory: () => "f-1" }),
      createImageMetrologyFigure({ assetId: "asset-drop", idFactory: () => "f-2" }),
    ];
    d1.entries["dim-1"] = e1;

    const e2 = createEmptyMetrologyDimensionEntry("dim-1");
    e2.gageFigures = [
      createImageMetrologyFigure({ assetId: "asset-keep", idFactory: () => "f-3" }),
    ];
    d2.entries["dim-1"] = e2;

    const project: ProjectData = {
      ...makeBaseProject(),
      assets: [assetKeep, assetDrop],
      metrologyDesigns: [d1, d2],
    };

    const updatedD1 = {
      ...d1,
      entries: {
        ...d1.entries,
        "dim-1": { ...e1, labFigures: [] },
      },
    };
    const { nextProject, removedAssetIds } = applyMetrologyDesignUpdate(
      project,
      updatedD1,
    );
    expect(nextProject.assets).toEqual([assetKeep]);
    expect(removedAssetIds).toEqual(["asset-drop"]);
  });

  it("prunes only unreferenced assets when deleting a design", () => {
    const assetShared: ProjectAssetEntry = {
      id: "asset-shared",
      filename: "shared.png",
      mimeType: "image/png",
      archivePath: "assets/asset-shared.png",
    };
    const assetOnlyD1: ProjectAssetEntry = {
      id: "asset-only-d1",
      filename: "only.png",
      mimeType: "image/png",
      archivePath: "assets/asset-only-d1.png",
    };
    const d1 = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [],
      idFactory: (p) => `${p}-1`,
    });
    const d2 = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [d1],
      idFactory: (p) => `${p}-2`,
    });
    const e1 = createEmptyMetrologyDimensionEntry("dim-1");
    e1.labFigures = [
      createImageMetrologyFigure({ assetId: "asset-shared", idFactory: () => "f-1" }),
      createImageMetrologyFigure({ assetId: "asset-only-d1", idFactory: () => "f-2" }),
    ];
    d1.entries["dim-1"] = e1;
    const e2 = createEmptyMetrologyDimensionEntry("dim-1");
    e2.labFigures = [
      createImageMetrologyFigure({ assetId: "asset-shared", idFactory: () => "f-3" }),
    ];
    d2.entries["dim-1"] = e2;

    const project: ProjectData = {
      ...makeBaseProject(),
      assets: [assetShared, assetOnlyD1],
      metrologyDesigns: [d1, d2],
    };

    const { nextProject, removedAssetIds } = applyMetrologyDesignDelete(
      project,
      d1.id,
    );
    expect(nextProject.metrologyDesigns).toEqual([d2]);
    expect(nextProject.assets).toEqual([assetShared]);
    expect(removedAssetIds).toEqual(["asset-only-d1"]);
  });

  it("replaces an image figure's asset while preserving overlays and pruning the old asset", () => {
    const oldAsset: ProjectAssetEntry = {
      id: "asset-old",
      filename: "old.png",
      mimeType: "image/png",
      archivePath: "assets/asset-old.png",
    };
    const newAsset: ProjectAssetEntry = {
      id: "asset-new",
      filename: "new.png",
      mimeType: "image/png",
      archivePath: "assets/asset-new.png",
    };
    const design = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [],
      idFactory: (p) => `${p}-1`,
    });
    const entry = createEmptyMetrologyDimensionEntry("d1");
    const pdfFig = createPdfMetrologyFigure({
      drawingId: "drw-1",
      page: 1,
      idFactory: () => "fig-pdf",
    });
    const imgFig = {
      ...createImageMetrologyFigure({
        assetId: "asset-old",
        title: "Fixture Front",
        idFactory: () => "fig-img",
      }),
      locked: true,
      needsReview: true,
      view: { zoomFactor: 2.5, panX: 40, panY: -20 },
      points: [{ id: "pt-1", name: "P1", x: 0.3, y: 0.4 }],
    };
    entry.labFigures = [pdfFig, imgFig];
    design.entries["d1"] = entry;

    const afterImport: ProjectData = {
      ...makeBaseProject(),
      assets: [oldAsset, newAsset],
      metrologyDesigns: [design],
    };

    const nextFigures = replaceMetrologyFigureImage(
      entry.labFigures,
      "fig-img",
      "asset-new",
    );
    expect(nextFigures[0]).toBe(pdfFig);
    expect(nextFigures[1].assetId).toBe("asset-new");
    expect(nextFigures[1].title).toBe("Fixture Front");
    expect(nextFigures[1].locked).toBe(true);
    expect(nextFigures[1].needsReview).toBe(false);
    expect(nextFigures[1].points).toEqual(imgFig.points);
    expect(nextFigures[1].view).toEqual({ zoomFactor: 1, panX: 0, panY: 0 });

    // Non-image figures are ignored even if their ID is passed
    expect(replaceMetrologyFigureImage(entry.labFigures, "fig-pdf", "asset-new")[0]).toBe(
      pdfFig,
    );

    const updatedDesign = {
      ...design,
      entries: {
        ...design.entries,
        d1: { ...entry, labFigures: nextFigures },
      },
    };
    const { nextProject, removedAssetIds } = applyMetrologyDesignUpdate(
      afterImport,
      updatedDesign,
    );
    expect(nextProject.assets).toEqual([newAsset]);
    expect(removedAssetIds).toEqual(["asset-old"]);
  });

  it("synthesizes a default selected plan from legacy lab and gage fields", () => {
    const entry = createEmptyMetrologyDimensionEntry("d1");
    entry.lab = {
      equipmentName: "Zeiss CMM",
      fixtureName: "Nest A",
      outputType: "variable",
      constraintState: "restrict",
      steps: [{ id: "s1", text: "Probe datum A" }],
    };
    entry.gage = {
      gageName: "Pin Gage 10mm",
      inspectionFrequency: "5 pcs / shift",
      outputType: "attribute",
      constraintState: "free",
      steps: [{ id: "s2", text: "Check go/no-go" }],
    };

    const labPlans = resolveLabPlans(entry);
    expect(labPlans).toHaveLength(1);
    expect(labPlans[0]).toMatchObject({
      id: "lab-plan-1",
      name: "Plan 1",
      selected: true,
      equipmentName: "Zeiss CMM",
      fixtureName: "Nest A",
      outputType: "variable",
      constraintState: "restrict",
    });

    const gagePlans = resolveGagePlans(entry);
    expect(gagePlans).toHaveLength(1);
    expect(gagePlans[0]).toMatchObject({
      id: "gage-plan-1",
      name: "Plan 1",
      selected: true,
      gageName: "Pin Gage 10mm",
      inspectionFrequency: "5 pcs / shift",
      outputType: "attribute",
      constraintState: "free",
    });
  });

  it("supports adding, updating, renaming, multi-selecting, and removing lab & gage plans", () => {
    let seq = 0;
    const idFactory = (prefix: string) => `${prefix}-${++seq}`;

    let entry = createEmptyMetrologyDimensionEntry("d1");
    entry.lab = { equipmentName: "CMM-1", fixtureName: "Fix-1", steps: [] };
    entry.gage = { gageName: "Calipers", inspectionFrequency: "100%", steps: [] };

    // Add second lab plan (unselected by default)
    const addedLab = addLabPlan(entry, idFactory);
    entry = addedLab.entry;
    expect(entry.labPlans).toHaveLength(2);
    expect(entry.labPlans?.[0].selected).toBe(true);
    expect(entry.labPlans?.[1]).toMatchObject({
      id: addedLab.planId,
      name: "Plan 2",
      selected: false,
      equipmentName: "",
    });

    // Update second lab plan
    entry = updateLabPlan(entry, addedLab.planId, (p) => ({
      ...p,
      equipmentName: "Optical Comparator",
      outputType: "attribute",
    }));
    // Legacy lab still reflects first selected plan
    expect(entry.lab.equipmentName).toBe("CMM-1");

    // Multi-select: select second plan too (both selected)
    entry = toggleLabPlanSelected(entry, addedLab.planId);
    expect(entry.labPlans?.filter((p) => p.selected)).toHaveLength(2);

    // Unselect first plan -> legacy lab syncs to second (now only selected) plan
    entry = toggleLabPlanSelected(entry, "lab-plan-1");
    expect(entry.labPlans?.[0].selected).toBe(false);
    expect(entry.labPlans?.[1].selected).toBe(true);
    expect(entry.lab.equipmentName).toBe("Optical Comparator");
    expect(entry.lab.outputType).toBe("attribute");

    // Cannot unselect the last remaining selected plan
    const beforeGuard = entry;
    entry = toggleLabPlanSelected(entry, addedLab.planId);
    expect(entry).toBe(beforeGuard);

    // Rename plan (ignores blank)
    entry = renameLabPlan(entry, addedLab.planId, "   ");
    expect(entry.labPlans?.[1].name).toBe("Plan 2");
    entry = renameLabPlan(entry, addedLab.planId, "Optical Alt");
    expect(entry.labPlans?.[1].name).toBe("Optical Alt");

    // Remove selected plan -> remaining plan auto-selected and legacy lab synced
    entry = removeLabPlan(entry, addedLab.planId);
    expect(entry.labPlans).toHaveLength(1);
    expect(entry.labPlans?.[0].selected).toBe(true);
    expect(entry.lab.equipmentName).toBe("CMM-1");

    // Cannot remove the last remaining plan
    expect(removeLabPlan(entry, "lab-plan-1")).toBe(entry);

    // Gage plans work identically
    const addedGage = addGagePlan(entry, idFactory, "Automated Probe");
    entry = addedGage.entry;
    expect(entry.gagePlans).toHaveLength(2);
    expect(entry.gagePlans?.[1].name).toBe("Automated Probe");
    entry = updateGagePlan(entry, addedGage.planId, (p) => ({
      ...p,
      gageName: "Air Gage",
    }));
    entry = toggleGagePlanSelected(entry, addedGage.planId);
    expect(entry.gagePlans?.filter((p) => p.selected)).toHaveLength(2);
    entry = renameGagePlan(entry, addedGage.planId, "Air Gage V2");
    expect(entry.gagePlans?.[1].name).toBe("Air Gage V2");
    entry = removeGagePlan(entry, "gage-plan-1");
    expect(entry.gagePlans).toHaveLength(1);
    expect(entry.gagePlans?.[0].selected).toBe(true);
    expect(entry.gage.gageName).toBe("Air Gage");
  });

  it("reports entry status from secondary plans and preserves plans on design duplication", () => {
    let seq = 0;
    const idFactory = (prefix: string) => `${prefix}-${++seq}`;

    let entry = createEmptyMetrologyDimensionEntry("d1");
    const added = addLabPlan(entry, idFactory);
    entry = updateLabPlan(added.entry, added.planId, (p) => ({
      ...p,
      equipmentName: "Secondary CMM",
    }));
    expect(getMetrologyEntryStatus(entry).hasLab).toBe(true);

    const design = createMetrologyDesign({
      partId: "part-1",
      drawingId: "dwg-1",
      annotsetId: "as-1",
      existingDesigns: [],
      idFactory,
    });
    design.entries["d1"] = entry;

    const dup = duplicateMetrologyDesign({
      source: design,
      existingDesigns: [design],
      idFactory,
    });
    const dupPlans = dup.entries["d1"]?.labPlans;
    expect(dupPlans).toHaveLength(2);
    expect(dupPlans?.[1].equipmentName).toBe("Secondary CMM");
    expect(dupPlans?.[1].id).not.toBe(added.planId);
  });
});

describe("buildMetrologyDimensionHeaderInfo", () => {
  it("formats linear dimension with name, balloon, tolerance, location grid zone, drawing version, and notes", () => {
    const dim: Dimension = {
      id: "d-lin",
      drawingId: "drw-1",
      annotsetId: "rev-1",
      page: 1,
      kind: "linear",
      balloonNumber: 4,
      dimensionType: "Diameter",
      name: "DIM-04",
      quantity: 2,
      nominal: "25.00",
      upperTol: "0.05",
      lowerTol: "0.02",
      unit: "mm",
      notes: "Critical bore",
      marker: {
        drawingId: "drw-1",
        page: 2,
        x: 0.75,
        y: 0.25,
        width: 0.05,
        height: 0.05,
      },
    };
    const info = buildMetrologyDimensionHeaderInfo({
      dimension: dim,
      drawing: {
        id: "drw-1",
        filename: "housing.pdf",
        version: "Rev B",
        archivePath: "drawings/housing.pdf",
        pageCount: 2,
      },
      pageGrids: [{ page: 2, xLines: [0.5], yLines: [0.5] }],
    });

    expect(info.idLabel).toBe("DIM-04");
    expect(info.balloonLabel).toBe("#4");
    expect(info.showBalloonBadge).toBe(true);
    expect(info.categoryLabel).toBe("LINEAR");
    expect(info.dimensionType).toBe("Diameter");
    expect(info.quantity).toBe(2);
    expect(info.specPrimary).toBe("25.00 mm");
    expect(info.specSecondary).toBe("+0.05 / -0.02");
    expect(info.locationLabel).toBe("P2-A2");
    expect(info.drawingLabel).toBe("Rev B");
    expect(info.notes).toBe("Critical bore");
  });

  it("formats GD&T feature control frame and falls back to balloon number & page when unnamed/unmarked", () => {
    const dim: Dimension = {
      id: "d-gdt",
      drawingId: "drw-1",
      annotsetId: "rev-1",
      page: 3,
      kind: "gdt",
      balloonNumber: 12,
      dimensionType: "Position",
      name: "",
      quantity: 1,
      nominal: "",
      upperTol: "",
      lowerTol: "",
      unit: "mm",
      notes: "",
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.10",
        materialCondition: "MMC",
        datums: [
          { datum: "A", materialCondition: "" },
          { datum: "B", materialCondition: "MMC" },
        ],
      },
      marker: null,
    };
    const info = buildMetrologyDimensionHeaderInfo({
      dimension: dim,
      drawing: {
        id: "drw-1",
        filename: "bracket.pdf",
        version: "",
        archivePath: "drawings/bracket.pdf",
        pageCount: 3,
      },
    });

    expect(info.idLabel).toBe("#12");
    expect(info.showBalloonBadge).toBe(false);
    expect(info.categoryLabel).toBe("GD&T");
    expect(info.specPrimary).toBe("⌖ Ø0.10Ⓜ");
    expect(info.specSecondary).toBe("A | BⓂ");
    expect(info.locationLabel).toBe("P3");
    expect(info.drawingLabel).toBe("bracket.pdf");
  });

  it("reorders metrology figures forward, backward, and ignores no-op/missing IDs", () => {
    const f1 = createImageMetrologyFigure({ assetId: "a1", title: "Fig 1", idFactory: () => "f1" });
    const f2 = createImageMetrologyFigure({ assetId: "a2", title: "Fig 2", idFactory: () => "f2" });
    const f3 = createImageMetrologyFigure({ assetId: "a3", title: "Fig 3", idFactory: () => "f3" });
    const input = [f1, f2, f3];

    const forward = reorderMetrologyFigures(input, "f1", "f3");
    expect(forward.map((f) => f.id)).toEqual(["f2", "f3", "f1"]);
    // Input remains unmutated
    expect(input.map((f) => f.id)).toEqual(["f1", "f2", "f3"]);

    const backward = reorderMetrologyFigures(forward, "f1", "f2");
    expect(backward.map((f) => f.id)).toEqual(["f1", "f2", "f3"]);

    expect(reorderMetrologyFigures(input, "f2", "f2").map((f) => f.id)).toEqual(["f1", "f2", "f3"]);
    expect(reorderMetrologyFigures(input, "f1", "missing").map((f) => f.id)).toEqual(["f1", "f2", "f3"]);
  });

  it("isolates figures per lab and gage plan while preserving legacy primary-plan fallback", () => {
    let entry = createEmptyMetrologyDimensionEntry("dim-1");
    const legacyLabFig = createImageMetrologyFigure({
      assetId: "asset-legacy-lab",
      title: "Legacy Lab",
      idFactory: () => "fig-legacy-lab",
    });
    const legacyGageFig = createImageMetrologyFigure({
      assetId: "asset-legacy-gage",
      title: "Legacy Gage",
      idFactory: () => "fig-legacy-gage",
    });
    entry = {
      ...entry,
      labFigures: [legacyLabFig],
      gageFigures: [legacyGageFig],
    };

    const addedLab = addLabPlan(entry, () => "lplan-2", "Plan 2");
    entry = addedLab.entry;
    const addedGage = addGagePlan(entry, () => "gplan-2", "Plan 2");
    entry = addedGage.entry;

    // Legacy primary plan inherits entry.labFigures / entry.gageFigures; Plan 2 starts empty
    expect(resolveLabPlanFigures(entry, "lab-plan-1").map((f) => f.id)).toEqual([
      "fig-legacy-lab",
    ]);
    expect(resolveLabPlanFigures(entry, "lplan-2")).toEqual([]);
    expect(resolveGagePlanFigures(entry, "gage-plan-1").map((f) => f.id)).toEqual([
      "fig-legacy-gage",
    ]);
    expect(resolveGagePlanFigures(entry, "gplan-2")).toEqual([]);

    // Editing Plan 2 figures does not affect Plan 1
    const plan2LabFig = createImageMetrologyFigure({
      assetId: "asset-lab-p2",
      title: "Plan 2 Lab",
      idFactory: () => "fig-lab-p2",
    });
    const plan2GageFig = createImageMetrologyFigure({
      assetId: "asset-gage-p2",
      title: "Plan 2 Gage",
      idFactory: () => "fig-gage-p2",
    });
    entry = applyLabPlanFigures(entry, "lplan-2", [plan2LabFig]);
    entry = applyGagePlanFigures(entry, "gplan-2", [plan2GageFig]);

    expect(resolveLabPlanFigures(entry, "lab-plan-1").map((f) => f.id)).toEqual([
      "fig-legacy-lab",
    ]);
    expect(resolveLabPlanFigures(entry, "lplan-2").map((f) => f.id)).toEqual([
      "fig-lab-p2",
    ]);
    expect(resolveGagePlanFigures(entry, "gage-plan-1").map((f) => f.id)).toEqual([
      "fig-legacy-gage",
    ]);
    expect(resolveGagePlanFigures(entry, "gplan-2").map((f) => f.id)).toEqual([
      "fig-gage-p2",
    ]);

    // Primary-plan mirror stays synced, while status & asset collection include non-primary plans
    expect(entry.labFigures.map((f) => f.id)).toEqual(["fig-legacy-lab"]);
    expect(entry.gageFigures.map((f) => f.id)).toEqual(["fig-legacy-gage"]);
    expect(getMetrologyEntryStatus(entry).figureCount).toBe(4);

    let design = createMetrologyDesign({
      partId: "part-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      existingDesigns: [],
      idFactory: () => "mtd-1",
    });
    design = { ...design, entries: { "dim-1": entry } };

    const referenced = collectReferencedAssetIds([design]);
    expect(referenced).toEqual(
      new Set([
        "asset-legacy-lab",
        "asset-legacy-gage",
        "asset-lab-p2",
        "asset-gage-p2",
      ]),
    );

    // Duplication clones per-plan figures with fresh IDs
    let seq = 0;
    const dup = duplicateMetrologyDesign({
      source: design,
      existingDesigns: [design],
      idFactory: (p) => `${p}-${++seq}`,
    });
    const dupEntry = dup.entries["dim-1"];
    expect(dupEntry.labPlans).toHaveLength(2);
    expect(dupEntry.labPlans?.[0].figures).toHaveLength(1);
    expect(dupEntry.labPlans?.[1].figures).toHaveLength(1);
    expect(dupEntry.labPlans?.[1].figures?.[0].id).not.toBe("fig-lab-p2");
    expect(dupEntry.gagePlans?.[1].figures?.[0].assetId).toBe("asset-gage-p2");
  });

  it("splits pasted multi-line steps and inserts after a given step", () => {
    expect(splitPastedMetrologySteps("  Step 1 \r\n\r\n  Step 2  \n  \nStep 3\r")).toEqual([
      "Step 1",
      "Step 2",
      "Step 3",
    ]);
    expect(splitPastedMetrologySteps("Single line only")).toEqual(["Single line only"]);
    expect(splitPastedMetrologySteps("   \n  \r\n ")).toEqual([]);

    const initial = [
      { id: "s1", text: "First" },
      { id: "s2", text: "Last" },
    ];
    let seq = 0;
    const inserted = insertMetrologyStepsAfter(
      initial,
      "s1",
      ["Middle A", "  ", "Middle B"],
      (p) => `${p}-${++seq}`,
    );
    expect(inserted.map((s) => s.text)).toEqual([
      "First",
      "Middle A",
      "Middle B",
      "Last",
    ]);
  });

  it("persists fixtureName on Shop-Floor Gage plans across resolve, apply, status, and duplicate", () => {
    let entry = createEmptyMetrologyDimensionEntry("dim-1");
    entry = updateGagePlan(entry, "gage-plan-1", (p) => ({
      ...p,
      fixtureName: "Go/No-Go Nest A",
    }));

    expect(entry.gage.fixtureName).toBe("Go/No-Go Nest A");
    expect(resolveGagePlans(entry)[0].fixtureName).toBe("Go/No-Go Nest A");
    expect(getMetrologyEntryStatus(entry).hasGage).toBe(true);

    const design = {
      ...createMetrologyDesign({
        partId: "part-1",
        drawingId: "drw-1",
        annotsetId: "as-1",
        existingDesigns: [],
        idFactory: () => "mtd-1",
      }),
      entries: { "dim-1": entry },
    };
    const dup = duplicateMetrologyDesign({
      source: design,
      existingDesigns: [design],
      idFactory: (p) => `${p}-dup`,
    });
    expect(dup.entries["dim-1"].gage.fixtureName).toBe("Go/No-Go Nest A");
    expect(dup.entries["dim-1"].gagePlans?.[0].fixtureName).toBe("Go/No-Go Nest A");
  });

  it("isolates per-plan element pools and supports plane naming (#320, #322)", () => {
    const figA = {
      ...createImageMetrologyFigure({
        assetId: "a1",
        title: "Top",
        idFactory: () => "fig-a",
      }),
      points: [{ id: "pa1", name: "P1", x: 0.2, y: 0.2 }],
      lines: [{ id: "la1", name: "L1", x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3 }],
      planes: [
        {
          id: "pla1",
          name: "PL1",
          vertices: [
            { x: 0.1, y: 0.1 },
            { x: 0.4, y: 0.1 },
            { x: 0.4, y: 0.4 },
          ],
        },
      ],
    };
    const figB = {
      ...createImageMetrologyFigure({
        assetId: "a2",
        title: "Side",
        idFactory: () => "fig-b",
      }),
      points: [{ id: "pb1", name: "P1", x: 0.5, y: 0.5 }],
      lines: [],
      planes: [],
    };

    expect(collectPlanPoints([figA]).map((p) => p.name)).toEqual(["P1"]);
    expect(collectPlanPoints([figB]).map((p) => p.name)).toEqual(["P1"]);
    expect(nextMetrologyPointName(collectPlanPoints([figB]))).toBe("P2");
    expect(nextMetrologyPlaneName(collectPlanPlanes([figA]))).toBe("PL2");
    expect(nextMetrologyPlaneName(collectPlanPlanes([figB]))).toBe("PL1");
    expect(isMetrologyPlaneNameTaken(collectPlanPlanes([figA]), "pl1")).toBe(true);
    expect(isMetrologyPlaneNameTaken(collectPlanPlanes([figA]), "pl1", "pla1")).toBe(false);
  });

  it("detects figure paste conflicts and auto-renames or strips annotations (#317)", () => {
    const sourceFig = {
      ...createImageMetrologyFigure({
        assetId: "asset-src",
        title: "Setup View",
        idFactory: () => "fig-src",
      }),
      points: [
        { id: "pt-s1", name: "P1", x: 0.1, y: 0.1 },
        { id: "pt-s2", name: "P2", x: 0.5, y: 0.1 },
        { id: "pt-s3", name: "P3", x: 0.5, y: 0.5 },
        { id: "pt-ext-ref", name: "P99", x: 0.2, y: 0.8, refPointId: "non-existent" },
      ],
      lines: [
        {
          id: "ln-s1",
          name: "L1",
          x1: 0.1,
          y1: 0.1,
          x2: 0.5,
          y2: 0.1,
          constructionKind: "fit_line" as const,
          sourcePointIds: ["pt-s1", "pt-s2"],
        },
      ],
      circles: [
        {
          id: "cir-s1",
          name: "C1",
          cx: 0.3,
          cy: 0.3,
          rx: 0.1,
          ry: 0.1,
          sourcePointIds: ["pt-s1", "pt-s2", "pt-s3"],
        },
      ],
      planes: [
        {
          id: "pln-s1",
          name: "PL1",
          vertices: [
            { x: 0.1, y: 0.1 },
            { x: 0.5, y: 0.1 },
            { x: 0.5, y: 0.5 },
          ],
          sourcePointIds: ["pt-s1", "pt-s2", "pt-s3"],
        },
      ],
      locked: true,
    };

    const targetFig = {
      ...createImageMetrologyFigure({
        assetId: "asset-tgt",
        title: "Setup View",
        idFactory: () => "fig-tgt",
      }),
      points: [{ id: "pt-t1", name: "P1", x: 0.2, y: 0.2 }],
      lines: [{ id: "ln-t1", name: "L1", x1: 0.2, y1: 0.2, x2: 0.4, y2: 0.4 }],
      circles: [],
      planes: [
        {
          id: "pln-t1",
          name: "PL1",
          vertices: [
            { x: 0.1, y: 0.1 },
            { x: 0.2, y: 0.1 },
            { x: 0.2, y: 0.2 },
          ],
        },
      ],
    };

    const conflicts = detectFigurePasteConflicts(sourceFig, [targetFig]);
    expect(conflicts).toEqual([
      { kind: "point", name: "P1" },
      { kind: "line", name: "L1" },
      { kind: "plane", name: "PL1" },
    ]);

    let seq = 0;
    const imageOnly = prepareFigureForPaste({
      copiedFigure: sourceFig,
      includeAnnotations: false,
      targetPlanFigures: [targetFig],
      idFactory: (p) => `${p}-${++seq}`,
    });
    expect(imageOnly.figure.title).toBe("Setup View (2)");
    expect(imageOnly.figure.locked).toBe(false);
    expect(imageOnly.figure.points).toEqual([]);
    expect(imageOnly.figure.lines).toEqual([]);
    expect(imageOnly.figure.planes).toBeUndefined();
    expect(imageOnly.renamed).toEqual([]);

    const withAnnotations = prepareFigureForPaste({
      copiedFigure: sourceFig,
      includeAnnotations: true,
      targetPlanFigures: [targetFig],
      conflictStrategy: "auto-rename",
      idFactory: (p) => `${p}-${++seq}`,
    });
    expect(withAnnotations.figure.title).toBe("Setup View (2)");
    expect(withAnnotations.figure.locked).toBe(false);
    expect(withAnnotations.renamed).toEqual([
      { kind: "point", from: "P1", to: "P2" },
      { kind: "point", from: "P2", to: "P3" },
      { kind: "point", from: "P3", to: "P4" },
      { kind: "line", from: "L1", to: "L2" },
      { kind: "plane", from: "PL1", to: "PL2" },
    ]);
    // P1 collided -> P2, so P2 in sourceFig also sees P2 in pool -> P3, P3 -> P4
    expect(withAnnotations.figure.points.map((p) => p.name)).toEqual([
      "P2",
      "P3",
      "P4",
      "P99",
    ]);
    // External dangling refPointId should be stripped
    expect(withAnnotations.figure.points[3].refPointId).toBeUndefined();
    // Internal sourcePointIds should be remapped to the new point IDs
    expect(withAnnotations.figure.planes?.[0].sourcePointIds).toEqual([
      withAnnotations.figure.points[0].id,
      withAnnotations.figure.points[1].id,
      withAnnotations.figure.points[2].id,
    ]);
  });
});
