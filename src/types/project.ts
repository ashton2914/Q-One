export type DimensionUnit = string;

export type ActiveModule =
  | "project"
  | "drawing"
  | "simulation"
  | "metrology"
  | "measurement";

export type ToleranceAnalysisMethod =
  | "worst_case"
  | "rss"
  | "modified_rss"
  | "monte_carlo";

export type ToleranceDistributionType = "normal" | "uniform" | "triangular";

export type ToleranceSigmaSource = "manual" | "measurement";

export type ToleranceTaInputMode = "dimension" | "measurement" | "manual";

export type ToleranceMeasurementAggregation = "pooled" | "individual";

export interface ToleranceAnnotsetRef {
  partId: string;
  drawingId: string;
  annotsetId: string;
  dimensionId: string;
  partName?: string;
  drawingLabel?: string;
  annotsetName?: string;
  dimensionLabel?: string;
}

export interface ToleranceMeasurementRef {
  partId: string;
  datasetId: string;
  columnKey: string;
  datasetName?: string;
  useEmpiricalMean?: boolean;
}

export interface ToleranceTargetSpec {
  nominal?: string;
  upperTol?: string;
  lowerTol?: string;
  lsl?: string;
  usl?: string;
}

export interface ToleranceContributor {
  id: string;
  code?: string;
  name: string;
  sign: 1 | -1;
  sensitivity: number;
  meanShift?: number;
  nominal: string;
  upperTol: string;
  lowerTol: string;
  distribution: ToleranceDistributionType;
  sigmaSource: ToleranceSigmaSource;
  taInputMode?: ToleranceTaInputMode;
  manualTolBand?: string;
  manualSigma: number;
  annotsetRef?: ToleranceAnnotsetRef | null;
  measurementRef?: ToleranceMeasurementRef | null;
  measurementRefs?: ToleranceMeasurementRef[];
  measurementAggregation?: ToleranceMeasurementAggregation;
  notes?: string;
}

export interface ToleranceAnalysisCase {
  id: string;
  targetId?: string;
  description?: string;
  method: ToleranceAnalysisMethod;
  targetSigma: number;
  modifiedRssFactor: number;
  monteCarloSamples: number;
  monteCarloSeed: number;
  targetSpec?: ToleranceTargetSpec | null;
  targetAnnotsetRef?: ToleranceAnnotsetRef | null;
  contributors: ToleranceContributor[];
  notes?: string;
}

export interface ToleranceAnalysis {
  id: string;
  partId: string;
  kind?: "tolerance_analysis";
  name: string;
  unit: string;
  cases: ToleranceAnalysisCase[];
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
}

export type MetrologySubModule = "design" | "verify" | "analyze";

export type MetrologyOutputType = "variable" | "attribute";

export type MetrologyConstraintState = "free" | "restrict" | "constraint";

export type MetrologyChannel = "lab" | "gage";

export interface ProjectAssetEntry {
  id: string;
  filename: string;
  mimeType: string;
  archivePath: string;
}

export interface MetrologyStepMention {
  group: "mtd" | "annot";
  token: string;
  elementKind?: "point" | "line" | "circle" | "ellipse" | "plane" | "figure";
  elementId?: string;
  figureId?: string;
  dimensionId?: string;
  annotTargetKind?: "dimension" | "point" | "pointGroup";
  pointGroupId?: string;
}

export interface MetrologyStep {
  id: string;
  text: string;
  mentions?: MetrologyStepMention[];
}

export interface MetrologyFigureFrame {
  /** Normalized [0..1] left X coordinate of the visible content region (may be <0 when zoomed out) */
  x0: number;
  /** Normalized [0..1] top Y coordinate of the visible content region (may be <0 when zoomed out) */
  y0: number;
  /** Normalized [0..1] right X coordinate of the visible content region (may be >1 when zoomed out) */
  x1: number;
  /** Normalized [0..1] bottom Y coordinate of the visible content region (may be >1 when zoomed out) */
  y1: number;
}

