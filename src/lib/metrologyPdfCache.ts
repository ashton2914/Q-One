import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PdfDisplaySettings } from "./pdfDisplay";

/**
 * Bounded LRU cache using Map insertion order to promote hits and evict the
 * least-recently-used entry when `maxEntries` is exceeded.
 */
export class LruCache<K, V> {
  private readonly map = new Map<K, V>();

  constructor(
    private readonly maxEntries: number,
    private readonly onEvict?: (key: K, value: V) => void,
  ) {}

  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    }
    this.map.set(key, value);
    while (this.map.size > Math.max(1, this.maxEntries)) {
      const oldest = this.map.entries().next();
      if (oldest.done) break;
      const [evictKey, evictValue] = oldest.value;
      this.map.delete(evictKey);
      this.onEvict?.(evictKey, evictValue);
    }
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    if (this.onEvict) {
      for (const [k, v] of this.map.entries()) {
        this.onEvict(k, v);
      }
    }
    this.map.clear();
  }
}

export interface RenderedPdfPageEntry {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const pdfDocCache = new LruCache<string, Promise<PDFDocumentProxy>>(
  4,
  (_key, promise) => {
    void promise.then((doc) => doc.destroy()).catch(() => {});
  },
);

const renderedPageCache = new LruCache<string, RenderedPdfPageEntry>(12);

let cachedDisplaySettings: PdfDisplaySettings | null = null;

/**
 * Compares two `PdfDisplaySettings` objects by value so unchanged settings
 * loaded asynchronously do not cancel or restart in-flight PDF renders.
 */
export function arePdfDisplaySettingsEqual(
  a: PdfDisplaySettings,
  b: PdfDisplaySettings,
): boolean {
  return (
    a.theme === b.theme &&
    a.lineWeightMode === b.lineWeightMode &&
    a.customLineWidth === b.customLineWidth &&
    a.highContrast === b.highContrast &&
    a.showGrid === b.showGrid
  );
}

export function getCachedPdfDisplaySettings(): PdfDisplaySettings | null {
  return cachedDisplaySettings;
}

export function setCachedPdfDisplaySettings(settings: PdfDisplaySettings): void {
  cachedDisplaySettings = settings;
}

/**
 * Returns a shared, LRU-cached PDFDocumentProxy promise for `drawingId`.
 * Rejections evict the failed entry so subsequent calls can retry.
 */
export function getOrLoadCachedPdfDoc(
  drawingId: string,
  loader: () => Promise<PDFDocumentProxy>,
): Promise<PDFDocumentProxy> {
  const existing = pdfDocCache.get(drawingId);
  if (existing) return existing;

  const promise = loader().catch((err) => {
    pdfDocCache.delete(drawingId);
    throw err;
  });
  pdfDocCache.set(drawingId, promise);
  return promise;
}

export function getCachedRenderedPdfPage(
  renderKey: string,
): RenderedPdfPageEntry | undefined {
  return renderedPageCache.get(renderKey);
}

export function setCachedRenderedPdfPage(
  renderKey: string,
  entry: RenderedPdfPageEntry,
): void {
  renderedPageCache.set(renderKey, entry);
}

export function clearMetrologyPdfCaches(): void {
  pdfDocCache.clear();
  renderedPageCache.clear();
  cachedDisplaySettings = null;
}
