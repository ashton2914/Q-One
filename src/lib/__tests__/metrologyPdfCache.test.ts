import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { DEFAULT_PDF_DISPLAY_SETTINGS } from "../pdfDisplay";
import {
  LruCache,
  arePdfDisplaySettingsEqual,
  clearMetrologyPdfCaches,
  computeMetrologyPdfDetailTile,
  getOrLoadCachedPdfDoc,
} from "../metrologyPdfCache";

describe("metrologyPdfCache", () => {
  beforeEach(() => {
    clearMetrologyPdfCaches();
  });

  it("LruCache promotes on get, evicts oldest entry, and invokes onEvict", () => {
    const evicted: Array<[string, number]> = [];
    const cache = new LruCache<string, number>(2, (key, value) => {
      evicted.push([key, value]);
    });

    cache.set("a", 1);
    cache.set("b", 2);
    // Promote "a" so "b" becomes least recently used
    expect(cache.get("a")).toBe(1);

    cache.set("c", 3);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(1);
    expect(cache.get("c")).toBe(3);
    expect(evicted).toEqual([["b", 2]]);

    cache.delete("a");
    expect(cache.get("a")).toBeUndefined();
    cache.clear();
    expect(cache.get("c")).toBeUndefined();
  });

  it("arePdfDisplaySettingsEqual compares all display settings fields", () => {
    const base = { ...DEFAULT_PDF_DISPLAY_SETTINGS };
    expect(arePdfDisplaySettingsEqual(base, { ...base })).toBe(true);
    expect(
      arePdfDisplaySettingsEqual(base, { ...base, theme: "dark" }),
    ).toBe(false);
    expect(
      arePdfDisplaySettingsEqual(base, { ...base, lineWeightMode: "thin" }),
    ).toBe(false);
    expect(
      arePdfDisplaySettingsEqual(base, { ...base, customLineWidth: 2.5 }),
    ).toBe(false);
    expect(
      arePdfDisplaySettingsEqual(base, { ...base, highContrast: true }),
    ).toBe(false);
    expect(
      arePdfDisplaySettingsEqual(base, { ...base, showGrid: true }),
    ).toBe(false);
  });

  it("getOrLoadCachedPdfDoc deduplicates, retries on failure, and destroys evicted docs", async () => {
    const makeMockDoc = () =>
      ({
        destroy: vi.fn().mockResolvedValue(undefined),
      }) as unknown as PDFDocumentProxy;

    const doc1 = makeMockDoc();
    const loader1 = vi.fn().mockResolvedValue(doc1);

    // Deduplicates concurrent & repeat calls
    const [r1, r2] = await Promise.all([
      getOrLoadCachedPdfDoc("dwg-1", loader1),
      getOrLoadCachedPdfDoc("dwg-1", loader1),
    ]);
    expect(r1).toBe(doc1);
    expect(r2).toBe(doc1);
    expect(loader1).toHaveBeenCalledTimes(1);

    // Failed load is evicted so subsequent call retries
    const failingLoader = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(makeMockDoc());
    await expect(getOrLoadCachedPdfDoc("dwg-err", failingLoader)).rejects.toThrow(
      "boom",
    );
    await expect(
      getOrLoadCachedPdfDoc("dwg-err", failingLoader),
    ).resolves.toBeDefined();
    expect(failingLoader).toHaveBeenCalledTimes(2);

    // Exceeding maxEntries (4) evicts oldest ("dwg-1") and calls destroy()
    await getOrLoadCachedPdfDoc("dwg-2", () => Promise.resolve(makeMockDoc()));
    await getOrLoadCachedPdfDoc("dwg-3", () => Promise.resolve(makeMockDoc()));
    await getOrLoadCachedPdfDoc("dwg-4", () => Promise.resolve(makeMockDoc()));
    expect(doc1.destroy).toHaveBeenCalledTimes(1);
  });

  it("computes detail tile geometry, skips when overview is sharp, and enforces caps", () => {
    // Base canvas already covers native resolution
    expect(
      computeMetrologyPdfDetailTile({
        contentWidth: 1600,
        contentHeight: 1200,
        baseRenderScale: 1.5,
        viewportWidth: 800,
        viewportHeight: 600,
        panX: 0,
        panY: 0,
        effectiveScale: 0.5,
        dpr: 2,
      }),
    ).toBeNull();

    // Zoomed in: effectiveScale=4, dpr=2 -> 8x oversampling within caps
    const zoomed = computeMetrologyPdfDetailTile({
      contentWidth: 1600,
      contentHeight: 1200,
      baseRenderScale: 1.5,
      viewportWidth: 400,
      viewportHeight: 300,
      panX: -800,
      panY: -400,
      effectiveScale: 4,
      dpr: 2,
      marginPx: 0,
    });
    expect(zoomed).not.toBeNull();
    expect(zoomed!.contentX).toBe(200);
    expect(zoomed!.contentY).toBe(100);
    expect(zoomed!.contentW).toBe(100);
    expect(zoomed!.contentH).toBe(75);
    expect(zoomed!.pixelW).toBe(800);
    expect(zoomed!.pixelH).toBe(600);
    expect(zoomed!.pdfRenderScale).toBeCloseTo(1.5 * 8);
    expect(zoomed!.offsetX).toBeCloseTo(-200 * 8);
    expect(zoomed!.offsetY).toBeCloseTo(-100 * 8);

    // Large viewport zoomed in: capped at <= 1600px edge and <= 2.0M pixels
    const capped = computeMetrologyPdfDetailTile({
      contentWidth: 2400,
      contentHeight: 1800,
      baseRenderScale: 1.2,
      viewportWidth: 1800,
      viewportHeight: 1200,
      panX: 0,
      panY: 0,
      effectiveScale: 2,
      dpr: 2,
      marginPx: 0,
    });
    expect(capped).not.toBeNull();
    expect(capped!.pixelW).toBeLessThanOrEqual(1600);
    expect(capped!.pixelH).toBeLessThanOrEqual(1600);
    expect(capped!.pixelW * capped!.pixelH).toBeLessThanOrEqual(2_000_000);

    // Completely panned off-screen
    expect(
      computeMetrologyPdfDetailTile({
        contentWidth: 1000,
        contentHeight: 800,
        baseRenderScale: 1.0,
        viewportWidth: 500,
        viewportHeight: 400,
        panX: 600,
        panY: 0,
        effectiveScale: 2,
        dpr: 2,
        marginPx: 0,
      }),
    ).toBeNull();
  });
});
