export interface MeasurementGridWindow {
  startRow: number;
  endRow: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
  startCol: number;
  endCol: number;
  leftSpacerWidth: number;
  rightSpacerWidth: number;
  totalMeasWidth: number;
}

export interface ComputeMeasurementGridWindowParams {
  rowCount: number;
  rowHeight: number;
  headerHeight: number;
  summaryHeight?: number;
  scrollTop: number;
  viewportHeight: number;
  overscanRows?: number;
  colOffsets: readonly number[];
  stickyLeftWidth: number;
  scrollLeft: number;
  viewportWidth: number;
  overscanCols?: number;
}

export interface ComputeCellScrollParams {
  row: number;
  col: number;
  attrCount: number;
  rowHeight: number;
  headerHeight: number;
  summaryHeight?: number;
  pinnedSummaryHeight?: number;
  colOffsets: readonly number[];
  stickyLeftWidth: number;
  scrollTop: number;
  viewportHeight: number;
  scrollLeft: number;
  viewportWidth: number;
}

const INITIAL_FALLBACK_ROWS = 40;
const INITIAL_FALLBACK_COLS = 16;

/**
 * Builds prefix-sum horizontal offsets (`length = widths.length + 1`) for
 * measurement columns so column slicing and spacer widths run in O(log N).
 */
export function buildMeasurementColOffsets(
  widths: readonly number[],
): number[] {
  const offsets = new Array<number>(widths.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < widths.length; i += 1) {
    offsets[i + 1] = offsets[i] + widths[i];
  }
  return offsets;
}

/** Finds first measurement column index `i` with `offsets[i + 1] > target`. */
function findStartColIndex(
  offsets: readonly number[],
  measColCount: number,
  target: number,
): number {
  let lo = 0;
  let hi = measColCount;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid + 1] <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/** Finds first measurement column index `i >= minIdx` with `offsets[i] >= target`. */
