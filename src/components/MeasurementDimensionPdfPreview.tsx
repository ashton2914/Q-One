import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, MapPin, Minus, Plus, RotateCcw } from "lucide-react";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Dimension, MarkerPosition } from "../types/project";
import { computeMarkerFocusRegion } from "../lib/cpkDistribution";
import { getAnnotationKind } from "../lib/annotations";
import {
  DEFAULT_PDF_DISPLAY_SETTINGS,
  buildPdfCanvasFilter,
  configureLineWeightContext,
  type PdfDisplaySettings,
} from "../lib/pdfDisplay";
import { getDrawingBytes, loadAppSettings } from "../lib/tauriApi";
import { useI18n } from "../contexts/I18nContext";
import { Button, EmptyState, IconButton } from "./ui";

if (!GlobalWorkerOptions.workerSrc) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface MeasurementDimensionPdfPreviewProps {
  drawingId: string;
  dimension: Dimension;
  allDimensions: readonly Dimension[];
  onViewInDrawing?: (dimensionId: string) => void;
}

const MAX_CANVAS_EDGE = 4096;
const MIN_ZOOM_FACTOR = 0.5;
const MAX_ZOOM_FACTOR = 6.0;

interface ViewTransform {
  zoomFactor: number;
  panX: number;
  panY: number;
}

