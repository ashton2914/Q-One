import type {
  MetrologyAuxLine,
  MetrologyCircle,
  MetrologyEllipse,
  MetrologyFigure,
  MetrologyFigureFrame,
  MetrologyFigureView,
  MetrologyPlane,
  MetrologyPlaneVertex,
  MetrologyPoint,
} from "../types/project";

interface Point2D {
  x: number;
  y: number;
}

function safeAspect(aspect: number): number {
  return Number.isFinite(aspect) && aspect > 0.05 ? aspect : 1;
}

function toAspectSpace(p: Point2D, aspect: number): Point2D {
  return { x: p.x * aspect, y: p.y };
}

function fromAspectSpace(p: Point2D, aspect: number): Point2D {
  return { x: p.x / aspect, y: p.y };
}

export function fitLineFromPoints(
  points: readonly Point2D[],
  aspect = 1,
): { x1: number; y1: number; x2: number; y2: number } | null {
  if (points.length < 2) return null;
  const a = safeAspect(aspect);
  const pts = points.map((p) => toAspectSpace(p, a));

  if (pts.length === 2) {
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    if (Math.hypot(dx, dy) < 1e-6) return null;
    return { x1: points[0].x, y1: points[0].y, x2: points[1].x, y2: points[1].y };
  }

  let meanX = 0;
  let meanY = 0;
  for (const p of pts) {
    meanX += p.x;
    meanY += p.y;
  }
  meanX /= pts.length;
  meanY /= pts.length;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);

  let minT = Infinity;
  let maxT = -Infinity;
  for (const p of pts) {
    const t = (p.x - meanX) * ux + (p.y - meanY) * uy;
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
  }

  if (maxT - minT < 1e-6) return null;

  const p1 = fromAspectSpace(
    { x: meanX + minT * ux, y: meanY + minT * uy },
    a,
  );
  const p2 = fromAspectSpace(
    { x: meanX + maxT * ux, y: meanY + maxT * uy },
    a,
  );
  return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
}

function fitExactCircumcircle(
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
): { cx: number; cy: number; r: number } | null {
  const d =
    2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-9) return null;

  const p1Sq = p1.x * p1.x + p1.y * p1.y;
  const p2Sq = p2.x * p2.x + p2.y * p2.y;
  const p3Sq = p3.x * p3.x + p3.y * p3.y;

  const cx =
    (p1Sq * (p2.y - p3.y) + p2Sq * (p3.y - p1.y) + p3Sq * (p1.y - p2.y)) / d;
  const cy =
    (p1Sq * (p3.x - p2.x) + p2Sq * (p1.x - p3.x) + p3Sq * (p2.x - p1.x)) / d;
  const r = Math.hypot(p1.x - cx, p1.y - cy);
  if (!Number.isFinite(r) || r < 1e-5 || r > 10) return null;
  return { cx, cy, r };
}

export function fitCircleFromPoints(
  points: readonly Point2D[],
  aspect = 1,
): { cx: number; cy: number; rx: number; ry: number } | null {
  if (points.length < 3) return null;
  const a = safeAspect(aspect);
  const pts = points.map((p) => toAspectSpace(p, a));

  let fitted: { cx: number; cy: number; r: number } | null = null;
  if (pts.length === 3) {
    fitted = fitExactCircumcircle(pts[0], pts[1], pts[2]);
  } else {
    // Kasa algebraic least-squares circle fit (centered for numerical stability)
    let meanX = 0;
    let meanY = 0;
    for (const p of pts) {
      meanX += p.x;
      meanY += p.y;
    }
    meanX /= pts.length;
    meanY /= pts.length;

    let suu = 0;
    let suv = 0;
    let svv = 0;
    let suuu = 0;
    let svvv = 0;
    let suvv = 0;
    let svuu = 0;

    for (const p of pts) {
      const u = p.x - meanX;
      const v = p.y - meanY;
      const u2 = u * u;
      const v2 = v * v;
      suu += u2;
      svv += v2;
      suv += u * v;
      suuu += u2 * u;
      svvv += v2 * v;
      suvv += u * v2;
      svuu += v * u2;
    }

    const det = suu * svv - suv * suv;
    if (Math.abs(det) < 1e-10) return null;

    const rhs1 = 0.5 * (suuu + suvv);
    const rhs2 = 0.5 * (svvv + svuu);
    const uc = (rhs1 * svv - rhs2 * suv) / det;
    const vc = (suu * rhs2 - suv * rhs1) / det;

    const cx = meanX + uc;
    const cy = meanY + vc;
    let rSqSum = 0;
    for (const p of pts) {
      rSqSum += (p.x - cx) * (p.x - cx) + (p.y - cy) * (p.y - cy);
    }
    const r = Math.sqrt(rSqSum / pts.length);
    if (Number.isFinite(r) && r >= 1e-5 && r <= 10) {
      fitted = { cx, cy, r };
    }
  }

  if (!fitted) return null;
  const center = fromAspectSpace({ x: fitted.cx, y: fitted.cy }, a);
  return {
    cx: center.x,
    cy: center.y,
    rx: fitted.r / a,
    ry: fitted.r,
  };
}

