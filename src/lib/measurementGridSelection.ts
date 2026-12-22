import {
  normalizeGridRange,
  type GridPosition,
  type GridRange,
  type NormalizedGridRange,
} from "./annotationTable";

export type MeasurementGridSelection =
  | { kind: "cells"; range: GridRange }
  | {
      kind: "rows";
      rows: readonly number[];
      anchorRow: number;
      focusRow: number;
    }
  | {
      kind: "cols";
      cols: readonly number[];
      anchorCol: number;
      focusCol: number;
    };

export interface HeaderDragSession {
  axis: "row" | "col";
  anchor: number;
  baseIndices: readonly number[];
  mode: "replace" | "add" | "remove";
}

export interface HeaderClickOptions {
  shiftKey: boolean;
  modKey: boolean;
  fallbackAnchor?: number;
}

export function createCellSelection(
  startRow: number,
  startCol: number,
  endRow: number,
  endCol: number,
): MeasurementGridSelection {
  return {
    kind: "cells",
    range: { startRow, startCol, endRow, endCol },
  };
}

function makeInclusiveRange(a: number, b: number): number[] {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const out: number[] = [];
  for (let i = lo; i <= hi; i += 1) {
    out.push(i);
  }
  return out;
}

function sortUnique(indices: Iterable<number>): number[] {
  return Array.from(new Set(indices)).sort((a, b) => a - b);
}

function isContiguousSorted(sorted: readonly number[]): boolean {
  if (sorted.length === 0) return false;
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] !== sorted[i - 1] + 1) return false;
  }
  return true;
}

function selectHeaderAxis(
  existing: readonly number[] | null,
  existingAnchor: number | null,
  targetIdx: number,
  options: HeaderClickOptions,
): { indices: number[]; anchor: number; focus: number } {
  const { shiftKey, modKey, fallbackAnchor } = options;

  if (shiftKey) {
    const anchor = existingAnchor ?? fallbackAnchor ?? targetIdx;
    const range = makeInclusiveRange(anchor, targetIdx);
    const indices =
      modKey && existing ? sortUnique([...existing, ...range]) : range;
    return { indices, anchor, focus: targetIdx };
  }

  if (modKey) {
    const base = existing ?? [];
    const has = base.includes(targetIdx);
    let next: number[];
    if (has) {
      next = base.length > 1 ? base.filter((i) => i !== targetIdx) : [...base];
    } else {
      next = sortUnique([...base, targetIdx]);
    }
    return { indices: next, anchor: targetIdx, focus: targetIdx };
  }

  return { indices: [targetIdx], anchor: targetIdx, focus: targetIdx };
}

function startHeaderDragAxis(
  axis: "row" | "col",
  existing: readonly number[] | null,
  existingAnchor: number | null,
  targetIdx: number,
  options: HeaderClickOptions,
): { selection: MeasurementGridSelection; drag: HeaderDragSession } {
  const { shiftKey, modKey, fallbackAnchor } = options;
  const baseIndices = existing ? [...existing] : [];

  let mode: HeaderDragSession["mode"] = "replace";
  let anchor = targetIdx;

  if (modKey && !shiftKey) {
    mode =
      existing && existing.includes(targetIdx) && existing.length > 1
        ? "remove"
        : "add";
    anchor = targetIdx;
  } else if (modKey && shiftKey) {
    mode = "add";
    anchor = existingAnchor ?? fallbackAnchor ?? targetIdx;
  } else {
    mode = "replace";
    anchor = shiftKey ? (existingAnchor ?? fallbackAnchor ?? targetIdx) : targetIdx;
  }

  const drag: HeaderDragSession = {
    axis,
    anchor,
    baseIndices: mode === "replace" ? [] : baseIndices,
    mode,
  };
  return {
    selection: updateHeaderDrag(drag, targetIdx),
    drag,
  };
}

