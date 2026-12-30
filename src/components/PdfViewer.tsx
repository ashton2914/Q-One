import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  GlobalWorkerOptions,
  TextLayer,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import { loadDrawing2dDocument } from "../lib/drawing2dDocument";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Crosshair,
  FileText,
  Focus,
  GitCompareArrows,
  Grid3X3,
  Hand,
  Layers,
  LocateFixed,
  Maximize2,
  MessageSquarePlus,
  Move,
  MoveHorizontal,
  MoveVertical,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Star,
  TextCursor,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  groupCompareAnnotsetOptions,
  type CompareAnnotsetOption,
  type CompareDrawingGroup,
} from "../lib/annotsetCompare";
import {
  canUseCompareTool,
  computeAnchoredScroll,
  computeBufferedViewportNorm,
  computeCenterRegionScroll,
  computeFitZoom,
  computeHighlightAutoZoom,
  computeSafeRenderScale,
  computeVisiblePageCrop,
  computeWheelPanDelta,
  computeWheelTargetZoom,
  detectWheelZoomInputMode,
  findMostVisiblePage,
  isMiddleMouseButton,
  resolveDrawingToolbarCompact,
  resolvePdfViewportCursorClass,
  resolveViewerKeyAction,
  scaleCropToRenderZoom,
  shouldApplyFit,
  shouldApplyScrollToPageRequest,
  shouldRenderDetailTile,
  shouldUpdateCullWindow,
  type NormalizedViewportWindow,
  type PageCrop,
  type PageDimensions,
  type ViewerPanKey,
  type ViewerTool,
} from "../lib/viewerState";
import {
  isWindowsPlatform,
  shouldSmoothWindowsWheel,
  stepSmoothScroll,
} from "../lib/smoothWheel";
import { BalloonOverlay } from "./BalloonOverlay";
import { GridOverlay } from "./GridOverlay";
import { FloatingMenu } from "./ui";
import { PdfDisplayControls } from "./PdfDisplayControls";
import { useI18n } from "../contexts/I18nContext";
import { usePdfDisplay } from "../contexts/PdfDisplayContext";
import {
  buildPdfCanvasFilter,
  configureLineWeightContext,
  getPdfDisplayCanvasRenderKey,
  hasCustomPdfDisplaySettings,
  type PdfDisplaySettings,
} from "../lib/pdfDisplay";
import { isReviewEligibleDimension } from "../lib/reviewDiff";
import { getAnnotationKind } from "../lib/annotations";
import { getAnnotationPage } from "../lib/dimensions";
import type { PointCaptureField } from "../lib/annotationRecognize";
import { POINT_CAPTURE_STEPS } from "../lib/annotationRecognize";
import {
  computeCalibratedPointCoords,
  hasPointIdCollisionOnPage,
} from "../lib/pointGroups";
import { evaluateFormulaInput } from "../lib/mathEval";
import {
  buildPreviewFocusTargets,
  computeFocusTargetRegion,
} from "../lib/cpkDistribution";
import type {
  Dimension,
  DrawingAnnotsetMode,
  MarkerPosition,
  PageGridConfig,
  PointGroupCalibration,
} from "../types/project";

export type PointEntryPickMode = "x_zero" | "y_zero" | "anchor" | "place";

export interface PointEntrySession {
  page: number;
  groupId: string | null;
  pickMode: PointEntryPickMode;
  nextId: string;
  calibration: PointGroupCalibration;
  placedCount: number;
}

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const CONTAINER_PADDING_PX = 24;
const EMPTY_SELECTED_IDS: readonly string[] = [];
const EMPTY_CAPTURE_REGIONS: Array<{
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
}> = [];

export interface ScrollToPageRequest {
  page: number;
  marker?: MarkerPosition;
  key: number;
}

export interface DrawingSwitchOption {
  id: string;
  label: string;
}

export type { CompareAnnotsetOption, CompareDrawingGroup };

export interface PdfViewerProps {
  isActive?: boolean;
  enableKeyboardShortcuts?: boolean;
  readOnly?: boolean;
  isDraft?: boolean;
  mcpEndpointUrl?: string | null;
  onAttachPdf?: (drawingId: string) => void;
  onRegisterViewportCapture?: (
    fn:
      | (() => { pngBase64: string; width: number; height: number } | null)
      | null,
  ) => void;
  pdfBytes: Uint8Array | null;
  drawingId: string | null;
  drawingFilename: string | null;
  drawingOptions?: DrawingSwitchOption[];
  onSwitchDrawing?: (drawingId: string) => void;
  currentPage: number;
  pageCount: number;
  zoom: number;
  fitRequestKey: number;
  scrollToPageRequest: ScrollToPageRequest | null;
  dimensions: Dimension[];
  selectedDimensionId: string | null;
  selectedDimensionIds?: string[];
  editingDimensionId: string | null;
  placingDimensionId: string | null;
  pointCapturePage?: number | null;
  pointCaptureStep?: PointCaptureField | null;
  pointCaptureRegions?: Array<{
    field: PointCaptureField;
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
    label: string;
  }>;
  onPageCountLoaded: (pageCount: number, pageAspectRatios?: number[]) => void;
  onPageChange: (page: number) => void;
  onZoomChange: (zoom: number) => void;
  onFitToView: () => void;
  onPlaceMarker: (dimensionId: string, marker: MarkerPosition) => void;
  onAddPointCaptureRegion?: (rect: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  }) => void;
  onAdvancePointCaptureStep?: () => void;
  onApplyPointCapture?: () => void;
  onCancelPointCapture?: () => void;
  pointEntrySession?: PointEntrySession | null;
  onTogglePointEntry?: () => void;
  onUpdatePointEntry?: (patch: Partial<PointEntrySession>) => void;
  onUpdatePointEntryCalibration?: (patch: Partial<PointGroupCalibration>) => void;
  hasCopiedPointEntryCalibration?: boolean;
  onCopyPointEntryCalibration?: () => void;
  onPastePointEntryCalibration?: () => void;
  onRecalculatePointGroupCoords?: () => void;
  onPointEntryClick?: (page: number, x: number, y: number) => void;
  onClosePointEntry?: () => void;
  onSelectDimension: (dimensionId: string, additive?: boolean) => void;
  onClearSelection?: () => void;
  onMoveMarker: (
    dimensionId: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => void;
  onBatchMoveMarkers?: (
    updates: Array<{ id: string; marker: MarkerPosition }>,
  ) => void;
  reviewCount?: number;
  autoReviewCount?: number;
  reviewRunning?: boolean;
  onRunReview?: (dimensionIds: string[] | "all") => void | Promise<void>;
  onAddManualReview?: (dimensionIds: string[], note: string) => void;
  onClearAutoReview?: () => void;
  compareAnnotsetOptions?: CompareAnnotsetOption[];
  onStartCompare?: (drawingId: string, revisionId: string) => void;
  externalViewportSync?: {
    key: number;
    zoom: number;
    scrollLeft: number;
    scrollTop: number;
  } | null;
  restoreViewportState?: {
    key: number;
    zoom: number;
    scrollLeft: number;
    scrollTop: number;
    page?: number | null;
  } | null;
  onViewportChange?: (state: {
    zoom: number;
    scrollLeft: number;
    scrollTop: number;
    page: number;
  }) => void;
  onCancelPlacing: () => void;
  annotsetMode?: DrawingAnnotsetMode;
  pageGrids?: PageGridConfig[];
  gridAddAxis?: "x" | "y" | null;
  onSetGridAddAxis?: (axis: "x" | "y" | null) => void;
  onCancelGridAddAxis?: () => void;
  onAutoGridCurrentPage?: () => void;
  onAutoGridAllPages?: () => void;
  highlightedGridCell?: { page: number; zone: string; key: number } | null;
  highlightedPage?: { page: number; key: number } | null;
  onAddGridLine?: (page: number, axis: "x" | "y", value: number) => void;
  onMoveGridLine?: (
    page: number,
    axis: "x" | "y",
    index: number,
    nextValue: number,
  ) => void;
  onRemoveGridLine?: (page: number, axis: "x" | "y", index: number) => void;
}

interface PdfPageItemProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  baseSize: PageDimensions;
  displayZoom: number;
  renderZoom: number;
  viewportEpoch: number;
  viewerTool: ViewerTool;
  drawingId: string | null;
  dimensions: Dimension[];
  selectedDimensionId: string | null;
  selectedDimensionIds?: string[];
  editingDimensionId: string | null;
  placingDimensionId: string | null;
  captureMode?: boolean;
  captureRegions?: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
    label?: string;
  }>;
  pointEntryActive?: boolean;
  pointEntryCalibration?: PointGroupCalibration | null;
  batchMovePhase?: "select" | "move" | null;
  batchMoveSelectedIds?: readonly string[];
  displaySettings: PdfDisplaySettings;
  onToggleBatchMoveIds?: (
    ids: string[],
    mode: "toggle" | "add" | "remove",
  ) => void;
  onBatchMoveMarkers?: (
    updates: Array<{ id: string; marker: MarkerPosition }>,
  ) => void;
  scrollContainer: HTMLDivElement | null;
  registerPageEl: (page: number, el: HTMLDivElement | null) => void;
  onPlaceMarker: (dimensionId: string, marker: MarkerPosition) => void;
  onAddCaptureRegion?: (rect: {
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  }) => void;
  onPointEntryClick?: (page: number, x: number, y: number) => void;
  onPointEntryHover?: (pos: { x: number; y: number } | null) => void;
  onSelectDimension: (dimensionId: string, additive?: boolean) => void;
  onMoveMarker: (
    dimensionId: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => void;
  annotsetMode: DrawingAnnotsetMode;
  readOnly?: boolean;
  pageGrid?: PageGridConfig | null;
  gridAddAxis?: "x" | "y" | null;
  highlightedGridZone?: string | null;
  isPageHighlighted?: boolean;
  isPanning?: boolean;
  onAddGridLine?: (page: number, axis: "x" | "y", value: number) => void;
  onMoveGridLine?: (
    page: number,
    axis: "x" | "y",
    index: number,
    nextValue: number,
  ) => void;
  onRemoveGridLine?: (page: number, axis: "x" | "y", index: number) => void;
}

interface DetailTileRect extends PageCrop {
  zoom: number;
  lineWeightKey: string;
}

