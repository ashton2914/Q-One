import { describe, expect, it } from "vitest";
import {
  areGridWindowsEqual,
  buildMeasurementColOffsets,
  computeCellScrollPosition,
  computeMeasurementGridWindow,
} from "../measurementGridWindow";

describe("buildMeasurementColOffsets", () => {
  it("computes prefix sums starting at 0", () => {
    expect(buildMeasurementColOffsets([])).toEqual([0]);
    expect(buildMeasurementColOffsets([120, 80, 100])).toEqual([
      0, 120, 200, 300,
    ]);
  });
});

describe("computeMeasurementGridWindow", () => {
  it("handles empty grid", () => {
    const win = computeMeasurementGridWindow({
      rowCount: 0,
      rowHeight: 28,
      headerHeight: 66,
      scrollTop: 0,
      viewportHeight: 400,
      colOffsets: [0],
      stickyLeftWidth: 172,
      scrollLeft: 0,
      viewportWidth: 800,
    });
    expect(win).toEqual({
      startRow: 0,
      endRow: 0,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
      startCol: 0,
      endCol: 0,
      leftSpacerWidth: 0,
      rightSpacerWidth: 0,
      totalMeasWidth: 0,
    });
  });

  it("slices rows and columns with overscan and computes accurate spacers", () => {
    const widths = Array.from({ length: 100 }, () => 100);
    const colOffsets = buildMeasurementColOffsets(widths);
    const win = computeMeasurementGridWindow({
      rowCount: 500,
      rowHeight: 28,
      headerHeight: 66,
      scrollTop: 2800, // row 100
      viewportHeight: 346, // 280px body viewport = 10 rows (100..109)
      overscanRows: 5,
      colOffsets,
      stickyLeftWidth: 200,
      scrollLeft: 1000, // meas col 10
      viewportWidth: 700, // 500px meas viewport = 5 cols (10..14)
      overscanCols: 3,
    });

    expect(win.startRow).toBe(95);
    expect(win.endRow).toBe(115);
    expect(win.topSpacerHeight).toBe(95 * 28);
    expect(win.bottomSpacerHeight).toBe((500 - 115) * 28);

    expect(win.startCol).toBe(7);
    expect(win.endCol).toBe(18);
    expect(win.leftSpacerWidth).toBe(700);
    expect(win.rightSpacerWidth).toBe(8200);
    expect(win.totalMeasWidth).toBe(10000);
  });

  it("clamps at start and end boundaries", () => {
    const colOffsets = buildMeasurementColOffsets([120, 120, 120]);
    const win = computeMeasurementGridWindow({
      rowCount: 5,
      rowHeight: 28,
      headerHeight: 66,
      scrollTop: 0,
      viewportHeight: 600,
      overscanRows: 6,
      colOffsets,
      stickyLeftWidth: 172,
      scrollLeft: 0,
      viewportWidth: 800,
      overscanCols: 4,
    });
    expect(win.startRow).toBe(0);
    expect(win.endRow).toBe(5);
    expect(win.topSpacerHeight).toBe(0);
    expect(win.bottomSpacerHeight).toBe(0);
    expect(win.startCol).toBe(0);
    expect(win.endCol).toBe(3);
    expect(win.leftSpacerWidth).toBe(0);
    expect(win.rightSpacerWidth).toBe(0);
  });

  it("provides bounded initial window when viewport dimensions are 0", () => {
    const colOffsets = buildMeasurementColOffsets(
      Array.from({ length: 60 }, () => 124),
    );
    const win = computeMeasurementGridWindow({
      rowCount: 200,
      rowHeight: 28,
      headerHeight: 66,
      scrollTop: 0,
      viewportHeight: 0,
      colOffsets,
      stickyLeftWidth: 172,
      scrollLeft: 0,
      viewportWidth: 0,
    });
    expect(win.startRow).toBe(0);
    expect(win.endRow).toBe(40);
    expect(win.startCol).toBe(0);
    expect(win.endCol).toBe(16);
  });

  it("compares windows by value", () => {
    const colOffsets = buildMeasurementColOffsets([100, 100, 100]);
    const a = computeMeasurementGridWindow({
      rowCount: 20,
      rowHeight: 28,
      headerHeight: 66,
      scrollTop: 0,
      viewportHeight: 400,
      colOffsets,
      stickyLeftWidth: 172,
      scrollLeft: 0,
      viewportWidth: 600,
    });
    const b = { ...a };
    expect(areGridWindowsEqual(a, b)).toBe(true);
    expect(areGridWindowsEqual(a, { ...b, startRow: 1 })).toBe(false);
  });

  it("clamps stale scrollTop and scrollLeft when grid shrinks (e.g., switching to a narrower tab)", () => {
    const colOffsets = buildMeasurementColOffsets(
      Array.from({ length: 10 }, () => 100),
    );
    const win = computeMeasurementGridWindow({
      rowCount: 8,
      rowHeight: 28,
      headerHeight: 66,
      scrollTop: 4000,
      viewportHeight: 400,
      overscanRows: 2,
      colOffsets,
      stickyLeftWidth: 200,
      scrollLeft: 6000,
      viewportWidth: 800,
      overscanCols: 2,
    });
    expect(win.startRow).toBe(0);
    expect(win.endRow).toBe(8);
    expect(win.startCol).toBe(2);
    expect(win.endCol).toBe(10);
    expect(win.leftSpacerWidth).toBe(200);
    expect(win.rightSpacerWidth).toBe(0);
  });

  it("accounts for top summaryHeight when computing visible body rows", () => {
    const colOffsets = buildMeasurementColOffsets([120, 120]);
    const summaryHeight = 280; // 10 summary rows * 28px
    const atTop = computeMeasurementGridWindow({
      rowCount: 100,
      rowHeight: 28,
      headerHeight: 60,
      summaryHeight,
      scrollTop: 0,
      viewportHeight: 396, // 336px body = 56px of data rows below 280px summary
      overscanRows: 0,
      colOffsets,
      stickyLeftWidth: 200,
      scrollLeft: 0,
      viewportWidth: 600,
    });
    expect(atTop.startRow).toBe(0);
    expect(atTop.endRow).toBe(2);

    const midSummary = computeMeasurementGridWindow({
      rowCount: 100,
      rowHeight: 28,
      headerHeight: 60,
      summaryHeight,
      scrollTop: 140, // halfway through summary
      viewportHeight: 396,
      overscanRows: 0,
      colOffsets,
      stickyLeftWidth: 200,
      scrollLeft: 0,
      viewportWidth: 600,
    });
    expect(midSummary.startRow).toBe(0);
    expect(midSummary.endRow).toBe(7);

    const deepBody = computeMeasurementGridWindow({
      rowCount: 100,
      rowHeight: 28,
      headerHeight: 60,
      summaryHeight,
      scrollTop: 280 + 10 * 28, // scrolled past summary + 10 rows
      viewportHeight: 396, // 12 rows tall
      overscanRows: 0,
      colOffsets,
      stickyLeftWidth: 200,
      scrollLeft: 0,
      viewportWidth: 600,
    });
    expect(deepBody.startRow).toBe(10);
    expect(deepBody.endRow).toBe(22);
  });
});