export function selectRowHeader(
  current: MeasurementGridSelection | null,
  rowIdx: number,
  options: { shiftKey: boolean; modKey: boolean; fallbackAnchorRow?: number },
): MeasurementGridSelection {
  const isRows = current?.kind === "rows";
  const res = selectHeaderAxis(
    isRows ? current.rows : null,
    isRows ? current.anchorRow : null,
    rowIdx,
    {
      shiftKey: options.shiftKey,
      modKey: options.modKey,
      fallbackAnchor: options.fallbackAnchorRow,
    },
  );
  return {
    kind: "rows",
    rows: res.indices,
    anchorRow: res.anchor,
    focusRow: res.focus,
  };
}

export function selectColHeader(
  current: MeasurementGridSelection | null,
  colIdx: number,
  options: { shiftKey: boolean; modKey: boolean; fallbackAnchorCol?: number },
): MeasurementGridSelection {
  const isCols = current?.kind === "cols";
  const res = selectHeaderAxis(
    isCols ? current.cols : null,
    isCols ? current.anchorCol : null,
    colIdx,
    {
      shiftKey: options.shiftKey,
      modKey: options.modKey,
      fallbackAnchor: options.fallbackAnchorCol,
    },
  );
  return {
    kind: "cols",
    cols: res.indices,
    anchorCol: res.anchor,
    focusCol: res.focus,
  };
}

export function startRowHeaderDrag(
  current: MeasurementGridSelection | null,
  rowIdx: number,
  options: { shiftKey: boolean; modKey: boolean; fallbackAnchorRow?: number },
): { selection: MeasurementGridSelection; drag: HeaderDragSession } {
  const isRows = current?.kind === "rows";
  return startHeaderDragAxis(
    "row",
    isRows ? current.rows : null,
    isRows ? current.anchorRow : null,
    rowIdx,
    {
      shiftKey: options.shiftKey,
      modKey: options.modKey,
      fallbackAnchor: options.fallbackAnchorRow,
    },
  );
}

export function startColHeaderDrag(
  current: MeasurementGridSelection | null,
  colIdx: number,
  options: { shiftKey: boolean; modKey: boolean; fallbackAnchorCol?: number },
): { selection: MeasurementGridSelection; drag: HeaderDragSession } {
  const isCols = current?.kind === "cols";
  return startHeaderDragAxis(
    "col",
    isCols ? current.cols : null,
    isCols ? current.anchorCol : null,
    colIdx,
    {
      shiftKey: options.shiftKey,
      modKey: options.modKey,
      fallbackAnchor: options.fallbackAnchorCol,
    },
  );
}

export function updateHeaderDrag(
  drag: HeaderDragSession,
  targetIndex: number,
): MeasurementGridSelection {
  const dragged = makeInclusiveRange(drag.anchor, targetIndex);
  let indices: number[];
  if (drag.mode === "replace") {
    indices = dragged;
  } else if (drag.mode === "add") {
    indices = sortUnique([...drag.baseIndices, ...dragged]);
  } else {
    const draggedSet = new Set(dragged);
    const remaining = drag.baseIndices.filter((i) => !draggedSet.has(i));
    indices = remaining.length > 0 ? sortUnique(remaining) : [drag.anchor];
  }

  if (drag.axis === "row") {
    return {
      kind: "rows",
      rows: indices,
      anchorRow: drag.anchor,
      focusRow: targetIndex,
    };
  }
  return {
    kind: "cols",
    cols: indices,
    anchorCol: drag.anchor,
    focusCol: targetIndex,
  };
}

