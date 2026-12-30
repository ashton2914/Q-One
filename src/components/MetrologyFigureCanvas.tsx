import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Circle,
  Crosshair,
  Focus,
  Hand,
  Lock,
  Minus,
  MousePointer2,
  Orbit,
  Pencil,
  Pentagon,
  Plus,
  RotateCcw,
  Scaling,
  Slash,
  Split,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { GlobalWorkerOptions } from "pdfjs-dist";
import { loadDrawing2dDocument } from "../lib/drawing2dDocument";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type {
  Dimension,
  MetrologyAuxLine,
  MetrologyCircle,
  MetrologyEllipse,
  MetrologyFigure,
  MetrologyFigureView,
  MetrologyPlane,
  MetrologyPoint,
} from "../types/project";
import {
  buildPointReferenceCandidates,
  clampNormalizedCoord,
  dismissMetrologyFigureReview,
  filterPointReferenceCandidates,
  findOverlaysInNormalizedRect,
  isMetrologyCircleNameTaken,
  isMetrologyEllipseNameTaken,
  isMetrologyLineNameTaken,
  isMetrologyPlaneNameTaken,
  isMetrologyPointReference,
  nextMetrologyCircleName,
  nextMetrologyEllipseName,
  nextMetrologyLineName,
  nextMetrologyPlaneName,
  nextMetrologyPointName,
  resolveMetrologyPointDisplayName,
  resolvePointRenameInput,
  toggleMetrologyFigureLock,
} from "../lib/metrology";
import type { MetrologyClickedFigureElement } from "../lib/metrologyMentions";
import {
  buildFigureFocusTargets,
  computeFocusTargetRegion,
} from "../lib/cpkDistribution";
import {
  METROLOGY_FIGURE_ASPECT_RATIO,
  adjustMidlineEndpointOffset,
  buildPlanePolygonFromPoints,
  computeContentFrameFromView,
  computeFixedAspectStageSize,
  computeFocusViewForNormalizedRegion,
  computeViewFromContentFrame,
  constructMidlineFromLines,
  constructMidlineFromPoints,
  estimateMetrologyLabelSize,
  fitCircleFromPoints,
  fitEllipseFromPoints,
  fitLineFromPoints,
  getPlaneCentroid,
  isValidMetrologyFigureFrame,
  layoutMetrologyOverlayLabels,
  recomputeAssociatedGeometry,
  resolveNormalizedFigurePan,
  translateFigureSelection,
  type MetrologyLabelLayoutItem,
} from "../lib/metrologyGeometry";
import {
  computeMetrologyGroupBounds,
  scaleMetrologyGroup,
  translateMetrologyGroup,
  type GroupBounds,
  type ScaleHandle,
} from "../lib/groupTransform";
import {
  buildPdfCanvasFilter,
  configureLineWeightContext,
  getPdfDisplayCanvasRenderKey,
} from "../lib/pdfDisplay";
import {
  computeMetrologyPdfDetailTile,
  getCachedRenderedPdfPage,
  getOrLoadCachedPdfDoc,
  setCachedRenderedPdfPage,
} from "../lib/metrologyPdfCache";
import {
  computeWheelPanDelta,
  computeWheelTargetZoom,
  detectWheelZoomInputMode,
  isMiddleMouseButton,
} from "../lib/viewerState";
import {
  isWindowsPlatform,
  shouldSmoothWindowsWheel,
  stepSmoothScroll,
} from "../lib/smoothWheel";
import {
  getDrawingBytes,
  getProjectAssetBytes,
} from "../lib/tauriApi";
import { useI18n } from "../contexts/I18nContext";
import { usePdfDisplay } from "../contexts/PdfDisplayContext";
import { Badge, Button, FloatingMenu, IconButton, Input, Modal } from "./ui";

if (!GlobalWorkerOptions.workerSrc) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const MAX_CANVAS_EDGE = 2400;
const MIN_ZOOM_FACTOR = 0.25;
const MAX_ZOOM_FACTOR = 8.0;
const SNAP_RADIUS_PX = 12;

type CanvasTool =
  | "pan"
  | "select"
  | "transform"
  | "point"
  | "line"
  | "circle"
  | "ellipse"
  | "plane"
  | "midline";

type OverlayKind = "point" | "line" | "circle" | "ellipse" | "plane";

function makeOverlayKey(kind: OverlayKind, id: string): string {
  return `${kind}:${id}`;
}

function parseOverlayKey(
  key: string,
): { kind: OverlayKind; id: string } | null {
  const idx = key.indexOf(":");
  if (idx <= 0) return null;
  const kind = key.slice(0, idx) as OverlayKind;
  const id = key.slice(idx + 1);
  if (
    kind !== "point" &&
    kind !== "line" &&
    kind !== "circle" &&
    kind !== "ellipse" &&
    kind !== "plane"
  ) {
    return null;
  }
  return { kind, id };
}

function makeLocalId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export interface MetrologyFigureCanvasProps {
  figure: MetrologyFigure;
  dimension: Dimension | null;
  linkedPoints?: readonly Dimension[];
  linkedNotes?: readonly Dimension[];
  allDrawingPoints?: readonly Dimension[];
  allDimensionPoints: readonly MetrologyPoint[];
  allDimensionLines: readonly MetrologyAuxLine[];
  allDimensionCircles: readonly MetrologyCircle[];
  allDimensionEllipses: readonly MetrologyEllipse[];
  allDimensionPlanes: readonly MetrologyPlane[];
  pointFigureTitleById?: ReadonlyMap<string, string>;
  highlightRequest?: {
    figureId: string;
    elementKind?: "point" | "line" | "circle" | "ellipse" | "plane";
    elementId?: string;
    drawingPointIds?: readonly string[];
    key: number;
  } | null;
  onChangeFigure: (next: MetrologyFigure) => void;
  readOnly?: boolean;
  onPasteImageFile?: (file: File) => void;
  onNotify?: (kind: "info" | "error", text: string) => void;
  pickPointActive?: boolean;
  onPickPoint?: (clicked: MetrologyClickedFigureElement) => void;
}

interface DraftPick {
  pointId?: string;
  x: number;
  y: number;
}

