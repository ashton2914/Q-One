import { resolveMenuBarBreadcrumb } from "./lib/menuBreadcrumb";
import { installWindowsSmoothWheel } from "./lib/smoothWheel";
import { resolveWindowTitleLabel } from "./lib/windowTitle";
import {
  clearFinishedBackgroundTasks,
  finishBackgroundTask,
  restartBackgroundTask,
  updateBackgroundTaskProgress,
  upsertBackgroundTask,
  type BackgroundTask,
} from "./lib/backgroundTasks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Util, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ExternalLink,
  FilePlus2,
  FileWarning,
  FolderOpen,
  Minimize2,
  Network,
  Save,
  X,
} from "lucide-react";
import { AboutModal, type AboutModalMode } from "./components/AboutModal";
import { ActivityBar } from "./components/ActivityBar";
import { WorkspaceTabBar } from "./components/WorkspaceTabBar";
import {
  AnnotationsWorkspace,
  type AnnotationsWorkspaceSnapshot,
} from "./components/AnnotationsWorkspace";
import { DimensionSidebar } from "./components/DimensionSidebar";
import { DiscussionSidebar } from "./components/DiscussionSidebar";
import { DrawingListSidebar } from "./components/DrawingListSidebar";
import { GeometrySidebar } from "./components/GeometrySidebar";
import {
  GeometryViewport,
  type GeometryViewportHandle,
} from "./components/GeometryViewport";
import { GridSidebar } from "./components/GridSidebar";
import { MeasurementWorkspace } from "./components/MeasurementWorkspace";
import { MetrologyWorkspace } from "./components/MetrologyWorkspace";
import { SimulationWorkspace } from "./components/SimulationWorkspace";
import {
  createToleranceAnalysis,
  duplicateToleranceAnalysis,
} from "./lib/toleranceAnalysis";
import { MenuBar } from "./components/MenuBar";
import { PagesSidebar } from "./components/PagesSidebar";
import { SidebarResizeHandle } from "./components/ui";
import {
  DRAWING_LEFT_SIDEBAR_CONFIG,
  loadSidebarWidth,
  saveSidebarWidth,
} from "./lib/sidebarWidth";
import {
  PdfViewer,
  type CompareAnnotsetOption,
  type DrawingSwitchOption,
  type PointEntrySession,
  type ScrollToPageRequest,
} from "./components/PdfViewer";
import { AnnotsetCompareView } from "./components/AnnotsetCompareView";
import { ProjectWorkspace } from "./components/ProjectWorkspace";
import { PreferencesModal } from "./components/PreferencesModal";
import { ProjectLockModal } from "./components/ProjectLockModal";
import {
  ProjectPasswordModal,
  type ProjectPasswordModalState,
} from "./components/ProjectPasswordModal";
import {
  ServerConnectModal,
  ServerFingerprintMismatchModal,
  connectAndResolveRemoteProject,
  invalidateServerClientCache,
  type ConnectedServerContext,
} from "./components/ServerConnectModal";
import { WelcomeScreen } from "./components/WelcomeScreen";
import {
  AuditHistoryModal,
  RemoteExportModal,
} from "./components/ServerCollabModals";
import { ResourceCollabModal } from "./components/ResourceCollabModal";
import {
  ServerFingerprintMismatchError,
  fromBase64,
  toBase64,
} from "./lib/serverClient";
import {
  applyRemoteUnitUpdate,
  assembleProjectFromUnits,
  classifyRemoteUnitEvent,
  diffDeletedUnits,
  diffDirtyUnits,
  extractUnitsFromProject,
  type InFlightUnitCommit,
  type ServerConflictPayload,
  type ServerPartCapabilities,
  type ServerPresenceEntry,
  type ServerProjectOutline,
  type ServerResourceRole,
  type ServerUnitEnvelope,
} from "./lib/serverSync";
import {
  attachDrawingModel3d,
  cacheDrawingModel3dBlob,
  cacheDrawingModel3dQmeshBlob,
  cancelGeometryTask,
  checkForUpdates,
  clearRemoteCachedBlobs,
  downloadAvailableUpdate,
  getUpdateState,
  installDownloadedUpdate,
  loadDrawingModel3dQmesh,
  loadDrawingModel3dRaw,
  loadLocalWorkspaceState,
  pickModel3dFile,
  removeDrawingModel3d,
  removeRecentProjectSetting,
  saveLocalWorkspaceState,
  setRemoteBlobResolver,
  subscribeRecentProjectsUpdated,
  subscribeUpdateState,
  upsertRecentProjectSetting,
  type SavedServerConnection,
} from "./lib/tauriApi";
import {
  DEFAULT_GEOMETRY_DISPLAY_SETTINGS,
  createSavedViewSnapshot,
  normalizeGeometryDisplaySettings,
} from "./lib/geometryState";
import type { ParsedModelNode } from "./lib/qmeshParser";
import {
  INITIAL_UPDATE_STATE,
  type UpdateStateSnapshot,
} from "./lib/updateState";
import {
  buildWorkspaceStateKey,
  resolveRestoredPartAndDrawing,
} from "./lib/workspaceStateKey";
import { parseQonePasswordError } from "./lib/projectSecurity";
import { buildCompareDrawingGroups } from "./lib/annotsetCompare";
import { I18nProvider } from "./contexts/I18nContext";
import {
  PdfDisplayProvider,
  type PdfDisplaySettingsUpdater,
} from "./contexts/PdfDisplayContext";
import {
  DEFAULT_LANGUAGE_PREFERENCE,
  createTranslator,
  resolveLocale,
} from "./lib/i18n";
import { QOneLogo } from "./components/QOneLogo";
import { WelcomeBlueprintBackdrop } from "./components/WelcomeBlueprintBackdrop";
import {
  createLocalRecentProjectEntry,
  createRemoteRecentProjectEntry,
  type RecentProjectEntry,
} from "./lib/recentProjects";
import { Button, EmptyState, Input, Modal } from "./components/ui";
import { confirmAction } from "./lib/confirm";
import {
  DEFAULT_DIMENSION_FILTER,
  createDimension,
  duplicateDimension,
  duplicateDimensionsBatch,
  filterDimensions,
  getAnnotationPage,
  insertDimensionAtSlot,
  insertDimensionsAtSlot,
  isDimensionFilterActive,
  reorderWithinSection,
  replaceDrawingDimensionsOrder,
  resolveAdjacentDimensionId,
  sortDrawingAnnotations,
  validateDimensionId,
  type DimensionFilterState,
} from "./lib/dimensions";
import {
  addPointsToGroup,
  computeCalibratedPointCoords,
  createEmptyCalibration,
  createPointGroup,
  formatPointGroupDefaultName,
  hasPointIdCollisionOnPage,
  incrementPointId,
  prunePointGroups,
  recalculatePointGroupCoordinates,
  rebindSamePageLinkedPoints,
  removePointsFromGroups,
  resolveUniquePointIdOnPage,
  suggestNextPointIdForGroup,
} from "./lib/pointGroups";
import {
  buildAnnotsetClipboardPayload,
  createAnnotset,
  duplicateAnnotsetData,
  findAnnotsetReferences,
  formatAnnotsetReferenceList,
  isAnnotsetClipboardPayload,
  lockAnnotset,
  makeDefaultAnnotsetId,
  materializePastedAnnotset,
  nextAnnotsetName,
  renameAnnotset,
  resolveLatestAnnotsetId,
  touchAnnotset,
  updateAnnotsetDiscussions,
  updateAnnotsetPageGrids,
  updateAnnotsetReviewResults,
  type AnnotsetClipboardPayload,
} from "./lib/annotsets";
import {
  addGridLine,
  copyPageGridToPage,
  createEvenPageGrid,
  detectPageGridFromTextItems,
  findGridCellRect,
  formatPageGridSummary,
  moveGridLine,
  removeGridLine,
  renameGridLabel,
  upsertPageGrid,
  type PdfBorderTextItem,
} from "./lib/drawingGrid";
import {
  addDiscussionComment,
  createDiscussionThread,
  deleteDiscussionComment,
  deleteDiscussionThread,
  remapDiscussionMentions,
  resolveDiscussionMentionDimension,
  toggleDiscussionResolved,
} from "./lib/discussions";
import {
  changeMeasurementDatasetType,
  createMeasurementDataset,
  duplicateMeasurementDataset,
  findMeasurementDatasetsForDrawing,
  normalizeMeasurementViewTab,
  previewMeasurementDatasetRebind,
  rebindMeasurementDatasetToAnnotset,
  resolveUniqueMeasurementDatasetName,
  type MeasurementViewTab,
} from "./lib/measurements";
import {
  createDefaultGdtSpec,
  createDefaultPointSpec,
  getAnnotationKind,
  resolveDimensionEnterEditId,
} from "./lib/annotations";
import {
  POINT_CAPTURE_STEPS,
  parseAnnotationFromRegionText,
  parsePointFromFieldCaptures,
  type PointCaptureField,
} from "./lib/annotationRecognize";
import {
  extractTextLinesForMarkers,
  extractTextLinesInMarker,
} from "./lib/pdfTextExtract";
import {
  compareDimensionWithExtractedLines,
  computeDimensionReviewSnapshot,
  isReviewEligibleDimension,
  type DimensionReviewEntry,
} from "./lib/reviewDiff";
import {
  createEmptyProject,
  createPart,
  deletePart,
  normalizeLoadedProject,
  reparentPart,
  resolveLatestDrawingId,
  sortDrawings,
  type DrawingSortMode,
} from "./lib/partTree";
import {
  DEFAULT_PDF_DISPLAY_SETTINGS,
  normalizePdfDisplaySettings,
  type PdfDisplaySettings,
} from "./lib/pdfDisplay";
import type { AutoEditDrawingVersionRequest } from "./lib/drawingVersionEdit";
import {
  DEFAULT_MCP_SETTINGS,
  mergeMcpCreatedAnnotsets,
  type McpCreatedAnnotsetPayload,
  type McpServerStatus,
  type McpSettings,
} from "./lib/mcp";
import {
  renderDrawingPageToPng,
  type McpRenderPageRequest,
} from "./lib/mcpPageRender";
import {
  extractProjectFilename,
  formatLockHolderSummary,
  parseProjectLockConflict,
  parseProjectLockLost,
  type ProjectLockConflict,
} from "./lib/projectLock";
import {
  ackMcpAnnotsetCreated,
  applyMcpSettings,
  applyUiZoom,
  applyWindowBounds,
  ackCaptureDraftViewport,
  ackCloneDrawingToDraft,
  clearDrawings,
  clearProjectPassword,
  cloneDrawingToDraft,
  closeAllDetachedWindows,
  closeModuleWindow,
  completeMcpRenderRequest,
  createBlankDraftDrawing,
  createNewWindow,
  focusHostWindow,
  focusProjectWindowIfOpen,
  focusWindowByLabel,
  getDrawingBytes,
  getMcpStatus,
  getPendingMcpAnnotsets,
  ANNOTSET_CLIPBOARD_CHANGED_EVENT,
  ANNOTSET_CLIPBOARD_STORAGE_KEY,
  getProjectWindowBounds,
  getSharedAnnotsetClipboard,
  importPdf,
  isTauriRuntime,
  loadAppSettings,
  openModuleWindow,
  openPartWindow,
  openProject,
  pickOpenProjectFile,
  pickPdfFile,
  pickSaveProjectFile,
  promoteDraftToOfficial,
  relayWindowMessage,
  releaseProjectLock,
  removeDrawingBytes,
  removeProjectAssetBytes,
  importProjectAssetBytes,
  saveAppSettings,
  saveProject,
  setProjectPassword,
  setRemoteCachedDrawingBytes,
  setSharedAnnotsetClipboard,
  setWindowTitle,
  syncMcpProjectState,
  takeStartupProjectPath,
  type AppSettings,
  type PersistedWindowBoundsPayload,
} from "./lib/tauriApi";
import {
  buildDetachedWindowLabel,
  DETACHED_MODULE_CLOSED_EVENT,
  isDetachableModule,
  MODULE_SYNC_PATCH_EVENT,
  MODULE_SYNC_REQUEST_EVENT,
  MODULE_SYNC_STATE_EVENT,
  MODULE_TAB_META_EVENT,
  parseDetachedWindowContext,
  parsePartWindowContext,
  resolveModuleNavigationTarget,
  type DetachableModule,
  type DetachedTabMetaPayload,
  type ModuleSyncPatchPayload,
  type ModuleSyncStatePayload,
} from "./lib/detachedModules";
import {
  addWorkspaceTab,
  buildAnnotationsRestoreState,
  cloneTabViewport,
  closeWorkspaceTab,
  createDefaultTabViewport,
  createInitialTabsState,
  createWorkspaceTab,
  findMatchingTabForJump,
  formatWorkspaceTabTitle,
  isTabbedModule,
  reorderWorkspaceTabs,
  restorePersistedTabsState,
  type ActiveTabIdByModule,
  type AnnotationsRestoreState,
  type TabbedModule,
  type TabJumpTarget,
  type TabsByModule,
  type WorkspaceTab,
  type WorkspaceTabViewport,
} from "./lib/workspaceTabs";
import {
  buildDimensionHighlightScrollRequest,
  computeHighlightUnionRegion,
  shouldBlockWindowClose,
  shouldClearDirtyAfterSave,
  shouldHandleDrawingDimensionShortcut,
} from "./lib/viewerState";
import {
  applyMetrologyDesignDelete,
  applyMetrologyDesignUpdate,
  createMetrologyDesign,
  duplicateMetrologyDesign,
  previewMetrologyDesignRebind,
  rebindMetrologyDesignToAnnotset,
} from "./lib/metrology";
import {
  DEFAULT_UI_ZOOM,
  formatUiZoomPercent,
  normalizeUiZoom,
  resolveUiZoomShortcut,
  stepUiZoom,
} from "./lib/uiZoom";
import {
  resolveDroppedProjectFile,
  type DroppedProjectResolution,
} from "./lib/projectFileDrop";
import {
  addModelViewToAnnotset,
  applyDraftUpdatedToDrawingList,
  canModifyDrawing2d3d,
  canOpenPromoteModal,
  validateDrawingVersionUpdate,
  clampPageForUpdatedDrawing,
  collectRemoteCloneBlobTransfers,
  cloneOfficialToDraft as cloneOfficialToDraftLocal,
  cloneSavedView,
  createBlankDraftDrawing as createBlankDraftDrawingLocal,
  isDraftDrawing,
  promoteDraftToOfficial as promoteDraftToOfficialLocal,
  validateOfficialVersion,
} from "./lib/draftDrawings";
import type {
  ActiveModule,
  AnnotationKind,
  Dimension,
  DiscussionMention,
  DrawingEntry,
  DrawingAnnotsetMode,
  GridColDirection,
  GridRowDirection,
  MarkerPosition,
  MeasurementDataset,
  MeasurementType,
  MetrologyDesign,
  MetrologySubModule,
  Model3dAttachment,
  Model3dSavedView,
  PageGridConfig,
  Part,
  PointGroup,
  PointGroupCalibration,
  ProjectData,
  ProjectWorkspaceState,
  ToleranceAnalysis,
} from "./types/project";

const EMPTY_POINT_GROUPS: PointGroup[] = [];
const EMPTY_MEASUREMENTS: MeasurementDataset[] = [];
const EMPTY_METROLOGY_DESIGNS: MetrologyDesign[] = [];
const EMPTY_TOLERANCE_ANALYSES: ToleranceAnalysis[] = [];

interface StatusMessage {
  kind: "info" | "error";
  text: string;
}

export default function App() {
  const detachedContext = useMemo(
    () =>
      parseDetachedWindowContext(
        typeof window !== "undefined" ? window.location.search : "",
      ),
    [],
  );
  const isDetachedWindow = detachedContext !== null;
  const partWindowContext = useMemo(
    () =>
      parsePartWindowContext(
        typeof window !== "undefined" ? window.location.search : "",
      ),
    [],
  );
  const isPartWindow = partWindowContext !== null;
  const isSubWindow = isDetachedWindow || isPartWindow;
  const [openPartWindows, setOpenPartWindows] = useState<
    Record<string, string>
  >({});
  const openPartWindowsRef = useRef(openPartWindows);
  openPartWindowsRef.current = openPartWindows;
  const openPartWindowIds = useMemo(
    () => new Set(Object.keys(openPartWindows)),
    [openPartWindows],
  );
  const partWindowInitializedRef = useRef(false);
  const pendingPartWindowLocateRef = useRef<
    Record<
      string,
      { drawingId: string; annotsetId: string; dimensionId: string }
    >
  >({});
  const windowBoundsCacheRef = useRef<
    Record<string, PersistedWindowBoundsPayload>
  >({});
  const lastSyncedProjectRef = useRef<ProjectData | null>(null);
  const lastBroadcastProjectRef = useRef<ProjectData | null>(null);
  const lastBroadcastMetaRef = useRef<string>("");
  const syncedChildLabelsRef = useRef<Set<string>>(new Set());
  const [detachedModules, setDetachedModules] = useState<Set<DetachableModule>>(
    () => new Set(),
  );
  const detachedModulesRef = useRef(detachedModules);
  detachedModulesRef.current = detachedModules;
  const applyingSyncRef = useRef(false);
  const syncRevisionRef = useRef(0);
  const pendingChildDirtyRef = useRef(false);
  const tabInitializedRef = useRef(false);
  const lastAppliedScrollPageKeyRef = useRef<number | null>(null);
  const lastAppliedScrollSidebarKeyRef = useRef<number | null>(null);
  const lastAppliedAnnotLocateKeyRef = useRef<number | null>(null);
  const projectNameForSyncRef = useRef<string | null>(null);

  const [tabsByModule, setTabsByModule] = useState<TabsByModule>(
    () => createInitialTabsState().tabsByModule,
  );
  const [activeTabIdByModule, setActiveTabIdByModule] =
    useState<ActiveTabIdByModule>(
      () => createInitialTabsState().activeTabIdByModule,
    );
  const tabsByModuleRef = useRef(tabsByModule);
  tabsByModuleRef.current = tabsByModule;
  const activeTabIdByModuleRef = useRef(activeTabIdByModule);
  activeTabIdByModuleRef.current = activeTabIdByModule;
  const tabViewportMapRef = useRef<Record<string, WorkspaceTabViewport>>({});
  const restoreKeySeqRef = useRef(0);

  const resetTabsState = useCallback(
    (seed?: Partial<Omit<WorkspaceTab, "id" | "module">>) => {
      tabViewportMapRef.current = {};
      const initial = createInitialTabsState(seed);
      setTabsByModule(initial.tabsByModule);
      setActiveTabIdByModule(initial.activeTabIdByModule);
    },
    [],
  );

  const [activeModule, setActiveModuleState] = useState<ActiveModule>(
    () => detachedContext?.module ?? (partWindowContext ? "drawing" : "project"),
  );
  const setActiveModule = useCallback(
    (nextModule: ActiveModule) => {
      const target = resolveModuleNavigationTarget({
        currentWindow: detachedContext ? "detached" : "host",
        detachedModule: detachedContext?.module ?? null,
        targetModule: nextModule,
        hostDetachedModules: detachedModulesRef.current,
      });
      if (target === "noop") {
        return;
      }
      if (target === "relay_to_host" && detachedContext) {
        void relayWindowMessage(
          detachedContext.hostWindowLabel,
          MODULE_SYNC_PATCH_EVENT,
          {
            kind: "navigate",
            sourceWindow: getCurrentWindow().label,
            sourceModule: detachedContext.module,
            targetModule: nextModule,
            focusHost: true,
          } satisfies ModuleSyncPatchPayload,
        );
        return;
      }
      if (target === "focus_detached") {
        void openModuleWindow({
          module: nextModule,
          projectName: projectNameForSyncRef.current,
          moduleLabel: moduleDisplayLabelRef.current(nextModule),
        });
        return;
      }
      setActiveModuleState(nextModule);
    },
    [detachedContext],
  );
  const [project, setProject] = useState<ProjectData | null>(null);
  const [projectFilePath, setProjectFilePath] = useState<string | null>(null);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [activePartId, setActivePartId] = useState<string | null>(null);
  const [drawingSidebarView, setDrawingSidebarView] = useState<
    "drawings" | "dimensions"
  >("drawings");
  const [drawingSidebarWidth, setDrawingSidebarWidth] = useState<number>(() =>
    loadSidebarWidth(DRAWING_LEFT_SIDEBAR_CONFIG),
  );
  useEffect(() => {
    saveSidebarWidth(DRAWING_LEFT_SIDEBAR_CONFIG, drawingSidebarWidth);
  }, [drawingSidebarWidth]);
  const [drawingAnnotsetMode, setDrawingAnnotsetMode] =
    useState<DrawingAnnotsetMode>("annotation");
  const [isViewingDrawingOnly, setIsViewingDrawingOnly] = useState(false);
  const [gridAddAxis, setGridAddAxis] = useState<"x" | "y" | null>(null);
  const [highlightedGridCell, setHighlightedGridCell] = useState<{
    page: number;
    zone: string;
    key: number;
  } | null>(null);
  const [highlightedPage, setHighlightedPage] = useState<{
    page: number;
    key: number;
  } | null>(null);
  const autoEditVersionTokenRef = useRef<number>(0);
  const [autoEditDrawingVersionRequest, setAutoEditDrawingVersionRequest] =
    useState<AutoEditDrawingVersionRequest | null>(null);

  const [activeDrawingId, setActiveDrawingId] = useState<string | null>(null);
  const [activeAnnotsetId, setActiveAnnotsetId] = useState<
    string | null
  >(null);
  const [activeMeasurementDatasetId, setActiveMeasurementDatasetId] = useState<
    string | null
  >(null);
  const [measurementKindTab, setMeasurementKindTab] =
    useState<MeasurementViewTab>("dimensions");
  const [activeMetrologyDesignId, setActiveMetrologyDesignId] = useState<
    string | null
  >(null);
  const [activeSimulationAnalysisId, setActiveSimulationAnalysisId] = useState<
    string | null
  >(null);
  const [activeMetrologySubModule, setActiveMetrologySubModule] =
    useState<MetrologySubModule>("design");
  const [activeMetrologyDimensionId, setActiveMetrologyDimensionId] = useState<
    string | null
  >(null);
  const [metrologySidebarView, setMetrologySidebarView] = useState<
    "designs" | "detail"
  >("designs");
  const [annotationsOverlayOpen, setAnnotationsOverlayOpen] =
    useState<boolean>(false);
  const [annotationsLocateRequest, setAnnotationsLocateRequest] = useState<{
    id: string;
    key: number;
  } | null>(null);
  const [copiedAnnotset, setCopiedAnnotset] =
    useState<AnnotsetClipboardPayload | null>(null);
  const [copiedPageGrid, setCopiedPageGrid] = useState<{
    grid: PageGridConfig;
    sourceLabel: string;
  } | null>(null);
  const [reviewRunning, setReviewRunning] = useState<boolean>(false);
  const [promoteDraftTargetId, setPromoteDraftTargetId] = useState<string | null>(
    null,
  );
  const [promoteDraftVersionInput, setPromoteDraftVersionInput] =
    useState<string>("");
  const [preferencesOpen, setPreferencesOpen] = useState<boolean>(false);
  const [aboutModalMode, setAboutModalMode] = useState<AboutModalMode | null>(
    null,
  );
  const [pendingLockConflict, setPendingLockConflict] =
    useState<ProjectLockConflict | null>(null);
  const [isForceUnlocking, setIsForceUnlocking] = useState(false);
  const [isProjectEncrypted, setIsProjectEncrypted] = useState(false);
  const [passwordModalState, setPasswordModalState] =
    useState<ProjectPasswordModalState | null>(null);
  const [serverConnectOpen, setServerConnectOpen] = useState(false);
  const [pendingRecentFingerprintMismatch, setPendingRecentFingerprintMismatch] =
    useState<{
      entry: RecentProjectEntry;
      conn: SavedServerConnection;
      expectedFingerprint: string;
      actualFingerprint: string;
    } | null>(null);
  const [retryingRecentFingerprint, setRetryingRecentFingerprint] =
    useState(false);
  const [remoteSession, setRemoteSession] =
    useState<ConnectedServerContext | null>(null);
  const [remotePartCaps, setRemotePartCaps] = useState<
    Record<string, ServerPartCapabilities>
  >({});
  const [remoteResourceRoles, setRemoteResourceRoles] = useState<
    Record<string, ServerResourceRole>
  >({});
  const [resourceCollabTarget, setResourceCollabTarget] = useState<{
    resourceKind: "annotset" | "mtd" | "measurement" | "simulation";
    resourceId: string;
    resourceName: string;
    partId: string;
  } | null>(null);
  const [remotePresence, setRemotePresence] = useState<ServerPresenceEntry[]>([]);
  const [remoteConflict, setRemoteConflict] =
    useState<ServerConflictPayload | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [remoteExportOpen, setRemoteExportOpen] = useState(false);
  const remoteUnitVersionsRef = useRef<Record<string, number>>({});
  const lastSyncedUnitsRef = useRef<Record<string, unknown>>({});
  const loadedUnitKeysRef = useRef<Set<string>>(new Set());
  const remoteHydrationSeqRef = useRef(0);
  const remoteProjectRef = useRef<ProjectData | null>(null);
  const remoteSessionRef = useRef<ConnectedServerContext | null>(null);
  remoteSessionRef.current = remoteSession;
  const remotePartCapsRef = useRef<Record<string, ServerPartCapabilities>>({});
  remotePartCapsRef.current = remotePartCaps;
  const remoteResourceRolesRef = useRef<Record<string, ServerResourceRole>>({});
  remoteResourceRolesRef.current = remoteResourceRoles;
  const activePartIdRef = useRef<string | null>(null);
  activePartIdRef.current = activePartId;
  const inFlightCommitRef = useRef<InFlightUnitCommit | null>(null);
  const commitRemoteDirtyUnitsRef = useRef<() => Promise<void>>(async () => {});
  const restoredRemoteWsRef = useRef<ProjectWorkspaceState | null>(null);
  const applyingRemoteRef = useRef(false);
  const localAutoSaveInFlightRef = useRef(false);
  const localAutoSavePendingRef = useRef(false);
  const remoteSyncInFlightRef = useRef(false);
  const remoteSyncPendingRef = useRef(false);
  const [isPasswordSubmitting, setIsPasswordSubmitting] = useState(false);
  const [appSettings, setAppSettings] = useState<AppSettings>({
    pdfDisplay: { ...DEFAULT_PDF_DISPLAY_SETTINGS },
    geometryDisplay: { ...DEFAULT_GEOMETRY_DISPLAY_SETTINGS },
    drawingSortMode: "custom",
    autoSaveEnabled: false,
    receivePreReleases: false,
    autoDownloadUpdates: true,
    language: DEFAULT_LANGUAGE_PREFERENCE,
    uiZoom: DEFAULT_UI_ZOOM,
    mcp: { ...DEFAULT_MCP_SETTINGS },
    savedServers: [],
    recentProjects: [],
    preferHighPerformanceGpu: false,
  });
  const recentProjectsTouchedRef = useRef(false);
  const activeLocale = useMemo(
    () => resolveLocale(appSettings.language),
    [appSettings.language],
  );
  const t = useMemo(() => createTranslator(activeLocale), [activeLocale]);
  const [mcpStatus, setMcpStatus] = useState<McpServerStatus | null>(null);
  const [updateState, setUpdateState] =
    useState<UpdateStateSnapshot>(INITIAL_UPDATE_STATE);
  const [projectDrawingSortMode, setProjectDrawingSortMode] =
    useState<DrawingSortMode>("custom");
  const [expandedDrawingIds, setExpandedDrawingIds] = useState<string[]>([]);

  const viewportSnapshotRef = useRef<{
    pdfZoom: number | null;
    pdfScrollLeft: number | null;
    pdfScrollTop: number | null;
    pdfCurrentPage: number | null;
    dimensionSidebarScrollTop: number | null;
    projectCanvasZoom: number | null;
    projectCanvasScrollLeft: number | null;
    projectCanvasScrollTop: number | null;
    annotationsMode: "view" | "edit";
    annotationsCategory: string;
    annotationsScrollTop: number | null;
    annotationsSearchQuery: string;
    annotationsEditScrollLeft: number | null;
    annotationsEditScrollTop: number | null;
    annotationsColWidths: Record<string, number>;
    measurementScrollLeft: number | null;
    measurementScrollTop: number | null;
  }>({
    pdfZoom: null,
    pdfScrollLeft: null,
    pdfScrollTop: null,
    pdfCurrentPage: null,
    dimensionSidebarScrollTop: null,
    projectCanvasZoom: null,
    projectCanvasScrollLeft: null,
    projectCanvasScrollTop: null,
    annotationsMode: "view",
    annotationsCategory: "all",
    annotationsScrollTop: null,
    annotationsSearchQuery: "",
    annotationsEditScrollLeft: null,
    annotationsEditScrollTop: null,
    annotationsColWidths: {},
    measurementScrollLeft: null,
    measurementScrollTop: null,
  });

  const [pdfRestoreState, setPdfRestoreState] = useState<{
    key: number;
    zoom: number;
    scrollLeft: number;
    scrollTop: number;
    page?: number | null;
  } | null>(null);
  const [dimSidebarRestoreScroll, setDimSidebarRestoreScroll] = useState<{
    key: number;
    scrollTop: number;
  } | null>(null);
  const [projectRestoreViewport, setProjectRestoreViewport] = useState<{
    key: number;
    zoom: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [annotationsRestoreState, setAnnotationsRestoreState] =
    useState<AnnotationsRestoreState | null>(null);
  const [measurementRestoreScroll, setMeasurementRestoreScroll] = useState<{
    key: number;
    scrollLeft?: number;
    scrollTop?: number;
  } | null>(null);
  const [compareTarget, setCompareTarget] = useState<{
    drawingId: string;
    revisionId: string;
  } | null>(null);
  const [compareBasePdfBytes, setCompareBasePdfBytes] =
    useState<Uint8Array | null>(null);
  const compareLoadSeqRef = useRef<number>(0);

  const handlePdfViewportChange = useCallback(
    (state: {
      zoom: number;
      scrollLeft: number;
      scrollTop: number;
      page: number;
    }) => {
      viewportSnapshotRef.current.pdfZoom = state.zoom;
      viewportSnapshotRef.current.pdfScrollLeft = state.scrollLeft;
      viewportSnapshotRef.current.pdfScrollTop = state.scrollTop;
      viewportSnapshotRef.current.pdfCurrentPage = state.page;
      const tabId = activeTabIdByModuleRef.current.drawing;
      if (tabId) {
        tabViewportMapRef.current[tabId] = {
          ...(tabViewportMapRef.current[tabId] ?? createDefaultTabViewport()),
          pdfZoom: state.zoom,
          pdfScrollLeft: state.scrollLeft,
          pdfScrollTop: state.scrollTop,
          pdfCurrentPage: state.page,
        };
      }
    },
    [],
  );

  const handleDimSidebarScrollChange = useCallback((scrollTop: number) => {
    viewportSnapshotRef.current.dimensionSidebarScrollTop = scrollTop;
    const tabId = activeTabIdByModuleRef.current.drawing;
    if (tabId) {
      tabViewportMapRef.current[tabId] = {
        ...(tabViewportMapRef.current[tabId] ?? createDefaultTabViewport()),
        dimensionSidebarScrollTop: scrollTop,
      };
    }
  }, []);

  const handleProjectViewportChange = useCallback(
    (state: { zoom: number; scrollLeft: number; scrollTop: number }) => {
      viewportSnapshotRef.current.projectCanvasZoom = state.zoom;
      viewportSnapshotRef.current.projectCanvasScrollLeft = state.scrollLeft;
      viewportSnapshotRef.current.projectCanvasScrollTop = state.scrollTop;
    },
    [],
  );

  const handleAnnotationsStateChange = useCallback(
    (state: AnnotationsWorkspaceSnapshot) => {
      const clonedWidths = { ...state.colWidths };
      viewportSnapshotRef.current.annotationsMode = state.mode;
      viewportSnapshotRef.current.annotationsCategory = state.category;
      viewportSnapshotRef.current.annotationsScrollTop = state.scrollTop;
      viewportSnapshotRef.current.annotationsSearchQuery = state.searchQuery;
      viewportSnapshotRef.current.annotationsEditScrollLeft =
        state.editScrollLeft;
      viewportSnapshotRef.current.annotationsEditScrollTop =
        state.editScrollTop;
      viewportSnapshotRef.current.annotationsColWidths = clonedWidths;
      const tabId = activeTabIdByModuleRef.current.drawing;
      if (tabId) {
        tabViewportMapRef.current[tabId] = {
          ...(tabViewportMapRef.current[tabId] ?? createDefaultTabViewport()),
          annotationsMode: state.mode,
          annotationsCategory: state.category,
          annotationsScrollTop: state.scrollTop,
          annotationsSearchQuery: state.searchQuery,
          annotationsEditScrollLeft: state.editScrollLeft,
          annotationsEditScrollTop: state.editScrollTop,
          annotationsColWidths: clonedWidths,
        };
      }
    },
    [],
  );

  const openAnnotationsOverlay = useCallback(() => {
    const tabId = activeTabIdByModuleRef.current.drawing;
    const vp =
      (tabId ? tabViewportMapRef.current[tabId] : null) ??
      viewportSnapshotRef.current;
    const restoreKey =
      Date.now() * 1000 + (++restoreKeySeqRef.current % 1000);
    setAnnotationsRestoreState(buildAnnotationsRestoreState(vp, restoreKey));
    setAnnotationsOverlayOpen(true);
  }, []);

  const handleMeasurementScrollStateChange = useCallback(
    (scrollLeft: number, scrollTop: number) => {
      viewportSnapshotRef.current.measurementScrollLeft = scrollLeft;
      viewportSnapshotRef.current.measurementScrollTop = scrollTop;
      const tabId = activeTabIdByModuleRef.current.measurement;
      if (tabId) {
        tabViewportMapRef.current[tabId] = {
          ...(tabViewportMapRef.current[tabId] ?? createDefaultTabViewport()),
          measurementScrollLeft: scrollLeft,
          measurementScrollTop: scrollTop,
        };
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    void loadAppSettings().then((loaded) => {
      if (!cancelled) {
        setAppSettings((prev) => ({
          ...loaded,
          recentProjects: recentProjectsTouchedRef.current
            ? prev.recentProjects
            : loaded.recentProjects,
        }));
        setProjectDrawingSortMode((prev) =>
          project ? prev : loaded.drawingSortMode,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const pdfDisplaySaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pdfDisplaySaveTimerRef.current !== null) {
        window.clearTimeout(pdfDisplaySaveTimerRef.current);
      }
    };
  }, []);

  const schedulePdfDisplaySave = useCallback((nextPdfDisplay: PdfDisplaySettings) => {
    if (pdfDisplaySaveTimerRef.current !== null) {
      window.clearTimeout(pdfDisplaySaveTimerRef.current);
    }
    pdfDisplaySaveTimerRef.current = window.setTimeout(() => {
      pdfDisplaySaveTimerRef.current = null;
      void saveAppSettings({ pdfDisplay: nextPdfDisplay });
    }, 180);
  }, []);

  const handleUpdatePdfDisplay = useCallback(
    (updater: PdfDisplaySettingsUpdater) => {
      setAppSettings((prev) => {
        const rawNext =
          typeof updater === "function"
            ? updater(prev.pdfDisplay)
            : { ...prev.pdfDisplay, ...updater };
        const normalized = normalizePdfDisplaySettings(rawNext);
        schedulePdfDisplaySave(normalized);
        return {
          ...prev,
          pdfDisplay: normalized,
        };
      });
    },
    [schedulePdfDisplaySave],
  );

  const handleUpdateAppSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const normalizedPatch: Partial<AppSettings> = {
        ...patch,
        ...(patch.uiZoom !== undefined
          ? { uiZoom: normalizeUiZoom(patch.uiZoom) }
          : {}),
        ...(patch.pdfDisplay !== undefined
          ? { pdfDisplay: normalizePdfDisplaySettings(patch.pdfDisplay) }
          : {}),
      };
      setAppSettings((prev) => ({
        ...prev,
        ...normalizedPatch,
      }));
      const patchKeys = Object.keys(normalizedPatch);
      if (
        patchKeys.length === 1 &&
        normalizedPatch.pdfDisplay !== undefined
      ) {
        schedulePdfDisplaySave(normalizedPatch.pdfDisplay);
        return;
      }
      if (
        normalizedPatch.pdfDisplay !== undefined &&
        pdfDisplaySaveTimerRef.current !== null
      ) {
        window.clearTimeout(pdfDisplaySaveTimerRef.current);
        pdfDisplaySaveTimerRef.current = null;
      }
      void saveAppSettings(normalizedPatch);
      if (
        normalizedPatch.receivePreReleases !== undefined ||
        normalizedPatch.autoDownloadUpdates !== undefined
      ) {
        const nextPre =
          normalizedPatch.receivePreReleases ?? appSettings.receivePreReleases;
        const nextAuto =
          normalizedPatch.autoDownloadUpdates ?? appSettings.autoDownloadUpdates;
        void checkForUpdates({
          includePreReleases: nextPre,
          autoDownload: nextAuto,
          silent: true,
        }).then(setUpdateState).catch(() => {});
      }
    },
    [
      appSettings.autoDownloadUpdates,
      appSettings.receivePreReleases,
      schedulePdfDisplaySave,
    ],
  );

  useEffect(() => {
    void applyUiZoom(appSettings.uiZoom);
  }, [appSettings.uiZoom]);

  useEffect(() => installWindowsSmoothWheel(), []);

  useEffect(() => {
    let cancelled = false;
    void getMcpStatus().then((st) => {
      if (!cancelled) setMcpStatus(st);
    });
    return () => {
      cancelled = true;
    };
  }, [preferencesOpen]);

  const handleApplyMcpSettings = useCallback(async (nextMcp: McpSettings) => {
    setAppSettings((prev) => ({
      ...prev,
      mcp: nextMcp,
    }));
    const status = await applyMcpSettings(nextMcp);
    setMcpStatus(status);
    if (status.lastError) {
      setStatus({ kind: "error", text: status.lastError });
    }
  }, []);

  const lastSyncedMcpProjectIdRef = useRef<string | null>(null);
  const pendingAckAnnotsetIdsRef = useRef<Set<string>>(new Set());
  const applyPendingMcpAnnotsetsRef = useRef<
    (payloads: McpCreatedAnnotsetPayload[]) => void
  >(() => {});

  useEffect(() => {
    if (isSubWindow) return;
    let cancelled = false;
    const runSync = () => {
      void syncMcpProjectState(project, projectFilePath).then((missing) => {
        if (!cancelled && missing.length > 0) {
          applyPendingMcpAnnotsetsRef.current(missing);
        }
      });
    };
    const currentId = project?.projectId ?? null;
    if (!project || currentId !== lastSyncedMcpProjectIdRef.current) {
      lastSyncedMcpProjectIdRef.current = currentId;
      runSync();
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setTimeout(runSync, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isSubWindow, project, projectFilePath]);

  const windowTitleLabel = useMemo(
    () => resolveWindowTitleLabel(projectFilePath, project?.name),
    [projectFilePath, project?.name],
  );

  useEffect(() => {
    let active = true;
    void getSharedAnnotsetClipboard().then((raw) => {
      if (!active) return;
      setCopiedAnnotset(isAnnotsetClipboardPayload(raw) ? raw : null);
    });

    let unlisten: (() => void) | null = null;
    if (isTauriRuntime()) {
      void listen<unknown>(ANNOTSET_CLIPBOARD_CHANGED_EVENT, (event) => {
        if (!active) return;
        setCopiedAnnotset(
          isAnnotsetClipboardPayload(event.payload) ? event.payload : null,
        );
      }).then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      });
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== ANNOTSET_CLIPBOARD_STORAGE_KEY) return;
      if (!event.newValue) {
        setCopiedAnnotset(null);
        return;
      }
      try {
        const parsed = JSON.parse(event.newValue) as unknown;
        setCopiedAnnotset(isAnnotsetClipboardPayload(parsed) ? parsed : null);
      } catch {
        setCopiedAnnotset(null);
      }
    };
    window.addEventListener("storage", handleStorage);

    return () => {
      active = false;
      unlisten?.();
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  useEffect(() => {
    if (isSubWindow) return;
    void setWindowTitle(windowTitleLabel);
  }, [isSubWindow, windowTitleLabel]);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1);
  const [fitRequestKey, setFitRequestKey] = useState<number>(0);
  const [scrollToPageRequest, setScrollToPageRequest] =
    useState<ScrollToPageRequest | null>(null);
  const [scrollSidebarRequest, setScrollSidebarRequest] = useState<{
    id: string;
    key: number;
    block?: ScrollLogicalPosition;
  } | null>(null);

  const [selectedDimensionId, setSelectedDimensionId] = useState<string | null>(
    null,
  );
  const [selectedDimensionIds, setSelectedDimensionIds] = useState<string[]>(
    [],
  );
  const [editingDimensionId, setEditingDimensionId] = useState<string | null>(
    null,
  );
  const [placingDimensionId, setPlacingDimensionId] = useState<string | null>(
    null,
  );
  const [pointCaptureState, setPointCaptureState] = useState<{
    dimensionId: string;
    page: number;
    stepIndex: number;
    boxes: Partial<
      Record<
        PointCaptureField,
        { page: number; x: number; y: number; width: number; height: number }
      >
    >;
  } | null>(null);
  const [pointEntrySession, setPointEntrySession] =
    useState<PointEntrySession | null>(null);
  const [copiedPointCalibration, setCopiedPointCalibration] =
    useState<PointGroupCalibration | null>(null);
  const [focusNameKey, setFocusNameKey] = useState<number>(0);
  const [isDirty, setIsDirty] = useState<boolean>(false);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getUpdateState().then((snapshot) => {
      if (!disposed) {
        setUpdateState(snapshot);
      }
    });
    void subscribeUpdateState((snapshot) => {
      if (!disposed) {
        setUpdateState(snapshot);
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void subscribeRecentProjectsUpdated((entries) => {
      if (!disposed) {
        recentProjectsTouchedRef.current = true;
        setAppSettings((prev) => ({ ...prev, recentProjects: entries }));
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const handleCheckForUpdates = useCallback(async () => {
    const snapshot = await checkForUpdates({
      includePreReleases: appSettings.receivePreReleases,
      autoDownload: appSettings.autoDownloadUpdates,
      silent: false,
    });
    setUpdateState(snapshot);
  }, [appSettings.autoDownloadUpdates, appSettings.receivePreReleases]);

  const handleDownloadUpdate = useCallback(async () => {
    const snapshot = await downloadAvailableUpdate(
      appSettings.receivePreReleases,
    );
    setUpdateState(snapshot);
  }, [appSettings.receivePreReleases]);

  const handleInstallUpdate = useCallback(async () => {
    if (isDirty) {
      const proceed = await confirmAction(t("about.confirmRestartUnsaved"), {
        title: t("app.unsavedChangesTitle"),
        kind: "warning",
      });
      if (!proceed) return;
    }
    await installDownloadedUpdate();
  }, [isDirty, t]);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [fileDropOverlay, setFileDropOverlay] = useState<Exclude<
    DroppedProjectResolution,
    { kind: "empty" }
  > | null>(null);
  const isHandlingFileDropRef = useRef<boolean>(false);
  const handleDroppedProjectPathsRef = useRef<
    (paths: string[]) => Promise<void>
  >(async () => {});

  const editingOriginRef = useRef<{
    id: string;
    isNew: boolean;
    snapshot: Dimension | null;
  } | null>(null);
  const isDirtyRef = useRef<boolean>(isDirty);
  isDirtyRef.current = isDirty;
  const isSavingRef = useRef<boolean>(false);
  const editRevisionRef = useRef<number>(0);
  const drawingLoadSeqRef = useRef<number>(0);
  const pageAspectRatiosRef = useRef<number[]>([]);
  const suppressPdfToSidebarSyncUntilRef = useRef<number>(0);
  const lastSelectedDimensionIdRef = useRef<string | null>(null);
  const applyPointCaptureRef = useRef<() => Promise<void>>(async () => {});
  const advancePointCaptureStepRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (selectedDimensionId) {
      lastSelectedDimensionIdRef.current = selectedDimensionId;
    }
  }, [selectedDimensionId]);

  useEffect(() => {
    if (
      pointCaptureState &&
      (!editingDimensionId ||
        pointCaptureState.dimensionId !== editingDimensionId)
    ) {
      setPointCaptureState(null);
    }
  }, [editingDimensionId, pointCaptureState]);

  useEffect(() => {
    setPointEntrySession(null);
  }, [activeDrawingId]);

  const clearSelection = useCallback(() => {
    setSelectedDimensionId(null);
    setSelectedDimensionIds([]);
  }, []);

  const markDirty = useCallback(() => {
    editRevisionRef.current += 1;
    if (isSubWindow) {
      pendingChildDirtyRef.current = true;
    }
    setIsDirty(true);
  }, [isSubWindow]);

  const applyPendingMcpAnnotsets = useCallback(
    (payloads: McpCreatedAnnotsetPayload[]) => {
      if (payloads.length === 0) return;
      let mergedResult: ReturnType<typeof mergeMcpCreatedAnnotsets> | null = null;
      setProject((prev) => {
        const res = mergeMcpCreatedAnnotsets(prev, payloads);
        mergedResult = res;
        return res.mergedPayloads.length > 0 && res.project ? res.project : prev;
      });
      if (!mergedResult) return;
      const result: ReturnType<typeof mergeMcpCreatedAnnotsets> = mergedResult;
      for (const id of result.presentAnnotsetIds) {
        pendingAckAnnotsetIdsRef.current.add(id);
      }
      if (result.rejected.length > 0) {
        void ackMcpAnnotsetCreated({
          ackedIds: [],
          rejected: result.rejected,
        });
      }
      if (result.mergedPayloads.length > 0) {
        markDirty();
        if (result.mergedPayloads.length === 1) {
          const single = result.mergedPayloads[0];
          const count = single.dimensions.length;
          setStatus({
            kind: "info",
            text: `AI created annotset "${single.annotset.name}" (${count} ${count === 1 ? "annotation" : "annotations"})`,
          });
        } else {
          setStatus({
            kind: "info",
            text: `AI created ${result.mergedPayloads.length} annotsets`,
          });
        }
      }
    },
    [markDirty],
  );
  applyPendingMcpAnnotsetsRef.current = applyPendingMcpAnnotsets;

  const pullPendingMcpAnnotsets = useCallback(async () => {
    if (isSubWindow) return;
    const pending = await getPendingMcpAnnotsets();
    if (pending.length > 0) {
      applyPendingMcpAnnotsets(pending);
    }
  }, [applyPendingMcpAnnotsets, isSubWindow]);

  useEffect(() => {
    if (isSubWindow || !project || pendingAckAnnotsetIdsRef.current.size === 0) {
      return;
    }
    const presentIds = new Set<string>();
    for (const drawing of project.drawings) {
      for (const annotset of drawing.annotsets ?? []) {
        presentIds.add(annotset.id);
      }
    }
    const committedAckIds: string[] = [];
    for (const id of pendingAckAnnotsetIdsRef.current) {
      if (presentIds.has(id)) {
        committedAckIds.push(id);
      }
    }
    if (committedAckIds.length > 0) {
      for (const id of committedAckIds) {
        pendingAckAnnotsetIdsRef.current.delete(id);
      }
      void ackMcpAnnotsetCreated({ ackedIds: committedAckIds });
    }
  }, [isSubWindow, project]);

  useEffect(() => {
    if (isSubWindow) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;

    try {
      void getCurrentWindow()
        .listen("mcp://annotset-created", () => {
          void pullPendingMcpAnnotsets();
        })
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlisten = fn;
            void pullPendingMcpAnnotsets();
          }
        })
        .catch(() => {
          // Ignore outside Tauri runtime
        });
    } catch {
      // Ignore outside Tauri runtime
    }

    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [isSubWindow, pullPendingMcpAnnotsets]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;

    try {
      void getCurrentWindow()
        .listen<McpRenderPageRequest>(
          "mcp://render-page-request",
          (event) => {
            const req = event.payload;
            if (!req?.requestId) return;
            void renderDrawingPageToPng(req)
              .then((result) =>
                completeMcpRenderRequest({
                  requestId: req.requestId,
                  pngBase64: result.pngBase64,
                  width: result.width,
                  height: result.height,
                  renderedMarkerCount: result.renderedMarkerCount,
                  renderedGrid: result.renderedGrid,
                }),
              )
              .catch((err) =>
                completeMcpRenderRequest({
                  requestId: req.requestId,
                  error: err instanceof Error ? err.message : String(err),
                }),
              );
          },
        )
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => {
          // Ignore outside Tauri runtime
        });
    } catch {
      // Ignore outside Tauri runtime
    }

    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  const pdfViewportCaptureRef = useRef<
    (() => { pngBase64: string; width: number; height: number } | null) | null
  >(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const activeDrawingIdRef = useRef(activeDrawingId);
  activeDrawingIdRef.current = activeDrawingId;

  useEffect(() => {
    if (isSubWindow) return;
    let unlistenUpdated: (() => void) | null = null;
    let unlistenCapture: (() => void) | null = null;
    let unlistenClone: (() => void) | null = null;
    let disposed = false;

    try {
      void getCurrentWindow()
        .listen<{
          projectId: string;
          drawingId: string;
          updatedKind: string;
          partId?: string | null;
          drawing: DrawingEntry;
        }>("mcp://draft-updated", (event) => {
          const payload = event.payload;
          if (!payload?.drawingId || !payload?.drawing) return;
          const curProject = projectRef.current;
          if (!curProject || curProject.projectId !== payload.projectId) return;

          setProject((prev) => {
            if (!prev || prev.projectId !== payload.projectId) return prev;
            const nextDrawings = applyDraftUpdatedToDrawingList(
              prev.drawings,
              payload.drawing,
            );
            const isLinked = prev.parts.some((p) =>
              p.drawingIds.includes(payload.drawingId),
            );
            const targetPartId = payload.partId?.trim() || null;
            const nextParts =
              !isLinked && targetPartId
                ? prev.parts.map((p) =>
                    p.id === targetPartId
                      ? {
                          ...p,
                          drawingIds: [...p.drawingIds, payload.drawingId],
                        }
                      : p,
                  )
                : prev.parts;
            return {
              ...prev,
              drawings: nextDrawings,
              parts: nextParts,
              updatedAt: payload.drawing.updatedAt ?? new Date().toISOString(),
            };
          });
          markDirty();

          if (payload.drawingId === activeDrawingIdRef.current) {
            if (payload.updatedKind === "drawing2d") {
              void getDrawingBytes(payload.drawingId)
                .then((bytes) => {
                  if (activeDrawingIdRef.current !== payload.drawingId) return;
                  drawingLoadSeqRef.current += 1;
                  setPdfBytes(bytes);
                  setCurrentPage((p) =>
                    clampPageForUpdatedDrawing(p, payload.drawing.pageCount),
                  );
                })
                .catch(() => {
                  // Ignore transient read error
                });
            }
          }
        })
        .then((fn) => {
          if (disposed) fn();
          else unlistenUpdated = fn;
        })
        .catch(() => {
          // Ignore outside Tauri runtime
        });

      void getCurrentWindow()
        .listen<{ requestId: string; drawingId: string; mode: string }>(
          "mcp://capture-draft-viewport-request",
          (event) => {
            const req = event.payload;
            if (!req?.requestId) return;
            const mode = req.mode === "2d" ? "2d" : "3d";
            const capture =
              mode === "3d"
                ? geometryViewportRef.current?.capturePngBase64() ?? null
                : pdfViewportCaptureRef.current?.() ?? null;
            if (!capture) {
              void ackCaptureDraftViewport({
                requestId: req.requestId,
                mode,
                error: `Active ${mode.toUpperCase()} viewport is not mounted or has no rendered content.`,
              });
              return;
            }
            void ackCaptureDraftViewport({
              requestId: req.requestId,
              pngBase64: capture.pngBase64,
              width: capture.width,
              height: capture.height,
              mode,
            });
          },
        )
        .then((fn) => {
          if (disposed) fn();
          else unlistenCapture = fn;
        })
        .catch(() => {
          // Ignore outside Tauri runtime
        });

      void getCurrentWindow()
        .listen<{
          requestId: string;
          sourceDrawingId: string;
          version?: string | null;
        }>("mcp://clone-drawing-to-draft-request", async (event) => {
          const req = event.payload;
          if (!req?.requestId || !req?.sourceDrawingId) return;
          try {
            const cloned = await cloneToDraftRef.current(
              req.sourceDrawingId,
              req.version ?? undefined,
            );
            await ackCloneDrawingToDraft({
              requestId: req.requestId,
              drawing: cloned,
            });
          } catch (err) {
            await ackCloneDrawingToDraft({
              requestId: req.requestId,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        })
        .then((fn) => {
          if (disposed) fn();
          else unlistenClone = fn;
        })
        .catch(() => {
          // Ignore outside Tauri runtime
        });
    } catch {
      // Ignore outside Tauri runtime
    }

    return () => {
      disposed = true;
      if (unlistenUpdated) unlistenUpdated();
      if (unlistenCapture) unlistenCapture();
      if (unlistenClone) unlistenClone();
    };
  }, [isSubWindow, markDirty]);

  const activePart = useMemo(
    () => project?.parts.find((p) => p.id === activePartId) ?? null,
    [project?.parts, activePartId],
  );

  const activePartCaps = useMemo<ServerPartCapabilities | null>(() => {
    if (!remoteSession) return null;
    if (activePartId && remotePartCaps[activePartId]) {
      return remotePartCaps[activePartId];
    }
    if (remoteSession.user.isServerAdmin) {
      return {
        canView: true,
        canManageParts: true,
        canManageDrawings: true,
        canManageAnnotsets: true,
        canManageMetrology: true,
        canManageMeasurements: true,
        canManageSimulation: true,
        canEditContents: true,
        drawingRole: "admin",
        annotsetRole: "admin",
        metrologyRole: "admin",
        measurementRole: "admin",
        simulationRole: "admin",
      };
    }
    if (remoteSession.projectSummary.isProjectAdmin) {
      return {
        canView: true,
        canManageParts: true,
        canManageDrawings: false,
        canManageAnnotsets: false,
        canManageMetrology: false,
        canManageMeasurements: false,
        canManageSimulation: false,
        canEditContents: false,
        drawingRole: "none",
        annotsetRole: "none",
        metrologyRole: "none",
        measurementRole: "none",
        simulationRole: "none",
      };
    }
    return null;
  }, [remoteSession, activePartId, remotePartCaps]);

  const canEditDrawings = !remoteSession || Boolean(activePartCaps?.canManageDrawings);
  const canEditAnnotsets = !remoteSession || Boolean(activePartCaps?.canManageAnnotsets);
  const canEditMetrology = !remoteSession || Boolean(activePartCaps?.canManageMetrology);
  const canEditMeasurements = !remoteSession || Boolean(activePartCaps?.canManageMeasurements);
  const canEditSimulation = !remoteSession || Boolean(activePartCaps?.canManageSimulation);

  const canCollaborateResource = useCallback(
    (kind: "annotset" | "mtd" | "measurement" | "simulation"): boolean => {
      if (!remoteSession || !activePartId) return false;
      if (remoteSession.user.isServerAdmin || remoteSession.projectSummary.isProjectAdmin) {
        return true;
      }
      const caps = remotePartCaps[activePartId];
      if (!caps) return false;
      if (kind === "annotset") return caps.canManageAnnotsets;
      if (kind === "mtd") return caps.canManageMetrology;
      if (kind === "simulation") return Boolean(caps.canManageSimulation);
      return caps.canManageMeasurements;
    },
    [remoteSession, activePartId, remotePartCaps],
  );

  const canManageResourceLifecycle = useCallback(
    (
      kind: "drawing" | "annotset" | "mtd" | "measurement" | "simulation",
      resourceId: string,
    ): boolean => {
      if (!remoteSession) return true;
      if (remoteSession.user.isServerAdmin) return true;
      const caps = activePartId ? remotePartCaps[activePartId] : null;
      const partRole =
        kind === "drawing"
          ? caps?.drawingRole
          : kind === "annotset"
            ? caps?.annotsetRole
            : kind === "mtd"
              ? caps?.metrologyRole
              : kind === "simulation"
                ? caps?.simulationRole
                : caps?.measurementRole;
      if (partRole === "admin") return true;
      if (partRole !== "maintainer") return false;
      const resRole = remoteResourceRoles[`${kind}:${resourceId}`];
      if (resRole === "contributor" || resRole === "other_owner") return false;
      return true;
    },
    [remoteSession, activePartId, remotePartCaps, remoteResourceRoles],
  );

  const activePartDrawings = useMemo<DrawingEntry[]>(() => {
    if (!project?.drawings || !activePart) return [];
    const byId = new Map(project.drawings.map((d) => [d.id, d]));
    return activePart.drawingIds
      .map((id) => byId.get(id))
      .filter((d): d is DrawingEntry => Boolean(d));
  }, [project?.drawings, activePart]);

  const activePartLatestDrawingId = useMemo(
    () => (activePart ? resolveLatestDrawingId(activePart) : null),
    [activePart],
  );

  const dimCountByRevision = useMemo(() => {
    const byRevision = new Map<string, number>();
    if (!project?.drawings || !project?.dimensions) return byRevision;

    const latestByDrawing = new Map<string, string | null>();
    for (const drw of project.drawings) {
      latestByDrawing.set(drw.id, resolveLatestAnnotsetId(drw));
    }

    for (const dim of project.dimensions) {
      const drwId = dim.drawingId ?? dim.marker?.drawingId ?? null;
      if (!drwId) continue;
      const latestRevId = latestByDrawing.get(drwId) ?? null;
      const revId = dim.annotsetId ?? latestRevId;
      if (revId) {
        const key = `${drwId}::${revId}`;
        byRevision.set(key, (byRevision.get(key) ?? 0) + 1);
      }
    }
    return byRevision;
  }, [project?.drawings, project?.dimensions]);

  const activeDrawing = useMemo(
    () => project?.drawings.find((d) => d.id === activeDrawingId) ?? null,
    [project?.drawings, activeDrawingId],
  );
  const pageCount = activeDrawing?.pageCount ?? 1;

  const resolvedActiveRevisionId = useMemo(() => {
    if (!activeDrawing || isViewingDrawingOnly) return null;
    const revisions = activeDrawing.annotsets ?? [];
    if (
      activeAnnotsetId &&
      revisions.some((r) => r.id === activeAnnotsetId)
    ) {
      return activeAnnotsetId;
    }
    return resolveLatestAnnotsetId(activeDrawing);
  }, [activeDrawing, activeAnnotsetId, isViewingDrawingOnly]);

  const activeAnnotset = useMemo(() => {
    if (!activeDrawing || !resolvedActiveRevisionId) return null;
    return (
      (activeDrawing.annotsets ?? []).find(
        (r) => r.id === resolvedActiveRevisionId,
      ) ?? null
    );
  }, [activeDrawing, resolvedActiveRevisionId]);

  const activeMetrologyDesign = useMemo(() => {
    if (!activeMetrologyDesignId) return null;
    return (
      (project?.metrologyDesigns ?? EMPTY_METROLOGY_DESIGNS).find(
        (d) => d.id === activeMetrologyDesignId,
      ) ?? null
    );
  }, [project?.metrologyDesigns, activeMetrologyDesignId]);

  const activeSimulationAnalysis = useMemo(() => {
    if (!activeSimulationAnalysisId) return null;
    return (
      (project?.toleranceAnalyses ?? EMPTY_TOLERANCE_ANALYSES).find(
        (a) => a.id === activeSimulationAnalysisId,
      ) ?? null
    );
  }, [project?.toleranceAnalyses, activeSimulationAnalysisId]);

  const activeMeasurementDataset = useMemo(() => {
    if (!activeMeasurementDatasetId) return null;
    return (
      (project?.measurements ?? EMPTY_MEASUREMENTS).find(
        (m) => m.id === activeMeasurementDatasetId,
      ) ?? null
    );
  }, [project?.measurements, activeMeasurementDatasetId]);

  const canEditActiveAnnotset = useMemo(() => {
    if (!remoteSession) return true;
    if (remoteSession.user.isServerAdmin) return true;
    const caps = activePartId ? remotePartCaps[activePartId] : null;
    const role = caps?.annotsetRole ?? "none";
    if (role === "admin") return true;
    const resRole = resolvedActiveRevisionId
      ? remoteResourceRoles[`annotset:${resolvedActiveRevisionId}`]
      : undefined;
    if (role === "maintainer") return resRole !== "other_owner";
    if (role === "access") return resRole === "contributor";
    return false;
  }, [
    remoteSession,
    activePartId,
    remotePartCaps,
    resolvedActiveRevisionId,
    remoteResourceRoles,
  ]);
  const canEditActiveMetrology = useMemo(() => {
    if (!remoteSession) return true;
    if (remoteSession.user.isServerAdmin) return true;
    const caps = activePartId ? remotePartCaps[activePartId] : null;
    const role = caps?.metrologyRole ?? "none";
    if (role === "admin") return true;
    const resRole = activeMetrologyDesignId
      ? remoteResourceRoles[`mtd:${activeMetrologyDesignId}`]
      : undefined;
    if (role === "maintainer") return resRole !== "other_owner";
    if (role === "access") return resRole === "contributor";
    return false;
  }, [
    remoteSession,
    activePartId,
    remotePartCaps,
    activeMetrologyDesignId,
    remoteResourceRoles,
  ]);
  const canEditActiveMeasurement = useMemo(() => {
    if (!remoteSession) return true;
    if (remoteSession.user.isServerAdmin) return true;
    const caps = activePartId ? remotePartCaps[activePartId] : null;
    const role = caps?.measurementRole ?? "none";
    if (role === "admin") return true;
    const resRole = activeMeasurementDatasetId
      ? remoteResourceRoles[`measurement:${activeMeasurementDatasetId}`]
      : undefined;
    if (role === "maintainer") return resRole !== "other_owner";
    if (role === "access") return resRole === "contributor";
    return false;
  }, [
    remoteSession,
    activePartId,
    remotePartCaps,
    activeMeasurementDatasetId,
    remoteResourceRoles,
  ]);

  const menuBarBreadcrumb = useMemo(
    () =>
      resolveMenuBarBreadcrumb({
        activeModule,
        activeDrawing,
        activeAnnotset,
        activeMetrologyDesign,
        activeMeasurementDataset,
        activeSimulationAnalysis,
      }),
    [
      activeModule,
      activeDrawing,
      activeAnnotset,
      activeMetrologyDesign,
      activeMeasurementDataset,
      activeSimulationAnalysis,
    ],
  );

  const isActiveRevisionLocked = Boolean(activeAnnotset?.locked);

  const activePageGrids = useMemo(
    () => activeAnnotset?.pageGrids ?? [],
    [activeAnnotset],
  );

  const activeDiscussions = useMemo(
    () => activeAnnotset?.discussions ?? [],
    [activeAnnotset],
  );

  const openDiscussionCount = useMemo(
    () => activeDiscussions.filter((d) => d.status !== "resolved").length,
    [activeDiscussions],
  );

  const [dimensionFilter, setDimensionFilter] = useState<DimensionFilterState>(
    DEFAULT_DIMENSION_FILTER,
  );

  useEffect(() => {
    setDimensionFilter(DEFAULT_DIMENSION_FILTER);
  }, [activeDrawingId]);

  const activeDrawingDimensions = useMemo(() => {
    if (!project?.dimensions || !activeDrawingId) return [];
    return project.dimensions.filter((d) => {
      if ((d.drawingId ?? d.marker?.drawingId ?? null) !== activeDrawingId) {
        return false;
      }
      if (!resolvedActiveRevisionId) return true;
      return (
        (d.annotsetId ?? resolvedActiveRevisionId) ===
        resolvedActiveRevisionId
      );
    });
  }, [project?.dimensions, activeDrawingId, resolvedActiveRevisionId]);

  const activeDrawingPointGroups = useMemo(() => {
    if (!project?.pointGroups || !activeDrawingId) return EMPTY_POINT_GROUPS;
    return project.pointGroups.filter((g) => {
      if (g.drawingId !== activeDrawingId) return false;
      if (!resolvedActiveRevisionId) return true;
      return (
        (g.annotsetId ?? resolvedActiveRevisionId) ===
        resolvedActiveRevisionId
      );
    });
  }, [project?.pointGroups, activeDrawingId, resolvedActiveRevisionId]);

  // Automatically bump updatedAt on the active Review whenever its annotations or point groups are mutated
  const prevReviewMutationRef = useRef<{
    scopeKey: string | null;
    dimensions: Dimension[] | undefined;
    pointGroups: PointGroup[] | undefined;
  }>({ scopeKey: null, dimensions: undefined, pointGroups: undefined });

  useEffect(() => {
    const scopeKey =
      project && activeDrawingId && resolvedActiveRevisionId
        ? `${project.projectId}::${activeDrawingId}::${resolvedActiveRevisionId}`
        : null;
    const prev = prevReviewMutationRef.current;
    prevReviewMutationRef.current = {
      scopeKey,
      dimensions: project?.dimensions,
      pointGroups: project?.pointGroups,
    };
    if (isActiveRevisionLocked || !canEditActiveAnnotset || applyingRemoteRef.current) return;
    if (!scopeKey || prev.scopeKey !== scopeKey) return;
    if (
      prev.dimensions === project?.dimensions &&
      prev.pointGroups === project?.pointGroups
    ) {
      return;
    }
    const targetDrawingId = activeDrawingId!;
    const targetRevisionId = resolvedActiveRevisionId!;
    const now = new Date().toISOString();
    setProject((cur) =>
      cur
        ? {
            ...cur,
            drawings: touchAnnotset(
              cur.drawings,
              targetDrawingId,
              targetRevisionId,
              now,
            ),
          }
        : cur,
    );
  }, [
    project?.projectId,
    project?.dimensions,
    project?.pointGroups,
    activeDrawingId,
    resolvedActiveRevisionId,
  ]);

  // Keep selectedDimensionIds pruned to existing items on the active drawing
  useEffect(() => {
    const validIds = new Set(activeDrawingDimensions.map((d) => d.id));
    setSelectedDimensionIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [activeDrawingDimensions]);

  const drawingSwitchOptions = useMemo<DrawingSwitchOption[]>(() => {
    if (!project?.parts || !project?.drawings) return [];
    const partByDrawingId = new Map<string, Part>();
    for (const part of project.parts) {
      for (const drwId of part.drawingIds) {
        partByDrawingId.set(drwId, part);
      }
    }
    return project.drawings.map((drw) => {
      const part = partByDrawingId.get(drw.id);
      const drwTitle = drw.version?.trim()
        ? `Version: ${drw.version.trim()}`
        : drw.filename;
      const label = part
        ? `${part.name.trim() || "Untitled Part"} / ${drwTitle}`
        : drwTitle;
      return { id: drw.id, label };
    });
  }, [project?.parts, project?.drawings]);

  const compareAnnotsetOptions = useMemo<CompareAnnotsetOption[]>(() => {
    if (!project?.drawings || !project?.dimensions || !activeDrawingId) return [];
    const sortedPartDrawings = sortDrawings(
      activePartDrawings,
      projectDrawingSortMode,
    );
    const groups = buildCompareDrawingGroups({
      partDrawings: sortedPartDrawings,
      activeDrawingId,
      activeAnnotsetId: resolvedActiveRevisionId,
      latestDrawingId: activePartLatestDrawingId,
      dimCountByRevision,
    });
    return groups.flatMap((g) => g.annotsets);
  }, [
    project?.drawings,
    project?.dimensions,
    activeDrawingId,
    resolvedActiveRevisionId,
    activePartDrawings,
    projectDrawingSortMode,
    activePartLatestDrawingId,
    dimCountByRevision,
  ]);

  // Clear compare mode when project or active drawing/revision changes
  useEffect(() => {
    setCompareTarget(null);
    setCompareBasePdfBytes(null);
  }, [project?.projectId, activeDrawingId, resolvedActiveRevisionId]);

  const showStatus = useCallback((kind: "info" | "error", text: string) => {
    setStatus({ kind, text });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = resolveUiZoomShortcut(e);
      if (!action) return;
      e.preventDefault();
      const nextZoom =
        action === "reset"
          ? DEFAULT_UI_ZOOM
          : stepUiZoom(appSettings.uiZoom, action);
      if (nextZoom !== appSettings.uiZoom) {
        handleUpdateAppSettings({ uiZoom: nextZoom });
      }
      showStatus(
        "info",
        t("status.uiZoomChanged", { percent: formatUiZoomPercent(nextZoom) }),
      );
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appSettings.uiZoom, handleUpdateAppSettings, showStatus, t]);

  const handleStartCompare = useCallback(
    async (baseDrawingId: string, baseRevisionId: string) => {
      if (!activePartDrawings.some((d) => d.id === baseDrawingId)) {
        return;
      }
      const seq = ++compareLoadSeqRef.current;
      try {
        let bytes: Uint8Array;
        if (baseDrawingId === activeDrawingId && pdfBytes) {
          bytes = pdfBytes;
        } else {
          bytes = await getDrawingBytes(baseDrawingId);
        }
        if (compareLoadSeqRef.current !== seq) return;
        setCompareBasePdfBytes(bytes);
        setCompareTarget({ drawingId: baseDrawingId, revisionId: baseRevisionId });
      } catch (err) {
        if (compareLoadSeqRef.current !== seq) return;
        showStatus(
          "error",
          `Failed to load base drawing for compare: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    },
    [activePartDrawings, activeDrawingId, pdfBytes, showStatus],
  );

  const compareBaseDrawing = useMemo(() => {
    if (!project || !compareTarget) return null;
    return (
      project.drawings.find((d) => d.id === compareTarget.drawingId) ?? null
    );
  }, [project, compareTarget]);

  const compareBaseDimensions = useMemo(() => {
    if (!project || !compareTarget) return [];
    const defaultRevId = makeDefaultAnnotsetId(
      compareTarget.drawingId,
    );
    return project.dimensions.filter(
      (d) =>
        d.drawingId === compareTarget.drawingId &&
        (d.annotsetId ?? defaultRevId) === compareTarget.revisionId,
    );
  }, [project, compareTarget]);

  useEffect(() => {
    if (!status || status.kind === "error") return;
    const timer = window.setTimeout(() => setStatus(null), 3500);
    return () => window.clearTimeout(timer);
  }, [status]);

  const confirmDiscardIfDirty = useCallback(async (): Promise<boolean> => {
    if (!isDirty) return true;
    return confirmAction(t("app.confirmDiscardChanges"), {
      title: t("app.unsavedChangesTitle"),
      kind: "warning",
    });
  }, [isDirty, t]);

  const handleNewProject = useCallback(async () => {
    if (!(await confirmDiscardIfDirty())) return;
    try {
      await clearDrawings();
      await clearProjectPassword();
      await releaseProjectLock();
    } catch {
      // Ignore outside Tauri runtime
    }
    const fresh = createEmptyProject("Untitled Project");
    drawingLoadSeqRef.current += 1;
    setProject(fresh);
    setProjectFilePath(null);
    setIsProjectEncrypted(false);
    setSelectedPartId(null);
    setActivePartId(null);
    setDrawingSidebarView("drawings");
    setActiveDrawingId(null);
    setPdfBytes(null);
    setCurrentPage(1);
    setSelectedDimensionId(null);
    setEditingDimensionId(null);
    setPlacingDimensionId(null);
    setAutoEditDrawingVersionRequest(null);
    setActiveMetrologyDesignId(null);
    setActiveMetrologySubModule("design");
    setActiveMetrologyDimensionId(null);
    setActiveSimulationAnalysisId(null);
    setIsDirty(false);
    setActiveModule("project");
    showStatus("info", t("app.statusCreatedProject"));
  }, [confirmDiscardIfDirty, showStatus, t]);

  const recordRecentProject = useCallback(
    (entry: RecentProjectEntry | null) => {
      if (!entry) return;
      recentProjectsTouchedRef.current = true;
      void upsertRecentProjectSetting(entry).then((nextRecent) => {
        setAppSettings((prev) => ({ ...prev, recentProjects: nextRecent }));
      });
    },
    [],
  );

  const handleRemoveRecentProject = useCallback((id: string) => {
    recentProjectsTouchedRef.current = true;
    void removeRecentProjectSetting(id).then((nextRecent) => {
      setAppSettings((prev) => ({ ...prev, recentProjects: nextRecent }));
    });
  }, []);

  const openProjectFromPath = useCallback(
    async (
      path: string,
      options?: { forceUnlock?: boolean; password?: string },
    ): Promise<boolean> => {
      try {
        if (await focusProjectWindowIfOpen(path)) {
          return true;
        }
        await latestWorkspaceFlushRef.current?.();
        await closeAllDetachedWindows();
        syncedChildLabelsRef.current.clear();
        lastBroadcastProjectRef.current = null;
        lastBroadcastMetaRef.current = "";
        setDetachedModules(new Set());
        setOpenPartWindows({});
        resetTabsState();
        const opened = await openProject(path, options);
        setIsProjectEncrypted(Boolean(opened.isEncrypted));
        setPasswordModalState(null);
      const normalized = normalizeLoadedProject(opened.project);
      const localWs = await loadLocalWorkspaceState(
        buildWorkspaceStateKey({ projectId: normalized.projectId }),
      );
      const ws = localWs ?? normalized.workspaceState ?? null;

      // Resolve remembered part & drawing consistently
      const validDrawingIds = new Set(normalized.drawings.map((d) => d.id));
      const {
        activePartId: initialPartId,
        selectedPartId: initialSelectedPartId,
        activeDrawingId: restoredDrawingId,
      } = resolveRestoredPartAndDrawing({
        parts: normalized.parts,
        drawings: normalized.drawings,
        workspaceState: ws,
        fallbackDrawingId: opened.activeDrawingId,
      });

      const restoredPdfBytes: Uint8Array | null = opened.pdfBytes ?? null;

      const restoredDrawing = restoredDrawingId
        ? normalized.drawings.find((d) => d.id === restoredDrawingId) ?? null
        : null;
      const restoredRevId =
        ws?.activeAnnotsetId &&
        restoredDrawing?.annotsets?.some(
          (r) => r.id === ws.activeAnnotsetId,
        )
          ? ws.activeAnnotsetId
          : resolveLatestAnnotsetId(restoredDrawing);

      const rawWsModule = ws?.activeModule as string | undefined;
      const restoredModule: ActiveModule =
        rawWsModule === "drawing" || rawWsModule === "annotations"
          ? "drawing"
          : rawWsModule === "metrology" ||
              rawWsModule === "measurement" ||
              rawWsModule === "project"
            ? rawWsModule
            : "project";

      const restoredSidebarView: "drawings" | "dimensions" =
        ws?.drawingSidebarView === "dimensions" && restoredDrawingId
          ? "dimensions"
          : "drawings";

      const restoredReviewMode: DrawingAnnotsetMode =
        ws?.drawingAnnotsetMode === "geometry" ||
        ws?.drawingAnnotsetMode === "pages" ||
        ws?.drawingAnnotsetMode === "grid" ||
        ws?.drawingAnnotsetMode === "annotation" ||
        ws?.drawingAnnotsetMode === "discussion"
          ? ws.drawingAnnotsetMode
          : "annotation";

      const restoredSortMode: DrawingSortMode =
        ws?.drawingSortMode === "alpha_asc" ||
        ws?.drawingSortMode === "alpha_desc" ||
        ws?.drawingSortMode === "custom"
          ? ws.drawingSortMode
          : appSettings.drawingSortMode;

      const restoredExpanded = Array.isArray(ws?.expandedDrawingIds)
        ? ws!.expandedDrawingIds.filter((id) => validDrawingIds.has(id))
        : [];

      const restoreKey = Date.now();
      drawingLoadSeqRef.current += 1;
      setProject(normalized);
      setProjectFilePath(path);
      setSelectedPartId(initialSelectedPartId);
      setActivePartId(initialPartId);
      setDrawingSidebarView(restoredSidebarView);
      setDrawingAnnotsetMode(restoredReviewMode);
      setGridAddAxis(null);
      setActiveDrawingId(restoredDrawingId);
      setActiveAnnotsetId(restoredRevId);
      const validMeasIds = new Set(
        (normalized.measurements ?? []).map((m) => m.id),
      );
      setActiveMeasurementDatasetId(
        ws?.activeMeasurementDatasetId &&
          validMeasIds.has(ws.activeMeasurementDatasetId)
          ? ws.activeMeasurementDatasetId
          : (normalized.measurements ?? []).find(
              (m) => m.partId === initialPartId,
            )?.id ?? null,
      );
      setMeasurementKindTab(normalizeMeasurementViewTab(ws?.measurementKindTab));
      const validMtdIds = new Set(
        (normalized.metrologyDesigns ?? []).map((d) => d.id),
      );
      setActiveMetrologyDesignId(
        ws?.activeMetrologyDesignId && validMtdIds.has(ws.activeMetrologyDesignId)
          ? ws.activeMetrologyDesignId
          : (normalized.metrologyDesigns ?? []).find(
              (d) => d.partId === initialPartId,
            )?.id ?? null,
      );
      const validTaIds = new Set(
        (normalized.toleranceAnalyses ?? []).map((a) => a.id),
      );
      setActiveSimulationAnalysisId(
        ws?.activeSimulationAnalysisId &&
          validTaIds.has(ws.activeSimulationAnalysisId)
          ? ws.activeSimulationAnalysisId
          : (normalized.toleranceAnalyses ?? []).find(
              (a) => a.partId === initialPartId,
            )?.id ?? null,
      );
      const rawSub = ws?.activeMetrologySubModule as string | undefined;
      setActiveMetrologySubModule(
        rawSub === "verify" || rawSub === "verification"
          ? "verify"
          : rawSub === "analyze" || rawSub === "msa"
            ? "analyze"
            : "design",
      );
      setActiveMetrologyDimensionId(ws?.activeMetrologyDimensionId ?? null);
      setMetrologySidebarView(
        ws?.metrologySidebarView === "detail" &&
          ws?.activeMetrologyDesignId &&
          validMtdIds.has(ws.activeMetrologyDesignId)
          ? "detail"
          : "designs",
      );
      setPdfBytes(restoredPdfBytes);
      setProjectDrawingSortMode(restoredSortMode);
      setExpandedDrawingIds(restoredExpanded);

      const restoredPage =
        typeof ws?.pdfCurrentPage === "number" && ws.pdfCurrentPage >= 1
          ? ws.pdfCurrentPage
          : 1;
      setCurrentPage(restoredPage);

      const firstDrwDim = restoredDrawingId
        ? normalized.dimensions.find(
            (d) =>
              (d.drawingId ?? d.marker?.drawingId ?? null) ===
                restoredDrawingId &&
              (!restoredRevId ||
                (d.annotsetId ?? restoredRevId) === restoredRevId),
          )
        : undefined;
      setSelectedDimensionId(firstDrwDim?.id ?? null);
      setEditingDimensionId(null);
      setPlacingDimensionId(null);
      setAutoEditDrawingVersionRequest(null);
      setIsDirty(false);
      setActiveModule(restoredModule);
      recordRecentProject(
        createLocalRecentProjectEntry({
          name: normalized.name,
          filePath: path,
        }),
      );

      // Seed snapshot ref with restored values so saving immediately without scrolling preserves them
      viewportSnapshotRef.current = {
        pdfZoom: typeof ws?.pdfZoom === "number" ? ws.pdfZoom : null,
        pdfScrollLeft:
          typeof ws?.pdfScrollLeft === "number" ? ws.pdfScrollLeft : null,
        pdfScrollTop:
          typeof ws?.pdfScrollTop === "number" ? ws.pdfScrollTop : null,
        pdfCurrentPage: restoredPage,
        dimensionSidebarScrollTop:
          typeof ws?.dimensionSidebarScrollTop === "number"
            ? ws.dimensionSidebarScrollTop
            : null,
        projectCanvasZoom:
          typeof ws?.projectCanvasZoom === "number"
            ? ws.projectCanvasZoom
            : null,
        projectCanvasScrollLeft:
          typeof ws?.projectCanvasScrollLeft === "number"
            ? ws.projectCanvasScrollLeft
            : null,
        projectCanvasScrollTop:
          typeof ws?.projectCanvasScrollTop === "number"
            ? ws.projectCanvasScrollTop
            : null,
        annotationsMode:
          ws?.annotationsMode === "edit" ? "edit" : "view",
        annotationsCategory: ws?.annotationsCategory ?? "all",
        annotationsScrollTop:
          typeof ws?.annotationsScrollTop === "number"
            ? ws.annotationsScrollTop
            : null,
        annotationsSearchQuery:
          typeof ws?.annotationsSearchQuery === "string"
            ? ws.annotationsSearchQuery
            : "",
        annotationsEditScrollLeft:
          typeof ws?.annotationsEditScrollLeft === "number"
            ? ws.annotationsEditScrollLeft
            : null,
        annotationsEditScrollTop:
          typeof ws?.annotationsEditScrollTop === "number"
            ? ws.annotationsEditScrollTop
            : null,
        annotationsColWidths: ws?.annotationsColWidths
          ? { ...ws.annotationsColWidths }
          : {},
        measurementScrollLeft:
          typeof ws?.measurementScrollLeft === "number"
            ? ws.measurementScrollLeft
            : null,
        measurementScrollTop:
          typeof ws?.measurementScrollTop === "number"
            ? ws.measurementScrollTop
            : null,
      };

      if (
        restoredDrawingId &&
        typeof ws?.pdfZoom === "number" &&
        ws.pdfZoom > 0
      ) {
        setZoom(ws.pdfZoom);
        setPdfRestoreState({
          key: restoreKey,
          zoom: ws.pdfZoom,
          scrollLeft: ws.pdfScrollLeft ?? 0,
          scrollTop: ws.pdfScrollTop ?? 0,
          page: restoredPage,
        });
      } else {
        setPdfRestoreState(null);
        if (restoredDrawingId) {
          setFitRequestKey((k) => k + 1);
        }
      }

      if (typeof ws?.dimensionSidebarScrollTop === "number") {
        setDimSidebarRestoreScroll({
          key: restoreKey,
          scrollTop: ws.dimensionSidebarScrollTop,
        });
      } else {
        setDimSidebarRestoreScroll(null);
      }

      if (
        typeof ws?.projectCanvasZoom === "number" ||
        typeof ws?.projectCanvasScrollLeft === "number" ||
        typeof ws?.projectCanvasScrollTop === "number"
      ) {
        setProjectRestoreViewport({
          key: restoreKey,
          zoom: ws?.projectCanvasZoom ?? 1,
          scrollLeft: ws?.projectCanvasScrollLeft ?? 0,
          scrollTop: ws?.projectCanvasScrollTop ?? 0,
        });
      } else {
        setProjectRestoreViewport(null);
      }

      if (
        ws?.annotationsMode ||
        ws?.annotationsCategory ||
        typeof ws?.annotationsScrollTop === "number" ||
        typeof ws?.annotationsSearchQuery === "string" ||
        typeof ws?.annotationsEditScrollLeft === "number" ||
        typeof ws?.annotationsEditScrollTop === "number" ||
        ws?.annotationsColWidths
      ) {
        setAnnotationsRestoreState(buildAnnotationsRestoreState(ws, restoreKey));
      } else {
        setAnnotationsRestoreState(null);
      }

      if (
        typeof ws?.measurementScrollLeft === "number" ||
        typeof ws?.measurementScrollTop === "number"
      ) {
        setMeasurementRestoreScroll({
          key: restoreKey,
          scrollLeft: ws?.measurementScrollLeft ?? 0,
          scrollTop: ws?.measurementScrollTop ?? 0,
        });
      } else {
        setMeasurementRestoreScroll(null);
      }

      const mw = ws?.multiWindow;
      if (mw) {
        if (mw.hostBounds) {
          void applyWindowBounds(mw.hostBounds);
        }
        const restoredTabs = restorePersistedTabsState({
          persistedTabsByModule: mw.tabsByModule,
          persistedActiveTabIdByModule: mw.activeTabIdByModule,
          project: normalized,
          fallbackSeed: {
            partId: initialPartId,
            drawingId: restoredDrawingId,
            annotsetId: restoredRevId,
            currentPage: restoredPage,
            drawingSidebarView: restoredSidebarView,
            drawingAnnotsetMode: restoredReviewMode,
            metrologyDesignId:
              ws?.activeMetrologyDesignId && validMtdIds.has(ws.activeMetrologyDesignId)
                ? ws.activeMetrologyDesignId
                : null,
            metrologySubModule:
              rawSub === "verify" || rawSub === "verification"
                ? "verify"
                : rawSub === "analyze" || rawSub === "msa"
                  ? "analyze"
                  : "design",
            metrologySidebarView:
              ws?.metrologySidebarView === "detail" &&
              ws?.activeMetrologyDesignId &&
              validMtdIds.has(ws.activeMetrologyDesignId)
                ? "detail"
                : "designs",
            measurementDatasetId:
              ws?.activeMeasurementDatasetId &&
              validMeasIds.has(ws.activeMeasurementDatasetId)
                ? ws.activeMeasurementDatasetId
                : null,
            measurementKindTab: normalizeMeasurementViewTab(ws?.measurementKindTab),
          },
        });
        tabViewportMapRef.current = {};
        for (const list of Object.values(restoredTabs.tabsByModule)) {
          for (const tab of list) {
            if (tab.viewport) {
              tabViewportMapRef.current[tab.id] = { ...tab.viewport };
            }
          }
        }
        setTabsByModule(restoredTabs.tabsByModule);
        setActiveTabIdByModule(restoredTabs.activeTabIdByModule);

        const nextDetachedMods = new Set<DetachableModule>();
        for (const dm of mw.detachedModules ?? []) {
          if (isDetachableModule(dm.module)) {
            nextDetachedMods.add(dm.module);
            void openModuleWindow({
              module: dm.module,
              projectName: resolveWindowTitleLabel(path, normalized.name),
              moduleLabel: moduleDisplayLabelRef.current(dm.module),
              bounds: dm.bounds ?? null,
            });
          }
        }
        setDetachedModules(nextDetachedMods);

        for (const dt of mw.detachedTabs ?? []) {
          if (!isTabbedModule(dt.module)) continue;
          const mod = dt.module;
          const targetTab = restoredTabs.tabsByModule[mod].find(
            (t) => t.id === dt.tabId,
          );
          if (!targetTab) continue;
          void openModuleWindow({
            module: mod,
            tabId: targetTab.id,
            projectName: resolveWindowTitleLabel(path, normalized.name),
            moduleLabel: moduleDisplayLabelRef.current(mod),
            bounds: dt.bounds ?? null,
          }).then((label) => {
            if (!label) return;
            setTabsByModule((prev) => ({
              ...prev,
              [mod]: prev[mod].map((t) =>
                t.id === targetTab.id
                  ? { ...t, detachedWindowLabel: label }
                  : t,
              ),
            }));
          });
        }

        const nextPartWins: Record<string, string> = {};
        for (const pw of mw.partWindows ?? []) {
          const targetPart = normalized.parts.find((p) => p.id === pw.partId);
          if (!targetPart) continue;
          void openPartWindow({
            partId: pw.partId,
            projectName: resolveWindowTitleLabel(path, normalized.name),
            partName: targetPart.name.trim() || t("app.untitledPart"),
            bounds: pw.bounds ?? null,
          }).then((label) => {
            if (!label) return;
            nextPartWins[pw.partId] = label;
            setOpenPartWindows((prev) => ({ ...prev, [pw.partId]: label }));
          });
        }
      }

      showStatus("info", t("app.statusOpenedProject", { name: normalized.name }));
      return true;
    } catch (err) {
      const pwErr = parseQonePasswordError(err);
      if (pwErr === "password_required" || pwErr === "wrong_password") {
        setPasswordModalState({
          mode: "unlock",
          path,
          forceUnlock: options?.forceUnlock,
          errorMessage:
            pwErr === "wrong_password" ? t("security.wrongPassword") : null,
        });
        return false;
      }
      setPasswordModalState(null);
      const conflict = parseProjectLockConflict(err);
      if (conflict) {
        setPendingLockConflict(conflict);
        return false;
      }
      showStatus("error", err instanceof Error ? err.message : String(err));
      return false;
    }
    },
    [appSettings.drawingSortMode, showStatus, t],
  );

  const handleForceUnlockOpen = useCallback(async () => {
    if (!pendingLockConflict || isForceUnlocking) return;
    const targetPath = pendingLockConflict.path;
    setIsForceUnlocking(true);
    try {
      await openProjectFromPath(targetPath, { forceUnlock: true });
      setPendingLockConflict(null);
    } finally {
      setIsForceUnlocking(false);
    }
  }, [isForceUnlocking, openProjectFromPath, pendingLockConflict]);

  const handleOpenProject = useCallback(async () => {
    if (!(await confirmDiscardIfDirty())) return;
    try {
      const path = await pickOpenProjectFile({
        title: t("dialog.openProjectTitle"),
        filterName: t("dialog.projectFilter"),
      });
      if (!path) return;
      await openProjectFromPath(path);
    } catch (err) {
      showStatus("error", err instanceof Error ? err.message : String(err));
    }
  }, [confirmDiscardIfDirty, openProjectFromPath, showStatus, t]);

  const startupProjectCheckedRef = useRef(false);
  useEffect(() => {
    if (isSubWindow || startupProjectCheckedRef.current) return;
    startupProjectCheckedRef.current = true;
    void takeStartupProjectPath().then((startupPath) => {
      if (startupPath) {
        void openProjectFromPath(startupPath);
      }
    });
  }, [isSubWindow, openProjectFromPath]);

  useEffect(() => {
    if (isSubWindow) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;

    try {
      void getCurrentWindow()
        .listen<string>("qone://open-project-file", (event) => {
          const targetPath = event.payload;
          if (!targetPath) return;
          void openProjectFromPath(targetPath);
        })
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => {
          // Ignore outside Tauri runtime
        });
    } catch {
      // Ignore outside Tauri runtime
    }

    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [openProjectFromPath]);

  handleDroppedProjectPathsRef.current = async (paths: string[]) => {
    const resolved = resolveDroppedProjectFile(paths);
    if (resolved.kind === "empty") return;
    if (resolved.kind === "invalid") {
      showStatus("error", t("app.dropProjectUnsupportedDesc"));
      return;
    }
    if (isHandlingFileDropRef.current) return;
    isHandlingFileDropRef.current = true;
    try {
      if (!(await confirmDiscardIfDirty())) return;
      await openProjectFromPath(resolved.path);
    } catch (err) {
      showStatus("error", err instanceof Error ? err.message : String(err));
    } finally {
      isHandlingFileDropRef.current = false;
    }
  };

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter") {
          const resolved = resolveDroppedProjectFile(event.payload.paths);
          setFileDropOverlay(resolved.kind === "empty" ? null : resolved);
        } else if (event.payload.type === "leave") {
          setFileDropOverlay(null);
        } else if (event.payload.type === "drop") {
          setFileDropOverlay(null);
          void handleDroppedProjectPathsRef.current(event.payload.paths);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      });

    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  const persistProject = useCallback(
    async (forcePrompt: boolean, silent = false) => {
      if (!project || isSavingRef.current) return;
      isSavingRef.current = true;
      try {
        let targetPath = forcePrompt ? null : projectFilePath;
        if (!targetPath) {
          if (silent) return;
          targetPath = await pickSaveProjectFile(project.name, {
            title: t("dialog.saveProjectTitle"),
            filterName: t("dialog.projectFilter"),
          });
          if (!targetPath) return;
        }
        const revisionAtSaveStart = editRevisionRef.current;
        const savedAt = new Date().toISOString();
        const fileStem = targetPath
          .split(/[/\\]/)
          .pop()
          ?.replace(/\.qone$/i, "")
          .trim();
        const drawingStems = new Set(
          project.drawings.map((d) =>
            d.filename.replace(/\.pdf$/i, "").trim().toLowerCase(),
          ),
        );
        const currentNameTrimmed = project.name.trim();
        const shouldSyncNameFromFile =
          Boolean(fileStem) &&
          (!currentNameTrimmed ||
            currentNameTrimmed === "Untitled Project" ||
            drawingStems.has(currentNameTrimmed.toLowerCase()));
        const resolvedProjectName = shouldSyncNameFromFile
          ? fileStem!
          : project.name;
        const vp = viewportSnapshotRef.current;
        const workspaceState: ProjectWorkspaceState = {
          activeModule,
          activePartId,
          activeDrawingId,
          activeAnnotsetId: resolvedActiveRevisionId,
          drawingSidebarView,
          drawingAnnotsetMode,
          drawingSortMode: projectDrawingSortMode,
          expandedDrawingIds,
          pdfZoom: vp.pdfZoom ?? zoom,
          pdfScrollLeft: vp.pdfScrollLeft,
          pdfScrollTop: vp.pdfScrollTop,
          pdfCurrentPage: vp.pdfCurrentPage ?? currentPage,
          dimensionSidebarScrollTop: vp.dimensionSidebarScrollTop,
          projectCanvasZoom: vp.projectCanvasZoom,
          projectCanvasScrollLeft: vp.projectCanvasScrollLeft,
          projectCanvasScrollTop: vp.projectCanvasScrollTop,
          annotationsMode: vp.annotationsMode,
          annotationsCategory: vp.annotationsCategory,
          annotationsScrollTop: vp.annotationsScrollTop,
          annotationsSearchQuery: vp.annotationsSearchQuery,
          annotationsEditScrollLeft: vp.annotationsEditScrollLeft,
          annotationsEditScrollTop: vp.annotationsEditScrollTop,
          annotationsColWidths: vp.annotationsColWidths,
          activeMeasurementDatasetId,
          measurementKindTab,
          measurementScrollLeft: vp.measurementScrollLeft,
          measurementScrollTop: vp.measurementScrollTop,
          activeMetrologyDesignId,
          activeMetrologySubModule,
          activeMetrologyDimensionId,
          metrologySidebarView,
          activeSimulationAnalysisId,
        };
        const snapshot: ProjectData = {
          ...project,
          name: resolvedProjectName,
          updatedAt: savedAt,
          workspaceState: undefined,
        };
        await saveProject(targetPath, snapshot);
        recordRecentProject(
          createLocalRecentProjectEntry({
            name: resolvedProjectName,
            filePath: targetPath,
          }),
        );
        void saveLocalWorkspaceState(
          buildWorkspaceStateKey({ projectId: project.projectId }),
          { ...workspaceState, selectedPartId },
        );
        setProject((prev) =>
          prev
            ? {
                ...prev,
                name: resolvedProjectName,
                updatedAt: savedAt,
                workspaceState: undefined,
              }
            : prev,
        );
        setProjectFilePath(targetPath);
        if (
          shouldClearDirtyAfterSave(
            revisionAtSaveStart,
            editRevisionRef.current,
          )
        ) {
          setIsDirty(false);
        }
        if (!silent) {
          const displayName = targetPath.split(/[\\/]/).pop() ?? targetPath;
          showStatus("info", t("app.statusSavedProject", { name: displayName }));
        }
      } catch (err) {
        const lockLost = parseProjectLockLost(err);
        if (lockLost) {
          showStatus(
            "error",
            t("projectLock.lockLostError", {
              name: extractProjectFilename(lockLost.path),
              holder: formatLockHolderSummary(lockLost.currentHolder),
            }),
          );
          return;
        }
        const lockConflict = parseProjectLockConflict(err);
        if (lockConflict) {
          showStatus(
            "error",
            t("projectLock.saveTargetLockedError", {
              name: extractProjectFilename(lockConflict.path),
              holder: formatLockHolderSummary(lockConflict.holder),
            }),
          );
          return;
        }
        showStatus("error", err instanceof Error ? err.message : String(err));
      } finally {
        isSavingRef.current = false;
      }
    },
    [
      project,
      projectFilePath,
      activeModule,
      activePartId,
      activeDrawingId,
      resolvedActiveRevisionId,
      drawingSidebarView,
      drawingAnnotsetMode,
      projectDrawingSortMode,
      expandedDrawingIds,
      zoom,
      currentPage,
      showStatus,
    ],
  );

  const latestPersistProjectRef = useRef(persistProject);
  latestPersistProjectRef.current = persistProject;

  // Instant per-step auto-save for local .qone projects when enabled in Preferences
  useEffect(() => {
    if (
      isSubWindow ||
      remoteSession ||
      !appSettings.autoSaveEnabled ||
      !isDirty ||
      !project ||
      !projectFilePath
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (localAutoSaveInFlightRef.current) {
        localAutoSavePendingRef.current = true;
        return;
      }
      localAutoSaveInFlightRef.current = true;
      void (async () => {
        try {
          await latestPersistProjectRef.current(false, true);
          while (localAutoSavePendingRef.current) {
            localAutoSavePendingRef.current = false;
            await latestPersistProjectRef.current(false, true);
          }
        } finally {
          localAutoSaveInFlightRef.current = false;
        }
      })();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    remoteSession,
    appSettings.autoSaveEnabled,
    isDirty,
    project,
    projectFilePath,
  ]);

  // Guard window close when there are unsaved changes
  useEffect(() => {
    if (isSubWindow) return;
    let unlisten: (() => void) | null = null;
    try {
      const appWindow = getCurrentWindow();
      void appWindow
        .onCloseRequested(async (event) => {
          if (!shouldBlockWindowClose(isDirtyRef.current)) {
            await latestWorkspaceFlushRef.current?.();
            return;
          }
          event.preventDefault();
          const discard = await confirmAction(
            t("app.confirmDiscardClose"),
            { title: t("app.unsavedChangesTitle"), kind: "warning" },
          );
          if (discard) {
            await latestWorkspaceFlushRef.current?.();
            isDirtyRef.current = false;
            await appWindow.destroy();
          }
        })
        .then((fn) => {
          unlisten = fn;
        });
    } catch {
      // Non-Tauri browser preview environment
    }
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const commitRemoteDirtyUnits = useCallback(async () => {
    const currentSession = remoteSessionRef.current;
    const currentProject = remoteProjectRef.current;
    if (!currentSession || !currentProject || applyingRemoteRef.current) return;
    if (remoteSyncInFlightRef.current) {
      remoteSyncPendingRef.current = true;
      return;
    }
    remoteSyncInFlightRef.current = true;
    try {
      const partCaps = remotePartCapsRef.current;
      const resourceRoles = remoteResourceRolesRef.current;
      const currentActivePartId = activePartIdRef.current;

      const canCommitUnitKey = (unitKey: string): boolean => {
        if (currentSession.projectSummary.isProjectAdmin) return true;
        const syncedPartTree = (lastSyncedUnitsRef.current["part_tree"] as Part[] | undefined) ?? [];
        const resolveDrawingOwnerPartId = (drwId: string): string | null =>
          currentProject.parts.find((p) => p.drawingIds.includes(drwId))?.id ??
          syncedPartTree.find((p) => p.drawingIds.includes(drwId))?.id ??
          null;

        if (unitKey.startsWith("drawing:")) {
          const drwId = unitKey.slice("drawing:".length);
          const pid = resolveDrawingOwnerPartId(drwId);
          return pid ? Boolean(partCaps[pid]?.canManageDrawings) : false;
        }
        if (unitKey.startsWith("annotset:")) {
          if (
            resourceRoles[unitKey] === "contributor" ||
            resourceRoles[unitKey] === "owner"
          ) {
            return true;
          }
          const annId = unitKey.slice("annotset:".length);
          const syncedUnit = lastSyncedUnitsRef.current[unitKey] as
            | { drawingId?: string }
            | undefined;
          const ownerDrw = currentProject.drawings.find((d) =>
            (d.annotsets ?? []).some((a) => a.id === annId),
          );
          const drwId = ownerDrw?.id ?? syncedUnit?.drawingId ?? null;
          const pid = drwId ? resolveDrawingOwnerPartId(drwId) : null;
          return pid ? Boolean(partCaps[pid]?.canManageAnnotsets) : false;
        }
        if (unitKey.startsWith("mtd:") || unitKey.startsWith("metrology:")) {
          if (
            resourceRoles[unitKey] === "contributor" ||
            resourceRoles[unitKey] === "owner"
          ) {
            return true;
          }
          const desId = unitKey.startsWith("mtd:")
            ? unitKey.slice("mtd:".length)
            : unitKey.slice("metrology:".length);
          const syncedDes = lastSyncedUnitsRef.current[unitKey] as
            | { partId?: string | null; drawingId?: string }
            | undefined;
          const des = (currentProject.metrologyDesigns ?? []).find((d) => d.id === desId) ?? syncedDes;
          const pid =
            des?.partId ??
            (des?.drawingId ? resolveDrawingOwnerPartId(des.drawingId) : null) ??
            currentActivePartId;
          return pid ? Boolean(partCaps[pid]?.canManageMetrology) : false;
        }
        if (unitKey.startsWith("measurement:")) {
          if (
            resourceRoles[unitKey] === "contributor" ||
            resourceRoles[unitKey] === "owner"
          ) {
            return true;
          }
          const dsId = unitKey.slice("measurement:".length);
          const syncedDs = lastSyncedUnitsRef.current[unitKey] as
            | { partId?: string | null; drawingId?: string }
            | undefined;
          const ds = (currentProject.measurements ?? []).find((m) => m.id === dsId) ?? syncedDs;
          const pid =
            ds?.partId ??
            (ds?.drawingId ? resolveDrawingOwnerPartId(ds.drawingId) : null) ??
            currentActivePartId;
          return pid ? Boolean(partCaps[pid]?.canManageMeasurements) : false;
        }
        if (unitKey.startsWith("simulation:")) {
          if (
            resourceRoles[unitKey] === "contributor" ||
            resourceRoles[unitKey] === "owner"
          ) {
            return true;
          }
          const simId = unitKey.slice("simulation:".length);
          const syncedSim = lastSyncedUnitsRef.current[unitKey] as
            | { partId?: string | null }
            | undefined;
          const ta =
            (currentProject.toleranceAnalyses ?? []).find((t) => t.id === simId) ??
            syncedSim;
          const pid = ta?.partId ?? currentActivePartId;
          return pid ? Boolean(partCaps[pid]?.canManageSimulation) : false;
        }
        if (unitKey.startsWith("asset:")) {
          return (
            Object.values(partCaps).some((c) => c.canEditContents) ||
            Object.values(resourceRoles).some(
              (r) => r === "contributor" || r === "owner",
            )
          );
        }
        return false;
      };

      const nextUnits = extractUnitsFromProject(currentProject);
      const isLockedImmutableUnit = (unitKey: string): boolean => {
        const prevUnit = lastSyncedUnitsRef.current[unitKey] as
          | { annotset?: { locked?: boolean }; locked?: boolean }
          | undefined;
        const nextUnit = nextUnits[unitKey] as
          | { annotset?: { locked?: boolean }; locked?: boolean }
          | undefined;
        if (unitKey.startsWith("annotset:")) {
          return Boolean(prevUnit?.annotset?.locked) && Boolean(nextUnit?.annotset?.locked);
        }
        if (unitKey.startsWith("metrology:")) {
          return Boolean(prevUnit?.locked) && Boolean(nextUnit?.locked);
        }
        return false;
      };

      const dirtyKeys = diffDirtyUnits(lastSyncedUnitsRef.current, nextUnits).filter(
        (k) => k !== "part_tree" && canCommitUnitKey(k) && !isLockedImmutableUnit(k),
      );
      const deletedKeys = diffDeletedUnits(lastSyncedUnitsRef.current, nextUnits).filter(
        (k) =>
          !k.startsWith("asset:") &&
          loadedUnitKeysRef.current.has(k) &&
          canCommitUnitKey(k),
      );
      if (dirtyKeys.length === 0 && deletedKeys.length === 0) {
        if (remoteProjectRef.current === currentProject && !remoteSyncPendingRef.current) {
          setIsDirty(false);
        } else {
          remoteSyncPendingRef.current = true;
        }
        return;
      }

      for (const unitKey of dirtyKeys) {
        const baseVersion = remoteUnitVersionsRef.current[unitKey] ?? 0;
        inFlightCommitRef.current = {
          unitKey,
          expectedVersion: baseVersion + 1,
        };
        const res = await currentSession.client.call<ServerUnitEnvelope>("project.commitUnit", {
          projectId: currentSession.projectSummary.id,
          unitKey,
          baseVersion,
          payload: nextUnits[unitKey],
          summary: `Updated ${unitKey}`,
        });
        inFlightCommitRef.current = null;
        if (res.status === 200 && res.result) {
          remoteUnitVersionsRef.current[unitKey] = res.result.version;
          lastSyncedUnitsRef.current[unitKey] = nextUnits[unitKey];
          loadedUnitKeysRef.current.add(unitKey);
          setRemoteConflict((prev) => (prev?.unitKey === unitKey ? null : prev));
        } else if (res.status === 409 && res.result) {
          setRemoteConflict(res.result as unknown as ServerConflictPayload);
          return;
        } else {
          setStatus({
            kind: "error",
            text: res.error ?? `Failed to sync ${unitKey}`,
          });
          return;
        }
      }

      for (const unitKey of deletedKeys) {
        const baseVersion = remoteUnitVersionsRef.current[unitKey] ?? 0;
        const res = await currentSession.client.call<{ ok: boolean; version?: number }>(
          "project.deleteUnit",
          {
            projectId: currentSession.projectSummary.id,
            unitKey,
            baseVersion,
          },
        );
        if (res.status === 200) {
          delete remoteUnitVersionsRef.current[unitKey];
          delete lastSyncedUnitsRef.current[unitKey];
          setRemoteConflict((prev) => (prev?.unitKey === unitKey ? null : prev));
        } else if (res.status === 409 && res.result) {
          setRemoteConflict(res.result as unknown as ServerConflictPayload);
          return;
        } else {
          setStatus({
            kind: "error",
            text: res.error ?? `Failed to delete ${unitKey}`,
          });
          return;
        }
      }
      if (remoteProjectRef.current === currentProject && !remoteSyncPendingRef.current) {
        setIsDirty(false);
      } else {
        remoteSyncPendingRef.current = true;
      }
    } finally {
      inFlightCommitRef.current = null;
      remoteSyncInFlightRef.current = false;
      if (remoteSyncPendingRef.current) {
        remoteSyncPendingRef.current = false;
        void commitRemoteDirtyUnitsRef.current();
      }
    }
  }, []);
  commitRemoteDirtyUnitsRef.current = commitRemoteDirtyUnits;

  // Persist per-machine UI/workspace state locally (separate from .qone and settings.json)
  const buildCurrentWorkspaceState = useCallback(
    (boundsMap?: Record<string, PersistedWindowBoundsPayload>): ProjectWorkspaceState => {
      const vp = viewportSnapshotRef.current;
      const bounds = boundsMap ?? windowBoundsCacheRef.current;
      const hostLabel = (() => {
        try {
          return getCurrentWindow().label;
        } catch {
          return "main";
        }
      })();

      const serializedTabsByModule: Record<string, unknown[]> = {};
      const detachedTabs: Array<{
        module: string;
        tabId: string;
        bounds?: PersistedWindowBoundsPayload | null;
      }> = [];
      for (const [mod, list] of Object.entries(tabsByModuleRef.current)) {
        serializedTabsByModule[mod] = list.map((tab) => {
          const liveVp = tabViewportMapRef.current[tab.id] ?? tab.viewport;
          if (tab.detachedWindowLabel) {
            detachedTabs.push({
              module: mod,
              tabId: tab.id,
              bounds: bounds[tab.detachedWindowLabel] ?? null,
            });
          }
          return {
            ...tab,
            detachedWindowLabel: null,
            viewport: liveVp,
          };
        });
      }

      const detachedModulesList = Array.from(detachedModulesRef.current).map(
        (mod) => {
          const childLabel = buildDetachedWindowLabel(hostLabel, mod);
          return {
            module: mod,
            bounds: bounds[childLabel] ?? null,
          };
        },
      );

      const partWindowsList = Object.entries(openPartWindowsRef.current).map(
        ([partId, label]) => ({
          partId,
          bounds: bounds[label] ?? null,
        }),
      );

      return {
        activeModule,
        selectedPartId,
        activePartId,
        activeDrawingId,
        activeAnnotsetId: resolvedActiveRevisionId,
        drawingSidebarView,
        drawingAnnotsetMode,
        drawingSortMode: projectDrawingSortMode,
        expandedDrawingIds,
        pdfZoom: vp.pdfZoom ?? zoom,
        pdfScrollLeft: vp.pdfScrollLeft,
        pdfScrollTop: vp.pdfScrollTop,
        pdfCurrentPage: vp.pdfCurrentPage ?? currentPage,
        dimensionSidebarScrollTop: vp.dimensionSidebarScrollTop,
        projectCanvasZoom: vp.projectCanvasZoom,
        projectCanvasScrollLeft: vp.projectCanvasScrollLeft,
        projectCanvasScrollTop: vp.projectCanvasScrollTop,
        annotationsMode: vp.annotationsMode,
        annotationsCategory: vp.annotationsCategory,
        annotationsScrollTop: vp.annotationsScrollTop,
        annotationsSearchQuery: vp.annotationsSearchQuery,
        annotationsEditScrollLeft: vp.annotationsEditScrollLeft,
        annotationsEditScrollTop: vp.annotationsEditScrollTop,
        annotationsColWidths: vp.annotationsColWidths,
        activeMeasurementDatasetId,
        measurementKindTab,
        measurementScrollLeft: vp.measurementScrollLeft,
        measurementScrollTop: vp.measurementScrollTop,
        activeMetrologyDesignId,
        activeMetrologySubModule,
        activeMetrologyDimensionId,
        metrologySidebarView,
        activeSimulationAnalysisId,
        multiWindow: {
          hostBounds: bounds.host ?? null,
          tabsByModule: serializedTabsByModule,
          activeTabIdByModule: activeTabIdByModuleRef.current,
          detachedModules: detachedModulesList,
          detachedTabs,
          partWindows: partWindowsList,
        },
      };
    },
    [
      activeModule,
      selectedPartId,
      activePartId,
      activeDrawingId,
      resolvedActiveRevisionId,
      drawingSidebarView,
      drawingAnnotsetMode,
      projectDrawingSortMode,
      expandedDrawingIds,
      zoom,
      currentPage,
      activeMeasurementDatasetId,
      measurementKindTab,
      activeMetrologyDesignId,
      activeMetrologySubModule,
      activeMetrologyDimensionId,
      metrologySidebarView,
      activeSimulationAnalysisId,
    ],
  );

  const latestWorkspaceFlushRef = useRef<(() => Promise<void>) | null>(null);
  latestWorkspaceFlushRef.current =
    !isSubWindow && project
      ? async () => {
          const bounds = await getProjectWindowBounds();
          if (Object.keys(bounds).length > 0) {
            windowBoundsCacheRef.current = bounds;
          }
          await saveLocalWorkspaceState(
            buildWorkspaceStateKey({
              projectId: project.projectId,
              remoteServerFingerprint:
                remoteSession?.serverInfo.fingerprint ?? null,
            }),
            buildCurrentWorkspaceState(bounds),
          );
        }
      : null;

  useEffect(() => {
    if (isSubWindow || !project) return;
    const key = buildWorkspaceStateKey({
      projectId: project.projectId,
      remoteServerFingerprint: remoteSession?.serverInfo.fingerprint ?? null,
    });
    const timer = window.setTimeout(() => {
      void getProjectWindowBounds().then((bounds) => {
        if (Object.keys(bounds).length > 0) {
          windowBoundsCacheRef.current = bounds;
        }
        void saveLocalWorkspaceState(key, buildCurrentWorkspaceState(bounds));
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    isSubWindow,
    project?.projectId,
    remoteSession?.serverInfo.fingerprint,
    buildCurrentWorkspaceState,
    tabsByModule,
    activeTabIdByModule,
    detachedModules,
    openPartWindows,
  ]);

  // Always auto-save every step when connected to Q-One Server
  useEffect(() => {
    if (!remoteSession || !project || applyingRemoteRef.current) return;
    const timer = window.setTimeout(() => {
      void commitRemoteDirtyUnits();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [remoteSession, project, commitRemoteDirtyUnits]);

  const handleOpenRemoteProject = useCallback(
    async (ctx: ConnectedServerContext) => {
      await latestWorkspaceFlushRef.current?.();
      const hydrationSeq = ++remoteHydrationSeqRef.current;
      const outlineRes = await ctx.client.call<ServerProjectOutline>("project.outline", {
        projectId: ctx.projectSummary.id,
      });
      if (outlineRes.status !== 200 || !outlineRes.result) {
        throw new Error(outlineRes.error ?? "Failed to load remote project outline.");
      }
      const outline = outlineRes.result;

      // Stage 1: Fetch structural units (part_tree + drawing/asset metadata) in 1 batch RPC for instant open
      const stage1Res = await ctx.client.call<{ units: ServerUnitEnvelope[] }>(
        "project.getUnitsBatch",
        {
          projectId: outline.id,
          prefixes: ["part_tree", "drawing:", "asset:"],
        },
      );
      if (stage1Res.status !== 200 || !stage1Res.result) {
        throw new Error(stage1Res.error ?? "Failed to load project structure.");
      }
      const stage1Envelopes = stage1Res.result.units;
      const { project: assembled, versions } = assembleProjectFromUnits(outline, stage1Envelopes);

      clearRemoteCachedBlobs();
      loadedUnitKeysRef.current = new Set(stage1Envelopes.map((u) => u.unitKey));
      remoteProjectRef.current = assembled;
      setRemoteBlobResolver({
        cacheNamespace: `${ctx.serverInfo.fingerprint}|${outline.id}`,
        fetchBlob: async (archivePath: string) => {
          const bRes = await ctx.client.call<{ bytesBase64: string }>("project.getBlob", {
            projectId: outline.id,
            archivePath,
          });
          if (bRes.status !== 200 || !bRes.result) {
            throw new Error(bRes.error ?? `Failed to load blob ${archivePath}`);
          }
          return fromBase64(bRes.result.bytesBase64);
        },
        resolveDrawingPath: (drawingId: string) =>
          remoteProjectRef.current?.drawings.find((d) => d.id === drawingId)?.archivePath ?? null,
        resolveAssetPath: (assetId: string) =>
          remoteProjectRef.current?.assets?.find((a) => a.id === assetId)?.archivePath ??
          `assets/${assetId}.png`,
      });

      const remoteWs = await loadLocalWorkspaceState(
        buildWorkspaceStateKey({
          projectId: outline.id,
          remoteServerFingerprint: ctx.serverInfo.fingerprint,
        }),
      );
      restoredRemoteWsRef.current = remoteWs;

      remoteUnitVersionsRef.current = versions;
      lastSyncedUnitsRef.current = extractUnitsFromProject(assembled);
      setRemotePartCaps(outline.partCapabilities ?? {});
      setRemoteResourceRoles(outline.resourceRoles ?? {});
      setRemoteConflict(null);
      setRemotePresence([]);
      setRemoteSession(ctx);
      setProject(assembled);
      setProjectFilePath(null);
      setIsProjectEncrypted(ctx.serverInfo.encryptedMode);

      const validDrwIds = new Set(assembled.drawings.map((d) => d.id));
      const {
        activePartId: restoredActivePart,
        selectedPartId: restoredSelectedPart,
        activeDrawingId: restoredDrwId,
      } = resolveRestoredPartAndDrawing({
        parts: assembled.parts,
        drawings: assembled.drawings,
        workspaceState: remoteWs,
      });
      const restoredDrw = restoredDrwId
        ? assembled.drawings.find((d) => d.id === restoredDrwId) ?? null
        : null;
      const rawRemoteMod = remoteWs?.activeModule as string | undefined;
      const restoredMod: ActiveModule =
        rawRemoteMod === "drawing" || rawRemoteMod === "annotations"
          ? "drawing"
          : rawRemoteMod === "metrology" ||
              rawRemoteMod === "measurement" ||
              rawRemoteMod === "project"
            ? rawRemoteMod
            : "project";

      setSelectedPartId(restoredSelectedPart);
      setActivePartId(restoredActivePart);
      setActiveDrawingId(restoredDrwId);
      setActiveAnnotsetId(
        remoteWs?.activeAnnotsetId &&
          restoredDrw?.annotsets?.some((r) => r.id === remoteWs.activeAnnotsetId)
          ? remoteWs.activeAnnotsetId
          : restoredDrw?.latestAnnotsetId ?? restoredDrw?.annotsets?.[0]?.id ?? null,
      );
      setDrawingSidebarView(
        remoteWs?.drawingSidebarView === "dimensions" && restoredDrwId
          ? "dimensions"
          : "drawings",
      );
      setDrawingAnnotsetMode(
        remoteWs?.drawingAnnotsetMode === "pages" ||
          remoteWs?.drawingAnnotsetMode === "grid" ||
          remoteWs?.drawingAnnotsetMode === "annotation" ||
          remoteWs?.drawingAnnotsetMode === "discussion"
          ? remoteWs.drawingAnnotsetMode
          : "annotation",
      );
      setExpandedDrawingIds(
        Array.isArray(remoteWs?.expandedDrawingIds)
          ? remoteWs!.expandedDrawingIds.filter((id) => validDrwIds.has(id))
          : [],
      );
      if (typeof remoteWs?.pdfZoom === "number") {
        setZoom(remoteWs.pdfZoom);
      }
      setCurrentPage(
        typeof remoteWs?.pdfCurrentPage === "number" && remoteWs.pdfCurrentPage >= 1
          ? remoteWs.pdfCurrentPage
          : 1,
      );
      setMeasurementKindTab(normalizeMeasurementViewTab(remoteWs?.measurementKindTab));
      setActiveMetrologySubModule(
        remoteWs?.activeMetrologySubModule === "verify" ||
          remoteWs?.activeMetrologySubModule === "analyze" ||
          remoteWs?.activeMetrologySubModule === "design"
          ? remoteWs.activeMetrologySubModule
          : "design",
      );
      setActiveModule(restoredMod);
      setPdfBytes(null);
      setIsDirty(false);
      recordRecentProject(
        createRemoteRecentProjectEntry({
          name: assembled.name || ctx.projectSummary.name,
          serverId: ctx.connection.id,
          serverLabel: ctx.connection.label,
          serverUrl: ctx.connection.url,
          projectId: ctx.projectSummary.id,
        }),
      );
      if (remoteWs?.multiWindow?.hostBounds) {
        void applyWindowBounds(remoteWs.multiWindow.hostBounds);
      }
      if (remoteWs?.multiWindow?.tabsByModule) {
        const restoredRemoteTabs = restorePersistedTabsState({
          persistedTabsByModule: remoteWs.multiWindow.tabsByModule,
          persistedActiveTabIdByModule: remoteWs.multiWindow.activeTabIdByModule,
          project: assembled,
          fallbackSeed: {
            partId: restoredActivePart,
            drawingId: restoredDrwId,
          },
        });
        tabViewportMapRef.current = {};
        for (const list of Object.values(restoredRemoteTabs.tabsByModule)) {
          for (const tab of list) {
            if (tab.viewport) {
              tabViewportMapRef.current[tab.id] = { ...tab.viewport };
            }
          }
        }
        setTabsByModule(restoredRemoteTabs.tabsByModule);
        setActiveTabIdByModule(restoredRemoteTabs.activeTabIdByModule);
      }

      // Stage 2: Hydrate remaining units (annotsets, metrology, measurements) in background chunks
      const remainingKeys = outline.units
        .map((u) => u.unitKey)
        .filter((k) => !loadedUnitKeysRef.current.has(k));
      if (remainingKeys.length > 0) {
        void (async () => {
          const CHUNK_SIZE = 50;
          for (let i = 0; i < remainingKeys.length; i += CHUNK_SIZE) {
            if (remoteHydrationSeqRef.current !== hydrationSeq) return;
            const chunk = remainingKeys.slice(i, i + CHUNK_SIZE);
            try {
              const res = await ctx.client.call<{ units: ServerUnitEnvelope[] }>(
                "project.getUnitsBatch",
                {
                  projectId: outline.id,
                  unitKeys: chunk,
                },
              );
              if (remoteHydrationSeqRef.current !== hydrationSeq) return;
              if (res.status !== 200 || !res.result) continue;
              const batch = res.result.units;
              for (const env of batch) {
                remoteUnitVersionsRef.current[env.unitKey] = env.version;
                lastSyncedUnitsRef.current[env.unitKey] = env.payload;
                loadedUnitKeysRef.current.add(env.unitKey);
              }
              applyingRemoteRef.current = true;
              setProject((prev) => {
                if (!prev) return prev;
                let next = prev;
                for (const env of batch) {
                  next = applyRemoteUnitUpdate(next, env.unitKey, env.payload);
                }
                remoteProjectRef.current = next;
                const pendingWs = restoredRemoteWsRef.current;
                if (pendingWs) {
                  if (pendingWs.activeAnnotsetId) {
                    const drw = next.drawings.find((d) => d.id === restoredDrwId);
                    if (drw?.annotsets?.some((a) => a.id === pendingWs.activeAnnotsetId)) {
                      setActiveAnnotsetId(pendingWs.activeAnnotsetId);
                    }
                  }
                  if (
                    pendingWs.activeMeasurementDatasetId &&
                    (next.measurements ?? []).some(
                      (m) => m.id === pendingWs.activeMeasurementDatasetId,
                    )
                  ) {
                    setActiveMeasurementDatasetId(pendingWs.activeMeasurementDatasetId);
                  }
                  if (
                    pendingWs.activeMetrologyDesignId &&
                    (next.metrologyDesigns ?? []).some(
                      (d) => d.id === pendingWs.activeMetrologyDesignId,
                    )
                  ) {
                    setActiveMetrologyDesignId(pendingWs.activeMetrologyDesignId);
                  }
                  if (pendingWs.activeMetrologyDimensionId) {
                    setActiveMetrologyDimensionId(pendingWs.activeMetrologyDimensionId);
                  }
                }
                return next;
              });
              window.setTimeout(() => {
                applyingRemoteRef.current = false;
              }, 100);
            } catch {
              // Best-effort background hydration
            }
          }
        })();
      }

      ctx.client.connectWs(outline.id, (ev) => {
        if (ev.type === "unitUpdated" && ev.project_id === outline.id) {
          const action = classifyRemoteUnitEvent({
            unitKey: ev.unit_key,
            newVersion: ev.new_version,
            isDelete: ev.unit_data === null,
            knownVersion: remoteUnitVersionsRef.current[ev.unit_key] ?? 0,
            inFlightCommit: inFlightCommitRef.current,
          });
          if (action === "ignore") {
            return;
          }
          if (ev.unit_data === null) {
            delete remoteUnitVersionsRef.current[ev.unit_key];
            delete lastSyncedUnitsRef.current[ev.unit_key];
          } else {
            remoteUnitVersionsRef.current[ev.unit_key] = ev.new_version;
            lastSyncedUnitsRef.current[ev.unit_key] = ev.unit_data;
          }
          if (action === "ack_only") {
            return;
          }
          applyingRemoteRef.current = true;
          setProject((prev) =>
            prev ? applyRemoteUnitUpdate(prev, ev.unit_key, ev.unit_data) : prev,
          );
          window.setTimeout(() => {
            applyingRemoteRef.current = false;
          }, 0);
        } else if (ev.type === "presence" && ev.project_id === outline.id) {
          setRemotePresence((prev) => {
            const others = prev.filter((p) => p.userId !== ev.user_id);
            return [
              ...others,
              {
                userId: ev.user_id,
                username: ev.username,
                activeUnitKey: ev.active_unit_key,
              },
            ];
          });
        } else if (ev.type === "aclUpdated" && ev.project_id === outline.id) {
          void ctx.client
            .call<ServerProjectOutline>("project.outline", {
              projectId: outline.id,
            })
            .then((res) => {
              if (res.status === 200 && res.result) {
                setRemotePartCaps(res.result.partCapabilities ?? {});
                setRemoteResourceRoles(res.result.resourceRoles ?? {});
              }
            });
        }
      });
    },
    [],
  );

  const handleSave = useCallback(() => {
    if (detachedContext) {
      void relayWindowMessage(
        detachedContext.hostWindowLabel,
        MODULE_SYNC_PATCH_EVENT,
        {
          kind: "save",
          sourceWindow: getCurrentWindow().label,
          sourceModule: detachedContext.module,
        } satisfies ModuleSyncPatchPayload,
      );
      return;
    }
    if (partWindowContext) {
      void relayWindowMessage(
        partWindowContext.hostWindowLabel,
        MODULE_SYNC_PATCH_EVENT,
        {
          kind: "save",
          sourceWindow: getCurrentWindow().label,
          sourceModule: "drawing",
        } satisfies ModuleSyncPatchPayload,
      );
      return;
    }
    if (remoteSession) {
      void commitRemoteDirtyUnits();
      showStatus("info", t("server.autoSaveActiveNotice"));
      return;
    }
    void persistProject(false);
  }, [remoteSession, commitRemoteDirtyUnits, persistProject, showStatus, t]);

  const handleSaveAs = useCallback(() => {
    if (remoteSession) {
      setRemoteExportOpen(true);
      return;
    }
    void persistProject(true);
  }, [remoteSession, persistProject]);

  const handleCloseProject = useCallback(async () => {
    if (!project) return;
    if (!(await confirmDiscardIfDirty())) return;
    await latestWorkspaceFlushRef.current?.();
    await closeAllDetachedWindows();
    syncedChildLabelsRef.current.clear();
    lastBroadcastProjectRef.current = null;
    lastBroadcastMetaRef.current = "";
    setDetachedModules(new Set());
    setOpenPartWindows({});
    resetTabsState();
    restoredRemoteWsRef.current = null;
    try {
      await clearDrawings();
      await clearProjectPassword();
      await releaseProjectLock();
    } catch {
      // ignore outside Tauri
    }
    remoteSession?.client.disconnectWs();
    remoteHydrationSeqRef.current += 1;
    loadedUnitKeysRef.current.clear();
    remoteSyncPendingRef.current = false;
    inFlightCommitRef.current = null;
    remoteProjectRef.current = null;
    clearRemoteCachedBlobs();
    setRemotePartCaps({});
    setRemoteResourceRoles({});
    setResourceCollabTarget(null);
    setRemoteSession(null);
    setRemotePresence([]);
    setRemoteConflict(null);
    drawingLoadSeqRef.current += 1;
    setProject(null);
    setProjectFilePath(null);
    setIsProjectEncrypted(false);
    setSelectedPartId(null);
    setActivePartId(null);
    setDrawingSidebarView("drawings");
    setActiveDrawingId(null);
    setPdfBytes(null);
    setCurrentPage(1);
    setSelectedDimensionId(null);
    setEditingDimensionId(null);
    setPlacingDimensionId(null);
    setAutoEditDrawingVersionRequest(null);
    setActiveMetrologyDesignId(null);
    setActiveMetrologySubModule("design");
    setActiveMetrologyDimensionId(null);
    setActiveSimulationAnalysisId(null);
    setIsDirty(false);
    showStatus("info", t("app.statusProjectClosed"));
  }, [project, remoteSession, buildCurrentWorkspaceState, confirmDiscardIfDirty, showStatus, t]);

  // Project / BOM handlers
  const handleRenameProject = useCallback(
    (name: string) => {
      setProject((prev) => (prev ? { ...prev, name } : prev));
      markDirty();
    },
    [markDirty],
  );

  const handleAddPart = useCallback(
    (parentId: string | null) => {
      if (!project) return;
      const defaultName =
        parentId === null
          ? `Part ${project.parts.length + 1}`
          : `Sub-part ${project.parts.length + 1}`;
      const nextPart = createPart(parentId, defaultName);
      setProject((prev) =>
        prev ? { ...prev, parts: [...prev.parts, nextPart] } : prev,
      );
      setSelectedPartId(nextPart.id);
      markDirty();
    },
    [project, markDirty],
  );

  const handleUpdatePart = useCallback(
    (partId: string, patch: Partial<Part>) => {
      setProject((prev) =>
        prev
          ? {
              ...prev,
              parts: prev.parts.map((p) =>
                p.id === partId ? { ...p, ...patch } : p,
              ),
            }
          : prev,
      );
      markDirty();
    },
    [markDirty],
  );

  const handleReparentPart = useCallback(
    (partId: string, newParentId: string | null) => {
      setProject((prev) => {
        if (!prev) return prev;
        const nextParts = reparentPart(prev.parts, partId, newParentId);
        return { ...prev, parts: nextParts };
      });
      markDirty();
    },
    [markDirty],
  );

  const handleDeletePart = useCallback(
    async (partId: string) => {
      if (!project) return;
      const targetPart = project.parts.find((p) => p.id === partId);
      const partLabel = targetPart?.name.trim() || "Untitled Part";
      const preview = deletePart(project.parts, partId);
      if (preview.removedPartIds.length === 0) return;
      const removedSet = new Set(preview.removedDrawingIds);
      const affectedDims = project.dimensions.filter((d) =>
        removedSet.has(d.drawingId ?? d.marker?.drawingId ?? ""),
      ).length;

      const detachedChildren = preview.detachedChildIds.length;
      const removedDrawings = preview.removedDrawingIds.length;
      const hasDrawingsImpact = removedDrawings > 0 || affectedDims > 0;
      const message =
        detachedChildren > 0 && hasDrawingsImpact
          ? t("app.confirmDeletePartWithChildrenAndDrawings", {
              partLabel,
              subParts: detachedChildren,
              drawings: removedDrawings,
              dimensions: affectedDims,
            })
          : detachedChildren > 0
            ? t("app.confirmDeletePartWithChildren", {
                partLabel,
                subParts: detachedChildren,
              })
            : hasDrawingsImpact
              ? t("app.confirmDeletePartWithDrawings", {
                  partLabel,
                  drawings: removedDrawings,
                  dimensions: affectedDims,
                })
              : t("app.confirmDeletePart", { partLabel });
      const ok = await confirmAction(message, {
        title: t("app.deletePartTitle"),
        kind: "warning",
      });
      if (!ok) return;

      for (const drwId of preview.removedDrawingIds) {
        try {
          await removeDrawingBytes(drwId);
        } catch {
          // ignore
        }
      }

      setProject((prev) => {
        if (!prev) return prev;
        const latest = deletePart(prev.parts, partId);
        const latestRemovedSet = new Set(latest.removedDrawingIds);
        return {
          ...prev,
          parts: latest.remainingParts,
          drawings: prev.drawings.filter((d) => !latestRemovedSet.has(d.id)),
          dimensions: prev.dimensions.filter(
            (d) =>
              !latestRemovedSet.has(d.drawingId ?? d.marker?.drawingId ?? ""),
          ),
        };
      });

      if (selectedPartId && preview.removedPartIds.includes(selectedPartId)) {
        setSelectedPartId(preview.remainingParts[0]?.id ?? null);
      }
      if (activePartId && preview.removedPartIds.includes(activePartId)) {
        setActivePartId(null);
      }
      if (activeDrawingId && removedSet.has(activeDrawingId)) {
        drawingLoadSeqRef.current += 1;
        setActiveDrawingId(null);
        setPdfBytes(null);
        setSelectedDimensionId(null);
        setEditingDimensionId(null);
        setPlacingDimensionId(null);
      }
      markDirty();
    },
    [project, selectedPartId, activePartId, activeDrawingId, markDirty],
  );

  const handleCreateEmptyDrawingVersion = useCallback(
    (partId: string) => {
      if (!project) return;
      const drawingId = crypto.randomUUID();
      const newDrawing: DrawingEntry = {
        id: drawingId,
        version: "",
        filename: "",
        archivePath: "",
        pageCount: 0,
        status: "draft",
        draftWorkspace: {
          sources: [],
          revisions: [],
          readOnly: false,
        },
        annotsets: [],
        latestAnnotsetId: null,
        model3d: null,
      };
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: [...prev.drawings, newDrawing],
          parts: prev.parts.map((p) =>
            p.id === partId
              ? { ...p, drawingIds: [...p.drawingIds, drawingId] }
              : p,
          ),
        };
      });
      setExpandedDrawingIds((prev) =>
        prev.includes(drawingId) ? prev : [...prev, drawingId],
      );
      if (activePartId === partId) {
        drawingLoadSeqRef.current += 1;
        setActiveDrawingId(drawingId);
        setActiveAnnotsetId(null);
        setIsViewingDrawingOnly(true);
        setPdfBytes(null);
        setCurrentPage(1);
        setSelectedDimensionId(null);
        setPlacingDimensionId(null);
        autoEditVersionTokenRef.current += 1;
        setAutoEditDrawingVersionRequest({
          drawingId,
          token: autoEditVersionTokenRef.current,
        });
      }
      markDirty();
    },
    [project, activePartId, markDirty],
  );

  const handleCreateBlankDraft = useCallback(async () => {
    if (!project || !activePartId) return;
    try {
      const actor = remoteSession?.user.username ?? null;
      const permission = remoteSession
        ? {
            isMember: true,
            isProjectAdmin: remoteSession.user.isServerAdmin,
            isPartDrawingAdmin: canEditDrawings,
          }
        : null;
      let nextProject: ProjectData;
      let createdDrawing: DrawingEntry;
      if (isTauriRuntime()) {
        const res = await createBlankDraftDrawing({
          project,
          partId: activePartId,
          actor,
          permission,
        });
        nextProject = res.project;
        createdDrawing = res.drawing;
      } else {
        const nowIso = new Date().toISOString();
        const drawingId = `drw-${crypto.randomUUID()}`;
        createdDrawing = createBlankDraftDrawingLocal({
          id: drawingId,
          version: "Draft",
          createdBy: actor ?? undefined,
          nowIso,
        });
        nextProject = {
          ...project,
          drawings: [...project.drawings, createdDrawing],
          parts: project.parts.map((p) =>
            p.id === activePartId
              ? { ...p, drawingIds: [...p.drawingIds, drawingId] }
              : p,
          ),
          updatedAt: nowIso,
        };
      }

      setProject(nextProject);
      setExpandedDrawingIds((prev) =>
        prev.includes(createdDrawing.id) ? prev : [...prev, createdDrawing.id],
      );
      drawingLoadSeqRef.current += 1;
      setActiveDrawingId(createdDrawing.id);
      setActiveAnnotsetId(null);
      setIsViewingDrawingOnly(true);
      setPdfBytes(null);
      setCurrentPage(1);
      setSelectedDimensionId(null);
      setPlacingDimensionId(null);
      autoEditVersionTokenRef.current += 1;
      setAutoEditDrawingVersionRequest({
        drawingId: createdDrawing.id,
        token: autoEditVersionTokenRef.current,
      });
      markDirty();
    } catch (err) {
      showStatus("error", err instanceof Error ? err.message : String(err));
    }
  }, [project, activePartId, remoteSession, canEditDrawings, markDirty, showStatus]);

  const cloneDrawingToDraftWithVersion = useCallback(
    async (
      sourceDrawingId: string,
      customVersion?: string,
    ): Promise<DrawingEntry> => {
      if (!project) {
        throw new Error("No project is currently open.");
      }
      const source = project.drawings.find((d) => d.id === sourceDrawingId);
      if (!source) {
        throw new Error(`Source drawing '${sourceDrawingId}' not found.`);
      }
      const trimmedVersion = customVersion?.trim() || undefined;
      const actor = remoteSession?.user.username ?? null;
      const permission = remoteSession
        ? {
            isMember: true,
            isProjectAdmin: remoteSession.user.isServerAdmin,
            isPartDrawingAdmin: canEditDrawings,
          }
        : null;
      let nextProject: ProjectData;
      let cloned: DrawingEntry;
      if (isTauriRuntime() && !remoteSession) {
        const res = await cloneDrawingToDraft({
          project,
          sourceDrawingId,
          version: trimmedVersion,
          actor,
          permission,
        });
        nextProject = res.project;
        cloned = res.drawing;
      } else {
        const nowIso = new Date().toISOString();
        const newId = `drw-${crypto.randomUUID()}`;
        cloned = cloneOfficialToDraftLocal({
          source,
          newId,
          version:
            trimmedVersion ??
            (source.version?.trim() ? `${source.version} (Draft)` : "Draft"),
          createdBy: actor ?? undefined,
          nowIso,
        });
        nextProject = {
          ...project,
          drawings: [...project.drawings, cloned],
          parts: project.parts.map((p) =>
            p.drawingIds.includes(sourceDrawingId)
              ? { ...p, drawingIds: [...p.drawingIds, newId] }
              : p,
          ),
          updatedAt: nowIso,
        };
        if (remoteSession) {
          const pid = remoteSession.projectSummary.id;
          const ownerPartId =
            project.parts.find((p) => p.drawingIds.includes(sourceDrawingId))
              ?.id ??
            activePartId ??
            undefined;
          const transfers = collectRemoteCloneBlobTransfers(source, cloned);
          for (const transfer of transfers) {
            let bytes: Uint8Array;
            if (transfer.kind === "pdf") {
              bytes = await getDrawingBytes(source.id);
              setRemoteCachedDrawingBytes(cloned.id, bytes);
            } else {
              const getRes = await remoteSession.client.call<{
                bytesBase64: string;
              }>("project.getBlob", {
                projectId: pid,
                archivePath: transfer.sourcePath,
              });
              if (getRes.status !== 200 || !getRes.result) {
                throw new Error(
                  getRes.error ??
                    `Failed to fetch blob '${transfer.sourcePath}' for Draft copy.`,
                );
              }
              bytes = fromBase64(getRes.result.bytesBase64);
              if (transfer.kind === "model3d" && cloned.model3d) {
                await cacheDrawingModel3dBlob(
                  cloned.id,
                  transfer.targetPath,
                  cloned.model3d.sha256,
                  bytes,
                );
              } else if (transfer.kind === "qmesh" && cloned.model3d) {
                await cacheDrawingModel3dQmeshBlob(
                  cloned.id,
                  transfer.targetPath,
                  cloned.model3d.sha256,
                  bytes,
                );
              }
            }
            const putRes = await remoteSession.client.call("project.putBlob", {
              projectId: pid,
              archivePath: transfer.targetPath,
              bytesBase64: toBase64(bytes),
              partId: ownerPartId,
            });
            if (putRes.status !== 200) {
              throw new Error(
                putRes.error ??
                  `Failed to upload cloned blob '${transfer.targetPath}' to server.`,
              );
            }
          }
          remoteProjectRef.current = nextProject;
        }
      }

      setProject(nextProject);
      setExpandedDrawingIds((prev) =>
        prev.includes(cloned.id) ? prev : [...prev, cloned.id],
      );
      drawingLoadSeqRef.current += 1;
      setActiveDrawingId(cloned.id);
      setActiveAnnotsetId(null);
      setIsViewingDrawingOnly(true);
      setCurrentPage(1);
      setSelectedDimensionId(null);
      setPlacingDimensionId(null);
      if (cloned.archivePath?.trim()) {
        try {
          const bytes = await getDrawingBytes(cloned.id);
          setPdfBytes(bytes);
        } catch {
          setPdfBytes(null);
        }
      } else {
        setPdfBytes(null);
      }
      markDirty();
      return cloned;
    },
    [project, activePartId, remoteSession, canEditDrawings, markDirty],
  );

  const cloneToDraftRef = useRef(cloneDrawingToDraftWithVersion);
  cloneToDraftRef.current = cloneDrawingToDraftWithVersion;

  const handleCloneToDraft = useCallback(
    async (sourceDrawingId: string) => {
      try {
        await cloneDrawingToDraftWithVersion(sourceDrawingId);
      } catch (err) {
        showStatus("error", err instanceof Error ? err.message : String(err));
      }
    },
    [cloneDrawingToDraftWithVersion, showStatus],
  );

  const handlePromoteDraft = useCallback(
    (drawingId: string) => {
      if (!project) return;
      const target = project.drawings.find((d) => d.id === drawingId);
      if (!target) return;
      const check = canOpenPromoteModal(target);
      if (!check.ok) {
        showStatus("error", check.reason);
        return;
      }
      const rawVersion = (target.version ?? "").trim();
      const prefill =
        !rawVersion ||
        rawVersion.toLowerCase() === "draft" ||
        /\(draft\)$/i.test(rawVersion)
          ? ""
          : rawVersion;
      setPromoteDraftVersionInput(prefill);
      setPromoteDraftTargetId(drawingId);
    },
    [project, showStatus],
  );

  const handleConfirmPromoteDraft = useCallback(async () => {
    if (!project || !promoteDraftTargetId) return;
    const drawingId = promoteDraftTargetId;
    const target = project.drawings.find((d) => d.id === drawingId);
    if (!target) {
      setPromoteDraftTargetId(null);
      return;
    }
    const ownerPart = project.parts.find((p) => p.drawingIds.includes(drawingId));
    const siblingDrawings = ownerPart
      ? project.drawings.filter((d) => ownerPart.drawingIds.includes(d.id))
      : project.drawings;
    const verCheck = validateOfficialVersion({
      version: promoteDraftVersionInput,
      drawingId,
      siblingDrawings,
    });
    if (!verCheck.ok) {
      showStatus(
        "error",
        verCheck.reason === "empty"
          ? t("drawings.promoteVersionRequired")
          : t("drawings.promoteVersionDuplicate"),
      );
      return;
    }

    try {
      const actor = remoteSession?.user.username ?? null;
      const permission = remoteSession
        ? {
            isMember: true,
            isProjectAdmin: remoteSession.user.isServerAdmin,
            isPartDrawingAdmin: canEditDrawings,
          }
        : null;
      let nextProject: ProjectData;
      if (isTauriRuntime()) {
        const res = await promoteDraftToOfficial({
          project,
          drawingId,
          version: verCheck.normalized,
          actor,
          permission,
        });
        nextProject = res.project;
      } else {
        const nowIso = new Date().toISOString();
        const promoted = promoteDraftToOfficialLocal({
          drawing: target,
          version: verCheck.normalized,
          siblingDrawings,
          nowIso,
          updatedBy: actor ?? undefined,
        });
        nextProject = {
          ...project,
          drawings: project.drawings.map((d) =>
            d.id === drawingId ? promoted : d,
          ),
          parts: project.parts.map((p) =>
            p.drawingIds.includes(drawingId)
              ? { ...p, latestDrawingId: drawingId, updatedAt: nowIso }
              : p,
          ),
          updatedAt: nowIso,
        };
      }

      setProject(nextProject);
      if (activeDrawingId === drawingId) {
        setActiveAnnotsetId(null);
        setIsViewingDrawingOnly(true);
      }
      setPromoteDraftTargetId(null);
      setPromoteDraftVersionInput("");
      markDirty();
    } catch (err) {
      showStatus("error", err instanceof Error ? err.message : String(err));
    }
  }, [
    project,
    promoteDraftTargetId,
    promoteDraftVersionInput,
    activeDrawingId,
    remoteSession,
    canEditDrawings,
    markDirty,
    showStatus,
    t,
  ]);

  const handleAttachPdfToDrawing = useCallback(
    async (drawingId: string) => {
      if (!project) return;
      const target = project.drawings.find((d) => d.id === drawingId);
      if (!canModifyDrawing2d3d(target)) {
        showStatus("error", t("drawings.official2d3dImmutableTooltip"));
        return;
      }
      try {
        const path = await pickPdfFile({
          title: t("dialog.openPdfTitle"),
          filterName: t("dialog.openPdfFilter"),
        });
        if (!path) return;
        const imported = await importPdf(path, drawingId);
        const archivePath = `drawings/${drawingId}.${imported.filename.trim().toLowerCase().endsWith(".dxf") ? "dxf" : "pdf"}`;
        if (remoteSession) {
          const putRes = await remoteSession.client.call("project.putBlob", {
            projectId: remoteSession.projectSummary.id,
            archivePath,
            bytesBase64: toBase64(imported.pdfBytes),
            partId: activePartId ?? undefined,
          });
          if (putRes.status !== 200) {
            throw new Error(
              putRes.error ?? "Failed to upload drawing PDF to server.",
            );
          }
        }
        setProject((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            drawings: prev.drawings.map((d) =>
              d.id === drawingId
                ? {
                    ...d,
                    filename: imported.filename,
                    archivePath,
                    pageCount: 1,
                  }
                : d,
            ),
          };
        });
        if (activeDrawingId === drawingId) {
          drawingLoadSeqRef.current += 1;
          setPdfBytes(imported.pdfBytes);
          setCurrentPage(1);
          setSelectedDimensionId(null);
          setPlacingDimensionId(null);
          setFitRequestKey((k) => k + 1);
        }
        markDirty();
        showStatus("info", `Attached "${imported.filename}"`);
      } catch (err) {
        showStatus("error", err instanceof Error ? err.message : String(err));
      }
    },
    [project, activeDrawingId, activePartId, remoteSession, markDirty, showStatus, t],
  );

  const handleRemovePdfFromDrawing = useCallback(
    async (drawingId: string) => {
      const target = project?.drawings.find((d) => d.id === drawingId);
      if (!target?.archivePath?.trim()) return;
      if (!canModifyDrawing2d3d(target)) {
        showStatus("error", t("drawings.official2d3dImmutableTooltip"));
        return;
      }
      const ok = await confirmAction(
        t("drawings.remove2dConfirm", {
          name: target.filename || target.version || drawingId,
        }),
        {
          title: t("drawings.remove2dDrawing"),
          kind: "warning",
        },
      );
      if (!ok) return;
      try {
        await removeDrawingBytes(drawingId);
        setProject((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            drawings: prev.drawings.map((d) =>
              d.id === drawingId
                ? {
                    ...d,
                    filename: "",
                    archivePath: "",
                    pageCount: 0,
                  }
                : d,
            ),
          };
        });
        if (activeDrawingId === drawingId) {
          drawingLoadSeqRef.current += 1;
          setPdfBytes(null);
          setCurrentPage(1);
          setSelectedDimensionId(null);
          setPlacingDimensionId(null);
        }
        markDirty();
        showStatus("info", t("drawings.remove2dSuccess"));
      } catch (err) {
        showStatus("error", err instanceof Error ? err.message : String(err));
      }
    },
    [project?.drawings, activeDrawingId, markDirty, showStatus, t],
  );

  const handleAttachPdf = useCallback(
    async (partId: string, options?: { autoEditVersion?: boolean }) => {
      if (!project) return;
      try {
        const path = await pickPdfFile({
          title: t("dialog.openPdfTitle"),
          filterName: t("dialog.openPdfFilter"),
        });
        if (!path) return;
        const imported = await importPdf(path);
        const newDrawing: DrawingEntry = {
          id: imported.drawingId,
          version: "",
          filename: imported.filename,
          archivePath: `drawings/${imported.drawingId}.${imported.filename.trim().toLowerCase().endsWith(".dxf") ? "dxf" : "pdf"}`,
          pageCount: 1,
          status: "draft",
          draftWorkspace: {
            sources: [],
            revisions: [],
            readOnly: false,
          },
          annotsets: [],
          latestAnnotsetId: null,
          model3d: null,
        };
        if (remoteSession) {
          const putRes = await remoteSession.client.call("project.putBlob", {
            projectId: remoteSession.projectSummary.id,
            archivePath: newDrawing.archivePath,
            bytesBase64: toBase64(imported.pdfBytes),
            partId,
          });
          if (putRes.status !== 200) {
            throw new Error(putRes.error ?? "Failed to upload drawing PDF to server.");
          }
        }
        setProject((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            drawings: [...prev.drawings, newDrawing],
            parts: prev.parts.map((p) =>
              p.id === partId
                ? { ...p, drawingIds: [...p.drawingIds, imported.drawingId] }
                : p,
            ),
          };
        });
        if (activePartId === partId) {
          drawingLoadSeqRef.current += 1;
          setActiveDrawingId(imported.drawingId);
          setActiveAnnotsetId(null);
          setIsViewingDrawingOnly(true);
          setPdfBytes(imported.pdfBytes);
          setCurrentPage(1);
          setSelectedDimensionId(null);
          setPlacingDimensionId(null);
          setFitRequestKey((k) => k + 1);
          if (options?.autoEditVersion) {
            autoEditVersionTokenRef.current += 1;
            setAutoEditDrawingVersionRequest({
              drawingId: imported.drawingId,
              token: autoEditVersionTokenRef.current,
            });
          }
        }
        markDirty();
        showStatus("info", `Attached "${imported.filename}"`);
      } catch (err) {
        showStatus("error", err instanceof Error ? err.message : String(err));
      }
    },
    [project, activePartId, remoteSession, markDirty, showStatus],
  );

  const handleUpdateDrawingVersion = useCallback(
    (drawingId: string, version: string) => {
      if (!project) return;
      const target = project.drawings.find((d) => d.id === drawingId);
      if (!target) return;
      const part = project.parts.find((p) => p.drawingIds.includes(drawingId));
      const siblingDrawings = part
        ? project.drawings.filter((d) => part.drawingIds.includes(d.id))
        : project.drawings;
      const check = validateDrawingVersionUpdate({
        version,
        drawingId,
        drawingStatus: target.status,
        siblingDrawings,
      });
      if (!check.ok) {
        if (check.reason === "official_locked") {
          showStatus("error", t("drawings.officialVersionImmutableTooltip"));
        } else if (check.reason === "duplicate") {
          showStatus("error", t("drawings.promoteVersionDuplicate"));
        } else if (check.reason === "empty") {
          showStatus("error", t("drawings.promoteVersionRequired"));
        }
        return;
      }
      if ((target.version ?? "").trim() === check.normalized) return;
      setProject((prev) =>
        prev
          ? {
              ...prev,
              drawings: prev.drawings.map((d) =>
                d.id === drawingId ? { ...d, version: check.normalized } : d,
              ),
            }
          : prev,
      );
      markDirty();
    },
    [project, markDirty, showStatus, t],
  );

  const handleMarkLatestDrawing = useCallback(
    (partId: string, drawingId: string) => {
      setProject((prev) =>
        prev
          ? {
              ...prev,
              parts: prev.parts.map((p) =>
                p.id === partId ? { ...p, latestDrawingId: drawingId } : p,
              ),
            }
          : prev,
      );
      markDirty();
    },
    [markDirty],
  );

  const handleReorderDrawings = useCallback(
    (partId: string, orderedDrawingIds: string[]) => {
      setProject((prev) =>
        prev
          ? {
              ...prev,
              parts: prev.parts.map((p) =>
                p.id === partId ? { ...p, drawingIds: orderedDrawingIds } : p,
              ),
            }
          : prev,
      );
      markDirty();
    },
    [markDirty],
  );

  const handleDuplicateAnnotationRevision = useCallback(
    (drawingId: string, sourceRevisionId: string): string | null => {
      if (!project) return null;
      const drawing = project.drawings.find((d) => d.id === drawingId);
      if (!drawing) return null;
      const revisions = drawing.annotsets ?? [];
      const sourceRev = revisions.find((r) => r.id === sourceRevisionId);
      const baseNewRev = createAnnotset(nextAnnotsetName(revisions));
      const { clonedDimensions, clonedPointGroups, dimIdMap } =
        duplicateAnnotsetData({
          drawingId,
          sourceAnnotsetId: sourceRevisionId,
          targetAnnotsetId: baseNewRev.id,
          dimensions: project.dimensions,
          pointGroups: project.pointGroups ?? [],
        });
      const newRev = {
        ...baseNewRev,
        pageGrids: sourceRev?.pageGrids
          ? sourceRev.pageGrids.map((g) => ({
              ...g,
              xLines: [...g.xLines],
              yLines: [...g.yLines],
              bounds: g.bounds ? { ...g.bounds } : g.bounds,
              rowLabels: g.rowLabels ? [...g.rowLabels] : undefined,
              colLabels: g.colLabels ? [...g.colLabels] : undefined,
            }))
          : undefined,
        discussions: sourceRev?.discussions
          ? remapDiscussionMentions(sourceRev.discussions, dimIdMap)
          : undefined,
        savedViews: sourceRev?.savedViews?.length
          ? sourceRev.savedViews.map((v) => cloneSavedView(v, crypto.randomUUID()))
          : undefined,
      };

      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === drawingId
              ? {
                  ...d,
                  annotsets: [...(d.annotsets ?? []), newRev],
                }
              : d,
          ),
          dimensions: [...prev.dimensions, ...clonedDimensions],
          pointGroups: [...(prev.pointGroups ?? []), ...clonedPointGroups],
        };
      });
      markDirty();
      showStatus(
        "info",
        `Duplicated "${sourceRev?.name ?? "Review"}" → "${newRev.name}" (${clonedDimensions.length} annotations)`,
      );
      return newRev.id;
    },
    [project, remoteSession, markDirty, showStatus],
  );

  const handleSelectAnnotsetMode = useCallback(
    (nextMode: DrawingAnnotsetMode) => {
      if (editingDimensionId && nextMode !== "annotation") {
        setEditingDimensionId(null);
      }
      if (placingDimensionId && nextMode !== "annotation") {
        setPlacingDimensionId(null);
      }
      setGridAddAxis(null);
      setDrawingAnnotsetMode(nextMode);
    },
    [editingDimensionId, placingDimensionId],
  );

  const geometryViewportRef = useRef<GeometryViewportHandle | null>(null);
  const [geometryNodes, setGeometryNodes] = useState<ParsedModelNode[]>([]);
  const [geometryEmbeddedViews, setGeometryEmbeddedViews] = useState<
    Model3dSavedView[]
  >([]);
  const [geometrySelectedNodeIds, setGeometrySelectedNodeIds] = useState<
    string[]
  >([]);
  const [geometryHiddenNodeIds, setGeometryHiddenNodeIds] = useState<string[]>(
    [],
  );
  const [backgroundTasks, setBackgroundTasks] = useState<BackgroundTask[]>([]);
  const taskCancelHandlersRef = useRef<Map<string, () => void>>(new Map());
  const taskCheckpointsRef = useRef<
    Map<
      string,
      {
        drawingId: string;
        filePath: string;
        basename: string;
        attachment?: Model3dAttachment;
        uploadedRaw?: boolean;
        uploadedQmesh?: boolean;
      }
    >
  >(new Map());

  useEffect(() => {
    setGeometryNodes([]);
    setGeometrySelectedNodeIds([]);
    setGeometryHiddenNodeIds([]);
  }, [activeDrawingId]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listen<{
      drawingId: string;
      taskId?: string | null;
      stage: string;
      progress: number;
      message: string;
    }>("geometry:parse-progress", (event) => {
      const { taskId, stage, progress, message } = event.payload;
      if (!taskId) return;
      const totalSteps = remoteSession ? 4 : 2;
      const stepNum =
        stage === "copying" ? 1 : stage === "ready" ? 2 : 2;
      const formattedDetail = message
        ? `[${stepNum}/${totalSteps}] ${message}`
        : undefined;
      setBackgroundTasks((prev) =>
        updateBackgroundTaskProgress(prev, taskId, progress, formattedDetail),
      );
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [remoteSession]);

  const handleCancelBackgroundTask = useCallback(
    (taskId: string) => {
      const cancelFn = taskCancelHandlersRef.current.get(taskId);
      cancelFn?.();
      taskCancelHandlersRef.current.delete(taskId);
      taskCheckpointsRef.current.delete(taskId);
      setBackgroundTasks((prev) =>
        finishBackgroundTask(prev, taskId, "cancelled", t("tasks.cancelled")),
      );
    },
    [t],
  );

  const handleClearFinishedTasks = useCallback(() => {
    setBackgroundTasks((prev) => {
      const next = clearFinishedBackgroundTasks(prev);
      const keepIds = new Set(next.map((task) => task.id));
      for (const key of taskCheckpointsRef.current.keys()) {
        if (!keepIds.has(key)) {
          taskCheckpointsRef.current.delete(key);
        }
      }
      return next;
    });
  }, []);

  const runAttachModelTask = useCallback(
    (
      taskId: string,
      checkpoint: {
        drawingId: string;
        filePath: string;
        basename: string;
        attachment?: Model3dAttachment;
        uploadedRaw?: boolean;
        uploadedQmesh?: boolean;
      },
    ) => {
      let cancelled = false;
      taskCancelHandlersRef.current.set(taskId, () => {
        cancelled = true;
        void cancelGeometryTask(taskId).catch(() => {});
      });

      const totalSteps = remoteSession ? 4 : 2;

      void (async () => {
        try {
          let attachment = checkpoint.attachment;
          if (!attachment) {
            attachment = await attachDrawingModel3d(
              checkpoint.drawingId,
              checkpoint.filePath,
              taskId,
            );
            checkpoint.attachment = attachment;
          }

          if (cancelled) {
            await removeDrawingModel3d(checkpoint.drawingId).catch(() => {});
            return;
          }

          if (remoteSession) {
            if (!checkpoint.uploadedRaw) {
              const mb = (attachment.fileSize / (1024 * 1024)).toFixed(1);
              setBackgroundTasks((prev) =>
                updateBackgroundTaskProgress(
                  prev,
                  taskId,
                  0.9,
                  `[3/${totalSteps}] ${t("tasks.uploadingModel")} (${mb} MB)`,
                ),
              );
              const rawBuf = await loadDrawingModel3dRaw(
                checkpoint.drawingId,
                attachment.archivePath,
                attachment.sha256,
              );
              if (cancelled) {
                await removeDrawingModel3d(checkpoint.drawingId).catch(() => {});
                return;
              }
              const putRes = await remoteSession.client.call(
                "project.putBlob",
                {
                  projectId: remoteSession.projectSummary.id,
                  archivePath: attachment.archivePath,
                  bytesBase64: toBase64(new Uint8Array(rawBuf)),
                  partId: activePartId ?? undefined,
                },
              );
              if (putRes.status !== 200) {
                throw new Error(
                  putRes.error ?? "Failed to upload 3D model to server.",
                );
              }
              checkpoint.uploadedRaw = true;
            }

            if (cancelled) {
              await removeDrawingModel3d(checkpoint.drawingId).catch(() => {});
              return;
            }

            if (attachment.qmeshArchivePath && !checkpoint.uploadedQmesh) {
              setBackgroundTasks((prev) =>
                updateBackgroundTaskProgress(
                  prev,
                  taskId,
                  0.95,
                  `[4/${totalSteps}] ${t("tasks.uploadingCache")}`,
                ),
              );
              const qmeshBuf = await loadDrawingModel3dQmesh(
                checkpoint.drawingId,
                attachment.archivePath,
                attachment.sha256,
                attachment.qmeshArchivePath,
              );
              if (cancelled) {
                await removeDrawingModel3d(checkpoint.drawingId).catch(() => {});
                return;
              }
              const qPutRes = await remoteSession.client.call(
                "project.putBlob",
                {
                  projectId: remoteSession.projectSummary.id,
                  archivePath: attachment.qmeshArchivePath,
                  bytesBase64: toBase64(new Uint8Array(qmeshBuf)),
                  partId: activePartId ?? undefined,
                },
              );
              if (qPutRes.status !== 200) {
                throw new Error(
                  qPutRes.error ?? "Failed to upload 3D qmesh cache to server.",
                );
              }
              checkpoint.uploadedQmesh = true;
            }
          }

          if (cancelled) {
            await removeDrawingModel3d(checkpoint.drawingId).catch(() => {});
            return;
          }

          setProject((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              drawings: prev.drawings.map((d) =>
                d.id === checkpoint.drawingId
                  ? { ...d, model3d: attachment }
                  : d,
              ),
            };
          });
          markDirty();
          taskCheckpointsRef.current.delete(taskId);
          setBackgroundTasks((prev) =>
            finishBackgroundTask(
              prev,
              taskId,
              "completed",
              t("tasks.completed"),
            ),
          );
          showStatus(
            "info",
            t("geometry.attachedSuccess", { name: attachment.filename }),
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (cancelled || msg.includes("Task cancelled")) {
            taskCheckpointsRef.current.delete(taskId);
            await removeDrawingModel3d(checkpoint.drawingId).catch(() => {});
            setBackgroundTasks((prev) =>
              finishBackgroundTask(
                prev,
                taskId,
                "cancelled",
                t("tasks.cancelled"),
              ),
            );
          } else {
            // Preserve checkpoint so the user can retry from the exact failed step
            setBackgroundTasks((prev) =>
              finishBackgroundTask(prev, taskId, "failed", msg, Date.now(), true),
            );
            showStatus("error", msg);
          }
        } finally {
          taskCancelHandlersRef.current.delete(taskId);
        }
      })();
    },
    [remoteSession, activePartId, markDirty, showStatus, t],
  );

  const handleRetryBackgroundTask = useCallback(
    (taskId: string) => {
      const checkpoint = taskCheckpointsRef.current.get(taskId);
      if (!checkpoint) return;
      const resumeProgress = checkpoint.uploadedRaw
        ? 0.95
        : checkpoint.attachment
          ? 0.88
          : 0.02;
      setBackgroundTasks((prev) =>
        restartBackgroundTask(
          prev,
          taskId,
          resumeProgress,
          t("tasks.resuming"),
        ),
      );
      runAttachModelTask(taskId, checkpoint);
    },
    [runAttachModelTask, t],
  );

  const handleAttachModel3d = useCallback(
    async (drawingId: string) => {
      const target = project?.drawings.find((d) => d.id === drawingId);
      if (!canModifyDrawing2d3d(target)) {
        showStatus("error", t("drawings.official2d3dImmutableTooltip"));
        return;
      }
      const filePath = await pickModel3dFile();
      if (!filePath) return;

      const basename = filePath.split(/[/\\]/).pop() || filePath;
      const taskId = crypto.randomUUID();
      const checkpoint = {
        drawingId,
        filePath,
        basename,
      };
      taskCheckpointsRef.current.set(taskId, checkpoint);

      const now = Date.now();
      const totalSteps = remoteSession ? 4 : 2;
      setBackgroundTasks((prev) =>
        upsertBackgroundTask(prev, {
          id: taskId,
          title: t("tasks.importingModel", { name: basename }),
          detail: `[1/${totalSteps}] ${t("geometry.loadingModel")}`,
          progress: 0.02,
          status: "running",
          cancellable: true,
          createdAt: now,
          updatedAt: now,
        }),
      );

      runAttachModelTask(taskId, checkpoint);
    },
    [project?.drawings, remoteSession, runAttachModelTask, showStatus, t],
  );

  const handleRemoveModel3d = useCallback(
    async (drawingId: string) => {
      const target = project?.drawings.find((d) => d.id === drawingId);
      if (!target?.model3d) return;
      if (!canModifyDrawing2d3d(target)) {
        showStatus("error", t("drawings.official2d3dImmutableTooltip"));
        return;
      }
      const ok = await confirmAction(
        t("geometry.removeConfirm", { name: target.model3d.filename }),
        {
          title: t("drawings.remove3dModel"),
          kind: "warning",
        },
      );
      if (!ok) return;
      await removeDrawingModel3d(drawingId);
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === drawingId ? { ...d, model3d: null } : d,
          ),
        };
      });
      markDirty();
      showStatus("info", t("geometry.removedSuccess"));
    },
    [project?.drawings, markDirty, showStatus, t],
  );

  const ensureRemoteModelBlobCached = useCallback(
    async (drawing: DrawingEntry) => {
      if (!remoteSession || !drawing.model3d) return;
      const pid = remoteSession.projectSummary.id;
      try {
        if (drawing.model3d.qmeshArchivePath) {
          const qRes = await remoteSession.client.call<{ bytesBase64: string }>(
            "project.getBlob",
            {
              projectId: pid,
              archivePath: drawing.model3d.qmeshArchivePath,
            },
          );
          if (qRes.status === 200 && qRes.result) {
            await cacheDrawingModel3dQmeshBlob(
              drawing.id,
              drawing.model3d.qmeshArchivePath,
              drawing.model3d.sha256,
              fromBase64(qRes.result.bytesBase64),
            );
            return;
          }
        }
        const bRes = await remoteSession.client.call<{ bytesBase64: string }>(
          "project.getBlob",
          {
            projectId: pid,
            archivePath: drawing.model3d.archivePath,
          },
        );
        if (bRes.status === 200 && bRes.result) {
          await cacheDrawingModel3dBlob(
            drawing.id,
            drawing.model3d.archivePath,
            drawing.model3d.sha256,
            fromBase64(bRes.result.bytesBase64),
          );
        }
      } catch {
        // Ignore if already cached locally or not yet pushed to server
      }
    },
    [remoteSession],
  );

  const handleQmeshBackfilled = useCallback(
    (drawingId: string, qmeshArchivePath: string, qmeshBuf: ArrayBuffer) => {
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === drawingId && d.model3d
              ? {
                  ...d,
                  model3d: {
                    ...d.model3d,
                    qmeshArchivePath,
                  },
                }
              : d,
          ),
        };
      });
      markDirty();
      if (remoteSession) {
        void remoteSession.client
          .call("project.putBlob", {
            projectId: remoteSession.projectSummary.id,
            archivePath: qmeshArchivePath,
            bytesBase64: toBase64(new Uint8Array(qmeshBuf)),
            partId: activePartId ?? undefined,
          })
          .catch(() => {});
      }
    },
    [remoteSession, activePartId, markDirty],
  );

  const handleSetGeometryPartColor = useCallback(
    (nodeIds: string[], hex: string) => {
      if (!activeDrawingId || nodeIds.length === 0) return;
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) => {
            if (d.id !== activeDrawingId || !d.model3d) return d;
            const nextColors = { ...(d.model3d.partColors ?? {}) };
            for (const id of nodeIds) nextColors[id] = hex;
            return {
              ...d,
              model3d: {
                ...d.model3d,
                partColors: nextColors,
              },
            };
          }),
        };
      });
      markDirty();
    },
    [activeDrawingId, markDirty],
  );

  const handleClearGeometryPartColor = useCallback(
    (nodeIds: string[]) => {
      if (!activeDrawingId || nodeIds.length === 0) return;
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) => {
            if (d.id !== activeDrawingId || !d.model3d?.partColors) return d;
            const nextColors = { ...d.model3d.partColors };
            for (const id of nodeIds) delete nextColors[id];
            return {
              ...d,
              model3d: {
                ...d.model3d,
                partColors:
                  Object.keys(nextColors).length > 0 ? nextColors : undefined,
              },
            };
          }),
        };
      });
      markDirty();
    },
    [activeDrawingId, markDirty],
  );

  const handleSaveNewGeometryView = useCallback(
    (name: string) => {
      if (!activeDrawingId) return;
      const snapshot = geometryViewportRef.current?.captureViewState();
      if (!snapshot) return;
      const view = createSavedViewSnapshot(crypto.randomUUID(), name, snapshot);
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === activeDrawingId && d.model3d
              ? {
                  ...d,
                  model3d: {
                    ...d.model3d,
                    savedViews: [...(d.model3d.savedViews ?? []), view],
                  },
                }
              : d,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, markDirty],
  );

  const handleUpdateGeometryView = useCallback(
    (viewId: string) => {
      if (!activeDrawingId) return;
      const snapshot = geometryViewportRef.current?.captureViewState();
      if (!snapshot) return;
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === activeDrawingId && d.model3d
              ? {
                  ...d,
                  model3d: {
                    ...d.model3d,
                    savedViews: (d.model3d.savedViews ?? []).map((v) =>
                      v.id === viewId
                        ? createSavedViewSnapshot(v.id, v.name, snapshot, v.createdAt)
                        : v,
                    ),
                  },
                }
              : d,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, markDirty],
  );

  const handleRenameGeometryView = useCallback(
    (viewId: string, name: string) => {
      if (!activeDrawingId) return;
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === activeDrawingId && d.model3d
              ? {
                  ...d,
                  model3d: {
                    ...d.model3d,
                    savedViews: (d.model3d.savedViews ?? []).map((v) =>
                      v.id === viewId ? { ...v, name } : v,
                    ),
                  },
                }
              : d,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, markDirty],
  );

  const handleDeleteGeometryView = useCallback(
    (viewId: string) => {
      if (!activeDrawingId) return;
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === activeDrawingId && d.model3d
              ? {
                  ...d,
                  model3d: {
                    ...d.model3d,
                    savedViews: (d.model3d.savedViews ?? []).filter(
                      (v) => v.id !== viewId,
                    ),
                  },
                }
              : d,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, markDirty],
  );

  const canMutateActiveAnnotsetViews =
    !isViewingDrawingOnly &&
    Boolean(activeDrawing) &&
    !isDraftDrawing(activeDrawing) &&
    Boolean(activeAnnotset) &&
    !activeAnnotset?.locked &&
    canEditAnnotsets;

  const handleSaveNewAnnotsetGeometryView = useCallback(
    (name: string) => {
      if (!activeDrawingId || !resolvedActiveRevisionId || !canMutateActiveAnnotsetViews) {
        return;
      }
      const snapshot = geometryViewportRef.current?.captureViewState();
      if (!snapshot) return;
      const view = createSavedViewSnapshot(crypto.randomUUID(), name, snapshot);
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === activeDrawingId
              ? {
                  ...d,
                  annotsets: (d.annotsets ?? []).map((rev) =>
                    rev.id === resolvedActiveRevisionId
                      ? { ...rev, savedViews: [...(rev.savedViews ?? []), view] }
                      : rev,
                  ),
                }
              : d,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, resolvedActiveRevisionId, canMutateActiveAnnotsetViews, markDirty],
  );

  const handleAddModelViewToAnnotset = useCallback(
    (sourceView: Model3dSavedView) => {
      if (!activeDrawingId || !resolvedActiveRevisionId || !canMutateActiveAnnotsetViews) {
        return;
      }
      const nowIso = new Date().toISOString();
      const newId = crypto.randomUUID();
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === activeDrawingId
              ? {
                  ...d,
                  annotsets: (d.annotsets ?? []).map((rev) =>
                    rev.id === resolvedActiveRevisionId
                      ? {
                          ...rev,
                          savedViews: addModelViewToAnnotset(
                            rev.savedViews ?? [],
                            sourceView,
                            newId,
                            nowIso,
                          ),
                        }
                      : rev,
                  ),
                }
              : d,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, resolvedActiveRevisionId, canMutateActiveAnnotsetViews, markDirty],
  );

  const handleUpdateAnnotsetGeometryView = useCallback(
    (viewId: string) => {
      if (!activeDrawingId || !resolvedActiveRevisionId || !canMutateActiveAnnotsetViews) {
        return;
      }
      const snapshot = geometryViewportRef.current?.captureViewState();
      if (!snapshot) return;
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === activeDrawingId
              ? {
                  ...d,
                  annotsets: (d.annotsets ?? []).map((rev) =>
                    rev.id === resolvedActiveRevisionId
                      ? {
                          ...rev,
                          savedViews: (rev.savedViews ?? []).map((v) =>
                            v.id === viewId
                              ? createSavedViewSnapshot(v.id, v.name, snapshot, v.createdAt)
                              : v,
                          ),
                        }
                      : rev,
                  ),
                }
              : d,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, resolvedActiveRevisionId, canMutateActiveAnnotsetViews, markDirty],
  );

  const handleRenameAnnotsetGeometryView = useCallback(
    (viewId: string, name: string) => {
      if (!activeDrawingId || !resolvedActiveRevisionId || !canMutateActiveAnnotsetViews) {
        return;
      }
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === activeDrawingId
              ? {
                  ...d,
                  annotsets: (d.annotsets ?? []).map((rev) =>
                    rev.id === resolvedActiveRevisionId
                      ? {
                          ...rev,
                          savedViews: (rev.savedViews ?? []).map((v) =>
                            v.id === viewId ? { ...v, name } : v,
                          ),
                        }
                      : rev,
                  ),
                }
              : d,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, resolvedActiveRevisionId, canMutateActiveAnnotsetViews, markDirty],
  );

  const handleDeleteAnnotsetGeometryView = useCallback(
    (viewId: string) => {
      if (!activeDrawingId || !resolvedActiveRevisionId || !canMutateActiveAnnotsetViews) {
        return;
      }
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === activeDrawingId
              ? {
                  ...d,
                  annotsets: (d.annotsets ?? []).map((rev) =>
                    rev.id === resolvedActiveRevisionId
                      ? {
                          ...rev,
                          savedViews: (rev.savedViews ?? []).filter(
                            (v) => v.id !== viewId,
                          ),
                        }
                      : rev,
                  ),
                }
              : d,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, resolvedActiveRevisionId, canMutateActiveAnnotsetViews, markDirty],
  );

  // Esc cancels grid line placement mode
  useEffect(() => {
    if (!gridAddAxis) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        setGridAddAxis(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [gridAddAxis]);

  // Auto-clear temporary PDF highlight indicators from Discussion @mentions
  useEffect(() => {
    if (!highlightedGridCell) return;
    const timer = window.setTimeout(() => setHighlightedGridCell(null), 4000);
    return () => window.clearTimeout(timer);
  }, [highlightedGridCell]);

  useEffect(() => {
    if (!highlightedPage) return;
    const timer = window.setTimeout(() => setHighlightedPage(null), 2600);
    return () => window.clearTimeout(timer);
  }, [highlightedPage]);

  const mutateActiveRevisionGrids = useCallback(
    (updater: (prev: typeof activePageGrids) => typeof activePageGrids) => {
      if (!activeDrawingId || !resolvedActiveRevisionId || isActiveRevisionLocked) {
        return;
      }
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: updateAnnotsetPageGrids(
            prev.drawings,
            activeDrawingId,
            resolvedActiveRevisionId,
            updater,
          ),
        };
      });
      markDirty();
    },
    [activeDrawingId, resolvedActiveRevisionId, isActiveRevisionLocked, markDirty],
  );

  const handleAddGridLine = useCallback(
    (page: number, axis: "x" | "y", value: number) => {
      mutateActiveRevisionGrids((prev) => {
        const current = prev.find((g) => g.page === page) ?? null;
        return upsertPageGrid(prev, addGridLine(current, page, axis, value), page);
      });
    },
    [mutateActiveRevisionGrids],
  );

  const handleMoveGridLine = useCallback(
    (page: number, axis: "x" | "y", index: number, nextValue: number) => {
      mutateActiveRevisionGrids((prev) => {
        const current = prev.find((g) => g.page === page);
        if (!current) return prev;
        return upsertPageGrid(
          prev,
          moveGridLine(current, axis, index, nextValue),
          page,
        );
      });
    },
    [mutateActiveRevisionGrids],
  );

  const handleRemoveGridLine = useCallback(
    (page: number, axis: "x" | "y", index: number) => {
      mutateActiveRevisionGrids((prev) => {
        const current = prev.find((g) => g.page === page);
        if (!current) return prev;
        return upsertPageGrid(
          prev,
          removeGridLine(current, axis, index),
          page,
        );
      });
    },
    [mutateActiveRevisionGrids],
  );

  const handleClearPageGrid = useCallback(
    (page: number) => {
      mutateActiveRevisionGrids((prev) => upsertPageGrid(prev, null, page));
    },
    [mutateActiveRevisionGrids],
  );

  const handleCopyPageGrid = useCallback(
    (page: number) => {
      const source = activePageGrids.find((g) => g.page === page);
      if (!source) return;
      const snapshot = copyPageGridToPage(source, page);
      const sourceLabel = formatPageGridSummary(snapshot);
      setCopiedPageGrid({ grid: snapshot, sourceLabel });
      showStatus(
        "info",
        t("gridMode.copiedGridToast", {
          page,
          rows: snapshot.yLines.length + 1,
          cols: snapshot.xLines.length + 1,
        }),
      );
    },
    [activePageGrids, showStatus, t],
  );

  const handlePastePageGrid = useCallback(
    (targetPage: number) => {
      if (!copiedPageGrid || isActiveRevisionLocked) return;
      mutateActiveRevisionGrids((prev) =>
        upsertPageGrid(
          prev,
          copyPageGridToPage(copiedPageGrid.grid, targetPage),
          targetPage,
        ),
      );
      setCurrentPage(targetPage);
      setScrollToPageRequest({ page: targetPage, key: Date.now() });
      showStatus(
        "info",
        t("gridMode.pastedToPage", {
          source: copiedPageGrid.sourceLabel,
          target: targetPage,
        }),
      );
    },
    [copiedPageGrid, isActiveRevisionLocked, mutateActiveRevisionGrids, showStatus, t],
  );

  const handleTogglePageDirection = useCallback(
    (page: number, axis: "row" | "col") => {
      mutateActiveRevisionGrids((prev) => {
        const current = prev.find((g) => g.page === page);
        if (!current) return prev;
        const updated =
          axis === "row"
            ? {
                ...current,
                rowDirection: (
                  current.rowDirection === "bottom_to_top"
                    ? "top_to_bottom"
                    : "bottom_to_top"
                ) as GridRowDirection,
                rowLabels: undefined,
              }
            : {
                ...current,
                colDirection: (
                  current.colDirection === "right_to_left"
                    ? "left_to_right"
                    : "right_to_left"
                ) as GridColDirection,
                colLabels: undefined,
              };
        return upsertPageGrid(prev, updated, page);
      });
    },
    [mutateActiveRevisionGrids],
  );

  const handleRenameGridLabel = useCallback(
    (page: number, axis: "row" | "col", index: number, nextLabel: string) => {
      mutateActiveRevisionGrids((prev) => {
        const current = prev.find((g) => g.page === page);
        if (!current) return prev;
        return upsertPageGrid(
          prev,
          renameGridLabel(current, axis, index, nextLabel),
          page,
        );
      });
    },
    [mutateActiveRevisionGrids],
  );

  const extractPdfPageBorderItems = useCallback(
    async (
      pdfDoc: PDFDocumentProxy,
      page: number,
    ): Promise<PdfBorderTextItem[]> => {
      if (page < 1 || page > pdfDoc.numPages) return [];
      const pdfPage = await pdfDoc.getPage(page);
      const viewport = pdfPage.getViewport({ scale: 1 });
      const textContent = await pdfPage.getTextContent();
      const vw = Math.max(1, viewport.width);
      const vh = Math.max(1, viewport.height);
      const items: PdfBorderTextItem[] = [];
      for (const raw of textContent.items) {
        if (!("str" in raw) || !raw.str.trim()) continue;
        const tx = Util.transform(viewport.transform, raw.transform);
        const fontHeight = Math.max(1, Math.hypot(tx[2], tx[3]) || raw.height || 10);
        const w = Math.max(1, raw.width || fontHeight * 0.6);
        const x = tx[4] / vw;
        const y = (tx[5] - fontHeight) / vh;
        items.push({
          text: raw.str,
          x,
          y,
          width: w / vw,
          height: fontHeight / vh,
        });
      }
      return items;
    },
    [],
  );

  const handleAutoGridPage = useCallback(
    async (
      page: number,
      fallbackRows = 4,
      fallbackCols = 4,
      rowDirection: GridRowDirection = "top_to_bottom",
      colDirection: GridColDirection = "left_to_right",
    ) => {
      if (!activeDrawingId || !resolvedActiveRevisionId || isActiveRevisionLocked) {
        return;
      }
      let detected = null;
      if (pdfBytes && pdfBytes.length > 0) {
        let pdfDoc: PDFDocumentProxy | null = null;
        try {
          pdfDoc = await getDocument({ data: pdfBytes.slice() }).promise;
          const items = await extractPdfPageBorderItems(pdfDoc, page);
          detected = detectPageGridFromTextItems(page, items);
        } catch {
          detected = null;
        } finally {
          if (pdfDoc) {
            void pdfDoc.destroy();
          }
        }
      }

      const nextGrid =
        detected ??
        createEvenPageGrid(page, fallbackRows, fallbackCols, {
          rowDirection,
          colDirection,
        });

      mutateActiveRevisionGrids((prev) => upsertPageGrid(prev, nextGrid, page));
      showStatus(
        "info",
        detected
          ? t("gridMode.autoDetectedToast", {
              page,
              rows: nextGrid.yLines.length + 1,
              cols: nextGrid.xLines.length + 1,
            })
          : t("gridMode.autoEvenToast", {
              page,
              rows: nextGrid.yLines.length + 1,
              cols: nextGrid.xLines.length + 1,
            }),
      );
    },
    [
      activeDrawingId,
      resolvedActiveRevisionId,
      isActiveRevisionLocked,
      pdfBytes,
      extractPdfPageBorderItems,
      mutateActiveRevisionGrids,
      showStatus,
      t,
    ],
  );

  const handleAutoGridAllPages = useCallback(async () => {
    if (
      !activeDrawingId ||
      !resolvedActiveRevisionId ||
      isActiveRevisionLocked ||
      pageCount <= 0
    ) {
      return;
    }
    let pdfDoc: PDFDocumentProxy | null = null;
    const generated: Array<{ page: number; grid: ReturnType<typeof createEvenPageGrid>; detected: boolean }> = [];
    try {
      if (pdfBytes && pdfBytes.length > 0) {
        pdfDoc = await getDocument({ data: pdfBytes.slice() }).promise;
      }
      for (let p = 1; p <= pageCount; p += 1) {
        let detected = null;
        if (pdfDoc) {
          try {
            const items = await extractPdfPageBorderItems(pdfDoc, p);
            detected = detectPageGridFromTextItems(p, items);
          } catch {
            detected = null;
          }
        }
        const grid = detected ?? createEvenPageGrid(p, 4, 4);
        generated.push({ page: p, grid, detected: Boolean(detected) });
      }
    } finally {
      if (pdfDoc) {
        void pdfDoc.destroy();
      }
    }

    mutateActiveRevisionGrids((prev) => {
      let next = prev;
      for (const item of generated) {
        next = upsertPageGrid(next, item.grid, item.page);
      }
      return next;
    });

    const detectedCount = generated.filter((g) => g.detected).length;
    showStatus(
      "info",
      t("gridMode.autoAllToast", {
        total: generated.length,
        detected: detectedCount,
      }),
    );
  }, [
    activeDrawingId,
    resolvedActiveRevisionId,
    isActiveRevisionLocked,
    pageCount,
    pdfBytes,
    extractPdfPageBorderItems,
    mutateActiveRevisionGrids,
    showStatus,
    t,
  ]);

  const mutateActiveRevisionDiscussions = useCallback(
    (
      updater: (prev: typeof activeDiscussions) => typeof activeDiscussions,
    ) => {
      if (
        !activeDrawingId ||
        !resolvedActiveRevisionId ||
        isActiveRevisionLocked ||
        !canEditActiveAnnotset
      ) {
        return;
      }
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: updateAnnotsetDiscussions(
            prev.drawings,
            activeDrawingId,
            resolvedActiveRevisionId,
            updater,
          ),
        };
      });
      markDirty();
    },
    [
      activeDrawingId,
      resolvedActiveRevisionId,
      isActiveRevisionLocked,
      canEditActiveAnnotset,
      markDirty,
    ],
  );

  const handleAddDiscussion = useCallback(
    (content: string, mentions: DiscussionMention[]) => {
      mutateActiveRevisionDiscussions((prev) => [
        ...prev,
        createDiscussionThread(content, mentions),
      ]);
    },
    [mutateActiveRevisionDiscussions],
  );

  const handleAddDiscussionComment = useCallback(
    (threadId: string, content: string, mentions: DiscussionMention[]) => {
      mutateActiveRevisionDiscussions((prev) =>
        addDiscussionComment(prev, threadId, content, mentions),
      );
    },
    [mutateActiveRevisionDiscussions],
  );

  const handleToggleDiscussionResolved = useCallback(
    (threadId: string) => {
      mutateActiveRevisionDiscussions((prev) =>
        toggleDiscussionResolved(prev, threadId),
      );
    },
    [mutateActiveRevisionDiscussions],
  );

  const handleDeleteDiscussion = useCallback(
    (threadId: string) => {
      mutateActiveRevisionDiscussions((prev) =>
        deleteDiscussionThread(prev, threadId),
      );
    },
    [mutateActiveRevisionDiscussions],
  );

  const handleDeleteDiscussionComment = useCallback(
    (threadId: string, commentId: string) => {
      mutateActiveRevisionDiscussions((prev) =>
        deleteDiscussionComment(prev, threadId, commentId),
      );
    },
    [mutateActiveRevisionDiscussions],
  );

  const handleFocusDiscussionMention = useCallback(
    (mention: DiscussionMention) => {
      if (mention.kind === "annotation") {
        const dim = resolveDiscussionMentionDimension(
          mention,
          activeDrawingDimensions,
        );
        if (!dim) return;
        setSelectedDimensionId(dim.id);
        setSelectedDimensionIds([dim.id]);
        if (dim.marker) {
          setCurrentPage(dim.marker.page);
          setScrollToPageRequest({
            page: dim.marker.page,
            marker: dim.marker,
            key: Date.now(),
          });
        } else if (dim.page) {
          setCurrentPage(dim.page);
          setScrollToPageRequest({ page: dim.page, key: Date.now() });
        }
        return;
      }

      if (mention.kind === "grid" && mention.page && mention.zone) {
        const cell = findGridCellRect(
          activePageGrids,
          mention.page,
          mention.zone,
        );
        setCurrentPage(mention.page);
        setHighlightedGridCell({
          page: mention.page,
          zone: mention.zone,
          key: Date.now(),
        });
        setScrollToPageRequest({
          page: mention.page,
          marker:
            cell && activeDrawingId
              ? {
                  drawingId: activeDrawingId,
                  page: mention.page,
                  x: cell.x,
                  y: cell.y,
                  width: cell.width,
                  height: cell.height,
                }
              : undefined,
          key: Date.now(),
        });
        return;
      }

      if (mention.kind === "page" && mention.page) {
        setCurrentPage(mention.page);
        setHighlightedPage({ page: mention.page, key: Date.now() });
        setScrollToPageRequest({ page: mention.page, key: Date.now() });
      }
    },
    [activeDrawingDimensions, activePageGrids, activeDrawingId],
  );

  const handleCopyAnnotationRevision = useCallback(
    (drawingId: string, revisionId: string) => {
      if (!project) return;
      const drawing = project.drawings.find((d) => d.id === drawingId);
      const rev = drawing?.annotsets?.find(
        (r) => r.id === revisionId,
      );
      if (!drawing || !rev) return;
      const payload = buildAnnotsetClipboardPayload({
        drawingId,
        annotset: rev,
        dimensions: project.dimensions,
        pointGroups: project.pointGroups ?? [],
      });
      setCopiedAnnotset(payload);
      void setSharedAnnotsetClipboard(payload);
      showStatus(
        "info",
        `Copied "${rev.name}" — right-click any drawing version to paste`,
      );
    },
    [project, showStatus],
  );

  const handlePasteAnnotationRevision = useCallback(
    (targetDrawingId: string) => {
      if (!project || !copiedAnnotset) return;
      const targetDrawing = project.drawings.find(
        (d) => d.id === targetDrawingId,
      );
      if (!targetDrawing) {
        showStatus("error", "Target drawing is no longer available");
        return;
      }
      if (!targetDrawing.archivePath?.trim()) {
        showStatus("error", t("drawings.require2dForAnnotset"));
        return;
      }

      const { annotset: newRev, clonedDimensions, clonedPointGroups } =
        materializePastedAnnotset({
          payload: copiedAnnotset,
          targetDrawingId,
          targetDrawingPageCount: targetDrawing.pageCount,
          targetAnnotsets: targetDrawing.annotsets ?? [],
        });

      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === targetDrawingId
              ? {
                  ...d,
                  annotsets: [...(d.annotsets ?? []), newRev],
                }
              : d,
          ),
          dimensions: [...prev.dimensions, ...clonedDimensions],
          pointGroups: [...(prev.pointGroups ?? []), ...clonedPointGroups],
        };
      });
      markDirty();
      const targetLabel = targetDrawing.version?.trim()
        ? `Version ${targetDrawing.version.trim()}`
        : targetDrawing.filename;
      showStatus(
        "info",
        `Pasted "${newRev.name}" into ${targetLabel} (${clonedDimensions.length} annotations)`,
      );
    },
    [project, copiedAnnotset, markDirty, showStatus],
  );

  const handleCreateBlankAnnotationRevision = useCallback(
    (drawingId: string) => {
      if (!project) return;
      const drawing = project.drawings.find((d) => d.id === drawingId);
      if (!drawing) return;
      if (!drawing.archivePath?.trim()) {
        showStatus("error", t("drawings.require2dForAnnotset"));
        return;
      }
      const revisions = drawing.annotsets ?? [];
      const newRev = createAnnotset(
        nextAnnotsetName(revisions),
      );
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === drawingId
              ? {
                  ...d,
                  annotsets: [...(d.annotsets ?? []), newRev],
                }
              : d,
          ),
        };
      });
      markDirty();
      showStatus("info", `Created review "${newRev.name}"`);
    },
    [project, remoteSession, markDirty, showStatus],
  );

  const handleRenameAnnotationRevision = useCallback(
    (drawingId: string, revisionId: string, name: string) => {
      if (!project) return;
      const result = renameAnnotset(
        project.drawings,
        drawingId,
        revisionId,
        name,
      );
      if (result.status === "collision") {
        showStatus(
          "error",
          `Review name "${result.name}" already exists on this drawing`,
        );
        return;
      }
      if (result.status !== "renamed") return;
      const now = new Date().toISOString();
      setProject((prev) => {
        if (!prev) return prev;
        const applied = renameAnnotset(
          prev.drawings,
          drawingId,
          revisionId,
          result.name,
          now,
        );
        if (applied.status !== "renamed") return prev;
        return {
          ...prev,
          drawings: applied.drawings,
        };
      });
      markDirty();
    },
    [project, remoteSession, markDirty, showStatus],
  );

  const handleMarkLatestAnnotationRevision = useCallback(
    (drawingId: string, revisionId: string) => {
      if (!project) return;
      const drawing = project.drawings.find((d) => d.id === drawingId);
      const targetRev = drawing?.annotsets?.find(
        (r) => r.id === revisionId,
      );
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === drawingId
              ? { ...d, latestAnnotsetId: revisionId }
              : d,
          ),
        };
      });
      markDirty();
      if (targetRev) {
        showStatus("info", `Marked "${targetRev.name}" as Selected`);
      }
    },
    [project, remoteSession, markDirty, showStatus],
  );

  const handleDeleteAnnotationRevision = useCallback(
    async (drawingId: string, revisionId: string) => {
      if (!project) return;
      const drawing = project.drawings.find((d) => d.id === drawingId);
      if (!drawing) return;
      if (!drawing.archivePath?.trim()) {
        showStatus("error", t("drawings.require2dForAnnotset"));
        return;
      }
      const revisions = drawing.annotsets ?? [];
      if (revisions.length <= 1) {
        showStatus("info", t("app.statusCannotDeleteOnlyAnnotset"));
        return;
      }
      const targetRev = revisions.find((r) => r.id === revisionId);
      if (!targetRev) return;
      const refs = findAnnotsetReferences(project, drawingId, revisionId);
      if (refs.length > 0) {
        const referrers = formatAnnotsetReferenceList(refs, {
          metrology: t("app.annotsetRefMetrology"),
          measurement: t("app.annotsetRefMeasurement"),
        });
        showStatus(
          "error",
          t("app.statusAnnotsetReferencedBy", { referrers }),
        );
        return;
      }

      const count = project.dimensions.filter(
        (d) =>
          (d.drawingId ?? d.marker?.drawingId ?? null) === drawingId &&
          d.annotsetId === revisionId,
      ).length;

      const confirmMessage = targetRev.locked
        ? count > 0
          ? t("app.confirmDeleteLockedAnnotsetWithCount", {
              name: targetRev.name,
              count,
            })
          : t("app.confirmDeleteLockedAnnotset", { name: targetRev.name })
        : count > 0
          ? t("app.confirmDeleteAnnotsetWithCount", {
              name: targetRev.name,
              count,
            })
          : t("app.confirmDeleteAnnotset", { name: targetRev.name });

      const confirmed = await confirmAction(confirmMessage, {
        title: t("app.deleteAnnotsetTitle"),
        kind: "warning",
      });
      if (!confirmed) return;

      const remainingRevs = revisions.filter((r) => r.id !== revisionId);
      const nextLatestId =
        drawing.latestAnnotsetId === revisionId
          ? remainingRevs[remainingRevs.length - 1]?.id ?? null
          : drawing.latestAnnotsetId ?? null;

      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: prev.drawings.map((d) =>
            d.id === drawingId
              ? {
                  ...d,
                  annotsets: remainingRevs,
                  latestAnnotsetId: nextLatestId,
                }
              : d,
          ),
          dimensions: prev.dimensions.filter(
            (d) =>
              !(
                (d.drawingId ?? d.marker?.drawingId ?? null) === drawingId &&
                d.annotsetId === revisionId
              ),
          ),
          pointGroups: (prev.pointGroups ?? []).filter(
            (g) =>
              !(
                g.drawingId === drawingId &&
                g.annotsetId === revisionId
              ),
          ),
        };
      });

      if (
        activeDrawingId === drawingId &&
        resolvedActiveRevisionId === revisionId
      ) {
        setActiveAnnotsetId(nextLatestId);
        setSelectedDimensionId(null);
        setPlacingDimensionId(null);
        setEditingDimensionId(null);
      }

      markDirty();
      showStatus("info", `Deleted review "${targetRev.name}"`);
    },
    [
      project,
      activeDrawingId,
      resolvedActiveRevisionId,
      markDirty,
      showStatus,
    ],
  );

  const handleLockAnnotationRevision = useCallback(
    async (drawingId: string, revisionId: string) => {
      if (!project) return;
      const drawing = project.drawings.find((d) => d.id === drawingId);
      const rev = drawing?.annotsets?.find(
        (r) => r.id === revisionId,
      );
      if (!drawing || !rev || rev.locked) return;

      const confirmed = await confirmAction(
        t("app.confirmLockAnnotset", { name: rev.name }),
        { title: t("drawings.lockAnnotset"), kind: "warning" },
      );
      if (!confirmed) return;

      const now = new Date().toISOString();
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          drawings: lockAnnotset(
            prev.drawings,
            drawingId,
            revisionId,
            now,
          ),
        };
      });
      if (
        activeDrawingId === drawingId &&
        resolvedActiveRevisionId === revisionId
      ) {
        setEditingDimensionId(null);
        setPlacingDimensionId(null);
        setPointEntrySession(null);
        setPointCaptureState(null);
      }
      markDirty();
      showStatus("info", t("app.statusLockedAnnotset", { name: rev.name }));
    },
    [
      project,
      activeDrawingId,
      resolvedActiveRevisionId,
      markDirty,
      showStatus,
      t,
    ],
  );

  const handleCreateMeasurementDataset = useCallback(
    (params: {
      drawingId: string;
      annotsetId: string;
      type: MeasurementType;
      name: string;
    }) => {
      if (!project || !activePartId) return;
      const existing = (project.measurements ?? []).filter(
        (m) => m.partId === activePartId,
      );
      const created = createMeasurementDataset({
        partId: activePartId,
        drawingId: params.drawingId,
        annotsetId: params.annotsetId,
        type: params.type,
        name: params.name,
        existingDatasets: existing,
      });
      setProject((prev) =>
        prev
          ? {
              ...prev,
              measurements: [...(prev.measurements ?? []), created],
            }
          : prev,
      );
      setActiveMeasurementDatasetId(created.id);
      setMeasurementKindTab("scope");
      markDirty();
      showStatus("info", t("measurement.statusCreated", { name: created.name }));
    },
    [project, activePartId, markDirty, showStatus, t],
  );

  const handleUpdateMeasurementDataset = useCallback(
    (updated: MeasurementDataset) => {
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          measurements: (prev.measurements ?? []).map((m) =>
            m.id === updated.id ? updated : m,
          ),
        };
      });
      markDirty();
    },
    [markDirty],
  );

  const handleRenameMeasurementDataset = useCallback(
    (datasetId: string, name: string) => {
      if (!project) return;
      const trimmed = name.trim();
      if (!trimmed) return;
      const target = (project.measurements ?? []).find(
        (m) => m.id === datasetId,
      );
      if (!target || target.name === trimmed) return;
      const siblings = (project.measurements ?? []).filter(
        (m) => m.partId === target.partId,
      );
      const uniqueName = resolveUniqueMeasurementDatasetName(
        siblings,
        trimmed,
        datasetId,
      );
      const now = new Date().toISOString();
      setProject((prev) =>
        prev
          ? {
              ...prev,
              measurements: (prev.measurements ?? []).map((m) =>
                m.id === datasetId
                  ? { ...m, name: uniqueName, updatedAt: now }
                  : m,
              ),
            }
          : prev,
      );
      markDirty();
    },
    [project, markDirty],
  );

  const handleDuplicateMeasurementDataset = useCallback(
    (datasetId: string) => {
      if (!project) return;
      const source = (project.measurements ?? []).find(
        (m) => m.id === datasetId,
      );
      if (!source) return;
      const siblings = (project.measurements ?? []).filter(
        (m) => m.partId === source.partId,
      );
      const cloned = duplicateMeasurementDataset(source, siblings);
      setProject((prev) =>
        prev
          ? {
              ...prev,
              measurements: [...(prev.measurements ?? []), cloned],
            }
          : prev,
      );
      setActiveMeasurementDatasetId(cloned.id);
      markDirty();
      showStatus(
        "info",
        t("measurement.statusDuplicated", { name: cloned.name }),
      );
    },
    [project, markDirty, showStatus, t],
  );

  const handleChangeMeasurementDatasetType = useCallback(
    (datasetId: string, nextType: MeasurementType) => {
      if (!project) return;
      const target = (project.measurements ?? []).find(
        (m) => m.id === datasetId,
      );
      if (!target || target.type === nextType) return;
      const now = new Date().toISOString();
      setProject((prev) =>
        prev
          ? {
              ...prev,
              measurements: (prev.measurements ?? []).map((m) =>
                m.id === datasetId
                  ? changeMeasurementDatasetType(m, nextType, now)
                  : m,
              ),
            }
          : prev,
      );
      markDirty();
      const typeLabel = t(
        nextType === "fai"
          ? "measurement.typeFai"
          : nextType === "cpk"
            ? "measurement.typeCpk"
            : "measurement.typeGeneral",
      );
      showStatus(
        "info",
        t("measurement.statusTypeChanged", {
          name: target.name,
          type: typeLabel,
        }),
      );
    },
    [project, markDirty, showStatus, t],
  );

  const handleRebindMeasurementDataset = useCallback(
    (params: {
      sourceDatasetId: string;
      targetDrawingId: string;
      targetRevisionId: string;
      name: string;
    }) => {
      if (!project) return;
      const source = (project.measurements ?? []).find(
        (m) => m.id === params.sourceDatasetId,
      );
      if (!source) return;
      const preview = previewMeasurementDatasetRebind({
        dataset: source,
        dimensions: project.dimensions,
        pointGroups: project.pointGroups ?? EMPTY_POINT_GROUPS,
        targetDrawingId: params.targetDrawingId,
        targetRevisionId: params.targetRevisionId,
      });
      const siblings = (project.measurements ?? []).filter(
        (m) => m.partId === source.partId,
      );
      const rebound = rebindMeasurementDatasetToAnnotset({
        source,
        targetDrawingId: params.targetDrawingId,
        targetAnnotsetId: params.targetRevisionId,
        preview,
        existingDatasets: siblings,
        name: params.name,
      });
      setProject((prev) =>
        prev
          ? {
              ...prev,
              measurements: [...(prev.measurements ?? []), rebound],
            }
          : prev,
      );
      setActiveMeasurementDatasetId(rebound.id);
      markDirty();
      showStatus("info", t("measurement.statusRebound", { name: rebound.name }));
    },
    [project, markDirty, showStatus, t],
  );

  const handleDeleteMeasurementDataset = useCallback(
    async (datasetId: string) => {
      if (!project) return;
      const target = (project.measurements ?? []).find(
        (m) => m.id === datasetId,
      );
      if (!target) return;
      const confirmed = await confirmAction(
        t("measurement.confirmDeleteDataset", {
          name: target.name,
          count: target.rows.length,
        }),
        { title: t("measurement.deleteDataset"), kind: "warning" },
      );
      if (!confirmed) return;

      const remaining = (project.measurements ?? []).filter(
        (m) => m.id !== datasetId,
      );
      setProject((prev) =>
        prev
          ? {
              ...prev,
              measurements: remaining,
            }
          : prev,
      );
      if (activeMeasurementDatasetId === datasetId) {
        const nextForPart = remaining.find((m) => m.partId === activePartId);
        setActiveMeasurementDatasetId(nextForPart?.id ?? null);
      }
      markDirty();
      showStatus("info", t("measurement.statusDeleted", { name: target.name }));
    },
    [
      project,
      activeMeasurementDatasetId,
      activePartId,
      markDirty,
      showStatus,
      t,
    ],
  );

  const handleCreateMetrologyDesign = useCallback(
    (params: { drawingId: string; annotsetId: string; name: string }) => {
      if (!project || !activePartId) return;
      const existing = project.metrologyDesigns ?? [];
      const created = createMetrologyDesign({
        partId: activePartId,
        drawingId: params.drawingId,
        annotsetId: params.annotsetId,
        name: params.name,
        existingDesigns: existing,
      });
      setProject((prev) =>
        prev
          ? {
              ...prev,
              metrologyDesigns: [...(prev.metrologyDesigns ?? []), created],
            }
          : prev,
      );
      setActiveMetrologyDesignId(created.id);
      setActiveMetrologySubModule("design");
      setMetrologySidebarView("detail");
      markDirty();
      showStatus("info", t("metrology.statusCreated", { name: created.name }));
    },
    [activePartId, markDirty, project, showStatus, t],
  );

  const handleUpdateMetrologyDesign = useCallback(
    (updated: MetrologyDesign) => {
      setProject((prev) => {
        if (!prev) return prev;
        const { nextProject, removedAssetIds } = applyMetrologyDesignUpdate(
          prev,
          updated,
        );
        if (removedAssetIds.length > 0) {
          queueMicrotask(() => {
            for (const orphanId of removedAssetIds) {
              void removeProjectAssetBytes(orphanId).catch(() => {});
            }
          });
        }
        return nextProject;
      });
      markDirty();
    },
    [markDirty],
  );

  const handleRenameMetrologyDesign = useCallback(
    (designId: string, name: string) => {
      if (!project) return;
      const trimmed = name.trim();
      if (!trimmed) return;
      const now = new Date().toISOString();
      setProject((prev) =>
        prev
          ? {
              ...prev,
              metrologyDesigns: (prev.metrologyDesigns ?? []).map((d) =>
                d.id === designId ? { ...d, name: trimmed, updatedAt: now } : d,
              ),
            }
          : prev,
      );
      markDirty();
    },
    [markDirty, project],
  );

  const handleDuplicateMetrologyDesign = useCallback(
    (designId: string) => {
      if (!project) return;
      const existing = project.metrologyDesigns ?? [];
      const source = existing.find((d) => d.id === designId);
      if (!source) return;
      const cloned = duplicateMetrologyDesign({
        source,
        existingDesigns: existing,
      });
      setProject((prev) =>
        prev
          ? {
              ...prev,
              metrologyDesigns: [...(prev.metrologyDesigns ?? []), cloned],
            }
          : prev,
      );
      setActiveMetrologyDesignId(cloned.id);
      markDirty();
      showStatus("info", t("metrology.statusDuplicated", { name: cloned.name }));
    },
    [markDirty, project, showStatus, t],
  );

  const handleRebindMetrologyDesign = useCallback(
    (params: {
      sourceDesignId: string;
      targetDrawingId: string;
      targetAnnotsetId: string;
      name: string;
    }) => {
      if (!project) return;
      const existing = project.metrologyDesigns ?? [];
      const source = existing.find((d) => d.id === params.sourceDesignId);
      if (!source) return;
      const targetDrawing = project.drawings.find(
        (d) => d.id === params.targetDrawingId,
      );
      const preview = previewMetrologyDesignRebind({
        source,
        sourceDimensions: project.dimensions,
        targetDimensions: project.dimensions,
        targetDrawingId: params.targetDrawingId,
        targetAnnotsetId: params.targetAnnotsetId,
      });
      const rebound = rebindMetrologyDesignToAnnotset({
        source,
        targetDrawingId: params.targetDrawingId,
        targetAnnotsetId: params.targetAnnotsetId,
        targetPageCount: targetDrawing?.pageCount ?? 1,
        preview,
        existingDesigns: existing,
        name: params.name,
      });
      setProject((prev) =>
        prev
          ? {
              ...prev,
              metrologyDesigns: [...(prev.metrologyDesigns ?? []), rebound],
            }
          : prev,
      );
      setActiveMetrologyDesignId(rebound.id);
      markDirty();
      showStatus("info", t("metrology.statusRebound", { name: rebound.name }));
    },
    [markDirty, project, showStatus, t],
  );

  const handleDeleteMetrologyDesign = useCallback(
    (designId: string) => {
      if (!project) return;
      const existing = project.metrologyDesigns ?? [];
      const target = existing.find((d) => d.id === designId);
      if (!target) return;
      setProject((prev) => {
        if (!prev) return prev;
        const { nextProject, removedAssetIds } = applyMetrologyDesignDelete(
          prev,
          designId,
        );
        if (removedAssetIds.length > 0) {
          queueMicrotask(() => {
            for (const orphanId of removedAssetIds) {
              void removeProjectAssetBytes(orphanId).catch(() => {});
            }
          });
        }
        return nextProject;
      });
      if (activeMetrologyDesignId === designId) {
        const remaining = existing.filter((d) => d.id !== designId);
        const nextForPart = remaining.find((d) => d.partId === activePartId);
        setActiveMetrologyDesignId(nextForPart?.id ?? null);
      }
      markDirty();
      showStatus("info", t("metrology.statusDeleted", { name: target.name }));
    },
    [
      activeMetrologyDesignId,
      activePartId,
      markDirty,
      project,
      showStatus,
      t,
    ],
  );

  const handleImportMetrologyImageFile = useCallback(
    async (file: File): Promise<string | null> => {
      if (!project) return null;
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const entry = await importProjectAssetBytes({
          filename: file.name || "image.png",
          mimeType: file.type || "image/png",
          bytes,
        });
        if (remoteSession) {
          const putRes = await remoteSession.client.call("project.putBlob", {
            projectId: remoteSession.projectSummary.id,
            archivePath: entry.archivePath,
            bytesBase64: toBase64(bytes),
          });
          if (putRes.status !== 200) {
            throw new Error(putRes.error ?? "Failed to upload image to server.");
          }
        }
        setProject((prev) =>
          prev
            ? {
                ...prev,
                assets: [...(prev.assets ?? []), entry],
              }
            : prev,
        );
        markDirty();
        return entry.id;
      } catch (err) {
        showStatus(
          "error",
          err instanceof Error ? err.message : "Failed to import image.",
        );
        return null;
      }
    },
    [markDirty, project, showStatus],
  );

  const handleDetachPdf = useCallback(
    async (partId: string, drawingId: string) => {
      if (!project) return;
      const linkedMeas = findMeasurementDatasetsForDrawing(
        project.measurements,
        drawingId,
      );
      if (linkedMeas.length > 0) {
        showStatus(
          "error",
          t("app.statusDrawingReferencedByMeasurements", {
            count: linkedMeas.length,
          }),
        );
        return;
      }
      const drw = project.drawings.find((d) => d.id === drawingId);
      const drwLabel = drw?.version?.trim()
        ? `Version: ${drw.version.trim()} (${drw.filename})`
        : drw?.filename ?? "this drawing";
      const dimCount = project.dimensions.filter(
        (d) => (d.drawingId ?? d.marker?.drawingId ?? null) === drawingId,
      ).length;
      const message =
        dimCount > 0
          ? t("app.confirmDeleteDrawingWithCount", { drwLabel, count: dimCount })
          : t("app.confirmDeleteDrawing", { drwLabel });
      const ok = await confirmAction(message, {
        title: t("app.deleteDrawingTitle"),
        kind: "warning",
      });
      if (!ok) return;
      const ownerPart = project.parts.find((p) => p.id === partId);
      const fallbackDrawingId =
        ownerPart?.drawingIds.find((id) => id !== drawingId) ?? null;

      try {
        await removeDrawingBytes(drawingId);
      } catch {
        // ignore
      }
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          parts: prev.parts.map((p) =>
            p.id === partId
              ? {
                  ...p,
                  drawingIds: p.drawingIds.filter((id) => id !== drawingId),
                  latestDrawingId:
                    p.latestDrawingId === drawingId ? null : p.latestDrawingId,
                }
              : p,
          ),
          drawings: prev.drawings.filter((d) => d.id !== drawingId),
          dimensions: prev.dimensions.filter(
            (d) => (d.drawingId ?? d.marker?.drawingId ?? null) !== drawingId,
          ),
        };
      });
      if (activeDrawingId === drawingId) {
        const seq = ++drawingLoadSeqRef.current;
        if (fallbackDrawingId) {
          try {
            const bytes = await getDrawingBytes(fallbackDrawingId);
            if (drawingLoadSeqRef.current === seq) {
              setActiveDrawingId(fallbackDrawingId);
              setPdfBytes(bytes);
              setCurrentPage(1);
              setSelectedDimensionId(null);
              setEditingDimensionId(null);
              setPlacingDimensionId(null);
              setFitRequestKey((k) => k + 1);
            }
          } catch {
            if (drawingLoadSeqRef.current === seq) {
              setActiveDrawingId(null);
              setPdfBytes(null);
            }
          }
        } else {
          setActiveDrawingId(null);
          setPdfBytes(null);
          setDrawingSidebarView("drawings");
          setSelectedDimensionId(null);
          setEditingDimensionId(null);
          setPlacingDimensionId(null);
        }
      }
      markDirty();
    },
    [project, activeDrawingId, markDirty],
  );

  const handleCancelEditing = useCallback(() => {
    const origin = editingOriginRef.current;
    editingOriginRef.current = null;
    if (origin) {
      if (origin.isNew) {
        setProject((prev) =>
          prev
            ? {
                ...prev,
                dimensions: prev.dimensions.filter((d) => d.id !== origin.id),
              }
            : prev,
        );
        setSelectedDimensionId((prev) => (prev === origin.id ? null : prev));
      } else if (origin.snapshot) {
        const snap = origin.snapshot;
        setProject((prev) =>
          prev
            ? {
                ...prev,
                dimensions: prev.dimensions.map((d) =>
                  d.id === origin.id ? snap : d,
                ),
              }
            : prev,
        );
      }
    }
    setEditingDimensionId(null);
    setPlacingDimensionId(null);
  }, []);

  const handleActivatePart = useCallback(
    async (partId: string) => {
      if (!project) return;
      const part = project.parts.find((p) => p.id === partId);
      if (!part) return;
      if (editingDimensionId) {
        handleCancelEditing();
      }
      const isSwitchingPart = partId !== activePartId;
      setActivePartId(partId);
      setSelectedPartId(partId);
      if (isSwitchingPart) {
        setDrawingSidebarView("drawings");
        setAutoEditDrawingVersionRequest(null);
      }

      const partLabel = part.name.trim() || "Untitled Part";
      if (part.drawingIds.length === 0) {
        drawingLoadSeqRef.current += 1;
        setActiveDrawingId(null);
        setPdfBytes(null);
        setSelectedDimensionId(null);
        setPlacingDimensionId(null);
        showStatus("info", `Activated "${partLabel}" (no drawing attached)`);
        return;
      }

      const preferredLatestId =
        resolveLatestDrawingId(part) ?? part.drawingIds[0];
      const targetDrawingId =
        activeDrawingId && part.drawingIds.includes(activeDrawingId)
          ? activeDrawingId
          : preferredLatestId;

      if (targetDrawingId !== activeDrawingId || !pdfBytes) {
        if (targetDrawingId !== activeDrawingId) {
          setActiveDrawingId(targetDrawingId);
          setPdfBytes(null);
        }
        const seq = ++drawingLoadSeqRef.current;
        try {
          const bytes = await getDrawingBytes(targetDrawingId);
          if (drawingLoadSeqRef.current !== seq) return;
          setActiveDrawingId(targetDrawingId);
          setPdfBytes(bytes);
          setCurrentPage(1);
          setSelectedDimensionId(null);
          setPlacingDimensionId(null);
          setFitRequestKey((k) => k + 1);
        } catch (err) {
          showStatus("error", err instanceof Error ? err.message : String(err));
          return;
        }
      }
      showStatus("info", `Activated "${partLabel}"`);
    },
    [
      project,
      activePartId,
      editingDimensionId,
      handleCancelEditing,
      activeDrawingId,
      pdfBytes,
      showStatus,
    ],
  );

  const handleOpenDrawing = useCallback(
    async (
      drawingId: string,
      revisionId?: string | null,
      options?: { viewOnly?: boolean },
    ) => {
      if (!project) return;
      if (editingDimensionId) {
        handleCancelEditing();
      }
      const ownerPart = project.parts.find((p) =>
        p.drawingIds.includes(drawingId),
      );
      if (ownerPart) {
        setActivePartId(ownerPart.id);
        setSelectedPartId(ownerPart.id);
      }
      const targetDrawing = project.drawings.find((d) => d.id === drawingId);
      const has2d = Boolean(targetDrawing?.archivePath?.trim());
      const enterViewOnly =
        !has2d ||
        Boolean(options?.viewOnly) ||
        (!revisionId && (targetDrawing?.annotsets?.length ?? 0) === 0);
      const nextRevId = enterViewOnly
        ? null
        : (revisionId ?? resolveLatestAnnotsetId(targetDrawing));
      try {
        if (!has2d) {
          drawingLoadSeqRef.current += 1;
          setActiveDrawingId(drawingId);
          setActiveAnnotsetId(null);
          setPdfBytes(null);
          setCurrentPage(1);
          setSelectedDimensionId(null);
          setPlacingDimensionId(null);
        } else if (drawingId !== activeDrawingId || !pdfBytes) {
          const seq = ++drawingLoadSeqRef.current;
          const bytes = await getDrawingBytes(drawingId);
          if (drawingLoadSeqRef.current !== seq) return;
          setActiveDrawingId(drawingId);
          setActiveAnnotsetId(nextRevId);
          setPdfBytes(bytes);
          setCurrentPage(1);
          setSelectedDimensionId(null);
          setPlacingDimensionId(null);
          setFitRequestKey((k) => k + 1);
        } else if (nextRevId !== resolvedActiveRevisionId) {
          setActiveAnnotsetId(nextRevId);
          setSelectedDimensionId(null);
          setPlacingDimensionId(null);
        }
        setIsViewingDrawingOnly(enterViewOnly);
        if (enterViewOnly) {
          setDrawingAnnotsetMode((prev) =>
            !has2d
              ? targetDrawing?.model3d
                ? "geometry"
                : "pages"
              : prev === "geometry" || prev === "pages"
                ? prev
                : "pages",
          );
        }
        setDrawingSidebarView("dimensions");
        setActiveModule("drawing");
      } catch (err) {
        showStatus("error", err instanceof Error ? err.message : String(err));
      }
    },
    [
      project,
      editingDimensionId,
      handleCancelEditing,
      activeDrawingId,
      resolvedActiveRevisionId,
      pdfBytes,
      showStatus,
    ],
  );

  const handleSelectModule = useCallback(
    (module: ActiveModule) => {
      if (module !== "drawing" && editingDimensionId) {
        handleCancelEditing();
      }
      setActiveModule(module);
    },
    [editingDimensionId, handleCancelEditing],
  );

  // Drawing / Dimension handlers
  const handlePageCountLoaded = useCallback(
    (count: number, aspectRatios?: number[]) => {
      if (aspectRatios) {
        pageAspectRatiosRef.current = aspectRatios;
      }
      if (!activeDrawingId) return;
      setProject((prev) => {
        if (!prev) return prev;
        const idx = prev.drawings.findIndex((d) => d.id === activeDrawingId);
        if (idx === -1 || prev.drawings[idx].pageCount === count) return prev;
        const drawings = [...prev.drawings];
        drawings[idx] = { ...drawings[idx], pageCount: count };
        return { ...prev, drawings };
      });
    },
    [activeDrawingId],
  );

  const handleSortDimensions = useCallback(() => {
    if (!activeDrawingId) return;
    setProject((prev) => {
      if (!prev) return prev;
      const active = prev.dimensions.filter(
        (d) =>
          (d.drawingId ?? d.marker?.drawingId ?? null) === activeDrawingId &&
          (!resolvedActiveRevisionId ||
            (d.annotsetId ?? resolvedActiveRevisionId) ===
              resolvedActiveRevisionId),
      );
      if (active.length < 2) return prev;
      const sorted = sortDrawingAnnotations(active);
      return {
        ...prev,
        dimensions: replaceDrawingDimensionsOrder(
          prev.dimensions,
          activeDrawingId,
          sorted,
          resolvedActiveRevisionId,
        ),
      };
    });
    markDirty();
    showStatus("info", "Sorted annotations");
  }, [activeDrawingId, resolvedActiveRevisionId, markDirty, showStatus]);

  const activeReviewResults = useMemo<Record<string, DimensionReviewEntry>>(
    () => activeAnnotset?.reviewResults ?? {},
    [activeAnnotset],
  );

  const filteredDrawingDimensions = useMemo(() => {
    if (!isDimensionFilterActive(dimensionFilter)) {
      return activeDrawingDimensions;
    }
    const alwaysInclude = new Set<string>();
    if (editingDimensionId) alwaysInclude.add(editingDimensionId);
    if (placingDimensionId) alwaysInclude.add(placingDimensionId);
    return filterDimensions(activeDrawingDimensions, dimensionFilter, {
      alwaysIncludeIds: alwaysInclude,
      reviewResults: activeReviewResults,
    });
  }, [
    activeDrawingDimensions,
    dimensionFilter,
    editingDimensionId,
    placingDimensionId,
    activeReviewResults,
  ]);

  const activeReviewCount = useMemo(
    () => Object.keys(activeReviewResults).length,
    [activeReviewResults],
  );

  const activeAutoReviewCount = useMemo(
    () =>
      Object.values(activeReviewResults).filter((e) => e.status !== "manual")
        .length,
    [activeReviewResults],
  );

  const handleRunReview = useCallback(
    async (targetIds: string[] | "all") => {
      if (!pdfBytes || !activeDrawingId || !resolvedActiveRevisionId) return;
      const targetSet =
        targetIds === "all" ? null : new Set<string>(targetIds);
      const targets = activeDrawingDimensions.filter(
        (d) =>
          isReviewEligibleDimension(d) &&
          (targetSet === null || targetSet.has(d.id)),
      );
      if (targets.length === 0) {
        showStatus(
          "info",
          "No eligible placed annotations to check (Points & Datums are skipped)",
        );
        return;
      }

      setReviewRunning(true);
      try {
        const extractedById = await extractTextLinesForMarkers(
          pdfBytes,
          targets.map((d) => ({ id: d.id, marker: d.marker! })),
        );

        const suspiciousEntries: Record<string, DimensionReviewEntry> = {};
        const clearedIds = new Set<string>();
        let suspiciousCount = 0;
        let verifiedCount = 0;
        for (const dim of targets) {
          const lines = extractedById.get(dim.id) ?? [];
          const entry = compareDimensionWithExtractedLines(dim, lines);
          if (entry.status === "suspicious") {
            suspiciousEntries[dim.id] = entry;
            suspiciousCount += 1;
          } else {
            clearedIds.add(dim.id);
            verifiedCount += 1;
          }
        }

        const targetDrawingId = activeDrawingId;
        const targetRevisionId = resolvedActiveRevisionId;
        setProject((prev) =>
          prev
            ? {
                ...prev,
                drawings: updateAnnotsetReviewResults(
                  prev.drawings,
                  targetDrawingId,
                  targetRevisionId,
                  (cur) => {
                    const merged: Record<string, DimensionReviewEntry> = {
                      ...cur,
                    };
                    for (const id of clearedIds) {
                      if (merged[id]?.status !== "manual") {
                        delete merged[id];
                      }
                    }
                    for (const [id, entry] of Object.entries(
                      suspiciousEntries,
                    )) {
                      if (merged[id]?.status !== "manual") {
                        merged[id] = entry;
                      }
                    }
                    return merged;
                  },
                ),
              }
            : prev,
        );
        markDirty();

        showStatus(
          "info",
          suspiciousCount > 0
            ? `Auto-checked ${targets.length}: ${suspiciousCount} suspicious (${verifiedCount} OK)`
            : `Auto-checked ${targets.length}: all matched`,
        );
      } catch (err) {
        showStatus(
          "error",
          err instanceof Error ? err.message : "Check failed",
        );
      } finally {
        setReviewRunning(false);
      }
    },
    [
      pdfBytes,
      activeDrawingId,
      resolvedActiveRevisionId,
      activeDrawingDimensions,
      markDirty,
      showStatus,
    ],
  );

  const handleAddManualReview = useCallback(
    (dimensionIds: string[], note: string) => {
      if (!activeDrawingId || !resolvedActiveRevisionId) return;
      const trimmed = note.trim();
      if (!trimmed || dimensionIds.length === 0) return;
      const targetDrawingId = activeDrawingId;
      const targetRevisionId = resolvedActiveRevisionId;
      setProject((prev) =>
        prev
          ? {
              ...prev,
              drawings: updateAnnotsetReviewResults(
                prev.drawings,
                targetDrawingId,
                targetRevisionId,
                (cur) => {
                  const next: Record<string, DimensionReviewEntry> = { ...cur };
                  for (const id of dimensionIds) {
                    next[id] = {
                      dimensionId: id,
                      status: "manual",
                      diffs: [trimmed],
                    };
                  }
                  return next;
                },
              ),
            }
          : prev,
      );
      markDirty();
      showStatus(
        "info",
        `Added manual check to ${dimensionIds.length} annotation${dimensionIds.length === 1 ? "" : "s"}`,
      );
    },
    [activeDrawingId, resolvedActiveRevisionId, markDirty, showStatus],
  );

  const handleClearAutoReview = useCallback(async () => {
    if (!activeDrawingId || !resolvedActiveRevisionId) return;
    const autoEntries = Object.values(activeReviewResults).filter(
      (e) => e.status !== "manual",
    );
    if (autoEntries.length === 0) return;
    const flaggedCount = autoEntries.filter(
      (e) => e.status === "flagged",
    ).length;
    if (flaggedCount > 0) {
      const ok = await confirmAction(
        `Clear all ${autoEntries.length} auto-check banners (including ${flaggedCount} flagged issue${flaggedCount === 1 ? "" : "s"})? Manual checks will be kept.`,
        { title: "Clear Auto-Check Results", kind: "warning" },
      );
      if (!ok) return;
    }
    const targetDrawingId = activeDrawingId;
    const targetRevisionId = resolvedActiveRevisionId;
    setProject((prev) =>
      prev
        ? {
            ...prev,
            drawings: updateAnnotsetReviewResults(
              prev.drawings,
              targetDrawingId,
              targetRevisionId,
              (cur) => {
                const kept: Record<string, DimensionReviewEntry> = {};
                for (const [id, entry] of Object.entries(cur)) {
                  if (entry.status === "manual") {
                    kept[id] = entry;
                  }
                }
                return kept;
              },
            ),
          }
        : prev,
    );
    markDirty();
    showStatus("info", "Cleared auto-check results");
  }, [
    activeDrawingId,
    resolvedActiveRevisionId,
    activeReviewResults,
    markDirty,
    showStatus,
  ]);

  const handleAcceptReview = useCallback(
    (dimensionId: string) => {
      if (!activeDrawingId || !resolvedActiveRevisionId) return;
      const targetDrawingId = activeDrawingId;
      const targetRevisionId = resolvedActiveRevisionId;
      setProject((prev) =>
        prev
          ? {
              ...prev,
              drawings: updateAnnotsetReviewResults(
                prev.drawings,
                targetDrawingId,
                targetRevisionId,
                (cur) => {
                  if (!(dimensionId in cur)) return cur;
                  const next = { ...cur };
                  delete next[dimensionId];
                  return next;
                },
              ),
            }
          : prev,
      );
      markDirty();
    },
    [activeDrawingId, resolvedActiveRevisionId, markDirty],
  );

  const handleFlagReview = useCallback(
    (dimensionId: string) => {
      if (!activeDrawingId || !resolvedActiveRevisionId) return;
      const dim = activeDrawingDimensions.find((d) => d.id === dimensionId);
      if (!dim) return;
      const snapshot = computeDimensionReviewSnapshot(dim);
      const targetDrawingId = activeDrawingId;
      const targetRevisionId = resolvedActiveRevisionId;
      setProject((prev) =>
        prev
          ? {
              ...prev,
              drawings: updateAnnotsetReviewResults(
                prev.drawings,
                targetDrawingId,
                targetRevisionId,
                (cur) => {
                  const existing = cur[dimensionId];
                  if (!existing) return cur;
                  return {
                    ...cur,
                    [dimensionId]: {
                      ...existing,
                      status: "flagged",
                      flaggedSnapshot: snapshot,
                    },
                  };
                },
              ),
            }
          : prev,
      );
      markDirty();
    },
    [activeDrawingId, resolvedActiveRevisionId, activeDrawingDimensions, markDirty],
  );

  const handleDismissFlaggedReview = useCallback(
    async (dimensionId: string) => {
      if (!activeDrawingId || !resolvedActiveRevisionId) return;
      const entry = activeReviewResults[dimensionId];
      if (!entry) return;
      const dim = activeDrawingDimensions.find((d) => d.id === dimensionId);
      if (dim && entry.flaggedSnapshot !== undefined) {
        const currentSnap = computeDimensionReviewSnapshot(dim);
        if (currentSnap === entry.flaggedSnapshot) {
          const ok = await confirmAction(
            `Annotation "${dim.name.trim() || "Untitled"}" has not been modified since it was flagged. Dismiss the warning anyway?`,
            { title: "Dismiss Unmodified Issue", kind: "warning" },
          );
          if (!ok) return;
        }
      }
      handleAcceptReview(dimensionId);
    },
    [
      activeDrawingId,
      resolvedActiveRevisionId,
      activeReviewResults,
      activeDrawingDimensions,
      handleAcceptReview,
    ],
  );

  const handleReorderDimensions = useCallback(
    (sourceId: string, targetSectionSlot: number) => {
      if (!activeDrawingId) return;
      let changed = false;
      setProject((prev) => {
        if (!prev) return prev;
        const active = prev.dimensions.filter(
          (d) =>
            (d.drawingId ?? d.marker?.drawingId ?? null) === activeDrawingId &&
            (!resolvedActiveRevisionId ||
              (d.annotsetId ?? resolvedActiveRevisionId) ===
                resolvedActiveRevisionId),
        );
        const reordered = reorderWithinSection(
          active,
          sourceId,
          targetSectionSlot,
        );
        const sameOrder =
          reordered.length === active.length &&
          reordered.every((d, i) => d.id === active[i].id);
        if (sameOrder) return prev;
        changed = true;
        return {
          ...prev,
          dimensions: replaceDrawingDimensionsOrder(
            prev.dimensions,
            activeDrawingId,
            reordered,
            resolvedActiveRevisionId,
          ),
        };
      });
      if (changed) {
        markDirty();
      }
    },
    [activeDrawingId, resolvedActiveRevisionId, markDirty],
  );

  const handleAddDimension = useCallback(
    (insertSlot?: number, explicitPage?: number | null) => {
      if (!project || !activeDrawingId || isActiveRevisionLocked) return;

      // Resolve insertion slot & locked owning page
      let resolvedSlot = insertSlot;
      let owningPage: number | null =
        explicitPage !== undefined ? explicitPage : null;

      if (resolvedSlot === undefined) {
        const anchorId =
          selectedDimensionId ?? lastSelectedDimensionIdRef.current;
        if (anchorId) {
          const selIdx = activeDrawingDimensions.findIndex(
            (d) => d.id === anchorId,
          );
          if (selIdx !== -1) {
            resolvedSlot = selIdx + 1;
            if (explicitPage === undefined) {
              owningPage =
                getAnnotationPage(activeDrawingDimensions[selIdx]) ??
                currentPage;
            }
          }
        }
        if (resolvedSlot === undefined) {
          const targetP = owningPage ?? currentPage;
          const lastOnPageIdx = activeDrawingDimensions.reduce(
            (acc, d, idx) => (getAnnotationPage(d) === targetP ? idx : acc),
            -1,
          );
          resolvedSlot =
            lastOnPageIdx !== -1
              ? lastOnPageIdx + 1
              : activeDrawingDimensions.length;
        }
      }

      if (owningPage === null && explicitPage === undefined) {
        owningPage = currentPage;
      }

      const nextDim = {
        ...createDimension(activeDrawingDimensions, activeDrawingId, owningPage),
        annotsetId: resolvedActiveRevisionId,
      };
      editingOriginRef.current = { id: nextDim.id, isNew: true, snapshot: null };

      setProject({
        ...project,
        dimensions: insertDimensionAtSlot(
          project.dimensions,
          activeDrawingId,
          nextDim,
          resolvedSlot,
          resolvedActiveRevisionId,
        ),
      });
      setSelectedDimensionId(nextDim.id);
      setSelectedDimensionIds([nextDim.id]);
      setEditingDimensionId(nextDim.id);
      setPlacingDimensionId(nextDim.id);
      setFocusNameKey((k) => k + 1);
      setScrollSidebarRequest({ id: nextDim.id, key: Date.now() });
      if (owningPage !== null && owningPage !== currentPage) {
        setCurrentPage(owningPage);
        setScrollToPageRequest({ page: owningPage, key: Date.now() });
      }
      markDirty();
    },
    [
      project,
      activeDrawingId,
      activeDrawingDimensions,
      isActiveRevisionLocked,
      selectedDimensionId,
      currentPage,
      markDirty,
    ],
  );

  const handleCreatePointGroup = useCallback(
    (pointIds: string[]) => {
      if (!project || !activeDrawingId || pointIds.length < 2) return;
      const idSet = new Set(pointIds);
      const selectedPoints = activeDrawingDimensions.filter(
        (d) => idSet.has(d.id) && getAnnotationKind(d) === "point",
      );
      if (selectedPoints.length < 2) return;
      const page = getAnnotationPage(selectedPoints[0]);
      if (
        page === null ||
        selectedPoints.some((p) => getAnnotationPage(p) !== page)
      ) {
        return;
      }

      const nextGroup = {
        ...createPointGroup(selectedPoints, activeDrawingId, page),
        annotsetId: resolvedActiveRevisionId,
      };
      setProject((prev) => {
        if (!prev) return prev;
        const cleaned = (prev.pointGroups ?? [])
          .map((g) => ({
            ...g,
            pointIds: g.pointIds.filter((pid) => !idSet.has(pid)),
          }))
          .filter((g) => g.pointIds.length > 0);
        return {
          ...prev,
          pointGroups: [...cleaned, nextGroup],
        };
      });
      markDirty();
      showStatus("info", `Created point group "${nextGroup.name}"`);
    },
    [project, activeDrawingId, activeDrawingDimensions, markDirty, showStatus],
  );

  const handleRenamePointGroup = useCallback(
    (groupId: string, nextName: string) => {
      setProject((prev) => {
        if (!prev) return prev;
        const trimmed = nextName.trim();
        return {
          ...prev,
          pointGroups: (prev.pointGroups ?? []).map((g) => {
            if (g.id !== groupId) return g;
            if (trimmed) return { ...g, name: trimmed };
            const memberNames = g.pointIds
              .map(
                (pid) =>
                  prev.dimensions.find((d) => d.id === pid)?.name ?? "",
              )
              .filter(Boolean);
            return {
              ...g,
              name: formatPointGroupDefaultName(memberNames),
            };
          }),
        };
      });
      markDirty();
    },
    [markDirty],
  );

  const handleTogglePointGroupCollapsed = useCallback(
    (groupId: string) => {
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          pointGroups: (prev.pointGroups ?? []).map((g) =>
            g.id === groupId ? { ...g, collapsed: !g.collapsed } : g,
          ),
        };
      });
      markDirty();
    },
    [markDirty],
  );

  const handleSetAllPointGroupsCollapsed = useCallback(
    (collapsed: boolean) => {
      if (!activeDrawingId) return;
      let changed = false;
      setProject((prev) => {
        if (!prev) return prev;
        const groups = prev.pointGroups ?? [];
        const nextGroups = groups.map((g) => {
          if (g.drawingId !== activeDrawingId) return g;
          if (Boolean(g.collapsed) === collapsed) return g;
          changed = true;
          return { ...g, collapsed };
        });
        return changed ? { ...prev, pointGroups: nextGroups } : prev;
      });
      if (changed) {
        markDirty();
      }
    },
    [activeDrawingId, markDirty],
  );

  const handleDeletePointGroup = useCallback(
    async (groupId: string) => {
      const grp = (project?.pointGroups ?? []).find((g) => g.id === groupId);
      const label = grp?.name.trim()
        ? `point group "${grp.name.trim()}"`
        : "this point group";
      const ok = await confirmAction(
        `Ungroup ${label}? All member points will be kept.`,
        {
          title: "Ungroup Points",
          kind: "warning",
        },
      );
      if (!ok) return;

      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          pointGroups: (prev.pointGroups ?? []).filter((g) => g.id !== groupId),
        };
      });
      setPointEntrySession((prev) =>
        prev && prev.groupId === groupId ? { ...prev, groupId: null } : prev,
      );
      markDirty();
      showStatus("info", "Ungrouped points");
    },
    [project, remoteSession, markDirty, showStatus],
  );

  const handleAddPointsToGroup = useCallback(
    (groupId: string, pointIds: string[]) => {
      if (pointIds.length === 0) return;
      setProject((prev) => {
        if (!prev) return prev;
        const byId = new Map(prev.dimensions.map((d) => [d.id, d]));
        return {
          ...prev,
          pointGroups: addPointsToGroup(
            prev.pointGroups ?? [],
            groupId,
            pointIds,
            byId,
          ),
        };
      });
      markDirty();
      showStatus(
        "info",
        `Added ${pointIds.length} point${pointIds.length > 1 ? "s" : ""} to group`,
      );
    },
    [markDirty, showStatus],
  );

  const handleRemovePointsFromGroups = useCallback(
    (pointIds: string[]) => {
      if (pointIds.length === 0) return;
      setProject((prev) => {
        if (!prev) return prev;
        const byId = new Map(prev.dimensions.map((d) => [d.id, d]));
        return {
          ...prev,
          pointGroups: removePointsFromGroups(
            prev.pointGroups ?? [],
            pointIds,
            byId,
          ),
        };
      });
      markDirty();
      showStatus(
        "info",
        `Removed ${pointIds.length} point${pointIds.length > 1 ? "s" : ""} from group`,
      );
    },
    [markDirty, showStatus],
  );

  const handleTogglePointEntry = useCallback(() => {
    if (!project || !activeDrawingId) return;
    if (pointEntrySession) {
      setPointEntrySession(null);
      return;
    }
    if (editingDimensionId) {
      handleCancelEditing();
    }
    setPlacingDimensionId(null);
    setPointCaptureState(null);
    setDrawingSidebarView("dimensions");
    const existingPagePointNames = activeDrawingDimensions
      .filter((d) => getAnnotationKind(d) === "point")
      .map((d) => d.name);
    setPointEntrySession({
      page: currentPage,
      groupId: null,
      pickMode: "x_zero",
      nextId: resolveUniquePointIdOnPage("P1", existingPagePointNames),
      calibration: createEmptyCalibration(),
      placedCount: 0,
    });
  }, [
    project,
    activeDrawingId,
    activeDrawingDimensions,
    pointEntrySession,
    editingDimensionId,
    handleCancelEditing,
    currentPage,
  ]);

  const handleResumePointEntryForGroup = useCallback(
    (groupId: string) => {
      if (!project || !activeDrawingId) return;
      const group = (project.pointGroups ?? []).find((g) => g.id === groupId);
      if (!group) return;
      if (editingDimensionId) {
        handleCancelEditing();
      }
      setPlacingDimensionId(null);
      setPointCaptureState(null);
      const byId = new Map(project.dimensions.map((d) => [d.id, d]));
      const memberNames = group.pointIds
        .map((pid) => byId.get(pid)?.name ?? "")
        .filter(Boolean);
      const existingPagePointNames = activeDrawingDimensions
        .filter((d) => getAnnotationKind(d) === "point")
        .map((d) => d.name);
      const cal = group.calibration
        ? { ...group.calibration }
        : createEmptyCalibration();
      const hasCalibration =
        cal.xZero !== null && cal.yZero !== null && cal.anchorX !== null;
      setPointEntrySession({
        page: group.page,
        groupId: group.id,
        pickMode: hasCalibration ? "place" : "x_zero",
        nextId: resolveUniquePointIdOnPage(
          suggestNextPointIdForGroup(memberNames),
          existingPagePointNames,
        ),
        calibration: cal,
        placedCount: 0,
      });
      if (group.page !== currentPage) {
        setCurrentPage(group.page);
        setScrollToPageRequest({ page: group.page, key: Date.now() });
      }
    },
    [
      project,
      activeDrawingId,
      activeDrawingDimensions,
      editingDimensionId,
      handleCancelEditing,
      currentPage,
    ],
  );

  const handleUpdatePointEntry = useCallback(
    (patch: Partial<PointEntrySession>) => {
      setPointEntrySession((prev) => (prev ? { ...prev, ...patch } : prev));
    },
    [],
  );

  const handleUpdatePointEntryCalibration = useCallback(
    (patch: Partial<PointGroupCalibration>) => {
      setPointEntrySession((prev) => {
        if (!prev) return prev;
        const nextCal = { ...prev.calibration, ...patch };
        if (prev.groupId) {
          const targetGroupId = prev.groupId;
          setProject((proj) =>
            proj
              ? {
                  ...proj,
                  pointGroups: (proj.pointGroups ?? []).map((g) =>
                    g.id === targetGroupId ? { ...g, calibration: nextCal } : g,
                  ),
                }
              : proj,
          );
          markDirty();
        }
        return { ...prev, calibration: nextCal };
      });
    },
    [markDirty],
  );

  const handleCopyPointEntryCalibration = useCallback(() => {
    if (!pointEntrySession) return;
    setCopiedPointCalibration({ ...pointEntrySession.calibration });
    showStatus("info", "Copied coordinate definition");
  }, [pointEntrySession, showStatus]);

  const handlePastePointEntryCalibration = useCallback(() => {
    if (!pointEntrySession || !copiedPointCalibration) return;
    const cal = { ...copiedPointCalibration };
    handleUpdatePointEntryCalibration(cal);
    if (cal.xZero !== null && cal.yZero !== null && cal.anchorX !== null) {
      setPointEntrySession((prev) =>
        prev ? { ...prev, pickMode: "place" } : prev,
      );
    }
    showStatus("info", "Pasted coordinate definition");
  }, [
    pointEntrySession,
    copiedPointCalibration,
    handleUpdatePointEntryCalibration,
    showStatus,
  ]);

  const handleRecalculatePointGroupCoords = useCallback(async () => {
    if (!project || !pointEntrySession || !pointEntrySession.groupId) return;
    const group = (project.pointGroups ?? []).find(
      (g) => g.id === pointEntrySession.groupId,
    );
    if (!group) return;

    const pageAspect = pageAspectRatiosRef.current[group.page - 1];
    const preview = recalculatePointGroupCoordinates(
      project.dimensions,
      group,
      pointEntrySession.calibration,
      pageAspect,
    );
    if (preview.updatedCount === 0) {
      showStatus(
        "error",
        "No marked points in this group can be recalculated with the current calibration",
      );
      return;
    }

    const ok = await confirmAction(
      `Regenerate X/Y coordinates for ${preview.updatedCount} point(s) in "${group.name}" using the current coordinate definition? Existing X/Y values in this group will be overwritten.`,
      { title: "Regenerate Group Coordinates", kind: "warning" },
    );
    if (!ok) return;

    const savedCal = { ...pointEntrySession.calibration };
    setProject((prev) => {
      if (!prev) return prev;
      const liveGroup = (prev.pointGroups ?? []).find((g) => g.id === group.id);
      if (!liveGroup) return prev;
      const res = recalculatePointGroupCoordinates(
        prev.dimensions,
        liveGroup,
        savedCal,
        pageAspect,
      );
      return {
        ...prev,
        dimensions: res.updatedDimensions,
        pointGroups: (prev.pointGroups ?? []).map((g) =>
          g.id === liveGroup.id ? { ...g, calibration: savedCal } : g,
        ),
      };
    });
    markDirty();
    showStatus(
      "info",
      `Regenerated X/Y coordinates for ${preview.updatedCount} point(s) in "${group.name}"`,
    );
  }, [project, pointEntrySession, markDirty, showStatus]);

  const handlePointEntryClick = useCallback(
    (page: number, clickX: number, clickY: number) => {
      if (!pointEntrySession || !project || !activeDrawingId) return;
      if (page !== pointEntrySession.page) return;

      const { pickMode, calibration } = pointEntrySession;

      if (pickMode === "x_zero") {
        const nextCal: PointGroupCalibration = {
          ...calibration,
          xZero: clickX,
        };
        const nextMode =
          nextCal.yZero === null
            ? "y_zero"
            : nextCal.anchorX === null
              ? "anchor"
              : "place";
        handleUpdatePointEntryCalibration({ xZero: clickX });
        setPointEntrySession((prev) =>
          prev ? { ...prev, pickMode: nextMode } : prev,
        );
        return;
      }

      if (pickMode === "y_zero") {
        const nextCal: PointGroupCalibration = {
          ...calibration,
          yZero: clickY,
        };
        const nextMode = nextCal.anchorX === null ? "anchor" : "place";
        handleUpdatePointEntryCalibration({ yZero: clickY });
        setPointEntrySession((prev) =>
          prev ? { ...prev, pickMode: nextMode } : prev,
        );
        return;
      }

      if (pickMode === "anchor") {
        const nextMode =
          calibration.anchorValX.trim() && calibration.anchorValY.trim()
            ? "place"
            : "anchor";
        handleUpdatePointEntryCalibration({
          anchorX: clickX,
          anchorY: clickY,
        });
        setPointEntrySession((prev) =>
          prev ? { ...prev, pickMode: nextMode } : prev,
        );
        return;
      }

      // Place mode: enforce global Point ID uniqueness, then create a new Point with frozen calibrated X/Y
      const desiredName = pointEntrySession.nextId.trim();
      if (!desiredName) {
        showStatus("error", "Point ID is required before placing a point");
        return;
      }
      const existingPagePointNames = activeDrawingDimensions
        .filter((d) => getAnnotationKind(d) === "point")
        .map((d) => d.name);
      if (hasPointIdCollisionOnPage(desiredName, existingPagePointNames)) {
        showStatus(
          "error",
          `Point ID "${desiredName}" already exists`,
        );
        return;
      }

      const pageAspect = pageAspectRatiosRef.current[page - 1];
      const { x, y } = computeCalibratedPointCoords(
        clickX,
        clickY,
        calibration,
        pageAspect,
      );
      const baseDim = createDimension(
        activeDrawingDimensions,
        activeDrawingId,
        page,
      );
      const newPoint: Dimension = {
        ...baseDim,
        annotsetId: resolvedActiveRevisionId,
        kind: "point",
        name: desiredName,
        dimensionType: "",
        nominal: "",
        upperTol: "",
        lowerTol: "",
        notes: "",
        point: {
          ...createDefaultPointSpec(),
          x,
          y,
        },
        marker: {
          drawingId: activeDrawingId,
          page,
          x: clickX,
          y: clickY,
          width: 0,
          height: 0,
        },
      };

      const lastOnPageIdx = activeDrawingDimensions.reduce(
        (acc, d, idx) => (getAnnotationPage(d) === page ? idx : acc),
        -1,
      );
      const insertSlot =
        lastOnPageIdx !== -1
          ? lastOnPageIdx + 1
          : activeDrawingDimensions.length;

      let resolvedGroupId = pointEntrySession.groupId;
      const savedCal = { ...calibration };

      if (!resolvedGroupId) {
        const createdGroup = {
          ...createPointGroup([newPoint], activeDrawingId, page),
          annotsetId: resolvedActiveRevisionId,
          calibration: savedCal,
        };
        resolvedGroupId = createdGroup.id;
        setProject((prev) =>
          prev
            ? {
                ...prev,
                dimensions: insertDimensionAtSlot(
                  prev.dimensions,
                  activeDrawingId,
                  newPoint,
                  insertSlot,
                  resolvedActiveRevisionId,
                ),
                pointGroups: [...(prev.pointGroups ?? []), createdGroup],
              }
            : prev,
        );
      } else {
        const targetGroupId = resolvedGroupId;
        setProject((prev) => {
          if (!prev) return prev;
          const nextDimensions = insertDimensionAtSlot(
            prev.dimensions,
            activeDrawingId,
            newPoint,
            insertSlot,
            resolvedActiveRevisionId,
          );
          const byId = new Map(nextDimensions.map((d) => [d.id, d]));
          const updatedGroups = addPointsToGroup(
            prev.pointGroups ?? [],
            targetGroupId,
            [newPoint.id],
            byId,
          ).map((g) =>
            g.id === targetGroupId ? { ...g, calibration: savedCal } : g,
          );
          return {
            ...prev,
            dimensions: nextDimensions,
            pointGroups: updatedGroups,
          };
        });
      }

      setSelectedDimensionId(newPoint.id);
      setSelectedDimensionIds([newPoint.id]);
      const nextFreeId = resolveUniquePointIdOnPage(
        incrementPointId(desiredName),
        [...existingPagePointNames, desiredName],
      );
      setPointEntrySession((prev) =>
        prev
          ? {
              ...prev,
              groupId: resolvedGroupId,
              nextId: nextFreeId,
              placedCount: prev.placedCount + 1,
            }
          : prev,
      );
      markDirty();
    },
    [
      pointEntrySession,
      project,
      activeDrawingId,
      activeDrawingDimensions,
      handleUpdatePointEntryCalibration,
      markDirty,
      showStatus,
    ],
  );

  const handleDuplicateDimension = useCallback(
    (sourceId: string) => {
      if (!project || !activeDrawingId) return;
      const sourceIdx = activeDrawingDimensions.findIndex(
        (d) => d.id === sourceId,
      );
      const source = sourceIdx !== -1 ? activeDrawingDimensions[sourceIdx] : null;
      if (!source) return;
      if (editingDimensionId) {
        handleCancelEditing();
      }
      const dup = {
        ...duplicateDimension(source, activeDrawingDimensions),
        annotsetId: resolvedActiveRevisionId,
      };
      const insertSlot = sourceIdx + 1;
      editingOriginRef.current = { id: dup.id, isNew: true, snapshot: null };
      setProject((prev) =>
        prev
          ? {
              ...prev,
              dimensions: insertDimensionAtSlot(
                prev.dimensions,
                activeDrawingId,
                dup,
                insertSlot,
                resolvedActiveRevisionId,
              ),
            }
          : prev,
      );
      setSelectedDimensionId(dup.id);
      setSelectedDimensionIds([dup.id]);
      setEditingDimensionId(dup.id);
      setPlacingDimensionId(dup.id);
      setFocusNameKey((k) => k + 1);
      setScrollSidebarRequest({ id: dup.id, key: Date.now() });
      markDirty();
    },
    [
      project,
      activeDrawingId,
      activeDrawingDimensions,
      editingDimensionId,
      handleCancelEditing,
      markDirty,
    ],
  );

  const handleDuplicateDimensions = useCallback(
    (sourceIds: string[]) => {
      if (!project || !activeDrawingId || sourceIds.length === 0) return;
      if (sourceIds.length === 1) {
        handleDuplicateDimension(sourceIds[0]);
        return;
      }
      if (editingDimensionId) {
        handleCancelEditing();
      }
      const idSet = new Set(sourceIds);
      const sources: Dimension[] = [];
      let lastSourceIdx = -1;
      activeDrawingDimensions.forEach((d, idx) => {
        if (idSet.has(d.id)) {
          sources.push(d);
          lastSourceIdx = idx;
        }
      });
      if (sources.length === 0) return;

      const dups = duplicateDimensionsBatch(sources, activeDrawingDimensions).map(
        (d) => ({ ...d, annotsetId: resolvedActiveRevisionId }),
      );
      const insertSlot = lastSourceIdx + 1;
      setProject((prev) =>
        prev
          ? {
              ...prev,
              dimensions: insertDimensionsAtSlot(
                prev.dimensions,
                activeDrawingId,
                dups,
                insertSlot,
                resolvedActiveRevisionId,
              ),
            }
          : prev,
      );
      setSelectedDimensionId(dups[0]?.id ?? null);
      setEditingDimensionId(null);
      setPlacingDimensionId(null);
      if (dups[0]) {
        setScrollSidebarRequest({ id: dups[0].id, key: Date.now() });
      }
      markDirty();
      const namesPreview = dups
        .map((d) => d.name.trim())
        .filter(Boolean)
        .slice(0, 5)
        .join(", ");
      showStatus(
        "info",
        `Duplicated ${dups.length} annotations${namesPreview ? ` (${namesPreview}${dups.length > 5 ? "…" : ""})` : ""}`,
      );
    },
    [
      project,
      activeDrawingId,
      activeDrawingDimensions,
      editingDimensionId,
      handleCancelEditing,
      handleDuplicateDimension,
      markDirty,
      showStatus,
    ],
  );

  const handleStartEditing = useCallback(
    (id: string) => {
      if (isActiveRevisionLocked) return;
      const existing = project?.dimensions.find((d) => d.id === id) ?? null;
      editingOriginRef.current = {
        id,
        isNew: false,
        snapshot: existing
          ? {
              ...existing,
              marker: existing.marker ? { ...existing.marker } : null,
            }
          : null,
      };
      setSelectedDimensionId(id);
      setEditingDimensionId(id);
      setFocusNameKey((k) => k + 1);
    },
    [project, isActiveRevisionLocked],
  );

  const handleFinishEditing = useCallback(() => {
    if (editingDimensionId && project) {
      const currentDim = project.dimensions.find(
        (d) => d.id === editingDimensionId,
      );
      if (currentDim) {
        const idErr = validateDimensionId(
          currentDim.name,
          currentDim.id,
          activeDrawingDimensions,
        );
        if (idErr) return;

        const trimmedName = currentDim.name.trim();
        const trimmedType = (currentDim.dimensionType ?? "").trim();
        if (
          trimmedName !== currentDim.name ||
          trimmedType !== (currentDim.dimensionType ?? "")
        ) {
          setProject((prev) =>
            prev
              ? {
                  ...prev,
                  dimensions: prev.dimensions.map((d) =>
                    d.id === currentDim.id
                      ? { ...d, name: trimmedName, dimensionType: trimmedType }
                      : d,
                  ),
                }
              : prev,
          );
        }
      }
    }
    editingOriginRef.current = null;
    setEditingDimensionId(null);
    setPlacingDimensionId(null);
  }, [editingDimensionId, project, activeDrawingDimensions]);

  // Global keyboard shortcuts: Esc cancels editing/placement, Cmd/Ctrl+S saves, N adds dimension in Dimensions view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (pointEntrySession) {
          e.preventDefault();
          setPointEntrySession(null);
        } else if (pointCaptureState) {
          e.preventDefault();
          setPointCaptureState(null);
        } else if (editingDimensionId) {
          handleCancelEditing();
        } else if (placingDimensionId) {
          setPlacingDimensionId(null);
        } else if (selectedDimensionId || selectedDimensionIds.length > 0) {
          e.preventDefault();
          clearSelection();
        }
      } else if (
        (e.key === " " || e.code === "Space") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.isComposing &&
        pointCaptureState
      ) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag !== "INPUT" &&
          tag !== "TEXTAREA" &&
          tag !== "SELECT" &&
          !target?.isContentEditable
        ) {
          e.preventDefault();
          advancePointCaptureStepRef.current();
        }
      } else if (
        e.key === "Enter" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.isComposing &&
        pointCaptureState
      ) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag !== "INPUT" &&
          tag !== "TEXTAREA" &&
          tag !== "SELECT" &&
          !target?.isContentEditable
        ) {
          e.preventDefault();
          void applyPointCaptureRef.current();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        setPreferencesOpen(true);
      } else if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        !e.altKey &&
        !e.isComposing &&
        e.key.toLowerCase() === "n"
      ) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag !== "INPUT" &&
          tag !== "TEXTAREA" &&
          tag !== "SELECT" &&
          !target?.isContentEditable
        ) {
          e.preventDefault();
          void createNewWindow().catch((err) =>
            showStatus("error", err instanceof Error ? err.message : String(err)),
          );
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        if (project) {
          e.preventDefault();
          handleSave();
        }
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.isComposing &&
        shouldHandleDrawingDimensionShortcut({
          activeModule,
          drawingSidebarView,
          drawingAnnotsetMode,
          activeDrawingId,
          editingDimensionId,
        })
      ) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target?.isContentEditable
        ) {
          return;
        }
        if (e.key.toLowerCase() === "n") {
          e.preventDefault();
          handleAddDimension();
        } else if (e.key === "Enter") {
          const editId = resolveDimensionEnterEditId({
            key: e.key,
            shiftKey: e.shiftKey,
            metaKey: e.metaKey,
            ctrlKey: e.ctrlKey,
            altKey: e.altKey,
            isComposing: e.isComposing,
            targetTagName: target?.tagName,
            isContentEditable: target?.isContentEditable,
            isInsideModalOrMenu: Boolean(
              target?.closest('[role="dialog"], [role="menu"]'),
            ),
            isReadOnly: isActiveRevisionLocked,
            isEditing: editingDimensionId !== null,
            isPlacing: placingDimensionId !== null,
            isPointCapturing: pointCaptureState !== null,
            isPointEntryActive: pointEntrySession !== null,
            isComparing: compareTarget !== null,
            hasOpenModal:
              preferencesOpen ||
              aboutModalMode !== null ||
              pendingLockConflict !== null,
            selectedDimensionId,
            selectedDimensionIds,
            availableDimensionIds: activeDrawingDimensions.map((d) => d.id),
          });
          if (editId) {
            e.preventDefault();
            handleStartEditing(editId);
            setScrollSidebarRequest({
              id: editId,
              key: Date.now(),
              block: "nearest",
            });
          }
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          const nextId = resolveAdjacentDimensionId(
            activeDrawingDimensions,
            selectedDimensionId,
            e.key === "ArrowDown" ? "down" : "up",
          );
          if (!nextId) return;
          e.preventDefault();
          if (nextId === selectedDimensionId) return;
          setSelectedDimensionId(nextId);
          setSelectedDimensionIds([nextId]);
          setScrollSidebarRequest({
            id: nextId,
            key: Date.now(),
            block: "nearest",
          });
          const nextDim = activeDrawingDimensions.find((d) => d.id === nextId);
          if (nextDim?.marker) {
            const byId = new Map(activeDrawingDimensions.map((d) => [d.id, d]));
            const targetPage = nextDim.marker.page;
            const relatedMarkers: MarkerPosition[] = [];
            for (const pid of nextDim.linkedPointIds ?? []) {
              const pt = byId.get(pid);
              if (pt?.marker && pt.marker.page === targetPage) {
                relatedMarkers.push(pt.marker);
              }
            }
            for (const nid of nextDim.linkedNoteIds ?? []) {
              const nt = byId.get(nid);
              if (nt?.marker && nt.marker.page === targetPage) {
                relatedMarkers.push(nt.marker);
              }
            }
            const union = computeHighlightUnionRegion(
              nextDim.marker,
              relatedMarkers,
            );
            suppressPdfToSidebarSyncUntilRef.current = performance.now() + 750;
            setCurrentPage(targetPage);
            setScrollToPageRequest({
              page: targetPage,
              marker: {
                drawingId: nextDim.marker.drawingId,
                page: targetPage,
                x: union.x,
                y: union.y,
                width: union.width,
                height: union.height,
              },
              key: Date.now(),
            });
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeModule,
    drawingSidebarView,
    drawingAnnotsetMode,
    activeDrawingId,
    activeDrawingDimensions,
    selectedDimensionId,
    selectedDimensionIds,
    editingDimensionId,
    placingDimensionId,
    pointCaptureState,
    pointEntrySession,
    isActiveRevisionLocked,
    compareTarget,
    preferencesOpen,
    aboutModalMode,
    pendingLockConflict,
    project,
    clearSelection,
    handleAddDimension,
    handleStartEditing,
    handleCancelEditing,
    handleSave,
    persistProject,
  ]);

  const buildHighlightScrollRequest = useCallback(
    (primaryDim: Dimension, extraIds?: readonly string[]) =>
      buildDimensionHighlightScrollRequest(
        activeDrawingDimensions,
        primaryDim.id,
        extraIds,
      ),
    [activeDrawingDimensions],
  );

  const handleSelectFromSidebar = useCallback(
    (id: string) => {
      setSelectedDimensionId(id);
      setSelectedDimensionIds([id]);
      const dim = activeDrawingDimensions.find((d) => d.id === id);
      if (dim?.marker) {
        const req = buildHighlightScrollRequest(dim);
        if (req) {
          suppressPdfToSidebarSyncUntilRef.current = performance.now() + 750;
          setCurrentPage(req.page);
          setScrollToPageRequest(req);
        }
      }
    },
    [activeDrawingDimensions, buildHighlightScrollRequest],
  );

  const handleSelectMultiFromSidebar = useCallback(
    (ids: string[], primaryId: string) => {
      setSelectedDimensionIds(ids);
      setSelectedDimensionId(primaryId || null);
      if (!primaryId) return;
      const dim = activeDrawingDimensions.find((d) => d.id === primaryId);
      if (dim?.marker) {
        const req = buildHighlightScrollRequest(dim, ids);
        if (req) {
          suppressPdfToSidebarSyncUntilRef.current = performance.now() + 750;
          setCurrentPage(req.page);
          setScrollToPageRequest(req);
        }
      }
    },
    [activeDrawingDimensions, buildHighlightScrollRequest],
  );

  const handleSelectFromDrawing = useCallback(
    (id: string, additive = false) => {
      setDrawingSidebarView("dimensions");
      if (additive) {
        setSelectedDimensionIds((prev) => {
          const base =
            prev.length > 0
              ? prev
              : selectedDimensionId
                ? [selectedDimensionId]
                : [];
          const next = base.includes(id)
            ? base.filter((existingId) => existingId !== id)
            : [...base, id];
          setSelectedDimensionId(
            next.includes(id) ? id : (next[next.length - 1] ?? null),
          );
          return next;
        });
        return;
      }
      setSelectedDimensionId(id);
      setSelectedDimensionIds([id]);
      const dim = activeDrawingDimensions.find((d) => d.id === id);
      if (dim?.marker) {
        setCurrentPage(dim.marker.page);
      }
      setScrollSidebarRequest({ id, key: Date.now() });
    },
    [activeDrawingDimensions, selectedDimensionId],
  );

  const handleJumpToPage = useCallback((page: number) => {
    setCurrentPage(page);
    setScrollToPageRequest({ page, key: Date.now() });
  }, []);

  // Decoupled PDF scroll: only updates the active page indicator (never yanks the annotations list)
  const handlePdfPageChange = useCallback((page: number) => {
    setCurrentPage(page);
  }, []);

  const handleUpdateDimension = useCallback(
    (id: string, patch: Partial<Dimension>) => {
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          dimensions: prev.dimensions.map((d) =>
            d.id === id ? { ...d, ...patch } : d,
          ),
        };
      });
      if (patch.kind !== undefined && id === editingDimensionId) {
        setScrollSidebarRequest({ id, key: Date.now(), block: "start" });
      }
      markDirty();
    },
    [editingDimensionId, markDirty],
  );

  const handleDeleteDimension = useCallback(
    async (id: string) => {
      const dim = project?.dimensions.find((d) => d.id === id);
      const label = dim?.name.trim()
        ? `dimension "${dim.name.trim()}"`
        : "this dimension";
      const ok = await confirmAction(`Delete ${label}?`, {
        title: "Delete Dimension",
        kind: "warning",
      });
      if (!ok) return;

      setProject((prev) => {
        if (!prev) return prev;
        const nextDimensions = prev.dimensions
          .filter((d) => d.id !== id)
          .map((d) => {
            const hasPoint = d.linkedPointIds?.includes(id) ?? false;
            const hasNote = d.linkedNoteIds?.includes(id) ?? false;
            if (!hasPoint && !hasNote) return d;
            return {
              ...d,
              linkedPointIds: hasPoint
                ? d.linkedPointIds!.filter((pid) => pid !== id)
                : d.linkedPointIds,
              linkedNoteIds: hasNote
                ? d.linkedNoteIds!.filter((nid) => nid !== id)
                : d.linkedNoteIds,
            };
          });
        return {
          ...prev,
          dimensions: nextDimensions,
          pointGroups: prunePointGroups(prev.pointGroups ?? [], nextDimensions),
        };
      });
      setSelectedDimensionId((prev) => (prev === id ? null : prev));
      setEditingDimensionId((prev) => (prev === id ? null : prev));
      setPlacingDimensionId((prev) => (prev === id ? null : prev));
      markDirty();
    },
    [project, markDirty],
  );

  const handlePlaceMarker = useCallback(
    (dimensionId: string, marker: MarkerPosition) => {
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          dimensions: prev.dimensions.map((d) =>
            d.id === dimensionId
              ? {
                  ...d,
                  drawingId: marker.drawingId,
                  page: marker.page,
                  marker,
                }
              : d,
          ),
        };
      });
      setPlacingDimensionId(null);
      setSelectedDimensionId(dimensionId);
      markDirty();
    },
    [markDirty],
  );

  const handleMoveMarker = useCallback(
    (
      dimensionId: string,
      x: number,
      y: number,
      width: number,
      height: number,
    ) => {
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          dimensions: prev.dimensions.map((d) =>
            d.id === dimensionId && d.marker
              ? { ...d, marker: { ...d.marker, x, y, width, height } }
              : d,
          ),
        };
      });
      markDirty();
    },
    [markDirty],
  );

  const handleBatchMoveMarkers = useCallback(
    (updates: Array<{ id: string; marker: MarkerPosition }>) => {
      if (updates.length === 0) return;
      const byId = new Map(updates.map((u) => [u.id, u.marker]));
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          dimensions: prev.dimensions.map((d) => {
            const nextMarker = byId.get(d.id);
            return nextMarker ? { ...d, marker: nextMarker } : d;
          }),
        };
      });
      markDirty();
    },
    [markDirty],
  );

  const handleClearMarker = useCallback(
    (dimensionId: string) => {
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          dimensions: prev.dimensions.map((d) =>
            d.id === dimensionId ? { ...d, marker: null } : d,
          ),
        };
      });
      markDirty();
    },
    [markDirty],
  );

  const handleApplyPointCapture = useCallback(async () => {
    if (!pointCaptureState || !project || !pdfBytes || !activeDrawingId) return;
    const dim = project.dimensions.find(
      (d) => d.id === pointCaptureState.dimensionId,
    );
    if (!dim || !dim.marker) {
      setPointCaptureState(null);
      return;
    }
    const entries = Object.entries(pointCaptureState.boxes) as Array<
      [
        PointCaptureField,
        { page: number; x: number; y: number; width: number; height: number },
      ]
    >;
    if (entries.length === 0) {
      setPointCaptureState(null);
      return;
    }
    try {
      const capturedTexts: Partial<Record<PointCaptureField, string[]>> = {};
      await Promise.all(
        entries.map(async ([field, box]) => {
          capturedTexts[field] = await extractTextLinesInMarker(pdfBytes, {
            drawingId: activeDrawingId,
            page: box.page,
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
          });
        }),
      );
      const patch = parsePointFromFieldCaptures(capturedTexts, dim.point);
      setPointCaptureState(null);
      if (!patch) {
        showStatus(
          "info",
          "Could not recognize Point ID or coordinates from selected regions",
        );
        return;
      }
      handleUpdateDimension(dim.id, patch);
      const parts: string[] = [];
      if (patch.name) parts.push(patch.name);
      if (patch.point?.x) parts.push(`X:${patch.point.x}`);
      if (patch.point?.y) parts.push(`Y:${patch.point.y}`);
      if (patch.point?.z) parts.push(`Z:${patch.point.z}`);
      showStatus(
        "info",
        `Auto-filled Point${parts.length > 0 ? ` (${parts.join(" ")})` : ""}`,
      );
    } catch (err) {
      setPointCaptureState(null);
      showStatus("error", err instanceof Error ? err.message : String(err));
    }
  }, [
    pointCaptureState,
    project,
    pdfBytes,
    activeDrawingId,
    handleUpdateDimension,
    showStatus,
  ]);
  applyPointCaptureRef.current = handleApplyPointCapture;

  const handleAdvancePointCaptureStep = useCallback(() => {
    if (!pointCaptureState) return;
    if (pointCaptureState.stepIndex >= POINT_CAPTURE_STEPS.length - 1) {
      void handleApplyPointCapture();
      return;
    }
    setPointCaptureState((prev) =>
      prev ? { ...prev, stepIndex: prev.stepIndex + 1 } : prev,
    );
  }, [pointCaptureState, handleApplyPointCapture]);
  advancePointCaptureStepRef.current = handleAdvancePointCaptureStep;

  const handleAddPointCaptureRegion = useCallback(
    (rect: {
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
    }) => {
      setPointCaptureState((prev) => {
        if (!prev) return prev;
        const field = POINT_CAPTURE_STEPS[prev.stepIndex];
        return {
          ...prev,
          boxes: {
            ...prev.boxes,
            [field]: rect,
          },
        };
      });
    },
    [],
  );

  const handleCancelPointCapture = useCallback(() => {
    setPointCaptureState(null);
  }, []);

  const handleAutoRecognizeDimension = useCallback(
    async (dimensionId: string) => {
      if (!project || !pdfBytes) return;
      const dim = project.dimensions.find((d) => d.id === dimensionId);
      if (!dim || !dim.marker) return;
      const kind = getAnnotationKind(dim);
      if (kind === "point") {
        if (pointCaptureState && pointCaptureState.dimensionId === dimensionId) {
          await handleApplyPointCapture();
          return;
        }
        setPlacingDimensionId(null);
        setPointCaptureState({
          dimensionId,
          page: dim.marker.page,
          stepIndex: 0,
          boxes: {},
        });
        return;
      }

      try {
        const lines = await extractTextLinesInMarker(pdfBytes, dim.marker);
        if (lines.length === 0) {
          showStatus("info", "No selectable text found in the marked area");
          return;
        }
        const patch = parseAnnotationFromRegionText(kind, lines, dim);
        if (!patch || Object.keys(patch).length === 0) {
          showStatus("info", "Could not parse fields from marked area text");
          return;
        }
        handleUpdateDimension(dimensionId, patch);
        showStatus("info", "Auto-filled fields from marked area");
      } catch (err) {
        showStatus("error", err instanceof Error ? err.message : String(err));
      }
    },
    [
      project,
      pdfBytes,
      pointCaptureState,
      handleApplyPointCapture,
      handleUpdateDimension,
      showStatus,
    ],
  );

  const handleReplaceDrawingDimensions = useCallback(
    (
      nextDrawingDimensions: Dimension[],
      nextDrawingPointGroups?: PointGroup[],
    ) => {
      if (!activeDrawingId) return;
      const stampedDims = nextDrawingDimensions.map((d) => ({
        ...d,
        annotsetId:
          d.annotsetId ?? resolvedActiveRevisionId,
      }));
      const stampedGroups = nextDrawingPointGroups?.map((g) => ({
        ...g,
        annotsetId:
          g.annotsetId ?? resolvedActiveRevisionId,
      }));
      setProject((prev) => {
        if (!prev) return prev;
        const nextAll = rebindSamePageLinkedPoints(
          replaceDrawingDimensionsOrder(
            prev.dimensions,
            activeDrawingId,
            stampedDims,
            resolvedActiveRevisionId,
          ),
        );
        const mergedGroups = stampedGroups
          ? [
              ...(prev.pointGroups ?? []).filter(
                (g) =>
                  !(
                    g.drawingId === activeDrawingId &&
                    (!resolvedActiveRevisionId ||
                      (g.annotsetId ?? resolvedActiveRevisionId) ===
                        resolvedActiveRevisionId)
                  ),
              ),
              ...stampedGroups,
            ]
          : (prev.pointGroups ?? []);
        return {
          ...prev,
          dimensions: nextAll,
          pointGroups: prunePointGroups(mergedGroups, nextAll),
        };
      });
      markDirty();
    },
    [activeDrawingId, resolvedActiveRevisionId, markDirty],
  );

  const handleInsertAnnotationRows = useCallback(
    (
      kind: AnnotationKind,
      anchorId: string,
      position: "above" | "below",
      count: number,
    ) => {
      if (!project || !activeDrawingId || count < 1) return;
      const anchorIdx = activeDrawingDimensions.findIndex(
        (d) => d.id === anchorId,
      );
      if (anchorIdx === -1) return;
      const insertSlot = position === "above" ? anchorIdx : anchorIdx + 1;

      const working = [...activeDrawingDimensions];
      const created: Dimension[] = [];
      for (let i = 0; i < count; i++) {
        const base = createDimension(working, activeDrawingId, null);
        let nextDim: Dimension = {
          ...base,
          annotsetId: resolvedActiveRevisionId,
          kind,
          name: "",
          page: null,
          quantity: 0,
          unit: "",
        };
        if (kind === "gdt") {
          nextDim = { ...nextDim, gdt: createDefaultGdtSpec() };
        } else if (kind === "point") {
          nextDim = {
            ...nextDim,
            point: createDefaultPointSpec(),
          };
        }
        working.push(nextDim);
        created.push(nextDim);
      }

      setProject((prev) =>
        prev
          ? {
              ...prev,
              dimensions: insertDimensionsAtSlot(
                prev.dimensions,
                activeDrawingId,
                created,
                insertSlot,
                resolvedActiveRevisionId,
              ),
            }
          : prev,
      );
      markDirty();
    },
    [
      project,
      activeDrawingId,
      resolvedActiveRevisionId,
      activeDrawingDimensions,
      currentPage,
      markDirty,
    ],
  );

  const handleAddAnnotationRow = useCallback(
    (kind: AnnotationKind) => {
      if (!project || !activeDrawingId) return;
      const base = createDimension(
        activeDrawingDimensions,
        activeDrawingId,
        null,
      );
      let nextDim: Dimension = {
        ...base,
        annotsetId: resolvedActiveRevisionId,
        kind,
        name: "",
        page: null,
        quantity: 0,
        unit: "",
      };
      if (kind === "gdt") {
        nextDim = { ...nextDim, gdt: createDefaultGdtSpec() };
      } else if (kind === "point") {
        nextDim = {
          ...nextDim,
          point: createDefaultPointSpec(),
        };
      }
      setProject((prev) =>
        prev
          ? {
              ...prev,
              dimensions: [...prev.dimensions, nextDim],
            }
          : prev,
      );
      markDirty();
    },
    [project, activeDrawingId, activeDrawingDimensions, markDirty],
  );

  const handleDeleteDimensionsBatch = useCallback(
    async (ids: string[]) => {
      if (!project || ids.length === 0) return;
      const ok = await confirmAction(
        ids.length === 1
          ? t("app.confirmDeleteAnnotationSingle")
          : t("app.confirmDeleteAnnotationsMultiple", { count: ids.length }),
        { title: t("app.deleteAnnotationsTitle"), kind: "warning" },
      );
      if (!ok) return;
      const removeSet = new Set(ids);
      setProject((prev) => {
        if (!prev) return prev;
        const remaining = prev.dimensions
          .filter((d) => !removeSet.has(d.id))
          .map((d) => {
            const nextLinkedPoints = d.linkedPointIds?.filter(
              (pid) => !removeSet.has(pid),
            );
            const nextLinkedNotes = d.linkedNoteIds?.filter(
              (nid) => !removeSet.has(nid),
            );
            const pointsChanged =
              (d.linkedPointIds?.length ?? 0) !== (nextLinkedPoints?.length ?? 0);
            const notesChanged =
              (d.linkedNoteIds?.length ?? 0) !== (nextLinkedNotes?.length ?? 0);
            if (!pointsChanged && !notesChanged) return d;
            return {
              ...d,
              linkedPointIds: nextLinkedPoints,
              linkedNoteIds: nextLinkedNotes,
            };
          });
        return {
          ...prev,
          dimensions: remaining,
          pointGroups: prunePointGroups(prev.pointGroups ?? [], remaining),
        };
      });
      if (selectedDimensionId && removeSet.has(selectedDimensionId)) {
        setSelectedDimensionId(null);
      }
      setSelectedDimensionIds((prev) => prev.filter((id) => !removeSet.has(id)));
      markDirty();
    },
    [project, selectedDimensionId, markDirty],
  );

  // Delete / Backspace removes the currently selected annotation(s) in Drawing mode (with confirmation)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        activeModule !== "drawing" ||
        drawingSidebarView !== "dimensions" ||
        activeDrawingId === null ||
        editingDimensionId ||
        placingDimensionId ||
        pointCaptureState ||
        pointEntrySession
      ) {
        return;
      }
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      const idsToDelete =
        selectedDimensionIds.length > 0
          ? selectedDimensionIds
          : selectedDimensionId
            ? [selectedDimensionId]
            : [];
      if (idsToDelete.length === 0) return;
      e.preventDefault();
      if (idsToDelete.length === 1) {
        void handleDeleteDimension(idsToDelete[0]);
      } else {
        void handleDeleteDimensionsBatch(idsToDelete);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeModule,
    drawingSidebarView,
    drawingAnnotsetMode,
    activeDrawingId,
    editingDimensionId,
    placingDimensionId,
    pointCaptureState,
    pointEntrySession,
    selectedDimensionId,
    selectedDimensionIds,
    handleDeleteDimension,
    handleDeleteDimensionsBatch,
  ]);

  const handleSwitchDrawingInAnnotations = useCallback(
    async (drawingId: string) => {
      if (!project) return;
      const ownerPart = project.parts.find((p) =>
        p.drawingIds.includes(drawingId),
      );
      if (ownerPart) {
        setActivePartId(ownerPart.id);
        setSelectedPartId(ownerPart.id);
      }
      try {
        if (drawingId !== activeDrawingId || !pdfBytes) {
          const seq = ++drawingLoadSeqRef.current;
          const bytes = await getDrawingBytes(drawingId);
          if (drawingLoadSeqRef.current !== seq) return;
          setActiveDrawingId(drawingId);
          setPdfBytes(bytes);
          setCurrentPage(1);
          setSelectedDimensionId(null);
          setPlacingDimensionId(null);
        }
      } catch (err) {
        showStatus("error", err instanceof Error ? err.message : String(err));
      }
    },
    [project, activeDrawingId, pdfBytes, showStatus],
  );

  // Keep remoteProjectRef in sync & lazily load active drawing PDF when entering Drawing
  remoteProjectRef.current = project;
  useEffect(() => {
    if (!project || !activeDrawingId || pdfBytes) return;
    if (activeModule !== "drawing") return;
    const seq = ++drawingLoadSeqRef.current;
    void getDrawingBytes(activeDrawingId)
      .then((bytes) => {
        if (drawingLoadSeqRef.current === seq) {
          setPdfBytes(bytes);
        }
      })
      .catch(() => {
        // Drawing may be empty or missing
      });
  }, [project, activeDrawingId, activeModule, pdfBytes]);

  const jumpToModuleTarget = useCallback(
    async (params: {
      targetModule: TabbedModule;
      jumpTarget: TabJumpTarget;
      applyLocal: () => void | Promise<void>;
      buildSyncState: () => Partial<Omit<ModuleSyncStatePayload, "revision">>;
    }) => {
      if (detachedContext) {
        if (detachedContext.module === params.targetModule) {
          await params.applyLocal();
          return;
        }
        void relayWindowMessage(
          detachedContext.hostWindowLabel,
          MODULE_SYNC_PATCH_EVENT,
          {
            kind: "navigate",
            sourceWindow: getCurrentWindow().label,
            sourceModule: detachedContext.module,
            targetModule: params.targetModule,
            focusHost: true,
            state: params.buildSyncState(),
          } satisfies ModuleSyncPatchPayload,
        );
        return;
      }

      const matchedTab = findMatchingTabForJump(
        tabsByModuleRef.current[params.targetModule],
        params.jumpTarget,
        activeTabIdByModuleRef.current[params.targetModule],
      );
      if (matchedTab?.detachedWindowLabel) {
        void focusWindowByLabel(matchedTab.detachedWindowLabel);
        void relayWindowMessage(
          matchedTab.detachedWindowLabel,
          MODULE_SYNC_STATE_EVENT,
          {
            ...buildSyncSnapshotRef.current(),
            ...params.buildSyncState(),
            targetTabId: matchedTab.id,
          },
        );
        return;
      }
      if (matchedTab && !matchedTab.detachedWindowLabel) {
        setActiveTabIdByModule((prev) => ({
          ...prev,
          [params.targetModule]: matchedTab.id,
        }));
      }
      await params.applyLocal();
      setActiveModule(params.targetModule);
    },
    [detachedContext, setActiveModule],
  );

  const handleLocateAnnotationOnDrawing = useCallback(
    (dimensionId: string) => {
      const sidebarReq = {
        id: dimensionId,
        key: Date.now(),
        block: "center" as ScrollLogicalPosition,
      };
      const req = buildDimensionHighlightScrollRequest(
        activeDrawingDimensions,
        dimensionId,
      );
      void jumpToModuleTarget({
        targetModule: "drawing",
        jumpTarget: {
          drawingId: activeDrawingId,
          annotsetId: resolvedActiveRevisionId,
        },
        applyLocal: () => {
          setAnnotationsOverlayOpen(false);
          setCompareTarget(null);
          setCompareBasePdfBytes(null);
          setDrawingAnnotsetMode("annotation");
          setDrawingSidebarView("dimensions");
          handleSelectFromSidebar(dimensionId);
          setScrollSidebarRequest(sidebarReq);
        },
        buildSyncState: () => ({
          activeDrawingId,
          activeAnnotsetId: resolvedActiveRevisionId,
          drawingAnnotsetMode: "annotation",
          drawingSidebarView: "dimensions",
          selectedDimensionId: dimensionId,
          selectedDimensionIds: [dimensionId],
          ...(req ? { currentPage: req.page, scrollToPageRequest: req } : {}),
          scrollSidebarRequest: sidebarReq,
        }),
      });
    },
    [
      activeDrawingDimensions,
      activeDrawingId,
      resolvedActiveRevisionId,
      handleSelectFromSidebar,
      jumpToModuleTarget,
    ],
  );

  const projectForWorkspace = useMemo<ProjectData | null>(() => {
    if (!project) return null;
    return { ...project };
  }, [
    project?.projectId,
    project?.name,
    project?.parts,
    project?.drawings,
    project?.dimensions,
  ]);

  const displayedProjectName = useMemo(() => {
    if (!project) return null;
    const rawName = project.name.trim();
    const fileStem = projectFilePath
      ?.split(/[/\\]/)
      .pop()
      ?.replace(/\.qone$/i, "")
      .trim();
    if (fileStem) {
      const drawingStems = new Set(
        project.drawings.map((d) =>
          d.filename.replace(/\.pdf$/i, "").trim().toLowerCase(),
        ),
      );
      if (
        !rawName ||
        rawName === "Untitled Project" ||
        drawingStems.has(rawName.toLowerCase())
      ) {
        return fileStem;
      }
    }
    return rawName || "Untitled Project";
  }, [project?.name, project?.drawings, projectFilePath]);

  // Stable callbacks and derived props so hidden heavy modules skip re-renders
  const noopVoid = useCallback(() => {}, []);
  const handleGoToProject = useCallback(() => setActiveModule("project"), []);
  const handleActivatePartCb = useCallback(
    (id: string) => {
      void handleActivatePart(id);
    },
    [handleActivatePart],
  );
  const handleActivatePartInNewWindow = useCallback(
    async (partId: string) => {
      if (!project) return;
      const part = project.parts.find((p) => p.id === partId);
      if (!part) return;
      try {
        const label = await openPartWindow({
          partId,
          projectName: windowTitleLabel,
          partName: part.name.trim() || t("app.untitledPart"),
        });
        if (label) {
          setOpenPartWindows((prev) => ({ ...prev, [partId]: label }));
        }
      } catch (err) {
        showStatus(
          "error",
          err instanceof Error ? err.message : String(err),
        );
      }
    },
    [project, showStatus, t],
  );
  const handleDeletePartCb = useCallback(
    (id: string) => {
      void handleDeletePart(id);
    },
    [handleDeletePart],
  );
  const handleAttachPdfCb = useCallback(
    (id: string) => {
      void handleAttachPdf(id);
    },
    [handleAttachPdf],
  );
  const handleDetachPdfCb = useCallback(
    (partId: string, drwId: string) => {
      void handleDetachPdf(partId, drwId);
    },
    [handleDetachPdf],
  );
  const handleOpenDrawingCb = useCallback(
    (drwId: string) => {
      void handleOpenDrawing(drwId);
    },
    [handleOpenDrawing],
  );
  const handleSwitchDrawingInAnnotationsCb = useCallback(
    (drwId: string) => {
      void handleSwitchDrawingInAnnotations(drwId);
    },
    [handleSwitchDrawingInAnnotations],
  );
  const handleDeleteDimensionsBatchCb = useCallback(
    (ids: string[]) => {
      void handleDeleteDimensionsBatch(ids);
    },
    [handleDeleteDimensionsBatch],
  );
  const handleDuplicateActiveRevisionToEdit = useMemo(() => {
    if (!activeDrawingId || !resolvedActiveRevisionId) return undefined;
    return () => {
      const nextRevId = handleDuplicateAnnotationRevision(
        activeDrawingId,
        resolvedActiveRevisionId,
      );
      if (nextRevId) {
        setActiveAnnotsetId(nextRevId);
        setSelectedDimensionId(null);
        setPlacingDimensionId(null);
      }
    };
  }, [
    activeDrawingId,
    resolvedActiveRevisionId,
    handleDuplicateAnnotationRevision,
  ]);
  const handleDeleteMeasurementDatasetCb = useCallback(
    (id: string) => {
      void handleDeleteMeasurementDataset(id);
    },
    [handleDeleteMeasurementDataset],
  );
  const handleMeasurementGoToDrawing = useCallback(
    (drwId?: string, revId?: string) => {
      const targetDrwId = drwId ?? activeDrawingId;
      const targetRevId = revId ?? resolvedActiveRevisionId;
      void jumpToModuleTarget({
        targetModule: "drawing",
        jumpTarget: { drawingId: targetDrwId, annotsetId: targetRevId },
        applyLocal: async () => {
          if (drwId) {
            await handleOpenDrawing(drwId, revId);
          }
        },
        buildSyncState: () => ({
          activeDrawingId: targetDrwId,
          activeAnnotsetId: targetRevId,
        }),
      });
    },
    [activeDrawingId, resolvedActiveRevisionId, handleOpenDrawing, jumpToModuleTarget],
  );
  const handleMeasurementLocateInDrawing = useCallback(
    async (drawingId: string, revisionId: string, dimensionId: string) => {
      const targetDimensions = (project?.dimensions ?? []).filter((d) => {
        if ((d.drawingId ?? d.marker?.drawingId ?? null) !== drawingId) {
          return false;
        }
        if (!revisionId) return true;
        return (d.annotsetId ?? revisionId) === revisionId;
      });
      const req = buildDimensionHighlightScrollRequest(
        targetDimensions,
        dimensionId,
      );
      const sidebarReq = {
        id: dimensionId,
        key: Date.now(),
        block: "center" as ScrollLogicalPosition,
      };
      await jumpToModuleTarget({
        targetModule: "drawing",
        jumpTarget: { drawingId, annotsetId: revisionId },
        applyLocal: async () => {
          if (
            drawingId !== activeDrawingId ||
            revisionId !== resolvedActiveRevisionId ||
            !pdfBytes
          ) {
            await handleOpenDrawing(drawingId, revisionId);
          }
          setCompareTarget(null);
          setCompareBasePdfBytes(null);
          setDrawingAnnotsetMode("annotation");
          setDrawingSidebarView("dimensions");
          setSelectedDimensionId(dimensionId);
          setSelectedDimensionIds([dimensionId]);
          if (req) {
            suppressPdfToSidebarSyncUntilRef.current = performance.now() + 750;
            setCurrentPage(req.page);
            setScrollToPageRequest(req);
          }
          setScrollSidebarRequest(sidebarReq);
        },
        buildSyncState: () => ({
          activeDrawingId: drawingId,
          activeAnnotsetId: revisionId,
          drawingAnnotsetMode: "annotation",
          drawingSidebarView: "dimensions",
          selectedDimensionId: dimensionId,
          selectedDimensionIds: [dimensionId],
          ...(req ? { currentPage: req.page, scrollToPageRequest: req } : {}),
          scrollSidebarRequest: sidebarReq,
        }),
      });
    },
    [
      project?.dimensions,
      activeDrawingId,
      resolvedActiveRevisionId,
      pdfBytes,
      handleOpenDrawing,
      jumpToModuleTarget,
    ],
  );
  const locateDimensionInDrawingTab = useCallback(
    async (drawingId: string, annotsetId: string, dimensionId: string) => {
      const existing = findMatchingTabForJump(
        tabsByModuleRef.current.drawing,
        { drawingId, annotsetId },
        activeTabIdByModuleRef.current.drawing,
      );
      if (!existing) {
        const ownerPart = project?.parts.find((p) =>
          p.drawingIds.includes(drawingId),
        );
        const newTab = createWorkspaceTab("drawing", {
          partId: ownerPart?.id ?? activePartId,
          drawingId,
          annotsetId,
          drawingSidebarView: "dimensions",
          drawingAnnotsetMode: "annotation",
        });
        setTabsByModule((prev) => ({
          ...prev,
          drawing: addWorkspaceTab(
            prev.drawing,
            newTab,
            activeTabIdByModuleRef.current.drawing,
          ),
        }));
        setActiveTabIdByModule((prev) => ({
          ...prev,
          drawing: newTab.id,
        }));
      }
      await handleMeasurementLocateInDrawing(drawingId, annotsetId, dimensionId);
    },
    [project?.parts, activePartId, handleMeasurementLocateInDrawing],
  );

  const handleSimulationLocateInDrawing = useCallback(
    async (
      partId: string,
      drawingId: string,
      annotsetId: string,
      dimensionId: string,
    ) => {
      if (!partId || partId === activePartId || isPartWindow) {
        await locateDimensionInDrawingTab(drawingId, annotsetId, dimensionId);
        return;
      }
      const existingLabel = openPartWindowsRef.current[partId];
      if (existingLabel) {
        void focusWindowByLabel(existingLabel);
        void relayWindowMessage(existingLabel, MODULE_SYNC_STATE_EVENT, {
          ...buildSyncSnapshotRef.current(),
          partWindowLocate: { drawingId, annotsetId, dimensionId },
        });
        return;
      }
      const targetPart = project?.parts.find((p) => p.id === partId);
      pendingPartWindowLocateRef.current[partId] = {
        drawingId,
        annotsetId,
        dimensionId,
      };
      try {
        const label = await openPartWindow({
          partId,
          projectName: windowTitleLabel,
          partName: targetPart?.name.trim() || t("app.untitledPart"),
        });
        if (label) {
          setOpenPartWindows((prev) => ({ ...prev, [partId]: label }));
        } else {
          delete pendingPartWindowLocateRef.current[partId];
          await locateDimensionInDrawingTab(drawingId, annotsetId, dimensionId);
        }
      } catch (err) {
        delete pendingPartWindowLocateRef.current[partId];
        showStatus(
          "error",
          err instanceof Error ? err.message : String(err),
        );
      }
    },
    [
      activePartId,
      isPartWindow,
      locateDimensionInDrawingTab,
      project?.parts,
      showStatus,
      t,
    ],
  );

  const handleMeasurementLocateInAnnotations = useCallback(
    async (drawingId: string, revisionId: string, dimensionId: string) => {
      const locateReq = { id: dimensionId, key: Date.now() };
      await jumpToModuleTarget({
        targetModule: "drawing",
        jumpTarget: { drawingId, annotsetId: revisionId },
        applyLocal: async () => {
          if (
            drawingId !== activeDrawingId ||
            revisionId !== resolvedActiveRevisionId
          ) {
            await handleOpenDrawing(drawingId, revisionId);
          }
          setDrawingSidebarView("dimensions");
          openAnnotationsOverlay();
          setAnnotationsLocateRequest(locateReq);
        },
        buildSyncState: () => ({
          activeDrawingId: drawingId,
          activeAnnotsetId: revisionId,
          drawingSidebarView: "dimensions",
          annotationsLocateRequest: locateReq,
        }),
      });
    },
    [activeDrawingId, resolvedActiveRevisionId, handleOpenDrawing, jumpToModuleTarget],
  );
  const handleBackToDrawings = useCallback(() => {
    if (editingDimensionId) {
      handleCancelEditing();
    }
    setGridAddAxis(null);
    setDrawingSidebarView("drawings");
  }, [editingDimensionId, handleCancelEditing]);
  const reviewHeaderFilename = useMemo(() => {
    if (!activeDrawing) return undefined;
    const drwLabel = activeDrawing.version?.trim()
      ? `Version: ${activeDrawing.version.trim()}`
      : activeDrawing.filename;
    if (isViewingDrawingOnly) {
      return drwLabel
        ? `${drwLabel} · ${t("drawings.viewDrawing")}`
        : t("drawings.viewDrawing");
    }
    const revLabel = activeAnnotset?.name?.trim();
    return revLabel ? `${drwLabel} · ${revLabel}` : drwLabel;
  }, [activeDrawing, activeAnnotset, isViewingDrawingOnly, t]);
  const handleDeletePointGroupCb = useCallback(
    (id: string) => {
      void handleDeletePointGroup(id);
    },
    [handleDeletePointGroup],
  );
  const handleDeleteDimensionCb = useCallback(
    (id: string) => {
      void handleDeleteDimension(id);
    },
    [handleDeleteDimension],
  );
  const handleDismissFlaggedReviewCb = useCallback(
    (id: string) => {
      void handleDismissFlaggedReview(id);
    },
    [handleDismissFlaggedReview],
  );
  const handleDrawingSidebarUploadPdf = useCallback(() => {
    if (activePart) {
      void handleAttachPdf(activePart.id, { autoEditVersion: true });
    }
  }, [activePart, handleAttachPdf]);
  const handleDrawingSidebarCreateVersion = useCallback(() => {
    if (activePart) {
      handleCreateEmptyDrawingVersion(activePart.id);
    }
  }, [activePart, handleCreateEmptyDrawingVersion]);
  const handleDrawingSidebarAttachPdfToDrawing = useCallback(
    (drwId: string) => {
      void handleAttachPdfToDrawing(drwId);
    },
    [handleAttachPdfToDrawing],
  );
  const handleDrawingSidebarSelectDrawing = useCallback(
    (drwId: string, revId?: string | null) => {
      void handleOpenDrawing(drwId, revId);
    },
    [handleOpenDrawing],
  );
  const handleDrawingSidebarViewDrawing = useCallback(
    (drwId: string) => {
      void handleOpenDrawing(drwId, null, { viewOnly: true });
    },
    [handleOpenDrawing],
  );
  const handleDrawingSidebarReorderDrawings = useCallback(
    (orderedIds: string[]) => {
      if (activePart) {
        handleReorderDrawings(activePart.id, orderedIds);
      }
    },
    [activePart, handleReorderDrawings],
  );
  const handleDrawingSidebarMarkLatest = useCallback(
    (drwId: string) => {
      if (activePart) {
        handleMarkLatestDrawing(activePart.id, drwId);
      }
    },
    [activePart, handleMarkLatestDrawing],
  );
  const handleDrawingSidebarRemoveDrawing = useCallback(
    (drwId: string) => {
      if (activePart) {
        void handleDetachPdf(activePart.id, drwId);
      }
    },
    [activePart, handleDetachPdf],
  );
  const copiedAnnotsetName = copiedAnnotset?.name ?? null;
  const handleLockRevisionCb = useCallback(
    (drwId: string, revId: string) => {
      void handleLockAnnotationRevision(drwId, revId);
    },
    [handleLockAnnotationRevision],
  );
  const handleDeleteRevisionCb = useCallback(
    (drwId: string, revId: string) => {
      void handleDeleteAnnotationRevision(drwId, revId);
    },
    [handleDeleteAnnotationRevision],
  );
  const handleDrawingSortModeChange = useCallback(
    (mode: DrawingSortMode) => {
      setProjectDrawingSortMode(mode);
      handleUpdateAppSettings({ drawingSortMode: mode });
      markDirty();
    },
    [handleUpdateAppSettings, markDirty],
  );
  const pointCaptureRegions = useMemo(
    () =>
      pointCaptureState
        ? (
            Object.entries(pointCaptureState.boxes) as Array<
              [
                PointCaptureField,
                {
                  page: number;
                  x: number;
                  y: number;
                  width: number;
                  height: number;
                },
              ]
            >
          ).map(([field, box]) => ({
            field,
            label: field.toUpperCase(),
            ...box,
          }))
        : [],
    [pointCaptureState],
  );
  const handleFitToView = useCallback(
    () => setFitRequestKey((k) => k + 1),
    [],
  );
  const handleApplyPointCaptureCb = useCallback(() => {
    void handleApplyPointCapture();
  }, [handleApplyPointCapture]);
  const handleRecalculatePointGroupCoordsCb = useCallback(() => {
    void handleRecalculatePointGroupCoords();
  }, [handleRecalculatePointGroupCoords]);
  const handleClosePointEntry = useCallback(() => setPointEntrySession(null), []);
  const handleClearAutoReviewCb = useCallback(() => {
    void handleClearAutoReview();
  }, [handleClearAutoReview]);
  const handleStartCompareCb = useCallback(
    (dId: string, rId: string) => {
      void handleStartCompare(dId, rId);
    },
    [handleStartCompare],
  );
  const handleCancelPlacing = useCallback(() => setPlacingDimensionId(null), []);
  const handleCancelGridAddAxis = useCallback(() => setGridAddAxis(null), []);
  const handleAutoGridCurrentPage = useCallback(() => {
    const curGrid = activePageGrids.find((g) => g.page === currentPage);
    void handleAutoGridPage(
      currentPage,
      4,
      4,
      curGrid?.rowDirection ?? "top_to_bottom",
      curGrid?.colDirection ?? "left_to_right",
    );
  }, [activePageGrids, currentPage, handleAutoGridPage]);
  const handleAutoGridAllPagesCb = useCallback(() => {
    void handleAutoGridAllPages();
  }, [handleAutoGridAllPages]);

  const moduleDisplayLabel = useCallback(
    (mod: DetachableModule): string => {
      switch (mod) {
        case "project":
          return t("activity.project");
        case "drawing":
          return t("activity.drawing");
        case "simulation":
          return t("activity.simulation");
        case "metrology":
          return t("activity.metrology");
        case "measurement":
          return t("activity.measurement");
      }
    },
    [t],
  );
  const moduleDisplayLabelRef = useRef(moduleDisplayLabel);
  moduleDisplayLabelRef.current = moduleDisplayLabel;
  projectNameForSyncRef.current = windowTitleLabel;

  const buildSyncSnapshot = useCallback((): ModuleSyncStatePayload => {
    syncRevisionRef.current += 1;
    return {
      revision: syncRevisionRef.current,
      project,
      projectFilePath,
      isDirty,
      isProjectEncrypted,
      activePartId,
      selectedPartId,
      activeDrawingId,
      activeAnnotsetId,
      selectedDimensionId,
      selectedDimensionIds,
      currentPage,
      drawingSidebarView,
      drawingAnnotsetMode,
      scrollToPageRequest,
      scrollSidebarRequest,
      annotationsLocateRequest,
      activeMeasurementDatasetId,
      activeMeasurementTab: measurementKindTab,
      activeMetrologyDesignId,
      activeMetrologyTab: activeMetrologySubModule,
      activeMetrologyDimensionId,
    };
  }, [
    project,
    projectFilePath,
    isDirty,
    isProjectEncrypted,
    activePartId,
    selectedPartId,
    activeDrawingId,
    activeAnnotsetId,
    selectedDimensionId,
    selectedDimensionIds,
    currentPage,
    drawingSidebarView,
    drawingAnnotsetMode,
    scrollToPageRequest,
    scrollSidebarRequest,
    annotationsLocateRequest,
    activeMeasurementDatasetId,
    measurementKindTab,
    activeMetrologyDesignId,
    activeMetrologySubModule,
    activeMetrologyDimensionId,
  ]);

  const buildSyncSnapshotRef = useRef(buildSyncSnapshot);
  buildSyncSnapshotRef.current = buildSyncSnapshot;

  const applySyncStateFields = useCallback(
    (patch: Partial<Omit<ModuleSyncStatePayload, "revision">>) => {
      applyingSyncRef.current = true;
      if (patch.project !== undefined) setProject(patch.project);
      if (patch.projectFilePath !== undefined)
        setProjectFilePath(patch.projectFilePath);
      if (patch.isDirty !== undefined) setIsDirty(patch.isDirty);
      if (patch.isProjectEncrypted !== undefined)
        setIsProjectEncrypted(patch.isProjectEncrypted);
      if (patch.activePartId !== undefined) setActivePartId(patch.activePartId);
      if (patch.selectedPartId !== undefined)
        setSelectedPartId(patch.selectedPartId);
      if (patch.activeDrawingId !== undefined)
        setActiveDrawingId(patch.activeDrawingId);
      if (patch.activeAnnotsetId !== undefined)
        setActiveAnnotsetId(patch.activeAnnotsetId);
      if (patch.selectedDimensionId !== undefined)
        setSelectedDimensionId(patch.selectedDimensionId);
      if (patch.selectedDimensionIds !== undefined)
        setSelectedDimensionIds(patch.selectedDimensionIds);
      if (patch.currentPage !== undefined) setCurrentPage(patch.currentPage);
      if (patch.drawingSidebarView !== undefined)
        setDrawingSidebarView(patch.drawingSidebarView);
      if (patch.drawingAnnotsetMode !== undefined)
        setDrawingAnnotsetMode(patch.drawingAnnotsetMode);
      if (
        patch.scrollToPageRequest !== undefined &&
        patch.scrollToPageRequest !== null &&
        patch.scrollToPageRequest.key !== lastAppliedScrollPageKeyRef.current
      ) {
        lastAppliedScrollPageKeyRef.current = patch.scrollToPageRequest.key;
        setScrollToPageRequest(patch.scrollToPageRequest);
      }
      if (
        patch.scrollSidebarRequest !== undefined &&
        patch.scrollSidebarRequest !== null &&
        patch.scrollSidebarRequest.key !== lastAppliedScrollSidebarKeyRef.current
      ) {
        lastAppliedScrollSidebarKeyRef.current = patch.scrollSidebarRequest.key;
        setScrollSidebarRequest(patch.scrollSidebarRequest);
      }
      if (
        patch.annotationsLocateRequest !== undefined &&
        patch.annotationsLocateRequest !== null &&
        patch.annotationsLocateRequest.key !== lastAppliedAnnotLocateKeyRef.current
      ) {
        lastAppliedAnnotLocateKeyRef.current = patch.annotationsLocateRequest.key;
        openAnnotationsOverlay();
        setAnnotationsLocateRequest(patch.annotationsLocateRequest);
      }
      if (patch.activeMeasurementDatasetId !== undefined)
        setActiveMeasurementDatasetId(patch.activeMeasurementDatasetId);
      if (patch.activeMeasurementTab !== undefined)
        setMeasurementKindTab(patch.activeMeasurementTab);
      if (patch.activeMetrologyDesignId !== undefined)
        setActiveMetrologyDesignId(patch.activeMetrologyDesignId);
      if (patch.activeMetrologyTab !== undefined)
        setActiveMetrologySubModule(patch.activeMetrologyTab);
      if (patch.activeMetrologyDimensionId !== undefined)
        setActiveMetrologyDimensionId(patch.activeMetrologyDimensionId);
    },
    [],
  );

  // Host window: handle detached child lifecycle, sync requests, and patches
  useEffect(() => {
    if (isSubWindow) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    const setup = async () => {
      try {
        const win = getCurrentWindow();
        unlisteners.push(
          await win.listen<{
            module?: DetachableModule | "part";
            tabId?: string | null;
          }>(DETACHED_MODULE_CLOSED_EVENT, (event) => {
            const mod = event.payload?.module;
            const closedTabId = event.payload?.tabId ?? null;
            if (!mod) return;
            const hostLabel = win.label;
            if (mod === "part") {
              if (closedTabId) {
                const partLabel = openPartWindowsRef.current[closedTabId];
                if (partLabel) {
                  syncedChildLabelsRef.current.delete(partLabel);
                }
                setOpenPartWindows((prev) => {
                  if (!(closedTabId in prev)) return prev;
                  const next = { ...prev };
                  delete next[closedTabId];
                  return next;
                });
              }
              return;
            }
            if (closedTabId && isTabbedModule(mod)) {
              const found = tabsByModuleRef.current[mod].find(
                (t) => t.id === closedTabId,
              );
              if (found?.detachedWindowLabel) {
                syncedChildLabelsRef.current.delete(found.detachedWindowLabel);
              }
              setTabsByModule((prev) => ({
                ...prev,
                [mod]: prev[mod].map((t) =>
                  t.id === closedTabId ? { ...t, detachedWindowLabel: null } : t,
                ),
              }));
              return;
            }
            syncedChildLabelsRef.current.delete(
              buildDetachedWindowLabel(hostLabel, mod),
            );
            setDetachedModules((prev) => {
              if (!prev.has(mod)) return prev;
              const next = new Set(prev);
              next.delete(mod);
              return next;
            });
          }),
        );

        unlisteners.push(
          await win.listen<{
            childLabel?: string;
            module?: DetachableModule | "part";
            tabId?: string | null;
          }>(MODULE_SYNC_REQUEST_EVENT, (event) => {
            const childLabel = event.payload?.childLabel;
            const reqMod = event.payload?.module;
            const reqTabId = event.payload?.tabId ?? null;
            if (!childLabel) return;
            const snapshot = buildSyncSnapshotRef.current();
            if (reqMod === "part" && reqTabId) {
              syncedChildLabelsRef.current.add(childLabel);
              setOpenPartWindows((prev) =>
                prev[reqTabId] === childLabel
                  ? prev
                  : { ...prev, [reqTabId]: childLabel },
              );
              const pendingLoc =
                pendingPartWindowLocateRef.current[reqTabId] ?? null;
              if (pendingLoc) {
                delete pendingPartWindowLocateRef.current[reqTabId];
              }
              void relayWindowMessage(
                childLabel,
                MODULE_SYNC_STATE_EVENT,
                {
                  ...snapshot,
                  ...(pendingLoc ? { partWindowLocate: pendingLoc } : {}),
                },
              );
              return;
            }
            syncedChildLabelsRef.current.add(childLabel);
            if (reqTabId && reqMod && isTabbedModule(reqMod)) {
              const foundTab =
                tabsByModuleRef.current[reqMod].find((t) => t.id === reqTabId) ??
                null;
              snapshot.targetTabId = reqTabId;
              snapshot.initialTab = foundTab;
            }
            void relayWindowMessage(
              childLabel,
              MODULE_SYNC_STATE_EVENT,
              snapshot,
            );
          }),
        );

        unlisteners.push(
          await win.listen<DetachedTabMetaPayload>(
            MODULE_TAB_META_EVENT,
            (event) => {
              const meta = event.payload;
              if (!meta?.tabId || !isTabbedModule(meta.module)) return;
              const mod = meta.module;
              setTabsByModule((prev) => ({
                ...prev,
                [mod]: prev[mod].map((t) =>
                  t.id === meta.tabId
                    ? { ...meta.tab, detachedWindowLabel: t.detachedWindowLabel }
                    : t,
                ),
              }));
            },
          ),
        );

        unlisteners.push(
          await win.listen<ModuleSyncPatchPayload>(
            MODULE_SYNC_PATCH_EVENT,
            (event) => {
              const patch = event.payload;
              if (!patch) return;
              if (patch.kind === "save") {
                handleSave();
                return;
              }
              if (patch.kind === "navigate") {
                const targetMod = patch.targetModule;
                if (isTabbedModule(targetMod)) {
                  const jumpTarget: TabJumpTarget = {
                    drawingId: patch.state?.activeDrawingId,
                    annotsetId: patch.state?.activeAnnotsetId,
                    metrologyDesignId: patch.state?.activeMetrologyDesignId,
                    measurementDatasetId:
                      patch.state?.activeMeasurementDatasetId,
                  };
                  const matchedTab = findMatchingTabForJump(
                    tabsByModuleRef.current[targetMod],
                    jumpTarget,
                    activeTabIdByModuleRef.current[targetMod],
                  );
                  if (matchedTab?.detachedWindowLabel) {
                    void focusWindowByLabel(matchedTab.detachedWindowLabel);
                    if (patch.state) {
                      void relayWindowMessage(
                        matchedTab.detachedWindowLabel,
                        MODULE_SYNC_STATE_EVENT,
                        {
                          ...buildSyncSnapshotRef.current(),
                          ...patch.state,
                          targetTabId: matchedTab.id,
                        },
                      );
                    }
                    return;
                  }
                  if (matchedTab && !matchedTab.detachedWindowLabel) {
                    setActiveTabIdByModule((prev) => ({
                      ...prev,
                      [targetMod]: matchedTab.id,
                    }));
                    applyTabViewStateRef.current(matchedTab);
                  }
                }
                if (patch.state) {
                  applySyncStateFields(patch.state);
                }
                if (detachedModulesRef.current.has(targetMod)) {
                  void openModuleWindow({
                    module: targetMod,
                    projectName: projectNameForSyncRef.current,
                    moduleLabel: moduleDisplayLabelRef.current(targetMod),
                  });
                } else {
                  setActiveModuleState(targetMod);
                  if (patch.focusHost) {
                    void win.unminimize();
                    void win.show();
                    void win.setFocus();
                  }
                }
                return;
              }
              if (patch.kind === "state") {
                applySyncStateFields(patch.state);
                if (patch.markDirty) {
                  editRevisionRef.current += 1;
                  setIsDirty(true);
                }
              }
            },
          ),
        );
      } catch {
        // Ignore outside Tauri runtime
      }
      if (disposed) {
        unlisteners.forEach((fn) => fn());
      }
    };

    void setup();
    return () => {
      disposed = true;
      unlisteners.forEach((fn) => fn());
    };
  }, [
    isSubWindow,
    applySyncStateFields,
    handleSave,
  ]);

  const detachedTabLabelsKey = useMemo(
    () =>
      Object.values(tabsByModule)
        .flatMap((list) => list.map((t) => t.detachedWindowLabel).filter(Boolean))
        .sort()
        .join("|"),
    [tabsByModule],
  );

  // Host window: broadcast state updates to all open detached module, tab, and part windows
  useEffect(() => {
    if (isSubWindow) return;
    const hasDetachedTabs = detachedTabLabelsKey.length > 0;
    const partLabels = Object.values(openPartWindows);
    if (
      detachedModules.size === 0 &&
      !hasDetachedTabs &&
      partLabels.length === 0
    ) {
      return;
    }
    if (applyingSyncRef.current) {
      applyingSyncRef.current = false;
    }
    const hostLabel = getCurrentWindow().label;
    const metaKey = `${projectFilePath ?? ""}|${isDirty ? "1" : "0"}|${isProjectEncrypted ? "1" : "0"}`;
    const projectOrMetaChanged =
      project !== lastBroadcastProjectRef.current ||
      metaKey !== lastBroadcastMetaRef.current;

    const timer = window.setTimeout(() => {
      const snapshot = buildSyncSnapshotRef.current();
      lastBroadcastProjectRef.current = project;
      lastBroadcastMetaRef.current = metaKey;

      for (const mod of detachedModulesRef.current) {
        const childLabel = buildDetachedWindowLabel(hostLabel, mod);
        syncedChildLabelsRef.current.add(childLabel);
        void relayWindowMessage(childLabel, MODULE_SYNC_STATE_EVENT, snapshot);
      }

      const lightPayload: Partial<ModuleSyncStatePayload> & {
        revision: number;
      } = {
        revision: snapshot.revision,
        project: snapshot.project,
        projectFilePath: snapshot.projectFilePath,
        isDirty: snapshot.isDirty,
        isProjectEncrypted: snapshot.isProjectEncrypted,
      };
      for (const list of Object.values(tabsByModuleRef.current)) {
        for (const tab of list) {
          if (!tab.detachedWindowLabel) continue;
          const isNewChild = !syncedChildLabelsRef.current.has(
            tab.detachedWindowLabel,
          );
          if (isNewChild) {
            syncedChildLabelsRef.current.add(tab.detachedWindowLabel);
            void relayWindowMessage(
              tab.detachedWindowLabel,
              MODULE_SYNC_STATE_EVENT,
              {
                ...snapshot,
                targetTabId: tab.id,
                initialTab: tab,
              },
            );
          } else if (projectOrMetaChanged) {
            void relayWindowMessage(
              tab.detachedWindowLabel,
              MODULE_SYNC_STATE_EVENT,
              lightPayload,
            );
          }
        }
      }
      for (const partLabel of partLabels) {
        const isNewChild = !syncedChildLabelsRef.current.has(partLabel);
        if (isNewChild) {
          syncedChildLabelsRef.current.add(partLabel);
          void relayWindowMessage(partLabel, MODULE_SYNC_STATE_EVENT, snapshot);
        } else if (projectOrMetaChanged) {
          void relayWindowMessage(
            partLabel,
            MODULE_SYNC_STATE_EVENT,
            lightPayload,
          );
        }
      }
    }, 40);
    return () => window.clearTimeout(timer);
  }, [
    isSubWindow,
    detachedModules,
    openPartWindows,
    detachedTabLabelsKey,
    project,
    projectFilePath,
    isDirty,
    isProjectEncrypted,
    activePartId,
    selectedPartId,
    activeDrawingId,
    activeAnnotsetId,
    selectedDimensionId,
    selectedDimensionIds,
    currentPage,
    drawingSidebarView,
    drawingAnnotsetMode,
    scrollToPageRequest,
    scrollSidebarRequest,
    annotationsLocateRequest,
    activeMeasurementDatasetId,
    measurementKindTab,
    activeMetrologyDesignId,
    activeMetrologySubModule,
    activeMetrologyDimensionId,
  ]);

  // Detached window: request initial state and listen for host snapshots
  useEffect(() => {
    if (!detachedContext) return;
    let disposed = false;
    let receivedSnapshot = false;
    let retryTimer: number | null = null;
    let unlisten: (() => void) | null = null;

    const setup = async () => {
      try {
        const win = getCurrentWindow();
        unlisten = await win.listen<ModuleSyncStatePayload>(
          MODULE_SYNC_STATE_EVENT,
          (event) => {
            const payload = event.payload;
            if (!payload) return;
            receivedSnapshot = true;
            if (retryTimer !== null) {
              window.clearInterval(retryTimer);
              retryTimer = null;
            }
            if (payload.project !== undefined) {
              lastSyncedProjectRef.current = payload.project ?? null;
            }
            if (detachedContext.tabId) {
              if (!tabInitializedRef.current) {
                tabInitializedRef.current = true;
                const initTab = payload.initialTab;
                applySyncStateFields({
                  ...payload,
                  ...(initTab
                    ? {
                        activePartId: initTab.partId,
                        activeDrawingId: initTab.drawingId,
                        activeAnnotsetId: initTab.annotsetId,
                        currentPage: initTab.currentPage,
                        selectedDimensionId: initTab.selectedDimensionId,
                        drawingSidebarView: initTab.drawingSidebarView,
                        drawingAnnotsetMode: initTab.drawingAnnotsetMode,
                        activeMetrologyDesignId: initTab.metrologyDesignId,
                        activeMetrologyTab: initTab.metrologySubModule,
                        activeMetrologyDimensionId: initTab.metrologyDimensionId,
                        activeMeasurementDatasetId: initTab.measurementDatasetId,
                        activeMeasurementTab: initTab.measurementKindTab,
                      }
                    : {}),
                });
                if (initTab) {
                  restoreTabViewportRef.current(initTab);
                }
              } else if (payload.targetTabId === detachedContext.tabId) {
                applySyncStateFields(payload);
              } else {
                applySyncStateFields({
                  project: payload.project,
                  projectFilePath: payload.projectFilePath,
                  isDirty: payload.isDirty,
                  isProjectEncrypted: payload.isProjectEncrypted,
                });
              }
              return;
            }
            applySyncStateFields(payload);
          },
        );
        if (disposed) {
          unlisten();
          return;
        }
        const sendSyncRequest = () =>
          relayWindowMessage(
            detachedContext.hostWindowLabel,
            MODULE_SYNC_REQUEST_EVENT,
            {
              childLabel: win.label,
              module: detachedContext.module,
              tabId: detachedContext.tabId,
            },
          );
        await sendSyncRequest();
        let retries = 0;
        retryTimer = window.setInterval(() => {
          if (disposed || receivedSnapshot || retries >= 8) {
            if (retryTimer !== null) {
              window.clearInterval(retryTimer);
              retryTimer = null;
            }
            return;
          }
          retries += 1;
          void sendSyncRequest();
        }, 250);
      } catch {
        // Ignore outside Tauri runtime
      }
    };

    void setup();
    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearInterval(retryTimer);
      if (unlisten) unlisten();
    };
  }, [detachedContext, applySyncStateFields]);

  // Part window: request initial state, initialize part-scoped view, and sync ProjectData with host
  useEffect(() => {
    if (!partWindowContext) return;
    let disposed = false;
    let receivedSnapshot = false;
    let retryTimer: number | null = null;
    let unlisten: (() => void) | null = null;

    const setup = async () => {
      try {
        const win = getCurrentWindow();
        unlisten = await win.listen<ModuleSyncStatePayload>(
          MODULE_SYNC_STATE_EVENT,
          (event) => {
            const payload = event.payload;
            if (!payload) return;
            receivedSnapshot = true;
            if (retryTimer !== null) {
              window.clearInterval(retryTimer);
              retryTimer = null;
            }
            if (!partWindowInitializedRef.current) {
              partWindowInitializedRef.current = true;
              const targetPart =
                payload.project?.parts.find(
                  (p) => p.id === partWindowContext.partId,
                ) ?? null;
              const latestDrwId = targetPart
                ? resolveLatestDrawingId(targetPart)
                : null;
              const latestDrw =
                latestDrwId && payload.project
                  ? (payload.project.drawings.find(
                      (d) => d.id === latestDrwId,
                    ) ?? null)
                  : null;
              const latestRevId = latestDrw
                ? resolveLatestAnnotsetId(latestDrw)
                : null;
              const firstMtdId =
                payload.project?.metrologyDesigns?.find(
                  (d) => d.partId === partWindowContext.partId,
                )?.id ?? null;
              const firstMeasId =
                payload.project?.measurements?.find(
                  (m) => m.partId === partWindowContext.partId,
                )?.id ?? null;

              applySyncStateFields({
                project: payload.project,
                projectFilePath: payload.projectFilePath,
                isDirty: payload.isDirty,
                isProjectEncrypted: payload.isProjectEncrypted,
                activePartId: partWindowContext.partId,
                selectedPartId: partWindowContext.partId,
                activeDrawingId: latestDrwId,
                activeAnnotsetId: latestRevId,
                currentPage: 1,
                drawingSidebarView: latestDrwId ? "dimensions" : "drawings",
                drawingAnnotsetMode: "annotation",
                activeMetrologyDesignId: firstMtdId,
                activeMetrologyTab: "design",
                activeMetrologyDimensionId: null,
                activeMeasurementDatasetId: firstMeasId,
                activeMeasurementTab: "dimensions",
              });
              lastSyncedProjectRef.current = payload.project ?? null;
              resetTabsState({
                partId: partWindowContext.partId,
                drawingId: latestDrwId,
                annotsetId: latestRevId,
                currentPage: 1,
                drawingSidebarView: latestDrwId ? "dimensions" : "drawings",
                drawingAnnotsetMode: "annotation",
                metrologyDesignId: firstMtdId,
                metrologySubModule: "design",
                measurementDatasetId: firstMeasId,
                measurementKindTab: "dimensions",
              });
              if (payload.partWindowLocate) {
                const loc = payload.partWindowLocate;
                window.setTimeout(() => {
                  void locateDimensionInDrawingTab(
                    loc.drawingId,
                    loc.annotsetId,
                    loc.dimensionId,
                  );
                }, 0);
              }
              return;
            }
            lastSyncedProjectRef.current = payload.project ?? null;
            applySyncStateFields({
              project: payload.project,
              projectFilePath: payload.projectFilePath,
              isDirty: payload.isDirty,
              isProjectEncrypted: payload.isProjectEncrypted,
            });
            if (payload.partWindowLocate) {
              const loc = payload.partWindowLocate;
              void locateDimensionInDrawingTab(
                loc.drawingId,
                loc.annotsetId,
                loc.dimensionId,
              );
            }
          },
        );
        if (disposed) {
          unlisten();
          return;
        }
        const sendSyncRequest = () =>
          relayWindowMessage(
            partWindowContext.hostWindowLabel,
            MODULE_SYNC_REQUEST_EVENT,
            {
              childLabel: win.label,
              module: "part",
              tabId: partWindowContext.partId,
            },
          );
        await sendSyncRequest();
        let retries = 0;
        retryTimer = window.setInterval(() => {
          if (disposed || receivedSnapshot || retries >= 8) {
            if (retryTimer !== null) {
              window.clearInterval(retryTimer);
              retryTimer = null;
            }
            return;
          }
          retries += 1;
          void sendSyncRequest();
        }, 250);
      } catch {
        // Ignore outside Tauri runtime
      }
    };

    void setup();
    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearInterval(retryTimer);
      if (unlisten) unlisten();
    };
  }, [partWindowContext, applySyncStateFields, resetTabsState]);

  // Part window: push local project edits back to host
  useEffect(() => {
    if (!partWindowContext) return;
    if (applyingSyncRef.current) {
      applyingSyncRef.current = false;
      return;
    }
    if (!project || project === lastSyncedProjectRef.current) return;
    const shouldMarkDirty = pendingChildDirtyRef.current;
    pendingChildDirtyRef.current = false;
    syncRevisionRef.current += 1;
    const rev = syncRevisionRef.current;
    const timer = window.setTimeout(() => {
      void relayWindowMessage(
        partWindowContext.hostWindowLabel,
        MODULE_SYNC_PATCH_EVENT,
        {
          kind: "state",
          sourceWindow: getCurrentWindow().label,
          sourceModule: "drawing",
          revision: rev,
          markDirty: shouldMarkDirty,
          state: { project },
        } satisfies ModuleSyncPatchPayload,
      );
    }, 40);
    return () => window.clearTimeout(timer);
  }, [partWindowContext, project]);

  // Detached / Part window: load drawing PDF bytes from shared host WindowProjectState when activeDrawingId changes
  useEffect(() => {
    if (!isSubWindow) return;
    if (!activeDrawingId) {
      setPdfBytes(null);
      return;
    }
    let cancelled = false;
    void getDrawingBytes(activeDrawingId)
      .then((bytes) => {
        if (!cancelled) setPdfBytes(bytes);
      })
      .catch(() => {
        if (!cancelled) setPdfBytes(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isSubWindow, activeDrawingId]);

  // Detached window: push local edits & selection changes back to host
  useEffect(() => {
    if (!detachedContext) return;
    if (applyingSyncRef.current) {
      applyingSyncRef.current = false;
      return;
    }
    if (!project) return;
    const shouldMarkDirty = pendingChildDirtyRef.current;
    pendingChildDirtyRef.current = false;
    syncRevisionRef.current += 1;
    const rev = syncRevisionRef.current;
    const timer = window.setTimeout(() => {
      if (detachedContext.tabId) {
        if (project !== lastSyncedProjectRef.current) {
          void relayWindowMessage(
            detachedContext.hostWindowLabel,
            MODULE_SYNC_PATCH_EVENT,
            {
              kind: "state",
              sourceWindow: getCurrentWindow().label,
              sourceModule: detachedContext.module,
              revision: rev,
              markDirty: shouldMarkDirty,
              state: { project },
            } satisfies ModuleSyncPatchPayload,
          );
        }
        if (isTabbedModule(detachedContext.module)) {
          void relayWindowMessage(
            detachedContext.hostWindowLabel,
            MODULE_TAB_META_EVENT,
            {
              tabId: detachedContext.tabId,
              module: detachedContext.module,
              tab: {
                id: detachedContext.tabId,
                module: detachedContext.module,
                partId: activePartId,
                drawingId: activeDrawingId,
                annotsetId: activeAnnotsetId,
                currentPage,
                selectedDimensionId,
                drawingSidebarView,
                drawingAnnotsetMode,
                annotationsOverlayOpen,
                metrologyDesignId: activeMetrologyDesignId,
                metrologySubModule: activeMetrologySubModule,
                metrologyDimensionId: activeMetrologyDimensionId,
                metrologySidebarView,
                measurementDatasetId: activeMeasurementDatasetId,
                measurementKindTab,
              },
            } satisfies DetachedTabMetaPayload,
          );
        }
        return;
      }
      void relayWindowMessage(
        detachedContext.hostWindowLabel,
        MODULE_SYNC_PATCH_EVENT,
        {
          kind: "state",
          sourceWindow: getCurrentWindow().label,
          sourceModule: detachedContext.module,
          revision: rev,
          markDirty: shouldMarkDirty,
          state: {
            project,
            activePartId,
            selectedPartId,
            activeDrawingId,
            activeAnnotsetId,
            selectedDimensionId,
            selectedDimensionIds,
            currentPage,
            drawingSidebarView,
            drawingAnnotsetMode,
            scrollToPageRequest,
            scrollSidebarRequest,
            annotationsLocateRequest,
            activeMeasurementDatasetId,
            activeMeasurementTab: measurementKindTab,
            activeMetrologyDesignId,
            activeMetrologyTab: activeMetrologySubModule,
            activeMetrologyDimensionId,
          },
        } satisfies ModuleSyncPatchPayload,
      );
    }, 40);
    return () => window.clearTimeout(timer);
  }, [
    detachedContext,
    project,
    activePartId,
    selectedPartId,
    activeDrawingId,
    activeAnnotsetId,
    selectedDimensionId,
    selectedDimensionIds,
    currentPage,
    drawingSidebarView,
    drawingAnnotsetMode,
    scrollToPageRequest,
    scrollSidebarRequest,
    annotationsLocateRequest,
    activeMeasurementDatasetId,
    measurementKindTab,
    activeMetrologyDesignId,
    activeMetrologySubModule,
    activeMetrologyDimensionId,
  ]);

  // Host window: keep the active docked tab synchronized with current view state
  useEffect(() => {
    if (isDetachedWindow || !project || !isTabbedModule(activeModule)) return;
    if (detachedModules.has(activeModule)) return;
    const currentTabId = activeTabIdByModule[activeModule];
    setTabsByModule((prev) => {
      const list = prev[activeModule];
      const target = list.find(
        (t) => t.id === currentTabId && !t.detachedWindowLabel,
      );
      if (!target) return prev;
      if (
        target.partId === activePartId &&
        target.drawingId === activeDrawingId &&
        target.annotsetId === activeAnnotsetId &&
        target.currentPage === currentPage &&
        target.selectedDimensionId === selectedDimensionId &&
        target.drawingSidebarView === drawingSidebarView &&
        target.drawingAnnotsetMode === drawingAnnotsetMode &&
        Boolean(target.annotationsOverlayOpen) === annotationsOverlayOpen &&
        target.metrologyDesignId === activeMetrologyDesignId &&
        target.metrologySubModule === activeMetrologySubModule &&
        target.metrologyDimensionId === activeMetrologyDimensionId &&
        target.metrologySidebarView === metrologySidebarView &&
        target.measurementDatasetId === activeMeasurementDatasetId &&
        target.measurementKindTab === measurementKindTab
      ) {
        return prev;
      }
      return {
        ...prev,
        [activeModule]: list.map((t) =>
          t.id === target.id
            ? {
                ...t,
                partId: activePartId,
                drawingId: activeDrawingId,
                annotsetId: activeAnnotsetId,
                currentPage,
                selectedDimensionId,
                drawingSidebarView,
                drawingAnnotsetMode,
                annotationsOverlayOpen,
                metrologyDesignId: activeMetrologyDesignId,
                metrologySubModule: activeMetrologySubModule,
                metrologyDimensionId: activeMetrologyDimensionId,
                metrologySidebarView,
                measurementDatasetId: activeMeasurementDatasetId,
                measurementKindTab,
                simulationAnalysisId: activeSimulationAnalysisId,
              }
            : t,
        ),
      };
    });
  }, [
    isDetachedWindow,
    project,
    activeModule,
    detachedModules,
    activeTabIdByModule,
    activePartId,
    activeDrawingId,
    activeAnnotsetId,
    currentPage,
    selectedDimensionId,
    drawingSidebarView,
    drawingAnnotsetMode,
    annotationsOverlayOpen,
    activeMetrologyDesignId,
    activeMetrologySubModule,
    activeMetrologyDimensionId,
    metrologySidebarView,
    activeMeasurementDatasetId,
    measurementKindTab,
    activeSimulationAnalysisId,
  ]);

  const saveCurrentTabViewport = useCallback(
    (mod: TabbedModule, tabId: string): WorkspaceTabViewport => {
      const vp = viewportSnapshotRef.current;
      const existing =
        tabViewportMapRef.current[tabId] ?? createDefaultTabViewport();
      const updated: WorkspaceTabViewport = { ...existing };
      if (mod === "drawing") {
        updated.pdfZoom = vp.pdfZoom;
        updated.pdfScrollLeft = vp.pdfScrollLeft ?? 0;
        updated.pdfScrollTop = vp.pdfScrollTop ?? 0;
        updated.pdfCurrentPage = vp.pdfCurrentPage ?? 1;
        updated.dimensionSidebarScrollTop = vp.dimensionSidebarScrollTop ?? 0;
        updated.annotationsMode = vp.annotationsMode;
        updated.annotationsCategory = vp.annotationsCategory;
        updated.annotationsScrollTop = vp.annotationsScrollTop ?? 0;
        updated.annotationsSearchQuery = vp.annotationsSearchQuery;
        updated.annotationsEditScrollLeft = vp.annotationsEditScrollLeft ?? 0;
        updated.annotationsEditScrollTop = vp.annotationsEditScrollTop ?? 0;
        updated.annotationsColWidths = { ...vp.annotationsColWidths };
      } else if (mod === "measurement") {
        updated.measurementScrollLeft = vp.measurementScrollLeft ?? 0;
        updated.measurementScrollTop = vp.measurementScrollTop ?? 0;
      }
      tabViewportMapRef.current[tabId] = updated;
      return updated;
    },
    [],
  );

  const restoreTabViewport = useCallback(
    (tab: WorkspaceTab) => {
      const vp =
        tabViewportMapRef.current[tab.id] ??
        tab.viewport ??
        createDefaultTabViewport();
      tabViewportMapRef.current[tab.id] = { ...vp };
      const restoreKey =
        Date.now() * 1000 + (++restoreKeySeqRef.current % 1000);
      if (tab.module === "drawing") {
        viewportSnapshotRef.current.pdfZoom = vp.pdfZoom ?? null;
        viewportSnapshotRef.current.pdfScrollLeft = vp.pdfScrollLeft ?? 0;
        viewportSnapshotRef.current.pdfScrollTop = vp.pdfScrollTop ?? 0;
        viewportSnapshotRef.current.pdfCurrentPage =
          vp.pdfCurrentPage ?? tab.currentPage;
        viewportSnapshotRef.current.dimensionSidebarScrollTop =
          vp.dimensionSidebarScrollTop ?? 0;
        viewportSnapshotRef.current.annotationsMode =
          vp.annotationsMode ?? "view";
        viewportSnapshotRef.current.annotationsCategory =
          vp.annotationsCategory ?? "all";
        viewportSnapshotRef.current.annotationsScrollTop =
          vp.annotationsScrollTop ?? 0;
        viewportSnapshotRef.current.annotationsSearchQuery =
          vp.annotationsSearchQuery ?? "";
        viewportSnapshotRef.current.annotationsEditScrollLeft =
          vp.annotationsEditScrollLeft ?? 0;
        viewportSnapshotRef.current.annotationsEditScrollTop =
          vp.annotationsEditScrollTop ?? 0;
        viewportSnapshotRef.current.annotationsColWidths = vp.annotationsColWidths
          ? { ...vp.annotationsColWidths }
          : {};
        setPdfRestoreState({
          key: restoreKey,
          zoom: vp.pdfZoom ?? zoom,
          scrollLeft: vp.pdfScrollLeft ?? 0,
          scrollTop: vp.pdfScrollTop ?? 0,
          page: vp.pdfCurrentPage ?? tab.currentPage,
        });
        setDimSidebarRestoreScroll({
          key: restoreKey,
          scrollTop: vp.dimensionSidebarScrollTop ?? 0,
        });
        setAnnotationsRestoreState(buildAnnotationsRestoreState(vp, restoreKey));
      } else if (tab.module === "measurement") {
        viewportSnapshotRef.current.measurementScrollLeft =
          vp.measurementScrollLeft ?? 0;
        viewportSnapshotRef.current.measurementScrollTop =
          vp.measurementScrollTop ?? 0;
        setMeasurementRestoreScroll({
          key: restoreKey,
          scrollLeft: vp.measurementScrollLeft ?? 0,
          scrollTop: vp.measurementScrollTop ?? 0,
        });
      }
    },
    [zoom],
  );
  const restoreTabViewportRef = useRef(restoreTabViewport);
  restoreTabViewportRef.current = restoreTabViewport;

  const applyTabViewState = useCallback(
    (tab: WorkspaceTab) => {
      if (tab.partId !== undefined) setActivePartId(tab.partId);
      if (tab.drawingId !== activeDrawingId) {
        setActiveDrawingId(tab.drawingId);
        if (tab.drawingId) {
          const seq = ++drawingLoadSeqRef.current;
          void getDrawingBytes(tab.drawingId)
            .then((bytes) => {
              if (drawingLoadSeqRef.current === seq) {
                setPdfBytes(bytes);
              }
            })
            .catch(() => {
              // ignore
            });
        } else {
          setPdfBytes(null);
        }
      }
      setActiveAnnotsetId(tab.annotsetId);
      setCurrentPage(tab.currentPage);
      setSelectedDimensionId(tab.selectedDimensionId);
      setSelectedDimensionIds(
        tab.selectedDimensionId ? [tab.selectedDimensionId] : [],
      );
      setDrawingSidebarView(tab.drawingSidebarView);
      setDrawingAnnotsetMode(tab.drawingAnnotsetMode);
      if (tab.module === "drawing") {
        setAnnotationsOverlayOpen(Boolean(tab.annotationsOverlayOpen));
      }
      setActiveMetrologyDesignId(tab.metrologyDesignId);
      setActiveMetrologySubModule(tab.metrologySubModule);
      setActiveMetrologyDimensionId(tab.metrologyDimensionId);
      setMetrologySidebarView(tab.metrologySidebarView ?? "designs");
      if (tab.module === "simulation") {
        setActiveSimulationAnalysisId(tab.simulationAnalysisId ?? null);
      }
      setActiveMeasurementDatasetId(tab.measurementDatasetId);
      setMeasurementKindTab(tab.measurementKindTab);
    },
    [activeDrawingId],
  );
  const applyTabViewStateRef = useRef(applyTabViewState);
  applyTabViewStateRef.current = applyTabViewState;

  const handleSelectTab = useCallback(
    (tabId: string) => {
      if (!isTabbedModule(activeModule)) return;
      const currentActiveId = activeTabIdByModuleRef.current[activeModule];
      if (currentActiveId === tabId) return;
      const target = tabsByModuleRef.current[activeModule].find(
        (t) => t.id === tabId && !t.detachedWindowLabel,
      );
      if (!target) return;
      if (currentActiveId) {
        saveCurrentTabViewport(activeModule, currentActiveId);
      }
      activeTabIdByModuleRef.current = {
        ...activeTabIdByModuleRef.current,
        [activeModule]: tabId,
      };
      setActiveTabIdByModule((prev) => ({ ...prev, [activeModule]: tabId }));
      applyTabViewState(target);
      restoreTabViewport(target);
    },
    [activeModule, saveCurrentTabViewport, applyTabViewState, restoreTabViewport],
  );

  const handleNewTab = useCallback(() => {
    if (!isTabbedModule(activeModule)) return;
    const currentActiveId = activeTabIdByModuleRef.current[activeModule];
    if (currentActiveId) {
      saveCurrentTabViewport(activeModule, currentActiveId);
    }
    const freshViewport = createDefaultTabViewport();
    const newTab = createWorkspaceTab(activeModule, {
      partId: activePartId,
      drawingId: activeDrawingId,
      annotsetId: activeAnnotsetId,
      currentPage: 1,
      metrologyDesignId: activeMetrologyDesignId,
      metrologySubModule: activeMetrologySubModule,
      measurementDatasetId: activeMeasurementDatasetId,
      measurementKindTab,
      simulationAnalysisId: activeSimulationAnalysisId,
      viewport: freshViewport,
    });
    tabViewportMapRef.current[newTab.id] = freshViewport;
    activeTabIdByModuleRef.current = {
      ...activeTabIdByModuleRef.current,
      [activeModule]: newTab.id,
    };
    setTabsByModule((prev) => ({
      ...prev,
      [activeModule]: addWorkspaceTab(
        prev[activeModule],
        newTab,
        currentActiveId,
      ),
    }));
    setActiveTabIdByModule((prev) => ({
      ...prev,
      [activeModule]: newTab.id,
    }));
    applyTabViewState(newTab);
    restoreTabViewport(newTab);
  }, [
    activeModule,
    activePartId,
    activeDrawingId,
    activeAnnotsetId,
    activeMetrologyDesignId,
    activeMetrologySubModule,
    activeMeasurementDatasetId,
    measurementKindTab,
    activeSimulationAnalysisId,
    saveCurrentTabViewport,
    applyTabViewState,
    restoreTabViewport,
  ]);

  const handleDuplicateTab = useCallback(
    (tabId: string) => {
      if (!isTabbedModule(activeModule)) return;
      const currentActiveId = activeTabIdByModuleRef.current[activeModule];
      if (currentActiveId) {
        saveCurrentTabViewport(activeModule, currentActiveId);
      }
      const source = tabsByModuleRef.current[activeModule].find(
        (t) => t.id === tabId,
      );
      if (!source) return;
      const sourceVp = cloneTabViewport(
        tabViewportMapRef.current[tabId] ?? source.viewport,
      );
      const { id: _id, detachedWindowLabel: _det, ...rest } = source;
      const cloned = createWorkspaceTab(activeModule, {
        ...rest,
        viewport: sourceVp,
      });
      tabViewportMapRef.current[cloned.id] = sourceVp;
      activeTabIdByModuleRef.current = {
        ...activeTabIdByModuleRef.current,
        [activeModule]: cloned.id,
      };
      setTabsByModule((prev) => ({
        ...prev,
        [activeModule]: addWorkspaceTab(prev[activeModule], cloned, tabId),
      }));
      setActiveTabIdByModule((prev) => ({
        ...prev,
        [activeModule]: cloned.id,
      }));
      applyTabViewState(cloned);
      restoreTabViewport(cloned);
    },
    [activeModule, saveCurrentTabViewport, applyTabViewState, restoreTabViewport],
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      if (!isTabbedModule(activeModule)) return;
      const currentList = tabsByModuleRef.current[activeModule];
      const currentActive = activeTabIdByModuleRef.current[activeModule];
      const { tabs, activeTabId } = closeWorkspaceTab(
        currentList,
        tabId,
        currentActive,
      );
      delete tabViewportMapRef.current[tabId];
      setTabsByModule((prev) => ({ ...prev, [activeModule]: tabs }));
      if (activeTabId !== currentActive) {
        activeTabIdByModuleRef.current = {
          ...activeTabIdByModuleRef.current,
          [activeModule]: activeTabId,
        };
        setActiveTabIdByModule((prev) => ({
          ...prev,
          [activeModule]: activeTabId,
        }));
        const nextTab = tabs.find((t) => t.id === activeTabId);
        if (nextTab) {
          applyTabViewState(nextTab);
          restoreTabViewport(nextTab);
        }
      }
    },
    [activeModule, applyTabViewState, restoreTabViewport],
  );

  const handleReorderTabs = useCallback(
    (fromId: string, toId: string) => {
      if (!isTabbedModule(activeModule)) return;
      setTabsByModule((prev) => ({
        ...prev,
        [activeModule]: reorderWorkspaceTabs(prev[activeModule], fromId, toId),
      }));
    },
    [activeModule],
  );

  const handleDetachTab = useCallback(
    async (tabId: string) => {
      if (!project || remoteSession || !isTabbedModule(activeModule)) return;
      const mod = activeModule;
      if (activeTabIdByModuleRef.current[mod] === tabId) {
        saveCurrentTabViewport(mod, tabId);
      }
      const list = tabsByModuleRef.current[mod];
      const targetTab = list.find((t) => t.id === tabId);
      if (!targetTab) return;
      const targetVp = cloneTabViewport(
        tabViewportMapRef.current[tabId] ?? targetTab.viewport,
      );
      const { title } = formatWorkspaceTabTitle(
        targetTab,
        project,
        moduleDisplayLabel(mod),
      );
      try {
        const childLabel = await openModuleWindow({
          module: mod,
          projectName: windowTitleLabel,
          moduleLabel: `${moduleDisplayLabel(mod)} · ${title}`,
          tabId,
        });
        if (!childLabel) return;
        const dockedRemaining = list.filter(
          (t) => !t.detachedWindowLabel && t.id !== tabId,
        );
        let fallbackTab = dockedRemaining[0] ?? null;
        let nextList = list.map((t) =>
          t.id === tabId
            ? { ...t, detachedWindowLabel: childLabel, viewport: targetVp }
            : t,
        );
        if (!fallbackTab) {
          const { id: _id, detachedWindowLabel: _det, ...seedRest } = targetTab;
          const freshVp = createDefaultTabViewport();
          fallbackTab = createWorkspaceTab(mod, {
            ...seedRest,
            viewport: freshVp,
          });
          tabViewportMapRef.current[fallbackTab.id] = freshVp;
          nextList = [...nextList, fallbackTab];
        }
        setTabsByModule((prev) => ({ ...prev, [mod]: nextList }));
        if (activeTabIdByModuleRef.current[mod] === tabId && fallbackTab) {
          activeTabIdByModuleRef.current = {
            ...activeTabIdByModuleRef.current,
            [mod]: fallbackTab.id,
          };
          setActiveTabIdByModule((prev) => ({
            ...prev,
            [mod]: fallbackTab!.id,
          }));
          applyTabViewState(fallbackTab);
          restoreTabViewport(fallbackTab);
        }
      } catch (err) {
        showStatus("error", err instanceof Error ? err.message : String(err));
      }
    },
    [
      project,
      remoteSession,
      activeModule,
      moduleDisplayLabel,
      saveCurrentTabViewport,
      applyTabViewState,
      restoreTabViewport,
      showStatus,
    ],
  );

  const handleFocusDetachedTab = useCallback((windowLabel: string) => {
    void focusWindowByLabel(windowLabel);
  }, []);

  const handleOpenInSeparateWindow = useCallback(
    async (mod: DetachableModule) => {
      if (!project || remoteSession) return;
      try {
        await openModuleWindow({
          module: mod,
          projectName: windowTitleLabel,
          moduleLabel: moduleDisplayLabel(mod),
        });
        setDetachedModules((prev) => {
          const next = new Set(prev);
          next.add(mod);
          return next;
        });
      } catch (err) {
        showStatus("error", err instanceof Error ? err.message : String(err));
      }
    },
    [project, remoteSession, moduleDisplayLabel, showStatus],
  );

  const handleFocusSeparateWindow = useCallback(
    async (mod: DetachableModule) => {
      if (!project) return;
      await openModuleWindow({
        module: mod,
        projectName: windowTitleLabel,
        moduleLabel: moduleDisplayLabel(mod),
      });
    },
    [project, moduleDisplayLabel],
  );

  const handleDockBackToMain = useCallback(async (mod: DetachableModule) => {
    await closeModuleWindow(mod);
    setDetachedModules((prev) => {
      if (!prev.has(mod)) return prev;
      const next = new Set(prev);
      next.delete(mod);
      return next;
    });
    setActiveModuleState(mod);
  }, []);

  const isActiveModuleDetached =
    !isDetachedWindow && detachedModules.has(activeModule);

  useEffect(() => {
    if (!annotationsOverlayOpen || activeModule !== "drawing" || isActiveModuleDetached) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || e.key !== "Escape") return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      setAnnotationsOverlayOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [annotationsOverlayOpen, activeModule, isActiveModuleDetached]);

  return (
    <I18nProvider language={appSettings.language}>
      <PdfDisplayProvider
        displaySettings={appSettings.pdfDisplay}
        onUpdateDisplaySettings={handleUpdatePdfDisplay}
      >
        <div className="flex h-full flex-col bg-neutral-950 text-neutral-100">
      {isDetachedWindow && detachedContext ? (
        <header className="flex h-9 shrink-0 select-none items-center justify-between border-b border-border-subtle bg-surface-chrome px-3 text-xs text-ink-primary">
          <div className="flex min-w-0 items-center gap-2">
            <QOneLogo className="h-[18px] w-[18px] shrink-0 text-ink-primary" />
            <span className="font-semibold text-ink-primary">
              {moduleDisplayLabel(detachedContext.module)}
            </span>
            <span className="text-ink-muted">—</span>
            <span className="truncate font-mono text-ink-secondary">
              {displayedProjectName}
            </span>
            {isDirty && (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-accent-warning"
                title={t("app.unsavedChangesTitle")}
              />
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!project}
              onClick={handleSave}
            >
              <Save className="h-3.5 w-3.5" />
              {t("menu.save")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void focusHostWindow();
                void closeModuleWindow(
                  detachedContext.module,
                  detachedContext.tabId,
                );
              }}
            >
              <Minimize2 className="h-3.5 w-3.5" />
              {t("activity.dockBackToMain")}
            </Button>
          </div>
        </header>
      ) : isPartWindow && partWindowContext ? (
        <header className="flex h-9 shrink-0 select-none items-center justify-between border-b border-border-subtle bg-surface-chrome px-3 text-xs text-ink-primary">
          <div className="flex min-w-0 items-center gap-2">
            <QOneLogo className="h-[18px] w-[18px] shrink-0 text-ink-primary" />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/40">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span className="max-w-[220px] truncate">
                {activePart?.name.trim() || t("app.untitledPart")}
              </span>
            </span>
            <span className="text-ink-muted">—</span>
            <span className="truncate font-mono text-ink-secondary">
              {displayedProjectName}
            </span>
            {isDirty && (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-accent-warning"
                title={t("app.unsavedChangesTitle")}
              />
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!project}
              onClick={handleSave}
            >
              <Save className="h-3.5 w-3.5" />
              {t("menu.save")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void focusHostWindow()}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t("activity.focusSeparateWindow")}
            </Button>
          </div>
        </header>
      ) : (
      <MenuBar
        projectName={displayedProjectName}
        partName={activePart ? activePart.name.trim() || "Untitled Part" : null}
        drawingLabel={menuBarBreadcrumb.drawingLabel}
        isDrawingDraft={isDraftDrawing(activeDrawing)}
        reviewLabel={menuBarBreadcrumb.reviewLabel}
        isDirty={isDirty}
        isEncrypted={isProjectEncrypted}
        hasProject={project !== null}
        onNewWindow={() =>
          void createNewWindow().catch((err) =>
            showStatus("error", err instanceof Error ? err.message : String(err)),
          )
        }
        onNewProject={() => void handleNewProject()}
        onOpenProject={() => void handleOpenProject()}
        onConnectServer={() => setServerConnectOpen(true)}
        onSave={handleSave}
        onSaveAs={handleSaveAs}
        onProjectPassword={() => setPasswordModalState({ mode: "manage" })}
        onCloseProject={() => void handleCloseProject()}
        onOpenPreferences={() => setPreferencesOpen(true)}
        onOpenAbout={() => setAboutModalMode("about")}
        onCheckUpdates={() => setAboutModalMode("update")}
        updateState={updateState}
        backgroundTasks={backgroundTasks}
        onCancelTask={handleCancelBackgroundTask}
        onRetryTask={handleRetryBackgroundTask}
        onClearFinishedTasks={handleClearFinishedTasks}
        remoteServer={
          remoteSession
            ? {
                serverLabel: remoteSession.connection.label,
                serverUrl: remoteSession.connection.url,
                fingerprint: remoteSession.serverInfo.fingerprint,
                displayName:
                  remoteSession.user.displayName || remoteSession.user.username,
                username: remoteSession.user.username,
                isServerAdmin: remoteSession.user.isServerAdmin,
                isProjectAdmin: remoteSession.projectSummary.isProjectAdmin,
                presenceUsers: remotePresence.map((p) => ({
                  userId: p.userId,
                  username: p.username,
                })),
                onOpenHistory: () => setHistoryOpen(true),
                onDisconnect: async () => {
                  const confirmed = await confirmAction(
                    t("server.confirmDisconnect", {
                      label: remoteSession.connection.label,
                    }),
                    { title: t("server.disconnect"), kind: "warning" },
                  );
                  if (!confirmed) return;
                  void handleCloseProject();
                },
              }
            : null
        }
      />
      )}

      {remoteConflict && remoteSession && (
        <div className="flex items-center justify-between border-b border-accent-warning/40 bg-accent-warning/10 px-4 py-1.5 text-xs text-accent-warning">
          <span>
            {t("server.conflictBanner").replace("{unitKey}", remoteConflict.unitKey)}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                remoteUnitVersionsRef.current[remoteConflict.unitKey] =
                  remoteConflict.currentVersion;
                lastSyncedUnitsRef.current[remoteConflict.unitKey] =
                  remoteConflict.latestSnapshot;
                applyingRemoteRef.current = true;
                setProject((prev) =>
                  prev
                    ? applyRemoteUnitUpdate(
                        prev,
                        remoteConflict.unitKey,
                        remoteConflict.latestSnapshot,
                      )
                    : prev,
                );
                window.setTimeout(() => {
                  applyingRemoteRef.current = false;
                }, 0);
                setRemoteConflict(null);
              }}
            >
              {t("server.reloadLatest")}
            </Button>
          </div>
        </div>
      )}

      {status && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 top-[84px] z-50 flex max-w-md items-center gap-2.5 rounded-lg border px-3 py-2 text-xs shadow-2xl backdrop-blur-md ${
            status.kind === "error"
              ? "border-rose-500/40 bg-rose-950/95 text-rose-200"
              : "border-emerald-500/35 bg-neutral-950/95 text-emerald-200"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              status.kind === "error" ? "bg-rose-400" : "bg-emerald-400"
            }`}
          />
          <span className="min-w-0 flex-1 break-words leading-snug">
            {status.text}
          </span>
          <button
            type="button"
            aria-label={t("app.dismissNotification")}
            onClick={() => setStatus(null)}
            className="shrink-0 rounded p-0.5 text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {!isDetachedWindow && (
          <ActivityBar
            activeModule={activeModule}
            onSelectModule={handleSelectModule}
            detachedModules={detachedModules}
            canDetachModules={project !== null && !remoteSession && !isPartWindow}
            detachDisabledReason={
              remoteSession ? t("activity.remoteDetachDisabled") : undefined
            }
            onOpenInSeparateWindow={(mod) => void handleOpenInSeparateWindow(mod)}
            onFocusSeparateWindow={(mod) => void handleFocusSeparateWindow(mod)}
            onDockBackToMain={(mod) => void handleDockBackToMain(mod)}
          />
        )}

        {!project ? (
          <main className="relative flex flex-1 items-center justify-center overflow-hidden bg-surface-canvas p-8">
            <WelcomeBlueprintBackdrop />
            <WelcomeScreen
              recentProjects={appSettings.recentProjects}
              savedServers={appSettings.savedServers}
              serverConnectOpen={serverConnectOpen}
              onNewProject={() => void handleNewProject()}
              onOpenProject={() => void handleOpenProject()}
              onOpenServerManager={() => setServerConnectOpen(true)}
              onOpenRecentLocal={async (entry) => {
                if (!entry.filePath) return;
                await openProjectFromPath(entry.filePath);
              }}
              onOpenRecentRemote={async (entry) => {
                if (!entry.serverId || !entry.projectId) return;
                const conn = appSettings.savedServers.find(
                  (s) => s.id === entry.serverId,
                );
                if (!conn) {
                  showStatus("error", t("app.recentServerDisconnected"));
                  return;
                }
                try {
                  const ctx = await connectAndResolveRemoteProject(
                    conn,
                    entry.projectId,
                  );
                  await handleOpenRemoteProject(ctx);
                } catch (err) {
                  if (err instanceof ServerFingerprintMismatchError) {
                    setPendingRecentFingerprintMismatch({
                      entry,
                      conn,
                      expectedFingerprint: err.expectedFingerprint,
                      actualFingerprint: err.actualFingerprint,
                    });
                    return;
                  }
                  const msg = err instanceof Error ? err.message : String(err);
                  showStatus(
                    "error",
                    t("app.recentRemoteOpenFailed", { error: msg }),
                  );
                }
              }}
              onRemoveRecent={handleRemoveRecentProject}
            />
          </main>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {!isDetachedWindow &&
              isTabbedModule(activeModule) &&
              !isActiveModuleDetached && (
                <WorkspaceTabBar
                  module={activeModule}
                  moduleLabel={moduleDisplayLabel(activeModule)}
                  tabs={tabsByModule[activeModule]}
                  activeTabId={activeTabIdByModule[activeModule]}
                  project={project}
                  canDetachTabs={!remoteSession && !isPartWindow}
                  onSelectTab={handleSelectTab}
                  onNewTab={handleNewTab}
                  onDuplicateTab={handleDuplicateTab}
                  onCloseTab={handleCloseTab}
                  onReorderTabs={handleReorderTabs}
                  onDetachTab={(id) => void handleDetachTab(id)}
                  onFocusDetachedTab={handleFocusDetachedTab}
                />
              )}
            {isActiveModuleDetached && isDetachableModule(activeModule) && (
              <main className="flex min-h-0 min-w-0 flex-1 items-center justify-center bg-surface-canvas p-8">
                <EmptyState
                  size="lg"
                  icon={<ExternalLink className="h-6 w-6 text-accent-blue" />}
                  title={t("activity.openedInSeparateWindow", {
                    module: moduleDisplayLabel(activeModule),
                  })}
                  description={t("activity.separateWindowHint")}
                  actions={
                    <>
                      <Button
                        variant="primary"
                        size="md"
                        onClick={() => void handleFocusSeparateWindow(activeModule)}
                      >
                        <ExternalLink className="h-4 w-4" />
                        {t("activity.focusSeparateWindow")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="md"
                        onClick={() => void handleDockBackToMain(activeModule)}
                      >
                        <Minimize2 className="h-4 w-4" />
                        {t("activity.dockBackToMain")}
                      </Button>
                    </>
                  }
                />
              </main>
            )}

            <div
              className={
                !isActiveModuleDetached && activeModule === "project"
                  ? "flex min-h-0 min-w-0 flex-1"
                  : "hidden"
              }
            >
              {projectForWorkspace && (
                <ProjectWorkspace
                  project={projectForWorkspace}
                  readOnly={Boolean(remoteSession)}
                  selectedPartId={selectedPartId}
                  activePartId={activePartId}
                  onSelectPart={setSelectedPartId}
                  onActivatePart={handleActivatePartCb}
                  onActivatePartInNewWindow={
                    !remoteSession && !isSubWindow
                      ? (id) => void handleActivatePartInNewWindow(id)
                      : undefined
                  }
                  openPartWindowIds={openPartWindowIds}
                  onRenameProject={handleRenameProject}
                  onAddPart={handleAddPart}
                  onUpdatePart={handleUpdatePart}
                  onReparentPart={handleReparentPart}
                  onDeletePart={handleDeletePartCb}
                  onAttachPdf={handleAttachPdfCb}
                  onDetachPdf={handleDetachPdfCb}
                  onOpenDrawing={handleOpenDrawingCb}
                  restoreViewportState={projectRestoreViewport}
                  onViewportChange={handleProjectViewportChange}
                />
              )}
            </div>

            <div
              className={
                !isActiveModuleDetached && activeModule === "simulation"
                  ? "flex min-h-0 min-w-0 flex-1"
                  : "hidden"
              }
            >
              <SimulationWorkspace
                isActive={
                  !isActiveModuleDetached && activeModule === "simulation"
                }
                readOnly={!canEditSimulation}
                activePart={activePart}
                parts={project.parts}
                drawings={project.drawings}
                dimensions={project.dimensions}
                pointGroups={project.pointGroups ?? EMPTY_POINT_GROUPS}
                datasets={project.measurements ?? EMPTY_MEASUREMENTS}
                analyses={project.toleranceAnalyses ?? EMPTY_TOLERANCE_ANALYSES}
                activeAnalysisId={activeSimulationAnalysisId}
                onSelectAnalysis={setActiveSimulationAnalysisId}
                onCreateAnalysis={(name) => {
                  if (!activePart) return;
                  let createdId: string | null = null;
                  setProject((prev) => {
                    if (!prev) return prev;
                    const existing = prev.toleranceAnalyses ?? [];
                    const created = createToleranceAnalysis(
                      activePart.id,
                      existing,
                      name,
                    );
                    createdId = created.id;
                    return {
                      ...prev,
                      toleranceAnalyses: [...existing, created],
                    };
                  });
                  if (createdId) setActiveSimulationAnalysisId(createdId);
                  markDirty();
                }}
                onUpdateAnalysis={(updated) => {
                  setProject((prev) => {
                    if (!prev) return prev;
                    const list = prev.toleranceAnalyses ?? [];
                    return {
                      ...prev,
                      toleranceAnalyses: list.map((a) =>
                        a.id === updated.id ? updated : a,
                      ),
                    };
                  });
                  markDirty();
                }}
                onDuplicateAnalysis={(analysisId) => {
                  let createdId: string | null = null;
                  setProject((prev) => {
                    if (!prev) return prev;
                    const list = prev.toleranceAnalyses ?? [];
                    const src = list.find((a) => a.id === analysisId);
                    if (!src) return prev;
                    const dup = duplicateToleranceAnalysis(src, list);
                    createdId = dup.id;
                    return {
                      ...prev,
                      toleranceAnalyses: [...list, dup],
                    };
                  });
                  if (createdId) setActiveSimulationAnalysisId(createdId);
                  markDirty();
                }}
                onDeleteAnalysis={(analysisId) => {
                  setProject((prev) => {
                    if (!prev) return prev;
                    const list = prev.toleranceAnalyses ?? [];
                    return {
                      ...prev,
                      toleranceAnalyses: list.filter(
                        (a) => a.id !== analysisId,
                      ),
                    };
                  });
                  setActiveSimulationAnalysisId((cur) =>
                    cur === analysisId ? null : cur,
                  );
                  markDirty();
                }}
                onGoToProject={handleGoToProject}
                onLocateDimensionInDrawing={(
                  partId,
                  drawingId,
                  annotsetId,
                  dimensionId,
                ) => {
                  void handleSimulationLocateInDrawing(
                    partId,
                    drawingId,
                    annotsetId,
                    dimensionId,
                  );
                }}
              />
            </div>

            <div
              className={
                !isActiveModuleDetached && activeModule === "metrology"
                  ? "flex min-h-0 min-w-0 flex-1"
                  : "hidden"
              }
            >
              <MetrologyWorkspace
                key={
                  isDetachedWindow
                    ? "detached"
                    : activeTabIdByModule.metrology
                }
                activePart={activePart}
                readOnly={!canEditActiveMetrology}
                canCreateDesign={canEditMetrology}
                drawings={project.drawings}
                dimensions={project.dimensions}
                pointGroups={project.pointGroups ?? EMPTY_POINT_GROUPS}
                designs={project.metrologyDesigns ?? EMPTY_METROLOGY_DESIGNS}
                activeDesignId={activeMetrologyDesignId}
                activeSubModule={activeMetrologySubModule}
                activeDimensionId={activeMetrologyDimensionId}
                sidebarLevel={metrologySidebarView}
                onSidebarLevelChange={setMetrologySidebarView}
                onSelectDesign={setActiveMetrologyDesignId}
                onSelectSubModule={setActiveMetrologySubModule}
                onSelectDimension={setActiveMetrologyDimensionId}
                onCreateDesign={handleCreateMetrologyDesign}
                onUpdateDesign={handleUpdateMetrologyDesign}
                onRenameDesign={handleRenameMetrologyDesign}
                onDuplicateDesign={handleDuplicateMetrologyDesign}
                onRebindDesign={handleRebindMetrologyDesign}
                onDeleteDesign={handleDeleteMetrologyDesign}
                onImportImageFile={handleImportMetrologyImageFile}
                onGoToProject={handleGoToProject}
                onGoToDrawing={handleMeasurementGoToDrawing}
                onLocateDimensionInDrawing={handleMeasurementLocateInDrawing}
                onNotify={showStatus}
                onCollaborateDesign={
                  remoteSession && activePartId
                    ? (designId, name) =>
                        setResourceCollabTarget({
                          resourceKind: "mtd",
                          resourceId: designId,
                          resourceName: name,
                          partId: activePartId,
                        })
                    : undefined
                }
                canCollaborateDesign={() => canCollaborateResource("mtd")}
                canManageDesignLifecycle={(designId) =>
                  canManageResourceLifecycle("mtd", designId)
                }
              />
            </div>

            <div
              className={
                !isActiveModuleDetached && activeModule === "measurement"
                  ? "flex min-h-0 min-w-0 flex-1"
                  : "hidden"
              }
            >
              <MeasurementWorkspace
                isActive={!isActiveModuleDetached && activeModule === "measurement"}
                readOnly={!canEditActiveMeasurement}
                canCreateDataset={canEditMeasurements}
                activePart={activePart}
                drawings={project.drawings}
                dimensions={project.dimensions}
                pointGroups={project.pointGroups ?? EMPTY_POINT_GROUPS}
                datasets={project.measurements ?? EMPTY_MEASUREMENTS}
                activeDatasetId={activeMeasurementDatasetId}
                activeKindTab={measurementKindTab}
                onSelectDataset={setActiveMeasurementDatasetId}
                onSelectKindTab={setMeasurementKindTab}
                onCreateDataset={handleCreateMeasurementDataset}
                onUpdateDataset={handleUpdateMeasurementDataset}
                onRenameDataset={handleRenameMeasurementDataset}
                onDuplicateDataset={handleDuplicateMeasurementDataset}
                onChangeDatasetType={handleChangeMeasurementDatasetType}
                onRebindDataset={handleRebindMeasurementDataset}
                onDeleteDataset={handleDeleteMeasurementDatasetCb}
                onGoToProject={handleGoToProject}
                onGoToDrawing={handleMeasurementGoToDrawing}
                onLocateDimensionInDrawing={handleMeasurementLocateInDrawing}
                onLocateDimensionInAnnotations={
                  handleMeasurementLocateInAnnotations
                }
                restoreScrollState={measurementRestoreScroll}
                onScrollStateChange={handleMeasurementScrollStateChange}
                onNotify={showStatus}
                onCollaborateDataset={
                  remoteSession && activePartId
                    ? (datasetId, name) =>
                        setResourceCollabTarget({
                          resourceKind: "measurement",
                          resourceId: datasetId,
                          resourceName: name,
                          partId: activePartId,
                        })
                    : undefined
                }
                canCollaborateDataset={() =>
                  canCollaborateResource("measurement")
                }
                canManageDatasetLifecycle={(datasetId) =>
                  canManageResourceLifecycle("measurement", datasetId)
                }
              />
            </div>

            {(() => {
              const isComparing = Boolean(
                compareTarget &&
                  compareBaseDrawing &&
                  compareBasePdfBytes &&
                  activeDrawing &&
                  pdfBytes,
              );
              return (
            <div
              className={
                !isActiveModuleDetached && activeModule === "drawing"
                  ? "relative flex min-h-0 min-w-0 flex-1"
                  : "hidden"
              }
            >
              {isComparing &&
                compareTarget &&
                compareBaseDrawing &&
                compareBasePdfBytes &&
                activeDrawing &&
                pdfBytes && (
                  <AnnotsetCompareView
                    baseDrawingId={compareBaseDrawing.id}
                    baseAnnotsetId={compareTarget.revisionId}
                    baseDrawingLabel={
                      compareBaseDrawing.version?.trim()
                        ? `Version: ${compareBaseDrawing.version.trim()}`
                        : compareBaseDrawing.filename
                    }
                    baseAnnotsetLabel={
                      compareBaseDrawing.annotsets?.find(
                        (r) => r.id === compareTarget.revisionId,
                      )?.name ?? "Annotset 1"
                    }
                    basePdfBytes={compareBasePdfBytes}
                    basePageCount={compareBaseDrawing.pageCount || 1}
                    baseDimensions={compareBaseDimensions}
                    currentDrawingId={activeDrawing.id}
                    currentDrawingLabel={
                      activeDrawing.version?.trim()
                        ? `Version: ${activeDrawing.version.trim()}`
                        : activeDrawing.filename
                    }
                    currentAnnotsetLabel={
                      activeDrawing.annotsets?.find(
                        (r) => r.id === resolvedActiveRevisionId,
                      )?.name ?? "Annotset 1"
                    }
                    currentPdfBytes={pdfBytes}
                    currentPageCount={pageCount}
                    currentDimensions={activeDrawingDimensions}
                    compareOptions={compareAnnotsetOptions}
                    initialScrollTop={
                      viewportSnapshotRef.current.dimensionSidebarScrollTop ?? 0
                    }
                    initialSelectedDimensionId={selectedDimensionId}
                    initialPdfViewport={{
                      zoom: viewportSnapshotRef.current.pdfZoom ?? zoom,
                      scrollLeft:
                        viewportSnapshotRef.current.pdfScrollLeft ?? 0,
                      scrollTop: viewportSnapshotRef.current.pdfScrollTop ?? 0,
                      page:
                        viewportSnapshotRef.current.pdfCurrentPage ??
                        currentPage,
                    }}
                    onSwitchBaseAnnotset={(dId, rId) =>
                      void handleStartCompare(dId, rId)
                    }
                    onExit={(exitScrollTop) => {
                      setCompareTarget(null);
                      setCompareBasePdfBytes(null);
                      const targetScroll =
                        exitScrollTop !== undefined
                          ? exitScrollTop
                          : viewportSnapshotRef.current
                              .dimensionSidebarScrollTop;
                      if (targetScroll !== null && targetScroll !== undefined) {
                        viewportSnapshotRef.current.dimensionSidebarScrollTop =
                          targetScroll;
                        setDimSidebarRestoreScroll({
                          key: Date.now(),
                          scrollTop: targetScroll,
                        });
                      }
                    }}
                  />
                )}
              <div
                className={
                  isComparing ? "hidden" : "flex min-h-0 min-w-0 flex-1"
                }
              >
              <aside
                style={{ width: drawingSidebarWidth }}
                className="relative flex shrink-0 flex-col border-r border-neutral-800 bg-neutral-950"
              >
                <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
                {(() => {
                  const isShowingDimensions =
                    drawingSidebarView === "dimensions" &&
                    Boolean(activeDrawing);
                  return (
                    <div
                      className={`flex h-full min-h-0 w-[200%] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isShowingDimensions
                          ? "translate-none"
                          : "-translate-x-1/2"
                      }`}
                    >
                      {/* Level 2 (left slot): slides in from left while Level 1 pushes right */}
                      <div
                        aria-hidden={!isShowingDimensions}
                        className={`flex h-full min-h-0 w-1/2 shrink-0 flex-col ${
                          isShowingDimensions ? "" : "pointer-events-none"
                        }`}
                      >
                        {(() => {
                          if (drawingAnnotsetMode === "geometry") {
                            return (
                              <GeometrySidebar
                                model3d={activeDrawing?.model3d ?? null}
                                nodes={geometryNodes}
                                selectedNodeIds={geometrySelectedNodeIds}
                                hiddenNodeIds={geometryHiddenNodeIds}
                                partColors={activeDrawing?.model3d?.partColors}
                                embeddedViews={geometryEmbeddedViews}
                                onSetPartColor={handleSetGeometryPartColor}
                                onClearPartColor={handleClearGeometryPartColor}
                                allowedModes={
                                  isViewingDrawingOnly
                                    ? ["geometry", "pages"]
                                    : undefined
                                }
                                canEdit={canEditDrawings}
                                pageCount={pageCount}
                                griddedPageCount={activePageGrids.length}
                                annotationCount={activeDrawingDimensions.length}
                                openDiscussionCount={openDiscussionCount}
                                activeDrawingFilename={reviewHeaderFilename}
                                onSelectMode={handleSelectAnnotsetMode}
                                onBackToDrawings={handleBackToDrawings}
                                onSelectNodes={setGeometrySelectedNodeIds}
                                onFocusNode={(id) =>
                                  geometryViewportRef.current?.focusNode(id)
                                }
                                onChangeHiddenNodeIds={setGeometryHiddenNodeIds}
                                onSaveNewView={handleSaveNewGeometryView}
                                onApplySavedView={(view) =>
                                  geometryViewportRef.current?.applySavedView(
                                    view,
                                  )
                                }
                                onUpdateSavedView={handleUpdateGeometryView}
                                onRenameSavedView={handleRenameGeometryView}
                                onDeleteSavedView={handleDeleteGeometryView}
                                showAnnotsetViews={
                                  !isViewingDrawingOnly &&
                                  Boolean(activeAnnotset) &&
                                  !isDraftDrawing(activeDrawing)
                                }
                                annotsetName={activeAnnotset?.name ?? null}
                                annotsetLocked={Boolean(activeAnnotset?.locked)}
                                annotsetViews={activeAnnotset?.savedViews ?? []}
                                canEditAnnotsetViews={canMutateActiveAnnotsetViews}
                                onSaveNewAnnotsetView={handleSaveNewAnnotsetGeometryView}
                                onAddModelViewToAnnotset={handleAddModelViewToAnnotset}
                                onUpdateAnnotsetView={handleUpdateAnnotsetGeometryView}
                                onRenameAnnotsetView={handleRenameAnnotsetGeometryView}
                                onDeleteAnnotsetView={handleDeleteAnnotsetGeometryView}
                              />
                            );
                          }

                          if (
                            drawingAnnotsetMode === "pages" ||
                            isViewingDrawingOnly
                          ) {
                            return (
                              <PagesSidebar
                                isActive={
                                  activeModule === "drawing" &&
                                  !isComparing &&
                                  isShowingDimensions
                                }
                                pdfBytes={pdfBytes}
                                drawingId={activeDrawingId}
                                pageCount={pageCount}
                                currentPage={currentPage}
                                activeDrawingFilename={reviewHeaderFilename}
                                pageGrids={
                                  isViewingDrawingOnly ? [] : activePageGrids
                                }
                                annotationCount={
                                  isViewingDrawingOnly
                                    ? undefined
                                    : activeDrawingDimensions.length
                                }
                                openDiscussionCount={
                                  isViewingDrawingOnly
                                    ? undefined
                                    : openDiscussionCount
                                }
                                allowedModes={
                                  isViewingDrawingOnly
                                    ? ["geometry", "pages"]
                                    : undefined
                                }
                                onSelectMode={handleSelectAnnotsetMode}
                                onJumpToPage={handleJumpToPage}
                                onBackToDrawings={handleBackToDrawings}
                              />
                            );
                          }

                          if (drawingAnnotsetMode === "grid") {
                            return (
                              <GridSidebar
                                readOnly={isActiveRevisionLocked}
                                pageCount={pageCount}
                                currentPage={currentPage}
                                pageGrids={activePageGrids}
                                dimensions={activeDrawingDimensions}
                                activeDrawingFilename={reviewHeaderFilename}
                                openDiscussionCount={openDiscussionCount}
                                onSelectMode={handleSelectAnnotsetMode}
                                onJumpToPage={handleJumpToPage}
                                copiedGridSummary={
                                  copiedPageGrid?.sourceLabel ?? null
                                }
                                onCopyPageGrid={handleCopyPageGrid}
                                onPastePageGrid={handlePastePageGrid}
                                onClearPageGrid={handleClearPageGrid}
                                onRemoveGridLine={handleRemoveGridLine}
                                onTogglePageDirection={
                                  handleTogglePageDirection
                                }
                                onRenameGridLabel={handleRenameGridLabel}
                                onBackToDrawings={handleBackToDrawings}
                              />
                            );
                          }

                          if (drawingAnnotsetMode === "discussion") {
                            return (
                              <DiscussionSidebar
                                readOnly={
                                  isActiveRevisionLocked || !canEditActiveAnnotset
                                }
                                pageCount={pageCount}
                                pageGrids={activePageGrids}
                                dimensions={activeDrawingDimensions}
                                discussions={activeDiscussions}
                                activeDrawingFilename={reviewHeaderFilename}
                                onSelectMode={handleSelectAnnotsetMode}
                                onAddDiscussion={handleAddDiscussion}
                                onAddComment={handleAddDiscussionComment}
                                onToggleResolved={
                                  handleToggleDiscussionResolved
                                }
                                onDeleteDiscussion={handleDeleteDiscussion}
                                onDeleteComment={handleDeleteDiscussionComment}
                                onFocusMention={handleFocusDiscussionMention}
                                onBackToDrawings={handleBackToDrawings}
                              />
                            );
                          }

                          return (
                        <DimensionSidebar
                          isActive={
                            activeModule === "drawing" &&
                            !isComparing &&
                            isShowingDimensions
                          }
                          readOnly={isActiveRevisionLocked || !canEditActiveAnnotset}
                          pageGrids={activePageGrids}
                          annotsetMode={drawingAnnotsetMode}
                          onSelectAnnotsetMode={handleSelectAnnotsetMode}
                          openDiscussionCount={openDiscussionCount}
                          onDuplicateToEdit={handleDuplicateActiveRevisionToEdit}
                          dimensions={activeDrawingDimensions}
                          dimensionFilter={dimensionFilter}
                          onDimensionFilterChange={setDimensionFilter}
                          pointGroups={activeDrawingPointGroups}
                          selectedDimensionId={selectedDimensionId}
                          selectedDimensionIds={selectedDimensionIds}
                          editingDimensionId={editingDimensionId}
                          placingDimensionId={placingDimensionId}
                          pointCaptureDimensionId={
                            pointCaptureState?.dimensionId ?? null
                          }
                          focusNameKey={focusNameKey}
                          hasProject={activeDrawingId !== null}
                          currentPage={currentPage}
                          pageCount={pageCount}
                          scrollToDimensionRequest={scrollSidebarRequest}
                          onJumpToPage={handleJumpToPage}
                          activeDrawingFilename={reviewHeaderFilename}
                          onBackToDrawings={handleBackToDrawings}
                          onAddDimension={handleAddDimension}
                          onSortDimensions={handleSortDimensions}
                          onReorderDimensions={handleReorderDimensions}
                          onSelectDimension={handleSelectFromSidebar}
                          onSelectDimensions={handleSelectMultiFromSidebar}
                          onStartEditing={handleStartEditing}
                          onFinishEditing={handleFinishEditing}
                          onCancelEditing={handleCancelEditing}
                          onUpdateDimension={handleUpdateDimension}
                          onDuplicateDimension={handleDuplicateDimension}
                          onDuplicateDimensions={handleDuplicateDimensions}
                          onCreatePointGroup={handleCreatePointGroup}
                          onRenamePointGroup={handleRenamePointGroup}
                          onTogglePointGroupCollapsed={
                            handleTogglePointGroupCollapsed
                          }
                          onSetAllPointGroupsCollapsed={
                            handleSetAllPointGroupsCollapsed
                          }
                          onDeletePointGroup={handleDeletePointGroupCb}
                          onResumePointEntryForGroup={
                            handleResumePointEntryForGroup
                          }
                          onAddPointsToGroup={handleAddPointsToGroup}
                          onRemovePointsFromGroups={handleRemovePointsFromGroups}
                          onDeleteDimension={handleDeleteDimensionCb}
                          onStartPlacing={setPlacingDimensionId}
                          onClearMarker={handleClearMarker}
                          onAutoRecognizeDimension={handleAutoRecognizeDimension}
                          reviewResults={activeReviewResults}
                          onAcceptReview={handleAcceptReview}
                          onFlagReview={handleFlagReview}
                          onDismissFlaggedReview={handleDismissFlaggedReviewCb}
                          restoreScrollTop={dimSidebarRestoreScroll}
                          onScrollTopChange={handleDimSidebarScrollChange}
                          onOpenAnnotationsOverlay={openAnnotationsOverlay}
                        />
                          );
                        })()}
                      </div>

                      {/* Level 1 (right slot): pushes right when entering Level 2, pulls back in from right on Back */}
                      <div
                        aria-hidden={isShowingDimensions}
                        className={`flex h-full min-h-0 w-1/2 shrink-0 flex-col ${
                          isShowingDimensions ? "pointer-events-none" : ""
                        }`}
                      >
                        <DrawingListSidebar
                          activePart={activePart}
                          canManageDrawings={canEditDrawings}
                          canManageAnnotsets={canEditAnnotsets}
                          drawings={activePartDrawings}
                          activeDrawingId={activeDrawingId}
                          activeAnnotsetId={resolvedActiveRevisionId}
                          isViewingDrawingOnly={isViewingDrawingOnly}
                          latestDrawingId={activePartLatestDrawingId}
                          dimCountByRevision={dimCountByRevision}
                          onUploadPdf={handleDrawingSidebarUploadPdf}
                          onCreateDrawingVersion={
                            handleDrawingSidebarCreateVersion
                          }
                          onAttachPdfToDrawing={
                            handleDrawingSidebarAttachPdfToDrawing
                          }
                          onSelectDrawing={handleDrawingSidebarSelectDrawing}
                          onViewDrawing={handleDrawingSidebarViewDrawing}
                          onUpdateDrawingVersion={handleUpdateDrawingVersion}
                          onReorderDrawings={handleDrawingSidebarReorderDrawings}
                          onMarkLatest={handleDrawingSidebarMarkLatest}
                          onRemoveDrawing={handleDrawingSidebarRemoveDrawing}
                          copiedAnnotsetName={copiedAnnotsetName}
                          onCopyAnnotationRevision={
                            handleCopyAnnotationRevision
                          }
                          onPasteAnnotationRevision={
                            handlePasteAnnotationRevision
                          }
                          onDuplicateAnnotationRevision={
                            handleDuplicateAnnotationRevision
                          }
                          onCreateBlankAnnotationRevision={
                            handleCreateBlankAnnotationRevision
                          }
                          onRenameAnnotationRevision={
                            handleRenameAnnotationRevision
                          }
                          onMarkLatestAnnotationRevision={
                            handleMarkLatestAnnotationRevision
                          }
                          onLockAnnotationRevision={handleLockRevisionCb}
                          onDeleteAnnotationRevision={handleDeleteRevisionCb}
                          sortMode={projectDrawingSortMode}
                          onSortModeChange={handleDrawingSortModeChange}
                          expandedDrawingIds={expandedDrawingIds}
                          onExpandedDrawingIdsChange={setExpandedDrawingIds}
                          isVisible={
                            activeModule === "drawing" &&
                            !isComparing &&
                            !isShowingDimensions
                          }
                          autoEditVersionRequest={autoEditDrawingVersionRequest}
                          onGoToProject={handleGoToProject}
                          onCollaborateAnnotset={
                            remoteSession && activePartId
                              ? (_drawingId, revisionId, name) =>
                                  setResourceCollabTarget({
                                    resourceKind: "annotset",
                                    resourceId: revisionId,
                                    resourceName: name,
                                    partId: activePartId,
                                  })
                              : undefined
                          }
                          canCollaborateAnnotset={() =>
                            canCollaborateResource("annotset")
                          }
                          canManageAnnotsetLifecycle={(revisionId) =>
                            canManageResourceLifecycle("annotset", revisionId)
                          }
                          canManageDrawingLifecycle={(drawingId) =>
                            canManageResourceLifecycle("drawing", drawingId)
                          }
                          onAttachModel3d={(id) => void handleAttachModel3d(id)}
                          onRemoveModel3d={(id) => void handleRemoveModel3d(id)}
                          onRemovePdfFromDrawing={(id) => void handleRemovePdfFromDrawing(id)}
                          onCreateBlankDraft={() => void handleCreateBlankDraft()}
                          onCloneToDraft={(id) => void handleCloneToDraft(id)}
                          onPromoteDraft={(id) => void handlePromoteDraft(id)}
                        />
                      </div>
                    </div>
                  );
                })()}
                </div>
                <SidebarResizeHandle
                  edge="right"
                  width={drawingSidebarWidth}
                  minWidth={DRAWING_LEFT_SIDEBAR_CONFIG.minWidth}
                  maxWidth={DRAWING_LEFT_SIDEBAR_CONFIG.maxWidth}
                  defaultWidth={DRAWING_LEFT_SIDEBAR_CONFIG.defaultWidth}
                  onWidthChange={setDrawingSidebarWidth}
                  ariaLabel={t("common.resizeLeftSidebarAria")}
                />
              </aside>

            {activeDrawing && drawingAnnotsetMode === "geometry" ? (
              <GeometryViewport
                ref={geometryViewportRef}
                activeDrawing={activeDrawing}
                canAttachModel={canEditDrawings && isDraftDrawing(activeDrawing)}
                mcpEndpointUrl={mcpStatus?.url ?? null}
                selectedNodeIds={geometrySelectedNodeIds}
                hiddenNodeIds={geometryHiddenNodeIds}
                partColors={activeDrawing?.model3d?.partColors}
                onAttachModel3d={(id) => void handleAttachModel3d(id)}
                onModelParsed={setGeometryNodes}
                onEmbeddedViewsLoaded={setGeometryEmbeddedViews}
                onSelectNodes={setGeometrySelectedNodeIds}
                onChangeHiddenNodeIds={setGeometryHiddenNodeIds}
                ensureRemoteModelBlobCached={ensureRemoteModelBlobCached}
                onQmeshBackfilled={handleQmeshBackfilled}
                displaySettings={appSettings.geometryDisplay}
                onChangeDisplaySettings={(patch) =>
                  handleUpdateAppSettings({
                    geometryDisplay: normalizeGeometryDisplaySettings({
                      ...appSettings.geometryDisplay,
                      ...patch,
                    }),
                  })
                }
              />
            ) : activeDrawing && (pdfBytes || isDraftDrawing(activeDrawing)) ? (
              <PdfViewer
                isActive={
                  !isActiveModuleDetached &&
                  activeModule === "drawing" &&
                  !isComparing &&
                  !annotationsOverlayOpen
                }
                isDraft={isDraftDrawing(activeDrawing)}
                mcpEndpointUrl={mcpStatus?.url ?? null}
                onAttachPdf={(id) => void handleAttachPdfToDrawing(id)}
                onRegisterViewportCapture={(fn) => {
                  pdfViewportCaptureRef.current = fn;
                }}
                pdfBytes={pdfBytes}
                drawingId={activeDrawing.id}
                drawingFilename={activeDrawing.filename}
                drawingOptions={drawingSwitchOptions}
                onSwitchDrawing={handleOpenDrawingCb}
                currentPage={currentPage}
                pageCount={pageCount}
                zoom={zoom}
                fitRequestKey={fitRequestKey}
                scrollToPageRequest={scrollToPageRequest}
                dimensions={
                  isViewingDrawingOnly ? [] : filteredDrawingDimensions
                }
                selectedDimensionId={selectedDimensionId}
                selectedDimensionIds={selectedDimensionIds}
                editingDimensionId={editingDimensionId}
                placingDimensionId={placingDimensionId}
                pointCapturePage={pointCaptureState?.page ?? null}
                pointCaptureStep={
                  pointCaptureState
                    ? POINT_CAPTURE_STEPS[pointCaptureState.stepIndex]
                    : null
                }
                pointCaptureRegions={pointCaptureRegions}
                onPageCountLoaded={handlePageCountLoaded}
                onPageChange={handlePdfPageChange}
                onZoomChange={setZoom}
                onFitToView={handleFitToView}
                onPlaceMarker={
                  isActiveRevisionLocked || !canEditActiveAnnotset
                    ? noopVoid
                    : handlePlaceMarker
                }
                onAddPointCaptureRegion={handleAddPointCaptureRegion}
                onAdvancePointCaptureStep={handleAdvancePointCaptureStep}
                onApplyPointCapture={handleApplyPointCaptureCb}
                onCancelPointCapture={handleCancelPointCapture}
                pointEntrySession={
                  isActiveRevisionLocked || !canEditActiveAnnotset
                    ? null
                    : pointEntrySession
                }
                onTogglePointEntry={
                  isActiveRevisionLocked || !canEditActiveAnnotset
                    ? undefined
                    : handleTogglePointEntry
                }
                onUpdatePointEntry={handleUpdatePointEntry}
                onUpdatePointEntryCalibration={
                  handleUpdatePointEntryCalibration
                }
                hasCopiedPointEntryCalibration={copiedPointCalibration !== null}
                onCopyPointEntryCalibration={handleCopyPointEntryCalibration}
                onPastePointEntryCalibration={handlePastePointEntryCalibration}
                onRecalculatePointGroupCoords={handleRecalculatePointGroupCoordsCb}
                onPointEntryClick={handlePointEntryClick}
                onClosePointEntry={handleClosePointEntry}
                onSelectDimension={handleSelectFromDrawing}
                onClearSelection={clearSelection}
                onMoveMarker={isActiveRevisionLocked ? noopVoid : handleMoveMarker}
                onBatchMoveMarkers={
                  isActiveRevisionLocked || !canEditActiveAnnotset
                    ? undefined
                    : handleBatchMoveMarkers
                }
                reviewCount={activeReviewCount}
                autoReviewCount={activeAutoReviewCount}
                reviewRunning={reviewRunning}
                onRunReview={isActiveRevisionLocked ? undefined : handleRunReview}
                onAddManualReview={isActiveRevisionLocked ? undefined : handleAddManualReview}
                onClearAutoReview={
                  isActiveRevisionLocked ? undefined : handleClearAutoReviewCb
                }
                compareAnnotsetOptions={compareAnnotsetOptions}
                onStartCompare={handleStartCompareCb}
                restoreViewportState={pdfRestoreState}
                onViewportChange={handlePdfViewportChange}
                onCancelPlacing={handleCancelPlacing}
                readOnly={isActiveRevisionLocked || isViewingDrawingOnly}
                annotsetMode={
                  drawingSidebarView === "dimensions"
                    ? drawingAnnotsetMode
                    : "annotation"
                }
                pageGrids={isViewingDrawingOnly ? [] : activePageGrids}
                gridAddAxis={gridAddAxis}
                onSetGridAddAxis={setGridAddAxis}
                onCancelGridAddAxis={handleCancelGridAddAxis}
                onAutoGridCurrentPage={handleAutoGridCurrentPage}
                onAutoGridAllPages={handleAutoGridAllPagesCb}
                highlightedGridCell={highlightedGridCell}
                highlightedPage={highlightedPage}
                onAddGridLine={handleAddGridLine}
                onMoveGridLine={handleMoveGridLine}
                onRemoveGridLine={handleRemoveGridLine}
              />
            ) : (
              <main className="flex flex-1 items-center justify-center bg-surface-canvas p-8">
                <EmptyState
                  size="sm"
                  icon={<Network className="h-5 w-5" />}
                  title={
                    activeDrawing
                      ? t("drawings.no2dAttachedTitle")
                      : activePart
                        ? t("app.noDrawingAttachedTitle")
                        : t("app.noDrawingActiveTitle")
                  }
                  description={
                    activeDrawing
                      ? t("drawings.no2dAttachedDesc")
                      : activePart
                        ? t("app.noDrawingAttachedDesc", {
                            partName:
                              activePart.name.trim() || t("app.untitledPart"),
                          })
                        : t("app.noDrawingActiveDesc")
                  }
                  actions={
                    <>
                      {activeDrawing &&
                      canEditDrawings &&
                      isDraftDrawing(activeDrawing) ? (
                        <Button
                          variant="primary"
                          size="md"
                          onClick={() =>
                            void handleAttachPdfToDrawing(activeDrawing.id)
                          }
                          className="px-3.5"
                        >
                          <FilePlus2 className="h-3.5 w-3.5" />
                          {t("drawings.attach2dPdf")}
                        </Button>
                      ) : (
                        activePart &&
                        !activeDrawing && (
                          <Button
                            variant="primary"
                            size="md"
                            onClick={() =>
                              handleCreateEmptyDrawingVersion(activePart.id)
                            }
                            className="px-3.5"
                          >
                            <FilePlus2 className="h-3.5 w-3.5" />
                            {t("drawings.newDrawingVersion")}
                          </Button>
                        )
                      )}
                      {!activeDrawing && (
                        <Button
                          variant={activePart ? "secondary" : "primary"}
                          size="md"
                          onClick={() => setActiveModule("project")}
                          className="px-3.5"
                        >
                          <Network className="h-3.5 w-3.5" />
                          {t("app.goToProject")}
                        </Button>
                      )}
                    </>
                  }
                />
              </main>
            )}
            {annotationsOverlayOpen && (
              <div
                className="absolute inset-0 z-40 flex bg-black/55 p-3 backdrop-blur-[1px]"
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={t("activity.annotations")}
                  className="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border border-border-default bg-surface-canvas shadow-2xl"
                >
                  <AnnotationsWorkspace
                    isActive={
                      !isActiveModuleDetached &&
                      activeModule === "drawing" &&
                      annotationsOverlayOpen
                    }
                    onClose={() => setAnnotationsOverlayOpen(false)}
                    readOnly={isActiveRevisionLocked || !canEditActiveAnnotset}
                    onDuplicateToEdit={handleDuplicateActiveRevisionToEdit}
                    activeDrawing={activeDrawing}
                    drawingOptions={drawingSwitchOptions}
                    dimensions={activeDrawingDimensions}
                    pointGroups={activeDrawingPointGroups}
                    pageGrids={activePageGrids}
                    onSwitchDrawing={handleSwitchDrawingInAnnotationsCb}
                    onGoToProject={handleGoToProject}
                    onReplaceDrawingDimensions={handleReplaceDrawingDimensions}
                    onAddAnnotationRow={handleAddAnnotationRow}
                    onInsertAnnotationRows={handleInsertAnnotationRows}
                    onDuplicateRows={handleDuplicateDimensions}
                    onDeleteRows={handleDeleteDimensionsBatchCb}
                    onLocateOnDrawing={handleLocateAnnotationOnDrawing}
                    locateDimensionRequest={annotationsLocateRequest}
                    onNotify={showStatus}
                    restoreState={annotationsRestoreState}
                    onStateChange={handleAnnotationsStateChange}
                  />
                </div>
              </div>
            )}
              </div>
          </div>
              );
            })()}
          </div>
        )}
      </div>

      {fileDropOverlay && (
        <div
          className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-surface-chrome/75 p-6 backdrop-blur-xs"
          aria-live="polite"
        >
          <div
            className={`flex w-full max-w-md flex-col items-center gap-3 rounded-xl border-2 border-dashed bg-surface-chrome/95 px-6 py-7 text-center shadow-2xl ${
              fileDropOverlay.kind === "valid"
                ? "border-accent-selection"
                : "border-accent-danger"
            }`}
          >
            <div
              className={`flex h-12 w-12 items-center justify-center rounded-full ${
                fileDropOverlay.kind === "valid"
                  ? "bg-accent-selection/15 text-accent-selection"
                  : "bg-accent-danger/15 text-accent-danger"
              }`}
            >
              {fileDropOverlay.kind === "valid" ? (
                <FolderOpen className="h-6 w-6" />
              ) : (
                <FileWarning className="h-6 w-6" />
              )}
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-ink-primary">
                {fileDropOverlay.kind === "valid"
                  ? t("app.dropProjectTitle")
                  : t("app.dropProjectUnsupportedTitle")}
              </div>
              <div
                className={`truncate font-mono text-xs ${
                  fileDropOverlay.kind === "valid"
                    ? "text-ink-primary"
                    : "text-ink-secondary"
                }`}
              >
                {fileDropOverlay.kind === "valid"
                  ? fileDropOverlay.filename
                  : fileDropOverlay.firstFilename}
              </div>
              <div className="text-xs text-ink-muted">
                {fileDropOverlay.kind === "valid"
                  ? t("app.dropProjectHint")
                  : t("app.dropProjectUnsupportedDesc")}
              </div>
            </div>
          </div>
        </div>
      )}

      <PreferencesModal
        open={preferencesOpen}
        settings={appSettings}
        onUpdateSettings={handleUpdateAppSettings}
        mcpStatus={mcpStatus}
        onApplyMcpSettings={handleApplyMcpSettings}
        onClose={() => setPreferencesOpen(false)}
      />

      <AboutModal
        open={aboutModalMode !== null}
        initialMode={aboutModalMode ?? "about"}
        receivePreReleases={appSettings.receivePreReleases}
        updateState={updateState}
        onCheckForUpdates={handleCheckForUpdates}
        onDownloadUpdate={handleDownloadUpdate}
        onInstallUpdate={handleInstallUpdate}
        onOpenPreferences={() => setPreferencesOpen(true)}
        onClose={() => setAboutModalMode(null)}
      />

      <ProjectLockModal
        conflict={pendingLockConflict}
        busy={isForceUnlocking}
        onCancel={() => setPendingLockConflict(null)}
        onForceUnlock={() => void handleForceUnlockOpen()}
      />

      <ProjectPasswordModal
        state={passwordModalState}
        isEncrypted={isProjectEncrypted}
        isSubmitting={isPasswordSubmitting}
        onClose={() => setPasswordModalState(null)}
        onUnlockSubmit={async (password) => {
          if (passwordModalState?.mode !== "unlock") return;
          setIsPasswordSubmitting(true);
          try {
            await openProjectFromPath(passwordModalState.path, {
              forceUnlock: passwordModalState.forceUnlock,
              password,
            });
          } finally {
            setIsPasswordSubmitting(false);
          }
        }}
        onSetOrChangePassword={async ({ currentPassword, newPassword }) => {
          setIsPasswordSubmitting(true);
          try {
            const encrypted = await setProjectPassword({
              path: projectFilePath,
              currentPassword,
              newPassword,
            });
            setIsProjectEncrypted(encrypted);
            setPasswordModalState(null);
            return null;
          } catch (err) {
            return parseQonePasswordError(err) === "wrong_password"
              ? t("security.wrongPassword")
              : err instanceof Error
                ? err.message
                : String(err);
          } finally {
            setIsPasswordSubmitting(false);
          }
        }}
        onRemovePassword={async (currentPassword) => {
          setIsPasswordSubmitting(true);
          try {
            const encrypted = await setProjectPassword({
              path: projectFilePath,
              currentPassword,
              newPassword: null,
            });
            setIsProjectEncrypted(encrypted);
            setPasswordModalState(null);
            return null;
          } catch (err) {
            return parseQonePasswordError(err) === "wrong_password"
              ? t("security.wrongPassword")
              : err instanceof Error
                ? err.message
                : String(err);
          } finally {
            setIsPasswordSubmitting(false);
          }
        }}
      />

      <ServerConnectModal
        open={serverConnectOpen}
        savedServers={appSettings.savedServers}
        onSaveServers={async (next) => {
          setAppSettings((prev) => ({ ...prev, savedServers: next }));
          await saveAppSettings({ savedServers: next });
        }}
        onOpenRemoteProject={handleOpenRemoteProject}
        onClose={() => setServerConnectOpen(false)}
      />

      <ServerFingerprintMismatchModal
        open={Boolean(pendingRecentFingerprintMismatch)}
        expectedFingerprint={
          pendingRecentFingerprintMismatch?.expectedFingerprint ?? ""
        }
        actualFingerprint={
          pendingRecentFingerprintMismatch?.actualFingerprint ?? ""
        }
        busy={retryingRecentFingerprint}
        onClose={() => setPendingRecentFingerprintMismatch(null)}
        onConfirm={() => {
          if (!pendingRecentFingerprintMismatch) return;
          const { entry, conn, actualFingerprint } =
            pendingRecentFingerprintMismatch;
          const updatedConn: SavedServerConnection = {
            ...conn,
            pinnedFingerprint: actualFingerprint,
          };
          const nextList = appSettings.savedServers.some(
            (s) => s.id === updatedConn.id,
          )
            ? appSettings.savedServers.map((s) =>
                s.id === updatedConn.id ? updatedConn : s,
              )
            : [updatedConn, ...appSettings.savedServers];
          setRetryingRecentFingerprint(true);
          setAppSettings((prev) => ({ ...prev, savedServers: nextList }));
          void (async () => {
            try {
              await saveAppSettings({ savedServers: nextList });
              invalidateServerClientCache(conn.id);
              setPendingRecentFingerprintMismatch(null);
              if (!entry.projectId) return;
              const ctx = await connectAndResolveRemoteProject(
                updatedConn,
                entry.projectId,
              );
              await handleOpenRemoteProject(ctx);
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              showStatus(
                "error",
                t("app.recentRemoteOpenFailed", { error: msg }),
              );
            } finally {
              setRetryingRecentFingerprint(false);
            }
          })();
        }}
      />

      <AuditHistoryModal
        open={historyOpen}
        client={remoteSession?.client ?? null}
        projectId={remoteSession?.projectSummary.id ?? null}
        onClose={() => setHistoryOpen(false)}
      />

      <ResourceCollabModal
        open={Boolean(resourceCollabTarget)}
        client={remoteSession?.client ?? null}
        projectId={remoteSession?.projectSummary.id ?? null}
        resourceKind={resourceCollabTarget?.resourceKind ?? "annotset"}
        resourceId={resourceCollabTarget?.resourceId ?? null}
        resourceName={resourceCollabTarget?.resourceName ?? ""}
        onUpdated={() => {
          if (!remoteSession) return;
          void remoteSession.client
            .call<ServerProjectOutline>("project.outline", {
              projectId: remoteSession.projectSummary.id,
            })
            .then((res) => {
              if (res.status === 200 && res.result) {
                setRemotePartCaps(res.result.partCapabilities ?? {});
                setRemoteResourceRoles(res.result.resourceRoles ?? {});
              }
            });
        }}
        onClose={() => setResourceCollabTarget(null)}
      />

      <RemoteExportModal
        open={remoteExportOpen}
        client={remoteSession?.client ?? null}
        projectId={remoteSession?.projectSummary.id ?? null}
        projectName={remoteSession?.projectSummary.name ?? "project"}
        requirePassword={
          Boolean(remoteSession?.serverInfo.encryptedMode && !remoteSession?.user.isServerAdmin)
        }
        onClose={() => setRemoteExportOpen(false)}
      />

      {(() => {
        const promoteTarget = promoteDraftTargetId
          ? project?.drawings.find((d) => d.id === promoteDraftTargetId) ?? null
          : null;
        const ownerPart = promoteTarget
          ? project?.parts.find((p) => p.drawingIds.includes(promoteTarget.id)) ??
            null
          : null;
        const siblingDrawings =
          promoteTarget && ownerPart
            ? (project?.drawings.filter((d) =>
                ownerPart.drawingIds.includes(d.id),
              ) ?? [])
            : (project?.drawings ?? []);
        const verCheck = promoteTarget
          ? validateOfficialVersion({
              version: promoteDraftVersionInput,
              drawingId: promoteTarget.id,
              siblingDrawings,
            })
          : { ok: false as const, reason: "empty" as const };

        return (
          <Modal
            open={Boolean(promoteTarget)}
            onClose={() => {
              setPromoteDraftTargetId(null);
              setPromoteDraftVersionInput("");
            }}
            title={t("drawings.promoteModalTitle")}
            size="sm"
          >
            <div className="space-y-4 px-5 py-4 text-xs text-ink-secondary">
              <p className="leading-relaxed">
                {t("drawings.promoteModalDescription")}
              </p>
              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-ink-primary">
                  {t("drawings.promoteVersionLabel")}
                </label>
                <Input
                  autoFocus
                  value={promoteDraftVersionInput}
                  placeholder={t("drawings.promoteVersionPlaceholder")}
                  onChange={(e) => setPromoteDraftVersionInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter" && verCheck.ok) {
                      e.preventDefault();
                      void handleConfirmPromoteDraft();
                    }
                  }}
                  className="font-mono"
                />
                {!verCheck.ok && (
                  <p className="text-[11px] text-rose-400">
                    {verCheck.reason === "empty"
                      ? t("drawings.promoteVersionRequired")
                      : t("drawings.promoteVersionDuplicate")}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-border-subtle bg-surface-chrome/60 px-5 py-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setPromoteDraftTargetId(null);
                  setPromoteDraftVersionInput("");
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!verCheck.ok}
                onClick={() => void handleConfirmPromoteDraft()}
              >
                {t("drawings.promoteConfirmButton")}
              </Button>
            </div>
          </Modal>
        );
      })()}
        </div>
      </PdfDisplayProvider>
    </I18nProvider>
  );
}
