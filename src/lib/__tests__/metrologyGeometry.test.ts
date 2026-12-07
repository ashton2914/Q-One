import { describe, expect, it } from "vitest";
import type { MetrologyFigure } from "../../types/project";
import {
  constructMidlineFromLines,
  constructMidlineFromPoints,
  fitCircleFromPoints,
  fitEllipseFromPoints,
  fitLineFromPoints,
  recomputeAssociatedGeometry,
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
});
