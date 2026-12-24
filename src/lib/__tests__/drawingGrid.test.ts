import { describe, expect, it } from "vitest";
import {
  addGridLine,
  copyPageGridToPage,
  createEvenPageGrid,
  detectPageGridFromTextItems,
  findGridCellRect,
  formatMarkerLocation,
  formatPageGridSummary,
  getEffectiveColLabels,
  getEffectiveRowLabels,
  getGridCells,
  moveGridLine,
  removeGridLine,
  renameGridLabel,
  resolveMarkerZone,
  resolvePointZone,
  rowIndexToLabel,
} from "../drawingGrid";
import type { MarkerPosition, PageGridConfig } from "../../types/project";

describe("drawingGrid", () => {
  it("converts row indices to engineering letters", () => {
    expect(rowIndexToLabel(0)).toBe("A");
    expect(rowIndexToLabel(3)).toBe("D");
    expect(rowIndexToLabel(25)).toBe("Z");
    expect(rowIndexToLabel(26)).toBe("AA");
  });

  it("creates an evenly divided grid with sorted interior dividers", () => {
    const grid = createEvenPageGrid(1, 4, 4);
    expect(grid.page).toBe(1);
    expect(grid.xLines).toEqual([0.25, 0.5, 0.75]);
    expect(grid.yLines).toEqual([0.25, 0.5, 0.75]);
    const cells = getGridCells(grid);
    expect(cells).toHaveLength(16);
    expect(cells[0].zone).toBe("A1");
    expect(cells[3].zone).toBe("A4");
    expect(cells[12].zone).toBe("D1");
    expect(cells[15].zone).toBe("D4");
  });

  it("supports bottom-to-top rows and right-to-left columns", () => {
    const grid = createEvenPageGrid(1, 2, 2, {
      rowDirection: "bottom_to_top",
      colDirection: "right_to_left",
    });
    expect(resolvePointZone(grid, 0.1, 0.1)).toBe("B2");
    expect(resolvePointZone(grid, 0.9, 0.9)).toBe("A1");
  });

  it("supports renaming row and column names and propagates to zones", () => {
    let grid = createEvenPageGrid(1, 2, 2);
    grid = renameGridLabel(grid, "row", 0, "R1");
    grid = renameGridLabel(grid, "col", 1, "C2");
    expect(getEffectiveRowLabels(grid)).toEqual(["R1", "B"]);
    expect(getEffectiveColLabels(grid)).toEqual(["1", "C2"]);
    expect(resolvePointZone(grid, 0.75, 0.25)).toBe("R1C2");

    const copied = copyPageGridToPage(grid, 2);
    expect(getEffectiveRowLabels(copied)).toEqual(["R1", "B"]);
    expect(getEffectiveColLabels(copied)).toEqual(["1", "C2"]);
  });

  it("adds, moves, removes lines and copies grid to another page", () => {
    let grid = addGridLine(null, 1, "x", 0.5);
    grid = addGridLine(grid, 1, "y", 0.4);
    expect(grid.xLines).toEqual([0.5]);
    expect(grid.yLines).toEqual([0.4]);

    const moved = moveGridLine(grid, "x", 0, 0.6);
    expect(moved.xLines).toEqual([0.6]);

    const copied = copyPageGridToPage(moved, 2);
    expect(copied.page).toBe(2);
    expect(copied.xLines).toEqual([0.6]);
    expect(copied.yLines).toEqual([0.4]);

    const afterRemoveX = removeGridLine(moved, "x", 0);
    expect(afterRemoveX).not.toBeNull();
    expect(afterRemoveX!.xLines).toEqual([]);
    const afterRemoveY = removeGridLine(afterRemoveX!, "y", 0);
    expect(afterRemoveY).toBeNull();
  });

  it("resolves marker zone and formats P1-A1 location", () => {
    const grids: PageGridConfig[] = [createEvenPageGrid(1, 2, 2)];
    const marker: MarkerPosition = {
      drawingId: "drw-1",
      page: 1,
      x: 0.6,
      y: 0.1,
      width: 0.08,
      height: 0.04,
    };
    expect(resolveMarkerZone(marker, grids)).toBe("A2");
    expect(formatMarkerLocation(marker, grids)).toBe("P1-A2");

    const page2Marker: MarkerPosition = { ...marker, page: 2 };
    expect(resolveMarkerZone(page2Marker, grids)).toBeNull();
    expect(formatMarkerLocation(page2Marker, grids)).toBe("P2");

    const cell = findGridCellRect(grids, 1, "a2");
    expect(cell).not.toBeNull();
    expect(cell!.x).toBeCloseTo(0.5);
    expect(cell!.y).toBeCloseTo(0);
    expect(cell!.width).toBeCloseTo(0.5);
    expect(cell!.height).toBeCloseTo(0.5);
  });

  it("auto-detects ASME border grid (8..1 and D..A) even with nearby revision table noise", () => {
    const items = [
      // Left edge D..A top-to-bottom (bottom_to_top)
      { text: "D", x: 0.015, y: 0.14, width: 0.01, height: 0.02 },
      { text: "C", x: 0.015, y: 0.38, width: 0.01, height: 0.02 },
      { text: "B", x: 0.015, y: 0.62, width: 0.01, height: 0.02 },
      { text: "A", x: 0.015, y: 0.86, width: 0.01, height: 0.02 },
      // Top edge 8..1 left-to-right (right_to_left)
      { text: "8", x: 0.08, y: 0.015, width: 0.01, height: 0.02 },
      { text: "7", x: 0.20, y: 0.015, width: 0.01, height: 0.02 },
      { text: "6", x: 0.32, y: 0.015, width: 0.01, height: 0.02 },
      { text: "5", x: 0.44, y: 0.015, width: 0.01, height: 0.02 },
      { text: "4", x: 0.56, y: 0.015, width: 0.01, height: 0.02 },
      { text: "3", x: 0.68, y: 0.015, width: 0.01, height: 0.02 },
      { text: "2", x: 0.80, y: 0.015, width: 0.01, height: 0.02 },
      { text: "1", x: 0.92, y: 0.015, width: 0.01, height: 0.02 },
      // Noisy revision table numbers slightly below top border strip
      { text: "1", x: 0.72, y: 0.065, width: 0.01, height: 0.015 },
      { text: "2", x: 0.75, y: 0.065, width: 0.01, height: 0.015 },
    ];
    const detected = detectPageGridFromTextItems(1, items);
    expect(detected).not.toBeNull();
    expect(detected!.xLines).toHaveLength(7);
    expect(detected!.yLines).toHaveLength(3);
    expect(detected!.rowDirection).toBe("bottom_to_top");
    expect(detected!.colDirection).toBe("right_to_left");
    expect(resolvePointZone(detected!, 0.08, 0.14)).toBe("D8");
    expect(resolvePointZone(detected!, 0.92, 0.86)).toBe("A1");
  });

  it("returns null when PDF has no detectable border ticks", () => {
    const detected = detectPageGridFromTextItems(1, [
      { text: "TITLE BLOCK", x: 0.7, y: 0.85, width: 0.2, height: 0.03 },
      { text: "12.50 ±0.05", x: 0.4, y: 0.5, width: 0.1, height: 0.02 },
    ]);
    expect(detected).toBeNull();
  });

  it("formats grid summary and deep-clones when copying across pages", () => {
    const source = createEvenPageGrid(1, 4, 4, {
      bounds: { left: 0.05, right: 0.95, top: 0.05, bottom: 0.95 },
    });
    source.rowLabels = ["R1", "R2", "R3", "R4"];
    source.colLabels = ["C1", "C2", "C3", "C4"];

    expect(formatPageGridSummary(source)).toBe("P1 · 4×4");

    const snapshot = copyPageGridToPage(source, 1);
    const pasted = copyPageGridToPage(snapshot, 5);

    // Mutate source arrays/objects after copy to ensure snapshot and pasted target remain isolated
    source.xLines.push(0.99);
    source.yLines.push(0.99);
    source.rowLabels[0] = "MUTATED";
    source.colLabels[0] = "MUTATED";
    source.bounds!.left = 0.2;

    expect(snapshot.xLines).toHaveLength(3);
    expect(snapshot.yLines).toHaveLength(3);
    expect(snapshot.rowLabels?.[0]).toBe("R1");
    expect(snapshot.colLabels?.[0]).toBe("C1");
    expect(snapshot.bounds?.left).toBe(0.05);

    expect(pasted.page).toBe(5);
    expect(pasted.xLines).toHaveLength(3);
    expect(pasted.yLines).toHaveLength(3);
    expect(pasted.rowLabels?.[0]).toBe("R1");
    expect(pasted.colLabels?.[0]).toBe("C1");
    expect(pasted.bounds?.left).toBe(0.05);
  });
});
