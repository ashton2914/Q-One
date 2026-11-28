import {
  GlobalWorkerOptions,
  Util,
  getDocument,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { MarkerPosition } from "../types/project";
import {
  reconstructTextLines,
  type PositionedTextItem,
} from "./annotationRecognize";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const pdfDocCache = new WeakMap<Uint8Array, Promise<PDFDocumentProxy>>();

function getCachedPdfDocument(pdfBytes: Uint8Array): Promise<PDFDocumentProxy> {
  const existing = pdfDocCache.get(pdfBytes);
  if (existing) return existing;
  const loadingTask = getDocument({ data: pdfBytes.slice() });
  const promise = loadingTask.promise.catch((err) => {
    pdfDocCache.delete(pdfBytes);
    throw err;
  });
  pdfDocCache.set(pdfBytes, promise);
  return promise;
}

function extractLinesFromPageItems(
  items: readonly PositionedTextItem[],
  marker: MarkerPosition,
): string[] {
  // Keep horizontal tolerance slight for tight left/right edges,
  // but use zero vertical bleed so tightly-spaced adjacent text rows never leak in.
  const padX = 0.002;
  const boxLeft = marker.x - padX;
  const boxTop = marker.y;
  const boxRight = marker.x + marker.width + padX;
  const boxBottom = marker.y + marker.height;

  const matched: PositionedTextItem[] = [];
  for (const item of items) {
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

    const verticalOk =
      (centerY >= boxTop && centerY <= boxBottom) ||
      interH / Math.max(item.height, 1e-9) >= 0.55;
    const horizontalOk =
      (centerX >= boxLeft && centerX <= boxRight) ||
      interW / Math.max(item.width, 1e-9) >= 0.35;

    if (verticalOk && horizontalOk) {
      matched.push(item);
    }
  }

  return reconstructTextLines(matched);
}

async function loadNormalizedPageItems(
  pdfDoc: PDFDocumentProxy,
  pageNum: number,
): Promise<PositionedTextItem[]> {
  const clamped = Math.max(1, Math.min(pageNum, pdfDoc.numPages));
  const page = await pdfDoc.getPage(clamped);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  const items: PositionedTextItem[] = [];
  for (const rawItem of textContent.items) {
    if (!("str" in rawItem) || !rawItem.str.trim()) continue;
    const tx = Util.transform(viewport.transform, rawItem.transform);
    const fontHeight =
      Math.hypot(tx[2], tx[3]) || Math.abs(rawItem.height) || 10;
    const itemWidthPx = Math.max(Math.abs(rawItem.width), fontHeight * 0.4);

    // tx[4], tx[5] is the baseline origin in viewport pixels.
    // Approximate visual ink vertical bounds (~0.80 * em above baseline to ~0.05 * em below)
    // so em-box padding doesn't falsely overlap neighboring rows.
    const leftPx = tx[4];
    const visualTopPx = tx[5] - fontHeight * 0.8;
    const visualBottomPx = tx[5] + fontHeight * 0.05;
    const visualHeightPx = Math.max(visualBottomPx - visualTopPx, 1);

    items.push({
      str: rawItem.str,
      x: leftPx / viewport.width,
      y: visualTopPx / viewport.height,
      width: itemWidthPx / viewport.width,
      height: visualHeightPx / viewport.height,
    });
  }
  return items;
}

/**
 * Extracts text lines located inside a marker's normalized bounding box on its PDF page.
 */
export async function extractTextLinesInMarker(
  pdfBytes: Uint8Array,
  marker: MarkerPosition,
): Promise<string[]> {
  const pdfDoc = await getCachedPdfDocument(pdfBytes);
  const pageItems = await loadNormalizedPageItems(pdfDoc, marker.page);
  return extractLinesFromPageItems(pageItems, marker);
}

/**
 * Batch-extracts text lines for many markers across pages, fetching each PDF page's
 * text content only once for fast multi-hundred-dimension review passes.
 */
export async function extractTextLinesForMarkers(
  pdfBytes: Uint8Array,
  entries: ReadonlyArray<{ id: string; marker: MarkerPosition }>,
): Promise<Map<string, string[]>> {
  const results = new Map<string, string[]>();
  if (entries.length === 0) return results;

  const pdfDoc = await getCachedPdfDocument(pdfBytes);
  const byPage = new Map<
    number,
    Array<{ id: string; marker: MarkerPosition }>
  >();
  for (const entry of entries) {
    const p = Math.max(1, Math.min(entry.marker.page, pdfDoc.numPages));
    const list = byPage.get(p) ?? [];
    list.push(entry);
    byPage.set(p, list);
  }

  for (const [pageNum, pageEntries] of byPage.entries()) {
    const pageItems = await loadNormalizedPageItems(pdfDoc, pageNum);
    for (const entry of pageEntries) {
      results.set(entry.id, extractLinesFromPageItems(pageItems, entry.marker));
    }
  }

  return results;
}
