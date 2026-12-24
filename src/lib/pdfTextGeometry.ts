import type { MarkerPosition } from "../types/project";
import {
  reconstructTextLines,
  type PositionedTextItem,
} from "./annotationRecognize";

export interface NormalizedTextItemBoundsInput {
  str: string;
  tx: readonly number[];
  rawWidth: number;
  rawHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  viewportScale?: number;
}

/**
 * Computes an orientation-aware normalized [0..1] axis-aligned bounding box
 * and baseline reading angle (in viewport degrees) from a PDF.js text transform.
 */
export function computeNormalizedTextItemBounds(
  params: NormalizedTextItemBoundsInput,
): PositionedTextItem {
  const {
    str,
    tx,
    rawWidth,
    rawHeight,
    viewportWidth,
    viewportHeight,
    viewportScale = 1,
  } = params;

  const vxLen = Math.hypot(tx[0], tx[1]);
  const vyLen = Math.hypot(tx[2], tx[3]);

  const fontHeight = vyLen || Math.abs(rawHeight) * viewportScale || 10;
  const advancePx = Math.max(
    Math.abs(rawWidth) * viewportScale,
    fontHeight * 0.4,
  );

  // Unit baseline vector (text advance direction) in viewport pixels
  const ux = vxLen > 1e-6 ? tx[0] / vxLen : 1;
  const uy = vxLen > 1e-6 ? tx[1] / vxLen : 0;

  // Unit ascent vector in viewport pixels (note: in viewport space, +y is down,
  // so standard 0° horizontal text has tx[3] < 0, giving wx=0, wy=-1)
  const wx = vyLen > 1e-6 ? tx[2] / vyLen : 0;
  const wy = vyLen > 1e-6 ? tx[3] / vyLen : -1;

  // Visual ink extent along ascent vector: ~0.80 * em above baseline to ~0.05 * em below
  const asc = fontHeight * 0.8;
  const desc = -fontHeight * 0.05;
  const ox = tx[4];
  const oy = tx[5];

  const cornersX = [
    ox + wx * desc,
    ox + wx * asc,
    ox + ux * advancePx + wx * desc,
    ox + ux * advancePx + wx * asc,
  ];
  const cornersY = [
    oy + wy * desc,
    oy + wy * asc,
    oy + uy * advancePx + wy * desc,
    oy + uy * advancePx + wy * asc,
  ];

  const minX = Math.min(...cornersX);
  const maxX = Math.max(...cornersX);
  const minY = Math.min(...cornersY);
  const maxY = Math.max(...cornersY);

  const safeVpW = Math.max(viewportWidth, 1);
  const safeVpH = Math.max(viewportHeight, 1);
  const widthPx = Math.max(maxX - minX, 1);
  const heightPx = Math.max(maxY - minY, 1);

  let angle = Math.atan2(uy, ux) * (180 / Math.PI);
  if (Object.is(angle, -0) || Math.abs(angle) < 1e-6) {
    angle = 0;
  }

  return {
    str,
    x: minX / safeVpW,
    y: minY / safeVpH,
    width: widthPx / safeVpW,
    height: heightPx / safeVpH,
    angle,
  };
}

/**
 * Extracts reading-order text lines from normalized page items inside a marker box.
 * Applies slight padding only along each item's reading axis so adjacent lines do not bleed in.
 */
export function extractLinesFromPageItems(
  items: readonly PositionedTextItem[],
  marker: MarkerPosition,
): string[] {
  const matched: PositionedTextItem[] = [];
  for (const item of items) {
    const isVertical =
      item.angle !== undefined && Math.abs(Math.abs(item.angle) - 90) <= 30;
    const padX = isVertical ? 0 : 0.002;
    const padY = isVertical ? 0.002 : 0;

    const boxLeft = marker.x - padX;
    const boxTop = marker.y - padY;
    const boxRight = marker.x + marker.width + padX;
    const boxBottom = marker.y + marker.height + padY;

    const itemRight = item.x + item.width;
    const itemBottom = item.y + item.height;

    const interLeft = Math.max(boxLeft, item.x);
    const interTop = Math.max(boxTop, item.y);
    const interRight = Math.min(boxRight, itemRight);
    const interBottom = Math.min(boxBottom, itemBottom);
    if (interRight <= interLeft || interBottom <= interTop) continue;

    const interW = interRight - interLeft;
    const interH = interBottom - interTop;
    const centerX = item.x + item.width / 2;
    const centerY = item.y + item.height / 2;

    const xRatio = interW / Math.max(item.width, 1e-9);
    const yRatio = interH / Math.max(item.height, 1e-9);
    const centerXIn = centerX >= boxLeft && centerX <= boxRight;
    const centerYIn = centerY >= boxTop && centerY <= boxBottom;

    const readingOk = isVertical
      ? centerYIn || yRatio >= 0.35
      : centerXIn || xRatio >= 0.35;
    const crossOk = isVertical
      ? centerXIn || xRatio >= 0.55
      : centerYIn || yRatio >= 0.55;

    if (readingOk && crossOk) {
      matched.push(item);
    }
  }

  return reconstructTextLines(matched);
}