export function fitEllipseFromPoints(
  points: readonly Point2D[],
  aspect = 1,
): {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rotationDeg: number;
} | null {
  if (points.length < 4) return null;
  const a = safeAspect(aspect);
  const pts = points.map((p) => toAspectSpace(p, a));

  let meanX = 0;
  let meanY = 0;
  for (const p of pts) {
    meanX += p.x;
    meanY += p.y;
  }
  meanX /= pts.length;
  meanY /= pts.length;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  const angleRad = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);

  let sumU2 = 0;
  let sumV2 = 0;
  let maxU = 0;
  let maxV = 0;
  for (const p of pts) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    const u = dx * cos + dy * sin;
    const v = -dx * sin + dy * cos;
    sumU2 += u * u;
    sumV2 += v * v;
    if (Math.abs(u) > maxU) maxU = Math.abs(u);
    if (Math.abs(v) > maxV) maxV = Math.abs(v);
  }

  // RMS radius * sqrt(2) matches an ellipse sampled uniformly around its perimeter
  const rxAsp = Math.max(Math.sqrt((2 * sumU2) / pts.length), maxU * 0.85, 0.005);
  const ryAsp = Math.max(Math.sqrt((2 * sumV2) / pts.length), maxV * 0.85, 0.005);

  const center = fromAspectSpace({ x: meanX, y: meanY }, a);
  return {
    cx: center.x,
    cy: center.y,
    rx: rxAsp / a,
    ry: ryAsp,
    rotationDeg: (angleRad * 180) / Math.PI,
  };
}

export interface MidlineExtents {
  startOffset?: number;
  endOffset?: number;
}

function resolveMidlineLinesBasis(
  lineA: { x1: number; y1: number; x2: number; y2: number },
  lineB: { x1: number; y1: number; x2: number; y2: number },
  aspect: number,
): {
  midX: number;
  midY: number;
  dirX: number;
  dirY: number;
  defaultHalfLen: number;
} | null {
  const a1 = toAspectSpace({ x: lineA.x1, y: lineA.y1 }, aspect);
  const a2 = toAspectSpace({ x: lineA.x2, y: lineA.y2 }, aspect);
  const b1 = toAspectSpace({ x: lineB.x1, y: lineB.y1 }, aspect);
  const b2 = toAspectSpace({ x: lineB.x2, y: lineB.y2 }, aspect);

  const dAx = a2.x - a1.x;
  const dAy = a2.y - a1.y;
  const lenA = Math.hypot(dAx, dAy);
  if (lenA < 1e-6) return null;

  const dBx = b2.x - b1.x;
  const dBy = b2.y - b1.y;
  const lenB = Math.hypot(dBx, dBy);
  if (lenB < 1e-6) return null;

  const uAx = dAx / lenA;
  const uAy = dAy / lenA;
  let uBx = dBx / lenB;
  let uBy = dBy / lenB;

  if (uAx * uBx + uAy * uBy < 0) {
    uBx = -uBx;
    uBy = -uBy;
  }

  let dirX = uAx + uBx;
  let dirY = uAy + uBy;
  const dirLen = Math.hypot(dirX, dirY);
  if (dirLen < 1e-6) {
    dirX = uAx;
    dirY = uAy;
  } else {
    dirX /= dirLen;
    dirY /= dirLen;
  }

  const midX = ((a1.x + a2.x) / 2 + (b1.x + b2.x) / 2) / 2;
  const midY = ((a1.y + a2.y) / 2 + (b1.y + b2.y) / 2) / 2;
  const defaultHalfLen = (lenA + lenB) / 4;
  return { midX, midY, dirX, dirY, defaultHalfLen };
}

function resolveMidlinePointsBasis(
  pointA: Point2D,
  pointB: Point2D,
  aspect: number,
): {
  midX: number;
  midY: number;
  dirX: number;
  dirY: number;
  defaultHalfLen: number;
} | null {
  const pa = toAspectSpace(pointA, aspect);
  const pb = toAspectSpace(pointB, aspect);

  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;

  return {
    midX: (pa.x + pb.x) / 2,
    midY: (pa.y + pb.y) / 2,
    dirX: -dy / len,
    dirY: dx / len,
    defaultHalfLen: Math.max(0.03, Math.min(0.25, len / 2)),
  };
}

export function constructMidlineFromLines(
  lineA: { x1: number; y1: number; x2: number; y2: number },
  lineB: { x1: number; y1: number; x2: number; y2: number },
  aspect = 1,
  extents?: MidlineExtents,
): { x1: number; y1: number; x2: number; y2: number } | null {
  const a = safeAspect(aspect);
  const basis = resolveMidlineLinesBasis(lineA, lineB, a);
  if (!basis) return null;

  const startOff = extents?.startOffset ?? -basis.defaultHalfLen;
  const endOff = extents?.endOffset ?? basis.defaultHalfLen;

  const p1 = fromAspectSpace(
    {
      x: basis.midX + basis.dirX * startOff,
      y: basis.midY + basis.dirY * startOff,
    },
    a,
  );
  const p2 = fromAspectSpace(
    {
      x: basis.midX + basis.dirX * endOff,
      y: basis.midY + basis.dirY * endOff,
    },
    a,
  );
  return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
}

export function constructMidlineFromPoints(
  pointA: Point2D,
  pointB: Point2D,
  aspect = 1,
  extents?: MidlineExtents,
): { x1: number; y1: number; x2: number; y2: number } | null {
  const a = safeAspect(aspect);
  const basis = resolveMidlinePointsBasis(pointA, pointB, a);
  if (!basis) return null;

  const startOff = extents?.startOffset ?? -basis.defaultHalfLen;
  const endOff = extents?.endOffset ?? basis.defaultHalfLen;

  const p1 = fromAspectSpace(
    {
      x: basis.midX + basis.dirX * startOff,
      y: basis.midY + basis.dirY * startOff,
    },
    a,
  );
  const p2 = fromAspectSpace(
    {
      x: basis.midX + basis.dirX * endOff,
      y: basis.midY + basis.dirY * endOff,
    },
    a,
  );
  return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
}

function segmentsIntersectProperly(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D,
): boolean {
  const cross = (p: Point2D, q: Point2D, r: Point2D) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return (
    ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) &&
    ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9))
  );
}

function isSimplePolygon(pts: readonly Point2D[]): boolean {
  const n = pts.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (segmentsIntersectProperly(a, b, c, d)) return false;
    }
  }
  return true;
}