export function extendSelectionByArrow(
  current: MeasurementGridSelection | null,
  activeCell: GridPosition,
  direction: "up" | "down" | "left" | "right",
  rowCount: number,
  totalCols: number,
): { selection: MeasurementGridSelection; focus: GridPosition } {
  if (
    current?.kind === "rows" &&
    (direction === "up" || direction === "down")
  ) {
    const nextFocus = Math.max(
      0,
      Math.min(rowCount - 1, current.focusRow + (direction === "down" ? 1 : -1)),
    );
    return {
      selection: {
        kind: "rows",
        rows: makeInclusiveRange(current.anchorRow, nextFocus),
        anchorRow: current.anchorRow,
        focusRow: nextFocus,
      },
      focus: { row: nextFocus, col: activeCell.col },
    };
  }

  if (
    current?.kind === "cols" &&
    (direction === "left" || direction === "right")
  ) {
    const nextFocus = Math.max(
      0,
      Math.min(
        totalCols - 1,
        current.focusCol + (direction === "right" ? 1 : -1),
      ),
    );
    return {
      selection: {
        kind: "cols",
        cols: makeInclusiveRange(current.anchorCol, nextFocus),
        anchorCol: current.anchorCol,
        focusCol: nextFocus,
      },
      focus: { row: activeCell.row, col: nextFocus },
    };
  }

  const baseRange = current?.kind === "cells" ? current.range : null;
  const startRow = baseRange?.startRow ?? activeCell.row;
  const startCol = baseRange?.startCol ?? activeCell.col;
  const curEndRow = baseRange?.endRow ?? activeCell.row;
  const curEndCol = baseRange?.endCol ?? activeCell.col;

  const dRow = direction === "down" ? 1 : direction === "up" ? -1 : 0;
  const dCol = direction === "right" ? 1 : direction === "left" ? -1 : 0;
  const nextRow = Math.max(0, Math.min(rowCount - 1, curEndRow + dRow));
  const nextCol = Math.max(0, Math.min(totalCols - 1, curEndCol + dCol));

  return {
    selection: createCellSelection(startRow, startCol, nextRow, nextCol),
    focus: { row: nextRow, col: nextCol },
  };
}

export function getSelectionIndices(
  selection: MeasurementGridSelection | null,
  activeCell: GridPosition | null,
  rowCount: number,
  totalCols: number,
): { rowIndices: number[]; colIndices: number[] } | null {
  if (rowCount <= 0 || totalCols <= 0) return null;

  if (selection?.kind === "rows") {
    const rowIndices = selection.rows.filter((r) => r >= 0 && r < rowCount);
    if (rowIndices.length === 0) return null;
    return {
      rowIndices,
      colIndices: makeInclusiveRange(0, totalCols - 1),
    };
  }

  if (selection?.kind === "cols") {
    const colIndices = selection.cols.filter((c) => c >= 0 && c < totalCols);
    if (colIndices.length === 0) return null;
    return {
      rowIndices: makeInclusiveRange(0, rowCount - 1),
      colIndices,
    };
  }

  const range =
    selection?.kind === "cells"
      ? selection.range
      : activeCell
        ? {
            startRow: activeCell.row,
            startCol: activeCell.col,
            endRow: activeCell.row,
            endCol: activeCell.col,
          }
        : null;
  if (!range) return null;

  const norm = normalizeGridRange(range);
  const r1 = Math.max(0, Math.min(rowCount - 1, norm.r1));
  const r2 = Math.max(0, Math.min(rowCount - 1, norm.r2));
  const c1 = Math.max(0, Math.min(totalCols - 1, norm.c1));
  const c2 = Math.max(0, Math.min(totalCols - 1, norm.c2));
  return {
    rowIndices: makeInclusiveRange(r1, r2),
    colIndices: makeInclusiveRange(c1, c2),
  };
}

export function getContiguousSelectionRange(
  selection: MeasurementGridSelection | null,
  activeCell: GridPosition | null,
  rowCount: number,
  totalCols: number,
): NormalizedGridRange | null {
  if (rowCount <= 0 || totalCols <= 0) return null;

  if (selection?.kind === "rows") {
    if (!isContiguousSorted(selection.rows)) return null;
    return {
      r1: selection.rows[0],
      r2: selection.rows[selection.rows.length - 1],
      c1: 0,
      c2: totalCols - 1,
    };
  }

  if (selection?.kind === "cols") {
    if (!isContiguousSorted(selection.cols)) return null;
    return {
      r1: 0,
      r2: rowCount - 1,
      c1: selection.cols[0],
      c2: selection.cols[selection.cols.length - 1],
    };
  }

  const range =
    selection?.kind === "cells"
      ? selection.range
      : activeCell
        ? {
            startRow: activeCell.row,
            startCol: activeCell.col,
            endRow: activeCell.row,
            endCol: activeCell.col,
          }
        : null;
  return range ? normalizeGridRange(range) : null;
}

