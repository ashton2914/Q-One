import { describe, expect, it } from "vitest";
import type { MarkerPosition, MetrologyFigure } from "../../types/project";
import {
  canScaleGroupBounds,
  computeDrawingGroupBounds,
  computeMetrologyGroupBounds,
  scaleDrawingMarkers,
  scaleMetrologyGroup,
  translateDrawingMarkers,
  translateMetrologyGroup,
  type DrawingTransformItem,
} from "../groupTransform";

function makeMarker(
  x: number,
  y: number,
  width: number,
  height: number,
): MarkerPosition {
  return { drawingId: "d1", page: 1, x, y, width, height };
}

function makeFigure(partial?: Partial<MetrologyFigure>): MetrologyFigure {
  return {
    id: "fig-1",
    title: "Figure 1",
    sourceKind: "pdf",
    drawingId: "d1",
    page: 1,
    view: { zoomFactor: 1, panX: 0, panY: 0 },
    points: [],
    lines: [],
    circles: [],
    ellipses: [],
    locked: false,
    ...partial,
  };
}

describe("groupTransform - Drawing", () => {
  it("computes combined bounding box for boxes and points", () => {
    const items: DrawingTransformItem[] = [
      { id: "dim-1", isPoint: false, marker: makeMarker(0.2, 0.3, 0.1, 0.05) },
      { id: "pt-1", isPoint: true, marker: makeMarker(0.5, 0.6, 0, 0) },
    ];
    const bounds = computeDrawingGroupBounds(items);
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeCloseTo(0.2);
    expect(bounds!.y).toBeCloseTo(0.3);
    expect(bounds!.width).toBeCloseTo(0.3);
    expect(bounds!.height).toBeCloseTo(0.3);
    expect(computeDrawingGroupBounds([])).toBeNull();
  });

  it("translates group markers and clamps at [0, 1] page bounds", () => {
    const items: DrawingTransformItem[] = [
      { id: "dim-1", isPoint: false, marker: makeMarker(0.1, 0.2, 0.1, 0.1) },
      { id: "dim-2", isPoint: false, marker: makeMarker(0.8, 0.7, 0.1, 0.1) },
    ];
    const moved = translateDrawingMarkers(items, 0.2, 0.3);
    // dim-2 can move at most dx=0.1, dy=0.2
    expect(moved[0].marker.x).toBeCloseTo(0.2);
    expect(moved[0].marker.y).toBeCloseTo(0.4);
    expect(moved[1].marker.x).toBeCloseTo(0.9);
    expect(moved[1].marker.y).toBeCloseTo(0.9);
  });

  it("scales group markers from SE corner relative to NW anchor", () => {
    const items: DrawingTransformItem[] = [
      { id: "dim-1", isPoint: false, marker: makeMarker(0.2, 0.2, 0.1, 0.1) },
      { id: "pt-1", isPoint: true, marker: makeMarker(0.4, 0.4, 0, 0) },
    ];
    const bounds = computeDrawingGroupBounds(items)!; // 0.2, 0.2, 0.2, 0.2
    // Drag SE corner from (0.4, 0.4) to (0.6, 0.8) => scaleX=2, scaleY=3
    const scaled = scaleDrawingMarkers(items, bounds, "se", { x: 0.6, y: 0.8 });
    expect(scaled[0].marker.x).toBeCloseTo(0.2);
    expect(scaled[0].marker.y).toBeCloseTo(0.2);
    expect(scaled[0].marker.width).toBeCloseTo(0.2);
    expect(scaled[0].marker.height).toBeCloseTo(0.3);
    expect(scaled[1].marker.x).toBeCloseTo(0.6);
    expect(scaled[1].marker.y).toBeCloseTo(0.8);
  });

  it("scales from NW corner relative to SE anchor and enforces minimum size", () => {
    const items: DrawingTransformItem[] = [
      { id: "dim-1", isPoint: false, marker: makeMarker(0.4, 0.4, 0.2, 0.2) },
    ];
    const bounds = computeDrawingGroupBounds(items)!; // 0.4, 0.4, 0.2, 0.2; SE anchor = (0.6, 0.6)
    // Drag NW corner past SE anchor to (0.8, 0.8) -> clamped to minSpan=0.02
    const scaled = scaleDrawingMarkers(
      items,
      bounds,
      "nw",
      { x: 0.8, y: 0.8 },
      { minSpan: 0.02, minBoxSize: 0.02 },
    );
    expect(scaled[0].marker.x).toBeCloseTo(0.58);
    expect(scaled[0].marker.y).toBeCloseTo(0.58);
    expect(scaled[0].marker.width).toBeCloseTo(0.02);
    expect(scaled[0].marker.height).toBeCloseTo(0.02);
  });
});