export interface MetrologyFigureView {
  zoomFactor: number;
  panX: number;
  panY: number;
  /** Pan X normalized by fixed-aspect stage width (panX / stageWidth) for resize/zoom-invariant framing */
  panXNorm?: number;
  /** Pan Y normalized by fixed-aspect stage height (panY / stageHeight) for resize/zoom-invariant framing */
  panYNorm?: number;
  /** Cached content aspect ratio (contentWidth / contentHeight) for viewport visibility checks */
  contentAspect?: number;
  /** Canonical normalized content bounds visible inside the stage for resize/UI-invariant framing */
  frame?: MetrologyFigureFrame;
}

export interface MetrologyPoint {
  id: string;
  name: string;
  /** Normalized [0..1] X coordinate within the figure content */
  x: number;
  /** Normalized [0..1] Y coordinate within the figure content */
  y: number;
  /** Optional ID of an existing non-reference MetrologyPoint in another figure of the same dimension entry */
  refPointId?: string;
  /** Optional ID of a drawing POINT annotation (Dimension.id) */
  refDrawingPointId?: string;
  /** Optional physical X coordinate */
  coordX?: string;
  /** Optional physical Y coordinate */
  coordY?: string;
  /** Optional physical Z coordinate */
  coordZ?: string;
  /** Optional point notes */
  notes?: string;
}

export type MetrologyLineConstructionKind =
  | "segment"
  | "fit_line"
  | "midline_lines"
  | "midline_points";

export interface MetrologyAuxLine {
  id: string;
  name: string;
  /** Normalized [0..1] start X coordinate */
  x1: number;
  /** Normalized [0..1] start Y coordinate */
  y1: number;
  /** Normalized [0..1] end X coordinate */
  x2: number;
  /** Normalized [0..1] end Y coordinate */
  y2: number;
  constructionKind?: MetrologyLineConstructionKind;
  sourcePointIds?: string[];
  sourceLineIds?: string[];
  startOffset?: number;
  endOffset?: number;
}

export interface MetrologyCircle {
  id: string;
  name: string;
  /** Normalized [0..1] center X coordinate */
  cx: number;
  /** Normalized [0..1] center Y coordinate */
  cy: number;
  /** Normalized [0..1] horizontal radius (accounts for content aspect ratio) */
  rx: number;
  /** Normalized [0..1] vertical radius (accounts for content aspect ratio) */
  ry: number;
  sourcePointIds?: string[];
}

export interface MetrologyEllipse {
  id: string;
  name: string;
  /** Normalized [0..1] center X coordinate */
  cx: number;
  /** Normalized [0..1] center Y coordinate */
  cy: number;
  /** Normalized [0..1] semi-major/minor X radius */
  rx: number;
  /** Normalized [0..1] semi-major/minor Y radius */
  ry: number;
  /** Rotation in degrees */
  rotationDeg: number;
  sourcePointIds?: string[];
}

export interface MetrologyPlaneVertex {
  x: number;
  y: number;
}

export interface MetrologyPlane {
  id: string;
  name: string;
  vertices: MetrologyPlaneVertex[];
  sourcePointIds?: string[];
}

export interface MetrologyFigure {
  id: string;
  title: string;
  sourceKind: "pdf" | "image";
  drawingId?: string | null;
  page?: number | null;
  assetId?: string | null;
  view: MetrologyFigureView;
  points: MetrologyPoint[];
  lines: MetrologyAuxLine[];
  circles?: MetrologyCircle[];
  ellipses?: MetrologyEllipse[];
  planes?: MetrologyPlane[];
  locked: boolean;
  needsReview?: boolean;
}

export interface MetrologyLabSpec {
  equipmentName: string;
  fixtureName: string;
  outputType?: MetrologyOutputType;
  constraintState?: MetrologyConstraintState;
  steps: MetrologyStep[];
}

export interface MetrologyGageSpec {
  gageName: string;
  fixtureName?: string;
  gageType?: string;
  inspectionFrequency?: string;
  outputType?: MetrologyOutputType;
  constraintState?: MetrologyConstraintState;
  steps: MetrologyStep[];
}

export interface MetrologyLabPlan extends MetrologyLabSpec {
  id: string;
  name: string;
  selected: boolean;
  figures?: MetrologyFigure[];
}