export function isAllGridSelected(
  selection: MeasurementGridSelection | null,
  rowCount: number,
  totalCols: number,
): boolean {
  if (rowCount <= 0 || totalCols <= 0 || !selection) return false;
  if (selection.kind === "rows") {
    return selection.rows.length === rowCount;
  }
  if (selection.kind === "cols") {
    return selection.cols.length === totalCols;
  }
  const norm = normalizeGridRange(selection.range);
  return (
    norm.r1 === 0 &&
    norm.r2 === rowCount - 1 &&
    norm.c1 === 0 &&
    norm.c2 === totalCols - 1
  );
}

export function isRowSelected(
  selection: MeasurementGridSelection | null,
  activeCell: GridPosition | null,
  rowIdx: number,
  rowCount: number,
): boolean {
  if (rowCount <= 0) return false;
  if (selection?.kind === "rows") {
    return selection.rows.includes(rowIdx);
  }
  if (selection?.kind === "cols") {
    return selection.cols.length > 0;
  }
  const range =
    selection?.kind === "cells"
      ? selection.range
      : activeCell
        ? {
            startRow: activeCell.row,
            startCol: activeCell.col,
            endRow: activeCell.row,
            endCol: activeCell.col,
          }
        : null;
  if (!range) return false;
  const norm = normalizeGridRange(range);
  return rowIdx >= norm.r1 && rowIdx <= norm.r2;
}

export function isColHeaderSelected(
  selection: MeasurementGridSelection | null,
  activeCell: GridPosition | null,
  colIdx: number,
  rowCount: number,
  totalCols: number,
): boolean {
  if (rowCount <= 0 || totalCols <= 0) return false;
  if (selection?.kind === "cols") {
    return selection.cols.includes(colIdx);
  }
  if (selection?.kind === "rows") {
    return selection.rows.length === rowCount;
  }
  const norm = getContiguousSelectionRange(
    selection,
    activeCell,
    rowCount,
    totalCols,
  );
  if (!norm) return false;
  return (
    norm.r1 === 0 &&
    norm.r2 === rowCount - 1 &&
    colIdx >= norm.c1 &&
    colIdx <= norm.c2
  );
}

export function clampSelection(
  selection: MeasurementGridSelection | null,
  rowCount: number,
  totalCols: number,
): MeasurementGridSelection | null {
  if (!selection || rowCount <= 0 || totalCols <= 0) return null;

  if (selection.kind === "rows") {
    const valid = sortUnique(
      selection.rows.filter((r) => r >= 0 && r < rowCount),
    );
    const rows = valid.length > 0 ? valid : [rowCount - 1];
    return {
      kind: "rows",
      rows,
      anchorRow: Math.max(0, Math.min(rowCount - 1, selection.anchorRow)),
      focusRow: Math.max(0, Math.min(rowCount - 1, selection.focusRow)),
    };
  }

  if (selection.kind === "cols") {
    const valid = sortUnique(
      selection.cols.filter((c) => c >= 0 && c < totalCols),
    );
    const cols = valid.length > 0 ? valid : [totalCols - 1];
    return {
      kind: "cols",
      cols,
      anchorCol: Math.max(0, Math.min(totalCols - 1, selection.anchorCol)),
      focusCol: Math.max(0, Math.min(totalCols - 1, selection.focusCol)),
    };
  }

  const sr = Math.min(selection.range.startRow, rowCount - 1);
  const sc = Math.min(selection.range.startCol, totalCols - 1);
  const er = Math.min(selection.range.endRow, rowCount - 1);
  const ec = Math.min(selection.range.endCol, totalCols - 1);
  if (
    sr === selection.range.startRow &&
    sc === selection.range.startCol &&
    er === selection.range.endRow &&
    ec === selection.range.endCol
  ) {
    return selection;
  }
  return createCellSelection(sr, sc, er, ec);
}