const PdfPageItem = memo(function PdfPageItem({
  pdfDoc,
  pageNumber,
  baseSize,
  displayZoom,
  renderZoom,
  viewportEpoch,
  viewerTool,
  drawingId,
  dimensions,
  selectedDimensionId,
  selectedDimensionIds,
  editingDimensionId,
  placingDimensionId,
  captureMode = false,
  captureRegions = [],
  pointEntryActive = false,
  pointEntryCalibration = null,
  batchMovePhase = null,
  batchMoveSelectedIds = [],
  displaySettings,
  onToggleBatchMoveIds,
  onBatchMoveMarkers,
  scrollContainer,
  registerPageEl,
  onPlaceMarker,
  onAddCaptureRegion,
  onPointEntryClick,
  onPointEntryHover,
  onSelectDimension,
  onMoveMarker,
  annotsetMode,
  readOnly = false,
  pageGrid = null,
  gridAddAxis = null,
  highlightedGridZone = null,
  isPageHighlighted = false,
  isPanning = false,
  onAddGridLine,
  onMoveGridLine,
  onRemoveGridLine,
}: PdfPageItemProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detailCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const textLayerInstanceRef = useRef<TextLayer | null>(null);
  const textLayerScaleRef = useRef<number>(0);
  const baseScaleRef = useRef<number>(0);
  const baseLineWeightKeyRef = useRef<string>("");
  const basePdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const detailPdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const detailTileRef = useRef<DetailTileRect | null>(null);
  const displayZoomRef = useRef<number>(displayZoom);
  displayZoomRef.current = displayZoom;
  const [isVisible, setIsVisible] = useState<boolean>(pageNumber <= 2);
  const [cullWindow, setCullWindow] =
    useState<NormalizedViewportWindow | null>(null);
  const cullWindowRef = useRef<NormalizedViewportWindow | null>(null);
  cullWindowRef.current = cullWindow;

  // Initialize detail canvas imperative geometry once on mount
  useLayoutEffect(() => {
    const target = detailCanvasRef.current;
    if (!target) return;
    target.style.left = "0px";
    target.style.top = "0px";
    target.style.width = "0px";
    target.style.height = "0px";
    target.style.opacity = "0";
  }, []);

  // Keep detail canvas geometry in sync with displayZoom synchronously during zoom animations
  useLayoutEffect(() => {
    const target = detailCanvasRef.current;
    const tile = detailTileRef.current;
    if (!target || !tile) return;
    const ratio = displayZoom / tile.zoom;
    target.style.left = `${tile.x * ratio}px`;
    target.style.top = `${tile.y * ratio}px`;
    target.style.width = `${tile.width * ratio}px`;
    target.style.height = `${tile.height * ratio}px`;
  }, [displayZoom]);

  const width = Math.max(1, Math.round(baseSize.width * displayZoom));
  const height = Math.max(1, Math.round(baseSize.height * displayZoom));

  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      wrapperRef.current = el;
      registerPageEl(pageNumber, el);
    },
    [pageNumber, registerPageEl],
  );

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || !scrollContainer) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsVisible(entry.isIntersecting);
        }
      },
      { root: scrollContainer, rootMargin: "250px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollContainer]);

  // Layer 1: Lightweight base overview canvas (always stays visible while panning/zooming)
  useEffect(() => {
    const baseCanvas = baseCanvasRef.current;
    if (!baseCanvas) return;

    if (!isVisible) {
      baseCanvas.width = 0;
      baseCanvas.height = 0;
      baseScaleRef.current = 0;
      if (detailCanvasRef.current) {
        detailCanvasRef.current.style.opacity = "0";
        detailCanvasRef.current.width = 0;
        detailCanvasRef.current.height = 0;
      }
      detailTileRef.current = null;
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Keep overview backing store strictly bounded (~12MB max) so macOS WKWebView Metal GPU never OOMs
    const rawOverviewScale = computeSafeRenderScale(
      baseSize.width,
      baseSize.height,
      Math.min(renderZoom, 1.0),
      dpr,
    );
    const overviewMaxSide = Math.min(
      2048 / Math.max(1, baseSize.width),
      2048 / Math.max(1, baseSize.height),
    );
    const overviewMaxArea = Math.sqrt(
      3_000_000 / Math.max(1, baseSize.width * baseSize.height),
    );
    const targetBaseScale = Math.max(
      0.1,
      Math.min(rawOverviewScale, overviewMaxSide, overviewMaxArea),
    );
    const lineWeightKey = getPdfDisplayCanvasRenderKey(displaySettings);
    const docChanged = basePdfDocRef.current !== pdfDoc;
    if (docChanged) {
      if (detailCanvasRef.current) {
        detailCanvasRef.current.style.opacity = "0";
        detailCanvasRef.current.width = 0;
        detailCanvasRef.current.height = 0;
      }
      detailTileRef.current = null;
      detailPdfDocRef.current = null;
    }
    // Avoid re-rendering overview layer once rendered at sufficient overview quality with matching line weights
    if (
      !docChanged &&
      baseCanvas.width > 0 &&
      baseScaleRef.current > 0 &&
      Math.abs(baseScaleRef.current - targetBaseScale) < 0.05 &&
      baseLineWeightKeyRef.current === lineWeightKey
    ) {
      return;
    }

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled || !baseCanvasRef.current) return;
        const renderViewport = page.getViewport({ scale: targetBaseScale });
        const offscreen = document.createElement("canvas");
        offscreen.width = Math.max(1, Math.floor(renderViewport.width));
        offscreen.height = Math.max(1, Math.floor(renderViewport.height));

        const offCtx = offscreen.getContext("2d");
        if (!offCtx) {
          offscreen.width = 0;
          offscreen.height = 0;
          return;
        }

        configureLineWeightContext(offCtx, displaySettings, dpr);
        const task = page.render({
          canvas: offscreen,
          canvasContext: offCtx,
          viewport: renderViewport,
        });
        renderTask = task;
        return task.promise
          .then(() => {
            if (cancelled || !baseCanvasRef.current) return;
            const target = baseCanvasRef.current;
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
              baseScaleRef.current = targetBaseScale;
              baseLineWeightKeyRef.current = lineWeightKey;
              basePdfDocRef.current = pdfDoc;
            }
          })
          .finally(() => {
            offscreen.width = 0;
            offscreen.height = 0;
          });
      })
      .catch((err: unknown) => {
        if (
          err &&
          typeof err === "object" &&
          "name" in err &&
          (err as { name: string }).name === "RenderingCancelledException"
        ) {
          return;
        }
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
    };
  }, [
    pdfDoc,
    pageNumber,
    baseSize.width,
    baseSize.height,
    renderZoom,
    isVisible,
    displaySettings.lineWeightMode,
    displaySettings.customLineWidth,
    displaySettings.highContrast,
  ]);

  // Layer 2: Razor-sharp native-vector viewport detail tile at FULL renderZoom * dpr
  useEffect(() => {
    const detailCanvas = detailCanvasRef.current;
    const wrapperEl = wrapperRef.current;
    if (!detailCanvas || !wrapperEl || !scrollContainer || !isVisible) return;
    if (!shouldRenderDetailTile(displayZoomRef.current, renderZoom)) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const desiredScale = renderZoom * dpr;
    const overviewScale = Math.max(
      0.1,
      Math.min(
        computeSafeRenderScale(
          baseSize.width,
          baseSize.height,
          Math.min(renderZoom, 1.0),
          dpr,
        ),
        2048 / Math.max(1, baseSize.width),
        2048 / Math.max(1, baseSize.height),
        Math.sqrt(3_000_000 / Math.max(1, baseSize.width * baseSize.height)),
      ),
    );

    // If overview layer already covers full native resolution, no detail tile needed
    if (desiredScale <= overviewScale * 1.05) {
      detailCanvas.style.opacity = "0";
      detailCanvas.width = 0;
      detailCanvas.height = 0;
      detailTileRef.current = null;
      return;
    }

    const pageRect = wrapperEl.getBoundingClientRect();
    const containerRect = scrollContainer.getBoundingClientRect();

    // Skip re-rendering if existing detail tile at the same zoom already covers the visible viewport
    const existing = detailTileRef.current;
    const rawTightCrop = computeVisiblePageCrop(pageRect, containerRect, 0);
    const tightCrop = rawTightCrop
      ? scaleCropToRenderZoom(
          rawTightCrop,
          pageRect.width,
          pageRect.height,
          baseSize.width,
          baseSize.height,
          renderZoom,
        )
      : null;
    if (!tightCrop) {
      detailCanvas.style.opacity = "0";
      detailCanvas.width = 0;
      detailCanvas.height = 0;
      detailTileRef.current = null;
      return;
    }
    const lineWeightKey = getPdfDisplayCanvasRenderKey(displaySettings);
    if (
      detailPdfDocRef.current === pdfDoc &&
      existing &&
      existing.lineWeightKey === lineWeightKey &&
      Math.abs(existing.zoom - renderZoom) < 0.001 &&
      existing.x <= tightCrop.x &&
      existing.y <= tightCrop.y &&
      existing.x + existing.width >= tightCrop.x + tightCrop.width &&
      existing.y + existing.height >= tightCrop.y + tightCrop.height
    ) {
      return;
    }

    const rawCrop = computeVisiblePageCrop(pageRect, containerRect, 160);
    const crop = rawCrop
      ? scaleCropToRenderZoom(
          rawCrop,
          pageRect.width,
          pageRect.height,
          baseSize.width,
          baseSize.height,
          renderZoom,
        )
      : null;
    if (!crop) {
      detailCanvas.style.opacity = "0";
      detailCanvas.width = 0;
      detailCanvas.height = 0;
      detailTileRef.current = null;
      return;
    }

    // Strictly cap detail tile backing store (~18MB max) so macOS WKWebView GPU process stays rock-solid
    const tileDpr = Math.min(
      dpr,
      2560 / Math.max(1, crop.width),
      2560 / Math.max(1, crop.height),
      Math.sqrt(4_500_000 / Math.max(1, crop.width * crop.height)),
    );

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled || !detailCanvasRef.current) return;
        const viewport = page.getViewport({ scale: renderZoom });
        const offscreen = document.createElement("canvas");
        offscreen.width = Math.max(1, Math.floor(crop.width * tileDpr));
        offscreen.height = Math.max(1, Math.floor(crop.height * tileDpr));

        const offCtx = offscreen.getContext("2d");
        if (!offCtx) {
          offscreen.width = 0;
          offscreen.height = 0;
          return;
        }

        // Translate native PDF vector drawing directly to the visible viewport crop
        configureLineWeightContext(offCtx, displaySettings, tileDpr);
        const task = page.render({
          canvas: offscreen,
          canvasContext: offCtx,
          viewport,
          transform: [
            tileDpr,
            0,
            0,
            tileDpr,
            -crop.x * tileDpr,
            -crop.y * tileDpr,
          ],
        });
        renderTask = task;
        return task.promise
          .then(() => {
            if (cancelled || !detailCanvasRef.current) return;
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
            if (!targetCtx) return;

            // Draw pixels before revealing the detail canvas, and sync CSS geometry in the same frame
            targetCtx.drawImage(offscreen, 0, 0);
            const ratio = displayZoomRef.current / renderZoom;
            target.style.left = `${crop.x * ratio}px`;
            target.style.top = `${crop.y * ratio}px`;
            target.style.width = `${crop.width * ratio}px`;
            target.style.height = `${crop.height * ratio}px`;
            target.style.opacity = "1";
            detailTileRef.current = { ...crop, zoom: renderZoom, lineWeightKey };
            detailPdfDocRef.current = pdfDoc;
          })
          .finally(() => {
            offscreen.width = 0;
            offscreen.height = 0;
          });
      })
      .catch((err: unknown) => {
        if (
          err &&
          typeof err === "object" &&
          "name" in err &&
          (err as { name: string }).name === "RenderingCancelledException"
        ) {
          return;
        }
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
    };
  }, [
    pdfDoc,
    pageNumber,
    baseSize.width,
    baseSize.height,
    renderZoom,
    viewportEpoch,
    isVisible,
    scrollContainer,
    displaySettings.lineWeightMode,
    displaySettings.customLineWidth,
    displaySettings.highContrast,
  ]);

  // Layer 3: Selectable PDF.js TextLayer (lazy-rendered only when visible in Text Selection mode)
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container) return;

    if (!isVisible || viewerTool !== "text") {
      if (textLayerInstanceRef.current) {
        textLayerInstanceRef.current.cancel();
        textLayerInstanceRef.current = null;
      }
      textLayerScaleRef.current = 0;
      container.replaceChildren();
      return;
    }

    let cancelled = false;

    pdfDoc
      .getPage(pageNumber)
      .then(async (page) => {
        if (cancelled || !textLayerRef.current) return;
        const viewport = page.getViewport({ scale: renderZoom });

        if (textLayerInstanceRef.current && textLayerScaleRef.current > 0) {
          if (Math.abs(textLayerScaleRef.current - renderZoom) >= 0.005) {
            textLayerInstanceRef.current.update({ viewport });
            textLayerScaleRef.current = renderZoom;
          }
          return;
        }

        const textContent = await page.getTextContent();
        if (cancelled || !textLayerRef.current) return;

        textLayerRef.current.replaceChildren();
        const layer = new TextLayer({
          textContentSource: textContent,
          container: textLayerRef.current,
          viewport,
        });
        textLayerInstanceRef.current = layer;
        textLayerScaleRef.current = renderZoom;
        await layer.render();
      })
      .catch(() => {
        // Ignore cancellation / text extraction errors on image-only pages
      });

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNumber, isVisible, viewerTool, renderZoom]);

  // Clean up TextLayer instance on document change or unmount
  useEffect(() => {
    return () => {
      if (textLayerInstanceRef.current) {
        textLayerInstanceRef.current.cancel();
        textLayerInstanceRef.current = null;
      }
      textLayerScaleRef.current = 0;
    };
  }, [pdfDoc, pageNumber]);

  const isTextSelectable =
    viewerTool === "text" &&
    !placingDimensionId &&
    !captureMode &&
    !pointEntryActive;

  // Hysteresis-buffered viewport DOM culling when zoomed in on dense pages (>60 dimensions)
  const shouldUseCullWindow = isVisible && dimensions.length > 60;
  useEffect(() => {
    if (!shouldUseCullWindow || !scrollContainer || !wrapperRef.current) {
      if (cullWindowRef.current !== null) {
        setCullWindow(null);
      }
      return;
    }

    let rafId: number | null = null;
    const evaluate = () => {
      rafId = null;
      const el = wrapperRef.current;
      if (!el) return;
      const pRect = el.getBoundingClientRect();
      const cRect = scrollContainer.getBoundingClientRect();
      if (pRect.width <= cRect.width && pRect.height <= cRect.height) {
        if (cullWindowRef.current !== null) {
          setCullWindow(null);
        }
        return;
      }
      const unbuffered = computeBufferedViewportNorm(pRect, cRect, 0);
      if (shouldUpdateCullWindow(cullWindowRef.current, unbuffered)) {
        const next = computeBufferedViewportNorm(pRect, cRect, 0.45);
        setCullWindow(next);
      }
    };

    const onScrollOrResize = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(evaluate);
      }
    };

    evaluate();
    scrollContainer.addEventListener("scroll", onScrollOrResize, {
      passive: true,
    });
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      scrollContainer.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [shouldUseCullWindow, scrollContainer, renderZoom, viewportEpoch]);

  const canvasFilter = buildPdfCanvasFilter(displaySettings);

  return (
    <div
      ref={setRefs}
      style={{ width, height, contain: "layout paint style" }}
      className={`relative shrink-0 overflow-hidden ${
        isPageHighlighted
          ? "ring-2 ring-blue-400 shadow-[0_0_24px_rgba(59,130,246,0.4)]"
          : "ring-1 ring-neutral-700/80"
      } ${
        displaySettings.theme === "dark" ? "bg-[#121212]" : "bg-white"
      }`}
    >
      <canvas
        ref={baseCanvasRef}
        style={canvasFilter !== "none" ? { filter: canvasFilter } : undefined}
        className="block h-full w-full"
      />
      <canvas
        ref={detailCanvasRef}
        style={canvasFilter !== "none" ? { filter: canvasFilter } : undefined}
        className="pointer-events-none absolute block"
      />
      <div
        ref={textLayerRef}
        style={
          {
            "--total-scale-factor": displayZoom,
          } as React.CSSProperties
        }
        className={`textLayer ${
          isTextSelectable
            ? "pointer-events-auto select-text"
            : "pointer-events-none select-none"
        }`}
      />
      {drawingId &&
        annotsetMode !== "pages" &&
        annotsetMode !== "grid" &&
        (isVisible ||
          Boolean(placingDimensionId) ||
          captureMode ||
          pointEntryActive) && (
        <BalloonOverlay
          dimensions={dimensions}
          currentPage={pageNumber}
          drawingId={drawingId}
          width={Math.max(1, Math.round(baseSize.width * renderZoom))}
          height={Math.max(1, Math.round(baseSize.height * renderZoom))}
          selectedDimensionId={selectedDimensionId}
          selectedDimensionIds={selectedDimensionIds}
          editingDimensionId={editingDimensionId}
          placingDimensionId={placingDimensionId}
          captureMode={captureMode}
          captureRegions={captureRegions}
          pointEntryActive={pointEntryActive}
          pointEntryCalibration={pointEntryCalibration}
          batchMovePhase={batchMovePhase}
          batchMoveSelectedIds={batchMoveSelectedIds}
          onToggleBatchMoveIds={onToggleBatchMoveIds}
          onBatchMoveMarkers={onBatchMoveMarkers}
          passthroughMarkers={isTextSelectable}
          viewportCullWindow={cullWindow}
          isPanning={isPanning}
          onPlaceMarker={onPlaceMarker}
          onAddCaptureRegion={onAddCaptureRegion}
          onPointEntryClick={onPointEntryClick}
          onPointEntryHover={onPointEntryHover}
          onSelectDimension={onSelectDimension}
          onMoveMarker={onMoveMarker}
        />
      )}
      {drawingId &&
        (annotsetMode === "grid" ||
          ((annotsetMode === "annotation" || annotsetMode === "discussion") &&
            ((displaySettings.showGrid && Boolean(pageGrid)) ||
              Boolean(highlightedGridZone)))) && (
          <GridOverlay
            page={pageNumber}
            grid={pageGrid}
            interactive={annotsetMode === "grid"}
            subtle={annotsetMode !== "grid" && displaySettings.showGrid}
            readOnly={readOnly}
            addAxis={annotsetMode === "grid" ? gridAddAxis : null}
            highlightedZone={highlightedGridZone}
            onAddLine={onAddGridLine}
            onMoveLine={onMoveGridLine}
            onRemoveLine={onRemoveGridLine}
          />
        )}
    </div>
  );
});

interface ZoomAnchor {
  cursorX: number;
  cursorY: number;
  prevZoom: number;
  prevScrollLeft: number;
  prevScrollTop: number;
  /** Exact page & normalized page coordinates under the zoom focal point */
  page: number | null;
  normX: number;
  normY: number;
}

interface PanState {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startScrollLeft: number;
  startScrollTop: number;
  targetScrollLeft: number;
  targetScrollTop: number;
}