describe("groupTransform - MTD Figure", () => {
  it("computes bounding box for points, lines, circles, and ellipses", () => {
    const fig = makeFigure({
      points: [{ id: "p1", name: "P1", x: 0.2, y: 0.2 }],
      lines: [{ id: "l1", name: "L1", x1: 0.3, y1: 0.3, x2: 0.6, y2: 0.5 }],
      circles: [{ id: "c1", name: "C1", cx: 0.7, cy: 0.7, rx: 0.1, ry: 0.1 }],
    });
    const keys = new Set(["point:p1", "line:l1", "circle:c1"]);
    const bounds = computeMetrologyGroupBounds(fig, keys)!;
    expect(bounds.x).toBeCloseTo(0.2);
    expect(bounds.y).toBeCloseTo(0.2);
    expect(bounds.width).toBeCloseTo(0.6); // 0.8 - 0.2
    expect(bounds.height).toBeCloseTo(0.6); // 0.8 - 0.2
  });

  it("translates and scales MTD elements and recomputes derived lines", () => {
    const fig = makeFigure({
      points: [
        { id: "p1", name: "P1", x: 0.2, y: 0.2 },
        { id: "p2", name: "P2", x: 0.4, y: 0.4 },
      ],
      lines: [
        {
          id: "l1",
          name: "L1",
          x1: 0.2,
          y1: 0.2,
          x2: 0.4,
          y2: 0.4,
          constructionKind: "fit_line",
          sourcePointIds: ["p1", "p2"],
        },
        {
          id: "l2",
          name: "L2",
          x1: 0.25,
          y1: 0.25,
          x2: 0.35,
          y2: 0.35,
          constructionKind: "segment",
        },
      ],
      circles: [{ id: "c1", name: "C1", cx: 0.3, cy: 0.3, rx: 0.05, ry: 0.05 }],
    });
    const keys = new Set(["line:l1", "line:l2", "circle:c1"]);
    const moved = translateMetrologyGroup(fig, keys, 0.1, 0.1);
    expect(moved.points[0].x).toBeCloseTo(0.3);
    expect(moved.points[1].x).toBeCloseTo(0.5);
    expect(moved.lines[0].x1).toBeCloseTo(0.3);
    expect(moved.lines[1].x1).toBeCloseTo(0.35);
    expect(moved.circles![0].cx).toBeCloseTo(0.4);

    const bounds = computeMetrologyGroupBounds(fig, keys)!; // 0.2..0.4, 0.2..0.4
    // Scale SE from (0.4, 0.4) to (0.6, 0.6) => 2x around (0.2, 0.2)
    const scaled = scaleMetrologyGroup(fig, keys, bounds, "se", {
      x: 0.6,
      y: 0.6,
    });
    expect(scaled.points[0].x).toBeCloseTo(0.2);
    expect(scaled.points[1].x).toBeCloseTo(0.6);
    expect(scaled.lines[0].x2).toBeCloseTo(0.6);
    expect(scaled.lines[1].x2).toBeCloseTo(0.5);
    expect(scaled.circles![0].cx).toBeCloseTo(0.4);
    expect(scaled.circles![0].rx).toBeCloseTo(0.1);
  });

  it("reports whether group bounds can be scaled (false for zero-area point selections)", () => {
    expect(
      canScaleGroupBounds({ x: 0.4, y: 0.6, width: 0, height: 0 }),
    ).toBe(false);
    expect(
      canScaleGroupBounds({ x: 0.4, y: 0.6, width: 0.05, height: 0 }),
    ).toBe(true);
    expect(
      canScaleGroupBounds({ x: 0.4, y: 0.6, width: 0, height: 0.05 }),
    ).toBe(true);
    expect(
      canScaleGroupBounds({ x: 0.4, y: 0.6, width: 0.1, height: 0.1 }),
    ).toBe(true);
  });
});
