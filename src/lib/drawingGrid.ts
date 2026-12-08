import type {
  GridColDirection,
  GridRowDirection,
  MarkerPosition,
  PageGridBounds,
  PageGridConfig,
} from "../types/project";

export const DEFAULT_GRID_BOUNDS: PageGridBounds = {
  left: 0,
  right: 1,
  top: 0,
  bottom: 1,
};

export interface GridCellRect {
  zone: string;
  rowLabel: string;
  colLabel: string;
  rowIndex: number;
  colIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfBorderTextItem {
  text: string;
  /** Normalized [0..1] left edge */
  x: number;
  /** Normalized [0..1] top edge */
  y: number;
  /** Normalized [0..1] width */
  width: number;
  /** Normalized [0..1] height */
  height: number;
}

const MIN_LINE_GAP = 0.008;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundCoord(v: number): number {
  return Math.round(v * 10000) / 10000;
}

export function resolveGridBounds(
  bounds?: PageGridBounds | null,
): PageGridBounds {
  if (!bounds) return { ...DEFAULT_GRID_BOUNDS };
  const left = clamp(bounds.left, 0, 0.45);
  const right = clamp(bounds.right, Math.max(left + 0.1, 0.55), 1);
  const top = clamp(bounds.top, 0, 0.45);
  const bottom = clamp(bounds.bottom, Math.max(top + 0.1, 0.55), 1);
  return {
    left: roundCoord(left),
    right: roundCoord(right),
    top: roundCoord(top),
    bottom: roundCoord(bottom),
  };
}

export function rowIndexToLabel(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let label = "";
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

export function colIndexToLabel(index: number): string {
  return String(Math.max(0, Math.floor(index)) + 1);
}

function getDefaultRowLabels(
  rowCount: number,
  direction: GridRowDirection = "top_to_bottom",
): string[] {
  return Array.from({ length: rowCount }, (_, r) => {
    const idx = direction === "bottom_to_top" ? rowCount - 1 - r : r;
    return rowIndexToLabel(idx);
  });
}

function getDefaultColLabels(
  colCount: number,
  direction: GridColDirection = "left_to_right",
): string[] {
  return Array.from({ length: colCount }, (_, c) => {
    const idx = direction === "right_to_left" ? colCount - 1 - c : c;
    return colIndexToLabel(idx);
  });
}

export function getEffectiveRowLabels(grid: PageGridConfig): string[] {
  const rowCount = grid.yLines.length + 1;
  const defaults = getDefaultRowLabels(
    rowCount,
    grid.rowDirection ?? "top_to_bottom",
  );
  if (!grid.rowLabels || grid.rowLabels.length === 0) return defaults;
  return defaults.map((def, i) => {
    const custom = grid.rowLabels?.[i]?.trim();
    return custom ? custom : def;
  });
}

export function getEffectiveColLabels(grid: PageGridConfig): string[] {
  const colCount = grid.xLines.length + 1;
  const defaults = getDefaultColLabels(
    colCount,
    grid.colDirection ?? "left_to_right",
  );
  if (!grid.colLabels || grid.colLabels.length === 0) return defaults;
  return defaults.map((def, i) => {
    const custom = grid.colLabels?.[i]?.trim();
    return custom ? custom : def;
  });
}

function normalizeAxisLines(
  lines: readonly number[],
  minBound: number,
  maxBound: number,
): number[] {
  const lo = minBound + MIN_LINE_GAP;
  const hi = maxBound - MIN_LINE_GAP;
  if (lo >= hi) return [];
  const sorted = lines
    .filter((v) => Number.isFinite(v))
    .map((v) => roundCoord(clamp(v, lo, hi)))
    .sort((a, b) => a - b);

  const deduped: number[] = [];
  for (const val of sorted) {
    if (
      deduped.length === 0 ||
      val - deduped[deduped.length - 1] >= MIN_LINE_GAP
    ) {
      deduped.push(val);
    }
  }
  return deduped;
}

export function normalizePageGrid(grid: PageGridConfig): PageGridConfig {
  const bounds = resolveGridBounds(grid.bounds);
  const xLines = normalizeAxisLines(grid.xLines, bounds.left, bounds.right);
  const yLines = normalizeAxisLines(grid.yLines, bounds.top, bounds.bottom);
  const hasCustomBounds =
    bounds.left !== 0 ||
    bounds.right !== 1 ||
    bounds.top !== 0 ||
    bounds.bottom !== 1;
  const rowCount = yLines.length + 1;
  const colCount = xLines.length + 1;
  const rowLabels =
    grid.rowLabels && grid.rowLabels.some((l) => l.trim().length > 0)
      ? Array.from({ length: rowCount }, (_, i) =>
          (grid.rowLabels?.[i] ?? "").trim(),
        )
      : undefined;
  const colLabels =
    grid.colLabels && grid.colLabels.some((l) => l.trim().length > 0)
      ? Array.from({ length: colCount }, (_, i) =>
          (grid.colLabels?.[i] ?? "").trim(),
        )
      : undefined;

  return {
    page: Math.max(1, Math.floor(grid.page)),
    xLines,
    yLines,
    ...(hasCustomBounds ? { bounds } : {}),
    rowDirection: grid.rowDirection ?? "top_to_bottom",
    colDirection: grid.colDirection ?? "left_to_right",
    ...(rowLabels ? { rowLabels } : {}),
    ...(colLabels ? { colLabels } : {}),
  };
}

export function createEvenPageGrid(
  page: number,
  rows: number,
  cols: number,
  options?: {
    bounds?: PageGridBounds | null;
    rowDirection?: GridRowDirection;
    colDirection?: GridColDirection;
  },
): PageGridConfig {
  const safeRows = Math.max(1, Math.min(26, Math.floor(rows)));
  const safeCols = Math.max(1, Math.min(26, Math.floor(cols)));
  const bounds = resolveGridBounds(options?.bounds);
  const xSpan = bounds.right - bounds.left;
  const ySpan = bounds.bottom - bounds.top;

  const xLines: number[] = [];
  for (let i = 1; i < safeCols; i += 1) {
    xLines.push(roundCoord(bounds.left + (xSpan * i) / safeCols));
  }
  const yLines: number[] = [];
  for (let i = 1; i < safeRows; i += 1) {
    yLines.push(roundCoord(bounds.top + (ySpan * i) / safeRows));
  }

  return normalizePageGrid({
    page,
    xLines,
    yLines,
    bounds: options?.bounds ?? null,
    rowDirection: options?.rowDirection ?? "top_to_bottom",
    colDirection: options?.colDirection ?? "left_to_right",
  });
}

export function addGridLine(
  grid: PageGridConfig | null | undefined,
  page: number,
  axis: "x" | "y",
  value: number,
): PageGridConfig {
  const base: PageGridConfig = grid
    ? { ...grid, page }
    : {
        page,
        xLines: [],
        yLines: [],
        rowDirection: "top_to_bottom",
        colDirection: "left_to_right",
      };
  return normalizePageGrid({
    ...base,
    xLines: axis === "x" ? [...base.xLines, value] : [...base.xLines],
    yLines: axis === "y" ? [...base.yLines, value] : [...base.yLines],
  });
}

export function moveGridLine(
  grid: PageGridConfig,
  axis: "x" | "y",
  index: number,
  nextValue: number,
): PageGridConfig {
  const list = axis === "x" ? [...grid.xLines] : [...grid.yLines];
  if (index < 0 || index >= list.length) return grid;
  list[index] = nextValue;
  return normalizePageGrid({
    ...grid,
    xLines: axis === "x" ? list : grid.xLines,
    yLines: axis === "y" ? list : grid.yLines,
  });
}

export function removeGridLine(
  grid: PageGridConfig,
  axis: "x" | "y",
  index: number,
): PageGridConfig | null {
  const nextX =
    axis === "x" ? grid.xLines.filter((_, i) => i !== index) : [...grid.xLines];
  const nextY =
    axis === "y" ? grid.yLines.filter((_, i) => i !== index) : [...grid.yLines];
  if (nextX.length === 0 && nextY.length === 0) {
    return null;
  }
  return normalizePageGrid({
    ...grid,
    xLines: nextX,
    yLines: nextY,
  });
}

export function renameGridLabel(
  grid: PageGridConfig,
  axis: "row" | "col",
  index: number,
  nextLabel: string,
): PageGridConfig {
  const norm = normalizePageGrid(grid);
  const trimmed = nextLabel.trim();
  if (axis === "row") {
    const labels = getEffectiveRowLabels(norm);
    if (index < 0 || index >= labels.length) return norm;
    const defaults = getDefaultRowLabels(labels.length, norm.rowDirection);
    labels[index] = trimmed || defaults[index];
    const isAllDefault = labels.every((l, i) => l === defaults[i]);
    return normalizePageGrid({
      ...norm,
      rowLabels: isAllDefault ? undefined : labels,
    });
  }
  const labels = getEffectiveColLabels(norm);
  if (index < 0 || index >= labels.length) return norm;
  const defaults = getDefaultColLabels(labels.length, norm.colDirection);
  labels[index] = trimmed || defaults[index];
  const isAllDefault = labels.every((l, i) => l === defaults[i]);
  return normalizePageGrid({
    ...norm,
    colLabels: isAllDefault ? undefined : labels,
  });
}

export function copyPageGridToPage(
  source: PageGridConfig,
  targetPage: number,
): PageGridConfig {
  return normalizePageGrid({
    ...source,
    page: targetPage,
    xLines: [...source.xLines],
    yLines: [...source.yLines],
    bounds: source.bounds ? { ...source.bounds } : null,
    rowLabels: source.rowLabels ? [...source.rowLabels] : undefined,
    colLabels: source.colLabels ? [...source.colLabels] : undefined,
  });
}

export function formatPageGridSummary(grid: PageGridConfig): string {
  const rows = grid.yLines.length + 1;
  const cols = grid.xLines.length + 1;
  return `P${grid.page} · ${rows}×${cols}`;
}

export function upsertPageGrid(
  pageGrids: readonly PageGridConfig[] | undefined,
  nextGrid: PageGridConfig | null,
  page: number,
): PageGridConfig[] {
  const filtered = (pageGrids ?? []).filter((g) => g.page !== page);
  if (!nextGrid) {
    return filtered.sort((a, b) => a.page - b.page);
  }
  return [...filtered, normalizePageGrid({ ...nextGrid, page })].sort(
    (a, b) => a.page - b.page,
  );
}

export function getGridCells(grid: PageGridConfig): GridCellRect[] {
  const norm = normalizePageGrid(grid);
  const bounds = resolveGridBounds(norm.bounds);
  const xEdges = [bounds.left, ...norm.xLines, bounds.right];
  const yEdges = [bounds.top, ...norm.yLines, bounds.bottom];
  const rowLabels = getEffectiveRowLabels(norm);
  const colLabels = getEffectiveColLabels(norm);
  const cells: GridCellRect[] = [];

  for (let r = 0; r < rowLabels.length; r += 1) {
    const rowLabel = rowLabels[r];
    for (let c = 0; c < colLabels.length; c += 1) {
      const colLabel = colLabels[c];
      cells.push({
        zone: `${rowLabel}${colLabel}`,
        rowLabel,
        colLabel,
        rowIndex: r,
        colIndex: c,
        x: xEdges[c],
        y: yEdges[r],
        width: xEdges[c + 1] - xEdges[c],
        height: yEdges[r + 1] - yEdges[r],
      });
    }
  }
  return cells;
}

export function resolvePointZone(
  grid: PageGridConfig | null | undefined,
  x: number,
  y: number,
): string | null {
  if (!grid) return null;
  if (grid.xLines.length === 0 && grid.yLines.length === 0) return null;
  const norm = normalizePageGrid(grid);
  const rowLabels = getEffectiveRowLabels(norm);
  const colLabels = getEffectiveColLabels(norm);

  let colIdx = 0;
  while (colIdx < norm.xLines.length && x >= norm.xLines[colIdx]) {
    colIdx += 1;
  }
  let rowIdx = 0;
  while (rowIdx < norm.yLines.length && y >= norm.yLines[rowIdx]) {
    rowIdx += 1;
  }

  return `${rowLabels[rowIdx]}${colLabels[colIdx]}`;
}

export function resolveMarkerZone(
  marker: MarkerPosition | null | undefined,
  pageGrids: readonly PageGridConfig[] | undefined,
): string | null {
  if (!marker || !pageGrids || pageGrids.length === 0) return null;
  const grid = pageGrids.find((g) => g.page === marker.page);
  if (!grid) return null;
  const cx = marker.x + marker.width / 2;
  const cy = marker.y + marker.height / 2;
  return resolvePointZone(grid, cx, cy);
}

export function formatMarkerLocation(
  marker: MarkerPosition | null | undefined,
  pageGrids?: readonly PageGridConfig[],
): string {
  if (!marker) return "";
  const zone = resolveMarkerZone(marker, pageGrids);
  return zone ? `P${marker.page}-${zone}` : `P${marker.page}`;
}

export function findGridCellRect(
  pageGrids: readonly PageGridConfig[] | undefined,
  page: number,
  zone: string,
): GridCellRect | null {
  if (!pageGrids) return null;
  const grid = pageGrids.find((g) => g.page === page);
  if (!grid) return null;
  const normalizedZone = zone.trim().toUpperCase();
  return (
    getGridCells(grid).find((c) => c.zone.toUpperCase() === normalizedZone) ??
    null
  );
}

interface BandTick {
  key: number;
  label: string;
  /** Coordinate along the grid axis (y for rows, x for cols) */
  axisPos: number;
  /** Coordinate perpendicular to the grid axis (x for rows, y for cols) */
  bandPos: number;
}

interface SequentialRun {
  sorted: BandTick[];
  ascending: boolean;
  edgeDistance: number;
}

function findBestRunInBand(
  ticks: BandTick[],
  edgeDistance: number,
): SequentialRun | null {
  if (ticks.length < 2) return null;
  // Sort by axisPos; if duplicate keys appear in the same band, keep the one closest to the band median
  const sorted = [...ticks].sort((a, b) => a.axisPos - b.axisPos);

  const findLongestMonotonic = (ascending: boolean): BandTick[] => {
    const n = sorted.length;
    const dp = new Array<number>(n).fill(1);
    const prev = new Array<number>(n).fill(-1);

    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < i; j += 1) {
        const diff = ascending
          ? sorted[i].key - sorted[j].key
          : sorted[j].key - sorted[i].key;
        const posGap = sorted[i].axisPos - sorted[j].axisPos;
        // Consecutive labels (diff 1, or 2 to allow ASME skipping I/O) with meaningful spacing
        if (diff >= 1 && diff <= 2 && posGap >= 0.03) {
          if (dp[j] + 1 > dp[i]) {
            dp[i] = dp[j] + 1;
            prev[i] = j;
          }
        }
      }
    }

    let bestEnd = 0;
    for (let i = 1; i < n; i += 1) {
      if (dp[i] > dp[bestEnd]) bestEnd = i;
    }
    const chain: BandTick[] = [];
    let cur = bestEnd;
    while (cur !== -1) {
      chain.push(sorted[cur]);
      cur = prev[cur];
    }
    chain.reverse();
    return chain;
  };

