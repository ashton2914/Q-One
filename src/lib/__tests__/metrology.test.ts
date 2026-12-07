import { describe, expect, it } from "vitest";
import type { Dimension } from "../../types/project";
import {
  GAGE_TYPE_PRESETS,
  addMetrologyStep,
  clampNormalizedCoord,
  collectEntryLines,
  collectEntryPoints,
  collectReferencedAssetIds,
  createEmptyMetrologyDimensionEntry,
  createImageMetrologyFigure,
  createMetrologyDesign,
  createPdfMetrologyFigure,
  duplicateMetrologyDesign,
  ensureDefaultLabDrawingFigures,
  canRemoveMetrologyFigure,
  findOverlaysInNormalizedRect,
  getMetrologyDimensionsForAnnotset,
  getMetrologyEntryStatus,
  getOrCreateMetrologyDimensionEntry,
  isMetrologyLineNameTaken,
  isMetrologyPointNameTaken,
  moveMetrologyStep,
  nextMetrologyDesignName,
  nextMetrologyLineName,
  nextMetrologyPointName,
  previewMetrologyDesignRebind,
  rebindMetrologyDesignToAnnotset,
  removeMetrologyStep,
  toggleMetrologyFigureLock,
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
    expect(first.name).toBe("MTD-01");
    expect(nextMetrologyDesignName([first])).toBe("MTD-02");

    const dup = duplicateMetrologyDesign({
      source: first,
      existingDesigns: [first],
      idFactory: (p) => `${p}-2`,
      timestamp: "2026-12-07T01:00:00Z",
    });
    expect(dup.id).toBe("mtd-2");
    expect(dup.name).toBe("MTD-01 Copy");
    expect(dup.annotsetId).toBe("as-1");
  });

  it("filters measurable dimensions for a drawing + annotset sorted by balloon number", () => {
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
    expect(result.map((d) => d.id)).toEqual(["d-lin", "d-gdt", "d-req"]);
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
        steps: [{ id: "s1", text: "Probe top" }],
      },
      gage: {
        gageName: "Calipers",
        gageType: "Caliper",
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
    expect(migratedEntry.gage.gageName).toBe("Calipers");

    // PDF figure migrated per Option A: targetDrawingId, page clamped to 3, view & P1/L1 preserved, unlocked + needsReview
    const migratedPdf = migratedEntry.labFigures[0];
    expect(migratedPdf.drawingId).toBe("drw-2");
    expect(migratedPdf.page).toBe(3);
    expect(migratedPdf.view).toEqual({ zoomFactor: 2.2, panX: -40, panY: 25 });
    expect(migratedPdf.points).toHaveLength(1);
    expect(migratedPdf.lines).toHaveLength(1);
    expect(migratedPdf.locked).toBe(false);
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
      needsReviewCount: 1,
    });

    const refs = collectReferencedAssetIds([source, rebound]);
    expect(Array.from(refs)).toEqual(["asset-99"]);
    expect(GAGE_TYPE_PRESETS.length).toBeGreaterThan(0);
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
});