function findEndColIndex(
  offsets: readonly number[],
  minIdx: number,
  measColCount: number,
  target: number,
): number {
  let lo = minIdx;
  let hi = measColCount;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Computes the visible row and measurement-column window (with overscan) and
 * corresponding spacer sizes for a sticky-header / sticky-left-columns table.
 */
export function computeMeasurementGridWindow(
  params: ComputeMeasurementGridWindowParams,
): MeasurementGridWindow {
  const {
    rowCount,
    rowHeight,
    headerHeight,
    summaryHeight = 0,
    scrollTop,
    viewportHeight,
    overscanRows = 6,
    colOffsets,
    stickyLeftWidth,
    scrollLeft,
    viewportWidth,
    overscanCols = 4,
  } = params;

  let startRow = 0;
  let endRow = 0;
  let topSpacerHeight = 0;
  let bottomSpacerHeight = 0;

  if (rowCount > 0 && rowHeight > 0) {
    if (viewportHeight <= 0) {
      endRow = Math.min(rowCount, INITIAL_FALLBACK_ROWS);
    } else {
      const totalBodyHeight = rowCount * rowHeight;
      const maxScrollTop = Math.max(
        0,
        totalBodyHeight + summaryHeight + headerHeight - viewportHeight,
      );
      const clampedScrollTop = Math.max(0, Math.min(scrollTop, maxScrollTop));
      const visibleBodyHeight = Math.max(
        rowHeight,
        viewportHeight - headerHeight,
      );
      const visibleBodyStart = Math.max(0, clampedScrollTop - summaryHeight);
      const visibleBodyEnd = Math.max(
        0,
        clampedScrollTop + visibleBodyHeight - summaryHeight,
      );
      const rawStart = Math.floor(visibleBodyStart / rowHeight);
      const rawEnd = Math.ceil(visibleBodyEnd / rowHeight);
      startRow = Math.max(0, Math.min(rowCount, rawStart - overscanRows));
      endRow = Math.max(startRow, Math.min(rowCount, rawEnd + overscanRows));
    }
    topSpacerHeight = startRow * rowHeight;
    bottomSpacerHeight = Math.max(0, (rowCount - endRow) * rowHeight);
  }

  const measColCount = Math.max(0, colOffsets.length - 1);
  const totalMeasWidth = colOffsets[measColCount] ?? 0;
  let startCol = 0;
  let endCol = 0;
  let leftSpacerWidth = 0;
  let rightSpacerWidth = 0;

  if (measColCount > 0) {
    if (viewportWidth <= 0) {
      endCol = Math.min(measColCount, INITIAL_FALLBACK_COLS);
    } else {
      const totalTableWidth = stickyLeftWidth + totalMeasWidth;
      const maxScrollLeft = Math.max(0, totalTableWidth - viewportWidth);
      const clampedScrollLeft = Math.max(
        0,
        Math.min(scrollLeft, maxScrollLeft),
      );
      const measVisibleStart = clampedScrollLeft;
      const measVisibleWidth = Math.max(1, viewportWidth - stickyLeftWidth);
      const measVisibleEnd = measVisibleStart + measVisibleWidth;
      const rawStartCol = Math.min(
        measColCount - 1,
        findStartColIndex(colOffsets, measColCount, measVisibleStart),
      );
      const rawEndCol = findEndColIndex(
        colOffsets,
        rawStartCol,
        measColCount,
        measVisibleEnd,
      );
      startCol = Math.max(0, rawStartCol - overscanCols);
      endCol = Math.min(measColCount, Math.max(rawEndCol, rawStartCol + 1) + overscanCols);
    }
    leftSpacerWidth = colOffsets[startCol] ?? 0;
    rightSpacerWidth = Math.max(0, totalMeasWidth - (colOffsets[endCol] ?? 0));
  }

  return {
    startRow,
    endRow,
    topSpacerHeight,
    bottomSpacerHeight,
    startCol,
    endCol,
    leftSpacerWidth,
    rightSpacerWidth,
    totalMeasWidth,
  };
}

export function areGridWindowsEqual(
  a: MeasurementGridWindow,
  b: MeasurementGridWindow,
): boolean {
  return (
    a.startRow === b.startRow &&
    a.endRow === b.endRow &&
    a.topSpacerHeight === b.topSpacerHeight &&
    a.bottomSpacerHeight === b.bottomSpacerHeight &&
    a.startCol === b.startCol &&
    a.endCol === b.endCol &&
    a.leftSpacerWidth === b.leftSpacerWidth &&
    a.rightSpacerWidth === b.rightSpacerWidth &&
    a.totalMeasWidth === b.totalMeasWidth
  );
}

/**
 * Computes the minimal scrollTop / scrollLeft adjustment needed to bring
 * `(row, col)` inside the unobscured viewport (accounting for sticky header
 * and sticky left attribute columns).
 */
export function computeCellScrollPosition(params: ComputeCellScrollParams): {
  nextScrollTop: number;
  nextScrollLeft: number;
} {
  const {
    row,
    col,
    attrCount,
    rowHeight,
    headerHeight,
    summaryHeight = 0,
    pinnedSummaryHeight = 0,
    colOffsets,
    stickyLeftWidth,
    scrollTop,
    viewportHeight,
    scrollLeft,
    viewportWidth,
  } = params;

  let nextScrollTop = scrollTop;
  if (viewportHeight > 0 && rowHeight > 0 && row >= 0) {
    const visibleBodyHeight = Math.max(rowHeight, viewportHeight - headerHeight);
    const rowTop = summaryHeight + row * rowHeight;
    const rowBottom = rowTop + rowHeight;
    if (rowTop < scrollTop + pinnedSummaryHeight) {
      nextScrollTop = Math.max(0, rowTop - pinnedSummaryHeight);
    } else if (rowBottom > scrollTop + visibleBodyHeight) {
      nextScrollTop = Math.max(0, rowBottom - visibleBodyHeight);
    }
  }

  let nextScrollLeft = scrollLeft;
  if (viewportWidth > 0 && col >= attrCount) {
    const measIdx = col - attrCount;
    if (measIdx >= 0 && measIdx + 1 < colOffsets.length) {
      const visibleMeasWidth = Math.max(1, viewportWidth - stickyLeftWidth);
      const colLeft = colOffsets[measIdx];
      const colRight = colOffsets[measIdx + 1];
      if (colLeft < scrollLeft) {
        nextScrollLeft = colLeft;
      } else if (colRight > scrollLeft + visibleMeasWidth) {
        nextScrollLeft = Math.max(0, colRight - visibleMeasWidth);
      }
    }
  }

  return { nextScrollTop, nextScrollLeft };
}
