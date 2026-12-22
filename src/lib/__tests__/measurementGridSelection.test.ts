import { describe, expect, it } from "vitest";
import {
  clampSelection,
  createCellSelection,
  extendSelectionByArrow,
  getContiguousSelectionRange,
  getSelectionIndices,
  isAllGridSelected,
  isColHeaderSelected,
  isRowSelected,
  remapSelectionAfterAttrReorder,
  resolveColIndexFromPointerX,
  resolveRowIndexFromPointerY,
  selectColHeader,
  selectRowHeader,
  startColHeaderDrag,
  startRowHeaderDrag,
  updateHeaderDrag,
  type MeasurementGridSelection,
} from "../measurementGridSelection";

describe("measurementGridSelection", () => {
  describe("selectRowHeader", () => {
    it("selects a single row on plain click", () => {
      const sel = selectRowHeader(null, 3, { shiftKey: false, modKey: false });
      expect(sel).toEqual({
        kind: "rows",
        rows: [3],
        anchorRow: 3,
        focusRow: 3,
      });
    });

    it("selects a contiguous range on Shift+click using existing row anchor", () => {
      const initial = selectRowHeader(null, 2, { shiftKey: false, modKey: false });
      const ranged = selectRowHeader(initial, 5, { shiftKey: true, modKey: false });
      expect(ranged).toEqual({
        kind: "rows",
        rows: [2, 3, 4, 5],
        anchorRow: 2,
        focusRow: 5,
      });

      const reversed = selectRowHeader(ranged, 0, { shiftKey: true, modKey: false });
      expect(reversed).toEqual({
        kind: "rows",
        rows: [0, 1, 2],
        anchorRow: 2,
        focusRow: 0,
      });
    });

    it("uses fallbackAnchorRow on Shift+click when not previously in rows mode", () => {
      const cells = createCellSelection(4, 1, 4, 2);
      const sel = selectRowHeader(cells, 1, {
        shiftKey: true,
        modKey: false,
        fallbackAnchorRow: 4,
      });
      expect(sel).toEqual({
        kind: "rows",
        rows: [1, 2, 3, 4],
        anchorRow: 4,
        focusRow: 1,
      });
    });

    it("toggles non-contiguous rows on Cmd/Ctrl+click and never leaves selection empty", () => {
      const s1 = selectRowHeader(null, 1, { shiftKey: false, modKey: false });
      const s2 = selectRowHeader(s1, 4, { shiftKey: false, modKey: true });
      expect(s2).toEqual({
        kind: "rows",
        rows: [1, 4],
        anchorRow: 4,
        focusRow: 4,
      });

      const s3 = selectRowHeader(s2, 2, { shiftKey: false, modKey: true });
      expect(s3).toEqual({
        kind: "rows",
        rows: [1, 2, 4],
        anchorRow: 2,
        focusRow: 2,
      });

      // Toggle off row 2
      const s4 = selectRowHeader(s3, 2, { shiftKey: false, modKey: true });
      expect(s4).toEqual({
        kind: "rows",
        rows: [1, 4],
        anchorRow: 2,
        focusRow: 2,
      });

      // Toggle off row 1 -> only row 4 remains
      const s5 = selectRowHeader(s4, 1, { shiftKey: false, modKey: true });
      expect(s5).toEqual({
        kind: "rows",
        rows: [4],
        anchorRow: 1,
        focusRow: 1,
      });

      // Attempting to toggle off the last remaining row keeps it selected
      const s6 = selectRowHeader(s5, 4, { shiftKey: false, modKey: true });
      expect(s6).toEqual({
        kind: "rows",
        rows: [4],
        anchorRow: 4,
        focusRow: 4,
      });
    });

    it("unions range with existing rows on Cmd/Ctrl+Shift+click", () => {
      const s1 = selectRowHeader(null, 0, { shiftKey: false, modKey: false });
      const s2 = selectRowHeader(s1, 4, { shiftKey: false, modKey: true });
      const s3 = selectRowHeader(s2, 6, { shiftKey: true, modKey: true });
      expect(s3).toEqual({
        kind: "rows",
        rows: [0, 4, 5, 6],
        anchorRow: 4,
        focusRow: 6,
      });
    });
  });

  describe("selectColHeader", () => {
    it("supports single, Shift+click, and Cmd/Ctrl+click across columns", () => {
      const s1 = selectColHeader(null, 2, { shiftKey: false, modKey: false });
      expect(s1).toEqual({
        kind: "cols",
        cols: [2],
        anchorCol: 2,
        focusCol: 2,
      });

      const s2 = selectColHeader(s1, 0, { shiftKey: true, modKey: false });
      expect(s2).toEqual({
        kind: "cols",
        cols: [0, 1, 2],
        anchorCol: 2,
        focusCol: 0,
      });

      const s3 = selectColHeader(s2, 5, { shiftKey: false, modKey: true });
      expect(s3).toEqual({
        kind: "cols",
        cols: [0, 1, 2, 5],
        anchorCol: 5,
        focusCol: 5,
      });

      const s4 = selectColHeader(s3, 1, { shiftKey: false, modKey: true });
      expect(s4).toEqual({
        kind: "cols",
        cols: [0, 2, 5],
        anchorCol: 1,
        focusCol: 1,
      });
    });
  });

  describe("header drag sessions", () => {
    it("drags contiguous rows in replace mode", () => {
      const { selection: s0, drag } = startRowHeaderDrag(null, 2, {
        shiftKey: false,
        modKey: false,
      });
      expect(s0).toEqual({
        kind: "rows",
        rows: [2],
        anchorRow: 2,
        focusRow: 2,
      });

      const s1 = updateHeaderDrag(drag, 5);
      expect(s1).toEqual({
        kind: "rows",
        rows: [2, 3, 4, 5],
        anchorRow: 2,
        focusRow: 5,
      });

      const s2 = updateHeaderDrag(drag, 1);
      expect(s2).toEqual({
        kind: "rows",
        rows: [1, 2],
        anchorRow: 2,
        focusRow: 1,
      });
    });

    it("supports Cmd/Ctrl+drag to add or remove non-contiguous row ranges", () => {
      const existing: MeasurementGridSelection = {
        kind: "rows",
        rows: [0, 1, 2, 5],
        anchorRow: 5,
        focusRow: 5,
      };

      // Starting on an unselected row with modKey enters "add" mode
      const addStart = startRowHeaderDrag(existing, 7, {
        shiftKey: false,
        modKey: true,
      });
      expect(addStart.drag.mode).toBe("add");
      expect(updateHeaderDrag(addStart.drag, 9)).toEqual({
        kind: "rows",
        rows: [0, 1, 2, 5, 7, 8, 9],
        anchorRow: 7,
        focusRow: 9,
      });

      // Starting on an already-selected row (when >1 selected) enters "remove" mode
      const remStart = startRowHeaderDrag(existing, 1, {
        shiftKey: false,
        modKey: true,
      });
      expect(remStart.drag.mode).toBe("remove");
      expect(updateHeaderDrag(remStart.drag, 2)).toEqual({
        kind: "rows",
        rows: [0, 5],
        anchorRow: 1,
        focusRow: 2,
      });

      // Dragging 1..5 leaves only row 0
      expect(updateHeaderDrag(remStart.drag, 5)).toEqual({
        kind: "rows",
        rows: [0],
        anchorRow: 1,
        focusRow: 5,
      });

      // Removing everything falls back to keeping [drag.anchor]
      const remAll = startRowHeaderDrag(existing, 0, {
        shiftKey: false,
        modKey: true,
      });
      expect(updateHeaderDrag(remAll.drag, 5)).toEqual({
        kind: "rows",
        rows: [0],
        anchorRow: 0,
        focusRow: 5,
      });
    });

    it("supports Cmd/Ctrl+drag on column headers", () => {
      const existing: MeasurementGridSelection = {
        kind: "cols",
        cols: [1, 4],
        anchorCol: 4,
        focusCol: 4,
      };
      const start = startColHeaderDrag(existing, 6, {
        shiftKey: false,
        modKey: true,
      });
      expect(updateHeaderDrag(start.drag, 8)).toEqual({
        kind: "cols",
        cols: [1, 4, 6, 7, 8],
        anchorCol: 6,
        focusCol: 8,
      });
    });
  });

  describe("extendSelectionByArrow", () => {
    it("extends and shrinks row selection on ArrowUp / ArrowDown", () => {
      const s0 = selectRowHeader(null, 2, { shiftKey: false, modKey: false });
      const down1 = extendSelectionByArrow(s0, { row: 2, col: 0 }, "down", 10, 5);
      expect(down1.selection).toEqual({
        kind: "rows",
        rows: [2, 3],
        anchorRow: 2,
        focusRow: 3,
      });
      expect(down1.focus).toEqual({ row: 3, col: 0 });

      const up1 = extendSelectionByArrow(
        down1.selection,
        { row: 2, col: 0 },
        "up",
        10,
        5,
      );
      expect(up1.selection).toEqual({
        kind: "rows",
        rows: [2],
        anchorRow: 2,
        focusRow: 2,
      });
    });

    it("extends column selection on ArrowLeft / ArrowRight", () => {
      const s0 = selectColHeader(null, 3, { shiftKey: false, modKey: false });
      const left1 = extendSelectionByArrow(s0, { row: 0, col: 3 }, "left", 10, 6);
      expect(left1.selection).toEqual({
        kind: "cols",
        cols: [2, 3],
        anchorCol: 3,
        focusCol: 2,
      });
      expect(left1.focus).toEqual({ row: 0, col: 2 });
    });

    it("extends cell range in cells mode", () => {
      const s0 = createCellSelection(1, 1, 1, 1);
      const next = extendSelectionByArrow(s0, { row: 1, col: 1 }, "right", 5, 5);
      expect(next.selection).toEqual({
        kind: "cells",
        range: { startRow: 1, startCol: 1, endRow: 1, endCol: 2 },
      });
      expect(next.focus).toEqual({ row: 1, col: 2 });
    });
  });

  describe("index, contiguous range, and header state helpers", () => {
    it("computes rowIndices/colIndices and contiguous range for rows/cols/cells", () => {
      const nonContigRows: MeasurementGridSelection = {
        kind: "rows",
        rows: [1, 3],
        anchorRow: 3,
        focusRow: 3,
      };
      expect(getSelectionIndices(nonContigRows, null, 5, 4)).toEqual({
        rowIndices: [1, 3],
        colIndices: [0, 1, 2, 3],
      });
      expect(getContiguousSelectionRange(nonContigRows, null, 5, 4)).toBeNull();
      expect(isRowSelected(nonContigRows, null, 1, 5)).toBe(true);
      expect(isRowSelected(nonContigRows, null, 2, 5)).toBe(false);

      const contigCols: MeasurementGridSelection = {
        kind: "cols",
        cols: [1, 2],
        anchorCol: 1,
        focusCol: 2,
      };
      expect(getContiguousSelectionRange(contigCols, null, 5, 4)).toEqual({
        r1: 0,
        c1: 1,
        r2: 4,
        c2: 2,
      });
      expect(isColHeaderSelected(contigCols, null, 2, 5, 4)).toBe(true);
      expect(isColHeaderSelected(contigCols, null, 0, 5, 4)).toBe(false);

      const allCells = createCellSelection(0, 0, 4, 3);
      expect(isAllGridSelected(allCells, 5, 4)).toBe(true);
      expect(isAllGridSelected(nonContigRows, 5, 4)).toBe(false);
    });
  });

  describe("clampSelection and remapSelectionAfterAttrReorder", () => {
    it("clamps out-of-bounds rows/cols and falls back safely", () => {
      const sel: MeasurementGridSelection = {
        kind: "rows",
        rows: [1, 4, 6],
        anchorRow: 6,
        focusRow: 6,
      };
      expect(clampSelection(sel, 5, 3)).toEqual({
        kind: "rows",
        rows: [1, 4],
        anchorRow: 4,
        focusRow: 4,
      });

      const allOob: MeasurementGridSelection = {
        kind: "cols",
        cols: [5, 7],
        anchorCol: 7,
        focusCol: 7,
      };
      expect(clampSelection(allOob, 5, 3)).toEqual({
        kind: "cols",
        cols: [2],
        anchorCol: 2,
        focusCol: 2,
      });

      expect(clampSelection(sel, 0, 3)).toBeNull();
    });

    it("remaps non-contiguous column selection across attribute column reorder", () => {
      const sel: MeasurementGridSelection = {
        kind: "cols",
        cols: [0, 2, 4],
        anchorCol: 0,
        focusCol: 4,
      };
      const result = remapSelectionAfterAttrReorder(
        sel,
        { row: 0, col: 0 },
        0,
        2,
      );
      expect(result.activeCell).toEqual({ row: 0, col: 2 });
      expect(result.selection).toEqual({
        kind: "cols",
        cols: [1, 2, 4],
        anchorCol: 2,
        focusCol: 4,
      });
    });
  });

  describe("pointer coordinate resolvers", () => {
    it("resolves row index from pointer Y accounting for header and scroll", () => {
      // containerTop=100, headerHeight=66, scrollTop=56 (2 rows), rowHeight=28, rowCount=20
      expect(resolveRowIndexFromPointerY(166, 100, 66, 56, 28, 20)).toBe(2);
      expect(resolveRowIndexFromPointerY(194, 100, 66, 56, 28, 20)).toBe(3);
      // Above header clamps to 0
      expect(resolveRowIndexFromPointerY(80, 100, 66, 0, 28, 20)).toBe(0);
      // Below bottom clamps to rowCount - 1
      expect(resolveRowIndexFromPointerY(2000, 100, 66, 0, 28, 20)).toBe(19);
    });

    it("resolves row index from pointer Y accounting for non-zero summaryHeight", () => {
      // containerTop=100, headerHeight=66, summaryHeight=196 (7 summary rows), scrollTop=0, rowHeight=28, rowCount=20
      // First data row starts at 100 + 66 + 196 = 362
      expect(resolveRowIndexFromPointerY(362, 100, 66, 0, 28, 20, 196)).toBe(0);
      expect(resolveRowIndexFromPointerY(390, 100, 66, 0, 28, 20, 196)).toBe(1);
      // Pointer over summary rows clamps to 0
      expect(resolveRowIndexFromPointerY(200, 100, 66, 0, 28, 20, 196)).toBe(0);
      // With scrollTop=56 (2 rows): 362 + 28 = 390 -> row 3
      expect(resolveRowIndexFromPointerY(390, 100, 66, 56, 28, 20, 196)).toBe(3);
    });

    it("resolves col index across sticky attributes and scrolled measurement columns", () => {
      // rowHdrWidth=44, attrWidths=[100, 120] -> stickyLeftWidth=264
      // measOffsets=[0, 124, 248, 372] (3 measurement cols of width 124)
      const attrWidths = [100, 120];
      const measOffsets = [0, 124, 248, 372];
      const stickyLeftWidth = 44 + 100 + 120;

      // Sticky attribute col 0 (x in [44, 144))
      expect(
        resolveColIndexFromPointerX(
          60,
          0,
          44,
          attrWidths,
          stickyLeftWidth,
          100,
          measOffsets,
          5,
        ),
      ).toBe(0);
      // Sticky attribute col 1 (x in [144, 264))
      expect(
        resolveColIndexFromPointerX(
          200,
          0,
          44,
          attrWidths,
          stickyLeftWidth,
          100,
          measOffsets,
          5,
        ),
      ).toBe(1);
      // Measurement col: x=300, scrollLeft=100 -> measX = 300 - 264 + 100 = 136 -> meas idx 1 -> total col 3
      expect(
        resolveColIndexFromPointerX(
          300,
          0,
          44,
          attrWidths,
          stickyLeftWidth,
          100,
          measOffsets,
          5,
        ),
      ).toBe(3);

      // With 0 attribute columns (empty attr spacer width=32, stickyLeftWidth=76)
      expect(
        resolveColIndexFromPointerX(
          80,
          0,
          44,
          [],
          76,
          0,
          measOffsets,
          3,
        ),
      ).toBe(0);
    });
  });
});