function polygonArea(pts: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

export function buildPlanePolygonFromPoints(
  points: readonly Point2D[],
  aspect = 1,
  preserveOrderIfSimple = false,
): MetrologyPlaneVertex[] | null {
  if (points.length < 3) return null;
  const a = safeAspect(aspect);
  const aspPts = points.map((p, idx) => ({ ...toAspectSpace(p, a), orig: points[idx] }));

  let ordered = aspPts;
  if (!preserveOrderIfSimple || !isSimplePolygon(aspPts)) {
    let cx = 0;
    let cy = 0;
    for (const p of aspPts) {
      cx += p.x;
      cy += p.y;
    }
    cx /= aspPts.length;
    cy /= aspPts.length;
    ordered = [...aspPts].sort(
      (p1, p2) =>
        Math.atan2(p1.y - cy, p1.x - cx) - Math.atan2(p2.y - cy, p2.x - cx),
    );
  }

  if (polygonArea(ordered) < 1e-6) {
    return null;
  }
  return ordered.map((p) => ({ x: p.orig.x, y: p.orig.y }));
}

export function getPlaneCentroid(
  vertices: readonly MetrologyPlaneVertex[],
): Point2D {
  if (vertices.length === 0) return { x: 0.5, y: 0.5 };
  let sx = 0;
  let sy = 0;
  for (const v of vertices) {
    sx += v.x;
    sy += v.y;
  }
  return { x: sx / vertices.length, y: sy / vertices.length };
}

export function recomputeAssociatedGeometry(
  figure: MetrologyFigure,
  aspect = 1,
): MetrologyFigure {
  const a = safeAspect(aspect);
  const pointsById = new Map<string, MetrologyPoint>(
    figure.points.map((p) => [p.id, p]),
  );

  // Pass 1: Recompute point-driven lines (fit_line, midline_points)
  const pass1Lines: MetrologyAuxLine[] = figure.lines.map((line) => {
    if (
      line.constructionKind === "fit_line" &&
      line.sourcePointIds &&
      line.sourcePointIds.length >= 2
    ) {
      const srcPts = line.sourcePointIds
        .map((id) => pointsById.get(id))
        .filter((p): p is MetrologyPoint => Boolean(p));
      if (srcPts.length >= 2) {
        const fitted = fitLineFromPoints(srcPts, a);
        if (fitted) {
          return { ...line, ...fitted };
        }
      } else {
        return { ...line, constructionKind: "segment", sourcePointIds: undefined };
      }
    }

    if (
      line.constructionKind === "midline_points" &&
      line.sourcePointIds &&
      line.sourcePointIds.length === 2
    ) {
      const pA = pointsById.get(line.sourcePointIds[0]);
      const pB = pointsById.get(line.sourcePointIds[1]);
      if (pA && pB) {
        const mid = constructMidlineFromPoints(pA, pB, a, {
          startOffset: line.startOffset,
          endOffset: line.endOffset,
        });
        if (mid) {
          return { ...line, ...mid };
        }
      } else {
        return { ...line, constructionKind: "segment", sourcePointIds: undefined };
      }
    }

    return line;
  });

  // Pass 2: Recompute line-driven midlines (midline_lines)
  const linesById = new Map<string, MetrologyAuxLine>(
    pass1Lines.map((l) => [l.id, l]),
  );
  const nextLines: MetrologyAuxLine[] = pass1Lines.map((line) => {
    if (
      line.constructionKind === "midline_lines" &&
      line.sourceLineIds &&
      line.sourceLineIds.length === 2
    ) {
      const lA = linesById.get(line.sourceLineIds[0]);
      const lB = linesById.get(line.sourceLineIds[1]);
      if (lA && lB) {
        const mid = constructMidlineFromLines(lA, lB, a, {
          startOffset: line.startOffset,
          endOffset: line.endOffset,
        });
        if (mid) {
          return { ...line, ...mid };
        }
      } else {
        return { ...line, constructionKind: "segment", sourceLineIds: undefined };
      }
    }
    return line;
  });

  // Recompute circles
  const nextCircles: MetrologyCircle[] = (figure.circles ?? []).map((circle) => {
    if (!circle.sourcePointIds || circle.sourcePointIds.length < 3) {
      return circle;
    }
    const srcPts = circle.sourcePointIds
      .map((id) => pointsById.get(id))
      .filter((p): p is MetrologyPoint => Boolean(p));
    if (srcPts.length < 3) {
      return { ...circle, sourcePointIds: undefined };
    }
    const fitted = fitCircleFromPoints(srcPts, a);
    return fitted ? { ...circle, ...fitted } : circle;
  });

  // Recompute ellipses
  const nextEllipses: MetrologyEllipse[] = (figure.ellipses ?? []).map(
    (ellipse) => {
      if (!ellipse.sourcePointIds || ellipse.sourcePointIds.length < 4) {
        return ellipse;
      }
      const srcPts = ellipse.sourcePointIds
        .map((id) => pointsById.get(id))
        .filter((p): p is MetrologyPoint => Boolean(p));
      if (srcPts.length < 4) {
        return { ...ellipse, sourcePointIds: undefined };
      }
      const fitted = fitEllipseFromPoints(srcPts, a);
      return fitted ? { ...ellipse, ...fitted } : ellipse;
    },
  );

  // Recompute planes
  const nextPlanes: MetrologyPlane[] = (figure.planes ?? []).map((plane) => {
    if (!plane.sourcePointIds || plane.sourcePointIds.length < 3) {
      return plane;
    }
    const srcPts = plane.sourcePointIds
      .map((id) => pointsById.get(id))
      .filter((p): p is MetrologyPoint => Boolean(p));
    if (srcPts.length < 3) {
      return { ...plane, sourcePointIds: undefined };
    }
    const vertices = buildPlanePolygonFromPoints(srcPts, a, true);
    return vertices ? { ...plane, vertices } : plane;
  });

  return {
    ...figure,
    lines: nextLines,
    ...(figure.circles ? { circles: nextCircles } : {}),
    ...(figure.ellipses ? { ellipses: nextEllipses } : {}),
    ...(figure.planes ? { planes: nextPlanes } : {}),
  };
}

export function translateFigureSelection(
  figure: MetrologyFigure,
  selectedKeys: ReadonlySet<string>,
  dx: number,
  dy: number,
  aspect = 1,
): MetrologyFigure {
  if (selectedKeys.size === 0 || (dx === 0 && dy === 0)) {
    return figure;
  }

  const linesById = new Map(figure.lines.map((l) => [l.id, l]));
  const circlesById = new Map((figure.circles ?? []).map((c) => [c.id, c]));
  const ellipsesById = new Map((figure.ellipses ?? []).map((e) => [e.id, e]));
  const planesById = new Map((figure.planes ?? []).map((p) => [p.id, p]));

  const movePointIds = new Set<string>();
  const moveStandaloneLineIds = new Set<string>();
  const moveStandaloneCircleIds = new Set<string>();
  const moveStandaloneEllipseIds = new Set<string>();
  const moveStandalonePlaneIds = new Set<string>();
  const visitedLineIds = new Set<string>();

  const collectFromLine = (lineId: string) => {
    if (visitedLineIds.has(lineId)) return;
    visitedLineIds.add(lineId);
    const line = linesById.get(lineId);
    if (!line) return;
    if (line.sourcePointIds && line.sourcePointIds.length > 0) {
      for (const pid of line.sourcePointIds) movePointIds.add(pid);
    }
    if (line.sourceLineIds && line.sourceLineIds.length > 0) {
      for (const lid of line.sourceLineIds) collectFromLine(lid);
    }
    if (!line.sourcePointIds?.length && !line.sourceLineIds?.length) {
      moveStandaloneLineIds.add(line.id);
    }
  };

  for (const key of selectedKeys) {
    if (key.startsWith("point:")) {
      movePointIds.add(key.slice("point:".length));
    } else if (key.startsWith("line:")) {
      collectFromLine(key.slice("line:".length));
    } else if (key.startsWith("circle:")) {
      const id = key.slice("circle:".length);
      const circle = circlesById.get(id);
      if (circle?.sourcePointIds?.length) {
        for (const pid of circle.sourcePointIds) movePointIds.add(pid);
      } else if (circle) {
        moveStandaloneCircleIds.add(id);
      }
    } else if (key.startsWith("ellipse:")) {
      const id = key.slice("ellipse:".length);
      const el = ellipsesById.get(id);
      if (el?.sourcePointIds?.length) {
        for (const pid of el.sourcePointIds) movePointIds.add(pid);
      } else if (el) {
        moveStandaloneEllipseIds.add(id);
      }
    } else if (key.startsWith("plane:")) {
      const id = key.slice("plane:".length);
      const pl = planesById.get(id);
      if (pl?.sourcePointIds?.length) {
        for (const pid of pl.sourcePointIds) movePointIds.add(pid);
      } else if (pl) {
        moveStandalonePlaneIds.add(id);
      }
    }
  }

  // Clamp (dx, dy) across all moving coordinates so rigid geometry never distorts
  let minDx = -Infinity;
  let maxDx = Infinity;
  let minDy = -Infinity;
  let maxDy = Infinity;

  const constrainCoord = (x: number, y: number) => {
    minDx = Math.max(minDx, -x);
    maxDx = Math.min(maxDx, 1 - x);
    minDy = Math.max(minDy, -y);
    maxDy = Math.min(maxDy, 1 - y);
  };

  for (const pt of figure.points) {
    if (movePointIds.has(pt.id)) constrainCoord(pt.x, pt.y);
  }
  for (const ln of figure.lines) {
    if (moveStandaloneLineIds.has(ln.id)) {
      constrainCoord(ln.x1, ln.y1);
      constrainCoord(ln.x2, ln.y2);
    }
  }
  for (const c of figure.circles ?? []) {
    if (moveStandaloneCircleIds.has(c.id)) constrainCoord(c.cx, c.cy);
  }
  for (const el of figure.ellipses ?? []) {
    if (moveStandaloneEllipseIds.has(el.id)) constrainCoord(el.cx, el.cy);
  }
  for (const pl of figure.planes ?? []) {
    if (moveStandalonePlaneIds.has(pl.id)) {
      for (const v of pl.vertices) constrainCoord(v.x, v.y);
    }
  }

  const clampedDx =
    minDx <= maxDx ? Math.max(minDx, Math.min(maxDx, dx)) : 0;
  const clampedDy =
    minDy <= maxDy ? Math.max(minDy, Math.min(maxDy, dy)) : 0;

  if (clampedDx === 0 && clampedDy === 0) {
    return figure;
  }

  const nextFig: MetrologyFigure = {
    ...figure,
    points: figure.points.map((pt) =>
      movePointIds.has(pt.id)
        ? { ...pt, x: pt.x + clampedDx, y: pt.y + clampedDy }
        : pt,
    ),
    lines: figure.lines.map((ln) =>
      moveStandaloneLineIds.has(ln.id)
        ? {
            ...ln,
            x1: ln.x1 + clampedDx,
            y1: ln.y1 + clampedDy,
            x2: ln.x2 + clampedDx,
            y2: ln.y2 + clampedDy,
          }
        : ln,
    ),
    ...(figure.circles
      ? {
          circles: figure.circles.map((c) =>
            moveStandaloneCircleIds.has(c.id)
              ? { ...c, cx: c.cx + clampedDx, cy: c.cy + clampedDy }
              : c,
          ),
        }
      : {}),
    ...(figure.ellipses
      ? {
          ellipses: figure.ellipses.map((el) =>
            moveStandaloneEllipseIds.has(el.id)
              ? { ...el, cx: el.cx + clampedDx, cy: el.cy + clampedDy }
              : el,
          ),
        }
      : {}),
    ...(figure.planes
      ? {
          planes: figure.planes.map((pl) =>
            moveStandalonePlaneIds.has(pl.id)
              ? {
                  ...pl,
                  vertices: pl.vertices.map((v) => ({
                    x: v.x + clampedDx,
                    y: v.y + clampedDy,
                  })),
                }
              : pl,
          ),
        }
      : {}),
  };

  return recomputeAssociatedGeometry(nextFig, aspect);
}

export function adjustMidlineEndpointOffset(
  figure: MetrologyFigure,
  lineId: string,
  endpoint: 1 | 2,
  targetPoint: Point2D,
  aspect = 1,
): MetrologyFigure {
  const a = safeAspect(aspect);
  const line = figure.lines.find((l) => l.id === lineId);
  if (!line) return figure;

  let basis: ReturnType<typeof resolveMidlineLinesBasis> = null;
  if (
    line.constructionKind === "midline_lines" &&
    line.sourceLineIds?.length === 2
  ) {
    const lA = figure.lines.find((l) => l.id === line.sourceLineIds![0]);
    const lB = figure.lines.find((l) => l.id === line.sourceLineIds![1]);
    if (lA && lB) basis = resolveMidlineLinesBasis(lA, lB, a);
  } else if (
    line.constructionKind === "midline_points" &&
    line.sourcePointIds?.length === 2
  ) {
    const pA = figure.points.find((p) => p.id === line.sourcePointIds![0]);
    const pB = figure.points.find((p) => p.id === line.sourcePointIds![1]);
    if (pA && pB) basis = resolveMidlinePointsBasis(pA, pB, a);
  }

  if (!basis) return figure;

  const targetAsp = toAspectSpace(targetPoint, a);
  const proj =
    (targetAsp.x - basis.midX) * basis.dirX +
    (targetAsp.y - basis.midY) * basis.dirY;

  const currentStart = line.startOffset ?? -basis.defaultHalfLen;
  const currentEnd = line.endOffset ?? basis.defaultHalfLen;
  const minSpan = 0.02;

  const nextStart =
    endpoint === 1 ? Math.min(currentEnd - minSpan, proj) : currentStart;
  const nextEnd =
    endpoint === 2 ? Math.max(currentStart + minSpan, proj) : currentEnd;

  const nextFig: MetrologyFigure = {
    ...figure,
    lines: figure.lines.map((l) =>
      l.id === lineId
        ? { ...l, startOffset: nextStart, endOffset: nextEnd }
        : l,
    ),
  };

  return recomputeAssociatedGeometry(nextFig, a);
}

/**
 * Computes an updated figure view to bring normalized target point(s) into view
 * when any target falls outside the padded viewport. Returns `null` when all
 * targets are already comfortably visible or inputs are invalid.
 */
export function computeFocusViewForNormalizedPoints(params: {
  points: readonly { x: number; y: number }[];
  currentView: MetrologyFigureView;
  contentSize: { width: number; height: number };
  viewportSize: { width: number; height: number };
  baseScale: number;
  minZoom: number;
  maxZoom: number;
  marginRatio?: number;
}): MetrologyFigureView | null {
  const {
    points,
    currentView,
    contentSize,
    viewportSize,
    baseScale,
    minZoom,
    maxZoom,
    marginRatio = 0.12,
  } = params;
  if (
    points.length === 0 ||
    contentSize.width <= 0 ||
    contentSize.height <= 0 ||
    viewportSize.width <= 0 ||
    viewportSize.height <= 0 ||
    baseScale <= 0
  ) {
    return null;
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const pt of points) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  if (!Number.isFinite(minX)) return null;

  const eff = baseScale * currentView.zoomFactor;
  const padX = viewportSize.width * marginRatio;
  const padY = viewportSize.height * marginRatio;
  const leftPx = currentView.panX + minX * contentSize.width * eff;
  const rightPx = currentView.panX + maxX * contentSize.width * eff;
  const topPx = currentView.panY + minY * contentSize.height * eff;
  const bottomPx = currentView.panY + maxY * contentSize.height * eff;

  const allInside =
    leftPx >= padX &&
    rightPx <= viewportSize.width - padX &&
    topPx >= padY &&
    bottomPx <= viewportSize.height - padY;
  if (allInside) return null;

  let nextZoom = currentView.zoomFactor;
  const spanW = (maxX - minX) * contentSize.width;
  const spanH = (maxY - minY) * contentSize.height;
  if (spanW > 0 || spanH > 0) {
    const usableW = viewportSize.width * 0.78;
    const usableH = viewportSize.height * 0.78;
    if (spanW * eff > usableW || spanH * eff > usableH) {
      const fitEff = Math.min(
        spanW > 0 ? usableW / spanW : eff,
        spanH > 0 ? usableH / spanH : eff,
      );
      nextZoom = Math.max(minZoom, Math.min(maxZoom, fitEff / baseScale));
    }
  }

  const nextEff = baseScale * nextZoom;
  const cx = ((minX + maxX) / 2) * contentSize.width;
  const cy = ((minY + maxY) / 2) * contentSize.height;
  return {
    zoomFactor: nextZoom,
    panX: viewportSize.width / 2 - cx * nextEff,
    panY: viewportSize.height / 2 - cy * nextEff,
  };
}

/**
 * Computes a MetrologyFigureView that centers and fits a normalized [0, 1]
 * region (such as `computeFocusTargetRegion(target)`) inside the viewport.
 */
export function computeFocusViewForNormalizedRegion(params: {
  region: { x: number; y: number; width: number; height: number };
  contentSize: { width: number; height: number };
  viewportSize: { width: number; height: number };
  baseScale: number;
  minZoom: number;
  maxZoom: number;
}): MetrologyFigureView | null {
  const { region, contentSize, viewportSize, baseScale, minZoom, maxZoom } =
    params;
  if (
    contentSize.width <= 0 ||
    contentSize.height <= 0 ||
    viewportSize.width <= 0 ||
    viewportSize.height <= 0 ||
    baseScale <= 0
  ) {
    return null;
  }

  const regionW = Math.max(1, region.width * contentSize.width);
  const regionH = Math.max(1, region.height * contentSize.height);
  const targetEff = Math.min(
    viewportSize.width / regionW,
    viewportSize.height / regionH,
  );
  const nextZoom = Math.max(minZoom, Math.min(maxZoom, targetEff / baseScale));
  const eff = baseScale * nextZoom;
  const cx = (region.x + region.width / 2) * contentSize.width;
  const cy = (region.y + region.height / 2) * contentSize.height;
  return {
    zoomFactor: nextZoom,
    panX: viewportSize.width / 2 - cx * eff,
    panY: viewportSize.height / 2 - cy * eff,
  };
}

/** Canonical fixed aspect ratio (16:10) for Metrology figure stages */
export const METROLOGY_FIGURE_ASPECT_RATIO = 16 / 10;

const STAGE_FIT_RATIO = 0.94;

/**
 * Computes the largest stage rectangle of `aspect` (width / height) that fits
 * inside a container of `(containerWidth, containerHeight)`.
 */
export function computeFixedAspectStageSize(
  containerWidth: number,
  containerHeight: number,
  aspect = METROLOGY_FIGURE_ASPECT_RATIO,
): { width: number; height: number } {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return { width: 0, height: 0 };
  }
  const a = safeAspect(aspect);
  if (containerWidth / containerHeight > a) {
    const height = containerHeight;
    return { width: height * a, height };
  }
  const width = containerWidth;
  return { width, height: width / a };
}

