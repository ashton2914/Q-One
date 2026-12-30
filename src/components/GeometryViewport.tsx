import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Box,
  Check,
  Compass,
  Copy,
  Crosshair,
  Expand,
  Filter,
  FlipHorizontal,
  Info,
  Layers,
  Maximize2,
  MousePointer2,
  Move,
  Rotate3d,
  RotateCcw,
  RotateCw,
  Scissors,
  Upload,
  X,
} from "lucide-react";
import type {
  DrawingEntry,
  Model3dCameraState,
  Model3dPartTransform,
  Model3dSavedView,
  Model3dSectionPlane,
} from "../types/project";
import {
  GEOMETRY_BACKGROUND_PRESETS,
  buildGeometryBackdropStyle,
  classifyModel3dFormat,
  expandNodeIdsWithDescendants,
  normalizeGeometryDisplaySettings,
  orientDirectionAxis,
  upsertOrientConstraint,
  type GeometryBackgroundStyle,
  type GeometryDisplayMode,
  type GeometryDisplaySettings,
  type GeometryPickedEntity,
  type GeometrySelectionFilter,
  type GeometryToolMode,
  type OrientConstraint,
  type OrientDirection,
  type StandardViewPreset,
} from "../lib/geometryState";
import { GeometryViewportEngine } from "../lib/geometryViewportEngine";
import { parseQmeshBuffer, type ParsedModel3D, type ParsedModelNode } from "../lib/qmeshParser";
import type { MeshWorkerResponse } from "../lib/geometryMeshWorker";
import {
  isTauriRuntime,
  loadDrawingModel3dQmesh,
  loadDrawingModel3dRaw,
} from "../lib/tauriApi";
import { isDraftDrawing } from "../lib/draftDrawings";
import { useI18n } from "../contexts/I18nContext";
import { GeometryNavCube } from "./GeometryNavCube";
import { Button, EmptyState, FloatingMenu, IconButton, ToolbarGroup } from "./ui";

export interface GeometryViewportHandle {
  focusNode: (nodeId: string) => void;
  captureViewState: () => {
    camera: Model3dCameraState;
    hiddenNodeIds: string[];
    explodeFactor: number;
    partTransforms: Record<string, Model3dPartTransform>;
    sectionPlane: Model3dSectionPlane | null;
    displayMode: GeometryDisplayMode;
  } | null;
  applySavedView: (view: Model3dSavedView) => void;
  capturePngBase64: () => {
    pngBase64: string;
    width: number;
    height: number;
  } | null;
}

export interface GeometryViewportProps {
  activeDrawing: DrawingEntry | null;
  canAttachModel?: boolean;
  mcpEndpointUrl?: string | null;
  selectedNodeIds: string[];
  hiddenNodeIds: string[];
  partColors?: Record<string, string>;
  onAttachModel3d: (drawingId: string) => void;
  onModelParsed: (nodes: ParsedModelNode[]) => void;
  onEmbeddedViewsLoaded?: (views: Model3dSavedView[]) => void;
  onSelectNodes: (nodeIds: string[]) => void;
  onChangeHiddenNodeIds: (nextHidden: string[]) => void;
  ensureRemoteModelBlobCached?: (drawing: DrawingEntry) => Promise<void>;
  onQmeshBackfilled?: (
    drawingId: string,
    qmeshArchivePath: string,
    qmeshBuf: ArrayBuffer,
  ) => void;
  displaySettings?: GeometryDisplaySettings;
  onChangeDisplaySettings?: (patch: Partial<GeometryDisplaySettings>) => void;
}

const STANDARD_VIEWS: StandardViewPreset[] = [
  "iso",
  "front",
  "back",
  "left",
  "right",
  "top",
  "bottom",
];

const DISPLAY_MODES: GeometryDisplayMode[] = [
  "shaded-edges",
  "shaded",
  "wireframe",
  "translucent",
];

const SELECTION_FILTERS: GeometrySelectionFilter[] = [
  "auto",
  "body",
  "face",
  "edge",
  "vertex",
];

const ORIENT_DIRECTIONS: OrientDirection[] = [
  "front",
  "back",
  "top",
  "bottom",
  "left",
  "right",
];

export const GeometryViewport = forwardRef<
  GeometryViewportHandle,
  GeometryViewportProps