export function MetrologyFigureCanvas({
  figure,
  dimension,
  linkedPoints = [],
  linkedNotes = [],
  allDrawingPoints = [],
  allDimensionPoints,
  allDimensionLines,
  allDimensionCircles,
  allDimensionEllipses,
  allDimensionPlanes,
  pointFigureTitleById,
  highlightRequest,
  onChangeFigure,
  readOnly = false,
  onPasteImageFile,
  onNotify,
  pickPointActive = false,
  onPickPoint,
}: MetrologyFigureCanvasProps) {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const panLayerRef = useRef<HTMLDivElement>(null);
  const panOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const detailCanvasRef = useRef<HTMLCanvasElement>(null);
  const baseRenderScaleRef = useRef<number>(1);
  const pendingPanViewRef = useRef<MetrologyFigureView | null>(null);
  const wheelCommitTimerRef = useRef<number | null>(null);
  const rafViewIdRef = useRef<number | null>(null);
  const panRafIdRef = useRef<number | null>(null);
  const persistViewTimerRef = useRef<number | null>(null);
  const pendingLiveViewRef = useRef<MetrologyFigureView | null>(null);
  const [liveView, setLiveView] = useState<MetrologyFigureView | null>(null);
  const [isInteracting, setIsInteracting] = useState(false);
  const isInteractingRef = useRef(false);
  const detailTileMetaRef = useRef<{
    renderKey: string;
    effectiveScale: number;
    contentX: number;
    contentY: number;
    contentW: number;
    contentH: number;
  } | null>(null);
  const detailRenderTimerRef = useRef<number | null>(null);
  const detailRenderTaskRef = useRef<{
    cancel: () => void;
    promise: Promise<unknown>;
  } | null>(null);
  const cancelPendingDetailRender = useCallback(() => {
    if (detailRenderTimerRef.current !== null) {
      window.clearTimeout(detailRenderTimerRef.current);
      detailRenderTimerRef.current = null;
    }
    if (detailRenderTaskRef.current) {
      detailRenderTaskRef.current.cancel();
      detailRenderTaskRef.current = null;
    }
  }, []);
  const cancelPendingViewPersist = useCallback(() => {
    if (persistViewTimerRef.current !== null) {
      window.clearTimeout(persistViewTimerRef.current);
      persistViewTimerRef.current = null;
    }
    if (panRafIdRef.current !== null) {
      window.cancelAnimationFrame(panRafIdRef.current);
      panRafIdRef.current = null;
    }
  }, []);

  const { displaySettings } = usePdfDisplay();
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const viewportSize = useMemo(
    () =>
      computeFixedAspectStageSize(
        containerSize.width,
        containerSize.height,
        METROLOGY_FIGURE_ASPECT_RATIO,
      ),
    [containerSize.height, containerSize.width],
  );
  const viewportSizeRef = useRef(viewportSize);
  viewportSizeRef.current = viewportSize;
  const [contentSize, setContentSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const contentSizeRef = useRef(contentSize);
  contentSizeRef.current = contentSize;
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tool, setTool] = useState<CanvasTool>("pan");
  const [isMiddlePanning, setIsMiddlePanning] = useState(false);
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
    kind: OverlayKind;
    id: string;
    value: string;
  } | null>(null);
  const [editingPointModal, setEditingPointModal] = useState<{
    pointId: string;
    name: string;
    coordX: string;
    coordY: string;
    coordZ: string;
    notes: string;
  } | null>(null);
  const editingInputRef = useRef<HTMLInputElement>(null);
  const [refMenuIndex, setRefMenuIndex] = useState(0);
  const [refMenuAnchor, setRefMenuAnchor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [highlightedOverlay, setHighlightedOverlay] = useState<{
    kind: OverlayKind;
    id: string;
  } | null>(null);
  const [highlightedDrawingPointIds, setHighlightedDrawingPointIds] = useState<
    string[]
  >([]);
  const [transientFocusView, setTransientFocusView] =
    useState<MetrologyFigureView | null>(null);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const lastHighlightKeyRef = useRef<number | null>(null);

  useEffect(() => {
    setTransientFocusView(null);
    setFocusIndex(null);
  }, [figure.id, figure.drawingId, figure.page, dimension?.id]);

  useEffect(() => {
    if (!highlightRequest) {
      setHighlightedOverlay(null);
      setHighlightedDrawingPointIds([]);
      return;
    }
    if (highlightRequest.figureId !== figure.id) return;
    if (lastHighlightKeyRef.current === highlightRequest.key) return;
    lastHighlightKeyRef.current = highlightRequest.key;

    if (highlightRequest.elementKind && highlightRequest.elementId) {
      setHighlightedOverlay({
        kind: highlightRequest.elementKind,
        id: highlightRequest.elementId,
      });
      setHighlightedDrawingPointIds([]);
    } else if (
      highlightRequest.drawingPointIds &&
      highlightRequest.drawingPointIds.length > 0
    ) {
      setHighlightedOverlay(null);
      setHighlightedDrawingPointIds([...highlightRequest.drawingPointIds]);
    }

    const timer = window.setTimeout(() => {
      setHighlightedOverlay(null);
      setHighlightedDrawingPointIds([]);
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [figure.id, highlightRequest]);

  // Multi-point CAD construction draft state (line / circle / ellipse / midline)
  const [draftPicks, setDraftPicks] = useState<DraftPick[]>([]);
  const [draftMidlineLineIds, setDraftMidlineLineIds] = useState<string[]>([]);
  const [draftCursor, setDraftCursor] = useState<{ x: number; y: number } | null>(
    null,
  );

  const figureRef = useRef(figure);
  figureRef.current = figure;

  const contentAspect = useMemo(() => {
    if (!contentSize || contentSize.height <= 0) return 1;
    return contentSize.width / contentSize.height;
  }, [contentSize]);


  // Measure outer container so the fixed-aspect stage stays centered & resize-invariant
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setContainerSize({
        width: Math.max(0, rect.width),
        height: Math.max(0, rect.height),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const clearDrafts = useCallback(() => {
    setDraftPicks([]);
    setDraftMidlineLineIds([]);
    setDraftCursor(null);
  }, []);

  // Reset ephemeral canvas state when switching dimensions or figures while mounted
  useEffect(() => {
    clearDrafts();
    setEditingLabel(null);
    setSelectedKeys(new Set());
    setMarqueeBox(null);
    setContextMenu(null);
    setHighlightedOverlay(null);
    setHighlightedDrawingPointIds([]);
    lastHighlightKeyRef.current = null;
    detailTileMetaRef.current = null;
    if (detailCanvasRef.current) {
      detailCanvasRef.current.style.display = "none";
      detailCanvasRef.current.width = 0;
      detailCanvasRef.current.height = 0;
    }
    panOffsetRef.current = { dx: 0, dy: 0 };
    if (panLayerRef.current) {
      panLayerRef.current.style.transform = "translate3d(0px, 0px, 0)";
    }
    pendingPanViewRef.current = null;
    pendingLiveViewRef.current = null;
    isInteractingRef.current = false;
    setLiveView(null);
    setIsInteracting(false);
    setIsMiddlePanning(false);
    if (rafViewIdRef.current !== null) {
      window.cancelAnimationFrame(rafViewIdRef.current);
      rafViewIdRef.current = null;
    }
    if (wheelCommitTimerRef.current !== null) {
      window.clearTimeout(wheelCommitTimerRef.current);
      wheelCommitTimerRef.current = null;
    }
    cancelPendingDetailRender();
    cancelPendingViewPersist();
  }, [cancelPendingDetailRender, cancelPendingViewPersist, clearDrafts, dimension?.id, figure.id]);

  useEffect(() => {
    return () => {
      if (rafViewIdRef.current !== null) {
        window.cancelAnimationFrame(rafViewIdRef.current);
        rafViewIdRef.current = null;
      }
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
        wheelCommitTimerRef.current = null;
      }
      cancelPendingDetailRender();
      cancelPendingViewPersist();
    };
  }, [cancelPendingDetailRender, cancelPendingViewPersist]);

  useEffect(() => {
    if (figure.locked) {
      setTool("pan");
      clearDrafts();
      setEditingLabel(null);
      setSelectedKeys(new Set());
      setMarqueeBox(null);
      setContextMenu(null);
    }
  }, [clearDrafts, figure.locked, figure.id]);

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
    return getOrLoadCachedPdfDoc(targetDrawingId, () =>
      getDrawingBytes(targetDrawingId).then((bytes) =>
        loadDrawing2dDocument(bytes).promise,
      ),
    );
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

    const renderKey = `${drawingId}::${pageNumReq}::${getPdfDisplayCanvasRenderKey(displaySettings)}`;
    if (renderedPdfKeyRef.current === renderKey && contentSizeRef.current !== null) {
      return;
    }

    const cachedPage = getCachedRenderedPdfPage(renderKey);
    const currentCanvas = pdfCanvasRef.current;
    if (cachedPage && currentCanvas) {
      currentCanvas.width = cachedPage.width;
      currentCanvas.height = cachedPage.height;
      const ctx = currentCanvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(cachedPage.canvas, 0, 0);
        baseRenderScaleRef.current = cachedPage.baseRenderScale;
        renderedPdfKeyRef.current = renderKey;
        setContentSize((prev) =>
          prev &&
          prev.width === cachedPage.width &&
          prev.height === cachedPage.height
            ? prev
            : { width: cachedPage.width, height: cachedPage.height },
        );
        setLoading(false);
        setError(null);
        return;
      }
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
          const snapshot = document.createElement("canvas");
          snapshot.width = w;
          snapshot.height = h;
          const snapCtx = snapshot.getContext("2d");
          if (snapCtx) {
            snapCtx.drawImage(canvas, 0, 0);
            setCachedRenderedPdfPage(renderKey, {
              canvas: snapshot,
              width: w,
              height: h,
              baseRenderScale: renderScale,
            });
          }
          baseRenderScaleRef.current = renderScale;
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
    displaySettings.lineWeightMode,
    displaySettings.customLineWidth,
    displaySettings.highContrast,
    getOrLoadPdfDoc,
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
    setImageUrl(null);
    setContentSize(null);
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
        setError(
          err instanceof Error
            ? err.message
            : typeof err === "string" && err.trim()
              ? err
              : "Failed to load image.",
        );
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
  const baseScaleRef = useRef(baseScale);
  baseScaleRef.current = baseScale;

  const resolvedView: MetrologyFigureView = useMemo(() => {
    const v = figure.view;
    if (!contentSize || viewportSize.width <= 0 || viewportSize.height <= 0) {
      return v;
    }
    if (isValidMetrologyFigureFrame(v.frame)) {
      const fromFrame = computeViewFromContentFrame({
        frame: v.frame,
        contentSize,
        stageSize: viewportSize,
        baseScale,
      });
      if (fromFrame) {
        return {
          ...v,
          ...fromFrame,
          contentAspect,
        };
      }
    }
    const isUntouched =
      v.zoomFactor === 1 &&
      v.panX === 0 &&
      v.panY === 0 &&
      v.panXNorm === undefined &&
      v.panYNorm === undefined &&
      !v.frame;
    if (
      isUntouched &&
      figure.sourceKind === "pdf" &&
      dimension?.marker &&
      dimension.marker.drawingId === figure.drawingId &&
      dimension.marker.page === (figure.page ?? 1)
    ) {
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
      const panX = viewportSize.width / 2 - cx * eff;
      const panY = viewportSize.height / 2 - cy * eff;
      const frame =
        computeContentFrameFromView({
          view: { zoomFactor: nextZoom, panX, panY },
          contentSize,
          stageSize: viewportSize,
          baseScale,
        }) ?? undefined;
      return {
        zoomFactor: nextZoom,
        panX,
        panY,
        panXNorm: panX / viewportSize.width,
        panYNorm: panY / viewportSize.height,
        contentAspect,
        ...(frame ? { frame } : {}),
      };
    }
    const { panX, panY, panXNorm, panYNorm } = resolveNormalizedFigurePan(
      v,
      viewportSize.width,
      viewportSize.height,
      contentAspect,
      METROLOGY_FIGURE_ASPECT_RATIO,
    );
    const frame =
      computeContentFrameFromView({
        view: { zoomFactor: v.zoomFactor, panX, panY },
        contentSize,
        stageSize: viewportSize,
        baseScale,
      }) ?? undefined;
    return {
      ...v,
      panX,
      panY,
      panXNorm,
      panYNorm,
      contentAspect,
      ...(frame ? { frame } : {}),
    };
  }, [
    baseScale,
    contentAspect,
    contentSize,
    dimension?.marker,
    figure.drawingId,
    figure.page,
    figure.sourceKind,
    figure.view,
    viewportSize,
  ]);

  const rawActiveView = liveView ?? transientFocusView ?? resolvedView;
  const activeView: MetrologyFigureView = useMemo(() => {
    if (
      (liveView || transientFocusView) &&
      contentSize &&
      viewportSize.width > 0 &&
      viewportSize.height > 0 &&
      isValidMetrologyFigureFrame(rawActiveView.frame)
    ) {
      const fromFrame = computeViewFromContentFrame({
        frame: rawActiveView.frame,
        contentSize,
        stageSize: viewportSize,
        baseScale,
      });
      if (fromFrame) {
        return {
          ...rawActiveView,
          ...fromFrame,
          contentAspect,
        };
      }
    }
    return rawActiveView;
  }, [
    baseScale,
    contentAspect,
    contentSize,
    liveView,
    rawActiveView,
    transientFocusView,
    viewportSize,
  ]);
  const activeViewRef = useRef(activeView);
  activeViewRef.current = activeView;
  const resolvedViewRef = useRef(activeView);
  resolvedViewRef.current = pendingLiveViewRef.current ?? pendingPanViewRef.current ?? activeView;

  const effectiveScale = baseScale * activeView.zoomFactor;
  const effectiveScaleRef = useRef(effectiveScale);
  effectiveScaleRef.current = effectiveScale;

  const syncDetailCanvasStyle = useCallback((scale: number) => {
    const canvas = detailCanvasRef.current;
    const meta = detailTileMetaRef.current;
    if (!canvas || !meta || scale <= 0) {
      if (canvas) canvas.style.display = "none";
      return;
    }
    canvas.style.left = `${meta.contentX * scale}px`;
    canvas.style.top = `${meta.contentY * scale}px`;
    canvas.style.width = `${meta.contentW * scale}px`;
    canvas.style.height = `${meta.contentH * scale}px`;
    canvas.style.display = "block";
  }, []);

  useLayoutEffect(() => {
    panOffsetRef.current = { dx: 0, dy: 0 };
    if (panLayerRef.current) {
      panLayerRef.current.style.transform = "translate3d(0px, 0px, 0)";
    }
  }, [activeView.panX, activeView.panY, activeView.zoomFactor]);

  useLayoutEffect(() => {
    syncDetailCanvasStyle(effectiveScale);
  }, [effectiveScale, syncDetailCanvasStyle]);

  // Layer 2: Razor-sharp native-vector viewport detail tile for zoomed/HiDPI Metrology PDFs
  useEffect(() => {
    const clearDetailTile = () => {
      detailTileMetaRef.current = null;
      const canvas = detailCanvasRef.current;
      if (canvas) {
        canvas.style.display = "none";
        canvas.width = 0;
        canvas.height = 0;
      }
    };

    if (
      figure.sourceKind !== "pdf" ||
      !figure.drawingId ||
      !contentSize ||
      viewportSize.width <= 0 ||
      viewportSize.height <= 0
    ) {
      clearDetailTile();
      return;
    }
    if (isInteracting) {
      return;
    }

    const drawingId = figure.drawingId;
    const pageNumReq = figure.page ?? 1;
    const baseRenderScale = baseRenderScaleRef.current;
    const dpr = window.devicePixelRatio || 1;
    const renderKey = `${drawingId}::${pageNumReq}::${getPdfDisplayCanvasRenderKey(displaySettings)}`;

    const tightSpec = computeMetrologyPdfDetailTile({
      contentWidth: contentSize.width,
      contentHeight: contentSize.height,
      baseRenderScale,
      viewportWidth: viewportSize.width,
      viewportHeight: viewportSize.height,
      panX: activeView.panX,
      panY: activeView.panY,
      effectiveScale,
      dpr,
      marginPx: 0,
    });
    if (!tightSpec) {
      clearDetailTile();
      return;
    }

    const existing = detailTileMetaRef.current;
    if (
      existing &&
      existing.renderKey === renderKey &&
      Math.abs(existing.effectiveScale - effectiveScale) /
        Math.max(0.01, effectiveScale) <
        0.02 &&
      existing.contentX <= tightSpec.contentX &&
      existing.contentY <= tightSpec.contentY &&
      existing.contentX + existing.contentW >=
        tightSpec.contentX + tightSpec.contentW &&
      existing.contentY + existing.contentH >=
        tightSpec.contentY + tightSpec.contentH
    ) {
      return;
    }

    const spec = computeMetrologyPdfDetailTile({
      contentWidth: contentSize.width,
      contentHeight: contentSize.height,
      baseRenderScale,
      viewportWidth: viewportSize.width,
      viewportHeight: viewportSize.height,
      panX: activeView.panX,
      panY: activeView.panY,
      effectiveScale,
      dpr,
      marginPx: 64,
    });
    if (!spec) {
      clearDetailTile();
      return;
    }

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null =
      null;
    const delayMs = existing && existing.renderKey === renderKey ? 220 : 80;

    cancelPendingDetailRender();
    const timer = window.setTimeout(() => {
      detailRenderTimerRef.current = null;
      void getOrLoadPdfDoc(drawingId)
        .then(async (pdfDoc) => {
          if (cancelled || isInteractingRef.current) return;
          const clampedPage = Math.max(1, Math.min(pdfDoc.numPages, pageNumReq));
          const page = await pdfDoc.getPage(clampedPage);
          if (cancelled || isInteractingRef.current) return;

          const offscreen = document.createElement("canvas");
          offscreen.width = spec.pixelW;
          offscreen.height = spec.pixelH;
          const offCtx = offscreen.getContext("2d");
          if (!offCtx) {
            offscreen.width = 0;
            offscreen.height = 0;
            return;
          }

          offCtx.fillStyle = "#ffffff";
          offCtx.fillRect(0, 0, spec.pixelW, spec.pixelH);
          configureLineWeightContext(offCtx, displaySettings, spec.tileDpr);

          const viewport = page.getViewport({ scale: spec.pdfRenderScale });
          renderTask = page.render({
            canvas: offscreen,
            canvasContext: offCtx,
            viewport,
            transform: [1, 0, 0, 1, spec.offsetX, spec.offsetY],
          });
          detailRenderTaskRef.current = renderTask;
          await renderTask.promise;
          if (detailRenderTaskRef.current === renderTask) {
            detailRenderTaskRef.current = null;
          }

          if (cancelled || !detailCanvasRef.current || isInteractingRef.current) {
            offscreen.width = 0;
            offscreen.height = 0;
            return;
          }

          const target = detailCanvasRef.current;
          if (
            target.width !== offscreen.width ||
            target.height !== offscreen.height
          ) {
            target.width = offscreen.width;
            target.height = offscreen.height;
          } else {
            target.getContext("2d")?.clearRect(0, 0, target.width, target.height);
          }
          const targetCtx = target.getContext("2d");
          if (targetCtx) {
            targetCtx.drawImage(offscreen, 0, 0);
          }
          offscreen.width = 0;
          offscreen.height = 0;

          detailTileMetaRef.current = {
            renderKey,
            effectiveScale,
            contentX: spec.contentX,
            contentY: spec.contentY,
            contentW: spec.contentW,
            contentH: spec.contentH,
          };
          syncDetailCanvasStyle(effectiveScaleRef.current);
        })
        .catch(() => {
          if (renderTask && detailRenderTaskRef.current === renderTask) {
            detailRenderTaskRef.current = null;
          }
          // Base overview canvas remains visible on transient cancellation/errors
        });
    }, delayMs);
    detailRenderTimerRef.current = timer;

    return () => {
      cancelled = true;
      if (detailRenderTimerRef.current === timer) {
        window.clearTimeout(timer);
        detailRenderTimerRef.current = null;
      } else {
        window.clearTimeout(timer);
      }
      if (renderTask) {
        renderTask.cancel();
        if (detailRenderTaskRef.current === renderTask) {
          detailRenderTaskRef.current = null;
        }
      }
    };
  }, [
    figure.sourceKind,
    figure.drawingId,
    figure.page,
    contentSize,
    viewportSize,
    activeView.panX,
    activeView.panY,
    activeView.zoomFactor,
    effectiveScale,
    isInteracting,
    displaySettings.lineWeightMode,
    displaySettings.customLineWidth,
    displaySettings.highContrast,
    getOrLoadPdfDoc,
  ]);

  const withStageNormalizedView = useCallback(
    (nextView: MetrologyFigureView): MetrologyFigureView => {
      const w = viewportSizeRef.current.width;
      const h = viewportSizeRef.current.height;
      const cs = contentSizeRef.current;
      const ca = cs && cs.height > 0 ? cs.width / cs.height : undefined;
      if (w <= 0 || h <= 0) {
        return ca !== undefined ? { ...nextView, contentAspect: ca } : nextView;
      }
      const frame =
        cs !== null
          ? (computeContentFrameFromView({
              view: nextView,
              contentSize: cs,
              stageSize: { width: w, height: h },
              baseScale: baseScaleRef.current,
            }) ?? undefined)
          : undefined;
      return {
        ...nextView,
        panXNorm: nextView.panX / w,
        panYNorm: nextView.panY / h,
        ...(ca !== undefined ? { contentAspect: ca } : {}),
        ...(frame ? { frame } : {}),
      };
    },
    [],
  );

  const updateView = useCallback(
    (nextView: MetrologyFigureView) => {
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
        wheelCommitTimerRef.current = null;
      }
      if (rafViewIdRef.current !== null) {
        window.cancelAnimationFrame(rafViewIdRef.current);
        rafViewIdRef.current = null;
      }
      cancelPendingViewPersist();
      pendingPanViewRef.current = null;
      pendingLiveViewRef.current = null;
      panOffsetRef.current = { dx: 0, dy: 0 };
      isInteractingRef.current = false;
      setLiveView(null);
      setIsInteracting(false);
      setTransientFocusView(null);
      onChangeFigure({
        ...figureRef.current,
        view: withStageNormalizedView(nextView),
      });
    },
    [cancelPendingViewPersist, onChangeFigure, withStageNormalizedView],
  );
  const updateViewRef = useRef(updateView);
  updateViewRef.current = updateView;

  const commitInteractiveView = useCallback(
    (nextView: MetrologyFigureView) => {
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
        wheelCommitTimerRef.current = null;
      }
      if (rafViewIdRef.current !== null) {
        window.cancelAnimationFrame(rafViewIdRef.current);
        rafViewIdRef.current = null;
      }
      cancelPendingViewPersist();
      pendingPanViewRef.current = null;
      pendingLiveViewRef.current = null;
      isInteractingRef.current = false;
      setIsInteracting(false);
      setTransientFocusView(null);
      const normalized = withStageNormalizedView(nextView);
      setLiveView(normalized);
      const targetFigureId = figureRef.current.id;
      persistViewTimerRef.current = window.setTimeout(() => {
        persistViewTimerRef.current = null;
        if (figureRef.current.id !== targetFigureId) return;
        onChangeFigure({
          ...figureRef.current,
          view: normalized,
        });
        setLiveView(null);
      }, 350);
    },
    [cancelPendingViewPersist, onChangeFigure, withStageNormalizedView],
  );
  const commitInteractiveViewRef = useRef(commitInteractiveView);
  commitInteractiveViewRef.current = commitInteractiveView;

  const scheduleLiveView = useCallback((nextView: MetrologyFigureView) => {
    resolvedViewRef.current = nextView;
    pendingLiveViewRef.current = nextView;
    if (rafViewIdRef.current === null) {
      rafViewIdRef.current = window.requestAnimationFrame(() => {
        rafViewIdRef.current = null;
        if (pendingLiveViewRef.current) {
          setLiveView(pendingLiveViewRef.current);
        }
      });
    }
  }, []);

  const applyPanLayerDirect = useCallback((nextView: MetrologyFigureView) => {
    resolvedViewRef.current = nextView;
    const dx = nextView.panX - activeViewRef.current.panX;
    const dy = nextView.panY - activeViewRef.current.panY;
    panOffsetRef.current = { dx, dy };
    if (panRafIdRef.current === null) {
      panRafIdRef.current = window.requestAnimationFrame(() => {
        panRafIdRef.current = null;
        if (panLayerRef.current) {
          panLayerRef.current.style.transform = `translate3d(${panOffsetRef.current.dx}px, ${panOffsetRef.current.dy}px, 0)`;
        }
      });
    }
  }, []);

  const scheduleWheelPanCommit = useCallback(
    (nextView: MetrologyFigureView) => {
      isInteractingRef.current = true;
      pendingPanViewRef.current = nextView;
      applyPanLayerDirect(nextView);
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
      wheelCommitTimerRef.current = window.setTimeout(() => {
        wheelCommitTimerRef.current = null;
        commitInteractiveViewRef.current(nextView);
      }, 140);
    },
    [applyPanLayerDirect],
  );

  const scheduleWheelViewCommit = useCallback(
    (nextView: MetrologyFigureView) => {
      if (!isInteractingRef.current) {
        isInteractingRef.current = true;
        setIsInteracting(true);
      }
      scheduleLiveView(nextView);
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
      wheelCommitTimerRef.current = window.setTimeout(() => {
        wheelCommitTimerRef.current = null;
        commitInteractiveViewRef.current(nextView);
      }, 140);
    },
    [scheduleLiveView],
  );

  const focusTargets = useMemo(
    () =>
      figure.sourceKind === "pdf"
        ? buildFigureFocusTargets({
            dimension,
            linkedPoints,
            linkedNotes,
            drawingId: figure.drawingId,
            page: figure.page,
          })
        : [],
    [
      dimension,
      figure.drawingId,
      figure.page,
      figure.sourceKind,
      linkedNotes,
      linkedPoints,
    ],
  );

  const activeFocusTarget =
    focusIndex !== null && focusTargets.length > 0
      ? (focusTargets[focusIndex % focusTargets.length] ?? null)
      : null;

  const handleResetView = useCallback(() => {
    setFocusIndex(null);
    if (!contentSize || viewportSize.width <= 0 || viewportSize.height <= 0) {
      return;
    }
    if (figureRef.current.locked) {
      setTransientFocusView(null);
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
      figure.sourceKind !== "pdf" ||
      focusTargets.length === 0
    ) {
      return;
    }
    const nextIndex =
      focusIndex === null ? 0 : (focusIndex + 1) % focusTargets.length;
    const target = focusTargets[nextIndex];
    if (!target) return;
    const region = computeFocusTargetRegion(target);
    const nextView = computeFocusViewForNormalizedRegion({
      region,
      contentSize,
      viewportSize,
      baseScale,
      minZoom: MIN_ZOOM_FACTOR,
      maxZoom: MAX_ZOOM_FACTOR,
    });
    if (!nextView) return;
    const normalizedNextView = withStageNormalizedView(nextView);
    setFocusIndex(nextIndex);
    if (figureRef.current.locked) {
      setTransientFocusView(normalizedNextView);
    } else {
      updateView(normalizedNextView);
    }
  }, [
    baseScale,
    contentSize,
    figure.sourceKind,
    focusIndex,
    focusTargets,
    updateView,
    viewportSize,
    withStageNormalizedView,
  ]);

  const handleLockFigure = useCallback(() => {
    if (wheelCommitTimerRef.current !== null) {
      window.clearTimeout(wheelCommitTimerRef.current);
      wheelCommitTimerRef.current = null;
    }
    if (rafViewIdRef.current !== null) {
      window.cancelAnimationFrame(rafViewIdRef.current);
      rafViewIdRef.current = null;
    }
    cancelPendingViewPersist();
    const latestView =
      pendingPanViewRef.current ??
      pendingLiveViewRef.current ??
      activeViewRef.current;
    pendingPanViewRef.current = null;
    pendingLiveViewRef.current = null;
    panOffsetRef.current = { dx: 0, dy: 0 };
    if (panLayerRef.current) {
      panLayerRef.current.style.transform = "translate3d(0px, 0px, 0)";
    }
    isInteractingRef.current = false;
    setLiveView(null);
    setIsInteracting(false);
    setTransientFocusView(null);
    const normalized = withStageNormalizedView(latestView);
    onChangeFigure(
      toggleMetrologyFigureLock(
        { ...figureRef.current, view: normalized },
        true,
      ),
    );
  }, [cancelPendingViewPersist, onChangeFigure, withStageNormalizedView]);

  const applyZoomAtPoint = useCallback(
    (
      nextZoomRaw: number,
      anchorX: number,
      anchorY: number,
      commitImmediate = true,
    ) => {
      if (!contentSize) return;
      const prevView = resolvedViewRef.current;
      const nextZoom = Math.max(
        MIN_ZOOM_FACTOR,
        Math.min(MAX_ZOOM_FACTOR, nextZoomRaw),
      );
      if (Math.abs(nextZoom - prevView.zoomFactor) < 0.0001) return;
      const prevEff = baseScale * prevView.zoomFactor;
      const nextEff = baseScale * nextZoom;
      const contentX = (anchorX - prevView.panX) / prevEff;
      const contentY = (anchorY - prevView.panY) / prevEff;
      const nextView: MetrologyFigureView = {
        zoomFactor: nextZoom,
        panX: anchorX - contentX * nextEff,
        panY: anchorY - contentY * nextEff,
      };
      if (commitImmediate) {
        updateView(nextView);
      } else {
        scheduleWheelViewCommit(nextView);
      }
    },
    [baseScale, contentSize, scheduleWheelViewCommit, updateView],
  );

  // Wheel zoom / pan (only when unlocked)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const isWinPlatform = isWindowsPlatform();
    let wheelPanRafId: number | null = null;
    let wheelPanTarget: { panX: number; panY: number } | null = null;

    const cancelWheelPan = () => {
      if (wheelPanRafId !== null) {
        window.cancelAnimationFrame(wheelPanRafId);
        wheelPanRafId = null;
      }
      wheelPanTarget = null;
    };

    const startWheelPanLoop = () => {
      if (wheelPanRafId !== null) return;
      let lastTime = performance.now();
      const tick = (now: number) => {
        wheelPanRafId = null;
        if (!wheelPanTarget) return;
        const dtMs = Math.min(64, Math.max(0, now - lastTime));
        lastTime = now;
        const curView = pendingPanViewRef.current ?? resolvedViewRef.current;
        const nextPanX = stepSmoothScroll(curView.panX, wheelPanTarget.panX, dtMs);
        const nextPanY = stepSmoothScroll(curView.panY, wheelPanTarget.panY, dtMs);
        scheduleWheelPanCommit(
          withStageNormalizedView({
            ...curView,
            panX: nextPanX,
            panY: nextPanY,
          }),
        );
        if (nextPanX === wheelPanTarget.panX && nextPanY === wheelPanTarget.panY) {
          wheelPanTarget = null;
          return;
        }
        wheelPanRafId = window.requestAnimationFrame(tick);
      };
      wheelPanRafId = window.requestAnimationFrame(tick);
    };

    const onWheel = (e: WheelEvent) => {
      if (figureRef.current.locked) return;
      e.preventDefault();
      cancelPendingDetailRender();
      cancelPendingViewPersist();
      const isMac =
        typeof navigator !== "undefined" &&
        navigator.platform.toUpperCase().includes("MAC");
      const shouldZoom = e.ctrlKey || e.metaKey;
      if (shouldZoom) {
        cancelWheelPan();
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
          resolvedViewRef.current.zoomFactor,
          e.deltaY,
          MIN_ZOOM_FACTOR,
          MAX_ZOOM_FACTOR,
          mode,
        );
        applyZoomAtPoint(targetZoom, anchorX, anchorY, false);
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
        if (delta.dx === 0 && delta.dy === 0) return;

        if (shouldSmoothWindowsWheel(e, isWinPlatform)) {
          const curView = pendingPanViewRef.current ?? resolvedViewRef.current;
          const base = wheelPanTarget ?? { panX: curView.panX, panY: curView.panY };
          wheelPanTarget = {
            panX: base.panX - delta.dx,
            panY: base.panY - delta.dy,
          };
          startWheelPanLoop();
          return;
        }

        cancelWheelPan();
        const prev = resolvedViewRef.current;
        scheduleWheelPanCommit({
          ...prev,
          panX: prev.panX - delta.dx,
          panY: prev.panY - delta.dy,
        });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", cancelWheelPan, { passive: true });
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", cancelWheelPan);
      cancelWheelPan();
    };
  }, [applyZoomAtPoint, cancelPendingDetailRender, cancelPendingViewPersist, scheduleWheelPanCommit, withStageNormalizedView]);

  const clientToNormalized = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const el = viewportRef.current;
      if (!el || !contentSize) return null;
      const rect = el.getBoundingClientRect();
      const vx = clientX - rect.left;
      const vy = clientY - rect.top;
      const { panX, panY, zoomFactor } = resolvedViewRef.current;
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
      const { panX, panY } = activeView;
      return {
        x: panX + nx * contentSize.width * effectiveScale,
        y: panY + ny * contentSize.height * effectiveScale,
      };
    },
    [activeView, contentSize, effectiveScale],
  );

  const findSnapPoint = useCallback(
    (clientX: number, clientY: number): MetrologyPoint | null => {
      const el = viewportRef.current;
      if (!el || !contentSize) return null;
      const rect = el.getBoundingClientRect();
      const vx = clientX - rect.left;
      const vy = clientY - rect.top;
      let best: MetrologyPoint | null = null;
      let bestDist = SNAP_RADIUS_PX;
      for (const pt of figureRef.current.points) {
        const vp = normalizedToViewport(pt.x, pt.y);
        const d = Math.hypot(vp.x - vx, vp.y - vy);
        if (d <= bestDist) {
          bestDist = d;
          best = pt;
        }
      }
      return best;
    },
    [contentSize, normalizedToViewport],
  );

  // Materialize DraftPicks into existing/new points and construct CAD geometry
  const commitDraftGeometry = useCallback(
    (
      kind: "line" | "circle" | "ellipse" | "plane" | "midline_points",
      picks: DraftPick[],
    ) => {
      const minCount =
        kind === "circle" ? 3 : kind === "ellipse" ? 4 : 2;
      if (picks.length < minCount) return;

      const workingPoints = [...figureRef.current.points];
      let poolPoints = [...allDimensionPoints];
      const sourcePointIds: string[] = [];

      for (const pick of picks) {
        if (pick.pointId && workingPoints.some((p) => p.id === pick.pointId)) {
          sourcePointIds.push(pick.pointId);
        } else {
          const nextPt: MetrologyPoint = {
            id: makeLocalId("mpt"),
            name: nextMetrologyPointName(poolPoints),
            x: pick.x,
            y: pick.y,
          };
          workingPoints.push(nextPt);
          poolPoints.push(nextPt);
          sourcePointIds.push(nextPt.id);
        }
      }

      const srcCoords = sourcePointIds
        .map((id) => workingPoints.find((p) => p.id === id))
        .filter((p): p is MetrologyPoint => Boolean(p));

      if (kind === "line") {
        const fitted = fitLineFromPoints(srcCoords, contentAspect);
        if (!fitted) {
          onNotify?.("error", t("metrology.cadDegenerate"));
          clearDrafts();
          return;
        }
        const nextLine: MetrologyAuxLine = {
          id: makeLocalId("mln"),
          name: nextMetrologyLineName(allDimensionLines),
          ...fitted,
          constructionKind: srcCoords.length > 2 ? "fit_line" : "segment",
          sourcePointIds,
        };
        onChangeFigure({
          ...figureRef.current,
          points: workingPoints,
          lines: [...figureRef.current.lines, nextLine],
        });
        setSelectedKeys(new Set([makeOverlayKey("line", nextLine.id)]));
      } else if (kind === "midline_points") {
        const mid = constructMidlineFromPoints(
          srcCoords[0],
          srcCoords[1],
          contentAspect,
        );
        if (!mid) {
          onNotify?.("error", t("metrology.cadDegenerate"));
          clearDrafts();
          return;
        }
        const nextLine: MetrologyAuxLine = {
          id: makeLocalId("mln"),
          name: nextMetrologyLineName(allDimensionLines),
          ...mid,
          constructionKind: "midline_points",
          sourcePointIds: sourcePointIds.slice(0, 2),
        };
        onChangeFigure({
          ...figureRef.current,
          points: workingPoints,
          lines: [...figureRef.current.lines, nextLine],
        });
        setSelectedKeys(new Set([makeOverlayKey("line", nextLine.id)]));
      } else if (kind === "circle") {
        const fitted = fitCircleFromPoints(srcCoords, contentAspect);
        if (!fitted) {
          onNotify?.("error", t("metrology.cadCollinearCircle"));
          clearDrafts();
          return;
        }
        const nextCircle: MetrologyCircle = {
          id: makeLocalId("mcir"),
          name: nextMetrologyCircleName(allDimensionCircles),
          ...fitted,
          sourcePointIds,
        };
        onChangeFigure({
          ...figureRef.current,
          points: workingPoints,
          circles: [...(figureRef.current.circles ?? []), nextCircle],
        });
        setSelectedKeys(new Set([makeOverlayKey("circle", nextCircle.id)]));
      } else if (kind === "ellipse") {
        const fitted = fitEllipseFromPoints(srcCoords, contentAspect);
        if (!fitted) {
          onNotify?.("error", t("metrology.cadDegenerate"));
          clearDrafts();
          return;
        }
        const nextEllipse: MetrologyEllipse = {
          id: makeLocalId("melp"),
          name: nextMetrologyEllipseName(allDimensionEllipses),
          ...fitted,
          sourcePointIds,
        };
        onChangeFigure({
          ...figureRef.current,
          points: workingPoints,
          ellipses: [...(figureRef.current.ellipses ?? []), nextEllipse],
        });
        setSelectedKeys(new Set([makeOverlayKey("ellipse", nextEllipse.id)]));
      } else if (kind === "plane") {
        const vertices = buildPlanePolygonFromPoints(
          srcCoords,
          contentAspect,
          true,
        );
        if (!vertices) {
          onNotify?.("error", t("metrology.cadDegenerate"));
          clearDrafts();
          return;
        }
        const nextPlane: MetrologyPlane = {
          id: makeLocalId("mpln"),
          name: nextMetrologyPlaneName(allDimensionPlanes),
          vertices,
          sourcePointIds,
        };
        onChangeFigure({
          ...figureRef.current,
          points: workingPoints,
          planes: [...(figureRef.current.planes ?? []), nextPlane],
        });
        setSelectedKeys(new Set([makeOverlayKey("plane", nextPlane.id)]));
      }
      clearDrafts();
    },
    [
      allDimensionCircles,
      allDimensionEllipses,
      allDimensionLines,
      allDimensionPlanes,
      allDimensionPoints,
      clearDrafts,
      contentAspect,
      onChangeFigure,
      onNotify,
      t,
    ],
  );

  // Construct associative geometry directly from current selection
  const constructFromSelectedPoints = useCallback(
    (kind: "fit_line" | "midline_points" | "circle" | "ellipse" | "plane") => {
      const selectedPts = Array.from(selectedKeys)
        .map(parseOverlayKey)
        .filter((p): p is { kind: "point"; id: string } => p?.kind === "point")
        .map((p) => figureRef.current.points.find((pt) => pt.id === p.id))
        .filter((pt): pt is MetrologyPoint => Boolean(pt));

      const sourcePointIds = selectedPts.map((p) => p.id);
      if (kind === "fit_line" && selectedPts.length >= 2) {
        const fitted = fitLineFromPoints(selectedPts, contentAspect);
        if (!fitted) {
          onNotify?.("error", t("metrology.cadDegenerate"));
          return;
        }
        const nextLine: MetrologyAuxLine = {
          id: makeLocalId("mln"),
          name: nextMetrologyLineName(allDimensionLines),
          ...fitted,
          constructionKind: "fit_line",
          sourcePointIds,
        };
        onChangeFigure({
          ...figureRef.current,
          lines: [...figureRef.current.lines, nextLine],
        });
        setSelectedKeys(new Set([makeOverlayKey("line", nextLine.id)]));
      } else if (kind === "midline_points" && selectedPts.length === 2) {
        const mid = constructMidlineFromPoints(
          selectedPts[0],
          selectedPts[1],
          contentAspect,
        );
        if (!mid) {
          onNotify?.("error", t("metrology.cadDegenerate"));
          return;
        }
        const nextLine: MetrologyAuxLine = {
          id: makeLocalId("mln"),
          name: nextMetrologyLineName(allDimensionLines),
          ...mid,
          constructionKind: "midline_points",
          sourcePointIds,
        };
        onChangeFigure({
          ...figureRef.current,
          lines: [...figureRef.current.lines, nextLine],
        });
        setSelectedKeys(new Set([makeOverlayKey("line", nextLine.id)]));
      } else if (kind === "circle" && selectedPts.length >= 3) {
        const fitted = fitCircleFromPoints(selectedPts, contentAspect);
        if (!fitted) {
          onNotify?.("error", t("metrology.cadCollinearCircle"));
          return;
        }
        const nextCircle: MetrologyCircle = {
          id: makeLocalId("mcir"),
          name: nextMetrologyCircleName(allDimensionCircles),
          ...fitted,
          sourcePointIds,
        };
        onChangeFigure({
          ...figureRef.current,
          circles: [...(figureRef.current.circles ?? []), nextCircle],
        });
        setSelectedKeys(new Set([makeOverlayKey("circle", nextCircle.id)]));
      } else if (kind === "ellipse" && selectedPts.length >= 4) {
        const fitted = fitEllipseFromPoints(selectedPts, contentAspect);
        if (!fitted) {
          onNotify?.("error", t("metrology.cadDegenerate"));
          return;
        }
        const nextEllipse: MetrologyEllipse = {
          id: makeLocalId("melp"),
          name: nextMetrologyEllipseName(allDimensionEllipses),
          ...fitted,
          sourcePointIds,
        };
        onChangeFigure({
          ...figureRef.current,
          ellipses: [...(figureRef.current.ellipses ?? []), nextEllipse],
        });
        setSelectedKeys(new Set([makeOverlayKey("ellipse", nextEllipse.id)]));
      } else if (kind === "plane" && selectedPts.length >= 3) {
        const vertices = buildPlanePolygonFromPoints(
          selectedPts,
          contentAspect,
          true,
        );
        if (!vertices) {
          onNotify?.("error", t("metrology.cadDegenerate"));
          return;
        }
        const nextPlane: MetrologyPlane = {
          id: makeLocalId("mpln"),
          name: nextMetrologyPlaneName(allDimensionPlanes),
          vertices,
          sourcePointIds,
        };
        onChangeFigure({
          ...figureRef.current,
          planes: [...(figureRef.current.planes ?? []), nextPlane],
        });
        setSelectedKeys(new Set([makeOverlayKey("plane", nextPlane.id)]));
      }
      setContextMenu(null);
    },
    [
      allDimensionCircles,
      allDimensionEllipses,
      allDimensionLines,
      allDimensionPlanes,
      contentAspect,
      onChangeFigure,
      onNotify,
      selectedKeys,
      t,
    ],
  );

  const constructMidlineFromSelectedLines = useCallback(
    (lineIdsInput?: [string, string]) => {
      const ids =
        lineIdsInput ??
        Array.from(selectedKeys)
          .map(parseOverlayKey)
          .filter((p): p is { kind: "line"; id: string } => p?.kind === "line")
          .map((p) => p.id);
      if (ids.length !== 2) return;
      const lA = figureRef.current.lines.find((l) => l.id === ids[0]);
      const lB = figureRef.current.lines.find((l) => l.id === ids[1]);
      if (!lA || !lB) return;
      const mid = constructMidlineFromLines(lA, lB, contentAspect);
      if (!mid) {
        onNotify?.("error", t("metrology.cadDegenerate"));
        return;
      }
      const nextLine: MetrologyAuxLine = {
        id: makeLocalId("mln"),
        name: nextMetrologyLineName(allDimensionLines),
        ...mid,
        constructionKind: "midline_lines",
        sourceLineIds: [lA.id, lB.id],
      };
      onChangeFigure({
        ...figureRef.current,
        lines: [...figureRef.current.lines, nextLine],
      });
      setSelectedKeys(new Set([makeOverlayKey("line", nextLine.id)]));
      setContextMenu(null);
    },
    [allDimensionLines, contentAspect, onChangeFigure, onNotify, selectedKeys, t],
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
        temporary?: boolean;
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
    | {
        mode: "move-group";
        pointerId: number;
        startClientX: number;
        startClientY: number;
        startNormX: number;
        startNormY: number;
        initialFigure: MetrologyFigure;
        targetKeys: Set<string>;
        moved: boolean;
      }
    | null
  >(null);

  const startGroupMoveDrag = useCallback(
    (ev: React.PointerEvent, kind: OverlayKind, id: string) => {
      const norm = clientToNormalized(ev.clientX, ev.clientY);
      if (!norm) return;
      const key = makeOverlayKey(kind, id);
      const useMulti = selectedKeys.has(key) && selectedKeys.size > 1;
      const targetKeys = useMulti ? new Set(selectedKeys) : new Set([key]);
      viewportRef.current?.setPointerCapture(ev.pointerId);
      dragStateRef.current = {
        mode: "move-group",
        pointerId: ev.pointerId,
        startClientX: ev.clientX,
        startClientY: ev.clientY,
        startNormX: norm.x,
        startNormY: norm.y,
        initialFigure: figureRef.current,
        targetKeys,
        moved: false,
      };
    },
    [clientToNormalized, selectedKeys],
  );

  const selectOverlay = useCallback(
    (kind: OverlayKind, id: string, additive: boolean) => {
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

  const handleViewportPointerDownCapture = (
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (figure.locked || !isMiddleMouseButton(e.button)) return;
    if ((e.target as HTMLElement).closest("[data-canvas-ui='true']")) return;
    e.preventDefault();
    e.stopPropagation();
    setContextMenu(null);
    viewportRef.current?.focus({ preventScroll: true });
    if (wheelCommitTimerRef.current !== null) {
      window.clearTimeout(wheelCommitTimerRef.current);
      wheelCommitTimerRef.current = null;
    }
    cancelPendingDetailRender();
    cancelPendingViewPersist();
    const startView = resolvedViewRef.current;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode: "pan",
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: startView.panX,
      startPanY: startView.panY,
      moved: false,
      temporary: true,
    };
    setIsMiddlePanning(true);
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (figure.locked || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-canvas-ui='true']")) return;
    setContextMenu(null);
    viewportRef.current?.focus({ preventScroll: true });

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

    if (
      tool === "line" ||
      tool === "circle" ||
      tool === "ellipse" ||
      tool === "plane" ||
      tool === "midline"
    ) {
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      const snapped = findSnapPoint(e.clientX, e.clientY);
      const pick: DraftPick = snapped
        ? { pointId: snapped.id, x: snapped.x, y: snapped.y }
        : { x: norm.x, y: norm.y };
      const nextPicks = [...draftPicks, pick];

      if (tool === "line" && nextPicks.length === 2 && !e.shiftKey) {
        commitDraftGeometry("line", nextPicks);
        return;
      }
      if (tool === "midline" && nextPicks.length === 2) {
        commitDraftGeometry("midline_points", nextPicks);
        return;
      }
      setDraftPicks(nextPicks);
      setDraftCursor(norm);
      return;
    }

    if (tool === "select" || tool === "transform") {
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
    if (wheelCommitTimerRef.current !== null) {
      window.clearTimeout(wheelCommitTimerRef.current);
      wheelCommitTimerRef.current = null;
    }
    cancelPendingDetailRender();
    cancelPendingViewPersist();
    const startView = resolvedViewRef.current;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode: "pan",
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: startView.panX,
      startPanY: startView.panY,
      moved: false,
    };
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      (tool === "line" ||
        tool === "circle" ||
        tool === "ellipse" ||
        tool === "plane" ||
        tool === "midline") &&
      draftPicks.length > 0
    ) {
      const snapped = findSnapPoint(e.clientX, e.clientY);
      const norm = snapped
        ? { x: snapped.x, y: snapped.y }
        : clientToNormalized(e.clientX, e.clientY);
      if (norm) setDraftCursor(norm);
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
      const nextView: MetrologyFigureView = {
        ...resolvedViewRef.current,
        panX: drag.startPanX + (e.clientX - drag.startClientX),
        panY: drag.startPanY + (e.clientY - drag.startClientY),
      };
      isInteractingRef.current = true;
      pendingPanViewRef.current = nextView;
      applyPanLayerDirect(nextView);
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
      const nextFig: MetrologyFigure = {
        ...figureRef.current,
        points: figureRef.current.points.map((p) =>
          p.id === drag.pointId ? { ...p, x: norm.x, y: norm.y } : p,
        ),
      };
      onChangeFigure(recomputeAssociatedGeometry(nextFig, contentAspect));
    } else if (drag.mode === "line-end") {
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      const draggedLine = figureRef.current.lines.find(
        (ln) => ln.id === drag.lineId,
      );
      if (
        draggedLine &&
        (draggedLine.constructionKind === "midline_lines" ||
          draggedLine.constructionKind === "midline_points")
      ) {
        onChangeFigure(
          adjustMidlineEndpointOffset(
            figureRef.current,
            drag.lineId,
            drag.endpoint,
            norm,
            contentAspect,
          ),
        );
        return;
      }
      const nextFig: MetrologyFigure = {
        ...figureRef.current,
        lines: figureRef.current.lines.map((ln) => {
          if (ln.id !== drag.lineId) return ln;
          return drag.endpoint === 1
            ? { ...ln, x1: norm.x, y1: norm.y }
            : { ...ln, x2: norm.x, y2: norm.y };
        }),
      };
      onChangeFigure(recomputeAssociatedGeometry(nextFig, contentAspect));
    } else if (drag.mode === "move-group") {
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      const dx = norm.x - drag.startNormX;
      const dy = norm.y - drag.startNormY;
      onChangeFigure(
        translateFigureSelection(
          drag.initialFigure,
          drag.targetKeys,
          dx,
          dy,
          contentAspect,
        ),
      );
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
            circles: figureRef.current.circles ?? [],
            ellipses: figureRef.current.ellipses ?? [],
            planes: figureRef.current.planes ?? [],
            minX: Math.min(startNorm.x, endNorm.x),
            maxX: Math.max(startNorm.x, endNorm.x),
            minY: Math.min(startNorm.y, endNorm.y),
            maxY: Math.max(startNorm.y, endNorm.y),
          });
          setSelectedKeys((prev) => {
            const next = drag.additive ? new Set(prev) : new Set<string>();
            for (const pid of hit.pointIds) next.add(makeOverlayKey("point", pid));
            for (const lid of hit.lineIds) next.add(makeOverlayKey("line", lid));
            for (const cid of hit.circleIds) next.add(makeOverlayKey("circle", cid));
            for (const eid of hit.ellipseIds) next.add(makeOverlayKey("ellipse", eid));
            for (const plid of hit.planeIds) next.add(makeOverlayKey("plane", plid));
            return next;
          });
        }
      } else if (!drag.additive) {
        setSelectedKeys(new Set());
      }
      setMarqueeBox(null);
    } else if (drag.mode === "pan") {
      setIsMiddlePanning(false);
      if (drag.moved && pendingPanViewRef.current) {
        const committed = pendingPanViewRef.current;
        pendingPanViewRef.current = null;
        commitInteractiveView(committed);
      } else {
        if (panRafIdRef.current !== null) {
          window.cancelAnimationFrame(panRafIdRef.current);
          panRafIdRef.current = null;
        }
        isInteractingRef.current = false;
        pendingPanViewRef.current = null;
        panOffsetRef.current = { dx: 0, dy: 0 };
        if (panLayerRef.current) {
          panLayerRef.current.style.transform = "translate3d(0px, 0px, 0)";
        }
        setIsInteracting(false);
        setLiveView(null);
        if (!drag.moved && !drag.temporary) {
          setSelectedKeys(new Set());
        }
      }
    }
    dragStateRef.current = null;
  };

  const handleDeleteSelected = useCallback(() => {
    if (selectedKeys.size === 0 || figureRef.current.locked) return;
    const removePointIds = new Set<string>();
    const removeLineIds = new Set<string>();
    const removeCircleIds = new Set<string>();
    const removeEllipseIds = new Set<string>();
    const removePlaneIds = new Set<string>();
    for (const key of selectedKeys) {
      const parsed = parseOverlayKey(key);
      if (!parsed) continue;
      if (parsed.kind === "point") removePointIds.add(parsed.id);
      else if (parsed.kind === "line") removeLineIds.add(parsed.id);
      else if (parsed.kind === "circle") removeCircleIds.add(parsed.id);
      else if (parsed.kind === "ellipse") removeEllipseIds.add(parsed.id);
      else removePlaneIds.add(parsed.id);
    }
    const nextFig: MetrologyFigure = {
      ...figureRef.current,
      points: figureRef.current.points.filter((p) => !removePointIds.has(p.id)),
      lines: figureRef.current.lines.filter((l) => !removeLineIds.has(l.id)),
      circles: (figureRef.current.circles ?? []).filter(
        (c) => !removeCircleIds.has(c.id),
      ),
      ellipses: (figureRef.current.ellipses ?? []).filter(
        (el) => !removeEllipseIds.has(el.id),
      ),
      planes: (figureRef.current.planes ?? []).filter(
        (pl) => !removePlaneIds.has(pl.id),
      ),
    };
    onChangeFigure(recomputeAssociatedGeometry(nextFig, contentAspect));
    setSelectedKeys(new Set());
    setContextMenu(null);
  }, [contentAspect, onChangeFigure, selectedKeys]);

  const currentFigurePointIds = useMemo(
    () => new Set(figure.points.map((p) => p.id)),
    [figure.points],
  );

  const pointRefCandidates = useMemo(
    () =>
      buildPointReferenceCandidates({
        allDimensionPoints,
        currentFigurePointIds,
        allDrawingPoints,
        pointFigureTitleById,
      }),
    [
      allDimensionPoints,
      allDrawingPoints,
      currentFigurePointIds,
      pointFigureTitleById,
    ],
  );

  const isPointRefQueryActive = Boolean(
    editingLabel?.kind === "point" &&
      editingLabel.value.trimStart().startsWith("@"),
  );
  const pointRefQuery = isPointRefQueryActive
    ? editingLabel!.value.trimStart().slice(1)
    : "";
  const activePointRefMatches = useMemo(
    () =>
      isPointRefQueryActive
        ? filterPointReferenceCandidates(pointRefCandidates, pointRefQuery).slice(
            0,
            12,
          )
        : [],
    [isPointRefQueryActive, pointRefCandidates, pointRefQuery],
  );

  useEffect(() => {
    setRefMenuIndex(0);
  }, [editingLabel?.id, pointRefQuery]);

  useEffect(() => {
    if (!isPointRefQueryActive) {
      setRefMenuAnchor(null);
      return;
    }
    const updateAnchor = () => {
      const rect = editingInputRef.current?.getBoundingClientRect();
      if (!rect) return;
      setRefMenuAnchor({ x: rect.left, y: rect.bottom + 4 });
    };
    const raf = window.requestAnimationFrame(updateAnchor);
    return () => window.cancelAnimationFrame(raf);
  }, [isPointRefQueryActive, editingLabel?.id, editingLabel?.value]);

  const commitPointRename = useCallback(
    (rawValue: string) => {
      if (!editingLabel || editingLabel.kind !== "point") return;
      const res = resolvePointRenameInput({
        rawValue,
        editingPointId: editingLabel.id,
        allDimensionPoints,
        currentFigurePointIds,
        allDrawingPoints,
      });
      if (!res.ok) {
        if (res.reason === "duplicate") {
          onNotify?.(
            "error",
            t("metrology.duplicatePointName", { name: res.name }),
          );
        } else if (res.reason === "ref_same_figure") {
          onNotify?.(
            "error",
            t("metrology.refPointSameFigure", { name: res.targetName }),
          );
        } else if (res.reason === "ref_not_found") {
          onNotify?.(
            "error",
            t("metrology.refPointNotFound", { name: res.targetName }),
          );
        }
        setEditingLabel(null);
        return;
      }
      onChangeFigure({
        ...figure,
        points: figure.points.map((p) => {
          if (p.id !== editingLabel.id) return p;
          const {
            refPointId: _oldRefPt,
            refDrawingPointId: _oldRefDrw,
            ...base
          } = p;
          if (res.mode === "ref_mtd") {
            return { ...base, name: res.name, refPointId: res.refPointId };
          }
          if (res.mode === "ref_drawing") {
            return {
              ...base,
              name: res.name,
              refDrawingPointId: res.refDrawingPointId,
            };
          }
          return { ...base, name: res.name };
        }),
      });
      setEditingLabel(null);
    },
    [
      allDimensionPoints,
      allDrawingPoints,
      currentFigurePointIds,
      editingLabel,
      figure,
      onChangeFigure,
      onNotify,
      t,
    ],
  );

  const handleCommitLabelEdit = () => {
    if (!editingLabel) return;
    if (editingLabel.kind === "point") {
      commitPointRename(editingLabel.value);
      return;
    }
    const trimmed = editingLabel.value.trim();
    if (trimmed) {
      if (editingLabel.kind === "line") {
        if (isMetrologyLineNameTaken(allDimensionLines, trimmed, editingLabel.id)) {
          onNotify?.("error", t("metrology.duplicateLineName", { name: trimmed }));
          setEditingLabel(null);
          return;
        }
        onChangeFigure({
          ...figure,
          lines: figure.lines.map((l) =>
            l.id === editingLabel.id ? { ...l, name: trimmed } : l,
          ),
        });
      } else if (editingLabel.kind === "circle") {
        if (isMetrologyCircleNameTaken(allDimensionCircles, trimmed, editingLabel.id)) {
          onNotify?.("error", t("metrology.duplicateCircleName", { name: trimmed }));
          setEditingLabel(null);
          return;
        }
        onChangeFigure({
          ...figure,
          circles: (figure.circles ?? []).map((c) =>
            c.id === editingLabel.id ? { ...c, name: trimmed } : c,
          ),
        });
      } else if (editingLabel.kind === "ellipse") {
        if (isMetrologyEllipseNameTaken(allDimensionEllipses, trimmed, editingLabel.id)) {
          onNotify?.("error", t("metrology.duplicateEllipseName", { name: trimmed }));
          setEditingLabel(null);
          return;
        }
        onChangeFigure({
          ...figure,
          ellipses: (figure.ellipses ?? []).map((el) =>
            el.id === editingLabel.id ? { ...el, name: trimmed } : el,
          ),
        });
      } else if (editingLabel.kind === "plane") {
        if (isMetrologyPlaneNameTaken(allDimensionPlanes, trimmed, editingLabel.id)) {
          onNotify?.("error", t("metrology.duplicatePlaneName", { name: trimmed }));
          setEditingLabel(null);
          return;
        }
        onChangeFigure({
          ...figure,
          planes: (figure.planes ?? []).map((pl) =>
            pl.id === editingLabel.id ? { ...pl, name: trimmed } : pl,
          ),
        });
      }
    }
    setEditingLabel(null);
  };

  const openPointEditModal = useCallback(
    (pt: MetrologyPoint) => {
      if (figureRef.current.locked) return;
      const displayName = resolveMetrologyPointDisplayName(
        pt,
        allDimensionPoints,
        allDrawingPoints,
      );
      setEditingPointModal({
        pointId: pt.id,
        name: displayName,
        coordX: pt.coordX ?? "",
        coordY: pt.coordY ?? "",
        coordZ: pt.coordZ ?? "",
        notes: pt.notes ?? "",
      });
    },
    [allDimensionPoints, allDrawingPoints],
  );

  const handleSavePointModal = useCallback(() => {
    if (!editingPointModal) return;
    const res = resolvePointRenameInput({
      rawValue: editingPointModal.name,
      editingPointId: editingPointModal.pointId,
      allDimensionPoints,
      currentFigurePointIds,
      allDrawingPoints,
    });
    if (!res.ok) {
      if (res.reason === "duplicate") {
        onNotify?.(
          "error",
          t("metrology.duplicatePointName", { name: res.name }),
        );
      } else if (res.reason === "ref_same_figure") {
        onNotify?.(
          "error",
          t("metrology.refPointSameFigure", { name: res.targetName }),
        );
      } else if (res.reason === "ref_not_found") {
        onNotify?.(
          "error",
          t("metrology.refPointNotFound", { name: res.targetName }),
        );
      }
      return;
    }
    const trimOpt = (v: string) => {
      const tr = v.trim();
      return tr ? tr : undefined;
    };
    const coordX = trimOpt(editingPointModal.coordX);
    const coordY = trimOpt(editingPointModal.coordY);
    const coordZ = trimOpt(editingPointModal.coordZ);
    const notes = trimOpt(editingPointModal.notes);

    onChangeFigure({
      ...figureRef.current,
      points: figureRef.current.points.map((p) => {
        if (p.id !== editingPointModal.pointId) return p;
        const {
          refPointId: _oldRefPt,
          refDrawingPointId: _oldRefDrw,
          coordX: _oldX,
          coordY: _oldY,
          coordZ: _oldZ,
          notes: _oldNotes,
          ...base
        } = p;
        const extra = {
          ...(coordX !== undefined ? { coordX } : {}),
          ...(coordY !== undefined ? { coordY } : {}),
          ...(coordZ !== undefined ? { coordZ } : {}),
          ...(notes !== undefined ? { notes } : {}),
        };
        if (res.mode === "ref_mtd") {
          return {
            ...base,
            name: res.name,
            refPointId: res.refPointId,
            ...extra,
          };
        }
        if (res.mode === "ref_drawing") {
          return {
            ...base,
            name: res.name,
            refDrawingPointId: res.refDrawingPointId,
            ...extra,
          };
        }
        return { ...base, name: res.name, ...extra };
      }),
    });
    setEditingPointModal(null);
  }, [
    allDimensionPoints,
    allDrawingPoints,
    currentFigurePointIds,
    editingPointModal,
    onChangeFigure,
    onNotify,
    t,
  ]);

  const canFinishDraft =
    (tool === "line" && draftPicks.length >= 2) ||
    (tool === "circle" && draftPicks.length >= 3) ||
    (tool === "ellipse" && draftPicks.length >= 4) ||
    (tool === "plane" && draftPicks.length >= 3);

  const finishCurrentDraft = useCallback(() => {
    if (tool === "line" && draftPicks.length >= 2) {
      commitDraftGeometry("line", draftPicks);
    } else if (tool === "circle" && draftPicks.length >= 3) {
      commitDraftGeometry("circle", draftPicks);
    } else if (tool === "ellipse" && draftPicks.length >= 4) {
      commitDraftGeometry("ellipse", draftPicks);
    } else if (tool === "plane" && draftPicks.length >= 3) {
      commitDraftGeometry("plane", draftPicks);
    }
  }, [commitDraftGeometry, draftPicks, tool]);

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
      if (draftPicks.length > 0 || draftMidlineLineIds.length > 0) {
        clearDrafts();
        return;
      }
      if (tool !== "pan" && tool !== "select" && tool !== "transform") {
        setTool("pan");
        return;
      }
      if (selectedKeys.size > 0) {
        setSelectedKeys(new Set());
        return;
      }
      if (tool !== "pan") {
        setTool("pan");
      }
      return;
    }
    if (e.key === "Enter" && !figure.locked && canFinishDraft) {
      e.preventDefault();
      finishCurrentDraft();
      return;
    }
    if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      const lower = e.key.toLowerCase();
      if (lower === "f") {
        e.preventDefault();
        handleFocusDimension();
        return;
      }
      if (lower === "r") {
        e.preventDefault();
        handleResetView();
        return;
      }
    }
    if (!figure.locked && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const lower = e.key.toLowerCase();
      if (lower === "c") {
        e.preventDefault();
        setTool("pan");
        clearDrafts();
      } else if (lower === "v") {
        e.preventDefault();
        setTool("select");
        clearDrafts();
      } else if (lower === "t") {
        e.preventDefault();
        setTool("transform");
        clearDrafts();
      } else if (lower === "p") {
        e.preventDefault();
        setTool("point");
        clearDrafts();
      } else if (lower === "l") {
        e.preventDefault();
        setTool("line");
        clearDrafts();
      } else if (lower === "o") {
        e.preventDefault();
        setTool("circle");
        clearDrafts();
      } else if (lower === "g") {
        e.preventDefault();
        setTool("ellipse");
        clearDrafts();
      } else if (lower === "a") {
        e.preventDefault();
        setTool("plane");
        clearDrafts();
      } else if (lower === "m") {
        e.preventDefault();
        setTool("midline");
        clearDrafts();
      } else if (lower === "f") {
        e.preventDefault();
        handleFocusDimension();
      } else if (lower === "q" || e.key === "-") {
        e.preventDefault();
        applyZoomAtPoint(
          resolvedView.zoomFactor / 1.2,
          viewportSize.width / 2,
          viewportSize.height / 2,
        );
      } else if (lower === "e" || e.key === "+" || e.key === "=") {
        e.preventDefault();
        applyZoomAtPoint(
          resolvedView.zoomFactor * 1.2,
          viewportSize.width / 2,
          viewportSize.height / 2,
        );
      } else if (lower === "r") {
        e.preventDefault();
        handleResetView();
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
    overlay?: { kind: OverlayKind; id: string },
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
    : isMiddlePanning
      ? "cursor-grabbing"
      : tool === "point" ||
          tool === "line" ||
          tool === "circle" ||
          tool === "ellipse" ||
          tool === "midline"
        ? "cursor-crosshair"
        : tool === "select" || tool === "transform"
          ? "cursor-default"
          : "cursor-grab active:cursor-grabbing";

  const groupTransformDragRef = useRef<{
    mode: "move" | "scale";
    handle?: ScaleHandle;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startNormX: number;
    startNormY: number;
    initialFigure: MetrologyFigure;
    originBounds: GroupBounds;
    targetKeys: Set<string>;
    moved: boolean;
  } | null>(null);

  const groupTransformBounds = useMemo(() => {
    if (tool !== "transform" || figure.locked || selectedKeys.size === 0) {
      return null;
    }
    return computeMetrologyGroupBounds(figure, selectedKeys);
  }, [tool, figure, selectedKeys]);

  const startBoxGroupTransform = useCallback(
    (
      e: React.PointerEvent<HTMLElement>,
      mode: "move" | "scale",
      handle?: ScaleHandle,
    ) => {
      if (e.button !== 0 || figure.locked || !groupTransformBounds) return;
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      groupTransformDragRef.current = {
        mode,
        handle,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startNormX: norm.x,
        startNormY: norm.y,
        initialFigure: figureRef.current,
        originBounds: groupTransformBounds,
        targetKeys: new Set(selectedKeys),
        moved: false,
      };
    },
    [clientToNormalized, figure.locked, groupTransformBounds, selectedKeys],
  );

  const handleBoxGroupTransformMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const drag = groupTransformDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      e.stopPropagation();
      if (!drag.moved) {
        const dist = Math.hypot(
          e.clientX - drag.startClientX,
          e.clientY - drag.startClientY,
        );
        if (dist < 4) return;
        drag.moved = true;
      }
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (!norm) return;
      if (drag.mode === "move") {
        onChangeFigure(
          translateMetrologyGroup(
            drag.initialFigure,
            drag.targetKeys,
            norm.x - drag.startNormX,
            norm.y - drag.startNormY,
            contentAspect,
          ),
        );
      } else if (drag.handle) {
        onChangeFigure(
          scaleMetrologyGroup(
            drag.initialFigure,
            drag.targetKeys,
            drag.originBounds,
            drag.handle,
            norm,
            contentAspect,
          ),
        );
      }
    },
    [clientToNormalized, contentAspect, onChangeFigure],
  );

  const handleBoxGroupTransformUp = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const drag = groupTransformDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      groupTransformDragRef.current = null;
    },
    [],
  );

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

  // Selection breakdown for contextual CAD construct bar
  const selectedPointIds = useMemo(
    () =>
      Array.from(selectedKeys)
        .map(parseOverlayKey)
        .filter((k): k is { kind: "point"; id: string } => k?.kind === "point")
        .map((k) => k.id),
    [selectedKeys],
  );
  const selectedLineIds = useMemo(
    () =>
      Array.from(selectedKeys)
        .map(parseOverlayKey)
        .filter((k): k is { kind: "line"; id: string } => k?.kind === "line")
        .map((k) => k.id),
    [selectedKeys],
  );

  // Live draft preview geometry
  const previewCircle = useMemo(() => {
    if (tool !== "circle") return null;
    const pts = draftCursor ? [...draftPicks, draftCursor] : draftPicks;
    return fitCircleFromPoints(pts, contentAspect);
  }, [contentAspect, draftCursor, draftPicks, tool]);

  const previewEllipse = useMemo(() => {
    if (tool !== "ellipse") return null;
    const pts = draftCursor ? [...draftPicks, draftCursor] : draftPicks;
    return fitEllipseFromPoints(pts, contentAspect);
  }, [contentAspect, draftCursor, draftPicks, tool]);

  const previewLine = useMemo(() => {
    if (tool !== "line") return null;
    const pts = draftCursor ? [...draftPicks, draftCursor] : draftPicks;
    return fitLineFromPoints(pts, contentAspect);
  }, [contentAspect, draftCursor, draftPicks, tool]);

  const previewPlane = useMemo(() => {
    if (tool !== "plane") return null;
    const pts = draftCursor ? [...draftPicks, draftCursor] : draftPicks;
    return buildPlanePolygonFromPoints(pts, contentAspect, true);
  }, [contentAspect, draftCursor, draftPicks, tool]);

  const circles = figure.circles ?? [];
  const ellipses = figure.ellipses ?? [];
  const planes = figure.planes ?? [];
  const hasAnyHighlight =
    highlightedOverlay !== null || highlightedDrawingPointIds.length > 0;
  const highlightedDrawingPointSet = useMemo(
    () => new Set(highlightedDrawingPointIds),
    [highlightedDrawingPointIds],
  );

  const visibleDrawingPoints = useMemo(() => {
    if (figure.sourceKind !== "pdf" || !figure.drawingId || !contentSize) {
      return [];
    }
    const page = figure.page ?? 1;
    const seen = new Set<string>();
    const result: Dimension[] = [];
    for (const pt of linkedPoints) {
      if (
        pt.marker &&
        pt.marker.drawingId === figure.drawingId &&
        pt.marker.page === page &&
        !seen.has(pt.id)
      ) {
        seen.add(pt.id);
        result.push(pt);
      }
    }
    if (highlightedDrawingPointSet.size > 0) {
      for (const pt of allDrawingPoints) {
        if (
          highlightedDrawingPointSet.has(pt.id) &&
          pt.marker &&
          pt.marker.drawingId === figure.drawingId &&
          pt.marker.page === page &&
          !seen.has(pt.id)
        ) {
          seen.add(pt.id);
          result.push(pt);
        }
      }
    }
    return result;
  }, [
    allDrawingPoints,
    contentSize,
    figure.drawingId,
    figure.page,
    figure.sourceKind,
    highlightedDrawingPointSet,
    linkedPoints,
  ]);

  const visibleDrawingNotes = useMemo(() => {
    if (figure.sourceKind !== "pdf" || !figure.drawingId || !contentSize) {
      return [];
    }
    const page = figure.page ?? 1;
    return linkedNotes.filter(
      (nt) =>
        nt.marker &&
        nt.marker.drawingId === figure.drawingId &&
        nt.marker.page === page,
    );
  }, [contentSize, figure.drawingId, figure.page, figure.sourceKind, linkedNotes]);

  const overlayLabelLayout = useMemo(() => {
    if (!contentSize) {
      return {
        placements: {} as ReturnType<typeof layoutMetrologyOverlayLabels>,
        leaders: [] as Array<{
          key: string;
          x1: number;
          y1: number;
          x2: number;
          y2: number;
          stroke: string;
          isDimmed: boolean;
        }>,
      };
    }

    const items: MetrologyLabelLayoutItem[] = [];
    const pointAnchors: Array<{ x: number; y: number }> = [];
    const metaByKey = new Map<
      string,
      { anchorX: number; anchorY: number; stroke: string; isDimmed: boolean }
    >();

    for (const pt of visibleDrawingPoints) {
      if (!pt.marker) continue;
      pointAnchors.push(normalizedToViewport(pt.marker.x, pt.marker.y));
    }

    for (const pt of figure.points) {
      const pos = normalizedToViewport(pt.x, pt.y);
      pointAnchors.push(pos);
      const isRef = isMetrologyPointReference(pt);
      const displayName = resolveMetrologyPointDisplayName(
        pt,
        allDimensionPoints,
        allDrawingPoints,
      );
      const hasExtraMeta = Boolean(
        pt.coordX || pt.coordY || pt.coordZ || pt.notes,
      );
      const size = estimateMetrologyLabelSize(displayName, isRef || hasExtraMeta);
      const key = `point:${pt.id}`;
      const isHi =
        (highlightedOverlay?.kind === "point" &&
          (highlightedOverlay.id === pt.id ||
            (pt.refPointId !== undefined &&
              highlightedOverlay.id === pt.refPointId))) ||
        (pt.refDrawingPointId !== undefined &&
          highlightedDrawingPointIds.includes(pt.refDrawingPointId));
      items.push({
        key,
        anchorX: pos.x,
        anchorY: pos.y,
        preferredDx: 8,
        preferredDy: -8,
        width: size.width,
        height: size.height,
        priority: 0,
      });
      metaByKey.set(key, {
        anchorX: pos.x,
        anchorY: pos.y,
        stroke: "#c084fc",
        isDimmed: hasAnyHighlight && !isHi,
      });
    }

    for (const circle of circles) {
      const pos = normalizedToViewport(circle.cx, circle.cy);
      const size = estimateMetrologyLabelSize(circle.name);
      const key = `circle:${circle.id}`;
      const isHi =
        highlightedOverlay?.kind === "circle" &&
        highlightedOverlay.id === circle.id;
      items.push({
        key,
        anchorX: pos.x,
        anchorY: pos.y,
        preferredDx: 6,
        preferredDy: 6,
        width: size.width,
        height: size.height,
        priority: 1,
      });
      metaByKey.set(key, {
        anchorX: pos.x,
        anchorY: pos.y,
        stroke: "#34d399",
        isDimmed: hasAnyHighlight && !isHi,
      });
    }

    for (const el of ellipses) {
      const pos = normalizedToViewport(el.cx, el.cy);
      const size = estimateMetrologyLabelSize(el.name);
      const key = `ellipse:${el.id}`;
      const isHi =
        highlightedOverlay?.kind === "ellipse" &&
        highlightedOverlay.id === el.id;
      items.push({
        key,
        anchorX: pos.x,
        anchorY: pos.y,
        preferredDx: 6,
        preferredDy: 6,
        width: size.width,
        height: size.height,
        priority: 1,
      });
      metaByKey.set(key, {
        anchorX: pos.x,
        anchorY: pos.y,
        stroke: "#fbbf24",
        isDimmed: hasAnyHighlight && !isHi,
      });
    }

    for (const line of figure.lines) {
      const p1 = normalizedToViewport(line.x1, line.y1);
      const p2 = normalizedToViewport(line.x2, line.y2);
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const size = estimateMetrologyLabelSize(line.name);
      const key = `line:${line.id}`;
      const isHi =
        highlightedOverlay?.kind === "line" &&
        highlightedOverlay.id === line.id;
      items.push({
        key,
        anchorX: mx,
        anchorY: my,
        preferredDx: -size.width / 2,
        preferredDy: -12 - size.height / 2,
        width: size.width,
        height: size.height,
        priority: 2,
      });
      metaByKey.set(key, {
        anchorX: mx,
        anchorY: my,
        stroke: "#38bdf8",
        isDimmed: hasAnyHighlight && !isHi,
      });
    }

    for (const plane of planes) {
      const centroid = getPlaneCentroid(plane.vertices);
      const pos = normalizedToViewport(centroid.x, centroid.y);
      const size = estimateMetrologyLabelSize(plane.name);
      const key = `plane:${plane.id}`;
      const isHi =
        highlightedOverlay?.kind === "plane" &&
        highlightedOverlay.id === plane.id;
      items.push({
        key,
        anchorX: pos.x,
        anchorY: pos.y,
        preferredDx: -size.width / 2,
        preferredDy: -size.height / 2,
        width: size.width,
        height: size.height,
        priority: 3,
      });
      metaByKey.set(key, {
        anchorX: pos.x,
        anchorY: pos.y,
        stroke: "#2dd4bf",
        isDimmed: hasAnyHighlight && !isHi,
      });
    }

    const placements = layoutMetrologyOverlayLabels(items, pointAnchors);
    const leaders: Array<{
      key: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      stroke: string;
      isDimmed: boolean;
    }> = [];

    for (const [key, placed] of Object.entries(placements)) {
      if (!placed.displaced) continue;
      const meta = metaByKey.get(key);
      if (!meta) continue;
      const x2 = Math.max(placed.x, Math.min(meta.anchorX, placed.x + placed.width));
      const y2 = Math.max(placed.y, Math.min(meta.anchorY, placed.y + placed.height));
      leaders.push({
        key,
        x1: meta.anchorX,
        y1: meta.anchorY,
        x2,
        y2,
        stroke: meta.stroke,
        isDimmed: meta.isDimmed,
      });
    }

    return { placements, leaders };
  }, [
    allDimensionPoints,
    allDrawingPoints,
    circles,
    contentSize,
    ellipses,
    figure.lines,
    figure.points,
    hasAnyHighlight,
    highlightedDrawingPointIds,
    highlightedOverlay,
    normalizedToViewport,
    planes,
    visibleDrawingPoints,
  ]);

  return (
    <div
      ref={containerRef}
      className="relative flex h-full w-full items-center justify-center overflow-hidden bg-surface-canvas"
    >
      <div
        ref={viewportRef}
        tabIndex={0}
        style={{
          width: viewportSize.width > 0 ? viewportSize.width : "100%",
          height: viewportSize.height > 0 ? viewportSize.height : "100%",
        }}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onContextMenu={(e) => openOverlayContextMenu(e)}
        onMouseDownCapture={(e) => {
          if (!figure.locked && isMiddleMouseButton(e.button)) {
            e.preventDefault();
          }
        }}
        onAuxClickCapture={(e) => {
          if (!figure.locked && isMiddleMouseButton(e.button)) {
            e.preventDefault();
          }
        }}
        onPointerDownCapture={handleViewportPointerDownCapture}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onPointerCancel={handleViewportPointerUp}
        className={`group relative overflow-hidden bg-surface-canvas ring-1 ring-border-subtle/50 outline-none select-none ${cursorClass}`}
      >
      {/* Unified Pan Layer (zero-rerender 1:1 GPU translation for PDF + all overlays) */}
      <div
        ref={panLayerRef}
        className="pointer-events-none absolute inset-0"
        style={{
          transform: "translate3d(0px, 0px, 0)",
          willChange: "transform",
        }}
      >
      {/* Transformed Content Layer (1:1 translation, matching PdfViewer compositing) */}
      <div
        className="pointer-events-none absolute top-0 left-0"
        style={{
          width: contentSize ? contentSize.width * effectiveScale : 0,
          height: contentSize ? contentSize.height * effectiveScale : 0,
          transform: `translate3d(${activeView.panX}px, ${activeView.panY}px, 0)`,
          transformOrigin: "0 0",
          contain: "layout paint style",
        }}
      >
        {(() => {
          const canvasFilter = buildPdfCanvasFilter(displaySettings);
          const filterStyle =
            canvasFilter !== "none" ? { filter: canvasFilter } : undefined;
          if (figure.sourceKind === "pdf") {
            return (
              <div
                className="relative h-full w-full"
                style={{
                  display: contentSize ? "block" : "none",
                }}
              >
                <canvas
                  ref={pdfCanvasRef}
                  className="block h-full w-full"
                  style={filterStyle}
                />
                <canvas
                  ref={detailCanvasRef}
                  className="pointer-events-none absolute block"
                  style={{
                    display: "none",
                    ...filterStyle,
                  }}
                />
              </div>
            );
          }
          if (imageUrl) {
            return (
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
                onError={() => {
                  setError("Failed to load image.");
                }}
                className={
                  contentSize
                    ? "block h-full w-full max-w-none"
                    : "block max-w-none"
                }
              />
            );
          }
          return null;
        })()}
      </div>

      {/* Dimension Marker Highlight (for PDF) */}
      {markerBoxViewport && (
        <div
          data-canvas-ui={pickPointActive && dimension ? "true" : undefined}
          title={
            pickPointActive && dimension
              ? t("metrology.clickPointToInsert", {
                  token:
                    dimension.name.trim() && !/\s/.test(dimension.name.trim())
                      ? `@${dimension.name.trim()}`
                      : `@#${dimension.balloonNumber}`,
                })
              : undefined
          }
          onMouseDown={(ev) => {
            if (pickPointActive && dimension && ev.button === 0) {
              ev.preventDefault();
            }
          }}
          onPointerDown={(ev) => {
            if (pickPointActive && dimension && ev.button === 0) {
              ev.preventDefault();
              ev.stopPropagation();
              onPickPoint?.({
                kind: "annotElement",
                dimensionId: dimension.id,
              });
            }
          }}
          className={`absolute rounded-[2px] border border-blue-400/80 bg-blue-500/10 transition-opacity duration-200 ${
            pickPointActive && dimension
              ? "pointer-events-auto cursor-pointer"
              : "pointer-events-none"
          } ${
            hasAnyHighlight ? "opacity-20" : ""
          }`}
          style={{
            left: markerBoxViewport.left,
            top: markerBoxViewport.top,
            width: markerBoxViewport.width,
            height: markerBoxViewport.height,
          }}
        />
      )}

      {/* Linked Drawing Notes (for PDF) */}
      {contentSize &&
        visibleDrawingNotes.map((note) => {
          const m = note.marker!;
          const tl = normalizedToViewport(m.x, m.y);
          const w = m.width * contentSize.width * effectiveScale;
          const h = m.height * contentSize.height * effectiveScale;
          const label = note.name.trim() || `#${note.balloonNumber}`;
          const noteToken =
            note.name.trim() && !/\s/.test(note.name.trim())
              ? `@${note.name.trim()}`
              : `@#${note.balloonNumber}`;
          return (
            <div
              key={`linked-note-${note.id}`}
              data-canvas-ui={pickPointActive ? "true" : undefined}
              title={
                pickPointActive
                  ? t("metrology.clickPointToInsert", { token: noteToken })
                  : undefined
              }
              onMouseDown={(ev) => {
                if (pickPointActive && ev.button === 0) {
                  ev.preventDefault();
                }
              }}
              onPointerDown={(ev) => {
                if (pickPointActive && ev.button === 0) {
                  ev.preventDefault();
                  ev.stopPropagation();
                  onPickPoint?.({
                    kind: "annotElement",
                    dimensionId: note.id,
                  });
                }
              }}
              className={`absolute z-10 rounded-[2px] border border-sky-400/80 bg-sky-500/10 transition-opacity duration-200 ${
                pickPointActive
                  ? "pointer-events-auto cursor-pointer"
                  : "pointer-events-none"
              } ${
                hasAnyHighlight ? "opacity-35" : ""
              }`}
              style={{ left: tl.x, top: tl.y, width: w, height: h }}
            >
              <span className="absolute -top-4 left-0 rounded bg-sky-600/90 px-1 py-0.2 font-mono text-[9px] leading-tight text-white shadow-sm">
                {label}
              </span>
            </div>
          );
        })}

      {/* Linked & Highlighted Drawing Points (for PDF) */}
      {contentSize &&
        visibleDrawingPoints.map((pt) => {
          const m = pt.marker!;
          const pos = normalizedToViewport(m.x, m.y);
          const isPtHi = highlightedDrawingPointSet.has(pt.id);
          const isDimmed = hasAnyHighlight && !isPtHi;
          const label = pt.name.trim() || `#${pt.balloonNumber}`;
          const insertToken = /\s/.test(pt.name.trim())
            ? `@#${pt.balloonNumber}`
            : `@${label}`;
          return (
            <div
              key={`linked-pt-${pt.id}`}
              data-canvas-ui={pickPointActive ? "true" : undefined}
              title={
                pickPointActive
                  ? t("metrology.clickPointToInsert", { token: insertToken })
                  : undefined
              }
              onMouseDown={(ev) => {
                if (pickPointActive && ev.button === 0) {
                  ev.preventDefault();
                }
              }}
              onPointerDown={(ev) => {
                if (pickPointActive && ev.button === 0) {
                  ev.preventDefault();
                  ev.stopPropagation();
                  onPickPoint?.({
                    kind: "drawingPoint",
                    dimensionId: pt.id,
                  });
                }
              }}
              className={`absolute transition-opacity duration-200 ${
                pickPointActive
                  ? "pointer-events-auto cursor-pointer"
                  : "pointer-events-none"
              } ${
                isPtHi ? "z-30" : "z-10"
              } ${isDimmed ? "opacity-35" : ""}`}
              style={{
                left: pos.x,
                top: pos.y,
                transform: "translate(-50%, -50%)",
              }}
            >
              <div
                className={`flex h-4 w-4 items-center justify-center rounded-full transition-all duration-200 ${
                  isPtHi
                    ? "border-2 border-purple-300 bg-purple-500/35 ring-4 ring-purple-400/35 shadow-[0_0_0_2.5px_rgba(168,85,247,0.35)]"
                    : "border-[1.5px] border-purple-400/85 bg-purple-500/15"
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-purple-400" />
              </div>
              <span
                className={`absolute top-1/2 left-full ml-1 -translate-y-1/2 rounded px-1 py-0.2 font-mono text-[9px] leading-tight whitespace-nowrap transition-colors ${
                  isPtHi
                    ? "bg-purple-600 font-semibold text-white ring-1 ring-purple-300/60 shadow-md"
                    : "border border-purple-500/50 bg-surface-chrome/90 text-purple-200 shadow-sm"
                }`}
              >
                {label}
              </span>
            </div>
          );
        })}

      {/* SVG Lines, Circles, Ellipses & Points Overlay */}
      {contentSize && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          {/* Planes (translucent polygons rendered underneath lines and points) */}
          {planes.map((plane) => {
            if (plane.vertices.length < 3) return null;
            const ptsStr = plane.vertices
              .map((v) => {
                const p = normalizedToViewport(v.x, v.y);
                return `${p.x},${p.y}`;
              })
              .join(" ");
            const isSel = selectedKeys.has(makeOverlayKey("plane", plane.id));
            const isHi =
              highlightedOverlay?.kind === "plane" &&
              highlightedOverlay.id === plane.id;
            const isDimmed = hasAnyHighlight && !isHi;
            return (
              <g
                key={plane.id}
                className={`transition-opacity duration-200 ${
                  isDimmed ? "opacity-35" : ""
                }`}
              >
                {isHi && (
                  <polygon
                    points={ptsStr}
                    fill="rgba(45, 212, 191, 0.34)"
                    stroke="#2dd4bf"
                    strokeWidth={3.5}
                    strokeOpacity={0.5}
                  />
                )}
                <polygon
                  points={ptsStr}
                  fill={
                    isSel
                      ? "rgba(59, 130, 246, 0.25)"
                      : "rgba(45, 212, 191, 0.22)"
                  }
                  stroke={isSel ? "#3b82f6" : "#2dd4bf"}
                  strokeWidth={isSel || isHi ? 2 : 1.4}
                  className={
                    pickPointActive
                      ? "pointer-events-auto cursor-pointer"
                      : figure.locked
                        ? "pointer-events-none"
                        : "pointer-events-auto cursor-move"
                  }
                  data-canvas-ui="true"
                  onMouseDown={(ev) => {
                    if (pickPointActive && ev.button === 0) {
                      ev.preventDefault();
                    }
                  }}
                  onPointerDown={(ev) => {
                    if (pickPointActive && ev.button === 0) {
                      ev.preventDefault();
                      ev.stopPropagation();
                      onPickPoint?.({
                        kind: "mtdElement",
                        elementKind: "plane",
                        elementId: plane.id,
                        figureId: figure.id,
                      });
                      return;
                    }
                    if (figure.locked || ev.button !== 0) return;
                    ev.stopPropagation();
                    viewportRef.current?.focus();
                    const additive = ev.shiftKey || ev.metaKey || ev.ctrlKey;
                    const key = makeOverlayKey("plane", plane.id);
                    if (additive || !selectedKeys.has(key)) {
                      selectOverlay("plane", plane.id, additive);
                    }
                    if (!additive) {
                      startGroupMoveDrag(ev, "plane", plane.id);
                    }
                  }}
                  onContextMenu={(ev) =>
                    openOverlayContextMenu(ev, { kind: "plane", id: plane.id })
                  }
                />
              </g>
            );
          })}

          {/* Circles */}
          {circles.map((circle) => {
            const c = normalizedToViewport(circle.cx, circle.cy);
            const rxPx = circle.rx * contentSize.width * effectiveScale;
            const ryPx = circle.ry * contentSize.height * effectiveScale;
            const isSel = selectedKeys.has(makeOverlayKey("circle", circle.id));
            const isHi =
              highlightedOverlay?.kind === "circle" &&
              highlightedOverlay.id === circle.id;
            const isDimmed = hasAnyHighlight && !isHi;
            return (
              <g
                key={circle.id}
                className={`transition-opacity duration-200 ${
                  isDimmed ? "opacity-35" : ""
                }`}
              >
                {isHi && (
                  <ellipse
                    cx={c.x}
                    cy={c.y}
                    rx={Math.max(1, rxPx)}
                    ry={Math.max(1, ryPx)}
                    fill="none"
                    stroke="#34d399"
                    strokeWidth={4.5}
                    strokeOpacity={0.28}
                  />
                )}
                <ellipse
                  cx={c.x}
                  cy={c.y}
                  rx={Math.max(1, rxPx)}
                  ry={Math.max(1, ryPx)}
                  fill="none"
                  stroke={isSel ? "#3b82f6" : "#34d399"}
                  strokeWidth={isSel || isHi ? 2.2 : 1.6}
                  strokeDasharray="5 3"
                />
                <circle cx={c.x} cy={c.y} r={2.5} fill="#34d399" />
                {(pickPointActive || !figure.locked) && (
                  <ellipse
                    cx={c.x}
                    cy={c.y}
                    rx={Math.max(1, rxPx)}
                    ry={Math.max(1, ryPx)}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={10}
                    className={
                      pickPointActive
                        ? "pointer-events-auto cursor-pointer"
                        : "pointer-events-auto cursor-move"
                    }
                    data-canvas-ui="true"
                    onMouseDown={(ev) => {
                      if (pickPointActive && ev.button === 0) {
                        ev.preventDefault();
                      }
                    }}
                    onPointerDown={(ev) => {
                      if (pickPointActive && ev.button === 0) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        onPickPoint?.({
                          kind: "mtdElement",
                          elementKind: "circle",
                          elementId: circle.id,
                          figureId: figure.id,
                        });
                        return;
                      }
                      if (figure.locked || ev.button !== 0) return;
                      ev.stopPropagation();
                      viewportRef.current?.focus();
                      const additive = ev.shiftKey || ev.metaKey || ev.ctrlKey;
                      const key = makeOverlayKey("circle", circle.id);
                      if (additive || !selectedKeys.has(key)) {
                        selectOverlay("circle", circle.id, additive);
                      }
                      if (!additive) {
                        startGroupMoveDrag(ev, "circle", circle.id);
                      }
                    }}
                    onContextMenu={(ev) =>
                      openOverlayContextMenu(ev, { kind: "circle", id: circle.id })
                    }
                  />
                )}
              </g>
            );
          })}

          {/* Ellipses */}
          {ellipses.map((el) => {
            const c = normalizedToViewport(el.cx, el.cy);
            const rxPx = el.rx * contentSize.width * effectiveScale;
            const ryPx = el.ry * contentSize.height * effectiveScale;
            const isSel = selectedKeys.has(makeOverlayKey("ellipse", el.id));
            const isHi =
              highlightedOverlay?.kind === "ellipse" &&
              highlightedOverlay.id === el.id;
            const isDimmed = hasAnyHighlight && !isHi;
            return (
              <g
                key={el.id}
                className={`transition-opacity duration-200 ${
                  isDimmed ? "opacity-35" : ""
                }`}
              >
                {isHi && (
                  <ellipse
                    cx={c.x}
                    cy={c.y}
                    rx={Math.max(1, rxPx)}
                    ry={Math.max(1, ryPx)}
                    transform={`rotate(${el.rotationDeg} ${c.x} ${c.y})`}
                    fill="none"
                    stroke="#fbbf24"
                    strokeWidth={4.5}
                    strokeOpacity={0.28}
                  />
                )}
                <ellipse
                  cx={c.x}
                  cy={c.y}
                  rx={Math.max(1, rxPx)}
                  ry={Math.max(1, ryPx)}
                  transform={`rotate(${el.rotationDeg} ${c.x} ${c.y})`}
                  fill="none"
                  stroke={isSel ? "#3b82f6" : "#fbbf24"}
                  strokeWidth={isSel || isHi ? 2.2 : 1.6}
                  strokeDasharray="5 3"
                />
                <circle cx={c.x} cy={c.y} r={2.5} fill="#fbbf24" />
                {(pickPointActive || !figure.locked) && (
                  <ellipse
                    cx={c.x}
                    cy={c.y}
                    rx={Math.max(1, rxPx)}
                    ry={Math.max(1, ryPx)}
                    transform={`rotate(${el.rotationDeg} ${c.x} ${c.y})`}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={10}
                    className={
                      pickPointActive
                        ? "pointer-events-auto cursor-pointer"
                        : "pointer-events-auto cursor-move"
                    }
                    data-canvas-ui="true"
                    onMouseDown={(ev) => {
                      if (pickPointActive && ev.button === 0) {
                        ev.preventDefault();
                      }
                    }}
                    onPointerDown={(ev) => {
                      if (pickPointActive && ev.button === 0) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        onPickPoint?.({
                          kind: "mtdElement",
                          elementKind: "ellipse",
                          elementId: el.id,
                          figureId: figure.id,
                        });
                        return;
                      }
                      if (figure.locked || ev.button !== 0) return;
                      ev.stopPropagation();
                      viewportRef.current?.focus();
                      const additive = ev.shiftKey || ev.metaKey || ev.ctrlKey;
                      const key = makeOverlayKey("ellipse", el.id);
                      if (additive || !selectedKeys.has(key)) {
                        selectOverlay("ellipse", el.id, additive);
                      }
                      if (!additive) {
                        startGroupMoveDrag(ev, "ellipse", el.id);
                      }
                    }}
                    onContextMenu={(ev) =>
                      openOverlayContextMenu(ev, { kind: "ellipse", id: el.id })
                    }
                  />
                )}
              </g>
            );
          })}

          {/* Auxiliary Lines */}
          {figure.lines.map((line) => {
            const p1 = normalizedToViewport(line.x1, line.y1);
            const p2 = normalizedToViewport(line.x2, line.y2);
            const isSel = selectedKeys.has(makeOverlayKey("line", line.id));
            const isHi =
              highlightedOverlay?.kind === "line" &&
              highlightedOverlay.id === line.id;
            const isMidline =
              line.constructionKind === "midline_lines" ||
              line.constructionKind === "midline_points";
            const isDimmed = hasAnyHighlight && !isHi;
            const strokeColor = isSel
              ? "#3b82f6"
              : isMidline
                ? "#22d3ee"
                : "#38bdf8";
            return (
              <g
                key={line.id}
                className={`transition-opacity duration-200 ${
                  isDimmed ? "opacity-35" : ""
                }`}
              >
                {isHi && (
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={strokeColor}
                    strokeWidth={5}
                    strokeOpacity={0.28}
                  />
                )}
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={strokeColor}
                  strokeWidth={isSel || isHi ? 2.2 : 1.6}
                  strokeDasharray={isMidline ? "8 3 2 3" : "6 3"}
                />
                {(pickPointActive || !figure.locked) && (
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="transparent"
                    strokeWidth={10}
                    className={
                      pickPointActive
                        ? "pointer-events-auto cursor-pointer"
                        : "pointer-events-auto cursor-move"
                    }
                    data-canvas-ui="true"
                    onMouseDown={(ev) => {
                      if (pickPointActive && ev.button === 0) {
                        ev.preventDefault();
                      }
                    }}
                    onPointerDown={(ev) => {
                      if (pickPointActive && ev.button === 0) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        onPickPoint?.({
                          kind: "mtdElement",
                          elementKind: "line",
                          elementId: line.id,
                          figureId: figure.id,
                        });
                        return;
                      }
                      if (figure.locked || ev.button !== 0) return;
                      ev.stopPropagation();
                      viewportRef.current?.focus();
                      if (tool === "midline") {
                        if (draftMidlineLineIds.length === 0) {
                          setDraftMidlineLineIds([line.id]);
                        } else if (draftMidlineLineIds[0] !== line.id) {
                          constructMidlineFromSelectedLines([
                            draftMidlineLineIds[0],
                            line.id,
                          ]);
                          clearDrafts();
                        }
                        return;
                      }
                      const additive = ev.shiftKey || ev.metaKey || ev.ctrlKey;
                      const key = makeOverlayKey("line", line.id);
                      if (additive || !selectedKeys.has(key)) {
                        selectOverlay("line", line.id, additive);
                      }
                      if (!additive) {
                        startGroupMoveDrag(ev, "line", line.id);
                      }
                    }}
                    onContextMenu={(ev) =>
                      openOverlayContextMenu(ev, { kind: "line", id: line.id })
                    }
                  />
                )}
                {!figure.locked &&
                  (isMidline ||
                    (!line.sourcePointIds?.length &&
                      !line.sourceLineIds?.length)) && (
                    <>
                      <circle
                        cx={p1.x}
                        cy={p1.y}
                        r={4.5}
                        fill={isSel ? "#3b82f6" : "#0a0a0a"}
                        stroke={strokeColor}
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
                        stroke={strokeColor}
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

          {/* Live CAD Draft Previews */}
          {previewLine && (
            <line
              x1={normalizedToViewport(previewLine.x1, previewLine.y1).x}
              y1={normalizedToViewport(previewLine.x1, previewLine.y1).y}
              x2={normalizedToViewport(previewLine.x2, previewLine.y2).x}
              y2={normalizedToViewport(previewLine.x2, previewLine.y2).y}
              stroke="#38bdf8"
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
          )}
          {previewCircle && (
            <ellipse
              cx={normalizedToViewport(previewCircle.cx, previewCircle.cy).x}
              cy={normalizedToViewport(previewCircle.cx, previewCircle.cy).y}
              rx={Math.max(
                1,
                previewCircle.rx * contentSize.width * effectiveScale,
              )}
              ry={Math.max(
                1,
                previewCircle.ry * contentSize.height * effectiveScale,
              )}
              fill="none"
              stroke="#34d399"
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
          )}
          {previewEllipse && (
            <ellipse
              cx={normalizedToViewport(previewEllipse.cx, previewEllipse.cy).x}
              cy={normalizedToViewport(previewEllipse.cx, previewEllipse.cy).y}
              rx={Math.max(
                1,
                previewEllipse.rx * contentSize.width * effectiveScale,
              )}
              ry={Math.max(
                1,
                previewEllipse.ry * contentSize.height * effectiveScale,
              )}
              transform={`rotate(${previewEllipse.rotationDeg} ${normalizedToViewport(previewEllipse.cx, previewEllipse.cy).x} ${normalizedToViewport(previewEllipse.cx, previewEllipse.cy).y})`}
              fill="none"
              stroke="#fbbf24"
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
          )}
          {previewPlane && previewPlane.length >= 3 && (
            <polygon
              points={previewPlane
                .map((v) => {
                  const p = normalizedToViewport(v.x, v.y);
                  return `${p.x},${p.y}`;
                })
                .join(" ")}
              fill="rgba(45, 212, 191, 0.18)"
              stroke="#2dd4bf"
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
          )}
          {draftPicks.map((pk, idx) => {
            const p = normalizedToViewport(pk.x, pk.y);
            return (
              <circle
                key={`draft-${idx}`}
                cx={p.x}
                cy={p.y}
                r={3.5}
                fill="#3b82f6"
                stroke="#ffffff"
                strokeWidth={1}
              />
            );
          })}

          {/* Displaced Label Leader Lines */}
          {overlayLabelLayout.leaders.map((leader) => (
            <line
              key={`leader-${leader.key}`}
              x1={leader.x1}
              y1={leader.y1}
              x2={leader.x2}
              y2={leader.y2}
              stroke={leader.stroke}
              strokeWidth={1}
              strokeDasharray="2 2"
              strokeOpacity={leader.isDimmed ? 0.2 : 0.55}
            />
          ))}

          {/* Points */}
          {figure.points.map((pt) => {
            const pos = normalizedToViewport(pt.x, pt.y);
            const isSel = selectedKeys.has(makeOverlayKey("point", pt.id));
            const isRef = isMetrologyPointReference(pt);
            const isHi =
              (highlightedOverlay?.kind === "point" &&
                (highlightedOverlay.id === pt.id ||
                  (pt.refPointId !== undefined &&
                    highlightedOverlay.id === pt.refPointId))) ||
              (pt.refDrawingPointId !== undefined &&
                highlightedDrawingPointIds.includes(pt.refDrawingPointId));
            const isDimmed = hasAnyHighlight && !isHi;
            return (
              <g
                key={pt.id}
                className={`transition-opacity duration-200 ${
                  isDimmed ? "opacity-35" : ""
                }`}
              >
                {isHi && (
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={8}
                    fill="rgba(168, 85, 247, 0.22)"
                    stroke="#c084fc"
                    strokeWidth={1.5}
                  />
                )}
                {isRef && (
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={isSel ? 8.5 : 7}
                    fill="none"
                    stroke="#c084fc"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                    opacity={0.85}
                  />
                )}
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={isSel ? 6 : isHi ? 4.5 : 4.5}
                  fill={isSel ? "#3b82f6" : "#c084fc"}
                  stroke="#0a0a0a"
                  strokeWidth={1.5}
                  className={
                    pickPointActive
                      ? "pointer-events-auto cursor-pointer"
                      : figure.locked
                        ? "pointer-events-none"
                        : "pointer-events-auto cursor-move"
                  }
                  data-canvas-ui="true"
                  onMouseDown={(ev) => {
                    if (pickPointActive && ev.button === 0) {
                      ev.preventDefault();
                    }
                  }}
                  onPointerDown={(ev) => {
                    if (pickPointActive && ev.button === 0) {
                      ev.preventDefault();
                      ev.stopPropagation();
                      onPickPoint?.({
                        kind: "mtdPoint",
                        pointId: pt.id,
                        figureId: figure.id,
                        refPointId: pt.refPointId,
                        refDrawingPointId: pt.refDrawingPointId,
                      });
                      return;
                    }
                    if (figure.locked || ev.button !== 0) return;
                    if (
                      tool === "line" ||
                      tool === "circle" ||
                      tool === "ellipse" ||
                      tool === "plane" ||
                      tool === "midline"
                    ) {
                      return; // Let viewport handle snapping to this point
                    }
                    ev.stopPropagation();
                    viewportRef.current?.focus();
                    const additive = ev.shiftKey || ev.metaKey || ev.ctrlKey;
                    const key = makeOverlayKey("point", pt.id);
                    if (additive) {
                      selectOverlay("point", pt.id, true);
                      return;
                    }
                    if (selectedKeys.has(key) && selectedKeys.size > 1) {
                      startGroupMoveDrag(ev, "point", pt.id);
                      return;
                    }
                    selectOverlay("point", pt.id, false);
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
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    if (pickPointActive) {
                      ev.preventDefault();
                      return;
                    }
                    if (!figure.locked) {
                      openPointEditModal(pt);
                    }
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

      {/* Group Transform Bounding Box (Move & Scale) */}
      {contentSize &&
        groupTransformBounds &&
        tool === "transform" &&
        !figure.locked &&
        (() => {
          const tl = normalizedToViewport(
            groupTransformBounds.x,
            groupTransformBounds.y,
          );
          const br = normalizedToViewport(
            groupTransformBounds.x + groupTransformBounds.width,
            groupTransformBounds.y + groupTransformBounds.height,
          );
          const rawW = Math.max(0, br.x - tl.x);
          const rawH = Math.max(0, br.y - tl.y);
          const boxW = Math.max(20, rawW);
          const boxH = Math.max(20, rawH);
          const boxLeft = rawW < 20 ? tl.x - (boxW - rawW) / 2 : tl.x;
          const boxTop = rawH < 20 ? tl.y - (boxH - rawH) / 2 : tl.y;
          return (
            <div
              data-canvas-ui="true"
              data-mtd-group-transform-box="true"
              style={{
                left: boxLeft,
                top: boxTop,
                width: boxW,
                height: boxH,
              }}
              onPointerDown={(e) => startBoxGroupTransform(e, "move")}
              onPointerMove={handleBoxGroupTransformMove}
              onPointerUp={handleBoxGroupTransformUp}
              onPointerCancel={handleBoxGroupTransformUp}
              className="pointer-events-auto absolute z-20 cursor-move rounded-[2px] border-[1.5px] border-dashed border-blue-400 bg-blue-500/5"
            >
              {(
                [
                  {
                    handle: "nw" as ScaleHandle,
                    posClass: "-left-1.5 -top-1.5 cursor-nwse-resize",
                  },
                  {
                    handle: "ne" as ScaleHandle,
                    posClass: "-right-1.5 -top-1.5 cursor-nesw-resize",
                  },
                  {
                    handle: "sw" as ScaleHandle,
                    posClass: "-bottom-1.5 -left-1.5 cursor-nesw-resize",
                  },
                  {
                    handle: "se" as ScaleHandle,
                    posClass: "-bottom-1.5 -right-1.5 cursor-nwse-resize",
                  },
                ] as const
              ).map(({ handle, posClass }) => (
                <div
                  key={handle}
                  data-canvas-ui="true"
                  data-mtd-scale-handle={handle}
                  onPointerDown={(e) =>
                    startBoxGroupTransform(e, "scale", handle)
                  }
                  onPointerMove={handleBoxGroupTransformMove}
                  onPointerUp={handleBoxGroupTransformUp}
                  onPointerCancel={handleBoxGroupTransformUp}
                  className={`absolute h-3 w-3 rounded-[2px] border border-white bg-blue-500 shadow-sm hover:scale-110 ${posClass}`}
                />
              ))}
            </div>
          );
        })()}

      {/* Pill Labels: Circles */}
      {contentSize &&
        circles.map((circle) => {
          const pos = normalizedToViewport(circle.cx, circle.cy);
          const placed = overlayLabelLayout.placements[`circle:${circle.id}`];
          const labelLeft = placed ? placed.x : pos.x + 6;
          const labelTop = placed ? placed.y : pos.y + 6;
          const isSel = selectedKeys.has(makeOverlayKey("circle", circle.id));
          const isHi =
            highlightedOverlay?.kind === "circle" &&
            highlightedOverlay.id === circle.id;
          const isDimmed = hasAnyHighlight && !isHi;
          const isEditing =
            editingLabel?.kind === "circle" && editingLabel.id === circle.id;
          return (
            <div
              key={`lbl-${circle.id}`}
              data-canvas-ui="true"
              style={{ left: labelLeft, top: labelTop }}
              className={`pointer-events-auto absolute transition-opacity duration-200 ${
                isHi ? "z-30" : "z-20"
              } ${isDimmed ? "opacity-35" : ""}`}
            >
              {isEditing ? (
                <input
                  autoFocus
                  value={editingLabel.value}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    setEditingLabel({ ...editingLabel, value: e.target.value })
                  }
                  onBlur={handleCommitLabelEdit}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter") handleCommitLabelEdit();
                    if (e.key === "Escape") setEditingLabel(null);
                  }}
                  className="w-16 rounded border border-emerald-400 bg-surface-chrome px-1 py-0.5 font-mono text-[10px] text-ink-primary outline-none"
                />
              ) : (
                <button
                  type="button"
                  title={
                    pickPointActive
                      ? t("metrology.clickPointToInsert", {
                          token: `@${circle.name}`,
                        })
                      : undefined
                  }
                  onMouseDown={(ev) => {
                    if (pickPointActive && ev.button === 0) {
                      ev.preventDefault();
                    }
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 0) e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      onPickPoint?.({
                        kind: "mtdElement",
                        elementKind: "circle",
                        elementId: circle.id,
                        figureId: figure.id,
                      });
                      return;
                    }
                    if (!figure.locked) {
                      viewportRef.current?.focus();
                      selectOverlay(
                        "circle",
                        circle.id,
                        e.shiftKey || e.metaKey || e.ctrlKey,
                      );
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      return;
                    }
                    if (!figure.locked) {
                      setEditingLabel({
                        kind: "circle",
                        id: circle.id,
                        value: circle.name,
                      });
                    }
                  }}
                  onContextMenu={(e) =>
                    openOverlayContextMenu(e, { kind: "circle", id: circle.id })
                  }
                  className={`rounded border px-1 py-0.2 font-mono text-[10px] leading-tight shadow-sm transition-colors ${
                    pickPointActive ? "cursor-pointer" : ""
                  } ${
                    isHi
                      ? "border-emerald-400 bg-emerald-600 text-white"
                      : isSel
                        ? "border-blue-400 bg-blue-950/90 text-blue-200"
                        : "border-emerald-500/50 bg-surface-chrome/90 text-emerald-300"
                  }`}
                >
                  {circle.name}
                </button>
              )}
            </div>
          );
        })}

      {/* Pill Labels: Ellipses */}
      {contentSize &&
        ellipses.map((el) => {
          const pos = normalizedToViewport(el.cx, el.cy);
          const placed = overlayLabelLayout.placements[`ellipse:${el.id}`];
          const labelLeft = placed ? placed.x : pos.x + 6;
          const labelTop = placed ? placed.y : pos.y + 6;
          const isSel = selectedKeys.has(makeOverlayKey("ellipse", el.id));
          const isHi =
            highlightedOverlay?.kind === "ellipse" &&
            highlightedOverlay.id === el.id;
          const isDimmed = hasAnyHighlight && !isHi;
          const isEditing =
            editingLabel?.kind === "ellipse" && editingLabel.id === el.id;
          return (
            <div
              key={`lbl-${el.id}`}
              data-canvas-ui="true"
              style={{ left: labelLeft, top: labelTop }}
              className={`pointer-events-auto absolute transition-opacity duration-200 ${
                isHi ? "z-30" : "z-20"
              } ${isDimmed ? "opacity-35" : ""}`}
            >
              {isEditing ? (
                <input
                  autoFocus
                  value={editingLabel.value}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    setEditingLabel({ ...editingLabel, value: e.target.value })
                  }
                  onBlur={handleCommitLabelEdit}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter") handleCommitLabelEdit();
                    if (e.key === "Escape") setEditingLabel(null);
                  }}
                  className="w-16 rounded border border-amber-400 bg-surface-chrome px-1 py-0.5 font-mono text-[10px] text-ink-primary outline-none"
                />
              ) : (
                <button
                  type="button"
                  title={
                    pickPointActive
                      ? t("metrology.clickPointToInsert", {
                          token: `@${el.name}`,
                        })
                      : undefined
                  }
                  onMouseDown={(ev) => {
                    if (pickPointActive && ev.button === 0) {
                      ev.preventDefault();
                    }
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 0) e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      onPickPoint?.({
                        kind: "mtdElement",
                        elementKind: "ellipse",
                        elementId: el.id,
                        figureId: figure.id,
                      });
                      return;
                    }
                    if (!figure.locked) {
                      viewportRef.current?.focus();
                      selectOverlay(
                        "ellipse",
                        el.id,
                        e.shiftKey || e.metaKey || e.ctrlKey,
                      );
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      return;
                    }
                    if (!figure.locked) {
                      setEditingLabel({
                        kind: "ellipse",
                        id: el.id,
                        value: el.name,
                      });
                    }
                  }}
                  onContextMenu={(e) =>
                    openOverlayContextMenu(e, { kind: "ellipse", id: el.id })
                  }
                  className={`rounded border px-1 py-0.2 font-mono text-[10px] leading-tight shadow-sm transition-colors ${
                    pickPointActive ? "cursor-pointer" : ""
                  } ${
                    isHi
                      ? "border-amber-400 bg-amber-600 text-white"
                      : isSel
                        ? "border-blue-400 bg-blue-950/90 text-blue-200"
                        : "border-amber-500/50 bg-surface-chrome/90 text-amber-300"
                  }`}
                >
                  {el.name}
                </button>
              )}
            </div>
          );
        })}

      {/* Pill Labels: Lines */}
      {contentSize &&
        figure.lines.map((line) => {
          const p1 = normalizedToViewport(line.x1, line.y1);
          const p2 = normalizedToViewport(line.x2, line.y2);
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2;
          const placed = overlayLabelLayout.placements[`line:${line.id}`];
          const isSel = selectedKeys.has(makeOverlayKey("line", line.id));
          const isHi =
            highlightedOverlay?.kind === "line" &&
            highlightedOverlay.id === line.id;
          const isDimmed = hasAnyHighlight && !isHi;
          const isEditing =
            editingLabel?.kind === "line" && editingLabel.id === line.id;

          return (
            <div
              key={`lbl-${line.id}`}
              data-canvas-ui="true"
              style={
                placed
                  ? { left: placed.x, top: placed.y }
                  : { left: mx, top: my - 12, transform: "translate(-50%, -50%)" }
              }
              className={`pointer-events-auto absolute transition-opacity duration-200 ${
                isHi ? "z-30" : "z-20"
              } ${isDimmed ? "opacity-35" : ""}`}
            >
              {isEditing ? (
                <input
                  autoFocus
                  value={editingLabel.value}
                  onPointerDown={(e) => e.stopPropagation()}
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
                  title={
                    pickPointActive
                      ? t("metrology.clickPointToInsert", {
                          token: `@${line.name}`,
                        })
                      : undefined
                  }
                  onMouseDown={(ev) => {
                    if (pickPointActive && ev.button === 0) {
                      ev.preventDefault();
                    }
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 0) e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      onPickPoint?.({
                        kind: "mtdElement",
                        elementKind: "line",
                        elementId: line.id,
                        figureId: figure.id,
                      });
                      return;
                    }
                    if (!figure.locked) {
                      viewportRef.current?.focus();
                      selectOverlay(
                        "line",
                        line.id,
                        e.shiftKey || e.metaKey || e.ctrlKey,
                      );
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      return;
                    }
                    if (!figure.locked) {
                      setEditingLabel({
                        kind: "line",
                        id: line.id,
                        value: line.name,
                      });
                    }
                  }}
                  onContextMenu={(e) =>
                    openOverlayContextMenu(e, { kind: "line", id: line.id })
                  }
                  className={`rounded border px-1 py-0.2 font-mono text-[10px] leading-tight shadow-sm transition-colors ${
                    pickPointActive ? "cursor-pointer" : ""
                  } ${
                    isHi
                      ? "border-sky-400 bg-sky-600 text-white"
                      : isSel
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

      {/* Pill Labels: Planes */}
      {contentSize &&
        planes.map((plane) => {
          const centroid = getPlaneCentroid(plane.vertices);
          const pos = normalizedToViewport(centroid.x, centroid.y);
          const placed = overlayLabelLayout.placements[`plane:${plane.id}`];
          const isSel = selectedKeys.has(makeOverlayKey("plane", plane.id));
          const isHi =
            highlightedOverlay?.kind === "plane" &&
            highlightedOverlay.id === plane.id;
          const isDimmed = hasAnyHighlight && !isHi;
          const isEditing =
            editingLabel?.kind === "plane" && editingLabel.id === plane.id;

          return (
            <div
              key={`lbl-${plane.id}`}
              data-canvas-ui="true"
              style={
                placed
                  ? { left: placed.x, top: placed.y }
                  : { left: pos.x, top: pos.y, transform: "translate(-50%, -50%)" }
              }
              className={`pointer-events-auto absolute transition-opacity duration-200 ${
                isHi ? "z-30" : "z-20"
              } ${isDimmed ? "opacity-35" : ""}`}
            >
              {isEditing ? (
                <input
                  autoFocus
                  value={editingLabel.value}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    setEditingLabel({ ...editingLabel, value: e.target.value })
                  }
                  onBlur={handleCommitLabelEdit}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter") handleCommitLabelEdit();
                    if (e.key === "Escape") setEditingLabel(null);
                  }}
                  className="w-16 rounded border border-teal-400 bg-surface-chrome px-1 py-0.5 font-mono text-[10px] text-ink-primary outline-none"
                />
              ) : (
                <button
                  type="button"
                  title={
                    pickPointActive
                      ? t("metrology.clickPointToInsert", {
                          token: `@${plane.name}`,
                        })
                      : undefined
                  }
                  onMouseDown={(ev) => {
                    if (pickPointActive && ev.button === 0) {
                      ev.preventDefault();
                    }
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 0) e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      onPickPoint?.({
                        kind: "mtdElement",
                        elementKind: "plane",
                        elementId: plane.id,
                        figureId: figure.id,
                      });
                      return;
                    }
                    if (!figure.locked) {
                      viewportRef.current?.focus();
                      selectOverlay(
                        "plane",
                        plane.id,
                        e.shiftKey || e.metaKey || e.ctrlKey,
                      );
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      return;
                    }
                    if (!figure.locked) {
                      setEditingLabel({
                        kind: "plane",
                        id: plane.id,
                        value: plane.name,
                      });
                    }
                  }}
                  onContextMenu={(e) =>
                    openOverlayContextMenu(e, { kind: "plane", id: plane.id })
                  }
                  className={`rounded border px-1 py-0.2 font-mono text-[10px] leading-tight shadow-sm transition-colors ${
                    pickPointActive ? "cursor-pointer" : ""
                  } ${
                    isHi
                      ? "border-teal-400 bg-teal-600 text-white"
                      : isSel
                        ? "border-blue-400 bg-blue-950/90 text-blue-200"
                        : "border-teal-500/50 bg-surface-chrome/90 text-teal-300"
                  }`}
                >
                  {plane.name}
                </button>
              )}
            </div>
          );
        })}

      {/* Pill Labels: Points */}
      {contentSize &&
        figure.points.map((pt) => {
          const pos = normalizedToViewport(pt.x, pt.y);
          const placed = overlayLabelLayout.placements[`point:${pt.id}`];
          const labelLeft = placed ? placed.x : pos.x + 8;
          const labelTop = placed ? placed.y : pos.y - 8;
          const isSel = selectedKeys.has(makeOverlayKey("point", pt.id));
          const isRef = isMetrologyPointReference(pt);
          const displayName = resolveMetrologyPointDisplayName(
            pt,
            allDimensionPoints,
            allDrawingPoints,
          );
          const hasExtraMeta = Boolean(
            pt.coordX || pt.coordY || pt.coordZ || pt.notes,
          );
          const metaParts: string[] = [];
          if (pt.coordX || pt.coordY || pt.coordZ) {
            metaParts.push(
              `(${pt.coordX || "-"}, ${pt.coordY || "-"}, ${pt.coordZ || "-"})`,
            );
          }
          if (pt.notes) metaParts.push(pt.notes);
          const metaTooltip = metaParts.join(" · ");
          const isHi =
            (highlightedOverlay?.kind === "point" &&
              (highlightedOverlay.id === pt.id ||
                (pt.refPointId !== undefined &&
                  highlightedOverlay.id === pt.refPointId))) ||
            (pt.refDrawingPointId !== undefined &&
              highlightedDrawingPointIds.includes(pt.refDrawingPointId));
          const isDimmed = hasAnyHighlight && !isHi;
          const isEditing =
            editingLabel?.kind === "point" && editingLabel.id === pt.id;

          return (
            <div
              key={`lbl-${pt.id}`}
              data-canvas-ui="true"
              style={{ left: labelLeft, top: labelTop }}
              className={`pointer-events-auto absolute transition-opacity duration-200 ${
                isHi ? "z-30" : "z-20"
              } ${isDimmed ? "opacity-35" : ""}`}
            >
              {isEditing ? (
                <input
                  ref={editingInputRef}
                  autoFocus
                  value={editingLabel.value}
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    setEditingLabel({ ...editingLabel, value: e.target.value })
                  }
                  onBlur={handleCommitLabelEdit}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.nativeEvent.isComposing) return;
                    if (isPointRefQueryActive && activePointRefMatches.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setRefMenuIndex(
                          (idx) => (idx + 1) % activePointRefMatches.length,
                        );
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setRefMenuIndex(
                          (idx) =>
                            (idx - 1 + activePointRefMatches.length) %
                            activePointRefMatches.length,
                        );
                        return;
                      }
                      if (e.key === "Tab" || e.key === "Enter") {
                        e.preventDefault();
                        const chosen =
                          activePointRefMatches[refMenuIndex] ??
                          activePointRefMatches[0];
                        if (chosen) {
                          commitPointRename(chosen.token);
                        } else {
                          handleCommitLabelEdit();
                        }
                        return;
                      }
                    }
                    if (e.key === "Enter") handleCommitLabelEdit();
                    if (e.key === "Escape") setEditingLabel(null);
                  }}
                  className="w-24 rounded border border-purple-400 bg-surface-chrome px-1 py-0.5 font-mono text-[10px] text-ink-primary outline-none"
                />
              ) : (
                <button
                  type="button"
                  title={
                    pickPointActive
                      ? t("metrology.clickPointToInsert", {
                          token: `@${displayName}`,
                        })
                      : metaTooltip || undefined
                  }
                  onMouseDown={(ev) => {
                    if (pickPointActive && ev.button === 0) {
                      ev.preventDefault();
                    }
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 0) e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      onPickPoint?.({
                        kind: "mtdPoint",
                        pointId: pt.id,
                        figureId: figure.id,
                        refPointId: pt.refPointId,
                        refDrawingPointId: pt.refDrawingPointId,
                      });
                      return;
                    }
                    if (!figure.locked) {
                      viewportRef.current?.focus();
                      selectOverlay(
                        "point",
                        pt.id,
                        e.shiftKey || e.metaKey || e.ctrlKey,
                      );
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (pickPointActive) {
                      e.preventDefault();
                      return;
                    }
                    if (!figure.locked) {
                      openPointEditModal(pt);
                    }
                  }}
                  onContextMenu={(e) =>
                    openOverlayContextMenu(e, { kind: "point", id: pt.id })
                  }
                  className={`inline-flex items-center gap-1 rounded border px-1 py-0.2 font-mono text-[10px] leading-tight shadow-sm transition-colors ${
                    pickPointActive ? "cursor-pointer" : ""
                  } ${
                    isRef ? "border-dashed" : ""
                  } ${
                    isHi
                      ? "border-purple-400 bg-purple-600 text-white"
                      : isSel
                        ? "border-blue-400 bg-blue-950/90 text-blue-200"
                        : "border-purple-500/50 bg-surface-chrome/90 text-purple-300"
                  }`}
                >
                  <span>{displayName}</span>
                  {hasExtraMeta && (
                    <span className="h-1 w-1 rounded-full bg-amber-400" />
                  )}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Needs Review Banner */}
      {figure.needsReview && (
        <div
          data-canvas-ui="true"
          className="absolute top-2 left-2 z-30 flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-950/90 px-2 py-1 text-[11px] text-amber-200"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
          <span>{t("metrology.rebindNeedsReview")}</span>
          {!readOnly && (
            <button
              type="button"
              onClick={() => onChangeFigure(dismissMetrologyFigureReview(figure))}
              title={t("metrology.dismissReviewReminder")}
              aria-label={t("metrology.dismissReviewReminder")}
              className="ml-0.5 flex h-4 w-4 items-center justify-center rounded text-amber-300 transition-colors hover:bg-amber-500/25 hover:text-amber-100"
            >
              <Check className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {/* Multi-Point CAD Draft Mode Banner */}
      {!figure.locked &&
        (draftPicks.length > 0 || draftMidlineLineIds.length > 0) && (
          <div
            data-canvas-ui="true"
            className="absolute top-2 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-md border border-blue-500/40 bg-surface-chrome/95 px-2.5 py-1 text-[11px] text-ink-secondary shadow-lg"
          >
            <span className="font-mono text-blue-300">
              {tool === "midline"
                ? draftMidlineLineIds.length > 0
                  ? t("metrology.cadDraftMidlineSecondLine")
                  : `${draftPicks.length}/2`
                : `${draftPicks.length} ${t("metrology.cadDraftPoints")}`}
            </span>
            {canFinishDraft && (
              <Button variant="primary" size="xs" onClick={finishCurrentDraft}>
                <Check className="h-3 w-3" />
                {t("metrology.cadFinish")}
                <span className="font-mono text-[9px] opacity-70">↵</span>
              </Button>
            )}
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={t("common.cancel")}
              onClick={clearDrafts}
            >
              <X className="h-3 w-3" />
            </IconButton>
          </div>
        )}

      {/* Selection-Driven CAD Construct Pill */}
      {!figure.locked &&
        draftPicks.length === 0 &&
        (selectedPointIds.length >= 2 || selectedLineIds.length === 2) && (
          <div
            data-canvas-ui="true"
            className="absolute top-2 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-md border border-border-control bg-surface-chrome/95 px-2 py-1 text-[11px] shadow-lg"
          >
            {selectedPointIds.length >= 2 && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => constructFromSelectedPoints("fit_line")}
              >
                <Slash className="h-3 w-3 text-sky-300" />
                {t("metrology.cadFitLine")}
              </Button>
            )}
            {selectedPointIds.length === 2 && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => constructFromSelectedPoints("midline_points")}
              >
                <Split className="h-3 w-3 text-cyan-300" />
                {t("metrology.cadMidline")}
              </Button>
            )}
            {selectedPointIds.length >= 3 && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => constructFromSelectedPoints("circle")}
              >
                <Circle className="h-3 w-3 text-emerald-300" />
                {t("metrology.cadFitCircle")}
              </Button>
            )}
            {selectedPointIds.length >= 3 && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => constructFromSelectedPoints("plane")}
              >
                <Pentagon className="h-3 w-3 text-teal-300" />
                {t("metrology.cadCreatePlane")}
              </Button>
            )}
            {selectedPointIds.length >= 4 && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => constructFromSelectedPoints("ellipse")}
              >
                <Orbit className="h-3 w-3 text-amber-300" />
                {t("metrology.cadFitEllipse")}
              </Button>
            )}
            {selectedLineIds.length === 2 && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => constructMidlineFromSelectedLines()}
              >
                <Split className="h-3 w-3 text-cyan-300" />
                {t("metrology.cadMidline")}
              </Button>
            )}
          </div>
        )}

      {/* Unlocked Editing Toolbar with Visible Shortcut Hints */}
      {!figure.locked ? (
        <div
          data-canvas-ui="true"
          className="absolute right-2 bottom-2 left-2 z-30 flex flex-wrap items-center justify-between gap-1 rounded-md border border-border-subtle bg-surface-chrome/90 px-2 py-1 backdrop-blur-sm"
        >
          <div className="flex flex-wrap items-center gap-0.5">
            {(
              [
                {
                  id: "pan" as CanvasTool,
                  icon: Hand,
                  label: t("metrology.toolPan"),
                  key: "C",
                  activeClass: "bg-surface-raised text-ink-primary",
                },
                {
                  id: "select" as CanvasTool,
                  icon: MousePointer2,
                  label: t("metrology.toolSelect"),
                  key: "V",
                  activeClass: "bg-surface-raised text-ink-primary",
                },
                {
                  id: "transform" as CanvasTool,
                  icon: Scaling,
                  label: t("metrology.toolTransform"),
                  key: "T",
                  activeClass: "bg-blue-950/70 text-blue-300",
                },
                {
                  id: "point" as CanvasTool,
                  icon: Crosshair,
                  label: t("metrology.toolPoint"),
                  key: "P",
                  activeClass: "bg-purple-950/70 text-purple-300",
                },
                {
                  id: "line" as CanvasTool,
                  icon: Slash,
                  label: t("metrology.toolLine"),
                  key: "L",
                  activeClass: "bg-sky-950/70 text-sky-300",
                },
                {
                  id: "circle" as CanvasTool,
                  icon: Circle,
                  label: t("metrology.toolCircle"),
                  key: "O",
                  activeClass: "bg-emerald-950/70 text-emerald-300",
                },
                {
                  id: "ellipse" as CanvasTool,
                  icon: Orbit,
                  label: t("metrology.toolEllipse"),
                  key: "G",
                  activeClass: "bg-amber-950/70 text-amber-300",
                },
                {
                  id: "plane" as CanvasTool,
                  icon: Pentagon,
                  label: t("metrology.toolPlane"),
                  key: "A",
                  activeClass: "bg-teal-950/70 text-teal-300",
                },
                {
                  id: "midline" as CanvasTool,
                  icon: Split,
                  label: t("metrology.toolMidline"),
                  key: "M",
                  activeClass: "bg-cyan-950/70 text-cyan-300",
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={item.label}
                  title={`${item.label} (${item.key})`}
                  onClick={() => {
                    setTool(item.id);
                    clearDrafts();
                  }}
                  className={`inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-xs transition-colors ${
                    active
                      ? item.activeClass
                      : "text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="font-mono text-[9px] text-ink-subtle">
                    {item.key}
                  </span>
                </button>
              );
            })}

            {selectedKeys.size > 0 && (
              <IconButton
                variant="danger"
                size="xs"
                aria-label={t("metrology.deleteSelectedOverlay")}
                title={`${t("metrology.deleteSelectedOverlay")} (Del)`}
                onClick={handleDeleteSelected}
                className="ml-0.5"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </IconButton>
            )}
          </div>

          <div className="flex items-center gap-0.5">
            {figure.sourceKind === "pdf" && focusTargets.length > 0 && (
              <>
                {activeFocusTarget && (
                  <span className="max-w-[110px] truncate rounded border border-blue-500/40 bg-blue-500/10 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">
                    {((focusIndex ?? 0) % focusTargets.length) + 1}/
                    {focusTargets.length}
                    {" · "}
                    {activeFocusTarget.label}
                  </span>
                )}
                <button
                  type="button"
                  aria-label={
                    focusTargets.length > 1
                      ? `${t("measurement.detailSidebar.cycleFocus")} (F)`
                      : `${t("metrology.focusDimension")} (F)`
                  }
                  title={
                    focusTargets.length > 1
                      ? `${t("measurement.detailSidebar.cycleFocus")} (F)`
                      : `${t("metrology.focusDimension")} (F)`
                  }
                  onClick={handleFocusDimension}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
                >
                  <Focus
                    className={`h-3.5 w-3.5 ${
                      focusIndex !== null ? "text-blue-400" : ""
                    }`}
                  />
                  <span className="font-mono text-[9px] text-ink-subtle">F</span>
                </button>
              </>
            )}
            <button
              type="button"
              aria-label={t("metrology.zoomOut")}
              title={`${t("metrology.zoomOut")} (Q)`}
              onClick={() =>
                applyZoomAtPoint(
                  resolvedView.zoomFactor / 1.2,
                  viewportSize.width / 2,
                  viewportSize.height / 2,
                )
              }
              className="inline-flex items-center gap-0.5 rounded px-1 py-1 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
            >
              <Minus className="h-3.5 w-3.5" />
              <span className="font-mono text-[9px] text-ink-subtle">Q</span>
            </button>
            <span className="min-w-9 text-center font-mono text-[10px] text-ink-muted">
              {Math.round(resolvedView.zoomFactor * 100)}%
            </span>
            <button
              type="button"
              aria-label={t("metrology.zoomIn")}
              title={`${t("metrology.zoomIn")} (E)`}
              onClick={() =>
                applyZoomAtPoint(
                  resolvedView.zoomFactor * 1.2,
                  viewportSize.width / 2,
                  viewportSize.height / 2,
                )
              }
              className="inline-flex items-center gap-0.5 rounded px-1 py-1 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="font-mono text-[9px] text-ink-subtle">E</span>
            </button>
            <button
              type="button"
              aria-label={t("metrology.resetView")}
              title={`${t("metrology.resetView")} (R)`}
              onClick={handleResetView}
              className="inline-flex items-center gap-0.5 rounded px-1 py-1 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="font-mono text-[9px] text-ink-subtle">R</span>
            </button>

            <Button
              variant="primary"
              size="xs"
              className="ml-1"
              onClick={handleLockFigure}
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
          className="w-48 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          {selectedPointIds.length >= 2 && (
            <button
              type="button"
              onClick={() => constructFromSelectedPoints("fit_line")}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              <Slash className="h-3.5 w-3.5 text-sky-300" />
              {t("metrology.cadFitLine")}
            </button>
          )}
          {selectedPointIds.length === 2 && (
            <button
              type="button"
              onClick={() => constructFromSelectedPoints("midline_points")}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              <Split className="h-3.5 w-3.5 text-cyan-300" />
              {t("metrology.cadMidline")}
            </button>
          )}
          {selectedPointIds.length >= 3 && (
            <button
              type="button"
              onClick={() => constructFromSelectedPoints("circle")}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              <Circle className="h-3.5 w-3.5 text-emerald-300" />
              {t("metrology.cadFitCircle")}
            </button>
          )}
          {selectedPointIds.length >= 3 && (
            <button
              type="button"
              onClick={() => constructFromSelectedPoints("plane")}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              <Pentagon className="h-3.5 w-3.5 text-teal-300" />
              {t("metrology.cadCreatePlane")}
            </button>
          )}
          {selectedPointIds.length >= 4 && (
            <button
              type="button"
              onClick={() => constructFromSelectedPoints("ellipse")}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              <Orbit className="h-3.5 w-3.5 text-amber-300" />
              {t("metrology.cadFitEllipse")}
            </button>
          )}
          {selectedLineIds.length === 2 && (
            <button
              type="button"
              onClick={() => constructMidlineFromSelectedLines()}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              <Split className="h-3.5 w-3.5 text-cyan-300" />
              {t("metrology.cadMidline")}
            </button>
          )}
          {(selectedPointIds.length >= 2 || selectedLineIds.length === 2) && (
            <div className="my-1 border-t border-border-subtle" />
          )}
          {selectedKeys.size === 1 &&
            (() => {
              const onlyKey = Array.from(selectedKeys)[0];
              const parsed = parseOverlayKey(onlyKey);
              if (!parsed) return null;
              const currentName =
                parsed.kind === "point"
                  ? (() => {
                      const pt = figure.points.find((p) => p.id === parsed.id);
                      return pt
                        ? resolveMetrologyPointDisplayName(
                            pt,
                            allDimensionPoints,
                            allDrawingPoints,
                          )
                        : undefined;
                    })()
                  : parsed.kind === "line"
                    ? figure.lines.find((l) => l.id === parsed.id)?.name
                    : parsed.kind === "circle"
                      ? circles.find((c) => c.id === parsed.id)?.name
                      : parsed.kind === "ellipse"
                        ? ellipses.find((el) => el.id === parsed.id)?.name
                        : planes.find((pl) => pl.id === parsed.id)?.name;
              if (!currentName) return null;
              return (
                <button
                  type="button"
                  onClick={() => {
                    if (parsed.kind === "point") {
                      const pt = figure.points.find((p) => p.id === parsed.id);
                      if (pt) openPointEditModal(pt);
                    } else {
                      setEditingLabel({
                        kind: parsed.kind,
                        id: parsed.id,
                        value: currentName,
                      });
                    }
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {parsed.kind === "point"
                    ? t("metrology.editPoint")
                    : t("metrology.rename")}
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

      {/* @Point Reference Autocomplete Menu */}
      {isPointRefQueryActive && refMenuAnchor && (
        <FloatingMenu
          x={refMenuAnchor.x}
          y={refMenuAnchor.y}
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => e.stopPropagation()}
          className="max-h-52 w-56 overflow-y-auto rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          {activePointRefMatches.length === 0 ? (
            <div className="px-2.5 py-1.5 text-[11px] text-ink-muted">
              {t("metrology.refPointNoMatch")}
            </div>
          ) : (
            activePointRefMatches.map((cand, idx) => {
              const active = idx === refMenuIndex;
              return (
                <button
                  key={`${cand.kind}:${cand.id}`}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commitPointRename(cand.token)}
                  onMouseEnter={() => setRefMenuIndex(idx)}
                  className={`flex w-full items-center justify-between gap-2 px-2.5 py-1 text-left text-xs transition-colors ${
                    active
                      ? "bg-purple-950/70 text-purple-200"
                      : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                  }`}
                >
                  <span className="truncate font-mono text-[11px] text-purple-300">
                    {cand.token}
                  </span>
                  {cand.subtitle && (
                    <span className="shrink-0 truncate font-mono text-[10px] text-ink-muted">
                      {cand.subtitle}
                    </span>
                  )}
                </button>
              );
            })
          )}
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

      {/* Point Properties Modal (Name + X/Y/Z + Notes) */}
      {editingPointModal && (
        <Modal
          open
          onClose={() => setEditingPointModal(null)}
          title={t("metrology.editPointModalTitle")}
          size="sm"
        >
          <div
            className="space-y-3"
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                handleSavePointModal();
              }
            }}
          >
            <div>
              <label className="mb-1 block text-[11px] font-medium text-ink-secondary">
                {t("metrology.pointNameLabel")}
              </label>
              <Input
                autoFocus
                value={editingPointModal.name}
                onChange={(e) =>
                  setEditingPointModal((prev) =>
                    prev ? { ...prev, name: e.target.value } : null,
                  )
                }
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
                    e.preventDefault();
                    handleSavePointModal();
                  }
                }}
                placeholder={t("metrology.pointNamePlaceholder")}
                className="font-mono text-xs"
              />
              {editingPointModal.name.trimStart().startsWith("@") && (
                <div className="mt-1 max-h-32 overflow-y-auto rounded border border-border-subtle bg-surface-canvas py-1">
                  {(() => {
                    const q = editingPointModal.name.trimStart().slice(1);
                    const matches = filterPointReferenceCandidates(
                      pointRefCandidates,
                      q,
                    ).slice(0, 8);
                    if (matches.length === 0) {
                      return (
                        <div className="px-2 py-1 text-[11px] text-ink-muted">
                          {t("metrology.refPointNoMatch")}
                        </div>
                      );
                    }
                    return matches.map((cand) => (
                      <button
                        key={`${cand.kind}:${cand.id}`}
                        type="button"
                        onClick={() =>
                          setEditingPointModal((prev) =>
                            prev ? { ...prev, name: cand.token } : null,
                          )
                        }
                        className="flex w-full items-center justify-between gap-2 px-2 py-1 text-left text-xs hover:bg-surface-hover"
                      >
                        <span className="truncate font-mono text-[11px] text-purple-300">
                          {cand.token}
                        </span>
                        {cand.subtitle && (
                          <span className="truncate font-mono text-[10px] text-ink-muted">
                            {cand.subtitle}
                          </span>
                        )}
                      </button>
                    ));
                  })()}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block font-mono text-[11px] font-medium text-ink-secondary">
                  X
                </label>
                <Input
                  value={editingPointModal.coordX}
                  onChange={(e) =>
                    setEditingPointModal((prev) =>
                      prev ? { ...prev, coordX: e.target.value } : null,
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
                      e.preventDefault();
                      handleSavePointModal();
                    }
                  }}
                  placeholder="0.000"
                  className="font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[11px] font-medium text-ink-secondary">
                  Y
                </label>
                <Input
                  value={editingPointModal.coordY}
                  onChange={(e) =>
                    setEditingPointModal((prev) =>
                      prev ? { ...prev, coordY: e.target.value } : null,
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
                      e.preventDefault();
                      handleSavePointModal();
                    }
                  }}
                  placeholder="0.000"
                  className="font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[11px] font-medium text-ink-secondary">
                  Z
                </label>
                <Input
                  value={editingPointModal.coordZ}
                  onChange={(e) =>
                    setEditingPointModal((prev) =>
                      prev ? { ...prev, coordZ: e.target.value } : null,
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
                      e.preventDefault();
                      handleSavePointModal();
                    }
                  }}
                  placeholder="0.000"
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-ink-secondary">
                {t("metrology.pointNotesLabel")}
              </label>
              <textarea
                rows={3}
                value={editingPointModal.notes}
                onChange={(e) =>
                  setEditingPointModal((prev) =>
                    prev ? { ...prev, notes: e.target.value } : null,
                  )
                }
                placeholder={t("metrology.pointNotesPlaceholder")}
                className="w-full resize-y rounded border border-border-control bg-surface-canvas px-2.5 py-1.5 text-xs text-ink-primary placeholder:text-ink-subtle focus:border-border-focus focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setEditingPointModal(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleSavePointModal}
              >
                {t("common.save")}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      </div>
    </div>
  );
}