/**
 * Returns the stage-relative width and height fractions occupied by the
 * fitted content at zoomFactor = 1. Depends only on aspect ratios, making
 * framing invariant to pixel stage size and UI zoom.
 */
export function computeFigureFitFractions(
  contentAspect: number,
  stageAspect = METROLOGY_FIGURE_ASPECT_RATIO,
): { fitWidthFrac: number; fitHeightFrac: number } {
  const ca = safeAspect(contentAspect);
  const sa = safeAspect(stageAspect);
  if (ca >= sa) {
    return {
      fitWidthFrac: STAGE_FIT_RATIO,
      fitHeightFrac: STAGE_FIT_RATIO * (sa / ca),
    };
  }
  return {
    fitWidthFrac: STAGE_FIT_RATIO * (ca / sa),
    fitHeightFrac: STAGE_FIT_RATIO,
  };
}

/**
 * Resolves pixel `(panX, panY)` and stage-normalized `(panXNorm, panYNorm)`
 * for a figure view on a fixed-aspect stage of `(stageWidth, stageHeight)`.
 */
export function resolveNormalizedFigurePan(
  view: MetrologyFigureView,
  stageWidth: number,
  stageHeight: number,
  contentAspect: number,
  stageAspect = METROLOGY_FIGURE_ASPECT_RATIO,
): { panX: number; panY: number; panXNorm: number; panYNorm: number } {
  const hasNorm =
    typeof view.panXNorm === "number" &&
    Number.isFinite(view.panXNorm) &&
    typeof view.panYNorm === "number" &&
    Number.isFinite(view.panYNorm);

  if (stageWidth <= 0 || stageHeight <= 0) {
    return {
      panX: view.panX,
      panY: view.panY,
      panXNorm: hasNorm ? view.panXNorm! : 0,
      panYNorm: hasNorm ? view.panYNorm! : 0,
    };
  }

  if (hasNorm) {
    const panXNorm = view.panXNorm!;
    const panYNorm = view.panYNorm!;
    return {
      panX: panXNorm * stageWidth,
      panY: panYNorm * stageHeight,
      panXNorm,
      panYNorm,
    };
  }

  const isUntouched =
    view.zoomFactor === 1 && view.panX === 0 && view.panY === 0;
  if (isUntouched) {
    const { fitWidthFrac, fitHeightFrac } = computeFigureFitFractions(
      contentAspect,
      stageAspect,
    );
    const panXNorm = (1 - fitWidthFrac) / 2;
    const panYNorm = (1 - fitHeightFrac) / 2;
    return {
      panX: panXNorm * stageWidth,
      panY: panYNorm * stageHeight,
      panXNorm,
      panYNorm,
    };
  }

  return {
    panX: view.panX,
    panY: view.panY,
    panXNorm: view.panX / stageWidth,
    panYNorm: view.panY / stageHeight,
  };
}