>(function GeometryViewport(
  {
    activeDrawing,
    canAttachModel = true,
    mcpEndpointUrl = null,
    selectedNodeIds,
    hiddenNodeIds,
    partColors,
    onAttachModel3d,
    onModelParsed,
    onEmbeddedViewsLoaded,
    onSelectNodes,
    onChangeHiddenNodeIds,
    ensureRemoteModelBlobCached,
    onQmeshBackfilled,
    displaySettings,
    onChangeDisplaySettings,
  },
  ref,
) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GeometryViewportEngine | null>(null);
  const parsedNodesRef = useRef<ParsedModelNode[]>([]);
  const [engineInstance, setEngineInstance] =
    useState<GeometryViewportEngine | null>(null);

  const [loadingState, setLoadingState] = useState<{
    progress: number;
    message: string;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [toolMode, setToolMode] = useState<GeometryToolMode>("navigate");
  const [gizmoMode, setGizmoMode] = useState<"translate" | "rotate">("translate");
  const [displayMode, setDisplayMode] =
    useState<GeometryDisplayMode>("shaded-edges");
  const [projection, setProjection] = useState<"orthographic" | "perspective">(
    "orthographic",
  );
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [sectionPlane, setSectionPlane] = useState<Model3dSectionPlane>({
    enabled: false,
    axis: "x",
    normal: [1, 0, 0],
    offset: 0,
    flipped: false,
  });
  const [sectionRange, setSectionRange] = useState<{ min: number; max: number }>({
    min: -50,
    max: 50,
  });

  const [openMenu, setOpenMenu] = useState<
    "views" | "display" | "explode" | "section" | "filter" | null
  >(null);
  const [selectionFilter, setSelectionFilter] =
    useState<GeometrySelectionFilter>("auto");
  const [pickedEntity, setPickedEntity] = useState<GeometryPickedEntity | null>(
    null,
  );
  const [orientDirection, setOrientDirection] =
    useState<OrientDirection>("front");
  const [orientConstraints, setOrientConstraints] = useState<
    OrientConstraint[]
  >([]);
  const orientDirectionRef = useRef<OrientDirection>(orientDirection);
  orientDirectionRef.current = orientDirection;
  const orientConstraintsRef = useRef<OrientConstraint[]>(orientConstraints);
  orientConstraintsRef.current = orientConstraints;
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [hintOpen, setHintOpen] = useState(false);
  const hintContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hintOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        hintContainerRef.current &&
        !hintContainerRef.current.contains(e.target as Node)
      ) {
        setHintOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") setHintOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [hintOpen]);

  const [copiedDraftId, setCopiedDraftId] = useState(false);
  const prevLoadedRef = useRef<{ drawingId: string | null; hadModel: boolean }>({
    drawingId: null,
    hadModel: false,
  });

  useImperativeHandle(ref, () => ({
    focusNode: (nodeId: string) => {
      engineRef.current?.focusNode(nodeId);
    },
    captureViewState: () => {
      return engineRef.current?.captureViewState() ?? null;
    },
    applySavedView: (view: Model3dSavedView) => {
      setExplodeFactor(view.explodeFactor ?? 0);
      if (view.displayMode) {
        setDisplayMode(view.displayMode);
      }
      if (view.camera.projection) {
        setProjection(view.camera.projection);
      }
      if (view.sectionPlane) {
        setSectionPlane(view.sectionPlane);
      } else {
        setSectionPlane((prev) => ({ ...prev, enabled: false }));
      }
      onChangeHiddenNodeIds(view.hiddenNodeIds ?? []);
      engineRef.current?.applySavedView(view);
    },
    capturePngBase64: () => {
      return engineRef.current?.capturePngBase64() ?? null;
    },
  }));

  // Initialize Three.js engine once when container mounts
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const engine = new GeometryViewportEngine(el, {
      onSelectNodes: (ids) => onSelectNodes(ids),
      onPickEntity: (entity) => setPickedEntity(entity),
      onOrientPick: (pick) => {
        const currentDir = orientDirectionRef.current;
        const nextConstraint: OrientConstraint = {
          ...pick,
          direction: currentDir,
        };
        const nextList = upsertOrientConstraint(
          orientConstraintsRef.current,
          nextConstraint,
        );
        setOrientConstraints(nextList);
        engine.orientCameraByConstraints(nextList);
        if (nextList.length === 1) {
          const axis = orientDirectionAxis(currentDir);
          setOrientDirection(axis === "y" ? "front" : "top");
        }
      },
      onToolModeAutoReset: (next) => setToolMode(next),
    });
    engineRef.current = engine;
    setEngineInstance(engine);
    return () => {
      engine.dispose();
      engineRef.current = null;
      setEngineInstance(null);
    };
  }, []);

  // Sync hidden nodes & selected node from sidebar
  useEffect(() => {
    engineRef.current?.setHiddenNodeIds(hiddenNodeIds);
  }, [hiddenNodeIds]);

  useEffect(() => {
    const safeSelectedNodeIds = Array.isArray(selectedNodeIds)
      ? selectedNodeIds
      : [];
    const expandedIds = expandNodeIdsWithDescendants(
      parsedNodesRef.current,
      safeSelectedNodeIds,
    );
    engineRef.current?.selectNodes(expandedIds, undefined, false);
  }, [selectedNodeIds, engineInstance]);

  useEffect(() => {
    engineRef.current?.setSelectionFilter(selectionFilter);
  }, [selectionFilter, engineInstance]);

  // Listen to OCCT sidecar progress events
  useEffect(() => {
    if (!isTauriRuntime() || !activeDrawing) return;
    let unlisten: (() => void) | null = null;
    listen<{
      drawingId: string;
      stage: string;
      progress: number;
      message: string;
    }>("geometry:parse-progress", (event) => {
      if (event.payload.drawingId === activeDrawing.id) {
        setLoadingState({
          progress: event.payload.progress,
          message: event.payload.message,
        });
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [activeDrawing?.id]);

  // Load 3D model whenever activeDrawing.model3d changes
  const model3d = activeDrawing?.model3d ?? null;
  useEffect(() => {
    setOrientConstraints([]);
    setPickedEntity(null);
    if (!activeDrawing || !model3d) {
      prevLoadedRef.current = {
        drawingId: activeDrawing?.id ?? null,
        hadModel: false,
      };
      onModelParsed([]);
      setLoadError(null);
      setLoadingState(null);
      return;
    }

    const isSameDrawingHotReload =
      prevLoadedRef.current.drawingId === activeDrawing.id &&
      prevLoadedRef.current.hadModel;
    const preservedViewState = isSameDrawingHotReload
      ? engineRef.current?.captureViewState() ?? null
      : null;

    let cancelled = false;
    let worker: Worker | null = null;

    const run = async () => {
      setLoadError(null);
      setLoadingState({ progress: 0.05, message: t("geometry.loadingModel") });
      if (!isSameDrawingHotReload) {
        setExplodeFactor(0);
        setSectionPlane((prev) => ({ ...prev, enabled: false, offset: 0 }));
      }

      try {
        if (ensureRemoteModelBlobCached) {
          await ensureRemoteModelBlobCached(activeDrawing);
        }
        const kind = classifyModel3dFormat(model3d.format);
        let parsed: ParsedModel3D;

        if (kind === "occt-qmesh") {
          const qmeshBuf = await loadDrawingModel3dQmesh(
            activeDrawing.id,
            model3d.archivePath,
            model3d.sha256,
            model3d.qmeshArchivePath,
          );
          if (cancelled) return;
          parsed = parseQmeshBuffer(qmeshBuf);
          if (!model3d.qmeshArchivePath && onQmeshBackfilled) {
            onQmeshBackfilled(
              activeDrawing.id,
              `models/${activeDrawing.id}.qmesh`,
              qmeshBuf,
            );
          }
        } else {
          const rawBuf = await loadDrawingModel3dRaw(
            activeDrawing.id,
            model3d.archivePath,
            model3d.sha256,
          );
          if (cancelled) return;
          setLoadingState({
            progress: 0.5,
            message: t("geometry.parsingMesh"),
          });
          parsed = await new Promise<ParsedModel3D>((resolve, reject) => {
            worker = new Worker(
              new URL("../lib/geometryMeshWorker.ts", import.meta.url),
              { type: "module" },
            );
            worker.onmessage = (ev: MessageEvent<MeshWorkerResponse>) => {
              if (ev.data.ok) resolve(ev.data.model);
              else reject(new Error(ev.data.error));
            };
            worker.onerror = (err) => reject(new Error(err.message));
            worker.postMessage(
              {
                format: model3d.format,
                filename: model3d.filename,
                buffer: rawBuf,
              },
              [rawBuf],
            );
          });
        }

        if (cancelled) return;
        engineRef.current?.loadModel(parsed);
        engineRef.current?.setPartColorOverrides(partColors ?? {});
        setSectionRange(
          engineRef.current?.getSectionOffsetRange() ?? { min: -50, max: 50 },
        );
        if (preservedViewState) {
          engineRef.current?.applySavedView({
            id: "hot-reload",
            name: "hot-reload",
            createdAt: "",
            camera: preservedViewState.camera,
            hiddenNodeIds: preservedViewState.hiddenNodeIds,
            explodeFactor: preservedViewState.explodeFactor,
            partTransforms: preservedViewState.partTransforms,
            sectionPlane: preservedViewState.sectionPlane,
          });
        } else {
          const initialHidden =
            engineRef.current?.getInitialHiddenNodeIds() ?? [];
          if (initialHidden.length > 0) {
            engineRef.current?.setHiddenNodeIds(initialHidden);
            onChangeHiddenNodeIds(initialHidden);
          }
        }
        onEmbeddedViewsLoaded?.(engineRef.current?.getEmbeddedViews() ?? []);
        prevLoadedRef.current = {
          drawingId: activeDrawing.id,
          hadModel: true,
        };
        parsedNodesRef.current = parsed.nodes;
        onModelParsed(parsed.nodes);
        setLoadingState(null);
      } catch (err) {
        if (cancelled) return;
        setLoadingState(null);
        setLoadError(err instanceof Error ? err.message : String(err));
      }
    };

    void run();

    return () => {
      cancelled = true;
      worker?.terminate();
    };
  }, [activeDrawing?.id, model3d?.archivePath, model3d?.sha256]);

  // Sync part color overrides (#400)
  useEffect(() => {
    engineRef.current?.setPartColorOverrides(partColors ?? {});
  }, [partColors]);

  // Keyboard shortcuts (F = Fit, Esc = Navigate) with IME & input guards
  useEffect(() => {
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
      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        engineRef.current?.fitToScreen(true);
      } else if (e.key === "Escape") {
        setOpenMenu(null);
        setToolMode("navigate");
        engineRef.current?.setToolMode("navigate");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleMenu = (
    name: "views" | "display" | "explode" | "section" | "filter",
    e: React.MouseEvent<HTMLButtonElement>,
  ) => {
    if (openMenu === name) {
      setOpenMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setMenuPos({ x: rect.left, y: rect.bottom + 6 });
    setOpenMenu(name);
  };

  const handleSelectTool = (next: GeometryToolMode) => {
    setToolMode(next);
    engineRef.current?.setToolMode(next);
  };

  const handleSectionUpdate = (patch: Partial<Model3dSectionPlane>) => {
    const next = { ...sectionPlane, ...patch };
    setSectionPlane(next);
    engineRef.current?.setSectionPlane(next);
  };

  const setAxisSection = (axis: "x" | "y" | "z") => {
    const normal: [number, number, number] =
      axis === "x" ? [1, 0, 0] : axis === "y" ? [0, 1, 0] : [0, 0, 1];
    handleSectionUpdate({ enabled: true, axis, normal, offset: 0 });
  };

  const effectiveDisplaySettings = normalizeGeometryDisplaySettings(
    displaySettings,
  );
  const backdropStyle = buildGeometryBackdropStyle(effectiveDisplaySettings);

  return (
    <div
      style={backdropStyle}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      {/* WebGL Canvas Container */}
      <div
        ref={containerRef}
        className={`h-full w-full ${model3d ? "block" : "hidden"}`}
      />

      {/* Empty State */}
      {!model3d && (
        <div className="flex flex-1 items-center justify-center p-8">
          {activeDrawing && isDraftDrawing(activeDrawing) ? (
            <div className="flex max-w-md flex-col items-center gap-4 rounded-xl border border-border-subtle bg-surface-chrome/90 p-6 text-center shadow-2xl">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-control bg-surface-raised text-ink-secondary">
                  <Box className="h-5 w-5" />
                </span>
                <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-amber-300 ring-1 ring-amber-500/40">
                  {t("drawings.draftBadge")}
                </span>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-ink-primary">
                  {t("geometry.draftEmptyTitle")}
                </h3>
                <p className="text-xs leading-relaxed text-ink-muted">
                  {t("geometry.draftEmptyDescription")}
                </p>
              </div>
              <div className="w-full space-y-2 rounded-lg border border-border-subtle bg-surface-canvas/70 p-3 text-left text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">
                    {t("drawings.draftIdLabel")}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <code className="font-mono text-ink-primary">
                      {activeDrawing.id}
                    </code>
                    <button
                      type="button"
                      title={t("drawings.copyDraftId")}
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(activeDrawing.id)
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
              {canAttachModel && (
                <Button
                  variant="primary"
                  onClick={() => onAttachModel3d(activeDrawing.id)}
                >
                  <Upload className="h-4 w-4" />
                  {t("geometry.attachButton")}
                </Button>
              )}
            </div>
          ) : (
            <EmptyState
              icon={<Box className="h-6 w-6" />}
              title={t("geometry.emptyTitle")}
              description={t("geometry.emptyDescription")}
              actions={
                activeDrawing && canAttachModel ? (
                  <Button
                    variant="primary"
                    onClick={() => onAttachModel3d(activeDrawing.id)}
                  >
                    <Upload className="h-4 w-4" />
                    {t("geometry.attachButton")}
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>
      )}

      {/* Non-blocking Loading Progress Overlay */}
      {model3d && loadingState && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-surface-canvas/55 backdrop-blur-xs">
          <div className="w-72 rounded-lg border border-border-control bg-surface-chrome p-4 shadow-2xl">
            <div className="mb-2 flex items-center justify-between text-xs font-medium text-ink-primary">
              <span>{loadingState.message}</span>
              <span className="font-mono text-ink-muted">
                {Math.round(loadingState.progress * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
              <div
                className="h-full bg-blue-500 transition-all duration-200"
                style={{
                  width: `${Math.max(4, Math.min(100, loadingState.progress * 100))}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Load Error Overlay */}
      {model3d && loadError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-surface-canvas/75 p-6">
          <div className="max-w-md rounded-lg border border-rose-500/40 bg-surface-chrome p-4 text-xs text-ink-primary shadow-2xl">
            <div className="mb-1 font-semibold text-rose-400">
              {t("geometry.loadFailed")}
            </div>
            <div className="mb-3 font-mono text-[11px] text-ink-secondary">
              {loadError}
            </div>
            {activeDrawing && canAttachModel && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onAttachModel3d(activeDrawing.id)}
              >
                {t("drawings.replace3dModel")}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Top Floating CAD Toolbar */}
      {model3d && !loadError && (
        <div className="pointer-events-none absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2">
          {/* 1. Selection Group */}
          <ToolbarGroup className="pointer-events-auto shadow-xl">
            <IconButton
              size="sm"
              aria-label={t("geometry.toolNavigate")}
              title={t("geometry.toolNavigate")}
              className={toolMode === "navigate" ? "bg-blue-500/20 text-blue-300" : ""}
              onClick={() => handleSelectTool("navigate")}
            >
              <MousePointer2 className="h-3.5 w-3.5" />
            </IconButton>
            <Button
              size="sm"
              variant={
                selectionFilter !== "auto" || openMenu === "filter"
                  ? "primary"
                  : "ghost"
              }
              title={t("geometry.selectionFilter")}
              onClick={(e) => toggleMenu("filter", e)}
              className="gap-1 font-mono"
            >
              <Filter className="h-3 w-3" />
              <span>{t(`geometry.filter_${selectionFilter}`)}</span>
            </Button>
          </ToolbarGroup>

          {/* 2. View Group */}
          <ToolbarGroup className="pointer-events-auto shadow-xl">
            <IconButton
              size="sm"
              aria-label={t("geometry.toolNormalToFace")}
              title={t("geometry.toolNormalToFace")}
              className={toolMode === "normal-to-face" ? "bg-blue-500/20 text-blue-300" : ""}
              onClick={() =>
                handleSelectTool(
                  toolMode === "normal-to-face" ? "navigate" : "normal-to-face",
                )
              }
            >
              <Crosshair className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              size="sm"
              aria-label={t("geometry.toolOrientView")}
              title={t("geometry.toolOrientView")}
              className={toolMode === "orient-view" ? "bg-blue-500/20 text-blue-300" : ""}
              onClick={() =>
                handleSelectTool(
                  toolMode === "orient-view" ? "navigate" : "orient-view",
                )
              }
            >
              <Rotate3d className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              size="sm"
              aria-label={t("geometry.fitView")}
              title={t("geometry.fitView")}
              onClick={() => engineRef.current?.fitToScreen(true)}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              size="sm"
              aria-label={t("geometry.standardViews")}
              title={t("geometry.standardViews")}
              className={openMenu === "views" ? "bg-blue-500/20 text-blue-300" : ""}
              onClick={(e) => toggleMenu("views", e)}
            >
              <Compass className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              size="sm"
              aria-label={t("geometry.displayMode")}
              title={t("geometry.displayMode")}
              className={openMenu === "display" ? "bg-blue-500/20 text-blue-300" : ""}
              onClick={(e) => toggleMenu("display", e)}
            >
              <Layers className="h-3.5 w-3.5" />
            </IconButton>
            <Button
              size="sm"
              variant={projection === "perspective" ? "primary" : "ghost"}
              title={t("geometry.toggleProjection")}
              onClick={() => {
                const next =
                  projection === "orthographic" ? "perspective" : "orthographic";
                setProjection(next);
                engineRef.current?.setProjection(next);
              }}
              className="h-6 px-1.5 font-mono text-[10px]"
            >
              {projection === "orthographic"
                ? t("geometry.projectionOrtho")
                : t("geometry.projectionPerspective")}
            </Button>
          </ToolbarGroup>

          {/* 3. Component Group */}
          <ToolbarGroup className="pointer-events-auto shadow-xl">
            <IconButton
              size="sm"
              aria-label={t("geometry.toolMovePart")}
              title={t("geometry.toolMovePart")}
              className={toolMode === "move-part" ? "bg-blue-500/20 text-blue-300" : ""}
              onClick={() =>
                handleSelectTool(
                  toolMode === "move-part" ? "navigate" : "move-part",
                )
              }
            >
              <Move className="h-3.5 w-3.5" />
            </IconButton>
            {toolMode === "move-part" && (
              <>
                <Button
                  size="sm"
                  variant={gizmoMode === "translate" ? "primary" : "ghost"}
                  onClick={() => {
                    setGizmoMode("translate");
                    engineRef.current?.setGizmoMode("translate");
                  }}
                >
                  {t("geometry.moveTranslate")}
                </Button>
                <Button
                  size="sm"
                  variant={gizmoMode === "rotate" ? "primary" : "ghost"}
                  onClick={() => {
                    setGizmoMode("rotate");
                    engineRef.current?.setGizmoMode("rotate");
                  }}
                >
                  <RotateCw className="h-3 w-3" />
                  {t("geometry.moveRotate")}
                </Button>
                <IconButton
                  size="sm"
                  aria-label={t("geometry.resetAllTransforms")}
                  title={t("geometry.resetAllTransforms")}
                  onClick={() => engineRef.current?.resetAllPartTransforms()}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </IconButton>
              </>
            )}
            <IconButton
              size="sm"
              aria-label={t("geometry.explodeView")}
              title={t("geometry.explodeView")}
              className={openMenu === "explode" || explodeFactor > 0 ? "bg-blue-500/20 text-blue-300" : ""}
              onClick={(e) => toggleMenu("explode", e)}
            >
              <Expand className="h-3.5 w-3.5" />
            </IconButton>
          </ToolbarGroup>

          {/* 4. Section Group */}
          <ToolbarGroup className="pointer-events-auto shadow-xl">
            <IconButton
              size="sm"
              aria-label={t("geometry.sectionPlane")}
              title={t("geometry.sectionPlane")}
              className={openMenu === "section" || sectionPlane.enabled ? "bg-blue-500/20 text-blue-300" : ""}
              onClick={(e) => toggleMenu("section", e)}
            >
              <Scissors className="h-3.5 w-3.5" />
            </IconButton>
          </ToolbarGroup>
        </div>
      )}

      {/* Orient View / Placement Panel (Non-blocking while picking faces/edges) */}
      {model3d && !loadError && toolMode === "orient-view" && (
        <div className="pointer-events-auto absolute top-14 left-3 z-20 w-64 rounded-lg border border-border-control bg-surface-chrome/95 p-3 shadow-2xl backdrop-blur-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-ink-primary">
              {t("geometry.toolOrientView")}
            </span>
            <button
              type="button"
              aria-label={t("common.close")}
              onClick={() => handleSelectTool("navigate")}
              className="rounded p-0.5 text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mb-2 grid grid-cols-3 gap-1">
            {ORIENT_DIRECTIONS.map((dir) => {
              const isSelected = orientDirection === dir;
              const isAssigned = orientConstraints.some(
                (c) => c.direction === dir,
              );
              return (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setOrientDirection(dir)}
                  className={`flex items-center justify-center gap-1 rounded border px-2 py-1 text-[11px] transition-colors ${
                    isSelected
                      ? "border-blue-500/60 bg-blue-500/20 text-blue-300"
                      : "border-border-control bg-surface-raised/60 text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                  }`}
                >
                  <span>{t(`geometry.view_${dir}`)}</span>
                  {isAssigned && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mb-2 text-[11px] text-ink-muted">
            {t("geometry.orientPickHint", {
              direction: t(`geometry.view_${orientDirection}`),
            })}
          </div>

          <div className="mb-2.5 max-h-28 space-y-1 overflow-y-auto">
            {orientConstraints.length === 0 ? (
              <div className="rounded border border-dashed border-border-control px-2 py-1.5 text-center text-[11px] text-ink-muted">
                {t("geometry.orientEmpty")}
              </div>
            ) : (
              orientConstraints.map((c) => (
                <div
                  key={c.direction}
                  className="flex items-center justify-between rounded border border-border-control bg-surface-raised/50 px-2 py-1 text-[11px]"
                >
                  <div className="flex items-center gap-2 truncate">
                    <span className="font-mono text-blue-300">
                      {t(`geometry.view_${c.direction}`)}
                    </span>
                    <span className="font-mono text-ink-secondary truncate">
                      {c.kind === "face"
                        ? t("geometry.orientRefFace", {
                            index: (c.faceIndex ?? 0) + 1,
                          })
                        : t("geometry.orientRefEdge")}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={t("geometry.orientClear")}
                    onClick={() => {
                      const next = orientConstraints.filter(
                        (item) => item.direction !== c.direction,
                      );
                      setOrientConstraints(next);
                      if (next.length > 0) {
                        engineRef.current?.orientCameraByConstraints(next);
                      }
                    }}
                    className="ml-1 rounded p-0.5 text-ink-muted hover:text-ink-primary"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              disabled={orientConstraints.length === 0}
              onClick={() => setOrientConstraints([])}
            >
              {t("geometry.orientClear")}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={orientConstraints.length === 0}
              onClick={() =>
                engineRef.current?.orientCameraByConstraints(orientConstraints)
              }
            >
              {t("geometry.orientApply")}
            </Button>
          </div>
        </div>
      )}

      {/* FreeCAD-style Top-Right Navigation Cube & 3-Axis Angle Triad */}
      {model3d && !loadError && engineInstance && (
        <GeometryNavCube
          subscribeOrientation={(listener) =>
            engineInstance.subscribeOrientation(listener)
          }
          onSelectStandardView={(preset) =>
            engineInstance.setStandardView(preset)
          }
          onRollAngle={(deg) => engineInstance.rollByAngle(deg)}
          onRotateAxisAngle={(axis, deg) =>
            engineInstance.rotateByAxisAngle(axis, deg)
          }
        />
      )}

      {/* Picked Entity Readout (Bottom-Left) */}
      {model3d && !loadError && pickedEntity && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-md border border-border-control bg-surface-chrome/90 px-2.5 py-1 font-mono text-[11px] shadow-lg backdrop-blur-xs">
          {pickedEntity.kind === "face" && (
            <span className="text-cyan-300">
              {t("geometry.pickedFace", {
                index: pickedEntity.faceIndex + 1,
                triangles: pickedEntity.triangleCount,
              })}
            </span>
          )}
          {pickedEntity.kind === "edge" && (
            <span className="text-amber-300">
              {t("geometry.pickedEdge", {
                length: pickedEntity.length.toFixed(2),
              })}
            </span>
          )}
          {pickedEntity.kind === "vertex" && (
            <span className="text-emerald-300">
              {t("geometry.pickedVertex", {
                x: pickedEntity.position[0].toFixed(2),
                y: pickedEntity.position[1].toFixed(2),
                z: pickedEntity.position[2].toFixed(2),
              })}
            </span>
          )}
        </div>
      )}

      {/* Compact bottom-right shortcut info trigger + active tool prompt */}
      {model3d && !loadError && (
        <div
          ref={hintContainerRef}
          className="absolute right-3 bottom-3 z-10 flex items-end gap-2"
        >
          {toolMode === "normal-to-face" && (
            <div className="pointer-events-none rounded border border-blue-500/40 bg-surface-chrome/90 px-2.5 py-1 font-mono text-[10px] text-blue-300 backdrop-blur-xs shadow-lg">
              {t("geometry.hintNormalToFace")}
            </div>
          )}

          {hintOpen && (
            <div
              role="dialog"
              aria-label={t("geometry.hintNavigation")}
              className="w-72 rounded-lg border border-border-control bg-surface-chrome/95 p-2.5 font-mono text-[11px] leading-relaxed text-ink-secondary shadow-2xl backdrop-blur-xs"
            >
              {t("geometry.hintNavigation")
                .split(" · ")
                .map((item) => (
                  <div key={item} className="py-0.5">
                    {item}
                  </div>
                ))}
            </div>
          )}

          <button
            type="button"
            aria-label="Shortcuts"
            aria-expanded={hintOpen}
            onClick={() => setHintOpen((v) => !v)}
            className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors shadow-lg backdrop-blur-xs ${
              hintOpen
                ? "border-blue-500/60 bg-blue-500/20 text-blue-300"
                : "border-border-control bg-surface-chrome/85 text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
            }`}
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Floating Popovers */}
      {openMenu === "filter" && menuPos && (
        <FloatingMenu
          x={menuPos.x}
          y={menuPos.y}
          className="w-36 rounded-lg border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          {SELECTION_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              onClick={() => {
                setSelectionFilter(filter);
                engineRef.current?.setSelectionFilter(filter);
                if (filter === "auto" || filter === "body") {
                  setPickedEntity(null);
                } else if (toolMode === "move-part") {
                  setToolMode("navigate");
                  engineRef.current?.setToolMode("navigate");
                }
                setOpenMenu(null);
              }}
              className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
                selectionFilter === filter
                  ? "bg-blue-500/15 text-blue-300"
                  : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
              }`}
            >
              <span>{t(`geometry.filter_${filter}`)}</span>
            </button>
          ))}
        </FloatingMenu>
      )}

      {openMenu === "views" && menuPos && (
        <FloatingMenu
          x={menuPos.x}
          y={menuPos.y}
          className="w-36 rounded-lg border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          {STANDARD_VIEWS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                engineRef.current?.setStandardView(preset);
                setOpenMenu(null);
              }}
              className="flex w-full items-center px-3 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              {t(`geometry.view_${preset}`)}
            </button>
          ))}
        </FloatingMenu>
      )}

      {openMenu === "display" && menuPos && (
        <FloatingMenu
          x={menuPos.x}
          y={menuPos.y}
          className="w-56 rounded-lg border border-border-control bg-surface-chrome p-2 shadow-2xl"
        >
          <div className="space-y-0.5">
            {DISPLAY_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setDisplayMode(mode);
                  engineRef.current?.setDisplayMode(mode);
                  setOpenMenu(null);
                }}
                className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs ${
                  displayMode === mode
                    ? "bg-blue-500/15 text-blue-300"
                    : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                }`}
              >
                <span>{t(`geometry.display_${mode}`)}</span>
              </button>
            ))}
          </div>

          {onChangeDisplaySettings && (
            <>
              <div className="my-2 border-t border-border-subtle" />
              <div className="space-y-2 px-1">
                <div>
                  <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                    {t("geometry.backgroundTheme")}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {GEOMETRY_BACKGROUND_PRESETS.map((preset) => {
                      const active =
                        effectiveDisplaySettings.theme === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            onChangeDisplaySettings({ theme: preset.id })
                          }
                          className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] transition-colors ${
                            active
                              ? "border-blue-500/60 bg-blue-500/20 text-blue-300"
                              : "border-border-control bg-surface-raised/60 text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/25"
                            style={{ backgroundColor: preset.swatch }}
                          />
                          <span className="truncate">
                            {t(`geometry.theme_${preset.id}`)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                    {t("geometry.backgroundStyle")}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        "solid",
                        "gradient",
                        "grid",
                        "dots",
                      ] as GeometryBackgroundStyle[]
                    ).map(
                      (styleOpt) => {
                        const active =
                          effectiveDisplaySettings.backgroundStyle === styleOpt;
                        return (
                          <button
                            key={styleOpt}
                            type="button"
                            onClick={() =>
                              onChangeDisplaySettings({
                                backgroundStyle: styleOpt,
                              })
                            }
                            className={`rounded border px-1.5 py-1 text-[11px] transition-colors ${
                              active
                                ? "border-blue-500/60 bg-blue-500/20 text-blue-300"
                                : "border-border-control bg-surface-raised/60 text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                            }`}
                          >
                            {t(`geometry.bgStyle_${styleOpt}`)}
                          </button>
                        );
                      },
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </FloatingMenu>
      )}

      {openMenu === "explode" && menuPos && (
        <FloatingMenu
          x={menuPos.x}
          y={menuPos.y}
          className="w-60 rounded-lg border border-border-control bg-surface-chrome p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-medium text-ink-primary">
              {t("geometry.explodeView")}
            </span>
            <span className="font-mono text-ink-muted">
              {Math.round(explodeFactor * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            step={0.02}
            value={explodeFactor}
            onChange={(e) => {
              const val = Number(e.target.value);
              setExplodeFactor(val);
              engineRef.current?.setExplodeFactor(val);
            }}
            className="mb-2 w-full accent-blue-500"
          />
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setExplodeFactor(0);
                engineRef.current?.setExplodeFactor(0);
              }}
            >
              {t("geometry.resetExplode")}
            </Button>
          </div>
        </FloatingMenu>
      )}

      {openMenu === "section" && menuPos && (
        <FloatingMenu
          x={menuPos.x}
          y={menuPos.y}
          className="w-64 rounded-lg border border-border-control bg-surface-chrome p-3 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-ink-primary">
              {t("geometry.sectionPlane")}
            </span>
            <Button
              size="sm"
              variant={sectionPlane.enabled ? "primary" : "secondary"}
              onClick={() =>
                handleSectionUpdate({ enabled: !sectionPlane.enabled })
              }
            >
              {sectionPlane.enabled ? t("common.on") : t("common.off")}
            </Button>
          </div>

          <div className="mb-2.5 flex items-center gap-1">
            {(["x", "y", "z"] as const).map((axis) => (
              <Button
                key={axis}
                size="sm"
                variant={
                  sectionPlane.enabled && sectionPlane.axis === axis
                    ? "primary"
                    : "secondary"
                }
                onClick={() => setAxisSection(axis)}
                className="flex-1 font-mono uppercase"
              >
                {axis}
              </Button>
            ))}
            <IconButton
              size="sm"
              aria-label={t("geometry.flipSection")}
              title={t("geometry.flipSection")}
              disabled={!sectionPlane.enabled}
              onClick={() =>
                handleSectionUpdate({ flipped: !sectionPlane.flipped })
              }
            >
              <FlipHorizontal className="h-3.5 w-3.5" />
            </IconButton>
          </div>

          <div className="mb-1 flex items-center justify-between text-[11px] text-ink-muted">
            <span>{t("geometry.sectionOffset")}</span>
            <span className="font-mono">{sectionPlane.offset.toFixed(1)}</span>
          </div>
          <input
            type="range"
            min={sectionRange.min}
            max={sectionRange.max}
            step={(sectionRange.max - sectionRange.min) / 200}
            value={sectionPlane.offset}
            disabled={!sectionPlane.enabled}
            onChange={(e) =>
              handleSectionUpdate({ offset: Number(e.target.value) })
            }
            className="w-full accent-blue-500"
          />
        </FloatingMenu>
      )}
    </div>
  );
});
