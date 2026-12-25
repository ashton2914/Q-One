import type { MarkerPosition, MetrologyFigure } from "../types/project";
import { clamp01, clampBatchMoveDelta } from "./coordinates";
import {
  recomputeAssociatedGeometry,
  translateFigureSelection,
} from "./metrologyGeometry";

export type ScaleHandle = "nw" | "ne" | "sw" | "se";

export interface GroupBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DrawingTransformItem {
  id: string;
  isPoint: boolean;
  marker: MarkerPosition;
}

export interface ScaleFactorResult {
  anchorX: number;
  anchorY: number;
  scaleX: number;
  scaleY: number;
}

const DEFAULT_MIN_SPAN = 0.008;
const DEFAULT_MIN_RADIUS = 0.003;

/**
 * Computes the combined normalized [0..1] bounding box for 1 or more selected
 * Drawing annotation markers (boxes and/or points).
 */
export function computeDrawingGroupBounds(
  items: readonly DrawingTransformItem[],
): GroupBounds | null {
  if (items.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const item of items) {
    const x1 = clamp01(item.marker.x);
    const y1 = clamp01(item.marker.y);
    const x2 = item.isPoint
      ? x1
      : clamp01(item.marker.x + Math.max(0, item.marker.width));
    const y2 = item.isPoint
      ? y1
      : clamp01(item.marker.y + Math.max(0, item.marker.height));
    minX = Math.min(minX, x1);
    minY = Math.min(minY, y1);
    maxX = Math.max(maxX, x2);
    maxY = Math.max(maxY, y2);
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

/**
 * Returns true when a group's bounding box has non-zero extent on at least one
 * axis, meaning corner scale handles can meaningfully resize it.
 */
export function canScaleGroupBounds(bounds: GroupBounds): boolean {
  return bounds.width > 1e-6 || bounds.height > 1e-6;
}

/**
 * Translates a group of Drawing markers by (dx, dy) while clamping all
 * markers to [0, 1] page bounds and preserving relative offsets.
 */
export function translateDrawingMarkers(
  items: readonly DrawingTransformItem[],
  dx: number,
  dy: number,
): Array<{ id: string; marker: MarkerPosition }> {
  if (items.length === 0) return [];
  const clamped = clampBatchMoveDelta(
    items.map((item) => ({
      x: item.marker.x,
      y: item.marker.y,
      width: item.isPoint ? 0 : item.marker.width,
      height: item.isPoint ? 0 : item.marker.height,
    })),
    dx,
    dy,
  );
  return items.map((item) => ({
    id: item.id,
    marker: {
      ...item.marker,
      x: clamp01(item.marker.x + clamped.dx),
      y: clamp01(item.marker.y + clamped.dy),
    },
  }));
}

/**
 * Computes opposite-corner anchor and per-axis scale factors for a corner drag.
 * Clamps target corner to [0, 1] and enforces a minimum span when the initial
 * bounds have non-zero size along that axis.
 */
export function computeCornerScaleFactors(
  bounds: GroupBounds,
  handle: ScaleHandle,
  targetCorner: { x: number; y: number },
  minSpan = DEFAULT_MIN_SPAN,
): ScaleFactorResult {
  const dragLeft = handle === "nw" || handle === "sw";
  const dragTop = handle === "nw" || handle === "ne";

  const anchorX = dragLeft ? bounds.x + bounds.width : bounds.x;
  const anchorY = dragTop ? bounds.y + bounds.height : bounds.y;

  const targetX = clamp01(targetCorner.x);
  const targetY = clamp01(targetCorner.y);

  let scaleX = 1;
  if (bounds.width > 1e-6) {
    if (dragLeft) {
      const maxLeft = Math.max(0, anchorX - minSpan);
      const nextLeft = Math.min(targetX, maxLeft);
      const nextW = Math.max(0, anchorX - nextLeft);
      scaleX = nextW > 0 ? nextW / bounds.width : 1;
    } else {
      const minRight = Math.min(1, anchorX + minSpan);
      const nextRight = Math.max(targetX, minRight);
      const nextW = Math.max(0, nextRight - anchorX);
      scaleX = nextW > 0 ? nextW / bounds.width : 1;
    }
  }

  let scaleY = 1;
  if (bounds.height > 1e-6) {
    if (dragTop) {
      const maxTop = Math.max(0, anchorY - minSpan);
      const nextTop = Math.min(targetY, maxTop);
      const nextH = Math.max(0, anchorY - nextTop);
      scaleY = nextH > 0 ? nextH / bounds.height : 1;
    } else {
      const minBottom = Math.min(1, anchorY + minSpan);
      const nextBottom = Math.max(targetY, minBottom);
      const nextH = Math.max(0, nextBottom - anchorY);
      scaleY = nextH > 0 ? nextH / bounds.height : 1;
    }
  }

  return { anchorX, anchorY, scaleX, scaleY };
}

/**
 * Scales a group of Drawing markers from a corner handle relative to the
 * opposite corner anchor, clamping all coordinates to [0, 1].
 */
export function scaleDrawingMarkers(
  items: readonly DrawingTransformItem[],
  bounds: GroupBounds,
  handle: ScaleHandle,
  targetCorner: { x: number; y: number },
  options?: { minSpan?: number; minBoxSize?: number },
): Array<{ id: string; marker: MarkerPosition }> {
  if (items.length === 0) return [];
  const minSpan = options?.minSpan ?? DEFAULT_MIN_SPAN;
  const minBoxSize = options?.minBoxSize ?? DEFAULT_MIN_SPAN;
  const { anchorX, anchorY, scaleX, scaleY } = computeCornerScaleFactors(
    bounds,
    handle,
    targetCorner,
    minSpan,
  );

  return items.map((item) => {
    const rawX = anchorX + (item.marker.x - anchorX) * scaleX;
    const rawY = anchorY + (item.marker.y - anchorY) * scaleY;

    if (item.isPoint) {
      return {
        id: item.id,
        marker: {
          ...item.marker,
          x: clamp01(rawX),
          y: clamp01(rawY),
        },
      };
    }

    const nextW = Math.min(1, Math.max(minBoxSize, item.marker.width * scaleX));
    const nextH = Math.min(1, Math.max(minBoxSize, item.marker.height * scaleY));
    const nextX = Math.min(Math.max(0, rawX), 1 - nextW);
    const nextY = Math.min(Math.max(0, rawY), 1 - nextH);

    return {
      id: item.id,
      marker: {
        ...item.marker,
        x: nextX,
        y: nextY,
        width: nextW,
        height: nextH,
      },
    };
  });
}

/**
 * Computes the combined normalized [0..1] bounding box for selected MTD
 * figure overlays (points, lines, circles, ellipses).
 */
export function computeMetrologyGroupBounds(
  figure: MetrologyFigure,
  selectedKeys: ReadonlySet<string>,
): GroupBounds | null {
  if (selectedKeys.size === 0) return null;

  const pointsById = new Map(figure.points.map((p) => [p.id, p]));
  const linesById = new Map(figure.lines.map((l) => [l.id, l]));
  const circlesById = new Map((figure.circles ?? []).map((c) => [c.id, c]));
  const ellipsesById = new Map((figure.ellipses ?? []).map((e) => [e.id, e]));
  const planesById = new Map((figure.planes ?? []).map((p) => [p.id, p]));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  const expand = (x: number, y: number) => {
    const cx = clamp01(x);
    const cy = clamp01(y);
    minX = Math.min(minX, cx);
    minY = Math.min(minY, cy);
    maxX = Math.max(maxX, cx);
    maxY = Math.max(maxY, cy);
    count += 1;
  };

  for (const key of selectedKeys) {
    if (key.startsWith("point:")) {
      const pt = pointsById.get(key.slice("point:".length));
      if (pt) expand(pt.x, pt.y);
    } else if (key.startsWith("line:")) {
      const ln = linesById.get(key.slice("line:".length));
      if (ln) {
        expand(ln.x1, ln.y1);
        expand(ln.x2, ln.y2);
      }
    } else if (key.startsWith("circle:")) {
      const c = circlesById.get(key.slice("circle:".length));
      if (c) {
        expand(c.cx - c.rx, c.cy - c.ry);
        expand(c.cx + c.rx, c.cy + c.ry);
      }
    } else if (key.startsWith("ellipse:")) {
      const el = ellipsesById.get(key.slice("ellipse:".length));
      if (el) {
        const rad = (el.rotationDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const halfW = Math.hypot(el.rx * cos, el.ry * sin);
        const halfH = Math.hypot(el.rx * sin, el.ry * cos);
        expand(el.cx - halfW, el.cy - halfH);
        expand(el.cx + halfW, el.cy + halfH);
      }
    } else if (key.startsWith("plane:")) {
      const pl = planesById.get(key.slice("plane:".length));
      if (pl) {
        for (const v of pl.vertices) {
          expand(v.x, v.y);
        }
      }
    }
  }

  if (count === 0) return null;
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

/**
 * Translates selected MTD figure overlays by (dx, dy), clamping to [0, 1]
 * and recomputing derived geometry.
 */
export function translateMetrologyGroup(
  figure: MetrologyFigure,
  selectedKeys: ReadonlySet<string>,
  dx: number,
  dy: number,
  aspect = 1,
): MetrologyFigure {
  return translateFigureSelection(figure, selectedKeys, dx, dy, aspect);
}

/**
 * Scales selected MTD figure overlays from a corner handle relative to the
 * opposite corner anchor, clamping to [0, 1] and recomputing derived geometry.
 */
export function scaleMetrologyGroup(
  figure: MetrologyFigure,
  selectedKeys: ReadonlySet<string>,
  bounds: GroupBounds,
  handle: ScaleHandle,
  targetCorner: { x: number; y: number },
  aspect = 1,
  options?: { minSpan?: number; minRadius?: number },
): MetrologyFigure {
  if (selectedKeys.size === 0) return figure;

  const minSpan = options?.minSpan ?? DEFAULT_MIN_SPAN;
  const minRadius = options?.minRadius ?? DEFAULT_MIN_RADIUS;
  const { anchorX, anchorY, scaleX, scaleY } = computeCornerScaleFactors(
    bounds,
    handle,
    targetCorner,
    minSpan,
  );

  if (Math.abs(scaleX - 1) < 1e-9 && Math.abs(scaleY - 1) < 1e-9) {
    return figure;
  }

  const linesById = new Map(figure.lines.map((l) => [l.id, l]));
  const circlesById = new Map((figure.circles ?? []).map((c) => [c.id, c]));
  const ellipsesById = new Map((figure.ellipses ?? []).map((e) => [e.id, e]));
  const planesById = new Map((figure.planes ?? []).map((p) => [p.id, p]));

  const scalePointIds = new Set<string>();
  const scaleStandaloneLineIds = new Set<string>();
  const scaleStandaloneCircleIds = new Set<string>();
  const scaleStandaloneEllipseIds = new Set<string>();
  const scaleStandalonePlaneIds = new Set<string>();
  const visitedLineIds = new Set<string>();

  const collectFromLine = (lineId: string) => {
    if (visitedLineIds.has(lineId)) return;
    visitedLineIds.add(lineId);
    const line = linesById.get(lineId);
    if (!line) return;
    if (line.sourcePointIds && line.sourcePointIds.length > 0) {
      for (const pid of line.sourcePointIds) scalePointIds.add(pid);
    }
    if (line.sourceLineIds && line.sourceLineIds.length > 0) {
      for (const lid of line.sourceLineIds) collectFromLine(lid);
    }
    if (!line.sourcePointIds?.length && !line.sourceLineIds?.length) {
      scaleStandaloneLineIds.add(line.id);
    }
  };

  for (const key of selectedKeys) {
    if (key.startsWith("point:")) {
      scalePointIds.add(key.slice("point:".length));
    } else if (key.startsWith("line:")) {
      collectFromLine(key.slice("line:".length));
    } else if (key.startsWith("circle:")) {
      const id = key.slice("circle:".length);
      const circle = circlesById.get(id);
      if (circle?.sourcePointIds?.length) {
        for (const pid of circle.sourcePointIds) scalePointIds.add(pid);
      } else if (circle) {
        scaleStandaloneCircleIds.add(id);
      }
    } else if (key.startsWith("ellipse:")) {
      const id = key.slice("ellipse:".length);
      const el = ellipsesById.get(id);
      if (el?.sourcePointIds?.length) {
        for (const pid of el.sourcePointIds) scalePointIds.add(pid);
      } else if (el) {
        scaleStandaloneEllipseIds.add(id);
      }
    } else if (key.startsWith("plane:")) {
      const id = key.slice("plane:".length);
      const pl = planesById.get(id);
      if (pl?.sourcePointIds?.length) {
        for (const pid of pl.sourcePointIds) scalePointIds.add(pid);
      } else if (pl) {
        scaleStandalonePlaneIds.add(id);
      }
    }
  }

  const scaleCoordX = (x: number) => clamp01(anchorX + (x - anchorX) * scaleX);
  const scaleCoordY = (y: number) => clamp01(anchorY + (y - anchorY) * scaleY);

  const nextFig: MetrologyFigure = {
    ...figure,
    points: figure.points.map((pt) =>
      scalePointIds.has(pt.id)
        ? { ...pt, x: scaleCoordX(pt.x), y: scaleCoordY(pt.y) }
        : pt,
    ),
    lines: figure.lines.map((ln) =>
      scaleStandaloneLineIds.has(ln.id)
        ? {
            ...ln,
            x1: scaleCoordX(ln.x1),
            y1: scaleCoordY(ln.y1),
            x2: scaleCoordX(ln.x2),
            y2: scaleCoordY(ln.y2),
          }
        : ln,
    ),
    ...(figure.circles
      ? {
          circles: figure.circles.map((c) =>
            scaleStandaloneCircleIds.has(c.id)
              ? {
                  ...c,
                  cx: scaleCoordX(c.cx),
                  cy: scaleCoordY(c.cy),
                  rx: Math.min(0.5, Math.max(minRadius, c.rx * scaleX)),
                  ry: Math.min(0.5, Math.max(minRadius, c.ry * scaleY)),
                }
              : c,
          ),
        }
      : {}),
    ...(figure.ellipses
      ? {
          ellipses: figure.ellipses.map((el) =>
            scaleStandaloneEllipseIds.has(el.id)
              ? {
                  ...el,
                  cx: scaleCoordX(el.cx),
                  cy: scaleCoordY(el.cy),
                  rx: Math.min(0.5, Math.max(minRadius, el.rx * scaleX)),
                  ry: Math.min(0.5, Math.max(minRadius, el.ry * scaleY)),
                }
              : el,
          ),
        }
      : {}),
    ...(figure.planes
      ? {
          planes: figure.planes.map((pl) =>
            scaleStandalonePlaneIds.has(pl.id)
              ? {
                  ...pl,
                  vertices: pl.vertices.map((v) => ({
                    x: scaleCoordX(v.x),
                    y: scaleCoordY(v.y),
                  })),
                }
              : pl,
          ),
        }
      : {}),
  };

  return recomputeAssociatedGeometry(nextFig, aspect);
}