/**
 * Returns true when `frame` has finite coordinates with positive width and height.
 */
export function isValidMetrologyFigureFrame(
  frame: MetrologyFigureFrame | null | undefined,
): frame is MetrologyFigureFrame {
  if (!frame) return false;
  return (
    Number.isFinite(frame.x0) &&
    Number.isFinite(frame.y0) &&
    Number.isFinite(frame.x1) &&
    Number.isFinite(frame.y1) &&
    frame.x1 > frame.x0 + 1e-6 &&
    frame.y1 > frame.y0 + 1e-6
  );
}

/**
 * Computes the normalized content frame `[x0, y0, x1, y1]` currently visible
 * inside `(stageSize.width, stageSize.height)` for the given pixel view.
 */
export function computeContentFrameFromView(params: {
  view: { zoomFactor: number; panX: number; panY: number };
  contentSize: { width: number; height: number };
  stageSize: { width: number; height: number };
  baseScale: number;
}): MetrologyFigureFrame | null {
  const { view, contentSize, stageSize, baseScale } = params;
  if (
    contentSize.width <= 0 ||
    contentSize.height <= 0 ||
    stageSize.width <= 0 ||
    stageSize.height <= 0 ||
    baseScale <= 0 ||
    !Number.isFinite(view.zoomFactor) ||
    view.zoomFactor <= 0 ||
    !Number.isFinite(view.panX) ||
    !Number.isFinite(view.panY)
  ) {
    return null;
  }
  const eff = baseScale * view.zoomFactor;
  const x0 = -view.panX / (contentSize.width * eff);
  const y0 = -view.panY / (contentSize.height * eff);
  const x1 = (stageSize.width - view.panX) / (contentSize.width * eff);
  const y1 = (stageSize.height - view.panY) / (contentSize.height * eff);
  const frame: MetrologyFigureFrame = { x0, y0, x1, y1 };
  return isValidMetrologyFigureFrame(frame) ? frame : null;
}