  const inc = findLongestMonotonic(true);
  const dec = findLongestMonotonic(false);
  const best = inc.length >= dec.length ? inc : dec;
  const ascending = inc.length >= dec.length;
  if (best.length < 2) return null;
  return { sorted: best, ascending, edgeDistance };
}

function selectBestBorderBand(
  ticks: BandTick[],
  edgeTarget: number,
): SequentialRun | null {
  if (ticks.length < 2) return null;
  const BAND_TOLERANCE = 0.02;
  const sortedByBand = [...ticks].sort((a, b) => a.bandPos - b.bandPos);

  const bands: BandTick[][] = [];
  for (const tick of sortedByBand) {
    const lastBand = bands[bands.length - 1];
    if (
      lastBand &&
      Math.abs(tick.bandPos - lastBand[0].bandPos) <= BAND_TOLERANCE
    ) {
      lastBand.push(tick);
    } else {
      bands.push([tick]);
    }
  }

  let best: SequentialRun | null = null;
  for (const band of bands) {
    const avgBandPos =
      band.reduce((sum, t) => sum + t.bandPos, 0) / band.length;
    const edgeDistance = Math.abs(avgBandPos - edgeTarget);
    const candidate = findBestRunInBand(band, edgeDistance);
    if (!candidate) continue;
    if (
      !best ||
      candidate.sorted.length > best.sorted.length ||
      (candidate.sorted.length === best.sorted.length &&
        candidate.edgeDistance < best.edgeDistance)
    ) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Attempts to detect standard engineering drawing zone ticks (A..Z along left/right
 * borders, 1..20 along top/bottom borders) from normalized PDF text items.
 * Uses perpendicular band clustering so adjacent revision tables or notes do not
 * corrupt the border tick sequence.
 */
export function detectPageGridFromTextItems(
  page: number,
  items: readonly PdfBorderTextItem[],
): PageGridConfig | null {
  if (items.length === 0) return null;

  const EDGE_STRIP = 0.095;
  const leftLetters: BandTick[] = [];
  const rightLetters: BandTick[] = [];
  const topNumbers: BandTick[] = [];
  const bottomNumbers: BandTick[] = [];

  for (const item of items) {
    const raw = item.text.trim();
    if (!raw || raw.length > 2) continue;
    const cx = item.x + item.width / 2;
    const cy = item.y + item.height / 2;

    if (/^[A-Z]$/.test(raw) && cy > 0.02 && cy < 0.98) {
      const code = raw.charCodeAt(0) - 65;
      if (cx <= EDGE_STRIP) {
        leftLetters.push({ key: code, label: raw, axisPos: cy, bandPos: cx });
      } else if (cx >= 1 - EDGE_STRIP) {
        rightLetters.push({ key: code, label: raw, axisPos: cy, bandPos: cx });
      }
    } else if (/^([1-9]|1[0-9]|20)$/.test(raw) && cx > 0.02 && cx < 0.98) {
      const num = Number.parseInt(raw, 10);
      if (cy <= EDGE_STRIP) {
        topNumbers.push({ key: num, label: raw, axisPos: cx, bandPos: cy });
      } else if (cy >= 1 - EDGE_STRIP) {
        bottomNumbers.push({ key: num, label: raw, axisPos: cx, bandPos: cy });
      }
    }
  }

  const leftRun = selectBestBorderBand(leftLetters, 0);
  const rightRun = selectBestBorderBand(rightLetters, 1);
  const rowRun =
    leftRun && rightRun
      ? leftRun.sorted.length >= rightRun.sorted.length
        ? leftRun
        : rightRun
      : leftRun ?? rightRun;

  const topRun = selectBestBorderBand(topNumbers, 0);
  const bottomRun = selectBestBorderBand(bottomNumbers, 1);
  const colRun =
    topRun && bottomRun
      ? topRun.sorted.length >= bottomRun.sorted.length
        ? topRun
        : bottomRun
      : topRun ?? bottomRun;

  if (!rowRun && !colRun) return null;

  const yLines: number[] = [];
  if (rowRun) {
    for (let i = 0; i < rowRun.sorted.length - 1; i += 1) {
      yLines.push((rowRun.sorted[i].axisPos + rowRun.sorted[i + 1].axisPos) / 2);
    }
  }

  const xLines: number[] = [];
  if (colRun) {
    for (let i = 0; i < colRun.sorted.length - 1; i += 1) {
      xLines.push((colRun.sorted[i].axisPos + colRun.sorted[i + 1].axisPos) / 2);
    }
  }

  if (xLines.length === 0 && yLines.length === 0) return null;

  const rowDirection: GridRowDirection = rowRun
    ? rowRun.ascending
      ? "top_to_bottom"
      : "bottom_to_top"
    : "top_to_bottom";
  const colDirection: GridColDirection = colRun
    ? colRun.ascending
      ? "left_to_right"
      : "right_to_left"
    : "left_to_right";

  // Preserve exact detected border labels if they differ from standard sequential defaults (e.g., skipping I/O)
  const detectedRowLabels = rowRun ? rowRun.sorted.map((t) => t.label) : undefined;
  const defaultRowLabels = getDefaultRowLabels(yLines.length + 1, rowDirection);
  const needsCustomRowLabels =
    detectedRowLabels &&
    detectedRowLabels.some((l, i) => l !== defaultRowLabels[i]);

  const detectedColLabels = colRun ? colRun.sorted.map((t) => t.label) : undefined;
  const defaultColLabels = getDefaultColLabels(xLines.length + 1, colDirection);
  const needsCustomColLabels =
    detectedColLabels &&
    detectedColLabels.some((l, i) => l !== defaultColLabels[i]);

  return normalizePageGrid({
    page,
    xLines,
    yLines,
    rowDirection,
    colDirection,
    ...(needsCustomRowLabels ? { rowLabels: detectedRowLabels } : {}),
    ...(needsCustomColLabels ? { colLabels: detectedColLabels } : {}),
  });
}
