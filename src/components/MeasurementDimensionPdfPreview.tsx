import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Focus,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist";
import { loadDrawing2dDocument } from "../lib/drawing2dDocument";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Dimension, MarkerPosition } from "../types/project";
import type { MeasurementColumnSpec } from "../lib/measurements";
import {
  buildMultiPreviewFocusTargets,
  computeFocusTargetRegion,
  computeMarkerFocusRegion,
} from "../lib/cpkDistribution";
import { getAnnotationKind } from "../lib/annotations";
import {
  buildPdfCanvasFilter,
  configureLineWeightContext,
  getPdfDisplayCanvasRenderKey,
} from "../lib/pdfDisplay";
import {
  computeWheelPanDelta,
  computeWheelTargetZoom,
  detectWheelZoomInputMode,
  isMiddleMouseButton,
  resolvePreviewKeyAction,
  type ViewerPanKey,
} from "../lib/viewerState";
import {
  isWindowsPlatform,
  shouldSmoothWindowsWheel,
  stepSmoothScroll,
} from "../lib/smoothWheel";
import { getDrawingBytes } from "../lib/tauriApi";
import { useI18n } from "../contexts/I18nContext";
import { usePdfDisplay } from "../contexts/PdfDisplayContext";
import { Button, EmptyState, IconButton } from "./ui";

if (!GlobalWorkerOptions.workerSrc) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface MeasurementDimensionPdfPreviewProps {
  active?: boolean;
  drawingId: string;
  columns: readonly MeasurementColumnSpec[];
  allDimensions: readonly Dimension[];
  onViewInDrawing?: (dimensionId: string) => void;
}

const MAX_CANVAS_EDGE = 2400;
const MIN_ZOOM_FACTOR = 0.5;
const MAX_ZOOM_FACTOR = 6.0;

interface ViewTransform {
  zoomFactor: number;
  panX: number;
  panY: number;
}