/**
 * Resolves pixel `(zoomFactor, panX, panY)` and stage-normalized `(panXNorm, panYNorm)`
 * from a canonical normalized content `frame` so the entire `[x0, x1] × [y0, y1]`
 * region remains identically framed regardless of stage pixel size or UI scale.
 */
export function computeViewFromContentFrame(params: {
  frame: MetrologyFigureFrame;
  contentSize: { width: number; height: number };
  stageSize: { width: number; height: number };
  baseScale: number;
}): {
  zoomFactor: number;
  panX: number;
  panY: number;
  panXNorm: number;
  panYNorm: number;
} | null {
  const { frame, contentSize, stageSize, baseScale } = params;
  if (
    !isValidMetrologyFigureFrame(frame) ||
    contentSize.width <= 0 ||
    contentSize.height <= 0 ||
    stageSize.width <= 0 ||
    stageSize.height <= 0 ||
    baseScale <= 0
  ) {
    return null;
  }
  const spanW = (frame.x1 - frame.x0) * contentSize.width;
  const spanH = (frame.y1 - frame.y0) * contentSize.height;
  const eff = Math.min(stageSize.width / spanW, stageSize.height / spanH);
  const zoomFactor = eff / baseScale;
  const cx = ((frame.x0 + frame.x1) / 2) * contentSize.width;
  const cy = ((frame.y0 + frame.y1) / 2) * contentSize.height;
  const panX = stageSize.width / 2 - cx * eff;
  const panY = stageSize.height / 2 - cy * eff;
  return {
    zoomFactor,
    panX,
    panY,
    panXNorm: panX / stageSize.width,
    panYNorm: panY / stageSize.height,
  };
}

