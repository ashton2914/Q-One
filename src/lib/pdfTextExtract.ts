import {
  GlobalWorkerOptions,
  Util,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import { loadDrawing2dDocument } from "./drawing2dDocument";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { MarkerPosition } from "../types/project";
import type { PositionedTextItem } from "./annotationRecognize";
import {
  computeNormalizedTextItemBounds,
  extractLinesFromPageItems,
} from "./pdfTextGeometry";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const pdfDocCache = new WeakMap<Uint8Array, Promise<PDFDocumentProxy>>();

function getCachedPdfDocument(pdfBytes: Uint8Array): Promise<PDFDocumentProxy> {
  const existing = pdfDocCache.get(pdfBytes);
  if (existing) return existing;
  const loadingTask = loadDrawing2dDocument(pdfBytes);
  const promise = loadingTask.promise.catch((err) => {
    pdfDocCache.delete(pdfBytes);
    throw err;
  });
  pdfDocCache.set(pdfBytes, promise);
  return promise;
}

async function loadNormalizedPageItems(
  pdfDoc: PDFDocumentProxy,
  pageNum: number,
): Promise<PositionedTextItem[]> {
  const clamped = Math.max(1, Math.min(pageNum, pdfDoc.numPages));
  const page = await pdfDoc.getPage(clamped);
  const viewport = page.getViewport({ scale: 1 });
  const vpScale = Math.hypot(viewport.transform[0], viewport.transform[1]) || 1;
  const textContent = await page.getTextContent();

  const items: PositionedTextItem[] = [];
  for (const rawItem of textContent.items) {
    if (!("str" in rawItem) || !rawItem.str.trim()) continue;
    const tx = Util.transform(viewport.transform, rawItem.transform);
    items.push(
      computeNormalizedTextItemBounds({
        str: rawItem.str,
        tx,
        rawWidth: rawItem.width,
        rawHeight: rawItem.height,
        viewportWidth: viewport.width,
        viewportHeight: viewport.height,
        viewportScale: vpScale,
      }),
    );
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