export interface MetrologyGagePlan extends MetrologyGageSpec {
  id: string;
  name: string;
  selected: boolean;
  figures?: MetrologyFigure[];
}

export type MetrologyMeasurementPlan = MetrologyLabPlan | MetrologyGagePlan;

export interface MetrologyGrrStudySettings {
  parts: number;
  operators: number;
  trials: number;
  /** Default 6 (6σ study variation) */
  studyVarMultiplier: number;
  /** Default 10 (%GRR <= 10% Pass) */
  passThresholdPct: number;
  /** Default 30 (%GRR <= 30% Marginal, > 30% Fail) */
  marginalThresholdPct: number;
}

export interface MetrologyArrStudySettings {
  parts: number;
  operators: number;
  trials: number;
  /** Default 90 (Agreement % >= 90% Pass) */
  passThresholdPct: number;
  /** Default 0.75 (Fleiss' Kappa >= 0.75 Pass) */
  kappaThreshold: number;
  /** Default 2 (Miss Rate β <= 2% Pass) */
  maxMissRatePct?: number;
  /** Default 5 (False Alarm Rate α <= 5% Pass) */
  maxFalseAlarmRatePct?: number;
}

export type MetrologyVerifyCellValue = string | boolean;

export interface MetrologyVerifyRow {
  id: string;
  part: string;
  operator: string;
  trial: string;
  /** Values keyed by MeasurementColumnSpec.key (e.g. `dim-1` or `dim-1#2`); booleans for ARR, numeric strings for GRR */
  values: Record<string, MetrologyVerifyCellValue>;
}

export interface MetrologyGrrStudy {
  settings: MetrologyGrrStudySettings;
  rows: MetrologyVerifyRow[];
}

export interface MetrologyArrStudy {
  settings: MetrologyArrStudySettings;
  /** Reference standard (true = OK, false = NG; legacy "OK"/"NG" strings accepted) per Part -> columnKey */
  standards: Record<string, Record<string, MetrologyVerifyCellValue>>;
  rows: MetrologyVerifyRow[];
}

export interface MetrologyVerifyData {
  grr?: {
    lab?: MetrologyGrrStudy;
    gage?: MetrologyGrrStudy;
  };
  arr?: {
    lab?: MetrologyArrStudy;
    gage?: MetrologyArrStudy;
  };
}

export interface MetrologyDimensionEntry {
  dimensionId: string;
  lab: MetrologyLabSpec;
  gage: MetrologyGageSpec;
  labPlans?: MetrologyLabPlan[];
  gagePlans?: MetrologyGagePlan[];
  labFigures: MetrologyFigure[];
  gageFigures: MetrologyFigure[];
  updatedAt?: string;
}

export interface MetrologyDesign {
  id: string;
  partId: string;
  drawingId: string;
  annotsetId: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
  /** Locking Design freezes specs/figures and unlocks Verify & Analyze */
  locked?: boolean;
  lockedAt?: string;
  /** Opt-in included dimension IDs; undefined = legacy design (shows all scoped dimensions) */
  includedDimensionIds?: string[];
  entries: Record<string, MetrologyDimensionEntry>;
  verify?: MetrologyVerifyData;
}

export type MeasurementType = "fai" | "cpk" | "general";

export type MeasurementRequirementInputMode = "text" | "numeric" | "boolean";

export interface MeasurementAttributeColumn {
  id: string;
  name: string;
}

export interface MeasurementSampleRow {
  id: string;
  /** Values for user-defined leading attribute columns, keyed by attributeColumn.id */
  attributes: Record<string, string>;
  /** Measured values keyed by MeasurementColumnSpec.key */
  values: Record<string, string>;
}

export interface MeasurementDataset {
  id: string;
  partId: string;
  drawingId: string;
  annotsetId: string;
  type: MeasurementType;
  name: string;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
  attributeColumns: MeasurementAttributeColumn[];
  rows: MeasurementSampleRow[];
  /** Per-dimension input mode overrides for requirement columns (defaults to "numeric") */
  requirementColumnModes?: Record<string, MeasurementRequirementInputMode>;
  /** Dimension IDs excluded from this dataset's active scope (omitted/empty = all included). Hides columns without deleting `rows[].values`. */
  excludedDimensionIds?: string[];
}

