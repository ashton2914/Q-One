import { describe, expect, it } from "vitest";
import type { MetrologyFigure } from "../../types/project";
import {
  METROLOGY_FIGURE_ASPECT_RATIO,
  adjustMidlineEndpointOffset,
  buildPlanePolygonFromPoints,
  computeContentFrameFromView,
  computeDefaultFitFrame,
  computeFigureFitFractions,
  computeFixedAspectStageSize,
  computeFocusViewForNormalizedPoints,
  computeFocusViewForNormalizedRegion,
  computeViewFromContentFrame,
  constructMidlineFromLines,
  constructMidlineFromPoints,
  estimateMetrologyLabelSize,
  findFirstVisibleFigureForCoords,
  fitCircleFromPoints,
  fitEllipseFromPoints,
  fitLineFromPoints,
  getPlaneCentroid,
  isNormalizedPointVisibleInFigure,
  isValidMetrologyFigureFrame,
  layoutMetrologyOverlayLabels,
  recomputeAssociatedGeometry,
  resolveNormalizedFigurePan,
  translateFigureSelection,
} from "../metrologyGeometry";

describe("metrology CAD geometry engine", () => {
  it("fits a line through 2+ points using orthogonal PCA", () => {
    const fitted = fitLineFromPoints(
      [
        { x: 0.2, y: 0.3 },
        { x: 0.4, y: 0.5 },
        { x: 0.6, y: 0.7 },
      ],
      1,
    );
    expect(fitted).not.toBeNull();
    // Slope should be ~1 (45 deg)
    const dx = fitted!.x2 - fitted!.x1;
    const dy = fitted!.y2 - fitted!.y1;
    expect(Math.abs(dx - dy)).toBeLessThan(1e-5);
  });

  it("fits an exact circle from 3+ points with aspect-ratio correction", () => {
    // 3 points on circle centered at (0.5, 0.5) with radius 0.2 in square space
    const circle = fitCircleFromPoints(
      [
        { x: 0.7, y: 0.5 },
        { x: 0.5, y: 0.7 },
        { x: 0.3, y: 0.5 },
      ],
      1,
    );
    expect(circle).not.toBeNull();
    expect(circle!.cx).toBeCloseTo(0.5, 4);
    expect(circle!.cy).toBeCloseTo(0.5, 4);
    expect(circle!.rx).toBeCloseTo(0.2, 4);
    expect(circle!.ry).toBeCloseTo(0.2, 4);

    // On a 2:1 wide canvas, rx should be half of ry in normalized coords to stay circular
    const wideCircle = fitCircleFromPoints(
      [
        { x: 0.6, y: 0.5 },
        { x: 0.5, y: 0.7 },
        { x: 0.4, y: 0.5 },
      ],
      2,
    );
    expect(wideCircle).not.toBeNull();
    expect(wideCircle!.cx).toBeCloseTo(0.5, 4);
    expect(wideCircle!.cy).toBeCloseTo(0.5, 4);
    expect(wideCircle!.rx).toBeCloseTo(0.1, 4);
    expect(wideCircle!.ry).toBeCloseTo(0.2, 4);
  });

  it("fits a rotated ellipse from 4+ points", () => {
    const ellipse = fitEllipseFromPoints(
      [
        { x: 0.3, y: 0.5 },
        { x: 0.7, y: 0.5 },
        { x: 0.5, y: 0.4 },
        { x: 0.5, y: 0.6 },
      ],
      1,
    );
    expect(ellipse).not.toBeNull();
    expect(ellipse!.cx).toBeCloseTo(0.5, 4);
    expect(ellipse!.cy).toBeCloseTo(0.5, 4);
    expect(ellipse!.rx).toBeGreaterThan(ellipse!.ry);
  });

  it("constructs midlines from two lines or two points", () => {
    const midLines = constructMidlineFromLines(
      { x1: 0.2, y1: 0.2, x2: 0.8, y2: 0.2 },
      { x1: 0.8, y1: 0.6, x2: 0.2, y2: 0.6 }, // reversed direction
      1,
    );
    expect(midLines).not.toBeNull();
    expect((midLines!.y1 + midLines!.y2) / 2).toBeCloseTo(0.4, 4);

    const midPts = constructMidlineFromPoints(
      { x: 0.2, y: 0.5 },
      { x: 0.6, y: 0.5 },
      1,
    );
    expect(midPts).not.toBeNull();
    // Perpendicular bisector should lie along x = 0.4
    expect(midPts!.x1).toBeCloseTo(0.4, 4);
    expect(midPts!.x2).toBeCloseTo(0.4, 4);
  });

  it("recomputes associated lines, circles, ellipses, and midlines when points move", () => {
    const fig: MetrologyFigure = {
      id: "fig-1",
      title: "Test",
      sourceKind: "image",
      view: { zoomFactor: 1, panX: 0, panY: 0 },
      points: [
        { id: "p1", name: "P1", x: 0.2, y: 0.2 },
        { id: "p2", name: "P2", x: 0.8, y: 0.2 },
        { id: "p3", name: "P3", x: 0.2, y: 0.6 },
        { id: "p4", name: "P4", x: 0.8, y: 0.6 },
      ],
      lines: [
        {
          id: "l1",
          name: "L1",
          x1: 0,
          y1: 0,
          x2: 0,
          y2: 0,
          constructionKind: "fit_line",
          sourcePointIds: ["p1", "p2"],
        },
        {
          id: "l2",
          name: "L2",
          x1: 0,
          y1: 0,
          x2: 0,
          y2: 0,
          constructionKind: "fit_line",
          sourcePointIds: ["p3", "p4"],
        },
        {
          id: "l3",
          name: "L3",
          x1: 0,
          y1: 0,
          x2: 0,
          y2: 0,
          constructionKind: "midline_lines",
          sourceLineIds: ["l1", "l2"],
        },
      ],
      circles: [
        {
          id: "c1",
          name: "C1",
          cx: 0,
          cy: 0,
          rx: 0.05,
          ry: 0.05,
          sourcePointIds: ["p1", "p2", "p3"],
        },
      ],
      locked: false,
    };

    const updated = recomputeAssociatedGeometry(fig, 1);
    const l3 = updated.lines.find((l) => l.id === "l3")!;
    expect((l3.y1 + l3.y2) / 2).toBeCloseTo(0.4, 4);
    expect(updated.circles![0].cx).toBeCloseTo(0.5, 4);
    expect(updated.circles![0].cy).toBeCloseTo(0.4, 4);
  });

  it("translates an associative circle or midline assembly rigidly with its source points", () => {
    const base: MetrologyFigure = {
      id: "fig-1",
      title: "Test",
      sourceKind: "image",
      view: { zoomFactor: 1, panX: 0, panY: 0 },
      points: [
        { id: "p1", name: "P1", x: 0.3, y: 0.2 },
        { id: "p2", name: "P2", x: 0.5, y: 0.2 },
        { id: "p3", name: "P3", x: 0.3, y: 0.4 },
        { id: "p4", name: "P4", x: 0.5, y: 0.4 },
      ],
      lines: [
        {
          id: "l1",
          name: "L1",
          x1: 0.3,
          y1: 0.2,
          x2: 0.5,
          y2: 0.2,
          constructionKind: "fit_line",
          sourcePointIds: ["p1", "p2"],
        },
        {
          id: "l2",
          name: "L2",
          x1: 0.3,
          y1: 0.4,
          x2: 0.5,
          y2: 0.4,
          constructionKind: "fit_line",
          sourcePointIds: ["p3", "p4"],
        },
        {
          id: "l3",
          name: "L3",
          x1: 0.3,
          y1: 0.3,
          x2: 0.5,
          y2: 0.3,
          constructionKind: "midline_lines",
          sourceLineIds: ["l1", "l2"],
        },
      ],
      circles: [
        {
          id: "c1",
          name: "C1",
          cx: 0.4,
          cy: 0.3,
          rx: 0.14142,
          ry: 0.14142,
          sourcePointIds: ["p1", "p2", "p3"],
        },
      ],
      locked: false,
    };

    // Moving circle c1 moves p1, p2, p3 rigidly and recomputes c1
    const movedCircle = translateFigureSelection(
      base,
      new Set(["circle:c1"]),
      0.1,
      0.2,
      1,
    );
    expect(movedCircle.points[0].x).toBeCloseTo(0.4, 4);
    expect(movedCircle.points[0].y).toBeCloseTo(0.4, 4);
    expect(movedCircle.circles![0].cx).toBeCloseTo(0.5, 4);
    expect(movedCircle.circles![0].cy).toBeCloseTo(0.5, 4);

    // Moving midline l3 moves l1, l2, and all 4 source points rigidly
    const movedMidline = translateFigureSelection(
      base,
      new Set(["line:l3"]),
      0.2,
      0.1,
      1,
    );
    expect(movedMidline.points[3].x).toBeCloseTo(0.7, 4);
    expect(movedMidline.points[3].y).toBeCloseTo(0.5, 4);
    const l3 = movedMidline.lines.find((l) => l.id === "l3")!;
    expect((l3.y1 + l3.y2) / 2).toBeCloseTo(0.4, 4);

    // Boundary clamping keeps rigid shape instead of squashing points
    const clamped = translateFigureSelection(
      base,
      new Set(["circle:c1"]),
      0.8,
      0,
      1,
    );
    expect(clamped.points[1].x).toBeCloseTo(1.0, 4);
    expect(clamped.points[0].x).toBeCloseTo(0.8, 4); // delta = 0.5 preserved
  });

  it("adjusts constructed midline length along its axis and preserves offsets on recompute", () => {
    const base: MetrologyFigure = {
      id: "fig-1",
      title: "Test",
      sourceKind: "image",
      view: { zoomFactor: 1, panX: 0, panY: 0 },
      points: [],
      lines: [
        { id: "l1", name: "L1", x1: 0.3, y1: 0.2, x2: 0.7, y2: 0.2 },
        { id: "l2", name: "L2", x1: 0.3, y1: 0.6, x2: 0.7, y2: 0.6 },
        {
          id: "l3",
          name: "L3",
          x1: 0.3,
          y1: 0.4,
          x2: 0.7,
          y2: 0.4,
          constructionKind: "midline_lines",
          sourceLineIds: ["l1", "l2"],
        },
      ],
      locked: false,
    };

    // Extend endpoint 2 to x = 0.9 (offset +0.4 from center x=0.5)
    const extended = adjustMidlineEndpointOffset(
      base,
      "l3",
      2,
      { x: 0.9, y: 0.1 },
      1,
    );
    const l3Ext = extended.lines.find((l) => l.id === "l3")!;
    expect(l3Ext.x1).toBeCloseTo(0.3, 4);
    expect(l3Ext.x2).toBeCloseTo(0.9, 4);
    // Stays strictly on midline y = 0.4 despite pointer y = 0.1
    expect(l3Ext.y1).toBeCloseTo(0.4, 4);
    expect(l3Ext.y2).toBeCloseTo(0.4, 4);

    // Move l2 down to y = 0.8 -> midline moves to y = 0.5 while keeping extended length
    const shifted: MetrologyFigure = {
      ...extended,
      lines: extended.lines.map((l) =>
        l.id === "l2" ? { ...l, y1: 0.8, y2: 0.8 } : l,
      ),
    };
    const recomputed = recomputeAssociatedGeometry(shifted, 1);
    const l3Re = recomputed.lines.find((l) => l.id === "l3")!;
    expect(l3Re.y1).toBeCloseTo(0.5, 4);
    expect(l3Re.x1).toBeCloseTo(0.3, 4);
    expect(l3Re.x2).toBeCloseTo(0.9, 4);
  });

  it("computes focus view for normalized points only when targets are outside padded viewport", () => {
    const contentSize = { width: 1000, height: 800 };
    const viewportSize = { width: 500, height: 400 };
    const baseScale = 0.45;
    const currentView = { zoomFactor: 2, panX: 0, panY: 0 };

    // Empty or invalid inputs -> null
    expect(
      computeFocusViewForNormalizedPoints({
        points: [],
        currentView,
        contentSize,
        viewportSize,
        baseScale,
        minZoom: 0.25,
        maxZoom: 8,
      }),
    ).toBeNull();
    expect(
      computeFocusViewForNormalizedPoints({
        points: [{ x: 0.5, y: 0.5 }],
        currentView,
        contentSize,
        viewportSize: { width: 0, height: 400 },
        baseScale,
        minZoom: 0.25,
        maxZoom: 8,
      }),
    ).toBeNull();

    // Point already inside padded viewport (eff = 0.9, (0.25*1000*0.9, 0.25*800*0.9) = (225, 180)) -> null
    expect(
      computeFocusViewForNormalizedPoints({
        points: [{ x: 0.25, y: 0.25 }],
        currentView,
        contentSize,
        viewportSize,
        baseScale,
        minZoom: 0.25,
        maxZoom: 8,
      }),
    ).toBeNull();

    // Single point outside viewport -> keeps zoomFactor and centers point at (250, 200)
    const panned = computeFocusViewForNormalizedPoints({
      points: [{ x: 0.8, y: 0.75 }],
      currentView,
      contentSize,
      viewportSize,
      baseScale,
      minZoom: 0.25,
      maxZoom: 8,
    });
    expect(panned).not.toBeNull();
    expect(panned!.zoomFactor).toBe(2);
    const eff = baseScale * panned!.zoomFactor;
    expect(panned!.panX + 0.8 * contentSize.width * eff).toBeCloseTo(250, 4);
    expect(panned!.panY + 0.75 * contentSize.height * eff).toBeCloseTo(200, 4);

    // Multi-point group exceeding current viewport span -> zooms out to fit within 78% of viewport and centers
    const zoomedOut = computeFocusViewForNormalizedPoints({
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.9, y: 0.9 },
      ],
      currentView: { zoomFactor: 4, panX: 0, panY: 0 },
      contentSize,
      viewportSize,
      baseScale,
      minZoom: 0.25,
      maxZoom: 8,
    });
    expect(zoomedOut).not.toBeNull();
    expect(zoomedOut!.zoomFactor).toBeLessThan(4);
    expect(zoomedOut!.zoomFactor).toBeGreaterThanOrEqual(0.25);
    const outEff = baseScale * zoomedOut!.zoomFactor;
    expect(zoomedOut!.panX + 0.5 * contentSize.width * outEff).toBeCloseTo(250, 4);
    expect(zoomedOut!.panY + 0.5 * contentSize.height * outEff).toBeCloseTo(200, 4);
  });

  it("computeFocusViewForNormalizedRegion fits and centers a normalized focus region", () => {
    const view = computeFocusViewForNormalizedRegion({
      region: { x: 0.4, y: 0.2, width: 0.2, height: 0.1 },
      contentSize: { width: 1000, height: 800 },
      viewportSize: { width: 500, height: 400 },
      baseScale: 0.5,
      minZoom: 0.25,
      maxZoom: 8,
    });
    expect(view).not.toBeNull();
    // regionW = 200, regionH = 80 -> min(500/200, 400/80) = 2.5 -> zoomFactor = 2.5 / 0.5 = 5
    expect(view!.zoomFactor).toBeCloseTo(5, 4);
    const eff = 0.5 * view!.zoomFactor;
    // Center of region (0.5, 0.25) maps to viewport center (250, 200)
    expect(view!.panX + 0.5 * 1000 * eff).toBeCloseTo(250, 4);
    expect(view!.panY + 0.25 * 800 * eff).toBeCloseTo(200, 4);

    expect(
      computeFocusViewForNormalizedRegion({
        region: { x: 0, y: 0, width: 0.1, height: 0.1 },
        contentSize: { width: 0, height: 800 },
        viewportSize: { width: 500, height: 400 },
        baseScale: 0.5,
        minZoom: 0.25,
        maxZoom: 8,
      }),
    ).toBeNull();
  });

  it("computes fixed-aspect stage size and fit fractions for resize/zoom invariance", () => {
    expect(METROLOGY_FIGURE_ASPECT_RATIO).toBeCloseTo(16 / 10, 6);

    // Wider container -> height-limited
    const wide = computeFixedAspectStageSize(1000, 500);
    expect(wide.height).toBeCloseTo(500, 4);
    expect(wide.width).toBeCloseTo(800, 4);

    // Taller container -> width-limited
    const tall = computeFixedAspectStageSize(800, 600);
    expect(tall.width).toBeCloseTo(800, 4);
    expect(tall.height).toBeCloseTo(500, 4);

    // Invalid container -> 0x0
    expect(computeFixedAspectStageSize(0, 400)).toEqual({ width: 0, height: 0 });
    expect(computeFixedAspectStageSize(400, -10)).toEqual({ width: 0, height: 0 });

    // Content wider than 16:10 stage -> width fills 0.94, height is proportionally smaller
    const wideFit = computeFigureFitFractions(16 / 9);
    expect(wideFit.fitWidthFrac).toBeCloseTo(0.94, 4);
    expect(wideFit.fitHeightFrac).toBeCloseTo(0.94 * ((16 / 10) / (16 / 9)), 4);

    // Content taller than 16:10 stage -> height fills 0.94, width is proportionally smaller
    const tallFit = computeFigureFitFractions(0.75);
    expect(tallFit.fitHeightFrac).toBeCloseTo(0.94, 4);
    expect(tallFit.fitWidthFrac).toBeCloseTo(0.94 * (0.75 / (16 / 10)), 4);
  });

  it("resolves normalized figure pan invariantly across stage resizes", () => {
    const contentAspect = 1.6;
    const stageA = computeFixedAspectStageSize(800, 600); // 800 x 500
    const stageB = computeFixedAspectStageSize(1200, 600); // 960 x 600

    // Saved normalized pan overrides stale pixel panX/panY
    const savedView = {
      zoomFactor: 2,
      panX: 999,
      panY: 999,
      panXNorm: -0.25,
      panYNorm: -0.1,
      contentAspect,
    };
    const resA = resolveNormalizedFigurePan(
      savedView,
      stageA.width,
      stageA.height,
      contentAspect,
    );
    const resB = resolveNormalizedFigurePan(
      savedView,
      stageB.width,
      stageB.height,
      contentAspect,
    );
    expect(resA.panX).toBeCloseTo(-0.25 * 800, 4);
    expect(resA.panY).toBeCloseTo(-0.1 * 500, 4);
    expect(resB.panX).toBeCloseTo(-0.25 * 960, 4);
    expect(resB.panY).toBeCloseTo(-0.1 * 600, 4);
    expect(resA.panX / stageA.width).toBeCloseTo(resB.panX / stageB.width, 6);
    expect(resA.panY / stageA.height).toBeCloseTo(resB.panY / stageB.height, 6);

    // Untouched view centers fitted content
    const untouched = resolveNormalizedFigurePan(
      { zoomFactor: 1, panX: 0, panY: 0 },
      stageA.width,
      stageA.height,
      contentAspect,
    );
    expect(untouched.panXNorm).toBeCloseTo((1 - 0.94) / 2, 4);
    expect(untouched.panYNorm).toBeCloseTo((1 - 0.94) / 2, 4);
  });

  it("checks normalized point visibility and picks the first visible figure in tab order", () => {
    const contentAspect = 1.6;
    // Zoomed 2x showing roughly [0.0, 0.53] x [0.0, 0.53]
    const topLeftZoom = {
      zoomFactor: 2,
      panX: 0,
      panY: 0,
      panXNorm: 0,
      panYNorm: 0,
      contentAspect,
    };
    // Zoomed 2x showing roughly [0.47, 1.0] x [0.47, 1.0]
    const bottomRightZoom = {
      zoomFactor: 2,
      panX: 0,
      panY: 0,
      panXNorm: 1 - 0.94 * 2,
      panYNorm: 1 - 0.94 * 2,
      contentAspect,
    };

    expect(
      isNormalizedPointVisibleInFigure(0.2, 0.2, topLeftZoom, contentAspect),
    ).toBe(true);
    expect(
      isNormalizedPointVisibleInFigure(0.85, 0.85, topLeftZoom, contentAspect),
    ).toBe(false);
    expect(
      isNormalizedPointVisibleInFigure(0.85, 0.85, bottomRightZoom, contentAspect),
    ).toBe(true);
    expect(
      isNormalizedPointVisibleInFigure(Number.NaN, 0.5, topLeftZoom, contentAspect),
    ).toBe(false);

    const fig1: MetrologyFigure = {
      id: "fig-1",
      title: "图1",
      sourceKind: "pdf",
      view: topLeftZoom,
      points: [{ id: "p1", name: "P1", x: 0.2, y: 0.2 }],
      lines: [],
      locked: false,
    };
    const fig2: MetrologyFigure = {
      id: "fig-2",
      title: "图2",
      sourceKind: "pdf",
      view: bottomRightZoom,
      points: [{ id: "p2", name: "P2", x: 0.85, y: 0.85 }],
      lines: [],
      locked: false,
    };

    // Visible in both fig1 and fig2 (e.g. center 0.5, 0.5) -> picks fig1
    expect(
      findFirstVisibleFigureForCoords(
        [fig1, fig2],
        () => [{ x: 0.5, y: 0.5 }],
        contentAspect,
      )?.id,
    ).toBe("fig-1");

    // Visible only in fig2 -> picks fig2
    expect(
      findFirstVisibleFigureForCoords(
        [fig1, fig2],
        () => [{ x: 0.85, y: 0.85 }],
        contentAspect,
      )?.id,
    ).toBe("fig-2");

    // Visible in neither -> returns null
    expect(
      findFirstVisibleFigureForCoords(
        [fig1, fig2],
        () => [{ x: 0.9, y: 0.1 }],
        contentAspect,
      ),
    ).toBeNull();
  });

  it("preserves exact visible content frame across arbitrary stage sizes and content aspects", () => {
    const contentCases = [
      { label: "landscape PDF", width: 2000, height: 1414 },
      { label: "portrait PDF", width: 1200, height: 1697 },
      { label: "square photo", width: 1000, height: 1000 },
      { label: "ultrawide photo", width: 1920, height: 640 },
    ];
    const stageSizes = [
      { width: 400, height: 250 },
      { width: 800, height: 500 },
      { width: 1440, height: 900 },
      { width: 633.6, height: 396 },
    ];

    for (const content of contentCases) {
      const refStage = stageSizes[1];
      const refBaseScale =
        Math.min(
          refStage.width / content.width,
          refStage.height / content.height,
        ) * 0.94;
      const initialView = { zoomFactor: 2.35, panX: -410, panY: -220 };
      const frame = computeContentFrameFromView({
        view: initialView,
        contentSize: content,
        stageSize: refStage,
        baseScale: refBaseScale,
      });
      expect(isValidMetrologyFigureFrame(frame)).toBe(true);

      const samplePt = { x: 0.37, y: 0.64 };
      const refEff = refBaseScale * initialView.zoomFactor;
      const refNormX =
        (initialView.panX + samplePt.x * content.width * refEff) /
        refStage.width;
      const refNormY =
        (initialView.panY + samplePt.y * content.height * refEff) /
        refStage.height;

      for (const stage of stageSizes) {
        const baseScale =
          Math.min(stage.width / content.width, stage.height / content.height) *
          0.94;
        const resolved = computeViewFromContentFrame({
          frame: frame!,
          contentSize: content,
          stageSize: stage,
          baseScale,
        });
        expect(resolved).not.toBeNull();
        const eff = baseScale * resolved!.zoomFactor;
        const stageNormX =
          (resolved!.panX + samplePt.x * content.width * eff) / stage.width;
        const stageNormY =
          (resolved!.panY + samplePt.y * content.height * eff) / stage.height;

        expect(stageNormX).toBeCloseTo(refNormX, 9);
        expect(stageNormY).toBeCloseTo(refNormY, 9);
      }
    }
  });

  it("never clips the recorded frame when content aspect shifts slightly and checks frame visibility", () => {
    const frame = { x0: 0.2, y0: 0.25, x1: 0.7, y1: 0.75 };
    const stage = { width: 800, height: 500 };
    const shiftedContent = { width: 1400, height: 1200 };
    const baseScale =
      Math.min(
        stage.width / shiftedContent.width,
        stage.height / shiftedContent.height,
      ) * 0.94;

    const resolved = computeViewFromContentFrame({
      frame,
      contentSize: shiftedContent,
      stageSize: stage,
      baseScale,
    });
    expect(resolved).not.toBeNull();
    const eff = baseScale * resolved!.zoomFactor;
    const leftPx = resolved!.panX + frame.x0 * shiftedContent.width * eff;
    const rightPx = resolved!.panX + frame.x1 * shiftedContent.width * eff;
    const topPx = resolved!.panY + frame.y0 * shiftedContent.height * eff;
    const bottomPx = resolved!.panY + frame.y1 * shiftedContent.height * eff;

    expect(leftPx).toBeGreaterThanOrEqual(-1e-9);
    expect(rightPx).toBeLessThanOrEqual(stage.width + 1e-9);
    expect(topPx).toBeGreaterThanOrEqual(-1e-9);
    expect(bottomPx).toBeLessThanOrEqual(stage.height + 1e-9);

    const viewWithFrame = {
      zoomFactor: resolved!.zoomFactor,
      panX: resolved!.panX,
      panY: resolved!.panY,
      frame,
    };
    expect(isNormalizedPointVisibleInFigure(0.2, 0.25, viewWithFrame, 1)).toBe(true);
    expect(isNormalizedPointVisibleInFigure(0.7, 0.75, viewWithFrame, 1)).toBe(true);
    expect(isNormalizedPointVisibleInFigure(0.19, 0.5, viewWithFrame, 1)).toBe(false);
    expect(isNormalizedPointVisibleInFigure(0.5, 0.76, viewWithFrame, 1)).toBe(false);

    const defaultFrame = computeDefaultFitFrame(16 / 10);
    expect(defaultFrame.x0).toBeLessThan(0);
    expect(defaultFrame.x1).toBeGreaterThan(1);
    expect(defaultFrame.y0).toBeLessThan(0);
    expect(defaultFrame.y1).toBeGreaterThan(1);
  });

  it("builds non-self-intersecting plane polygons from 3+ points and recomputes on move (#322)", () => {
    // Rejects <3 points or collinear points
    expect(buildPlanePolygonFromPoints([{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }])).toBeNull();
    expect(
      buildPlanePolygonFromPoints([
        { x: 0.1, y: 0.1 },
        { x: 0.3, y: 0.3 },
        { x: 0.5, y: 0.5 },
      ]),
    ).toBeNull();

    // Bowtie order gets sorted into simple quad
    const bowtie = [
      { x: 0.2, y: 0.2 },
      { x: 0.6, y: 0.6 },
      { x: 0.6, y: 0.2 },
      { x: 0.2, y: 0.6 },
    ];
    const quad = buildPlanePolygonFromPoints(bowtie, 1, true);
    expect(quad).toHaveLength(4);
    const centroid = getPlaneCentroid(quad!);
    expect(centroid.x).toBeCloseTo(0.4, 4);
    expect(centroid.y).toBeCloseTo(0.4, 4);

    // Recomputes plane vertices when a source point moves
    const fig: MetrologyFigure = {
      id: "fig-p",
      title: "Plane Fig",
      sourceKind: "image",
      view: { zoomFactor: 1, panX: 0, panY: 0 },
      points: [
        { id: "p1", name: "P1", x: 0.1, y: 0.1 },
        { id: "p2", name: "P2", x: 0.5, y: 0.1 },
        { id: "p3", name: "P3", x: 0.5, y: 0.5 },
      ],
      lines: [],
      planes: [
        {
          id: "pl1",
          name: "PL1",
          vertices: [
            { x: 0.1, y: 0.1 },
            { x: 0.5, y: 0.1 },
            { x: 0.5, y: 0.5 },
          ],
          sourcePointIds: ["p1", "p2", "p3"],
        },
      ],
      locked: false,
    };

    const translated = translateFigureSelection(
      fig,
      new Set(["point:p3"]),
      0.1,
      0.1,
      1,
    );
    expect(translated.planes?.[0].vertices).toContainEqual({ x: 0.6, y: 0.6 });
  });

  it("places MTD overlay pill labels without overlap across dense clusters and mixed types (#380)", () => {
    const rectsOverlap = (
      a: { x: number; y: number; width: number; height: number },
      b: { x: number; y: number; width: number; height: number },
      minGap = 3,
    ) =>
      a.x < b.x + b.width + minGap - 1e-6 &&
      a.x + a.width + minGap - 1e-6 > b.x &&
      a.y < b.y + b.height + minGap - 1e-6 &&
      a.y + a.height + minGap - 1e-6 > b.y;

    const p1Size = estimateMetrologyLabelSize("P1");
    expect(p1Size.height).toBe(18);
    expect(estimateMetrologyLabelSize("P1", true).width).toBeGreaterThan(
      p1Size.width,
    );

    // 1. Single label stays at preferred offset with displaced: false
    const single = layoutMetrologyOverlayLabels([
      {
        key: "point:p1",
        anchorX: 200,
        anchorY: 150,
        preferredDx: 8,
        preferredDy: -8,
        width: p1Size.width,
        height: p1Size.height,
        priority: 0,
      },
    ]);
    expect(single["point:p1"]).toEqual({
      x: 208,
      y: 142,
      width: p1Size.width,
      height: p1Size.height,
      displaced: false,
    });

    // 2. Two points at identical coordinates do not overlap
    const identical = layoutMetrologyOverlayLabels(
      [
        {
          key: "point:a",
          anchorX: 100,
          anchorY: 100,
          preferredDx: 8,
          preferredDy: -8,
          width: 36,
          height: 18,
          priority: 0,
        },
        {
          key: "point:b",
          anchorX: 100,
          anchorY: 100,
          preferredDx: 8,
          preferredDy: -8,
          width: 36,
          height: 18,
          priority: 0,
        },
      ],
      [
        { x: 100, y: 100 },
        { x: 100, y: 100 },
      ],
    );
    expect(rectsOverlap(identical["point:a"], identical["point:b"], 3)).toBe(false);

    // 3. Dense cluster of 6 closely spaced points (8px apart)
    const clusterItems = Array.from({ length: 6 }, (_, i) => ({
      key: `point:p${i}`,
      anchorX: 200 + i * 8,
      anchorY: 200,
      preferredDx: 8,
      preferredDy: -8,
      width: 34,
      height: 18,
      priority: 0,
    }));
    const clusterAnchors = clusterItems.map((it) => ({
      x: it.anchorX,
      y: it.anchorY,
    }));
    const clusterLayout = layoutMetrologyOverlayLabels(
      clusterItems,
      clusterAnchors,
    );
    const placedCluster = clusterItems.map((it) => clusterLayout[it.key]);
    for (let i = 0; i < placedCluster.length; i++) {
      // Stays within reasonable radius of anchor
      const dist = Math.hypot(
        placedCluster[i].x - clusterItems[i].anchorX,
        placedCluster[i].y - clusterItems[i].anchorY,
      );
      expect(dist).toBeLessThan(120);
      for (let j = i + 1; j < placedCluster.length; j++) {
        expect(rectsOverlap(placedCluster[i], placedCluster[j], 3)).toBe(false);
      }
    }

    // 4. Mixed element types sharing a center do not overlap
    const mixed = layoutMetrologyOverlayLabels(
      [
        {
          key: "point:p1",
          anchorX: 300,
          anchorY: 300,
          preferredDx: 8,
          preferredDy: -8,
          width: 36,
          height: 18,
          priority: 0,
        },
        {
          key: "circle:c1",
          anchorX: 300,
          anchorY: 300,
          preferredDx: 6,
          preferredDy: 6,
          width: 36,
          height: 18,
          priority: 1,
        },
        {
          key: "line:l1",
          anchorX: 300,
          anchorY: 300,
          preferredDx: -18,
          preferredDy: -21,
          width: 36,
          height: 18,
          priority: 2,
        },
        {
          key: "plane:pl1",
          anchorX: 300,
          anchorY: 300,
          preferredDx: -20,
          preferredDy: -9,
          width: 40,
          height: 18,
          priority: 3,
        },
      ],
      [{ x: 300, y: 300 }],
    );
    const mixedVals = Object.values(mixed);
    for (let i = 0; i < mixedVals.length; i++) {
      for (let j = i + 1; j < mixedVals.length; j++) {
        expect(rectsOverlap(mixedVals[i], mixedVals[j], 3)).toBe(false);
      }
    }

    // 5. Avoids sitting on top of another point's dot
    const dotAvoid = layoutMetrologyOverlayLabels(
      [
        {
          key: "point:p1",
          anchorX: 100,
          anchorY: 100,
          preferredDx: 8,
          preferredDy: -8,
          width: 36,
          height: 18,
          priority: 0,
        },
      ],
      [
        { x: 100, y: 100 },
        { x: 120, y: 100 }, // right inside preferred box [108..144, 92..110]
      ],
    );
    const p1Box = dotAvoid["point:p1"];
    const otherDotBox = { x: 114, y: 94, width: 12, height: 12 };
    expect(rectsOverlap(p1Box, otherDotBox, 0)).toBe(false);

    // 6. Panning all anchors by (dx, dy) shifts all placed labels identically
    const dx = 47;
    const dy = -23;
    const panned = layoutMetrologyOverlayLabels(
      clusterItems.map((it) => ({
        ...it,
        anchorX: it.anchorX + dx,
        anchorY: it.anchorY + dy,
      })),
      clusterAnchors.map((a) => ({ x: a.x + dx, y: a.y + dy })),
    );
    for (const it of clusterItems) {
      expect(panned[it.key].x).toBeCloseTo(clusterLayout[it.key].x + dx, 6);
      expect(panned[it.key].y).toBeCloseTo(clusterLayout[it.key].y + dy, 6);
    }
  });
});