function remapColIndex(col: number, fromIndex: number, toIndex: number): number {
  if (col === fromIndex) return toIndex;
  if (fromIndex < toIndex && col > fromIndex && col <= toIndex) {
    return col - 1;
  }
  if (fromIndex > toIndex && col >= toIndex && col < fromIndex) {
    return col + 1;
  }
  return col;
}

export function remapSelectionAfterAttrReorder(
  selection: MeasurementGridSelection | null,
  activeCell: GridPosition | null,
  fromIndex: number,
  toIndex: number,
): {
  selection: MeasurementGridSelection | null;
  activeCell: GridPosition | null;
} {
  const nextActive = activeCell
    ? { row: activeCell.row, col: remapColIndex(activeCell.col, fromIndex, toIndex) }
    : null;

  if (!selection) {
    return { selection: null, activeCell: nextActive };
  }

  if (selection.kind === "rows") {
    return { selection, activeCell: nextActive };
  }

  if (selection.kind === "cols") {
    return {
      selection: {
        kind: "cols",
        cols: sortUnique(
          selection.cols.map((c) => remapColIndex(c, fromIndex, toIndex)),
        ),
        anchorCol: remapColIndex(selection.anchorCol, fromIndex, toIndex),
        focusCol: remapColIndex(selection.focusCol, fromIndex, toIndex),
      },
      activeCell: nextActive,
    };
  }

  const c1 = Math.min(selection.range.startCol, selection.range.endCol);
  const c2 = Math.max(selection.range.startCol, selection.range.endCol);
  const minIdx = Math.min(fromIndex, toIndex);
  const maxIdx = Math.max(fromIndex, toIndex);

  if (c1 === c2) {
    const mapped = remapColIndex(c1, fromIndex, toIndex);
    return {
      selection: createCellSelection(
        selection.range.startRow,
        mapped,
        selection.range.endRow,
        mapped,
      ),
      activeCell: nextActive,
    };
  }
  if (c2 < minIdx || c1 > maxIdx) {
    return { selection, activeCell: nextActive };
  }
  if (nextActive) {
    return {
      selection: createCellSelection(
        nextActive.row,
        nextActive.col,
        nextActive.row,
        nextActive.col,
      ),
      activeCell: nextActive,
    };
  }
  return { selection: null, activeCell: nextActive };
}

export function resolveRowIndexFromPointerY(
  clientY: number,
  containerTop: number,
  headerHeight: number,
  scrollTop: number,
  rowHeight: number,
  rowCount: number,
  summaryHeight = 0,
): number {
  if (rowCount <= 0) return 0;
  const dataY = clientY - containerTop - headerHeight - summaryHeight + scrollTop;
  const idx = Math.floor(dataY / Math.max(1, rowHeight));
  return Math.max(0, Math.min(rowCount - 1, idx));
}

export function resolveColIndexFromPointerX(
  clientX: number,
  containerLeft: number,
  rowHdrWidth: number,
  attrWidths: readonly number[],
  stickyLeftWidth: number,
  scrollLeft: number,
  measColOffsets: readonly number[],
  totalCols: number,
): number {
  if (totalCols <= 0) return 0;
  const attrCount = attrWidths.length;
  const localX = clientX - containerLeft;

  if (localX < stickyLeftWidth) {
    if (attrCount === 0) return 0;
    let cursor = rowHdrWidth;
    for (let i = 0; i < attrCount; i += 1) {
      cursor += attrWidths[i];
      if (localX < cursor) return i;
    }
    return attrCount - 1;
  }

  const measCount = Math.max(0, totalCols - attrCount);
  if (measCount === 0) {
    return Math.max(0, attrCount - 1);
  }

  const measX = localX - stickyLeftWidth + scrollLeft;
  if (measX <= 0) return attrCount;

  // Binary search over measColOffsets (length = measCount + 1)
  let lo = 0;
  let hi = measCount - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((measColOffsets[mid] ?? 0) <= measX) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(0, Math.min(totalCols - 1, attrCount + lo));
}
