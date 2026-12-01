export type DimensionUnit = "" | "mm" | "in" | "deg";

export type ActiveModule = "project" | "drawing" | "annotations" | "measurement";

export type MeasurementType = "fai" | "cpk" | "general";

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
  annotationRevisionId: string;
  type: MeasurementType;
  name: string;
  createdAt: string;
  updatedAt?: string;
  attributeColumns: MeasurementAttributeColumn[];
  rows: MeasurementSampleRow[];
}

export type AnnotationKind =
  | "linear"
  | "gdt"
  | "non_dimensional"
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
  /** Annotation revision (copy) within the drawing; defaults to the drawing's Latest revision. */
  annotationRevisionId?: string | null;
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
  revision: string;
  notes: string;
  drawingIds: string[];
  latestDrawingId?: string | null;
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

export interface AnnotationRevision {
  id: string;
  name: string;
  createdAt: string;
  updatedAt?: string;
  /** Once locked, the review becomes an immutable read-only snapshot anchored by measurement datasets. */
  locked?: boolean;
  lockedAt?: string;
  /** Persisted Review tool results keyed by dimension ID. */
  reviewResults?: Record<string, DimensionReviewEntry>;
}

export interface DrawingEntry {
  id: string;
  version?: string;
  filename: string;
  archivePath: string;
  pageCount: number;
  annotationRevisions?: AnnotationRevision[];
  latestAnnotationRevisionId?: string | null;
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
  /** Annotation revision (copy) within the drawing; defaults to the drawing's Latest revision. */
  annotationRevisionId?: string | null;
  page: number;
  name: string;
  pointIds: string[];
  collapsed?: boolean;
  /** Saved Point Entry tool calibration settings so the user can resume adding points */
  calibration?: PointGroupCalibration | null;
}

export interface ProjectWorkspaceState {
  activeModule?: ActiveModule;
  activePartId?: string | null;
  activeDrawingId?: string | null;
  activeAnnotationRevisionId?: string | null;
  drawingSidebarView?: "drawings" | "dimensions";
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
  activeMeasurementDatasetId?: string | null;
  measurementKindTab?: string;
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
}