export const PdfViewer = memo(function PdfViewer({
  isActive = true,
  enableKeyboardShortcuts = true,
  readOnly = false,
  isDraft = false,
  mcpEndpointUrl = null,
  onAttachPdf,
  onRegisterViewportCapture,
  pdfBytes,
  drawingId,
  drawingFilename: _drawingFilename,
  drawingOptions: _drawingOptions,
  onSwitchDrawing: _onSwitchDrawing,
  currentPage,
  pageCount,
  zoom,
  fitRequestKey,
  scrollToPageRequest,
  dimensions,
  selectedDimensionId,
  selectedDimensionIds,
  editingDimensionId,
  placingDimensionId,
  pointCapturePage = null,
  pointCaptureStep = null,
  pointCaptureRegions = [],
  onPageCountLoaded,
  onPageChange,
  onZoomChange,
  onFitToView,
  onPlaceMarker,
  onAddPointCaptureRegion,
  onAdvancePointCaptureStep,
  onApplyPointCapture,
  onCancelPointCapture,
  pointEntrySession = null,
  onTogglePointEntry,
  onUpdatePointEntry,
  onUpdatePointEntryCalibration,
  hasCopiedPointEntryCalibration = false,
  onCopyPointEntryCalibration,
  onPastePointEntryCalibration,
  onRecalculatePointGroupCoords,
  onPointEntryClick,
  onClosePointEntry,
  onSelectDimension,
  onClearSelection,
  onMoveMarker,
  onBatchMoveMarkers,
  reviewCount = 0,
  autoReviewCount = 0,
  reviewRunning = false,
  onRunReview,
  onAddManualReview,
  onClearAutoReview,
  compareAnnotsetOptions = [],
  onStartCompare,
  externalViewportSync = null,
  restoreViewportState,
  onViewportChange,
  onCancelPlacing,
  annotsetMode = "annotation",
  pageGrids = [],
  gridAddAxis = null,
  onSetGridAddAxis,
  onCancelGridAddAxis,
  onAutoGridCurrentPage,
  onAutoGridAllPages,
  highlightedGridCell = null,
  highlightedPage = null,
  onAddGridLine,
  onMoveGridLine,
  onRemoveGridLine,
}: PdfViewerProps) {
  const { t } = useI18n();
  const canUseCompare = canUseCompareTool({
    annotsetMode,
    hasStartCompare: Boolean(onStartCompare),
  });
  const tRef = useRef(t);
  tRef.current = t;
  const [copiedDraftId, setCopiedDraftId] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const appliedFitKeyRef = useRef<number>(0);
  const currentPageRef = useRef<number>(currentPage);
  currentPageRef.current = currentPage;

  // Smooth zoom state: targetZoom -> displayZoom (60fps rAF) -> renderZoom (debounced HiDPI)
  const [displayZoom, setDisplayZoom] = useState<number>(zoom);
  const [renderZoom, setRenderZoom] = useState<number>(zoom);
  const displayZoomRef = useRef<number>(zoom);
  displayZoomRef.current = displayZoom;
  const targetZoomRef = useRef<number>(zoom);
  const zoomRafRef = useRef<number | null>(null);
  const zoomAnchorRef = useRef<ZoomAnchor | null>(null);
  const pendingAnchorScrollRef = useRef<ZoomAnchor | null>(null);
  const committedDisplayZoomRef = useRef<number>(zoom);
  const pendingCenterRegionRef = useRef<{
    page: number;
    marker: { x: number; y: number; width: number; height: number };
    expectedZoom: number;
  } | null>(null);
  const appliedRestoreViewportKeyRef = useRef<number>(0);
  const appliedExternalSyncKeyRef = useRef<number>(0);
  const appliedScrollToPageKeyRef = useRef<number | null>(null);
  const prevIsActiveForScrollRef = useRef<boolean>(isActive);
  const suppressViewportEmitUntilRef = useRef<number>(0);
  const pendingRestoreScrollRef = useRef<{
    left: number;
    top: number;
    expectedZoom: number;
    suppressEmit?: boolean;
  } | null>(null);
  const [compareMenuPos, setCompareMenuPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const compareButtonRef = useRef<HTMLButtonElement | null>(null);
  const compareDrawingGroups = useMemo<CompareDrawingGroup[]>(
    () => groupCompareAnnotsetOptions(compareAnnotsetOptions),
    [compareAnnotsetOptions],
  );

  // Active viewer tool: Hand (pan) vs Text Selection
  const [viewerTool, setViewerTool] = useState<ViewerTool>("hand");
  const [gridToolOpen, setGridToolOpen] = useState<boolean>(false);

  useEffect(() => {
    if (annotsetMode !== "grid" || readOnly) {
      setGridToolOpen(false);
    }
  }, [annotsetMode, readOnly]);
  const [pointEntryHoverPos, setPointEntryHoverPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [batchMoveSession, setBatchMoveSession] = useState<{
    phase: "select" | "move";
    selectedIds: string[];
  } | null>(null);
  const [reviewSession, setReviewSession] = useState<{
    selectedIds: string[];
  } | null>(null);
  const [manualReviewOpen, setManualReviewOpen] = useState<boolean>(false);
  const [manualReviewDraft, setManualReviewDraft] = useState<string>("");
  const manualReviewInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!reviewSession) {
      setManualReviewOpen(false);
      setManualReviewDraft("");
    }
  }, [reviewSession]);

  useEffect(() => {
    if (manualReviewOpen) {
      manualReviewInputRef.current?.focus();
    }
  }, [manualReviewOpen]);
  const { displaySettings, updateDisplaySettings, resetDisplaySettings } =
    usePdfDisplay();
  const [displayMenuPos, setDisplayMenuPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarWidth, setToolbarWidth] = useState<number>(0);

  useEffect(() => {
    const el = toolbarRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setToolbarWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!displayMenuPos) return;
    const close = () => setDisplayMenuPos(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [displayMenuPos]);

  useEffect(() => {
    if (!compareMenuPos) return;
    const close = () => setCompareMenuPos(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [compareMenuPos]);

  useEffect(() => {
    setBatchMoveSession(null);
    setReviewSession(null);
  }, [drawingId]);

  // Close batch move / review when another exclusive overlay mode opens
  useEffect(() => {
    if (pointEntrySession || placingDimensionId || pointCapturePage !== null) {
      setBatchMoveSession(null);
      setReviewSession(null);
    }
  }, [pointEntrySession, placingDimensionId, pointCapturePage]);

  const handleToggleBatchMoveTool = useCallback(() => {
    setBatchMoveSession((prev) => {
      if (prev) return null;
      setReviewSession(null);
      if (pointEntrySession) onClosePointEntry?.();
      if (placingDimensionId) onCancelPlacing();
      const preselected = new Set<string>();
      if (selectedDimensionIds && selectedDimensionIds.length > 0) {
        for (const id of selectedDimensionIds) preselected.add(id);
      } else if (selectedDimensionId) {
        preselected.add(selectedDimensionId);
      }
      const initialIds = dimensions
        .filter(
          (d) =>
            preselected.has(d.id) &&
            d.marker &&
            d.marker.page === currentPage,
        )
        .map((d) => d.id);
      return { phase: "select", selectedIds: initialIds };
    });
  }, [
    pointEntrySession,
    placingDimensionId,
    onClosePointEntry,
    onCancelPlacing,
    selectedDimensionIds,
    selectedDimensionId,
    dimensions,
    currentPage,
  ]);

  const handleToggleReviewTool = useCallback(() => {
    setReviewSession((prev) => {
      if (prev) return null;
      setBatchMoveSession(null);
      if (pointEntrySession) onClosePointEntry?.();
      if (placingDimensionId) onCancelPlacing();
      return { selectedIds: [] };
    });
  }, [pointEntrySession, placingDimensionId, onClosePointEntry, onCancelPlacing]);

  const eligibleReviewIdsSet = new Set(
    dimensions.filter(isReviewEligibleDimension).map((d) => d.id),
  );

  const handleToggleBatchMoveIds = useCallback(
    (ids: string[], mode: "toggle" | "add" | "remove") => {
      if (reviewSession) {
        setReviewSession((prev) => {
          if (!prev) return prev;
          const set = new Set(prev.selectedIds);
          for (const id of ids) {
            if (mode === "add") {
              set.add(id);
            } else if (mode === "remove") {
              set.delete(id);
            } else if (set.has(id)) {
              set.delete(id);
            } else {
              set.add(id);
            }
          }
          return { selectedIds: [...set] };
        });
        return;
      }
      setBatchMoveSession((prev) => {
        if (!prev) return prev;
        const set = new Set(prev.selectedIds);
        for (const id of ids) {
          if (mode === "add") {
            set.add(id);
          } else if (mode === "remove") {
            set.delete(id);
          } else if (set.has(id)) {
            set.delete(id);
          } else {
            set.add(id);
          }
        }
        return { ...prev, selectedIds: [...set] };
      });
    },
    [reviewSession],
  );

  const keyboardShortcutsEnabled = isActive && enableKeyboardShortcuts;

  // Review tool keyboard shortcut: Esc clears selection or exits review bar
  useEffect(() => {
    if (!keyboardShortcutsEnabled || !reviewSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (reviewSession.selectedIds.length > 0) {
          setReviewSession({ selectedIds: [] });
        } else {
          setReviewSession(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [keyboardShortcutsEnabled, reviewSession]);

  // Batch Move keyboard shortcuts: Space confirms selection -> move phase; Esc clears selection or exits; Enter finishes
  useEffect(() => {
    if (!keyboardShortcutsEnabled || !batchMoveSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() ?? "";
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setBatchMoveSession((prev) => {
          if (!prev) return null;
          if (prev.phase === "move") {
            return { ...prev, phase: "select" };
          }
          if (prev.selectedIds.length > 0) {
            return { ...prev, selectedIds: [] };
          }
          return null;
        });
        return;
      }

      if (e.key === " " || e.code === "Space") {
        if (
          batchMoveSession.phase === "select" &&
          batchMoveSession.selectedIds.length > 0
        ) {
          e.preventDefault();
          e.stopPropagation();
          setBatchMoveSession((prev) =>
            prev && prev.selectedIds.length > 0
              ? { ...prev, phase: "move" }
              : prev,
          );
        }
        return;
      }

      if (e.key === "Enter" && batchMoveSession.phase === "move") {
        e.preventDefault();
        e.stopPropagation();
        setBatchMoveSession(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [keyboardShortcutsEnabled, batchMoveSession]);

  // Smooth drag-pan state & empty-space click detection
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panRef = useRef<PanState | null>(null);
  const panRafRef = useRef<number | null>(null);
  const wheelPanRafRef = useRef<number | null>(null);
  const wheelPanTargetRef = useRef<{ left: number; top: number } | null>(null);
  const cancelWheelPanAnimation = useCallback(() => {
    if (wheelPanRafRef.current !== null) {
      window.cancelAnimationFrame(wheelPanRafRef.current);
      wheelPanRafRef.current = null;
    }
    wheelPanTargetRef.current = null;
  }, []);
  const emptyClickRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
  } | null>(null);

  const switchViewerTool = useCallback(
    (nextTool: ViewerTool) => {
      setBatchMoveSession(null);
      setReviewSession(null);
      if (pointEntrySession) {
        onClosePointEntry?.();
      }
      setViewerTool(nextTool);
      if (nextTool === "hand") {
        window.getSelection()?.removeAllRanges();
      } else {
        panRef.current = null;
        setIsPanning(false);
      }
    },
    [pointEntrySession, onClosePointEntry],
  );

  const savedScrollRef = useRef<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;

  useEffect(() => {
    savedScrollRef.current = { left: 0, top: 0 };
  }, [drawingId]);

  useLayoutEffect(() => {
    if (!isActive) return;
    const container = containerRef.current;
    if (!container) return;
    container.scrollLeft = savedScrollRef.current.left;
    container.scrollTop = savedScrollRef.current.top;
    setViewportEpoch((e) => e + 1);
  }, [isActive]);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageSizes, setPageSizes] = useState<PageDimensions[]>([]);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [viewportEpoch, setViewportEpoch] = useState<number>(0);

  const selectedDimension = useMemo(
    () =>
      selectedDimensionId
        ? (dimensions.find((d) => d.id === selectedDimensionId) ?? null)
        : null,
    [dimensions, selectedDimensionId],
  );
  const focusTargets = useMemo(
    () =>
      selectedDimension
        ? buildPreviewFocusTargets({
            dimension: selectedDimension,
            allDimensions: dimensions,
          })
        : [],
    [dimensions, selectedDimension],
  );
  const [focusIndex, setFocusIndex] = useState<number | null>(null);

  useEffect(() => {
    setFocusIndex(null);
  }, [selectedDimensionId, drawingId, pdfBytes]);

  const activeFocusTarget =
    focusIndex !== null && focusTargets.length > 0
      ? (focusTargets[focusIndex % focusTargets.length] ?? null)
      : null;

  const handleFitToView = useCallback(() => {
    setFocusIndex(null);
    onFitToView();
  }, [onFitToView]);

  const handleCycleFocus = useCallback(() => {
    if (focusTargets.length === 0) return;
    const nextIdx =
      focusIndex === null ? 0 : (focusIndex + 1) % focusTargets.length;
    const target = focusTargets[nextIdx];
    if (!target) return;
    setFocusIndex(nextIdx);

    const region = computeFocusTargetRegion(target);
    const container = containerRef.current;
    const pageEl = pageElsRef.current.get(target.page);
    if (!container || !pageEl) return;

    const containerRect = container.getBoundingClientRect();
    const baseSize = pageSizes[target.page - 1];
    if (target.page !== currentPageRef.current) {
      onPageChange(target.page);
    }

    if (baseSize && containerRect.width > 0 && containerRect.height > 0) {
      const currentCommittedZoom = committedDisplayZoomRef.current;
      const nextZoom = computeHighlightAutoZoom({
        currentZoom: 5,
        viewportWidth: containerRect.width,
        viewportHeight: containerRect.height,
        basePageWidth: baseSize.width,
        basePageHeight: baseSize.height,
        regionWidth: region.width,
        regionHeight: region.height,
        maxZoom: 5,
      });

      if (Math.abs(nextZoom - currentCommittedZoom) > 0.001) {
        if (zoomRafRef.current !== null) {
          window.cancelAnimationFrame(zoomRafRef.current);
          zoomRafRef.current = null;
        }
        if (panRafRef.current !== null) {
          window.cancelAnimationFrame(panRafRef.current);
          panRafRef.current = null;
        }
        pendingAnchorScrollRef.current = null;
        zoomAnchorRef.current = null;
        pendingCenterRegionRef.current = {
          page: target.page,
          marker: region,
          expectedZoom: nextZoom,
        };
        targetZoomRef.current = nextZoom;
        displayZoomRef.current = nextZoom;
        setDisplayZoom(nextZoom);
        setRenderZoom(nextZoom);
        onZoomChange(nextZoom);
        return;
      }
    }

    if (zoomRafRef.current !== null) {
      window.cancelAnimationFrame(zoomRafRef.current);
      zoomRafRef.current = null;
    }
    if (panRafRef.current !== null) {
      window.cancelAnimationFrame(panRafRef.current);
      panRafRef.current = null;
    }
    pendingCenterRegionRef.current = null;
    const pRect = pageEl.getBoundingClientRect();
    const scrollTarget = computeCenterRegionScroll({
      scrollLeft: container.scrollLeft,
      scrollTop: container.scrollTop,
      scrollWidth: container.scrollWidth,
      scrollHeight: container.scrollHeight,
      viewportLeft: containerRect.left,
      viewportTop: containerRect.top,
      viewportWidth: containerRect.width,
      viewportHeight: containerRect.height,
      pageLeft: pRect.left,
      pageTop: pRect.top,
      pageWidth: pRect.width,
      pageHeight: pRect.height,
      markerX: region.x,
      markerY: region.y,
      markerWidth: region.width,
      markerHeight: region.height,
    });
    container.scrollTo({
      left: scrollTarget.left,
      top: scrollTarget.top,
      behavior: "smooth",
    });
  }, [focusIndex, focusTargets, onPageChange, onZoomChange, pageSizes]);

  const captureZoomAnchor = useCallback(
    (clientX: number, clientY: number): ZoomAnchor | null => {
      const container = containerRef.current;
      if (!container) return null;
      const containerRect = container.getBoundingClientRect();

      let bestPage: number | null = null;
      let bestDist = Infinity;
      let bestRect: DOMRect | null = null;

      pageElsRef.current.forEach((pageEl, pageNum) => {
        const pRect = pageEl.getBoundingClientRect();
        if (pRect.width <= 0 || pRect.height <= 0) return;
        const dy =
          clientY < pRect.top
            ? pRect.top - clientY
            : clientY > pRect.bottom
              ? clientY - pRect.bottom
              : 0;
        if (dy < bestDist) {
          bestDist = dy;
          bestPage = pageNum;
          bestRect = pRect;
        }
      });

      const normX = bestRect
        ? (clientX - (bestRect as DOMRect).left) / (bestRect as DOMRect).width
        : 0.5;
      const normY = bestRect
        ? (clientY - (bestRect as DOMRect).top) / (bestRect as DOMRect).height
        : 0.5;

      return {
        cursorX: clientX - containerRect.left,
        cursorY: clientY - containerRect.top,
        prevZoom: displayZoomRef.current,
        prevScrollLeft: container.scrollLeft,
        prevScrollTop: container.scrollTop,
        page: bestPage,
        normX,
        normY,
      };
    },
    [],
  );

  const startSmoothZoomAnimation = useCallback(() => {
    cancelWheelPanAnimation();
    if (zoomRafRef.current !== null) return;

    const step = () => {
      const current = displayZoomRef.current;
      const target = targetZoomRef.current;
      const diff = target - current;

      if (Math.abs(diff) < 0.002) {
        zoomRafRef.current = null;
        if (current !== target) {
          const container = containerRef.current;
          if (container && zoomAnchorRef.current) {
            pendingAnchorScrollRef.current = {
              ...zoomAnchorRef.current,
              prevZoom: current,
              prevScrollLeft: container.scrollLeft,
              prevScrollTop: container.scrollTop,
            };
          }
          displayZoomRef.current = target;
          setDisplayZoom(target);
        }
        const rounded = Math.round(target * 100) / 100;
        onZoomChange(rounded);
        return;
      }

      const next = current + diff * 0.28;
      const container = containerRef.current;
      if (container && zoomAnchorRef.current) {
        pendingAnchorScrollRef.current = {
          ...zoomAnchorRef.current,
          prevZoom: current,
          prevScrollLeft: container.scrollLeft,
          prevScrollTop: container.scrollTop,
        };
      }
      displayZoomRef.current = next;
      setDisplayZoom(next);
      zoomRafRef.current = window.requestAnimationFrame(step);
    };

    zoomRafRef.current = window.requestAnimationFrame(step);
  }, [onZoomChange]);

  // Keyboard shortcuts: C=Pan, V=Text, P=Points, M=Move, WASD=Smooth Pan, Q=Zoom Out, E=Zoom In
  const activePanKeysRef = useRef<Set<ViewerPanKey>>(new Set());
  const panShiftHeldRef = useRef<boolean>(false);
  const keyPanRafRef = useRef<number | null>(null);
  const keyPanLastTimeRef = useRef<number>(0);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!keyboardShortcutsEnabled) {
      activePanKeysRef.current.clear();
      if (keyPanRafRef.current !== null) {
        window.cancelAnimationFrame(keyPanRafRef.current);
        keyPanRafRef.current = null;
      }
      return;
    }

    const stopKeyPanLoop = () => {
      activePanKeysRef.current.clear();
      if (keyPanRafRef.current !== null) {
        window.cancelAnimationFrame(keyPanRafRef.current);
        keyPanRafRef.current = null;
      }
    };

    const tickKeyPan = (now: number) => {
      const keys = activePanKeysRef.current;
      const container = containerRef.current;
      if (keys.size === 0 || !container) {
        keyPanRafRef.current = null;
        return;
      }
      const dtSec = Math.min(0.05, Math.max(0.001, (now - keyPanLastTimeRef.current) / 1000));
      keyPanLastTimeRef.current = now;
      const speed = panShiftHeldRef.current ? 1600 : 820;
      let dx = 0;
      let dy = 0;
      if (keys.has("a")) dx -= 1;
      if (keys.has("d")) dx += 1;
      if (keys.has("w")) dy -= 1;
      if (keys.has("s")) dy += 1;
      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy);
        container.scrollLeft += (dx / len) * speed * dtSec;
        container.scrollTop += (dy / len) * speed * dtSec;
      }
      keyPanRafRef.current = window.requestAnimationFrame(tickKeyPan);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      panShiftHeldRef.current = e.shiftKey;
      const target = e.target as HTMLElement | null;
      const action = resolveViewerKeyAction({
        key: e.key,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        isComposing: e.isComposing,
        targetTagName: target?.tagName ?? null,
        targetIsContentEditable: target?.isContentEditable ?? false,
      });
      if (!action) return;

      if (action.type === "tool") {
        e.preventDefault();
        setGridToolOpen(false);
        onSetGridAddAxis?.(null);
        switchViewerTool(action.tool);
        return;
      }
      if (action.type === "points") {
        if (annotsetMode !== "annotation" || !onTogglePointEntry) return;
        e.preventDefault();
        onTogglePointEntry();
        return;
      }
      if (action.type === "move") {
        if (annotsetMode !== "annotation" || readOnly || !onBatchMoveMarkers) return;
        e.preventDefault();
        handleToggleBatchMoveTool();
        return;
      }
      if (action.type === "review") {
        if (annotsetMode !== "annotation" || readOnly || !onRunReview) return;
        e.preventDefault();
        handleToggleReviewTool();
        return;
      }
      if (action.type === "compare") {
        if (!canUseCompare) return;
        e.preventDefault();
        setCompareMenuPos((prev) => {
          if (prev) return null;
          const rect = compareButtonRef.current?.getBoundingClientRect();
          return rect
            ? { x: rect.left, y: rect.bottom + 6 }
            : { x: 240, y: 80 };
        });
        return;
      }
      if (action.type === "zoom") {
        e.preventDefault();
        pendingCenterRegionRef.current = null;
        const container = containerRef.current;
        if (container) {
          const rect = container.getBoundingClientRect();
          const pt = lastPointerPosRef.current;
          const anchorClientX =
            pt && pt.x >= rect.left && pt.x <= rect.right
              ? pt.x
              : rect.left + rect.width / 2;
          const anchorClientY =
            pt && pt.y >= rect.top && pt.y <= rect.bottom
              ? pt.y
              : rect.top + rect.height / 2;
          zoomAnchorRef.current = captureZoomAnchor(
            anchorClientX,
            anchorClientY,
          );
        }
        const factor = action.direction === "in" ? 1.15 : 1 / 1.15;
        targetZoomRef.current = Math.min(
          5,
          Math.max(0.25, targetZoomRef.current * factor),
        );
        startSmoothZoomAnimation();
        return;
      }
      if (action.type === "fit") {
        e.preventDefault();
        handleFitToView();
        return;
      }
      if (action.type === "focus") {
        e.preventDefault();
        handleCycleFocus();
        return;
      }
      if (action.type === "pan") {
        e.preventDefault();
        activePanKeysRef.current.add(action.key);
        if (keyPanRafRef.current === null) {
          keyPanLastTimeRef.current = performance.now();
          keyPanRafRef.current = window.requestAnimationFrame(tickKeyPan);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      panShiftHeldRef.current = e.shiftKey;
      const lower = e.key.toLowerCase();
      if (lower === "w" || lower === "a" || lower === "s" || lower === "d") {
        activePanKeysRef.current.delete(lower);
      }
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("pointermove", onWindowPointerMove, {
      passive: true,
    });
    window.addEventListener("blur", stopKeyPanLoop);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("pointermove", onWindowPointerMove);
      window.removeEventListener("blur", stopKeyPanLoop);
      stopKeyPanLoop();
    };
  }, [
    keyboardShortcutsEnabled,
    readOnly,
    annotsetMode,
    onSetGridAddAxis,
    switchViewerTool,
    onTogglePointEntry,
    onBatchMoveMarkers,
    handleToggleBatchMoveTool,
    onRunReview,
    handleToggleReviewTool,
    onStartCompare,
    captureZoomAnchor,
    startSmoothZoomAnimation,
    handleFitToView,
    handleCycleFocus,
  ]);

  // Sync external zoom changes (Fit / +/- buttons) smoothly
  useEffect(() => {
    if (Math.abs(zoom - targetZoomRef.current) < 0.005) return;
    targetZoomRef.current = zoom;
    const container = containerRef.current;
    if (container) {
      const rect = container.getBoundingClientRect();
      zoomAnchorRef.current = captureZoomAnchor(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
    }
    startSmoothZoomAnimation();
  }, [zoom, captureZoomAnchor, startSmoothZoomAnimation]);

  // Apply exact page-anchored scroll or pending highlight centering synchronously after displayZoom layout commit
  useLayoutEffect(() => {
    committedDisplayZoomRef.current = displayZoom;
    const container = containerRef.current;
    if (!container) return;

    const pendingRestore = pendingRestoreScrollRef.current;
    if (
      pendingRestore &&
      pageSizes.length > 0 &&
      Math.abs(displayZoom - pendingRestore.expectedZoom) < 0.001
    ) {
      pendingRestoreScrollRef.current = null;
      pendingCenterRegionRef.current = null;
      pendingAnchorScrollRef.current = null;
      container.scrollLeft = pendingRestore.left;
      container.scrollTop = pendingRestore.top;
      savedScrollRef.current = {
        left: container.scrollLeft,
        top: container.scrollTop,
      };
      if (!pendingRestore.suppressEmit) {
        onViewportChange?.({
          zoom: displayZoom,
          scrollLeft: container.scrollLeft,
          scrollTop: container.scrollTop,
          page: currentPageRef.current,
        });
      }
      return;
    }

    const pendingCenter = pendingCenterRegionRef.current;
    if (
      pendingCenter &&
      Math.abs(displayZoom - pendingCenter.expectedZoom) < 0.001
    ) {
      pendingCenterRegionRef.current = null;
      pendingAnchorScrollRef.current = null;
      const pageEl = pageElsRef.current.get(pendingCenter.page);
      if (pageEl) {
        const cRect = container.getBoundingClientRect();
        const pRect = pageEl.getBoundingClientRect();
        const target = computeCenterRegionScroll({
          scrollLeft: container.scrollLeft,
          scrollTop: container.scrollTop,
          scrollWidth: container.scrollWidth,
          scrollHeight: container.scrollHeight,
          viewportLeft: cRect.left,
          viewportTop: cRect.top,
          viewportWidth: cRect.width,
          viewportHeight: cRect.height,
          pageLeft: pRect.left,
          pageTop: pRect.top,
          pageWidth: pRect.width,
          pageHeight: pRect.height,
          markerX: pendingCenter.marker.x,
          markerY: pendingCenter.marker.y,
          markerWidth: pendingCenter.marker.width,
          markerHeight: pendingCenter.marker.height,
        });
        container.scrollLeft = target.left;
        container.scrollTop = target.top;
        savedScrollRef.current = {
          left: container.scrollLeft,
          top: container.scrollTop,
        };
        return;
      }
    }

    const anchor = pendingAnchorScrollRef.current;
    if (!anchor) return;
    pendingAnchorScrollRef.current = null;

    if (anchor.page !== null) {
      const pageEl = pageElsRef.current.get(anchor.page);
      if (pageEl) {
        const containerRect = container.getBoundingClientRect();
        const pageRect = pageEl.getBoundingClientRect();
        if (pageRect.width > 0 && pageRect.height > 0) {
          const pointClientX = pageRect.left + anchor.normX * pageRect.width;
          const pointClientY = pageRect.top + anchor.normY * pageRect.height;
          const desiredClientX = containerRect.left + anchor.cursorX;
          const desiredClientY = containerRect.top + anchor.cursorY;
          container.scrollLeft += pointClientX - desiredClientX;
          container.scrollTop += pointClientY - desiredClientY;
          return;
        }
      }
    }

    container.scrollLeft = computeAnchoredScroll(
      anchor.prevScrollLeft,
      anchor.cursorX,
      CONTAINER_PADDING_PX,
      anchor.prevZoom,
      displayZoom,
    );
    container.scrollTop = computeAnchoredScroll(
      anchor.prevScrollTop,
      anchor.cursorY,
      CONTAINER_PADDING_PX,
      anchor.prevZoom,
      displayZoom,
    );
  }, [displayZoom]);

  // Debounce crisp HiDPI canvas re-render until smooth zoom settles
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (zoomRafRef.current !== null) {
          schedule();
          return;
        }
        setRenderZoom(displayZoomRef.current);
      }, 180);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [displayZoom]);

  // Clean up animation frames on unmount
  useEffect(() => {
    return () => {
      if (zoomRafRef.current !== null) {
        window.cancelAnimationFrame(zoomRafRef.current);
      }
      if (panRafRef.current !== null) {
        window.cancelAnimationFrame(panRafRef.current);
      }
    };
  }, []);

  const registerPageEl = useCallback(
    (page: number, el: HTMLDivElement | null) => {
      if (el) {
        pageElsRef.current.set(page, el);
      } else {
        pageElsRef.current.delete(page);
      }
    },
    [],
  );

  useEffect(() => {
    if (!onRegisterViewportCapture) return;
    onRegisterViewportCapture(() => {
      if (!pdfDoc) return null;
      const pageEl =
        pageElsRef.current.get(currentPage) ??
        pageElsRef.current.values().next().value;
      if (!pageEl) return null;
      const canvases = Array.from(pageEl.querySelectorAll("canvas"));
      const targetCanvas =
        canvases.find(
          (c) =>
            c.width > 0 &&
            c.height > 0 &&
            !c.classList.contains("opacity-0") &&
            window.getComputedStyle(c).opacity !== "0",
        ) ?? canvases.find((c) => c.width > 0 && c.height > 0);
      if (!targetCanvas) return null;
      const dataUrl = targetCanvas.toDataURL("image/png");
      const prefix = "data:image/png;base64,";
      const pngBase64 = dataUrl.startsWith(prefix)
        ? dataUrl.slice(prefix.length)
        : dataUrl;
      return {
        pngBase64,
        width: targetCanvas.width,
        height: targetCanvas.height,
      };
    });
    return () => {
      onRegisterViewportCapture(null);
    };
  }, [onRegisterViewportCapture, pdfDoc, currentPage]);

  // Load PDF document and intrinsic sizes for all pages
  useEffect(() => {
    setPdfDoc(null);
    setPageSizes([]);
    setRenderError(null);
    pageElsRef.current.clear();

    if (!pdfBytes) {
      return;
    }

    let cancelled = false;
    const loadingTask = loadDrawing2dDocument(pdfBytes);

    loadingTask.promise
      .then(async (doc) => {
        if (cancelled) {
          void doc.destroy();
          return;
        }
        const sizes: PageDimensions[] = [];
        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p);
          if (cancelled) {
            void doc.destroy();
            return;
          }
          const vp = page.getViewport({ scale: 1 });
          sizes.push({ width: vp.width, height: vp.height });
        }
        setRenderError(null);
        setPdfDoc(doc);
        setPageSizes(sizes);
        onPageCountLoaded(
          doc.numPages,
          sizes.map((s) => (s.height > 0 ? s.width / s.height : 1)),
        );
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRenderError(
            err instanceof Error
              ? err.message
              : tRef.current("viewer.loadPdfFailed"),
          );
        }
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy();
    };
  }, [pdfBytes, onPageCountLoaded]);

  // Destroy previous PDFDocumentProxy cleanly outside state updaters
  useEffect(() => {
    return () => {
      if (pdfDoc) {
        void pdfDoc.destroy();
      }
    };
  }, [pdfDoc]);

  const firstPageSize = pageSizes[0] ?? null;

  // Restore persisted PDF zoom and scroll position once page sizes are loaded
  useEffect(() => {
    if (
      !restoreViewportState ||
      pageSizes.length === 0 ||
      restoreViewportState.key === appliedRestoreViewportKeyRef.current
    ) {
      return;
    }
    appliedRestoreViewportKeyRef.current = restoreViewportState.key;
    appliedFitKeyRef.current = fitRequestKey;

    const nextZoom = Math.min(5, Math.max(0.25, restoreViewportState.zoom));
    const left = Math.max(0, restoreViewportState.scrollLeft);
    const top = Math.max(0, restoreViewportState.scrollTop);

    if (zoomRafRef.current !== null) {
      window.cancelAnimationFrame(zoomRafRef.current);
      zoomRafRef.current = null;
    }
    if (panRafRef.current !== null) {
      window.cancelAnimationFrame(panRafRef.current);
      panRafRef.current = null;
    }
    pendingAnchorScrollRef.current = null;
    zoomAnchorRef.current = null;
    pendingCenterRegionRef.current = null;

    if (Math.abs(nextZoom - committedDisplayZoomRef.current) > 0.001) {
      pendingRestoreScrollRef.current = {
        left,
        top,
        expectedZoom: nextZoom,
      };
      targetZoomRef.current = nextZoom;
      displayZoomRef.current = nextZoom;
      setDisplayZoom(nextZoom);
      setRenderZoom(nextZoom);
      onZoomChange(nextZoom);
      return;
    }

    const container = containerRef.current;
    if (container) {
      const rafId = window.requestAnimationFrame(() => {
        container.scrollLeft = left;
        container.scrollTop = top;
        savedScrollRef.current = {
          left: container.scrollLeft,
          top: container.scrollTop,
        };
        onViewportChange?.({
          zoom: nextZoom,
          scrollLeft: container.scrollLeft,
          scrollTop: container.scrollTop,
          page: restoreViewportState.page ?? currentPageRef.current,
        });
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [restoreViewportState, pageSizes, fitRequestKey, onZoomChange, onViewportChange]);

  // Apply external synchronized viewport (used by Compare mode when Sync PDF is locked)
  useEffect(() => {
    if (
      !externalViewportSync ||
      pageSizes.length === 0 ||
      externalViewportSync.key === appliedExternalSyncKeyRef.current
    ) {
      return;
    }
    appliedExternalSyncKeyRef.current = externalViewportSync.key;
    suppressViewportEmitUntilRef.current = performance.now() + 120;

    const nextZoom = Math.min(5, Math.max(0.25, externalViewportSync.zoom));
    const left = Math.max(0, externalViewportSync.scrollLeft);
    const top = Math.max(0, externalViewportSync.scrollTop);

    if (zoomRafRef.current !== null) {
      window.cancelAnimationFrame(zoomRafRef.current);
      zoomRafRef.current = null;
    }
    if (panRafRef.current !== null) {
      window.cancelAnimationFrame(panRafRef.current);
      panRafRef.current = null;
    }
    pendingAnchorScrollRef.current = null;
    zoomAnchorRef.current = null;
    pendingCenterRegionRef.current = null;

    if (Math.abs(nextZoom - committedDisplayZoomRef.current) > 0.001) {
      pendingRestoreScrollRef.current = {
        left,
        top,
        expectedZoom: nextZoom,
        suppressEmit: true,
      };
      targetZoomRef.current = nextZoom;
      displayZoomRef.current = nextZoom;
      setDisplayZoom(nextZoom);
      onZoomChange(nextZoom);
      return;
    }

    const container = containerRef.current;
    if (container) {
      container.scrollLeft = left;
      container.scrollTop = top;
      savedScrollRef.current = {
        left: container.scrollLeft,
        top: container.scrollTop,
      };
    }
  }, [externalViewportSync, pageSizes.length, onZoomChange]);

  // Report zoom/scroll changes to parent snapshot ref (zero re-render cost)
  useEffect(() => {
    const container = containerRef.current;
    if (!container || pageSizes.length === 0) return;
    const report = () => {
      if (container.clientHeight <= 0) return;
      if (performance.now() < suppressViewportEmitUntilRef.current) return;
      onViewportChange?.({
        zoom: displayZoomRef.current,
        scrollLeft: container.scrollLeft,
        scrollTop: container.scrollTop,
        page: currentPageRef.current,
      });
    };
    report();
    container.addEventListener("scroll", report, { passive: true });
    return () => container.removeEventListener("scroll", report);
  }, [displayZoom, pageSizes.length, onViewportChange]);

  // Fit-to-viewport: runs once per fitRequestKey increment after page sizes are ready,
  // keeping the active page centered instead of letting scrollTop clamp to the last page.
  useEffect(() => {
    const container = containerRef.current;
    if (
      !container ||
      !shouldApplyFit(fitRequestKey, appliedFitKeyRef.current, firstPageSize)
    ) {
      return;
    }
    const targetPage = Math.max(
      1,
      Math.min(pageSizes.length || 1, currentPageRef.current),
    );
    const targetPageSize = pageSizes[targetPage - 1] ?? firstPageSize!;
    const rect = container.getBoundingClientRect();
    const clamped = computeFitZoom(
      rect.width,
      rect.height,
      targetPageSize.width,
      targetPageSize.height,
    );
    appliedFitKeyRef.current = fitRequestKey;

    if (zoomRafRef.current !== null) {
      window.cancelAnimationFrame(zoomRafRef.current);
      zoomRafRef.current = null;
    }
    if (panRafRef.current !== null) {
      window.cancelAnimationFrame(panRafRef.current);
      panRafRef.current = null;
    }
    pendingAnchorScrollRef.current = null;
    zoomAnchorRef.current = null;

    if (Math.abs(clamped - committedDisplayZoomRef.current) > 0.001) {
      pendingCenterRegionRef.current = {
        page: targetPage,
        marker: { x: 0, y: 0, width: 1, height: 1 },
        expectedZoom: clamped,
      };
      targetZoomRef.current = clamped;
      displayZoomRef.current = clamped;
      setDisplayZoom(clamped);
      setRenderZoom(clamped);
      onZoomChange(clamped);
      return;
    }

    pendingCenterRegionRef.current = null;
    const pageEl = pageElsRef.current.get(targetPage);
    if (pageEl) {
      const pRect = pageEl.getBoundingClientRect();
      const target = computeCenterRegionScroll({
        scrollLeft: container.scrollLeft,
        scrollTop: container.scrollTop,
        scrollWidth: container.scrollWidth,
        scrollHeight: container.scrollHeight,
        viewportLeft: rect.left,
        viewportTop: rect.top,
        viewportWidth: rect.width,
        viewportHeight: rect.height,
        pageLeft: pRect.left,
        pageTop: pRect.top,
        pageWidth: pRect.width,
        pageHeight: pRect.height,
        markerX: 0,
        markerY: 0,
        markerWidth: 1,
        markerHeight: 1,
      });
      container.scrollTo({ left: target.left, top: target.top, behavior: "smooth" });
    }
  }, [fitRequestKey, firstPageSize, pageSizes, onZoomChange]);

  const scrollToPage = useCallback((targetPage: number) => {
    cancelWheelPanAnimation();
    const el = pageElsRef.current.get(targetPage);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [cancelWheelPanAnimation]);

  // Respond to external scroll requests (e.g. clicking a dimension in the sidebar -> auto-zoom if needed & center union region)
  useEffect(() => {
    const wasActive = prevIsActiveForScrollRef.current;
    prevIsActiveForScrollRef.current = isActive;
    if (!scrollToPageRequest) return;
    if (
      scrollToPageRequest.marker?.drawingId &&
      scrollToPageRequest.marker.drawingId !== drawingId
    ) {
      return;
    }
    const container = containerRef.current;
    const pageEl = pageElsRef.current.get(scrollToPageRequest.page);
    const containerRect = container?.getBoundingClientRect();
    if (
      !shouldApplyScrollToPageRequest(
        scrollToPageRequest.key,
        appliedScrollToPageKeyRef.current,
        isActive,
        Boolean(pageEl) && pageSizes.length > 0,
        containerRect?.width ?? 0,
        containerRect?.height ?? 0,
      )
    ) {
      return;
    }
    appliedScrollToPageKeyRef.current = scrollToPageRequest.key;

    if (scrollToPageRequest.marker && container && pageEl && containerRect) {
      const m = scrollToPageRequest.marker;
      const baseSize = pageSizes[scrollToPageRequest.page - 1];
      const markerW = m.width || 0.04;
      const markerH = m.height || 0.025;

      const centerRegionNow = (behavior: ScrollBehavior) => {
        const curContainer = containerRef.current;
        const curPageEl = pageElsRef.current.get(scrollToPageRequest.page);
        if (!curContainer || !curPageEl) return;
        const cRect = curContainer.getBoundingClientRect();
        const pRect = curPageEl.getBoundingClientRect();
        const target = computeCenterRegionScroll({
          scrollLeft: curContainer.scrollLeft,
          scrollTop: curContainer.scrollTop,
          scrollWidth: curContainer.scrollWidth,
          scrollHeight: curContainer.scrollHeight,
          viewportLeft: cRect.left,
          viewportTop: cRect.top,
          viewportWidth: cRect.width,
          viewportHeight: cRect.height,
          pageLeft: pRect.left,
          pageTop: pRect.top,
          pageWidth: pRect.width,
          pageHeight: pRect.height,
          markerX: m.x,
          markerY: m.y,
          markerWidth: markerW,
          markerHeight: markerH,
        });
        if (behavior === "auto") {
          curContainer.scrollLeft = target.left;
          curContainer.scrollTop = target.top;
          savedScrollRef.current = {
            left: curContainer.scrollLeft,
            top: curContainer.scrollTop,
          };
        } else {
          curContainer.scrollTo({
            left: target.left,
            top: target.top,
            behavior,
          });
        }
      };

      if (baseSize) {
        const currentCommittedZoom = committedDisplayZoomRef.current;
        const effectiveCurrentZoom = targetZoomRef.current;
        const nextZoom = computeHighlightAutoZoom({
          currentZoom: effectiveCurrentZoom,
          viewportWidth: containerRect.width,
          viewportHeight: containerRect.height,
          basePageWidth: baseSize.width,
          basePageHeight: baseSize.height,
          regionWidth: markerW,
          regionHeight: markerH,
        });
        if (Math.abs(nextZoom - currentCommittedZoom) > 0.001) {
          if (zoomRafRef.current !== null) {
            window.cancelAnimationFrame(zoomRafRef.current);
            zoomRafRef.current = null;
          }
          if (panRafRef.current !== null) {
            window.cancelAnimationFrame(panRafRef.current);
            panRafRef.current = null;
          }
          pendingAnchorScrollRef.current = null;
          zoomAnchorRef.current = null;
          // Center synchronously inside useLayoutEffect([displayZoom]) once React commits the new page heights
          pendingCenterRegionRef.current = {
            page: scrollToPageRequest.page,
            marker: {
              x: m.x,
              y: m.y,
              width: markerW,
              height: markerH,
            },
            expectedZoom: nextZoom,
          };
          targetZoomRef.current = nextZoom;
          displayZoomRef.current = nextZoom;
          setDisplayZoom(nextZoom);
          setRenderZoom(nextZoom);
          onZoomChange(nextZoom);
          return;
        }
      }

      if (zoomRafRef.current !== null) {
        window.cancelAnimationFrame(zoomRafRef.current);
        zoomRafRef.current = null;
      }
      if (panRafRef.current !== null) {
        window.cancelAnimationFrame(panRafRef.current);
        panRafRef.current = null;
      }
      cancelWheelPanAnimation();
      pendingCenterRegionRef.current = null;
      centerRegionNow(wasActive ? "smooth" : "auto");
      return;
    }
    scrollToPage(scrollToPageRequest.page);
  }, [
    scrollToPageRequest,
    scrollToPage,
    pageSizes,
    onZoomChange,
    isActive,
    drawingId,
  ]);

  // Track most visible page while scrolling continuously
  useEffect(() => {
    const container = containerRef.current;
    if (!container || pageSizes.length === 0) return;

    let pageTimer: number | null = null;
    let settleTimer: number | null = null;
    const isMultiPage = pageSizes.length > 1;
    const updateActivePage = () => {
      pageTimer = null;
      const containerRect = container.getBoundingClientRect();
      const bounds: Array<{ page: number; top: number; height: number }> = [];
      pageElsRef.current.forEach((el, page) => {
        const rect = el.getBoundingClientRect();
        bounds.push({
          page,
          top: rect.top - containerRect.top,
          height: rect.height,
        });
      });
      bounds.sort((a, b) => a.page - b.page);
      const visible = findMostVisiblePage(0, containerRect.height, bounds);
      if (visible !== currentPageRef.current) {
        onPageChange(visible);
      }
    };

    const scheduleDetailRefresh = () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        setViewportEpoch((e) => e + 1);
      }, 240);
    };

    const onScroll = () => {
      if (isActiveRef.current && container.clientHeight > 0) {
        savedScrollRef.current = {
          left: container.scrollLeft,
          top: container.scrollTop,
        };
      }
      if (isMultiPage && pageTimer === null) {
        pageTimer = window.setTimeout(updateActivePage, 100);
      }
      scheduleDetailRefresh();
    };

    container.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", scheduleDetailRefresh);
    return () => {
      container.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", scheduleDetailRefresh);
      if (pageTimer !== null) window.clearTimeout(pageTimer);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
    };
  }, [pageSizes.length, onPageChange]);

  // Non-passive native wheel listener:
  // - Cmd/Ctrl + wheel (or macOS trackpad pinch) zooms smoothly around cursor
  // - Plain 2-finger trackpad / wheel pans freely in 2D (no macOS axis-locking)
  const wheelPanRemainderRef = useRef({ x: 0, y: 0, lastTime: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const isMacPlatform =
      typeof navigator !== "undefined" &&
      /mac/i.test(`${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`);
    const isWinPlatform = isWindowsPlatform();
    const startWheelPanLoop = () => {
      if (wheelPanRafRef.current !== null) return;
      let lastTime = performance.now();
      const tick = (now: number) => {
        wheelPanRafRef.current = null;
        const target = wheelPanTargetRef.current;
        if (!target) return;
        const dtMs = Math.min(64, Math.max(0, now - lastTime));
        lastTime = now;
        const nextLeft = stepSmoothScroll(el.scrollLeft, target.left, dtMs);
        const nextTop = stepSmoothScroll(el.scrollTop, target.top, dtMs);
        el.scrollLeft = nextLeft;
        el.scrollTop = nextTop;
        if (nextLeft === target.left && nextTop === target.top) {
          wheelPanTargetRef.current = null;
          return;
        }
        wheelPanRafRef.current = window.requestAnimationFrame(tick);
      };
      wheelPanRafRef.current = window.requestAnimationFrame(tick);
    };

    const handleWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("[data-floating-menu='true']")) {
        return;
      }
      e.preventDefault();

      if (e.metaKey || e.ctrlKey) {
        cancelWheelPanAnimation();
        pendingCenterRegionRef.current = null;
        zoomAnchorRef.current = captureZoomAnchor(e.clientX, e.clientY);
        const inputMode = detectWheelZoomInputMode(e, isMacPlatform);
        targetZoomRef.current = computeWheelTargetZoom(
          targetZoomRef.current,
          e.deltaY,
          0.25,
          5,
          inputMode,
        );
        startSmoothZoomAnimation();
        return;
      }

      // Free 2D omnidirectional trackpad / wheel panning (bypasses WebKit scroll axis-locking)
      const { dx, dy } = computeWheelPanDelta(e, {
        width: el.clientWidth,
        height: el.clientHeight,
      });
      if (dx === 0 && dy === 0) return;

      const maxScrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
      const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight);

      if (shouldSmoothWindowsWheel(e, isWinPlatform)) {
        const baseLeft = wheelPanTargetRef.current
          ? wheelPanTargetRef.current.left
          : el.scrollLeft;
        const baseTop = wheelPanTargetRef.current
          ? wheelPanTargetRef.current.top
          : el.scrollTop;
        wheelPanTargetRef.current = {
          left: Math.max(0, Math.min(maxScrollLeft, baseLeft + dx)),
          top: Math.max(0, Math.min(maxScrollTop, baseTop + dy)),
        };
        startWheelPanLoop();
        return;
      }

      cancelWheelPanAnimation();
      const now = performance.now();
      const rem = wheelPanRemainderRef.current;
      if (now - rem.lastTime > 120) {
        rem.x = 0;
        rem.y = 0;
      }
      rem.lastTime = now;

      const totalDx = dx + rem.x;
      const totalDy = dy + rem.y;
      const prevLeft = el.scrollLeft;
      const prevTop = el.scrollTop;
      const targetLeft = Math.max(0, Math.min(maxScrollLeft, prevLeft + totalDx));
      const targetTop = Math.max(0, Math.min(maxScrollTop, prevTop + totalDy));

      el.scrollLeft = targetLeft;
      el.scrollTop = targetTop;

      const appliedDx = el.scrollLeft - prevLeft;
      const appliedDy = el.scrollTop - prevTop;
      rem.x = targetLeft <= 0 || targetLeft >= maxScrollLeft ? 0 : totalDx - appliedDx;
      rem.y = targetTop <= 0 || targetTop >= maxScrollTop ? 0 : totalDy - appliedDy;
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", handleWheel);
      cancelWheelPanAnimation();
    };
  }, [cancelWheelPanAnimation, captureZoomAnchor, startSmoothZoomAnimation]);

  // Smooth click-and-drag panning on the PDF viewport
  const runSmoothPan = useCallback(() => {
    panRafRef.current = null;
    const pan = panRef.current;
    const el = containerRef.current;
    if (!pan || !el) return;

    const dx = pan.targetScrollLeft - el.scrollLeft;
    const dy = pan.targetScrollTop - el.scrollTop;

    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
      el.scrollLeft = pan.targetScrollLeft;
      el.scrollTop = pan.targetScrollTop;
      return;
    }

    el.scrollLeft += dx * 0.45;
    el.scrollTop += dy * 0.45;
    panRafRef.current = window.requestAnimationFrame(runSmoothPan);
  }, []);

  const startPanning = (
    el: HTMLDivElement,
    pointerId: number,
    clientX: number,
    clientY: number,
  ) => {
    cancelWheelPanAnimation();
    el.setPointerCapture(pointerId);
    panRef.current = {
      pointerId,
      startClientX: clientX,
      startClientY: clientY,
      startScrollLeft: el.scrollLeft,
      startScrollTop: el.scrollTop,
      targetScrollLeft: el.scrollLeft,
      targetScrollTop: el.scrollTop,
    };
    setIsPanning(true);
  };

  const handleViewportPointerDownCapture = (
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!isMiddleMouseButton(e.button) || !containerRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    startPanning(containerRef.current, e.pointerId, e.clientX, e.clientY);
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      e.button !== 0 ||
      placingDimensionId ||
      pointCapturePage !== null ||
      pointEntrySession !== null ||
      !containerRef.current
    ) {
      return;
    }
    emptyClickRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
    };
    if (viewerTool !== "hand") {
      return;
    }
    startPanning(containerRef.current, e.pointerId, e.clientX, e.clientY);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== e.pointerId) return;
    const dx = e.clientX - pan.startClientX;
    const dy = e.clientY - pan.startClientY;
    pan.targetScrollLeft = Math.max(0, pan.startScrollLeft - dx);
    pan.targetScrollTop = Math.max(0, pan.startScrollTop - dy);
    if (panRafRef.current === null) {
      panRafRef.current = window.requestAnimationFrame(runSmoothPan);
    }
  };

  const stopPanning = (e: React.PointerEvent<HTMLDivElement>) => {
    const clickStart = emptyClickRef.current;
    if (clickStart && clickStart.pointerId === e.pointerId) {
      emptyClickRef.current = null;
      const moved = Math.hypot(
        e.clientX - clickStart.startX,
        e.clientY - clickStart.startY,
      );
      const hasTextSelection =
        viewerTool === "text" &&
        Boolean(window.getSelection()?.toString().trim());
      if (moved < 4 && !placingDimensionId && !hasTextSelection) {
        onClearSelection?.();
      }
    }
    const pan = panRef.current;
    if (!pan || pan.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    panRef.current = null;
    setIsPanning(false);
  };

  const placingDimension = placingDimensionId
    ? dimensions.find((d) => d.id === placingDimensionId) ?? null
    : null;
  const placingLockedPage =
    placingDimension && getAnnotationKind(placingDimension) !== "datum"
      ? getAnnotationPage(placingDimension)
      : null;

  const stepZoom = (delta: number) => {
    const next = Math.min(
      5,
      Math.max(0.25, Math.round((targetZoomRef.current + delta) * 100) / 100),
    );
    const el = containerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      zoomAnchorRef.current = captureZoomAnchor(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
    }
    targetZoomRef.current = next;
    startSmoothZoomAnimation();
  };

  const handleJumpPage = (targetPage: number) => {
    const clamped = Math.min(pageCount, Math.max(1, targetPage));
    onPageChange(clamped);
    scrollToPage(clamped);
  };

  const visibleToolCount =
    2 +
    (annotsetMode === "grid" && !readOnly ? 1 : 0) +
    (annotsetMode === "annotation" && !readOnly && onTogglePointEntry ? 1 : 0) +
    (annotsetMode === "annotation" && !readOnly && onBatchMoveMarkers ? 1 : 0) +
    (annotsetMode === "annotation" && !readOnly && onRunReview ? 1 : 0) +
    (canUseCompare ? 1 : 0);
  const isToolbarCompact = resolveDrawingToolbarCompact({
    toolbarWidth,
    visibleToolCount,
    hasFocusPill: Boolean(activeFocusTarget),
  });

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-neutral-900">
      <div
        ref={toolbarRef}
        className={`flex h-10 min-w-0 shrink-0 items-center justify-between overflow-hidden border-b border-neutral-800 bg-neutral-950/90 text-xs text-neutral-300 ${
          isToolbarCompact ? "gap-1 px-2" : "gap-2 px-3"
        }`}
      >
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            if (displayMenuPos) {
              setDisplayMenuPos(null);
              return;
            }
            const rect = e.currentTarget.getBoundingClientRect();
            setDisplayMenuPos({ x: rect.left, y: rect.bottom + 6 });
          }}
          aria-label={t("viewer.displaySettingsAria")}
          aria-expanded={Boolean(displayMenuPos)}
          title={t("viewer.displaySettingsTitle")}
          className={`relative inline-flex shrink-0 items-center gap-1.5 rounded border py-1 text-[11px] font-medium transition-colors ${
            isToolbarCompact ? "px-1.5" : "px-2"
          } ${
            displayMenuPos || hasCustomPdfDisplaySettings(displaySettings)
              ? "border-neutral-600 bg-neutral-800 text-neutral-100"
              : "border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-neutral-700 hover:bg-neutral-800 hover:text-white"
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {!isToolbarCompact && <span>{t("viewer.display")}</span>}
        </button>

        {displayMenuPos && (
          <FloatingMenu
            x={displayMenuPos.x}
            y={displayMenuPos.y}
            role="dialog"
            aria-label={t("viewer.displaySettingsDialogAria")}
            onPointerDown={(e) => e.stopPropagation()}
            className="w-64 rounded-md border border-neutral-700 bg-neutral-950/95 p-3 text-xs text-neutral-200 shadow-2xl backdrop-blur-md"
          >
            <div className="mb-2.5 flex items-center justify-between border-b border-neutral-800 pb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-300">
                {t("viewer.displaySettingsHeading")}
              </span>
              {hasCustomPdfDisplaySettings(displaySettings) && (
                <button
                  type="button"
                  onClick={resetDisplaySettings}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100"
                >
                  <RotateCcw className="h-3 w-3" />
                  {t("viewer.reset")}
                </button>
              )}
            </div>

            <PdfDisplayControls
              settings={displaySettings}
              onChange={updateDisplaySettings}
              layout="popover"
            />
          </FloatingMenu>
        )}

        <div
          role="group"
          aria-label={t("viewer.toolsGroupAria")}
          className="flex shrink-0 items-center gap-0.5 rounded bg-neutral-900 p-0.5 ring-1 ring-neutral-800"
        >
          <button
            type="button"
            onClick={() => {
              setGridToolOpen(false);
              onSetGridAddAxis?.(null);
              switchViewerTool("hand");
            }}
            aria-label={t("viewer.toolPanAria")}
            aria-pressed={
              viewerTool === "hand" &&
              !gridToolOpen &&
              !gridAddAxis &&
              !pointEntrySession &&
              !batchMoveSession &&
              !reviewSession
            }
            title={t("viewer.toolPanTitle")}
            className={`inline-flex items-center gap-1 rounded py-1 text-[11px] transition-colors ${
              isToolbarCompact ? "px-1.5" : "px-2"
            } ${
              viewerTool === "hand" &&
              !gridToolOpen &&
              !gridAddAxis &&
              !pointEntrySession &&
              !batchMoveSession &&
              !reviewSession
                ? "bg-neutral-700/90 text-white"
                : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
            }`}
          >
            <Hand className="h-3.5 w-3.5" />
            {!isToolbarCompact && (
              <>
                <span className="font-medium">{t("viewer.toolPan")}</span>
                <span className="font-mono text-[10px] opacity-65">C</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setGridToolOpen(false);
              onSetGridAddAxis?.(null);
              switchViewerTool("text");
            }}
            aria-label={t("viewer.toolTextAria")}
            aria-pressed={
              viewerTool === "text" &&
              !gridToolOpen &&
              !gridAddAxis &&
              !pointEntrySession &&
              !batchMoveSession &&
              !reviewSession
            }
            title={t("viewer.toolTextTitle")}
            className={`inline-flex items-center gap-1 rounded py-1 text-[11px] transition-colors ${
              isToolbarCompact ? "px-1.5" : "px-2"
            } ${
              viewerTool === "text" &&
              !gridToolOpen &&
              !gridAddAxis &&
              !pointEntrySession &&
              !batchMoveSession &&
              !reviewSession
                ? "bg-neutral-700/90 text-white"
                : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
            }`}
          >
            <TextCursor className="h-3.5 w-3.5" />
            {!isToolbarCompact && (
              <>
                <span className="font-medium">{t("viewer.toolText")}</span>
                <span className="font-mono text-[10px] opacity-65">V</span>
              </>
            )}
          </button>

          {/* Grid Mode Tool (opens floating Grid sub-toolbar like Points tool) */}
          {annotsetMode === "grid" && !readOnly && (
            <button
              type="button"
              onClick={() => {
                setGridToolOpen((prev) => {
                  const next = !prev;
                  if (!next) onSetGridAddAxis?.(null);
                  return next;
                });
              }}
              aria-pressed={gridToolOpen}
              title={t("annotsetModes.grid")}
              className={`inline-flex items-center gap-1 rounded py-1 text-[11px] transition-colors ${
                isToolbarCompact ? "px-1.5" : "px-2"
              } ${
                gridToolOpen
                  ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/60"
                  : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              {!isToolbarCompact && (
                <span className="font-medium">{t("annotsetModes.grid")}</span>
              )}
            </button>
          )}

          {/* Annotation Mode Tools */}
          {annotsetMode === "annotation" && !readOnly && onTogglePointEntry && (
            <button
              type="button"
              onClick={onTogglePointEntry}
              aria-label={t("viewer.toolPointsAria")}
              aria-pressed={Boolean(pointEntrySession)}
              title={t("viewer.toolPointsTitle")}
              className={`inline-flex items-center gap-1 rounded py-1 text-[11px] transition-colors ${
                isToolbarCompact ? "px-1.5" : "px-2"
              } ${
                pointEntrySession
                  ? "bg-purple-600/30 text-purple-200 ring-1 ring-purple-400/60"
                  : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
              }`}
            >
              <LocateFixed className="h-3.5 w-3.5" />
              {!isToolbarCompact && (
                <>
                  <span className="font-medium">{t("viewer.toolPoints")}</span>
                  <span className="font-mono text-[10px] opacity-65">P</span>
                </>
              )}
            </button>
          )}
          {annotsetMode === "annotation" && !readOnly && onBatchMoveMarkers && (
            <button
              type="button"
              onClick={handleToggleBatchMoveTool}
              aria-label={t("viewer.toolMoveAria")}
              aria-pressed={Boolean(batchMoveSession)}
              title={t("viewer.toolMoveTitle")}
              className={`inline-flex items-center gap-1 rounded py-1 text-[11px] transition-colors ${
                isToolbarCompact ? "px-1.5" : "px-2"
              } ${
                batchMoveSession
                  ? "bg-blue-600/30 text-blue-200 ring-1 ring-blue-400/60"
                  : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
              }`}
            >
              <Move className="h-3.5 w-3.5" />
              {!isToolbarCompact && (
                <>
                  <span className="font-medium">{t("viewer.toolMove")}</span>
                  <span className="font-mono text-[10px] opacity-65">M</span>
                </>
              )}
            </button>
          )}
          {annotsetMode === "annotation" && !readOnly && onRunReview && (
            <button
              type="button"
              onClick={handleToggleReviewTool}
              aria-label={t("viewer.toolReviewAria")}
              aria-pressed={Boolean(reviewSession)}
              title={t("viewer.toolReviewTitle")}
              className={`inline-flex items-center gap-1 rounded py-1 text-[11px] transition-colors ${
                isToolbarCompact ? "px-1.5" : "px-2"
              } ${
                reviewSession
                  ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/60"
                  : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
              }`}
            >
              <ScanSearch className="h-3.5 w-3.5" />
              {!isToolbarCompact && (
                <span className="font-medium">{t("viewer.toolReview")}</span>
              )}
              {reviewCount > 0 && (
                <span className="rounded-full bg-amber-500/25 px-1 font-mono text-[9px] font-semibold text-amber-300">
                  {reviewCount}
                </span>
              )}
              {!isToolbarCompact && (
                <span className="font-mono text-[10px] opacity-65">K</span>
              )}
            </button>
          )}
          {canUseCompare && (
            <button
              ref={compareButtonRef}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (compareMenuPos) {
                  setCompareMenuPos(null);
                } else {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setCompareMenuPos({ x: rect.left, y: rect.bottom + 6 });
                }
              }}
              aria-label={t("viewer.toolCompareAria")}
              aria-expanded={Boolean(compareMenuPos)}
              title={t("viewer.toolCompareTitle")}
              className={`inline-flex items-center gap-1 rounded py-1 text-[11px] transition-colors ${
                isToolbarCompact ? "px-1.5" : "px-2"
              } ${
                compareMenuPos
                  ? "bg-blue-600/25 text-blue-200 ring-1 ring-blue-400/60"
                  : "text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200"
              }`}
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
              {!isToolbarCompact && (
                <>
                  <span className="font-medium">{t("viewer.toolCompare")}</span>
                  <span className="font-mono text-[10px] opacity-65">L</span>
                </>
              )}
            </button>
          )}
        </div>

        {canUseCompare && compareMenuPos && onStartCompare && (
          <FloatingMenu
            x={compareMenuPos.x}
            y={compareMenuPos.y}
            role="menu"
            aria-label={t("viewer.compareMenuAria")}
            onPointerDown={(e) => e.stopPropagation()}
            className="w-80 rounded-md border border-neutral-700 bg-neutral-950/95 p-1.5 text-xs text-neutral-200 shadow-2xl backdrop-blur-md"
          >
            <div className="mb-1 flex items-center justify-between border-b border-neutral-800 px-2 py-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                {t("viewer.compareMenuHeading")}
              </span>
              <span className="font-mono text-[10px] text-neutral-500">
                {compareAnnotsetOptions.length}
              </span>
            </div>
            {compareDrawingGroups.length === 0 ? (
              <div className="px-2.5 py-3 text-[11px] leading-relaxed text-neutral-500">
                {t("viewer.compareEmpty")}
              </div>
            ) : (
              <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto py-0.5">
                {compareDrawingGroups.map((group) => (
                  <div
                    key={group.drawingId}
                    className="rounded border border-neutral-800/80 bg-neutral-900/40 p-1"
                  >
                    <div className="px-1.5 py-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="min-w-0 truncate font-mono text-[11px] font-semibold text-neutral-100">
                          {group.versionLabel}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {group.isLatestDrawing && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-[1px] text-[9px] font-medium text-amber-300 ring-1 ring-amber-500/40">
                              <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                              {t("drawings.latest")}
                            </span>
                          )}
                          {group.isCurrentDrawing && (
                            <span className="inline-flex items-center rounded-full bg-neutral-800 px-1.5 py-[1px] text-[9px] font-medium text-neutral-300 ring-1 ring-neutral-700">
                              {t("compare.currentLabel")}
                            </span>
                          )}
                        </div>
                      </div>
                      {group.drawingVersion && (
                        <div
                          title={group.filename}
                          className="mt-0.5 truncate font-mono text-[10px] text-neutral-500"
                        >
                          {group.filename}
                        </div>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-col gap-0.5 pl-2">
                      {group.annotsets.map((opt) => (
                        <button
                          key={`${opt.drawingId}:${opt.annotsetId}`}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setCompareMenuPos(null);
                            onStartCompare(opt.drawingId, opt.annotsetId);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition-colors hover:bg-neutral-800"
                        >
                          <span className="min-w-0 flex-1 truncate text-[11px] text-neutral-200">
                            {opt.annotsetLabel}
                          </span>
                          <span className="shrink-0 rounded bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] text-neutral-400 ring-1 ring-neutral-800">
                            {opt.annotationCount}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </FloatingMenu>
        )}

        <div className="flex shrink-0 items-center gap-1.5">
          <div className="flex shrink-0 items-center gap-1 rounded bg-neutral-900 px-1 py-0.5 ring-1 ring-neutral-800">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => handleJumpPage(currentPage - 1)}
              aria-label={t("viewer.previousPage")}
              title={t("viewer.previousPage")}
              className="rounded p-1 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:text-neutral-600"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[52px] whitespace-nowrap text-center font-mono text-[11px] text-neutral-300">
              {t("viewer.pageCounter", { current: currentPage, total: pageCount })}
            </span>
            <button
              type="button"
              disabled={currentPage >= pageCount}
              onClick={() => handleJumpPage(currentPage + 1)}
              aria-label={t("viewer.nextPage")}
              title={t("viewer.nextPage")}
              className="rounded p-1 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:text-neutral-600"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {activeFocusTarget && (
            <span className="max-w-[140px] truncate rounded border border-blue-500/40 bg-blue-500/10 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">
              {((focusIndex ?? 0) % focusTargets.length) + 1}/{focusTargets.length}
              {" · "}
              {activeFocusTarget.label}
            </span>
          )}

          <div className="flex items-center gap-1 rounded bg-neutral-900 px-1 py-0.5 ring-1 ring-neutral-800">
            <button
              type="button"
              disabled={focusTargets.length === 0}
              onClick={handleCycleFocus}
              aria-label={t("measurement.detailSidebar.cycleFocus")}
              title={t("measurement.detailSidebar.cycleFocus")}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:text-neutral-600"
            >
              <Focus
                className={`h-3.5 w-3.5 ${
                  focusIndex !== null && focusTargets.length > 0
                    ? "text-blue-400"
                    : ""
                }`}
              />
              {!isToolbarCompact && (
                <span className="font-mono text-[10px] opacity-65">F</span>
              )}
            </button>
            <button
              type="button"
              disabled={displayZoom <= 0.25}
              onClick={() => stepZoom(-0.25)}
              aria-label={t("viewer.zoomOut")}
              title={t("viewer.zoomOut")}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:text-neutral-600"
            >
              <ZoomOut className="h-3.5 w-3.5" />
              {!isToolbarCompact && (
                <span className="font-mono text-[10px] opacity-65">Q</span>
              )}
            </button>
            <span className="min-w-[40px] text-center font-mono text-[11px] text-neutral-300">
              {Math.round(displayZoom * 100)}%
            </span>
            <button
              type="button"
              disabled={displayZoom >= 5}
              onClick={() => stepZoom(0.25)}
              aria-label={t("viewer.zoomIn")}
              title={t("viewer.zoomIn")}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:text-neutral-600"
            >
              <ZoomIn className="h-3.5 w-3.5" />
              {!isToolbarCompact && (
                <span className="font-mono text-[10px] opacity-65">E</span>
              )}
            </button>
            <button
              type="button"
              onClick={handleFitToView}
              aria-label={t("viewer.fitToViewport")}
              title={t("viewer.fitToViewport")}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] hover:bg-neutral-800"
            >
              <Maximize2 className="h-3 w-3" />
              {!isToolbarCompact && (
                <>
                  <span>{t("viewer.fit")}</span>
                  <span className="font-mono text-[10px] opacity-65">R</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {annotsetMode === "grid" && gridToolOpen && !readOnly && (
        <div className="pointer-events-auto absolute left-1/2 top-12 z-30 w-max max-w-[calc(100%-24px)] -translate-x-1/2 rounded-lg border border-neutral-700/90 bg-neutral-950/95 px-3 py-2 text-xs shadow-2xl backdrop-blur-md">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-300 ring-1 ring-amber-500/40">
              {t("annotsetModes.grid")} · P{currentPage}
            </span>

            <button
              type="button"
              onClick={() =>
                onSetGridAddAxis?.(gridAddAxis === "x" ? null : "x")
              }
              aria-pressed={gridAddAxis === "x"}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                gridAddAxis === "x"
                  ? "bg-blue-600 text-white"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white"
              }`}
            >
              <MoveVertical className="h-3.5 w-3.5" />
              <span>{t("gridMode.addXLine")}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onSetGridAddAxis?.(gridAddAxis === "y" ? null : "y")
              }
              aria-pressed={gridAddAxis === "y"}
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                gridAddAxis === "y"
                  ? "bg-blue-600 text-white"
                  : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white"
              }`}
            >
              <MoveHorizontal className="h-3.5 w-3.5" />
              <span>{t("gridMode.addYLine")}</span>
            </button>

            <span className="mx-0.5 h-4 w-px bg-neutral-800" />

            {onAutoGridCurrentPage && (
              <button
                type="button"
                onClick={() => {
                  onSetGridAddAxis?.(null);
                  onAutoGridCurrentPage();
                }}
                className="inline-flex items-center gap-1 rounded bg-neutral-800 px-2 py-1 text-[11px] font-medium text-neutral-200 transition-colors hover:bg-neutral-700 hover:text-white"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                <span>{t("gridMode.autoGridCurrent", { page: currentPage })}</span>
              </button>
            )}

            {onAutoGridAllPages && pageCount > 1 && (
              <button
                type="button"
                onClick={() => {
                  onSetGridAddAxis?.(null);
                  onAutoGridAllPages();
                }}
                className="inline-flex items-center gap-1 rounded bg-neutral-800 px-2 py-1 text-[11px] font-medium text-neutral-200 transition-colors hover:bg-neutral-700 hover:text-white"
              >
                <Layers className="h-3.5 w-3.5 text-amber-400" />
                <span>{t("gridMode.autoGridAll")}</span>
              </button>
            )}

            <button
              type="button"
              aria-label={t("viewer.cancel")}
              onClick={() => {
                onCancelGridAddAxis?.();
                setGridToolOpen(false);
              }}
              className="ml-1 inline-flex items-center justify-center rounded p-1 text-neutral-400 hover:bg-neutral-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {gridAddAxis && (
            <div className="mt-1.5 border-t border-neutral-800/80 pt-1 font-mono text-[10px] text-blue-300">
              {gridAddAxis === "x"
                ? t("gridMode.placeXBanner")
                : t("gridMode.placeYBanner")}
            </div>
          )}
        </div>
      )}

      {pointEntrySession && (() => {
        const cal = pointEntrySession.calibration;
        const pagePointNames = dimensions
          .filter((d) => getAnnotationKind(d) === "point")
          .map((d) => d.name);
        const isDuplicateNextId = hasPointIdCollisionOnPage(
          pointEntrySession.nextId,
          pagePointNames,
        );
        const sessionPageSize = pageSizes[pointEntrySession.page - 1];
        const sessionPageAspect =
          sessionPageSize && sessionPageSize.height > 0
            ? sessionPageSize.width / sessionPageSize.height
            : undefined;
        const hoverCoords = pointEntryHoverPos
          ? computeCalibratedPointCoords(
              pointEntryHoverPos.x,
              pointEntryHoverPos.y,
              cal,
              sessionPageAspect,
            )
          : null;
        const pickHint: Record<PointEntryPickMode, string> = {
          x_zero: t("viewer.pointPickXZeroHint"),
          y_zero: t("viewer.pointPickYZeroHint"),
          anchor: t("viewer.pointPickAnchorHint"),
          place: t("viewer.pointPickPlaceHint", { page: pointEntrySession.page }),
        };
        const handleAnchorFormula = (
          e: React.KeyboardEvent<HTMLInputElement>,
          field: "anchorValX" | "anchorValY",
          value: string,
        ) => {
          if (
            e.nativeEvent.isComposing ||
            e.key !== "Enter" ||
            e.metaKey ||
            e.ctrlKey ||
            e.altKey
          ) {
            return;
          }
          const res = evaluateFormulaInput(value);
          if (res !== null) {
            e.preventDefault();
            onUpdatePointEntryCalibration?.({ [field]: res });
          }
        };
        return (
          <div className="pointer-events-auto absolute left-1/2 top-12 z-30 w-max max-w-[calc(100%-24px)] -translate-x-1/2 rounded-lg border border-neutral-700/90 bg-neutral-950/95 px-3 py-2 text-xs shadow-2xl backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded bg-purple-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-purple-300 ring-1 ring-purple-500/40">
                {t("viewer.pointsBadge", { page: pointEntrySession.page })}
              </span>

              <button
                type="button"
                onClick={() => {
                  if (cal.xZero !== null) {
                    onUpdatePointEntryCalibration?.({ xZero: null });
                  }
                  onUpdatePointEntry?.({ pickMode: "x_zero" });
                }}
                title={
                  cal.xZero !== null
                    ? t("viewer.pointXZeroClearTitle")
                    : t("viewer.pointXZeroMarkTitle")
                }
                className={`group inline-flex items-center gap-1 rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                  pointEntrySession.pickMode === "x_zero"
                    ? "bg-sky-600 text-white"
                    : cal.xZero !== null
                      ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/40 hover:bg-rose-500/20 hover:text-rose-200 hover:ring-rose-500/40"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white"
                }`}
              >
                <span>X=0</span>
                {cal.xZero !== null && (
                  <>
                    <Check className="h-3 w-3 group-hover:hidden" />
                    <X className="hidden h-3 w-3 group-hover:block" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (cal.yZero !== null) {
                    onUpdatePointEntryCalibration?.({ yZero: null });
                  }
                  onUpdatePointEntry?.({ pickMode: "y_zero" });
                }}
                title={
                  cal.yZero !== null
                    ? t("viewer.pointYZeroClearTitle")
                    : t("viewer.pointYZeroMarkTitle")
                }
                className={`group inline-flex items-center gap-1 rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                  pointEntrySession.pickMode === "y_zero"
                    ? "bg-emerald-600 text-white"
                    : cal.yZero !== null
                      ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-rose-500/20 hover:text-rose-200 hover:ring-rose-500/40"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white"
                }`}
              >
                <span>Y=0</span>
                {cal.yZero !== null && (
                  <>
                    <Check className="h-3 w-3 group-hover:hidden" />
                    <X className="hidden h-3 w-3 group-hover:block" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (cal.anchorX !== null || cal.anchorY !== null) {
                    onUpdatePointEntryCalibration?.({
                      anchorX: null,
                      anchorY: null,
                    });
                  }
                  onUpdatePointEntry?.({ pickMode: "anchor" });
                }}
                title={
                  cal.anchorX !== null
                    ? t("viewer.pointAnchorClearTitle")
                    : t("viewer.pointAnchorMarkTitle")
                }
                className={`group inline-flex items-center gap-1 rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                  pointEntrySession.pickMode === "anchor"
                    ? "bg-amber-600 text-white"
                    : cal.anchorX !== null
                      ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40 hover:bg-rose-500/20 hover:text-rose-200 hover:ring-rose-500/40"
                      : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white"
                }`}
              >
                <Crosshair className="h-3 w-3" />
                <span>{t("viewer.pointAnchor")}</span>
                {cal.anchorX !== null && (
                  <>
                    <Check className="h-3 w-3 group-hover:hidden" />
                    <X className="hidden h-3 w-3 group-hover:block" />
                  </>
                )}
              </button>

              <div className="flex items-center gap-1">
                <span className="font-mono text-[10px] text-neutral-500">X</span>
                <input
                  type="text"
                  value={cal.anchorValX}
                  placeholder={t("viewer.pointRefXPlaceholder")}
                  title={t("viewer.pointRefXTitle")}
                  onKeyDown={(e) =>
                    handleAnchorFormula(e, "anchorValX", cal.anchorValX)
                  }
                  onChange={(e) =>
                    onUpdatePointEntryCalibration?.({
                      anchorValX: e.target.value,
                    })
                  }
                  className="w-16 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[11px] text-neutral-100 placeholder:text-neutral-600 focus:border-amber-400 focus:outline-none"
                />
                <span className="font-mono text-[10px] text-neutral-500">Y</span>
                <input
                  type="text"
                  value={cal.anchorValY}
                  placeholder={t("viewer.pointRefYPlaceholder")}
                  title={t("viewer.pointRefYTitle")}
                  onKeyDown={(e) =>
                    handleAnchorFormula(e, "anchorValY", cal.anchorValY)
                  }
                  onChange={(e) =>
                    onUpdatePointEntryCalibration?.({
                      anchorValY: e.target.value,
                    })
                  }
                  className="w-16 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-mono text-[11px] text-neutral-100 placeholder:text-neutral-600 focus:border-amber-400 focus:outline-none"
                />
              </div>

              {(onCopyPointEntryCalibration || onPastePointEntryCalibration) && (
                <div className="flex items-center gap-1">
                  {onCopyPointEntryCalibration && (
                    <button
                      type="button"
                      disabled={
                        cal.xZero === null &&
                        cal.yZero === null &&
                        cal.anchorX === null
                      }
                      onClick={onCopyPointEntryCalibration}
                      aria-label={t("viewer.pointCopyCalibrationAria")}
                      title={t("viewer.pointCopyCalibrationTitle")}
                      className="inline-flex items-center justify-center rounded border border-neutral-800 bg-neutral-900 p-1 text-neutral-300 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {onPastePointEntryCalibration && (
                    <button
                      type="button"
                      disabled={!hasCopiedPointEntryCalibration}
                      onClick={onPastePointEntryCalibration}
                      aria-label={t("viewer.pointPasteCalibrationAria")}
                      title={
                        hasCopiedPointEntryCalibration
                          ? t("viewer.pointPasteCalibrationTitle")
                          : t("viewer.pointPasteCalibrationDisabledTitle")
                      }
                      className="inline-flex items-center justify-center rounded border border-neutral-800 bg-neutral-900 p-1 text-neutral-300 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {onRecalculatePointGroupCoords && (() => {
                    const hasAnyAxisReady =
                      (cal.xZero !== null &&
                        cal.anchorX !== null &&
                        cal.anchorValX.trim() !== "") ||
                      (cal.yZero !== null &&
                        cal.anchorY !== null &&
                        cal.anchorValY.trim() !== "");
                    const canRecalc =
                      pointEntrySession.groupId !== null && hasAnyAxisReady;
                    return (
                      <button
                        type="button"
                        disabled={!canRecalc}
                        onClick={onRecalculatePointGroupCoords}
                        aria-label={t("viewer.pointRecalcAria")}
                        title={
                          canRecalc
                            ? t("viewer.pointRecalcTitle")
                            : pointEntrySession.groupId === null
                              ? t("viewer.pointRecalcNoGroupTitle")
                              : t("viewer.pointRecalcIncompleteTitle")
                        }
                        className="inline-flex items-center gap-1 rounded border border-neutral-800 bg-neutral-900 px-1.5 py-1 text-[11px] font-medium text-neutral-300 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>{t("viewer.pointRecalc")}</span>
                      </button>
                    );
                  })()}
                </div>
              )}

              <div className="mx-0.5 h-4 w-px bg-neutral-800" />

              <button
                type="button"
                onClick={() => onUpdatePointEntry?.({ pickMode: "place" })}
                title={t("viewer.pointPlaceTitle")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                  pointEntrySession.pickMode === "place"
                    ? "bg-purple-600 text-white"
                    : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white"
                }`}
              >
                <LocateFixed className="h-3 w-3" />
                <span>{t("viewer.pointPlace")}</span>
              </button>

              <div className="flex items-center gap-1">
                <span className="font-mono text-[10px] text-neutral-500">
                  ID
                </span>
                <input
                  type="text"
                  value={pointEntrySession.nextId}
                  placeholder="F1"
                  title={
                    isDuplicateNextId
                      ? t("viewer.pointIdDuplicateTitle", {
                          id: pointEntrySession.nextId.trim(),
                          page: pointEntrySession.page,
                        })
                      : t("viewer.pointIdTitle")
                  }
                  onChange={(e) =>
                    onUpdatePointEntry?.({ nextId: e.target.value })
                  }
                  className={`w-16 rounded border bg-neutral-900 px-1.5 py-0.5 font-mono text-[11px] placeholder:text-neutral-600 focus:outline-none ${
                    isDuplicateNextId
                      ? "border-rose-500 text-rose-200 focus:border-rose-400"
                      : "border-neutral-700 text-purple-100 focus:border-purple-400"
                  }`}
                />
              </div>

              {pointEntrySession.placedCount > 0 ||
              pointEntrySession.groupId !== null ? (
                <button
                  type="button"
                  onClick={onClosePointEntry}
                  title={t("viewer.pointDoneTitle")}
                  className="ml-1 inline-flex items-center gap-1 rounded bg-neutral-100 px-2 py-1 text-[11px] font-medium text-neutral-950 transition-colors hover:bg-white"
                >
                  <Check className="h-3 w-3" />
                  <span>{t("viewer.done")}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClosePointEntry}
                  title={t("viewer.pointCancelTitle")}
                  className="ml-1 inline-flex items-center gap-1 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] font-medium text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white"
                >
                  <X className="h-3 w-3" />
                  <span>{t("viewer.cancel")}</span>
                </button>
              )}
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-3 border-t border-neutral-800/80 pt-1 text-[10px]">
              <span className="text-neutral-400">
                {pickHint[pointEntrySession.pickMode]}
              </span>
              <div className="flex shrink-0 items-center gap-2 font-mono">
                {hoverCoords && (hoverCoords.x || hoverCoords.y) && (
                  <span className="text-purple-300">
                    X:{hoverCoords.x || "—"} Y:{hoverCoords.y || "—"}
                  </span>
                )}
                {pointEntrySession.placedCount > 0 && (
                  <span className="rounded bg-purple-500/15 px-1.5 py-[1px] text-purple-200">
                    +{pointEntrySession.placedCount}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {pointCapturePage !== null && pointCaptureStep !== null && (() => {
        const capturedFields = new Set(pointCaptureRegions.map((r) => r.field));
        const stepLabels: Record<PointCaptureField, string> = {
          id: "ID",
          x: "X",
          y: "Y",
          z: "Z",
        };
        const stepPrompts: Record<PointCaptureField, string> = {
          id: t("viewer.captureSelectId"),
          x: t("viewer.captureSelectX"),
          y: t("viewer.captureSelectY"),
          z: t("viewer.captureSelectZ"),
        };
        const isLastStep = pointCaptureStep === "z";
        return (
          <div className="z-30 flex items-center justify-between gap-2 border-b border-purple-500/40 bg-purple-600/20 px-4 py-2 text-xs font-medium text-purple-100">
            <div className="flex min-w-0 items-center gap-2.5">
              <ScanText className="h-4 w-4 shrink-0 text-purple-300" />
              <div className="flex shrink-0 items-center gap-1 font-mono text-[10px]">
                {POINT_CAPTURE_STEPS.map((step, i) => {
                  const active = step === pointCaptureStep;
                  const done = capturedFields.has(step);
                  return (
                    <span key={step} className="inline-flex items-center gap-1">
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold transition-colors ${
                          active
                            ? "bg-purple-500 text-white ring-1 ring-purple-300"
                            : done
                              ? "bg-purple-500/30 text-purple-100 ring-1 ring-purple-400/50"
                              : "bg-neutral-900/70 text-purple-300/60"
                        }`}
                      >
                        {stepLabels[step]}
                        {done ? "✓" : ""}
                      </span>
                      {i < POINT_CAPTURE_STEPS.length - 1 && (
                        <span className="text-purple-400/60">→</span>
                      )}
                    </span>
                  );
                })}
              </div>
              <span className="truncate text-purple-100/90">
                {t(
                  isLastStep
                    ? "viewer.captureBarLastStep"
                    : "viewer.captureBarStep",
                  {
                    prompt: stepPrompts[pointCaptureStep],
                    page: pointCapturePage,
                  },
                )}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={
                  isLastStep ? onApplyPointCapture : onAdvancePointCaptureStep
                }
                className="inline-flex items-center gap-1 rounded bg-purple-600 px-2.5 py-0.5 text-white transition-colors hover:bg-purple-500"
              >
                <Check className="h-3.5 w-3.5" />
                {isLastStep ? t("viewer.captureApply") : t("viewer.captureNext")}
              </button>
              <button
                type="button"
                onClick={onCancelPointCapture}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-purple-200 hover:bg-purple-500/30 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                {t("viewer.cancel")}
              </button>
            </div>
          </div>
        );
      })()}

      {reviewSession && onRunReview && (
        <div className="pointer-events-auto absolute left-1/2 top-12 z-30 flex w-max max-w-[calc(100%-24px)] -translate-x-1/2 flex-col gap-1.5 rounded-lg border border-neutral-700/90 bg-neutral-950/95 px-3 py-1.5 text-xs shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-2">
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/40">
              {t("viewer.reviewBadge")}
            </span>
            <span className="font-mono text-[11px] text-neutral-200">
              {t("viewer.selectedCount", {
                count: reviewSession.selectedIds.length,
              })}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={reviewRunning || reviewSession.selectedIds.length === 0}
                onClick={() => {
                  const ids = [...reviewSession.selectedIds];
                  setReviewSession({ selectedIds: [] });
                  setManualReviewOpen(false);
                  void onRunReview(ids);
                }}
                className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ScanSearch className="h-3 w-3" />
                {reviewRunning ? t("viewer.reviewing") : t("viewer.autoReview")}
              </button>
              <button
                type="button"
                disabled={reviewRunning || eligibleReviewIdsSet.size === 0}
                onClick={() => {
                  setReviewSession({ selectedIds: [] });
                  setManualReviewOpen(false);
                  void onRunReview("all");
                }}
                className="inline-flex items-center gap-1 rounded border border-neutral-700 bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-neutral-100 transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("viewer.autoReviewAll", { count: eligibleReviewIdsSet.size })}
              </button>
              {onAddManualReview && (
                <button
                  type="button"
                  disabled={reviewSession.selectedIds.length === 0}
                  onClick={() => setManualReviewOpen((open) => !open)}
                  title={t("viewer.manualReviewTitle")}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    manualReviewOpen
                      ? "border-blue-500/70 bg-blue-500/20 text-blue-200"
                      : "border-neutral-700 bg-neutral-900 text-neutral-100 hover:bg-neutral-800"
                  }`}
                >
                  <MessageSquarePlus className="h-3 w-3" />
                  {t("viewer.manualReview")}
                </button>
              )}
              {autoReviewCount > 0 && onClearAutoReview && (
                <button
                  type="button"
                  disabled={reviewRunning}
                  onClick={() => onClearAutoReview()}
                  title={t("viewer.clearAutoReviewTitle")}
                  className="inline-flex items-center gap-1 rounded border border-neutral-700 bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-neutral-300 transition-colors hover:border-rose-500/50 hover:bg-rose-950/60 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 className="h-3 w-3" />
                  {t("viewer.clearAutoReview", { count: autoReviewCount })}
                </button>
              )}
              <button
                type="button"
                onClick={() => setReviewSession(null)}
                className="inline-flex items-center gap-1 rounded bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-950 transition-colors hover:bg-white"
              >
                <Check className="h-3 w-3" />
                {t("viewer.done")}
              </button>
            </div>
          </div>

          {manualReviewOpen && onAddManualReview && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const text = manualReviewDraft.trim();
                if (!text || reviewSession.selectedIds.length === 0) return;
                onAddManualReview(reviewSession.selectedIds, text);
                setManualReviewDraft("");
                setManualReviewOpen(false);
                setReviewSession({ selectedIds: [] });
              }}
              className="flex items-center gap-1.5 border-t border-neutral-800 pt-1.5"
            >
              <input
                ref={manualReviewInputRef}
                type="text"
                value={manualReviewDraft}
                onChange={(e) => setManualReviewDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setManualReviewOpen(false);
                  }
                }}
                placeholder={t("viewer.manualReviewPlaceholder")}
                className="min-w-[260px] flex-1 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-100 placeholder:text-neutral-500 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={
                  !manualReviewDraft.trim() ||
                  reviewSession.selectedIds.length === 0
                }
                className="rounded bg-neutral-100 px-2.5 py-1 text-[11px] font-medium text-neutral-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("viewer.apply")}
              </button>
              <button
                type="button"
                onClick={() => setManualReviewOpen(false)}
                className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-neutral-300 transition-colors hover:bg-neutral-800"
              >
                {t("viewer.cancel")}
              </button>
            </form>
          )}
        </div>
      )}

      {batchMoveSession && (
        <div className="pointer-events-auto absolute left-1/2 top-12 z-30 flex w-max max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2.5 rounded-lg border border-neutral-700/90 bg-neutral-950/95 px-3 py-1.5 text-xs shadow-2xl backdrop-blur-md">
          <span className="rounded bg-blue-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-300 ring-1 ring-blue-500/40">
            {batchMoveSession.phase === "select"
              ? t("viewer.moveSelectBadge")
              : t("viewer.moveDragBadge")}
          </span>
          <span className="font-mono text-[11px] text-neutral-200">
            {t("viewer.selectedCount", {
              count: batchMoveSession.selectedIds.length,
            })}
          </span>
          <span className="text-[11px] text-neutral-400">
            {batchMoveSession.phase === "select"
              ? t("viewer.moveSelectHint")
              : t("viewer.moveDragHint")}
          </span>
          <div className="flex items-center gap-1.5">
            {batchMoveSession.phase === "select" ? (
              <button
                type="button"
                disabled={batchMoveSession.selectedIds.length === 0}
                onClick={() =>
                  setBatchMoveSession((prev) =>
                    prev && prev.selectedIds.length > 0
                      ? { ...prev, phase: "move" }
                      : prev,
                  )
                }
                className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Check className="h-3 w-3" />
                {t("viewer.confirmSpace")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setBatchMoveSession((prev) =>
                    prev ? { ...prev, phase: "select" } : null,
                  )
                }
                className="rounded border border-neutral-700 bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-neutral-200 transition-colors hover:bg-neutral-800"
              >
                {t("viewer.reselect")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setBatchMoveSession(null)}
              className="inline-flex items-center gap-1 rounded bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-950 transition-colors hover:bg-white"
            >
              <Check className="h-3 w-3" />
              {t("viewer.done")}
            </button>
          </div>
        </div>
      )}

      {placingDimension && (
        <div className="z-30 flex items-center justify-between border-b border-blue-500/40 bg-blue-600/20 px-4 py-2 text-xs font-medium text-blue-100">
          <div className="flex items-center gap-2">
            <Crosshair className="h-4 w-4 text-blue-400" />
            <span>
              {t("viewer.placingPrompt", {
                location:
                  placingLockedPage !== null
                    ? t("viewer.placingOnPage", { page: placingLockedPage })
                    : t("viewer.placingOnDrawing"),
                target: placingDimension.name.trim()
                  ? t("viewer.placingTargetId", {
                      id: placingDimension.name.trim(),
                    })
                  : t("viewer.placingTargetNew"),
              })}
            </span>
          </div>
          <button
            type="button"
            onClick={onCancelPlacing}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-blue-200 hover:bg-blue-500/30 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
            {t("viewer.cancel")}
          </button>
        </div>
      )}

      {renderError && (
        <div className="border-b border-rose-500/40 bg-rose-950/80 px-4 py-2 text-xs text-rose-200">
          {renderError}
        </div>
      )}

      <div
        ref={containerRef}
        style={{ overflowAnchor: "none" }}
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
        onMouseDown={(e) => {
          if (viewerTool === "hand" || placingDimensionId) {
            e.preventDefault();
          }
        }}
        onPointerDownCapture={handleViewportPointerDownCapture}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={(e) => {
          lastPointerPosRef.current = {
            x: e.clientX,
            y: e.clientY,
          };
          handleViewportPointerMove(e);
        }}
        onPointerLeave={() => {
          lastPointerPosRef.current = null;
        }}
        onPointerUp={stopPanning}
        onPointerCancel={stopPanning}
        className={`flex-1 overflow-auto overscroll-none p-6 ${resolvePdfViewportCursorClass(
          {
            isPanning,
            isCrosshairMode: Boolean(
              placingDimensionId ||
                pointCapturePage !== null ||
                pointEntrySession !== null,
            ),
            viewerTool,
          },
        )}`}
      >
        {isDraft && (!pdfBytes || pageCount === 0) && !pdfDoc && drawingId ? (
          <div className="flex h-full items-center justify-center p-8">
            <div className="flex max-w-md flex-col items-center gap-4 rounded-xl border border-border-subtle bg-surface-chrome/90 p-6 text-center shadow-2xl">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-control bg-surface-raised text-ink-secondary">
                  <FileText className="h-5 w-5" />
                </span>
                <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-amber-300 ring-1 ring-amber-500/40">
                  {t("drawings.draftBadge")}
                </span>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-ink-primary">
                  {t("viewer.draftEmptyTitle")}
                </h3>
                <p className="text-xs leading-relaxed text-ink-muted">
                  {t("viewer.draftEmptyDescription")}
                </p>
              </div>
              <div className="w-full space-y-2 rounded-lg border border-border-subtle bg-surface-canvas/70 p-3 text-left text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">
                    {t("drawings.draftIdLabel")}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <code className="font-mono text-ink-primary">
                      {drawingId}
                    </code>
                    <button
                      type="button"
                      title={t("drawings.copyDraftId")}
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(drawingId)
                          .then(() => {
                            setCopiedDraftId(true);
                            window.setTimeout(
                              () => setCopiedDraftId(false),
                              1500,
                            );
                          });
                      }}
                      className="rounded p-1 text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
                    >
                      {copiedDraftId ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">
                    {t("drawings.mcpEndpointLabel")}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-ink-secondary">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        mcpEndpointUrl ? "bg-emerald-400" : "bg-neutral-500"
                      }`}
                    />
                    {mcpEndpointUrl ?? "127.0.0.1:47891/mcp"}
                  </span>
                </div>
              </div>
              {onAttachPdf && !readOnly && (
                <button
                  type="button"
                  onClick={() => onAttachPdf(drawingId)}
                  className="inline-flex items-center gap-2 rounded-md bg-ink-primary px-3.5 py-2 text-xs font-medium text-surface-canvas transition-opacity hover:opacity-90"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {t("drawings.attach2dPdf")}
                </button>
              )}
            </div>
          </div>
        ) : (
        <div className="mx-auto flex w-fit flex-col items-center gap-6">
          {pdfDoc &&
            pageSizes.map((size, idx) => (
              <PdfPageItem
                key={idx + 1}
                pdfDoc={pdfDoc}
                pageNumber={idx + 1}
                baseSize={size}
                displayZoom={displayZoom}
                renderZoom={renderZoom}
                viewportEpoch={viewportEpoch}
                viewerTool={viewerTool}
                drawingId={drawingId}
                dimensions={dimensions}
                selectedDimensionId={selectedDimensionId}
                selectedDimensionIds={selectedDimensionIds}
                editingDimensionId={editingDimensionId}
                placingDimensionId={
                  placingLockedPage === null || idx + 1 === placingLockedPage
                    ? placingDimensionId
                    : null
                }
                captureMode={pointCapturePage === idx + 1}
                captureRegions={
                  pointCapturePage === idx + 1 && pointCaptureRegions.length > 0
                    ? pointCaptureRegions.filter((r) => r.page === idx + 1)
                    : EMPTY_CAPTURE_REGIONS
                }
                pointEntryActive={pointEntrySession?.page === idx + 1}
                pointEntryCalibration={
                  pointEntrySession?.page === idx + 1
                    ? pointEntrySession.calibration
                    : null
                }
                batchMovePhase={
                  batchMoveSession?.phase ?? (reviewSession ? "select" : null)
                }
                batchMoveSelectedIds={
                  batchMoveSession?.selectedIds ??
                  reviewSession?.selectedIds ??
                  EMPTY_SELECTED_IDS
                }
                displaySettings={displaySettings}
                onToggleBatchMoveIds={handleToggleBatchMoveIds}
                onBatchMoveMarkers={
                  batchMoveSession ? onBatchMoveMarkers : undefined
                }
                scrollContainer={containerRef.current}
                registerPageEl={registerPageEl}
                onPlaceMarker={onPlaceMarker}
                onAddCaptureRegion={onAddPointCaptureRegion}
                onPointEntryClick={onPointEntryClick}
                onPointEntryHover={setPointEntryHoverPos}
                onSelectDimension={onSelectDimension}
                onMoveMarker={onMoveMarker}
                annotsetMode={annotsetMode}
                readOnly={readOnly}
                pageGrid={
                  pageGrids.find((g) => g.page === idx + 1) ?? null
                }
                gridAddAxis={annotsetMode === "grid" ? gridAddAxis : null}
                highlightedGridZone={
                  highlightedGridCell?.page === idx + 1
                    ? highlightedGridCell.zone
                    : null
                }
                isPageHighlighted={highlightedPage?.page === idx + 1}
                isPanning={isPanning}
                onAddGridLine={onAddGridLine}
                onMoveGridLine={onMoveGridLine}
                onRemoveGridLine={onRemoveGridLine}
              />
            ))}
        </div>
        )}
      </div>
    </div>
  );
});
