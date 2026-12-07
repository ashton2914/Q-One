import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Focus,
  Hand,
  Lock,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  RotateCcw,
  Slash,
  Trash2,
  Unlock,
} from "lucide-react";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type {
  Dimension,
  MetrologyAuxLine,
  MetrologyFigure,
  MetrologyFigureView,
  MetrologyPoint,
} from "../types/project";
import {
  clampNormalizedCoord,
  findOverlaysInNormalizedRect,
  isMetrologyLineNameTaken,
  isMetrologyPointNameTaken,
  nextMetrologyLineName,
  nextMetrologyPointName,
  toggleMetrologyFigureLock,
} from "../lib/metrology";
import {
  DEFAULT_PDF_DISPLAY_SETTINGS,
  buildPdfCanvasFilter,
  configureLineWeightContext,
  type PdfDisplaySettings,
} from "../lib/pdfDisplay";
import {
  computeWheelPanDelta,
  computeWheelTargetZoom,
  detectWheelZoomInputMode,
} from "../lib/viewerState";
import {
  getDrawingBytes,
  getProjectAssetBytes,
  loadAppSettings,
} from "../lib/tauriApi";
import { useI18n } from "../contexts/I18nContext";
import { Badge, Button, FloatingMenu, IconButton } from "./ui";

if (!GlobalWorkerOptions.workerSrc) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const MAX_CANVAS_EDGE = 2400;
const MIN_ZOOM_FACTOR = 0.25;
const MAX_ZOOM_FACTOR = 8.0;

type CanvasTool = "pan" | "select" | "point" | "line";

function makeOverlayKey(kind: "point" | "line", id: string): string {
  return `${kind}:${id}`;
}

function parseOverlayKey(
  key: string,
): { kind: "point" | "line"; id: string } | null {
  if (key.startsWith("point:")) {
    return { kind: "point", id: key.slice("point:".length) };
  }
  if (key.startsWith("line:")) {
    return { kind: "line", id: key.slice("line:".length) };
  }
  return null;
}

export interface MetrologyFigureCanvasProps {
  figure: MetrologyFigure;
  dimension: Dimension | null;
  allDimensionPoints: readonly MetrologyPoint[];
  allDimensionLines: readonly MetrologyAuxLine[];
  onChangeFigure: (next: MetrologyFigure) => void;
  onPasteImageFile?: (file: File) => void;
  onNotify?: (kind: "info" | "error", text: string) => void;
}