export type AnnotationKind =
  | "linear"
  | "gdt"
  | "requirement"
  | "note"
  | "datum"
  | "point";

export type GdtSymbol =
  | "flatness"
  | "straightness"
  | "circularity"
  | "cylindricity"
  | "profile_line"
  | "profile_surface"
  | "perpendicularity"
  | "angularity"
  | "parallelism"
  | "position"
  | "concentricity"
  | "symmetry"
  | "circular_runout"
  | "total_runout";

export type MaterialCondition = "" | "MMC" | "LMC" | "RFS";

export interface GdtDatumRef {
  datum: string;
  materialCondition: MaterialCondition;
}

export interface GdtSpec {
  symbol: GdtSymbol;
  diameterZone: boolean;
  tolerance: string;
  materialCondition: MaterialCondition;
  datums: GdtDatumRef[];
}

export interface PointSpec {
  x: string;
  y: string;
  z: string;
  datums: string[];
}

export interface MarkerPosition {
  drawingId: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Dimension {
  id: string;
  drawingId: string | null;
  /** Annotset within the drawing; defaults to the drawing's Selected annotset. */
  annotsetId?: string | null;
  /** Target/owning page for this annotation (persists across unmarked/redraw states) */
  page?: number | null;
  kind?: AnnotationKind;
  balloonNumber: number;
  dimensionType: string;
  name: string;
  quantity: number;
  nominal: string;
  upperTol: string;
  lowerTol: string;
  unit: DimensionUnit;
  notes: string;
  /** Input mode for `requirement` measurements (omitted = `"numeric"` default). */
  requirementInputMode?: MeasurementRequirementInputMode;
  gdt?: GdtSpec | null;
  point?: PointSpec | null;
  linkedPointIds?: string[];
  /**
   * Subsets of `linkedPointIds` that jointly define a single measurement feature
   * (e.g. 15 points defining 1 Flatness plane). Each non-empty set counts as 1
   * toward `quantity`, whereas ungrouped linked points each count as 1.
   */
  linkedPointSets?: LinkedPointSet[];
  linkedNoteIds?: string[];
  marker: MarkerPosition | null;
}

export interface LinkedPointSet {
  id: string;
  name?: string;
  pointIds: string[];
}

export interface Part {
  id: string;
  parentId: string | null;
  name: string;
  partNumber: string;
  notes: string;
  drawingIds: string[];
  latestDrawingId?: string | null;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export type DimensionReviewStatus =
  | "verified"
  | "suspicious"
  | "flagged"
  | "manual";

export interface DimensionReviewEntry {
  dimensionId: string;
  status: DimensionReviewStatus;
  /** Concise human-readable list of detected differences (empty when matched cleanly). */
  diffs: string[];
  /** Snapshot captured when marked as flagged, used to check whether the user modified it before closing. */
  flaggedSnapshot?: string;
}

export type DrawingAnnotsetMode =
  | "geometry"
  | "pages"
  | "grid"
  | "annotation"
  | "discussion";

export type GridRowDirection = "top_to_bottom" | "bottom_to_top";
export type GridColDirection = "left_to_right" | "right_to_left";

export interface PageGridBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PageGridConfig {
  /** 1-based page number */
  page: number;
  /** Sorted normalized [0..1] vertical divider X positions strictly inside bounds */
  xLines: number[];
  /** Sorted normalized [0..1] horizontal divider Y positions strictly inside bounds */
  yLines: number[];
  /** Optional outer grid bounds [0..1]; defaults to { left: 0, right: 1, top: 0, bottom: 1 } */
  bounds?: PageGridBounds | null;
  /** Row lettering direction: "top_to_bottom" (A at top) or "bottom_to_top" (A at bottom) */
  rowDirection?: GridRowDirection;
  /** Column numbering direction: "left_to_right" (1 at left) or "right_to_left" (1 at right) */
  colDirection?: GridColDirection;
  /** Optional custom row labels in visual top-to-bottom order (length = yLines.length + 1) */
  rowLabels?: string[];
  /** Optional custom column labels in visual left-to-right order (length = xLines.length + 1) */
  colLabels?: string[];
}

export type DiscussionMentionKind = "page" | "grid" | "annotation";

export interface DiscussionMention {
  /** Display token inserted into content, e.g. "@P1", "@P1-A1", "@#1" */
  token: string;
  kind: DiscussionMentionKind;
  page?: number;
  zone?: string;
  dimensionId?: string;
  label?: string;
}

export interface DiscussionComment {
  id: string;
  content: string;
  mentions?: DiscussionMention[];
  createdAt: string;
}

export type DiscussionStatus = "open" | "resolved";

export interface DiscussionThread {
  id: string;
  content: string;
  mentions?: DiscussionMention[];
  status: DiscussionStatus;
  createdAt: string;
  updatedAt?: string;
  resolvedAt?: string;
  comments: DiscussionComment[];
}

export interface Annotset {
  id: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
  /** Once locked, the annotset becomes an immutable read-only snapshot anchored by measurement datasets. */
  locked?: boolean;
  lockedAt?: string;
  /** Persisted Review tool results keyed by dimension ID. */
  reviewResults?: Record<string, DimensionReviewEntry>;
  /** Per-page engineering drawing grid definitions for this annotset. */
  pageGrids?: PageGridConfig[];
  /** Per-annotset issue discussion threads with @ mentions and comments. */
  discussions?: DiscussionThread[];
  /** Annotset-managed 3D saved views (locked together with the annotset). */
  savedViews?: Model3dSavedView[];
}

export interface Model3dCameraState {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov?: number;
  zoom?: number;
  projection?: "orthographic" | "perspective";
}

export interface Model3dPartTransform {
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

export interface Model3dSectionPlane {
  enabled: boolean;
  axis: "x" | "y" | "z" | "face";
  normal: [number, number, number];
  offset: number;
  flipped: boolean;
}

export interface Model3dSavedView {
  id: string;
  name: string;
  createdAt: string;
  camera: Model3dCameraState;
  hiddenNodeIds?: string[];
  explodeFactor?: number;
  partTransforms?: Record<string, Model3dPartTransform>;
  sectionPlane?: Model3dSectionPlane | null;
  displayMode?: "shaded-edges" | "shaded" | "wireframe" | "translucent";
  source?: "user" | "step";
}

export interface Model3dAttachment {
  filename: string;
  archivePath: string;
  format: string;
  fileSize: number;
  sha256?: string;
  qmeshArchivePath?: string | null;
  savedViews?: Model3dSavedView[];
  partColors?: Record<string, string>;
}

export type DrawingStatus = "official" | "draft";

export interface DraftSourceFile {
  /** Relative path within the draft workspace, e.g. "src/bracket.py" or "2d/bracket.dxf" */
  path: string;
  /** Language or format tag: "python-build123d" | "python-cadquery" | "openscad" | "dxf" | "json" | "markdown" | "other" */
  kind: string;
  /** Archive path inside .qone: "drafts/<drawingId>/<path>" */
  archivePath: string;
  sha256?: string;
  updatedAt: string;
}

export interface DraftRevisionSnapshot {
  id: string;
  createdAt: string;
  summary: string;
  actor: "ai" | "user";
  model3dSha256?: string | null;
  drawing2dSha256?: string | null;
}

export interface DraftWorkspace {
  /** Active engineering adapter id, e.g. "mcad_opensource" */
  adapterId?: string;
  /** Primary entry script/file path, e.g. "src/part.py" */
  entryPath?: string;
  /** Parametric source files persisted inside .qone */
  sources: DraftSourceFile[];
  /** Optional build/execution metadata (units, kernel version, last build status) */
  buildMetadata?: Record<string, string>;
  /** Bounded revision log (latest 50 entries) */
  revisions: DraftRevisionSnapshot[];
  /** Frozen read-only after Draft -> Official promotion */
  readOnly?: boolean;
}

export interface DrawingEntry {
  id: string;
  version?: string;
  filename: string;
  archivePath: string;
  pageCount: number;
  status?: DrawingStatus;
  draftWorkspace?: DraftWorkspace | null;
  annotsets?: Annotset[];
  latestAnnotsetId?: string | null;
  model3d?: Model3dAttachment | null;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface PointGroupCalibration {
  /** Normalized [0..1] X coordinate of the vertical X=0 reference line */
  xZero: number | null;
  /** Normalized [0..1] Y coordinate of the horizontal Y=0 reference line */
  yZero: number | null;
  /** Normalized [0..1] X coordinate of the calibration anchor point */
  anchorX: number | null;
  /** Normalized [0..1] Y coordinate of the calibration anchor point */
  anchorY: number | null;
  /** Real-world X value of the anchor relative to X=0 */
  anchorValX: string;
  /** Real-world Y value of the anchor relative to Y=0 */
  anchorValY: string;
}

export interface PointGroup {
  id: string;
  drawingId: string;
  /** Annotset within the drawing; defaults to the drawing's Selected annotset. */
  annotsetId?: string | null;
  page: number;
  name: string;
  pointIds: string[];
  collapsed?: boolean;
  /** Saved Point Entry tool calibration settings so the user can resume adding points */
  calibration?: PointGroupCalibration | null;
}

export interface PersistedWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PersistedMultiWindowState {
  hostBounds?: PersistedWindowBounds | null;
  tabsByModule?: Record<string, unknown[]>;
  activeTabIdByModule?: Record<string, string>;
  detachedModules?: Array<{
    module: string;
    bounds?: PersistedWindowBounds | null;
  }>;
  detachedTabs?: Array<{
    module: string;
    tabId: string;
    bounds?: PersistedWindowBounds | null;
  }>;
  partWindows?: Array<{
    partId: string;
    bounds?: PersistedWindowBounds | null;
  }>;
}

export interface ProjectWorkspaceState {
  activeModule?: ActiveModule;
  selectedPartId?: string | null;
  activePartId?: string | null;
  activeDrawingId?: string | null;
  activeAnnotsetId?: string | null;
  drawingSidebarView?: "drawings" | "dimensions";
  drawingAnnotsetMode?: DrawingAnnotsetMode;
  drawingSortMode?: "custom" | "alpha_asc" | "alpha_desc";
  expandedDrawingIds?: string[];
  pdfZoom?: number | null;
  pdfScrollLeft?: number | null;
  pdfScrollTop?: number | null;
  pdfCurrentPage?: number | null;
  dimensionSidebarScrollTop?: number | null;
  projectCanvasZoom?: number | null;
  projectCanvasScrollLeft?: number | null;
  projectCanvasScrollTop?: number | null;
  annotationsMode?: "view" | "edit";
  annotationsCategory?: string;
  annotationsScrollTop?: number | null;
  annotationsSearchQuery?: string;
  annotationsEditScrollLeft?: number | null;
  annotationsEditScrollTop?: number | null;
  annotationsColWidths?: Record<string, number>;
  activeMeasurementDatasetId?: string | null;
  measurementKindTab?: string;
  measurementScrollLeft?: number | null;
  measurementScrollTop?: number | null;
  activeMetrologyDesignId?: string | null;
  activeMetrologySubModule?: MetrologySubModule;
  activeMetrologyDimensionId?: string | null;
  metrologySidebarView?: "designs" | "detail";
  activeSimulationAnalysisId?: string | null;
  multiWindow?: PersistedMultiWindowState | null;
}

export interface ProjectData {
  schemaVersion: number;
  projectId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  parts: Part[];
  drawings: DrawingEntry[];
  dimensions: Dimension[];
  pointGroups?: PointGroup[];
  measurements?: MeasurementDataset[];
  assets?: ProjectAssetEntry[];
  metrologyDesigns?: MetrologyDesign[];
  toleranceAnalyses?: ToleranceAnalysis[];
  /** Persisted UI/viewport state so reopening the .qone restores the exact last session view. */
  workspaceState?: ProjectWorkspaceState | null;
}

export interface ImportedPdfPayload {
  drawingId: string;
  filename: string;
  pdfBytes: Uint8Array;
}

export interface OpenedProjectPayload {
  project: ProjectData;
  activeDrawingId: string | null;
  pdfBytes: Uint8Array | null;
  isEncrypted?: boolean;
}