export function MeasurementDimensionPdfPreview({
  active = true,
  drawingId,
  columns,
  allDimensions,
  onViewInDrawing,
}: MeasurementDimensionPdfPreviewProps) {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const { displaySettings } = usePdfDisplay();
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
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const [view, setView] = useState<ViewTransform>({
    zoomFactor: 1,
    panX: 0,
    panY: 0,
  });
  const viewRef = useRef(view);
  viewRef.current = view;
  const wheelPanRafRef = useRef<number | null>(null);
  const wheelPanTargetRef = useRef<{ panX: number; panY: number } | null>(null);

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
  const isHoveredRef = useRef(false);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const pressedPanKeysRef = useRef<Set<ViewerPanKey>>(new Set());
  const panRafRef = useRef<number | null>(null);
  const lastPanFrameTimeRef = useRef<number | null>(null);

  const selectionSignature = useMemo(
    () => columns.map((c) => c.key).join("|"),
    [columns],
  );

  useEffect(() => {
    setFocusIndex(null);
  }, [selectionSignature]);

  const dimsById = useMemo(
    () => new Map(allDimensions.map((d) => [d.id, d])),
    [allDimensions],
  );

  const primaryDimension = columns[0]?.dimension ?? null;

  const { primaryBoxMarkers, pointMarkers, noteMarkers } = useMemo(() => {
    const boxes: Array<{ id: string; label: string; marker: MarkerPosition }> =
      [];
    const points: Array<{ id: string; label: string; marker: MarkerPosition }> =
      [];
    const notes: Array<{ id: string; label: string; marker: MarkerPosition }> =
      [];
    const seenDimIds = new Set<string>();
    const seenPointIds = new Set<string>();
    const seenNoteIds = new Set<string>();

    for (const col of columns) {
      const dim = col.dimension;
      if (!seenDimIds.has(dim.id)) {
        seenDimIds.add(dim.id);
        if (dim.marker) {
          const isPt = getAnnotationKind(dim) === "point";
          const item = {
            id: dim.id,
            label: dim.name.trim() || `#${dim.balloonNumber}`,
            marker: dim.marker,
          };
          if (isPt) {
            seenPointIds.add(dim.id);
            points.push(item);
          } else {
            boxes.push(item);
          }
        }
      }

      const ptIds = col.linkedPointIds ?? dim.linkedPointIds ?? [];
      for (const pid of ptIds) {
        if (seenPointIds.has(pid)) continue;
        const pt = dimsById.get(pid);
        if (!pt || getAnnotationKind(pt) !== "point" || !pt.marker) continue;
        if (pt.marker.drawingId !== drawingId) continue;
        seenPointIds.add(pid);
        points.push({
          id: pt.id,
          label: pt.name.trim() || `#${pt.balloonNumber}`,
          marker: pt.marker,
        });
      }

      for (const nid of dim.linkedNoteIds ?? []) {
        if (seenNoteIds.has(nid)) continue;
        const note = dimsById.get(nid);
        if (!note || getAnnotationKind(note) !== "note" || !note.marker) {
          continue;
        }
        if (note.marker.drawingId !== drawingId) continue;
        seenNoteIds.add(nid);
        notes.push({
          id: note.id,
          label: note.name.trim() || `#${note.balloonNumber}`,
          marker: note.marker,
        });
      }
    }

    return {
      primaryBoxMarkers: boxes,
      pointMarkers: points,
      noteMarkers: notes,
    };
  }, [columns, dimsById, drawingId]);

  const focusTargets = useMemo(
    () => buildMultiPreviewFocusTargets(columns, allDimensions),
    [allDimensions, columns],
  );

  const activeTarget =
    focusIndex !== null && focusTargets.length > 0
      ? focusTargets[focusIndex % focusTargets.length] ?? null
      : null;

  const firstMarker =
    primaryBoxMarkers[0]?.marker ??
    pointMarkers[0]?.marker ??
    noteMarkers[0]?.marker ??
    null;

  const activePage = activeTarget?.page ?? firstMarker?.page ?? null;

  const focusRegion = useMemo(() => {
    if (activeTarget) {
      return computeFocusTargetRegion(activeTarget);
    }
    if (!firstMarker) return null;
    const samePageExtras = [
      ...primaryBoxMarkers
        .filter((b) => b.marker.page === firstMarker.page)
        .map((b) => b.marker),
      ...pointMarkers
        .filter((p) => p.marker.page === firstMarker.page)
        .map((p) => p.marker),
      ...noteMarkers
        .filter((n) => n.marker.page === firstMarker.page)
        .map((n) => n.marker),
    ];
    return computeMarkerFocusRegion(firstMarker, samePageExtras);
  }, [activeTarget, firstMarker, noteMarkers, pointMarkers, primaryBoxMarkers]);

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
      loadDrawing2dDocument(bytes).promise,
    );
    pdfDocCacheRef.current = { drawingId: targetDrawingId, promise };
    return promise;
  }, []);

  const renderedPageKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!active) return;
    if (activePage === null || !drawingId) {
      renderedPageKeyRef.current = null;
      setPageSize(null);
      setLoading(false);
      setError(null);
      return;
    }

    const renderKey = `${drawingId}::${activePage}::${getPdfDisplayCanvasRenderKey(displaySettings)}`;
    if (renderedPageKeyRef.current === renderKey && pageSize !== null) {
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
        const pageNum = Math.max(1, Math.min(pdfDoc.numPages, activePage));
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const maxEdge = Math.max(baseViewport.width, baseViewport.height);
        const renderScale = Math.min(
          2.0,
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
          renderedPageKeyRef.current = renderKey;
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
  }, [
    active,
    activePage,
    displaySettings.lineWeightMode,
    displaySettings.customLineWidth,
    displaySettings.highContrast,
    drawingId,
    getOrLoadPdfDoc,
    pageSize,
  ]);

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

  useEffect(() => {
    resetView();
  }, [selectionSignature, resetView]);

  const handleResetOverview = useCallback(() => {
    if (focusIndex !== null) {
      setFocusIndex(null);
    } else {
      resetView();
    }
  }, [focusIndex, resetView]);

  const handleCycleFocus = useCallback(() => {
    if (focusTargets.length === 0) return;
    setFocusIndex((prev) =>
      prev === null ? 0 : (prev + 1) % focusTargets.length,
    );
  }, [focusTargets.length]);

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

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !firstMarker) return;
    const isMacPlatform =
      typeof navigator !== "undefined" &&
      /mac/i.test(`${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`);
    const isWinPlatform = isWindowsPlatform();

    const cancelWheelPan = () => {
      if (wheelPanRafRef.current !== null) {
        cancelAnimationFrame(wheelPanRafRef.current);
        wheelPanRafRef.current = null;
      }
      wheelPanTargetRef.current = null;
    };

    const startWheelPanLoop = () => {
      if (wheelPanRafRef.current !== null) return;
      let lastTime = performance.now();
      const tick = (now: number) => {
        wheelPanRafRef.current = null;
        const target = wheelPanTargetRef.current;
        if (!target) return;
        const dtMs = Math.min(64, Math.max(0, now - lastTime));
        lastTime = now;
        const cur = viewRef.current;
        const nextPanX = stepSmoothScroll(cur.panX, target.panX, dtMs);
        const nextPanY = stepSmoothScroll(cur.panY, target.panY, dtMs);
        setView((prev) => {
          const next = { ...prev, panX: nextPanX, panY: nextPanY };
          viewRef.current = next;
          return next;
        });
        if (nextPanX === target.panX && nextPanY === target.panY) {
          wheelPanTargetRef.current = null;
          return;
        }
        wheelPanRafRef.current = requestAnimationFrame(tick);
      };
      wheelPanRafRef.current = requestAnimationFrame(tick);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.metaKey || e.ctrlKey) {
        cancelWheelPan();
        const rect = el.getBoundingClientRect();
        const anchorX = e.clientX - rect.left;
        const anchorY = e.clientY - rect.top;
        const inputMode = detectWheelZoomInputMode(e, isMacPlatform);
        setView((prev) => {
          const nextZoom = computeWheelTargetZoom(
            prev.zoomFactor,
            e.deltaY,
            MIN_ZOOM_FACTOR,
            MAX_ZOOM_FACTOR,
            inputMode,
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
        return;
      }

      const { dx, dy } = computeWheelPanDelta(e, viewportSize);
      if (dx === 0 && dy === 0) return;

      if (shouldSmoothWindowsWheel(e, isWinPlatform)) {
        const base = wheelPanTargetRef.current ?? viewRef.current;
        wheelPanTargetRef.current = {
          panX: base.panX - dx,
          panY: base.panY - dy,
        };
        startWheelPanLoop();
        return;
      }

      cancelWheelPan();
      setView((prev) => ({
        ...prev,
        panX: prev.panX - dx,
        panY: prev.panY - dy,
      }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", cancelWheelPan, { passive: true });
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", cancelWheelPan);
      cancelWheelPan();
    };
  }, [baseScale, firstMarker, viewportSize]);

  useEffect(() => {
    if (!active || !firstMarker) return;

    const stopPanLoop = () => {
      if (panRafRef.current !== null) {
        cancelAnimationFrame(panRafRef.current);
        panRafRef.current = null;
      }
      lastPanFrameTimeRef.current = null;
    };

    const stepPanLoop = (timestamp: number) => {
      const keys = pressedPanKeysRef.current;
      if (keys.size === 0) {
        stopPanLoop();
        return;
      }
      const prevTime = lastPanFrameTimeRef.current ?? timestamp;
      lastPanFrameTimeRef.current = timestamp;
      const dt = Math.min(0.05, Math.max(0.001, (timestamp - prevTime) / 1000));
      const speedPxPerSec = 420;
      let vx = 0;
      let vy = 0;
      if (keys.has("a")) vx -= 1;
      if (keys.has("d")) vx += 1;
      if (keys.has("w")) vy -= 1;
      if (keys.has("s")) vy += 1;
      if (vx !== 0 || vy !== 0) {
        const len = Math.hypot(vx, vy);
        const dx = (vx / len) * speedPxPerSec * dt;
        const dy = (vy / len) * speedPxPerSec * dt;
        setView((prev) => ({
          ...prev,
          panX: prev.panX - dx,
          panY: prev.panY - dy,
        }));
      }
      panRafRef.current = requestAnimationFrame(stepPanLoop);
    };

    const startPanLoop = () => {
      if (panRafRef.current !== null) return;
      lastPanFrameTimeRef.current = performance.now();
      panRafRef.current = requestAnimationFrame(stepPanLoop);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl?.closest("[data-measurement-grid='true']") &&
        !isHoveredRef.current
      ) {
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      const action = resolvePreviewKeyAction({
        key: e.key,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        isComposing: e.isComposing,
        targetTagName: targetEl?.tagName,
        targetIsContentEditable: targetEl?.isContentEditable,
      });
      if (!action) return;

      if (action.type === "focus") {
        e.preventDefault();
        handleCycleFocus();
        return;
      }
      if (action.type === "fit") {
        e.preventDefault();
        handleResetOverview();
        return;
      }
      if (action.type === "zoom") {
        e.preventDefault();
        const el = viewportRef.current;
        const rect = el?.getBoundingClientRect();
        const pt = lastPointerPosRef.current;
        const anchorX =
          rect && pt && pt.x >= rect.left && pt.x <= rect.right
            ? pt.x - rect.left
            : viewportSize.width / 2;
        const anchorY =
          rect && pt && pt.y >= rect.top && pt.y <= rect.bottom
            ? pt.y - rect.top
            : viewportSize.height / 2;
        const factor = action.direction === "in" ? 1.18 : 1 / 1.18;
        applyZoomAtPoint(view.zoomFactor * factor, anchorX, anchorY);
        return;
      }
      if (action.type === "pan") {
        e.preventDefault();
        pressedPanKeysRef.current.add(action.key);
        startPanLoop();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase();
      if (lower === "w" || lower === "a" || lower === "s" || lower === "d") {
        pressedPanKeysRef.current.delete(lower);
        if (pressedPanKeysRef.current.size === 0) {
          stopPanLoop();
        }
      }
    };

    const onWindowBlur = () => {
      pressedPanKeysRef.current.clear();
      stopPanLoop();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
      pressedPanKeysRef.current.clear();
      stopPanLoop();
    };
  }, [
    active,
    applyZoomAtPoint,
    firstMarker,
    handleCycleFocus,
    handleResetOverview,
    view.zoomFactor,
    viewportSize.height,
    viewportSize.width,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.button !== 0 && !isMiddleMouseButton(e.button)) || !firstMarker) return;
    if (isMiddleMouseButton(e.button)) {
      e.preventDefault();
    }
    e.currentTarget.focus({ preventScroll: true });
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
    lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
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
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            {t("measurement.detailSidebar.drawingPreview")}
          </span>
          {activePage !== null && (
            <span className="shrink-0 rounded border border-border-subtle bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] text-ink-subtle">
              P.{activePage}
            </span>
          )}
          {activeTarget && (
            <span className="truncate rounded border border-blue-500/40 bg-blue-500/10 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">
              {((focusIndex ?? 0) % focusTargets.length) + 1}/{focusTargets.length}
              {" · "}
              {activeTarget.label}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {firstMarker && (
            <>
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={`${t("measurement.detailSidebar.zoomOut")} (Q)`}
                title={`${t("measurement.detailSidebar.zoomOut")} (Q)`}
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
                aria-label={`${t("measurement.detailSidebar.zoomIn")} (E)`}
                title={`${t("measurement.detailSidebar.zoomIn")} (E)`}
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
              {focusTargets.length > 0 && (
                <button
                  type="button"
                  aria-label={`${t("measurement.detailSidebar.cycleFocus")} (F)`}
                  title={`${t("measurement.detailSidebar.cycleFocus")} (F)`}
                  onClick={handleCycleFocus}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
                >
                  <Focus
                    className={`h-3 w-3 ${
                      focusIndex !== null ? "text-blue-400" : ""
                    }`}
                  />
                  <span className="font-mono text-[9px] text-ink-subtle">F</span>
                </button>
              )}
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={`${t("measurement.detailSidebar.resetView")} (R)`}
                title={`${t("measurement.detailSidebar.resetView")} (R)`}
                onClick={handleResetOverview}
              >
                <RotateCcw className="h-3 w-3" />
              </IconButton>
            </>
          )}
          {primaryDimension && onViewInDrawing && (
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={t("measurement.viewInDrawing")}
              title={t("measurement.viewInDrawing")}
              onClick={() => onViewInDrawing(primaryDimension.id)}
            >
              <Crosshair className="h-3 w-3" />
            </IconButton>
          )}
        </div>
      </div>

      {!firstMarker ? (
        <div className="flex h-[170px] items-center justify-center rounded border border-border-subtle bg-surface-chrome/70 p-3">
          <EmptyState
            size="sm"
            icon={<MapPin className="h-4 w-4" />}
            title={t("measurement.detailSidebar.noMarkerTitle")}
            description={t("measurement.detailSidebar.noMarkerDesc")}
            actions={
              primaryDimension && onViewInDrawing ? (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => onViewInDrawing(primaryDimension.id)}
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
          tabIndex={0}
          onPointerEnter={() => {
            isHoveredRef.current = true;
          }}
          onPointerLeave={() => {
            isHoveredRef.current = false;
          }}
          onMouseDownCapture={(e) => {
            if (isMiddleMouseButton(e.button)) {
              e.preventDefault();
            }
          }}
          onAuxClickCapture={(e) => {
            if (isMiddleMouseButton(e.button)) {
              e.preventDefault();
            }
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative h-[210px] w-full cursor-grab overflow-hidden rounded border border-border-subtle bg-surface-chrome outline-none focus-visible:ring-1 focus-visible:ring-blue-500/60 active:cursor-grabbing select-none"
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
          </div>

          {/* Screen-space Drawing-module-consistent marker overlay */}
          {pageSize && activePage !== null && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              {primaryBoxMarkers
                .filter((b) => b.marker.page === activePage)
                .map((box) => (
                  <div
                    key={box.id}
                    style={{
                      left:
                        box.marker.x * pageSize.width * effectiveScale +
                        view.panX,
                      top:
                        box.marker.y * pageSize.height * effectiveScale +
                        view.panY,
                      width: Math.max(
                        12,
                        (box.marker.width || 0.04) *
                          pageSize.width *
                          effectiveScale,
                      ),
                      height: Math.max(
                        10,
                        (box.marker.height || 0.025) *
                          pageSize.height *
                          effectiveScale,
                      ),
                    }}
                    className="absolute z-30 rounded-[2px] border-[1.5px] border-rose-500 bg-rose-500/[0.07] shadow-[0_0_0_2px_rgba(244,63,94,0.22)]"
                  >
                    <span
                      style={{ left: "-1px", bottom: "100%" }}
                      className="absolute whitespace-nowrap rounded-[2px] bg-rose-600 px-1 py-[1px] font-mono text-[10px] font-semibold leading-tight text-white shadow-sm"
                    >
                      {box.label}
                    </span>
                  </div>
                ))}

              {noteMarkers
                .filter((n) => n.marker.page === activePage)
                .map((note) => (
                  <div
                    key={note.id}
                    style={{
                      left:
                        note.marker.x * pageSize.width * effectiveScale +
                        view.panX,
                      top:
                        note.marker.y * pageSize.height * effectiveScale +
                        view.panY,
                      width: Math.max(
                        12,
                        (note.marker.width || 0.04) *
                          pageSize.width *
                          effectiveScale,
                      ),
                      height: Math.max(
                        10,
                        (note.marker.height || 0.025) *
                          pageSize.height *
                          effectiveScale,
                      ),
                    }}
                    className="absolute z-30 rounded-[2px] border-[1.5px] border-rose-500 bg-rose-500/[0.07] shadow-[0_0_0_2px_rgba(244,63,94,0.22)]"
                  >
                    <span
                      style={{ left: "-1px", bottom: "100%" }}
                      className="absolute whitespace-nowrap rounded-[2px] bg-rose-600 px-1 py-[1px] font-mono text-[10px] font-semibold leading-tight text-white shadow-sm"
                    >
                      {note.label}
                    </span>
                  </div>
                ))}

              {pointMarkers
                .filter((pt) => pt.marker.page === activePage)
                .map((pt) => (
                  <div
                    key={pt.id}
                    style={{
                      left:
                        (pt.marker.x + pt.marker.width / 2) *
                          pageSize.width *
                          effectiveScale +
                        view.panX,
                      top:
                        (pt.marker.y + pt.marker.height / 2) *
                          pageSize.height *
                          effectiveScale +
                        view.panY,
                    }}
                    className="absolute z-30 -translate-x-1/2 -translate-y-1/2"
                  >
                    <div className="flex h-4 w-4 items-center justify-center rounded-full border-[1.5px] border-purple-400 bg-purple-500/25 shadow-[0_0_0_2.5px_rgba(168,85,247,0.3)]">
                      <span className="h-1.5 w-1.5 rounded-full bg-purple-400" />
                    </div>
                    <span
                      style={{ left: "12px", top: "12px" }}
                      className="absolute whitespace-nowrap rounded-[2px] bg-purple-600 px-1 py-[1px] font-mono text-[10px] font-semibold leading-tight text-white shadow-sm"
                    >
                      {pt.label}
                    </span>
                  </div>
                ))}
            </div>
          )}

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