export function MeasurementDimensionPdfPreview({
  drawingId,
  dimension,
  allDimensions,
  onViewInDrawing,
}: MeasurementDimensionPdfPreviewProps) {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [displaySettings, setDisplaySettings] = useState<PdfDisplaySettings>(
    DEFAULT_PDF_DISPLAY_SETTINGS,
  );
  const [viewportSize, setViewportSize] = useState<{
    width: number;
    height: number;
  }>({ width: 0, height: 0 });
  const [pageSize, setPageSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ViewTransform>({
    zoomFactor: 1,
    panX: 0,
    panY: 0,
  });

  const pdfDocCacheRef = useRef<{
    drawingId: string;
    promise: Promise<PDFDocumentProxy>;
  } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  const marker = dimension.marker ?? null;

  const linkedPointMarkers = useMemo(() => {
    if (!marker || !dimension.linkedPointIds?.length) return [];
    const linkedSet = new Set(dimension.linkedPointIds);
    const items: Array<{ id: string; label: string; marker: MarkerPosition }> =
      [];
    for (const d of allDimensions) {
      if (!linkedSet.has(d.id)) continue;
      if (getAnnotationKind(d) !== "point" || !d.marker) continue;
      if (
        d.marker.drawingId !== marker.drawingId ||
        d.marker.page !== marker.page
      ) {
        continue;
      }
      items.push({
        id: d.id,
        label: `P${d.balloonNumber}`,
        marker: d.marker,
      });
    }
    return items;
  }, [allDimensions, dimension.linkedPointIds, marker]);

  const focusRegion = useMemo(() => {
    if (!marker) return null;
    return computeMarkerFocusRegion(
      marker,
      linkedPointMarkers.map((p) => p.marker),
    );
  }, [linkedPointMarkers, marker]);

  // Load user PDF display settings once
  useEffect(() => {
    let cancelled = false;
    void loadAppSettings().then((loaded) => {
      if (!cancelled) {
        setDisplaySettings(loaded.pdfDisplay);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Measure viewport container
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setViewportSize({
        width: Math.max(0, Math.round(rect.width)),
        height: Math.max(0, Math.round(rect.height)),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Clean up cached PDFDocumentProxy on unmount
  useEffect(() => {
    return () => {
      const cached = pdfDocCacheRef.current;
      pdfDocCacheRef.current = null;
      if (cached) {
        void cached.promise.then((doc) => doc.destroy()).catch(() => {});
      }
    };
  }, []);

  const getOrLoadPdfDoc = useCallback((targetDrawingId: string) => {
    const existing = pdfDocCacheRef.current;
    if (existing && existing.drawingId === targetDrawingId) {
      return existing.promise;
    }
    if (existing) {
      void existing.promise.then((doc) => doc.destroy()).catch(() => {});
    }
    const promise = getDrawingBytes(targetDrawingId).then((bytes) =>
      getDocument({ data: bytes.slice() }).promise,
    );
    pdfDocCacheRef.current = { drawingId: targetDrawingId, promise };
    return promise;
  }, []);

  // Render target page onto backing canvas
  useEffect(() => {
    if (!marker || !drawingId) {
      setPageSize(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null =
      null;

    setLoading(true);
    setError(null);

    void getOrLoadPdfDoc(drawingId)
      .then(async (pdfDoc) => {
        if (cancelled) return;
        const pageNum = Math.max(1, Math.min(pdfDoc.numPages, marker.page));
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const maxEdge = Math.max(baseViewport.width, baseViewport.height);
        const renderScale = Math.min(
          2.5,
          MAX_CANVAS_EDGE / Math.max(1, maxEdge),
        );
        const viewport = page.getViewport({ scale: renderScale });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const w = Math.max(1, Math.round(viewport.width));
        const h = Math.max(1, Math.round(viewport.height));
        canvas.width = w;
        canvas.height = h;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("Unable to acquire 2D canvas context.");
        }

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);

        configureLineWeightContext(
          ctx,
          displaySettings,
          window.devicePixelRatio || 1,
        );

        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
        });
        await renderTask.promise;
        if (!cancelled) {
          setPageSize({ width: w, height: h });
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Failed to render PDF page.";
        if (message.toLowerCase().includes("cancel")) return;
        setError(message);
        setLoading(false);
      });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [displaySettings, drawingId, getOrLoadPdfDoc, marker]);

  const baseScale = useMemo(() => {
    if (
      !focusRegion ||
      !pageSize ||
      viewportSize.width <= 0 ||
      viewportSize.height <= 0
    ) {
      return 1;
    }
    const regionW = Math.max(1, focusRegion.width * pageSize.width);
    const regionH = Math.max(1, focusRegion.height * pageSize.height);
    return Math.min(
      viewportSize.width / regionW,
      viewportSize.height / regionH,
    );
  }, [focusRegion, pageSize, viewportSize.height, viewportSize.width]);

  const resetView = useCallback(() => {
    if (
      !focusRegion ||
      !pageSize ||
      viewportSize.width <= 0 ||
      viewportSize.height <= 0
    ) {
      setView({ zoomFactor: 1, panX: 0, panY: 0 });
      return;
    }
    const cx = (focusRegion.x + focusRegion.width / 2) * pageSize.width;
    const cy = (focusRegion.y + focusRegion.height / 2) * pageSize.height;
    setView({
      zoomFactor: 1,
      panX: viewportSize.width / 2 - cx * baseScale,
      panY: viewportSize.height / 2 - cy * baseScale,
    });
  }, [baseScale, focusRegion, pageSize, viewportSize.height, viewportSize.width]);

  // Auto-focus whenever the selected dimension, marker, or page/viewport dimensions change
  useEffect(() => {
    resetView();
  }, [dimension.id, resetView]);

  const applyZoomAtPoint = useCallback(
    (nextZoomRaw: number, anchorX: number, anchorY: number) => {
      const nextZoom = Math.max(
        MIN_ZOOM_FACTOR,
        Math.min(MAX_ZOOM_FACTOR, nextZoomRaw),
      );
      setView((prev) => {
        const prevScale = baseScale * prev.zoomFactor;
        const nextScale = baseScale * nextZoom;
        if (prevScale <= 0 || nextScale <= 0) {
          return { ...prev, zoomFactor: nextZoom };
        }
        const worldX = (anchorX - prev.panX) / prevScale;
        const worldY = (anchorY - prev.panY) / prevScale;
        return {
          zoomFactor: nextZoom,
          panX: anchorX - worldX * nextScale,
          panY: anchorY - worldY * nextScale,
        };
      });
    },
    [baseScale],
  );

  // Non-passive wheel listener so zooming inside preview does not scroll the sidebar
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !marker) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const anchorX = e.clientX - rect.left;
      const anchorY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      setView((prev) => {
        const nextZoom = Math.max(
          MIN_ZOOM_FACTOR,
          Math.min(MAX_ZOOM_FACTOR, prev.zoomFactor * factor),
        );
        const prevScale = baseScale * prev.zoomFactor;
        const nextScale = baseScale * nextZoom;
        if (prevScale <= 0 || nextScale <= 0) return prev;
        const worldX = (anchorX - prev.panX) / prevScale;
        const worldY = (anchorY - prev.panY) / prevScale;
        return {
          zoomFactor: nextZoom,
          panX: anchorX - worldX * nextScale,
          panY: anchorY - worldY * nextScale,
        };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [baseScale, marker]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !marker) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: view.panX,
      startPanY: view.panY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    setView((prev) => ({
      ...prev,
      panX: drag.startPanX + dx,
      panY: drag.startPanY + dy,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const effectiveScale = baseScale * view.zoomFactor;
  const zoomPercent = Math.round(view.zoomFactor * 100);
  const canvasFilter = buildPdfCanvasFilter(displaySettings);

  return (
    <section className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            {t("measurement.detailSidebar.drawingPreview")}
          </span>
          {marker && (
            <span className="rounded border border-border-subtle bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] text-ink-subtle">
              P.{marker.page}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {marker && (
            <>
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("measurement.detailSidebar.zoomOut")}
                title={t("measurement.detailSidebar.zoomOut")}
                onClick={() =>
                  applyZoomAtPoint(
                    view.zoomFactor / 1.25,
                    viewportSize.width / 2,
                    viewportSize.height / 2,
                  )
                }
              >
                <Minus className="h-3 w-3" />
              </IconButton>
              <span className="w-10 text-center font-mono text-[10px] text-ink-secondary">
                {zoomPercent}%
              </span>
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("measurement.detailSidebar.zoomIn")}
                title={t("measurement.detailSidebar.zoomIn")}
                onClick={() =>
                  applyZoomAtPoint(
                    view.zoomFactor * 1.25,
                    viewportSize.width / 2,
                    viewportSize.height / 2,
                  )
                }
              >
                <Plus className="h-3 w-3" />
              </IconButton>
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("measurement.detailSidebar.resetView")}
                title={t("measurement.detailSidebar.resetView")}
                onClick={resetView}
              >
                <RotateCcw className="h-3 w-3" />
              </IconButton>
            </>
          )}
          {onViewInDrawing && (
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={t("measurement.viewInDrawing")}
              title={t("measurement.viewInDrawing")}
              onClick={() => onViewInDrawing(dimension.id)}
            >
              <Crosshair className="h-3 w-3" />
            </IconButton>
          )}
        </div>
      </div>

      {!marker ? (
        <div className="flex h-[170px] items-center justify-center rounded border border-border-subtle bg-surface-chrome/70 p-3">
          <EmptyState
            size="sm"
            icon={<MapPin className="h-4 w-4" />}
            title={t("measurement.detailSidebar.noMarkerTitle")}
            description={t("measurement.detailSidebar.noMarkerDesc")}
            actions={
              onViewInDrawing ? (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => onViewInDrawing(dimension.id)}
                >
                  <Crosshair className="h-3 w-3" />
                  {t("measurement.viewInDrawing")}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div
          ref={viewportRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative h-[210px] w-full cursor-grab overflow-hidden rounded border border-border-subtle bg-surface-chrome active:cursor-grabbing select-none"
        >
          <div
            style={{
              width: pageSize?.width ?? 1,
              height: pageSize?.height ?? 1,
              transform: `translate(${view.panX}px, ${view.panY}px) scale(${effectiveScale})`,
              transformOrigin: "0 0",
            }}
            className="relative will-change-transform"
          >
            <canvas
              ref={canvasRef}
              style={{
                filter: canvasFilter === "none" ? undefined : canvasFilter,
              }}
              className="block"
            />
            {pageSize && (
              <svg
                viewBox="0 0 1 1"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              >
                <rect
                  x={marker.x}
                  y={marker.y}
                  width={marker.width}
                  height={marker.height}
                  fill="rgba(59, 130, 246, 0.14)"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
                {linkedPointMarkers.map((pt) => {
                  const cx = pt.marker.x + pt.marker.width / 2;
                  const cy = pt.marker.y + pt.marker.height / 2;
                  return (
                    <circle
                      key={pt.id}
                      cx={cx}
                      cy={cy}
                      r={0.004}
                      fill="#c084fc"
                      stroke="#ffffff"
                      strokeWidth={1.5}
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                })}
              </svg>
            )}
          </div>

          {loading && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-surface-chrome/70 font-mono text-[11px] text-ink-muted">
              {t("measurement.detailSidebar.loadingPreview")}
            </div>
          )}

          {error && !loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-surface-chrome/90 p-3 text-center text-xs text-rose-400">
              {error}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
