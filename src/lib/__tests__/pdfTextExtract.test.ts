import { describe, expect, it } from "vitest";
import { parseAnnotationFromRegionText } from "../annotationRecognize";
import {
  computeNormalizedTextItemBounds,
  extractLinesFromPageItems,
} from "../pdfTextGeometry";

describe("pdfTextGeometry", () => {
  it("computes normalized bounds and angle for horizontal and rotated text items", () => {
    const horiz = computeNormalizedTextItemBounds({
      str: "12.50",
      tx: [12, 0, 0, -12, 100, 200],
      rawWidth: 40,
      rawHeight: 12,
      viewportWidth: 1000,
      viewportHeight: 800,
    });
    expect(horiz.angle).toBeCloseTo(0, 3);
    expect(horiz.x).toBeCloseTo(0.1, 4);
    expect(horiz.y).toBeCloseTo((200 - 12 * 0.8) / 800, 4);
    expect(horiz.width).toBeCloseTo(0.04, 4);
    expect(horiz.height).toBeCloseTo((12 * 0.85) / 800, 4);

    // 90° CCW bottom-to-top: baseline goes up (ux=0, uy=-1), ascent goes left (wx=-1, wy=0)
    const ccw = computeNormalizedTextItemBounds({
      str: "25.00",
      tx: [0, -12, -12, 0, 100, 200],
      rawWidth: 40,
      rawHeight: 12,
      viewportWidth: 1000,
      viewportHeight: 800,
    });
    expect(ccw.angle).toBeCloseTo(-90, 3);
    expect(ccw.x).toBeCloseTo((100 - 12 * 0.8) / 1000, 4);
    expect(ccw.width).toBeCloseTo((12 * 0.85) / 1000, 4);
    expect(ccw.y).toBeCloseTo((200 - 40) / 800, 4);
    expect(ccw.height).toBeCloseTo(40 / 800, 4);

    // 90° CW top-to-bottom: baseline goes down (ux=0, uy=1), ascent goes right (wx=1, wy=0)
    const cw = computeNormalizedTextItemBounds({
      str: "15.00",
      tx: [0, 12, 12, 0, 100, 200],
      rawWidth: 40,
      rawHeight: 12,
      viewportWidth: 1000,
      viewportHeight: 800,
    });
    expect(cw.angle).toBeCloseTo(90, 3);
    expect(cw.x).toBeCloseTo((100 - 12 * 0.05) / 1000, 4);
    expect(cw.width).toBeCloseTo((12 * 0.85) / 1000, 4);
    expect(cw.y).toBeCloseTo(200 / 800, 4);
    expect(cw.height).toBeCloseTo(40 / 800, 4);
  });

  it("extracts vertical 90° CCW dimension with vector ± gap in reading order", () => {
    const items = [
      computeNormalizedTextItemBounds({
        str: "25.00",
        tx: [0, -12, -12, 0, 100, 300],
        rawWidth: 32,
        rawHeight: 12,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
      computeNormalizedTextItemBounds({
        str: "0.10",
        tx: [0, -12, -12, 0, 100, 248],
        rawWidth: 26,
        rawHeight: 12,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
      // Adjacent unrelated text outside marker box
      computeNormalizedTextItemBounds({
        str: "99.99",
        tx: [0, -12, -12, 0, 130, 300],
        rawWidth: 32,
        rawHeight: 12,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
    ];

    const lines = extractLinesFromPageItems(items, {
      drawingId: "d1",
      page: 1,
      x: 0.085,
      y: 0.215,
      width: 0.025,
      height: 0.095,
    });
    expect(lines).toEqual(["25.00 ± 0.10"]);
    expect(parseAnnotationFromRegionText("linear", lines)).toMatchObject({
      nominal: "25.00",
      upperTol: "0.10",
      lowerTol: "0.10",
    });
  });

  it("extracts vertical 90° CCW stacked asymmetric tolerances and vertical 90° CW symmetric tolerances", () => {
    const ccwStacked = [
      computeNormalizedTextItemBounds({
        str: "25.00",
        tx: [0, -14, -14, 0, 100, 300],
        rawWidth: 36,
        rawHeight: 14,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
      computeNormalizedTextItemBounds({
        str: "+0.10",
        tx: [0, -9, -9, 0, 92, 255],
        rawWidth: 24,
        rawHeight: 9,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
      computeNormalizedTextItemBounds({
        str: "-0.05",
        tx: [0, -9, -9, 0, 104, 255],
        rawWidth: 24,
        rawHeight: 9,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
    ];
    const ccwLines = extractLinesFromPageItems(ccwStacked, {
      drawingId: "d1",
      page: 1,
      x: 0.08,
      y: 0.22,
      width: 0.035,
      height: 0.09,
    });
    expect(parseAnnotationFromRegionText("linear", ccwLines)).toMatchObject({
      nominal: "25.00",
      upperTol: "0.10",
      lowerTol: "0.05",
    });

    const cwItems = [
      computeNormalizedTextItemBounds({
        str: "15.00",
        tx: [0, 12, 12, 0, 200, 200],
        rawWidth: 32,
        rawHeight: 12,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
      computeNormalizedTextItemBounds({
        str: "±0.05",
        tx: [0, 12, 12, 0, 200, 236],
        rawWidth: 30,
        rawHeight: 12,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
    ];
    const cwLines = extractLinesFromPageItems(cwItems, {
      drawingId: "d1",
      page: 1,
      x: 0.195,
      y: 0.195,
      width: 0.02,
      height: 0.08,
    });
    expect(cwLines).toEqual(["15.00 ±0.05"]);
  });

  it("extracts mixed-orientation marker box (vertical dimension + horizontal balloon ID)", () => {
    const items = [
      computeNormalizedTextItemBounds({
        str: "25.00",
        tx: [0, -12, -12, 0, 100, 300],
        rawWidth: 32,
        rawHeight: 12,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
      computeNormalizedTextItemBounds({
        str: "0.10",
        tx: [0, -12, -12, 0, 100, 248],
        rawWidth: 26,
        rawHeight: 12,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
      computeNormalizedTextItemBounds({
        str: "502",
        tx: [10, 0, 0, -10, 88, 325],
        rawWidth: 18,
        rawHeight: 10,
        viewportWidth: 1000,
        viewportHeight: 1000,
      }),
    ];

    const lines = extractLinesFromPageItems(items, {
      drawingId: "d1",
      page: 1,
      x: 0.08,
      y: 0.215,
      width: 0.035,
      height: 0.12,
    });
    expect(parseAnnotationFromRegionText("linear", lines)).toMatchObject({
      nominal: "25.00",
      upperTol: "0.10",
      lowerTol: "0.10",
      name: "502",
    });
  });
});