/**
 * Computes the canonical normalized content frame for an untouched default-fit
 * figure centered at `STAGE_FIT_RATIO` inside `stageAspect`.
 */
export function computeDefaultFitFrame(
  contentAspect: number,
  stageAspect = METROLOGY_FIGURE_ASPECT_RATIO,
): MetrologyFigureFrame {
  const { fitWidthFrac, fitHeightFrac } = computeFigureFitFractions(
    contentAspect,
    stageAspect,
  );
  const panXNorm = (1 - fitWidthFrac) / 2;
  const panYNorm = (1 - fitHeightFrac) / 2;
  return {
    x0: -panXNorm / fitWidthFrac,
    y0: -panYNorm / fitHeightFrac,
    x1: (1 - panXNorm) / fitWidthFrac,
    y1: (1 - panYNorm) / fitHeightFrac,
  };
}

/**
 * Checks whether a normalized content coordinate `(nx, ny)` in `[0, 1]^2`
 * falls inside the current `[0, 1]^2` viewport bounds of the figure's
 * fixed-aspect stage.
 */
export function isNormalizedPointVisibleInFigure(
  nx: number,
  ny: number,
  view: MetrologyFigureView,
  contentAspect: number,
  stageAspect = METROLOGY_FIGURE_ASPECT_RATIO,
): boolean {
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return false;
  const eps = 1e-4;
  if (isValidMetrologyFigureFrame(view.frame)) {
    return (
      nx >= view.frame.x0 - eps &&
      nx <= view.frame.x1 + eps &&
      ny >= view.frame.y0 - eps &&
      ny <= view.frame.y1 + eps
    );
  }
  const zoom =
    Number.isFinite(view.zoomFactor) && view.zoomFactor > 0
      ? view.zoomFactor
      : 1;
  const effectiveContentAspect =
    typeof view.contentAspect === "number" &&
    Number.isFinite(view.contentAspect) &&
    view.contentAspect > 0.05
      ? view.contentAspect
      : contentAspect;
  const { fitWidthFrac, fitHeightFrac } = computeFigureFitFractions(
    effectiveContentAspect,
    stageAspect,
  );
  const panXNorm =
    typeof view.panXNorm === "number" && Number.isFinite(view.panXNorm)
      ? view.panXNorm
      : (1 - fitWidthFrac * zoom) / 2;
  const panYNorm =
    typeof view.panYNorm === "number" && Number.isFinite(view.panYNorm)
      ? view.panYNorm
      : (1 - fitHeightFrac * zoom) / 2;

  const sx = panXNorm + nx * fitWidthFrac * zoom;
  const sy = panYNorm + ny * fitHeightFrac * zoom;
  return sx >= -eps && sx <= 1 + eps && sy >= -eps && sy <= 1 + eps;
}

/**
 * Searches `figures` in tab order and returns the first figure where at least
 * one target coordinate returned by `getCoordsForFigure` is visible inside its
 * current viewport bounds.
 */