function makeLocalId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function MetrologyFigureCanvas({
  figure,
  dimension,
  allDimensionPoints,
  allDimensionLines,
  onChangeFigure,
  onPasteImageFile,
  onNotify,
}: MetrologyFigureCanvasProps) {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const pdfDocCacheRef = useRef<{
    drawingId: string;
    promise: Promise<PDFDocumentProxy>;
  } | null>(null);

  const [displaySettings, setDisplaySettings] = useState<PdfDisplaySettings>(
    DEFAULT_PDF_DISPLAY_SETTINGS,
  );
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [contentSize, setContentSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tool, setTool] = useState<CanvasTool>("pan");
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [marqueeBox, setMarqueeBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [editingLabel, setEditingLabel] = useState<{
    kind: "point" | "line";
    id: string;
    value: string;
  } | null>(null);

  // Line drawing rubber-band state
  const [lineDraftStart, setLineDraftStart] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [lineDraftCursor, setLineDraftCursor] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const figureRef = useRef(figure);
  figureRef.current = figure;

  // Load PDF display settings
  useEffect(() => {
    let cancelled = false;
    void loadAppSettings().then((s) => {
      if (!cancelled) setDisplaySettings(s.pdfDisplay);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Measure viewport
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

  // Clean up PDF doc cache on unmount
  useEffect(() => {
    return () => {
      const cached = pdfDocCacheRef.current;
      pdfDocCacheRef.current = null;
      if (cached) {
        void cached.promise.then((doc) => doc.destroy()).catch(() => {});
      }
    };
  }, []);

  // Reset tool & draft when figure locks or switches
  useEffect(() => {
    if (figure.locked) {
      setTool("pan");
      setLineDraftStart(null);
      setLineDraftCursor(null);
      setEditingLabel(null);
      setSelectedKeys(new Set());
      setMarqueeBox(null);
      setContextMenu(null);
    }
  }, [figure.locked, figure.id]);

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [contextMenu]);

  // Load PDF or Image content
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

  const renderedPdfKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (figure.sourceKind !== "pdf") {
      renderedPdfKeyRef.current = null;
      return;
    }
    const drawingId = figure.drawingId;
    const pageNumReq = figure.page ?? 1;
    if (!drawingId) {
      setContentSize(null);
      setError("Missing drawing reference.");
      return;
    }

    const renderKey = `${drawingId}::${pageNumReq}::${JSON.stringify(displaySettings)}`;
    if (renderedPdfKeyRef.current === renderKey && contentSize !== null) {
      return;
    }

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null;
    setLoading(true);
    setError(null);

    void getOrLoadPdfDoc(drawingId)
      .then(async (pdfDoc) => {
        if (cancelled) return;
        const clampedPage = Math.max(1, Math.min(pdfDoc.numPages, pageNumReq));
        const page = await pdfDoc.getPage(clampedPage);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1 });
        const maxEdge = Math.max(baseVp.width, baseVp.height);
        const renderScale = Math.min(2.0, MAX_CANVAS_EDGE / Math.max(1, maxEdge));
        const viewport = page.getViewport({ scale: renderScale });

        const canvas = pdfCanvasRef.current;
        if (!canvas || cancelled) return;

        const w = Math.max(1, Math.round(viewport.width));
        const h = Math.max(1, Math.round(viewport.height));
        canvas.width = w;
        canvas.height = h;

        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Unable to acquire 2D canvas context.");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        configureLineWeightContext(
          ctx,
          displaySettings,
          window.devicePixelRatio || 1,
        );

        renderTask = page.render({ canvas, canvasContext: ctx, viewport });
        await renderTask.promise;
        if (!cancelled) {
          renderedPdfKeyRef.current = renderKey;
          setContentSize({ width: w, height: h });
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : "Failed to render PDF.";
        if (msg.toLowerCase().includes("cancel")) return;
        setError(msg);
        setLoading(false);
      });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [
    figure.sourceKind,
    figure.drawingId,
    figure.page,
    displaySettings,
    getOrLoadPdfDoc,
    contentSize,
  ]);

  useEffect(() => {
    if (figure.sourceKind !== "image") {
      setImageUrl(null);
      return;
    }
    const assetId = figure.assetId;
    if (!assetId) {
      setContentSize(null);
      setError("Missing image asset reference.");
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);

    void getProjectAssetBytes(assetId)
      .then((bytes) => {
        if (cancelled) return;
        const blob = new Blob([bytes.slice()]);
        objectUrl = URL.createObjectURL(blob);
        setImageUrl(objectUrl);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load image.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [figure.sourceKind, figure.assetId]);

  const baseScale = useMemo(() => {
    if (
      !contentSize ||
      viewportSize.width <= 0 ||
      viewportSize.height <= 0
    ) {
      return 1;
    }
    return (
      Math.min(
        viewportSize.width / Math.max(1, contentSize.width),
        viewportSize.height / Math.max(1, contentSize.height),
      ) * 0.94
    );
  }, [contentSize, viewportSize.height, viewportSize.width]);

  const effectiveScale = baseScale * figure.view.zoomFactor;

  const centeredPan = useMemo(() => {
    if (!contentSize || viewportSize.width <= 0 || viewportSize.height <= 0) {
      return { panX: 0, panY: 0 };
    }
    const scaledW = contentSize.width * effectiveScale;
    const scaledH = contentSize.height * effectiveScale;
    return {
      panX: (viewportSize.width - scaledW) / 2,
      panY: (viewportSize.height - scaledH) / 2,
    };
  }, [contentSize, effectiveScale, viewportSize.height, viewportSize.width]);

  const updateView = useCallback(
    (nextView: MetrologyFigureView) => {
      onChangeFigure({
        ...figureRef.current,
        view: nextView,
      });
    },
    [onChangeFigure],
  );

  // Auto-center new untouched views once contentSize & viewportSize are ready
  const autoCenteredIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!contentSize || viewportSize.width <= 0 || viewportSize.height <= 0) {
      return;
    }
    if (autoCenteredIdRef.current === figure.id) return;
    if (
      figure.view.zoomFactor === 1 &&
      figure.view.panX === 0 &&
      figure.view.panY === 0
    ) {
      autoCenteredIdRef.current = figure.id;
      updateView({
        zoomFactor: 1,
        panX: centeredPan.panX,
        panY: centeredPan.panY,
      });
    } else {
      autoCenteredIdRef.current = figure.id;
    }
  }, [
    centeredPan.panX,
    centeredPan.panY,
    contentSize,
    figure.id,
    figure.view.panX,
    figure.view.panY,
    figure.view.zoomFactor,
    updateView,
    viewportSize.height,
    viewportSize.width,
  ]);

  const handleResetView = useCallback(() => {
    if (!contentSize || viewportSize.width <= 0 || viewportSize.height <= 0) {
      return;
    }
    const scaledW = contentSize.width * baseScale;
    const scaledH = contentSize.height * baseScale;
    updateView({
      zoomFactor: 1,
      panX: (viewportSize.width - scaledW) / 2,
      panY: (viewportSize.height - scaledH) / 2,
    });
  }, [baseScale, contentSize, updateView, viewportSize.height, viewportSize.width]);

  const handleFocusDimension = useCallback(() => {
    if (
      !contentSize ||
      viewportSize.width <= 0 ||
      viewportSize.height <= 0 ||
      !dimension?.marker ||
      figure.sourceKind !== "pdf"
    ) {
      return;
    }
    const m = dimension.marker;
    const padX = Math.max(0.06, m.width * 1.4);
    const padY = Math.max(0.06, m.height * 1.8);
    const regionW = Math.min(1, m.width + padX * 2) * contentSize.width;
    const regionH = Math.min(1, m.height + padY * 2) * contentSize.height;
    const targetEff =
      Math.min(
        viewportSize.width / Math.max(1, regionW),
        viewportSize.height / Math.max(1, regionH),
      ) * 0.85;
    const nextZoom = Math.max(
      MIN_ZOOM_FACTOR,
      Math.min(MAX_ZOOM_FACTOR, targetEff / baseScale),
    );
    const eff = baseScale * nextZoom;
    const cx = (m.x + m.width / 2) * contentSize.width;
    const cy = (m.y + m.height / 2) * contentSize.height;
    updateView({
      zoomFactor: nextZoom,
      panX: viewportSize.width / 2 - cx * eff,
      panY: viewportSize.height / 2 - cy * eff,
    });
  }, [
    baseScale,
    contentSize,
    dimension?.marker,
    figure.sourceKind,
    updateView,
    viewportSize.height,
    viewportSize.width,
  ]);

  const applyZoomAtPoint = useCallback(
    (nextZoomRaw: number, anchorX: number, anchorY: number) => {
      if (!contentSize) return;
      const prevView = figureRef.current.view;
      const nextZoom = Math.max(
        MIN_ZOOM_FACTOR,
        Math.min(MAX_ZOOM_FACTOR, nextZoomRaw),
      );
      if (Math.abs(nextZoom - prevView.zoomFactor) < 0.0001) return;
      const prevEff = baseScale * prevView.zoomFactor;
      const nextEff = baseScale * nextZoom;
      const contentX = (anchorX - prevView.panX) / prevEff;
      const contentY = (anchorY - prevView.panY) / prevEff;
      updateView({
        zoomFactor: nextZoom,
        panX: anchorX - contentX * nextEff,
        panY: anchorY - contentY * nextEff,
      });
    },
    [baseScale, contentSize, updateView],
  );

  // Wheel zoom / pan (only when unlocked)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (figureRef.current.locked) return;
      e.preventDefault();
      const isMac =
        typeof navigator !== "undefined" &&
        navigator.platform.toUpperCase().includes("MAC");
      const shouldZoom = e.ctrlKey || e.metaKey;
      if (shouldZoom) {
        const mode = detectWheelZoomInputMode(
          {
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            deltaMode: e.deltaMode,
            deltaY: e.deltaY,
          },
          isMac,
        );
        const rect = el.getBoundingClientRect();
        const anchorX = e.clientX - rect.left;
        const anchorY = e.clientY - rect.top;
        const targetZoom = computeWheelTargetZoom(
          figureRef.current.view.zoomFactor,
          e.deltaY,
          MIN_ZOOM_FACTOR,
          MAX_ZOOM_FACTOR,
          mode,
        );
        applyZoomAtPoint(targetZoom, anchorX, anchorY);
      } else {
        const delta = computeWheelPanDelta(
          {
            deltaX: e.deltaX,
            deltaY: e.deltaY,
            deltaMode: e.deltaMode,
            shiftKey: e.shiftKey,
          },
          { width: el.clientWidth, height: el.clientHeight },
        );
        const prev = figureRef.current.view;
        updateView({
          ...prev,
          panX: prev.panX - delta.dx,
          panY: prev.panY - delta.dy,
        });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyZoomAtPoint, updateView]);

  const clientToNormalized = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const el = viewportRef.current;
      if (!el || !contentSize) return null;
      const rect = el.getBoundingClientRect();
      const vx = clientX - rect.left;
      const vy = clientY - rect.top;
      const { panX, panY, zoomFactor } = figureRef.current.view;
      const eff = baseScale * zoomFactor;
      return {
        x: clampNormalizedCoord((vx - panX) / (contentSize.width * eff)),
        y: clampNormalizedCoord((vy - panY) / (contentSize.height * eff)),
      };
    },
    [baseScale, contentSize],
  );

  const normalizedToViewport = useCallback(
    (nx: number, ny: number): { x: number; y: number } => {
      if (!contentSize) return { x: 0, y: 0 };
      const { panX, panY } = figure.view;
      return {
        x: panX + nx * contentSize.width * effectiveScale,
        y: panY + ny * contentSize.height * effectiveScale,
      };
    },
    [contentSize, effectiveScale, figure.view],
  );

  // Pointer pan, marquee select & overlay drag state
  const dragStateRef = useRef<
    | {
        mode: "pan";
        pointerId: number;
        startClientX: number;
        startClientY: number;
        startPanX: number;
        startPanY: number;
        moved: boolean;
      }
    | {
        mode: "marquee";
        pointerId: number;
        startClientX: number;
        startClientY: number;
        additive: boolean;
        moved: boolean;
      }
    | {
        mode: "point";
        pointerId: number;
        pointId: string;
        startClientX: number;
        startClientY: number;
        moved: boolean;
      }
    | {
        mode: "line-end";
        pointerId: number;
        lineId: string;
        endpoint: 1 | 2;
        startClientX: number;
        startClientY: number;
        moved: boolean;
      }
    | null
  >(null);

  const selectOverlay = useCallback(
    (kind: "point" | "line", id: string, additive: boolean) => {
      const key = makeOverlayKey(kind, id);
      setSelectedKeys((prev) => {
        if (!additive) {
          return new Set([key]);
        }
        const next = new Set(prev);
        if (next.has(key)) {
          next.delete(key);
        } else {
          next.add(key);
        }
        return next;
      });
    },
    [],
  );

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (figure.locked || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-canvas-ui='true']")) return;
    setContextMenu(null);
    viewportRef.current?.focus();

    if (tool === "point") {
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      const nextPt: MetrologyPoint = {
        id: makeLocalId("mpt"),
        name: nextMetrologyPointName(allDimensionPoints),
        x: norm.x,
        y: norm.y,
      };
      onChangeFigure({
        ...figure,
        points: [...figure.points, nextPt],
      });
      setSelectedKeys(new Set([makeOverlayKey("point", nextPt.id)]));
      return;
    }

    if (tool === "line") {
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      if (!lineDraftStart) {
        setLineDraftStart(norm);
        setLineDraftCursor(norm);
      } else {
        const nextLine: MetrologyAuxLine = {
          id: makeLocalId("mln"),
          name: nextMetrologyLineName(allDimensionLines),
          x1: lineDraftStart.x,
          y1: lineDraftStart.y,
          x2: norm.x,
          y2: norm.y,
        };
        onChangeFigure({
          ...figure,
          lines: [...figure.lines, nextLine],
        });
        setSelectedKeys(new Set([makeOverlayKey("line", nextLine.id)]));
        setLineDraftStart(null);
        setLineDraftCursor(null);
      }
      return;
    }

    if (tool === "select") {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        mode: "marquee",
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        additive: e.shiftKey || e.metaKey || e.ctrlKey,
        moved: false,
      };
      return;
    }

    // Hand (Pan) mode
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode: "pan",
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: figure.view.panX,
      startPanY: figure.view.panY,
      moved: false,
    };
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool === "line" && lineDraftStart) {
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (norm) setLineDraftCursor(norm);
    }

    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dist = Math.hypot(
      e.clientX - drag.startClientX,
      e.clientY - drag.startClientY,
    );
    if (!drag.moved && dist < 4) return;
    drag.moved = true;

    if (drag.mode === "pan") {
      updateView({
        ...figureRef.current.view,
        panX: drag.startPanX + (e.clientX - drag.startClientX),
        panY: drag.startPanY + (e.clientY - drag.startClientY),
      });
    } else if (drag.mode === "marquee") {
      const el = viewportRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const x1 = Math.max(0, Math.min(rect.width, drag.startClientX - rect.left));
      const y1 = Math.max(0, Math.min(rect.height, drag.startClientY - rect.top));
      const x2 = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const y2 = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      setMarqueeBox({
        left: Math.min(x1, x2),
        top: Math.min(y1, y2),
        width: Math.abs(x2 - x1),
        height: Math.abs(y2 - y1),
      });
    } else if (drag.mode === "point") {
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      onChangeFigure({
        ...figureRef.current,
        points: figureRef.current.points.map((p) =>
          p.id === drag.pointId ? { ...p, x: norm.x, y: norm.y } : p,
        ),
      });
    } else if (drag.mode === "line-end") {
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      onChangeFigure({
        ...figureRef.current,
        lines: figureRef.current.lines.map((ln) => {
          if (ln.id !== drag.lineId) return ln;
          return drag.endpoint === 1
            ? { ...ln, x1: norm.x, y1: norm.y }
            : { ...ln, x2: norm.x, y2: norm.y };
        }),
      });
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.mode === "marquee") {
      if (drag.moved) {
        const startNorm = clientToNormalized(drag.startClientX, drag.startClientY);
        const endNorm = clientToNormalized(e.clientX, e.clientY);
        if (startNorm && endNorm) {
          const hit = findOverlaysInNormalizedRect({
            points: figureRef.current.points,
            lines: figureRef.current.lines,
            minX: Math.min(startNorm.x, endNorm.x),
            maxX: Math.max(startNorm.x, endNorm.x),
            minY: Math.min(startNorm.y, endNorm.y),
            maxY: Math.max(startNorm.y, endNorm.y),
          });
          setSelectedKeys((prev) => {
            const next = drag.additive ? new Set(prev) : new Set<string>();
            for (const pid of hit.pointIds) next.add(makeOverlayKey("point", pid));
            for (const lid of hit.lineIds) next.add(makeOverlayKey("line", lid));
            return next;
          });
        }
      } else if (!drag.additive) {
        setSelectedKeys(new Set());
      }
      setMarqueeBox(null);
    } else if (!drag.moved && drag.mode === "pan") {
      setSelectedKeys(new Set());
    }
    dragStateRef.current = null;
  };

  const handleDeleteSelected = useCallback(() => {
    if (selectedKeys.size === 0 || figureRef.current.locked) return;
    const removePointIds = new Set<string>();
    const removeLineIds = new Set<string>();
    for (const key of selectedKeys) {
      const parsed = parseOverlayKey(key);
      if (!parsed) continue;
      if (parsed.kind === "point") removePointIds.add(parsed.id);
      else removeLineIds.add(parsed.id);
    }
    onChangeFigure({
      ...figureRef.current,
      points: figureRef.current.points.filter((p) => !removePointIds.has(p.id)),
      lines: figureRef.current.lines.filter((l) => !removeLineIds.has(l.id)),
    });
    setSelectedKeys(new Set());
    setContextMenu(null);
  }, [onChangeFigure, selectedKeys]);

  const handleCommitLabelEdit = () => {
    if (!editingLabel) return;
    const trimmed = editingLabel.value.trim();
    if (trimmed) {
      if (editingLabel.kind === "point") {
        if (isMetrologyPointNameTaken(allDimensionPoints, trimmed, editingLabel.id)) {
          onNotify?.(
            "error",
            t("metrology.duplicatePointName", { name: trimmed }),
          );
          setEditingLabel(null);
          return;
        }
        onChangeFigure({
          ...figure,
          points: figure.points.map((p) =>
            p.id === editingLabel.id ? { ...p, name: trimmed } : p,
          ),
        });
      } else {
        if (isMetrologyLineNameTaken(allDimensionLines, trimmed, editingLabel.id)) {
          onNotify?.(
            "error",
            t("metrology.duplicateLineName", { name: trimmed }),
          );
          setEditingLabel(null);
          return;
        }
        onChangeFigure({
          ...figure,
          lines: figure.lines.map((l) =>
            l.id === editingLabel.id ? { ...l, name: trimmed } : l,
          ),
        });
      }
    }
    setEditingLabel(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    if (e.key === "Escape") {
      if (contextMenu) {
        setContextMenu(null);
        return;
      }
      if (lineDraftStart) {
        setLineDraftStart(null);
        setLineDraftCursor(null);
        return;
      }
      if (tool !== "pan" && tool !== "select") {
        setTool("pan");
        return;
      }
      setSelectedKeys(new Set());
      return;
    }
    if (!figure.locked && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const lower = e.key.toLowerCase();
      if (lower === "c") {
        e.preventDefault();
        setTool("pan");
        setLineDraftStart(null);
        setLineDraftCursor(null);
      } else if (lower === "v") {
        e.preventDefault();
        setTool("select");
        setLineDraftStart(null);
        setLineDraftCursor(null);
      } else if (lower === "p") {
        e.preventDefault();
        setTool("point");
        setLineDraftStart(null);
        setLineDraftCursor(null);
      } else if (lower === "l") {
        e.preventDefault();
        setTool("line");
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedKeys.size > 0
      ) {
        e.preventDefault();
        handleDeleteSelected();
      }
    }
  };

  const openOverlayContextMenu = (
    e: React.MouseEvent,
    overlay?: { kind: "point" | "line"; id: string },
  ) => {
    if (figure.locked) return;
    e.preventDefault();
    e.stopPropagation();
    viewportRef.current?.focus();
    if (overlay) {
      const key = makeOverlayKey(overlay.kind, overlay.id);
      if (!selectedKeys.has(key)) {
        setSelectedKeys(new Set([key]));
      }
      setContextMenu({ x: e.clientX, y: e.clientY });
      return;
    }
    if (selectedKeys.size > 0) {
      setContextMenu({ x: e.clientX, y: e.clientY });
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (!onPasteImageFile) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          onPasteImageFile(file);
          return;
        }
      }
    }
  };

  const cursorClass = figure.locked
    ? "cursor-default"
    : tool === "point" || tool === "line"
      ? "cursor-crosshair"
      : tool === "select"
        ? "cursor-default"
        : "cursor-grab active:cursor-grabbing";

  const markerBoxViewport = useMemo(() => {
    if (
      figure.sourceKind !== "pdf" ||
      !dimension?.marker ||
      dimension.marker.drawingId !== figure.drawingId ||
      dimension.marker.page !== (figure.page ?? 1) ||
      !contentSize
    ) {
      return null;
    }
    const m = dimension.marker;
    const tl = normalizedToViewport(m.x, m.y);
    return {
      left: tl.x,
      top: tl.y,
      width: m.width * contentSize.width * effectiveScale,
      height: m.height * contentSize.height * effectiveScale,
    };
  }, [
    contentSize,
    dimension?.marker,
    effectiveScale,
    figure.drawingId,
    figure.page,
    figure.sourceKind,
    normalizedToViewport,
  ]);

  return (
    <div
      ref={viewportRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      onContextMenu={(e) => openOverlayContextMenu(e)}
      onPointerDown={handleViewportPointerDown}
      onPointerMove={handleViewportPointerMove}
      onPointerUp={handleViewportPointerUp}
      className={`group relative h-full w-full overflow-hidden bg-surface-canvas outline-none select-none ${cursorClass}`}
    >
      {/* Transformed Content Layer */}
      <div
        className="pointer-events-none absolute top-0 left-0"
        style={{
          width: contentSize?.width ?? 0,
          height: contentSize?.height ?? 0,
          transform: `translate(${figure.view.panX}px, ${figure.view.panY}px) scale(${effectiveScale})`,
          transformOrigin: "0 0",
        }}
      >
        {figure.sourceKind === "pdf" ? (
          <canvas
            ref={pdfCanvasRef}
            style={{
              filter: buildPdfCanvasFilter(displaySettings),
              display: contentSize ? "block" : "none",
            }}
          />
        ) : imageUrl ? (
          <img
            src={imageUrl}
            alt={figure.title}
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setContentSize({
                  width: img.naturalWidth,
                  height: img.naturalHeight,
                });
              }
            }}
            className="block max-w-none"
          />
        ) : null}
      </div>

      {/* Dimension Marker Highlight (for PDF) */}
      {markerBoxViewport && (
        <div
          className="pointer-events-none absolute rounded-[2px] border border-blue-400/80 bg-blue-500/10"
          style={{
            left: markerBoxViewport.left,
            top: markerBoxViewport.top,
            width: markerBoxViewport.width,
            height: markerBoxViewport.height,
          }}
        />
      )}

      {/* SVG Lines & Points Overlay (viewport-space for crisp strokes) */}
      {contentSize && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          {figure.lines.map((line) => {
            const p1 = normalizedToViewport(line.x1, line.y1);
            const p2 = normalizedToViewport(line.x2, line.y2);
            const isSel = selectedKeys.has(makeOverlayKey("line", line.id));
            return (
              <g key={line.id}>
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={isSel ? "#3b82f6" : "#38bdf8"}
                  strokeWidth={isSel ? 2.2 : 1.6}
                  strokeDasharray="6 3"
                />
                {!figure.locked && (
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="transparent"
                    strokeWidth={10}
                    className="pointer-events-auto cursor-pointer"
                    data-canvas-ui="true"
                    onPointerDown={(ev) => {
                      if (ev.button !== 0) return;
                      ev.stopPropagation();
                      viewportRef.current?.focus();
                      selectOverlay(
                        "line",
                        line.id,
                        ev.shiftKey || ev.metaKey || ev.ctrlKey,
                      );
                    }}
                    onContextMenu={(ev) =>
                      openOverlayContextMenu(ev, { kind: "line", id: line.id })
                    }
                  />
                )}
                {!figure.locked && (
                  <>
                    <circle
                      cx={p1.x}
                      cy={p1.y}
                      r={4.5}
                      fill={isSel ? "#3b82f6" : "#0a0a0a"}
                      stroke="#38bdf8"
                      strokeWidth={1.5}
                      className="pointer-events-auto cursor-move"
                      data-canvas-ui="true"
                      onPointerDown={(ev) => {
                        if (ev.button !== 0) return;
                        ev.stopPropagation();
                        viewportRef.current?.focus();
                        selectOverlay(
                          "line",
                          line.id,
                          ev.shiftKey || ev.metaKey || ev.ctrlKey,
                        );
                        viewportRef.current?.setPointerCapture(ev.pointerId);
                        dragStateRef.current = {
                          mode: "line-end",
                          pointerId: ev.pointerId,
                          lineId: line.id,
                          endpoint: 1,
                          startClientX: ev.clientX,
                          startClientY: ev.clientY,
                          moved: false,
                        };
                      }}
                      onContextMenu={(ev) =>
                        openOverlayContextMenu(ev, { kind: "line", id: line.id })
                      }
                    />
                    <circle
                      cx={p2.x}
                      cy={p2.y}
                      r={4.5}
                      fill={isSel ? "#3b82f6" : "#0a0a0a"}
                      stroke="#38bdf8"
                      strokeWidth={1.5}
                      className="pointer-events-auto cursor-move"
                      data-canvas-ui="true"
                      onPointerDown={(ev) => {
                        if (ev.button !== 0) return;
                        ev.stopPropagation();
                        viewportRef.current?.focus();
                        selectOverlay(
                          "line",
                          line.id,
                          ev.shiftKey || ev.metaKey || ev.ctrlKey,
                        );
                        viewportRef.current?.setPointerCapture(ev.pointerId);
                        dragStateRef.current = {
                          mode: "line-end",
                          pointerId: ev.pointerId,
                          lineId: line.id,
                          endpoint: 2,
                          startClientX: ev.clientX,
                          startClientY: ev.clientY,
                          moved: false,
                        };
                      }}
                      onContextMenu={(ev) =>
                        openOverlayContextMenu(ev, { kind: "line", id: line.id })
                      }
                    />
                  </>
                )}
              </g>
            );
          })}

          {/* Rubber-band preview when drawing a line */}
          {lineDraftStart && lineDraftCursor && (
            <line
              x1={normalizedToViewport(lineDraftStart.x, lineDraftStart.y).x}
              y1={normalizedToViewport(lineDraftStart.x, lineDraftStart.y).y}
              x2={normalizedToViewport(lineDraftCursor.x, lineDraftCursor.y).x}
              y2={normalizedToViewport(lineDraftCursor.x, lineDraftCursor.y).y}
              stroke="#38bdf8"
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
          )}

          {figure.points.map((pt) => {
            const pos = normalizedToViewport(pt.x, pt.y);
            const isSel = selectedKeys.has(makeOverlayKey("point", pt.id));
            return (
              <g key={pt.id}>
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={isSel ? 5.5 : 4.5}
                  fill={isSel ? "#3b82f6" : "#c084fc"}
                  stroke="#0a0a0a"
                  strokeWidth={1.5}
                  className={
                    figure.locked
                      ? "pointer-events-none"
                      : "pointer-events-auto cursor-move"
                  }
                  data-canvas-ui="true"
                  onPointerDown={(ev) => {
                    if (figure.locked || ev.button !== 0) return;
                    ev.stopPropagation();
                    viewportRef.current?.focus();
                    selectOverlay(
                      "point",
                      pt.id,
                      ev.shiftKey || ev.metaKey || ev.ctrlKey,
                    );
                    viewportRef.current?.setPointerCapture(ev.pointerId);
                    dragStateRef.current = {
                      mode: "point",
                      pointerId: ev.pointerId,
                      pointId: pt.id,
                      startClientX: ev.clientX,
                      startClientY: ev.clientY,
                      moved: false,
                    };
                  }}
                  onContextMenu={(ev) =>
                    openOverlayContextMenu(ev, { kind: "point", id: pt.id })
                  }
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* Marquee Selection Rectangle */}
      {marqueeBox && (
        <div
          className="pointer-events-none absolute z-20 border border-blue-400 bg-blue-500/15"
          style={{
            left: marqueeBox.left,
            top: marqueeBox.top,
            width: marqueeBox.width,
            height: marqueeBox.height,
          }}
        />
      )}

      {/* Crisp HTML Pill Labels for Points & Lines */}
      {contentSize &&
        figure.lines.map((line) => {
          const p1 = normalizedToViewport(line.x1, line.y1);
          const p2 = normalizedToViewport(line.x2, line.y2);
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2;
          const isSel = selectedKeys.has(makeOverlayKey("line", line.id));
          const isEditing =
            editingLabel?.kind === "line" && editingLabel.id === line.id;

          return (
            <div
              key={`lbl-${line.id}`}
              data-canvas-ui="true"
              style={{ left: mx, top: my - 12, transform: "translate(-50%, -50%)" }}
              className="absolute z-20"
            >
              {isEditing ? (
                <input
                  autoFocus
                  value={editingLabel.value}
                  onChange={(e) =>
                    setEditingLabel({ ...editingLabel, value: e.target.value })
                  }
                  onBlur={handleCommitLabelEdit}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter") handleCommitLabelEdit();
                    if (e.key === "Escape") setEditingLabel(null);
                  }}
                  className="w-16 rounded border border-sky-400 bg-surface-chrome px-1 py-0.5 font-mono text-[10px] text-ink-primary outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!figure.locked) {
                      viewportRef.current?.focus();
                      selectOverlay(
                        "line",
                        line.id,
                        e.shiftKey || e.metaKey || e.ctrlKey,
                      );
                    }
                  }}
                  onContextMenu={(e) =>
                    openOverlayContextMenu(e, { kind: "line", id: line.id })
                  }
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (!figure.locked) {
                      setEditingLabel({
                        kind: "line",
                        id: line.id,
                        value: line.name,
                      });
                    }
                  }}
                  className={`rounded border px-1 py-0.2 font-mono text-[10px] leading-tight shadow-sm ${
                    isSel
                      ? "border-blue-400 bg-blue-950/90 text-blue-200"
                      : "border-sky-500/50 bg-surface-chrome/90 text-sky-300"
                  }`}
                >
                  {line.name}
                </button>
              )}
            </div>
          );
        })}

      {contentSize &&
        figure.points.map((pt) => {
          const pos = normalizedToViewport(pt.x, pt.y);
          const isSel = selectedKeys.has(makeOverlayKey("point", pt.id));
          const isEditing =
            editingLabel?.kind === "point" && editingLabel.id === pt.id;

          return (
            <div
              key={`lbl-${pt.id}`}
              data-canvas-ui="true"
              style={{ left: pos.x + 8, top: pos.y - 8 }}
              className="absolute z-20"
            >
              {isEditing ? (
                <input
                  autoFocus
                  value={editingLabel.value}
                  onChange={(e) =>
                    setEditingLabel({ ...editingLabel, value: e.target.value })
                  }
                  onBlur={handleCommitLabelEdit}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter") handleCommitLabelEdit();
                    if (e.key === "Escape") setEditingLabel(null);
                  }}
                  className="w-16 rounded border border-purple-400 bg-surface-chrome px-1 py-0.5 font-mono text-[10px] text-ink-primary outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!figure.locked) {
                      viewportRef.current?.focus();
                      selectOverlay(
                        "point",
                        pt.id,
                        e.shiftKey || e.metaKey || e.ctrlKey,
                      );
                    }
                  }}
                  onContextMenu={(e) =>
                    openOverlayContextMenu(e, { kind: "point", id: pt.id })
                  }
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (!figure.locked) {
                      setEditingLabel({
                        kind: "point",
                        id: pt.id,
                        value: pt.name,
                      });
                    }
                  }}
                  className={`rounded border px-1 py-0.2 font-mono text-[10px] leading-tight shadow-sm ${
                    isSel
                      ? "border-blue-400 bg-blue-950/90 text-blue-200"
                      : "border-purple-500/50 bg-surface-chrome/90 text-purple-300"
                  }`}
                >
                  {pt.name}
                </button>
              )}
            </div>
          );
        })}

      {/* Needs Review Banner */}
      {figure.needsReview && !figure.locked && (
        <div
          data-canvas-ui="true"
          className="absolute top-2 left-2 z-30 flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-950/90 px-2 py-1 text-[11px] text-amber-200"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
          <span>{t("metrology.rebindNeedsReview")}</span>
        </div>
      )}

      {/* Unlocked Editing Toolbar vs Locked Static Unlock Pill */}
      {!figure.locked ? (
        <div
          data-canvas-ui="true"
          className="absolute right-2 bottom-2 left-2 z-30 flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-border-subtle bg-surface-chrome/90 px-2 py-1 backdrop-blur-sm"
        >
          <div className="flex items-center gap-1">
            <IconButton
              variant={tool === "pan" ? "subtle" : "ghost"}
              size="xs"
              aria-label={t("metrology.toolPan")}
              title={`${t("metrology.toolPan")} (C)`}
              onClick={() => {
                setTool("pan");
                setLineDraftStart(null);
                setLineDraftCursor(null);
              }}
              className={tool === "pan" ? "bg-surface-raised text-ink-primary" : ""}
            >
              <Hand className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              variant={tool === "select" ? "subtle" : "ghost"}
              size="xs"
              aria-label={t("metrology.toolSelect")}
              title={`${t("metrology.toolSelect")} (V)`}
              onClick={() => {
                setTool("select");
                setLineDraftStart(null);
                setLineDraftCursor(null);
              }}
              className={tool === "select" ? "bg-surface-raised text-ink-primary" : ""}
            >
              <MousePointer2 className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              variant={tool === "point" ? "subtle" : "ghost"}
              size="xs"
              aria-label={t("metrology.toolPoint")}
              title={`${t("metrology.toolPoint")} (P)`}
              onClick={() => {
                setTool("point");
                setLineDraftStart(null);
                setLineDraftCursor(null);
              }}
              className={
                tool === "point" ? "bg-purple-950/70 text-purple-300" : ""
              }
            >
              <Crosshair className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              variant={tool === "line" ? "subtle" : "ghost"}
              size="xs"
              aria-label={t("metrology.toolLine")}
              title={`${t("metrology.toolLine")} (L)`}
              onClick={() => setTool("line")}
              className={tool === "line" ? "bg-sky-950/70 text-sky-300" : ""}
            >
              <Slash className="h-3.5 w-3.5" />
            </IconButton>
            {selectedKeys.size > 0 && (
              <IconButton
                variant="danger"
                size="xs"
                aria-label={t("metrology.deleteSelectedOverlay")}
                title={`${t("metrology.deleteSelectedOverlay")} (Del)`}
                onClick={handleDeleteSelected}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </IconButton>
            )}
          </div>

          <div className="flex items-center gap-1">
            {figure.sourceKind === "pdf" && dimension?.marker && (
              <IconButton
                variant="ghost"
                size="xs"
                aria-label={t("metrology.focusDimension")}
                title={t("metrology.focusDimension")}
                onClick={handleFocusDimension}
              >
                <Focus className="h-3.5 w-3.5" />
              </IconButton>
            )}
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={t("metrology.zoomOut")}
              onClick={() =>
                applyZoomAtPoint(
                  figure.view.zoomFactor / 1.2,
                  viewportSize.width / 2,
                  viewportSize.height / 2,
                )
              }
            >
              <Minus className="h-3.5 w-3.5" />
            </IconButton>
            <span className="min-w-10 text-center font-mono text-[10px] text-ink-muted">
              {Math.round(figure.view.zoomFactor * 100)}%
            </span>
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={t("metrology.zoomIn")}
              onClick={() =>
                applyZoomAtPoint(
                  figure.view.zoomFactor * 1.2,
                  viewportSize.width / 2,
                  viewportSize.height / 2,
                )
              }
            >
              <Plus className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={t("metrology.resetView")}
              title={t("metrology.resetView")}
              onClick={handleResetView}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </IconButton>

            <Button
              variant="primary"
              size="xs"
              onClick={() =>
                onChangeFigure(toggleMetrologyFigureLock(figure, true))
              }
            >
              <Lock className="h-3 w-3" />
              {t("metrology.lockFigure")}
            </Button>
          </div>
        </div>
      ) : (
        <div
          data-canvas-ui="true"
          className="absolute top-2 right-2 z-30 flex items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
        >
          <Badge tone="neutral" className="font-mono text-[10px]">
            <Lock className="mr-1 h-2.5 w-2.5" />
            {t("metrology.locked")}
          </Badge>
          <Button
            variant="secondary"
            size="xs"
            onClick={() =>
              onChangeFigure(toggleMetrologyFigureLock(figure, false))
            }
          >
            <Unlock className="h-3 w-3" />
            {t("metrology.unlockFigure")}
          </Button>
        </div>
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && selectedKeys.size > 0 && !figure.locked && (
        <FloatingMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onPointerDown={(e) => e.stopPropagation()}
          className="w-44 py-1"
        >
          {selectedKeys.size === 1 && (() => {
            const onlyKey = Array.from(selectedKeys)[0];
            const parsed = parseOverlayKey(onlyKey);
            if (!parsed) return null;
            const currentName =
              parsed.kind === "point"
                ? figure.points.find((p) => p.id === parsed.id)?.name
                : figure.lines.find((l) => l.id === parsed.id)?.name;
            if (!currentName) return null;
            return (
              <button
                type="button"
                onClick={() => {
                  setEditingLabel({
                    kind: parsed.kind,
                    id: parsed.id,
                    value: currentName,
                  });
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
              >
                <Pencil className="h-3.5 w-3.5" />
                {t("metrology.rename")}
              </button>
            );
          })()}
          <button
            type="button"
            onClick={handleDeleteSelected}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-rose-400 hover:bg-rose-950/50"
          >
            <span className="flex items-center gap-2">
              <Trash2 className="h-3.5 w-3.5" />
              {selectedKeys.size > 1
                ? t("metrology.deleteCount", { count: selectedKeys.size })
                : t("metrology.delete")}
            </span>
            <span className="font-mono text-[10px] text-rose-300/70">Del</span>
          </button>
        </FloatingMenu>
      )}

      {/* Loading / Error State */}
      {loading && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-surface-canvas/60 font-mono text-xs text-ink-muted">
          {t("common.loading")}
        </div>
      )}
      {error && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface-canvas/80 p-4 text-center text-xs text-rose-400">
          {error}
        </div>
      )}
    </div>
  );
}