describe("computeCellScrollPosition", () => {
  const colOffsets = buildMeasurementColOffsets([100, 100, 100, 100, 100]);

  it("scrolls minimally down and right when target cell is past viewport", () => {
    const pos = computeCellScrollPosition({
      row: 15,
      col: 5, // meas col 3 (offset 300..400)
      attrCount: 2,
      rowHeight: 28,
      headerHeight: 60,
      colOffsets,
      stickyLeftWidth: 200,
      scrollTop: 0,
      viewportHeight: 340, // 280px body = 10 rows
      scrollLeft: 0,
      viewportWidth: 450, // 250px meas viewport
    });
    expect(pos.nextScrollTop).toBe(16 * 28 - 280);
    expect(pos.nextScrollLeft).toBe(400 - 250);
  });

  it("scrolls minimally up and left when target cell is before viewport", () => {
    const pos = computeCellScrollPosition({
      row: 2,
      col: 3, // meas col 1 (offset 100..200)
      attrCount: 2,
      rowHeight: 28,
      headerHeight: 60,
      colOffsets,
      stickyLeftWidth: 200,
      scrollTop: 280,
      viewportHeight: 340,
      scrollLeft: 250,
      viewportWidth: 450,
    });
    expect(pos.nextScrollTop).toBe(2 * 28);
    expect(pos.nextScrollLeft).toBe(100);
  });

  it("keeps scrollLeft unchanged when targeting a sticky attribute column", () => {
    const pos = computeCellScrollPosition({
      row: 0,
      col: 0,
      attrCount: 2,
      rowHeight: 28,
      headerHeight: 60,
      colOffsets,
      stickyLeftWidth: 200,
      scrollTop: 0,
      viewportHeight: 340,
      scrollLeft: 300,
      viewportWidth: 450,
    });
    expect(pos.nextScrollLeft).toBe(300);
    expect(pos.nextScrollTop).toBe(0);
  });

  it("clears pinned summary rows when scrolling up to early data rows", () => {
    const pos = computeCellScrollPosition({
      row: 1,
      col: 2,
      attrCount: 2,
      rowHeight: 28,
      headerHeight: 60,
      summaryHeight: 112, // 4 summary rows
      pinnedSummaryHeight: 56, // 2 pinned rows
      colOffsets,
      stickyLeftWidth: 200,
      scrollTop: 500,
      viewportHeight: 340,
      scrollLeft: 0,
      viewportWidth: 450,
    });
    // row 1 starts at 112 + 28 = 140; to stay below 56px pinned rows, scrollTop = 140 - 56 = 84
    expect(pos.nextScrollTop).toBe(84);
  });
});