export function findFirstVisibleFigureForCoords<T extends MetrologyFigure>(
  figures: readonly T[],
  getCoordsForFigure: (figure: T) => readonly { x: number; y: number }[],
  defaultContentAspect = 1,
  stageAspect = METROLOGY_FIGURE_ASPECT_RATIO,
): T | null {
  for (const fig of figures) {
    const coords = getCoordsForFigure(fig);
    if (coords.length === 0) continue;
    const ca = fig.view.contentAspect ?? defaultContentAspect;
    if (
      coords.some((pt) =>
        isNormalizedPointVisibleInFigure(pt.x, pt.y, fig.view, ca, stageAspect),
      )
    ) {
      return fig;
    }
  }
  return null;
}

export interface MetrologyLabelLayoutItem {
  key: string;
  anchorX: number;
  anchorY: number;
  preferredDx: number;
  preferredDy: number;
  width: number;
  height: number;
  priority?: number;
}

export interface MetrologyLabelPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  displaced: boolean;
}

export function estimateMetrologyLabelSize(
  text: string,
  hasExtraIcon = false,
): { width: number; height: number } {
  return {
    width: Math.max(24, Math.ceil(text.length * 6.4) + 12 + (hasExtraIcon ? 12 : 0)),
    height: 18,
  };
}

function rectOverlapArea(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): number {
  const ox = Math.min(ax + aw, bx + bw) - Math.max(ax, bx);
  if (ox <= 0) return 0;
  const oy = Math.min(ay + ah, by + bh) - Math.max(ay, by);
  if (oy <= 0) return 0;
  return ox * oy;
}

function pointToRectDistance(
  px: number,
  py: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): number {
  const cx = Math.max(rx, Math.min(px, rx + rw));
  const cy = Math.max(ry, Math.min(py, ry + rh));
  return Math.hypot(px - cx, py - cy);
}

/**
 * Deterministically places MTD overlay pill labels around their anchors so
 * closely spaced elements and neighboring point dots do not overlap.
 */
export function layoutMetrologyOverlayLabels(
  items: readonly MetrologyLabelLayoutItem[],
  pointAnchors: readonly Point2D[] = [],
): Record<string, MetrologyLabelPlacement> {
  const result: Record<string, MetrologyLabelPlacement> = {};
  if (items.length === 0) return result;

  const sorted = [...items].sort((a, b) => {
    const pa = a.priority ?? 0;
    const pb = b.priority ?? 0;
    if (pa !== pb) return pa - pb;
    if (Math.abs(a.anchorY - b.anchorY) > 1e-6) return a.anchorY - b.anchorY;
    if (Math.abs(a.anchorX - b.anchorX) > 1e-6) return a.anchorX - b.anchorX;
    return a.key.localeCompare(b.key);
  });

  const GAP = 3;
  const placed: Array<{ x: number; y: number; width: number; height: number }> = [];
  const radialRings = [24, 42, 62, 84];
  const angleCount = 12;

  for (const item of sorted) {
    const prefX = item.anchorX + item.preferredDx;
    const prefY = item.anchorY + item.preferredDy;
    const w = item.width;
    const h = item.height;

    const candidates: Array<{ x: number; y: number }> = [
      { x: prefX, y: prefY },
      // Ring 1: 8 cardinal/diagonal slots around anchor with ~8px clearance
      { x: item.anchorX + 8, y: item.anchorY - h - 4 },
      { x: item.anchorX + 8, y: item.anchorY + 6 },
      { x: item.anchorX - w - 8, y: item.anchorY - h - 4 },
      { x: item.anchorX - w - 8, y: item.anchorY + 6 },
      { x: item.anchorX - w / 2, y: item.anchorY - h - 10 },
      { x: item.anchorX - w / 2, y: item.anchorY + 10 },
      { x: item.anchorX + 10, y: item.anchorY - h / 2 },
      { x: item.anchorX - w - 10, y: item.anchorY - h / 2 },
    ];

    for (const r of radialRings) {
      for (let ai = 0; ai < angleCount; ai++) {
        const theta = (ai * 2 * Math.PI) / angleCount;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);
        const cx = item.anchorX + (r + w / 2) * cos;
        const cy = item.anchorY + (r + h / 2) * sin;
        candidates.push({ x: cx - w / 2, y: cy - h / 2 });
      }
    }

    let bestX = prefX;
    let bestY = prefY;
    let bestScore = Infinity;

    for (const cand of candidates) {
      let labelOverlap = 0;
      for (const p of placed) {
        labelOverlap += rectOverlapArea(
          cand.x,
          cand.y,
          w,
          h,
          p.x - GAP,
          p.y - GAP,
          p.width + GAP * 2,
          p.height + GAP * 2,
        );
      }

      let dotOverlap = 0;
      for (const dot of pointAnchors) {
        if (Math.hypot(dot.x - item.anchorX, dot.y - item.anchorY) <= 1) {
          continue;
        }
        dotOverlap += rectOverlapArea(
          cand.x,
          cand.y,
          w,
          h,
          dot.x - 6,
          dot.y - 6,
          12,
          12,
        );
      }

      const distFromPref = Math.hypot(cand.x - prefX, cand.y - prefY);
      const score = labelOverlap * 1000 + dotOverlap * 200 + distFromPref * 0.5;
      if (score < bestScore) {
        bestScore = score;
        bestX = cand.x;
        bestY = cand.y;
        if (score === 0) break;
      }
    }

    placed.push({ x: bestX, y: bestY, width: w, height: h });
    const displaced =
      pointToRectDistance(item.anchorX, item.anchorY, bestX, bestY, w, h) > 14;
    result[item.key] = {
      x: bestX,
      y: bestY,
      width: w,
      height: h,
      displaced,
    };
  }

  return result;
}
