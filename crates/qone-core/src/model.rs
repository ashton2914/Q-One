use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const CURRENT_SCHEMA_VERSION: u32 = 1;

fn default_marker_width() -> f64 {
    0.04
}

fn default_marker_height() -> f64 {
    0.025
}

fn default_quantity() -> u32 {
    1
}

fn default_annotation_kind() -> String {
    "linear".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GdtDatumRef {
    #[serde(default)]
    pub datum: String,
    #[serde(default)]
    pub material_condition: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GdtSpec {
    #[serde(default)]
    pub symbol: String,
    #[serde(default)]
    pub diameter_zone: bool,
    #[serde(default)]
    pub tolerance: String,
    #[serde(default)]
    pub material_condition: String,
    #[serde(default)]
    pub datums: Vec<GdtDatumRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PointSpec {
    #[serde(default)]
    pub x: String,
    #[serde(default)]
    pub y: String,
    #[serde(default)]
    pub z: String,
    #[serde(default)]
    pub datums: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MarkerPosition {
    pub drawing_id: String,
    pub page: u32,
    pub x: f64,
    pub y: f64,
    #[serde(default = "default_marker_width")]
    pub width: f64,
    #[serde(default = "default_marker_height")]
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LinkedPointSet {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default)]
    pub point_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Dimension {
    pub id: String,
    #[serde(default)]
    pub drawing_id: Option<String>,
    #[serde(default, alias = "annotationRevisionId")]
    pub annotset_id: Option<String>,
    #[serde(default)]
    pub page: Option<u32>,
    #[serde(default = "default_annotation_kind")]
    pub kind: String,
    #[serde(default)]
    pub balloon_number: u32,
    #[serde(default)]
    pub dimension_type: String,
    pub name: String,
    #[serde(default = "default_quantity")]
    pub quantity: u32,
    pub nominal: String,
    pub upper_tol: String,
    pub lower_tol: String,
    pub unit: String,
    pub notes: String,
    #[serde(default, alias = "nonDimInputMode", skip_serializing_if = "Option::is_none")]
    pub requirement_input_mode: Option<String>,
    #[serde(default)]
    pub gdt: Option<GdtSpec>,
    #[serde(default)]
    pub point: Option<PointSpec>,
    #[serde(default)]
    pub linked_point_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub linked_point_sets: Vec<LinkedPointSet>,
    #[serde(default)]
    pub linked_note_ids: Vec<String>,
    pub marker: Option<MarkerPosition>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub part_number: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub drawing_ids: Vec<String>,
    #[serde(default)]
    pub latest_drawing_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DimensionReviewEntry {
    pub dimension_id: String,
    pub status: String,
    #[serde(default)]
    pub diffs: Vec<String>,
    #[serde(default)]
    pub flagged_snapshot: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PageGridBounds {
    pub left: f64,
    pub right: f64,
    pub top: f64,
    pub bottom: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PageGridConfig {
    pub page: u32,
    #[serde(default)]
    pub x_lines: Vec<f64>,
    #[serde(default)]
    pub y_lines: Vec<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bounds: Option<PageGridBounds>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub row_direction: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub col_direction: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub row_labels: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub col_labels: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiscussionMention {
    pub token: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zone: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dimension_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiscussionComment {
    pub id: String,
    pub content: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub mentions: Vec<DiscussionMention>,
    pub created_at: String,
}

fn default_discussion_status() -> String {
    "open".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiscussionThread {
    pub id: String,
    pub content: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub mentions: Vec<DiscussionMention>,
    #[serde(default = "default_discussion_status")]
    pub status: String,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_at: Option<String>,
    #[serde(default)]
    pub comments: Vec<DiscussionComment>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Annotset {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_by: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub locked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked_at: Option<String>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub review_results: HashMap<String, DimensionReviewEntry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub page_grids: Vec<PageGridConfig>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub discussions: Vec<DiscussionThread>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub saved_views: Vec<Model3dSavedView>,
}

fn is_false(v: &bool) -> bool {
    !*v
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Model3dCameraState {
    pub position: [f64; 3],
    pub target: [f64; 3],
    pub up: [f64; 3],
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fov: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zoom: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub projection: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Model3dPartTransform {
    pub position: [f64; 3],
    pub quaternion: [f64; 4],
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Model3dSectionPlane {
    pub enabled: bool,
    pub axis: String,
    pub normal: [f64; 3],
    pub offset: f64,
    pub flipped: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Model3dSavedView {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub camera: Model3dCameraState,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hidden_node_ids: Vec<String>,
    #[serde(default)]
    pub explode_factor: f64,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub part_transforms: HashMap<String, Model3dPartTransform>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub section_plane: Option<Model3dSectionPlane>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Model3dAttachment {
    pub filename: String,
    pub archive_path: String,
    pub format: String,
    pub file_size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub qmesh_archive_path: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub saved_views: Vec<Model3dSavedView>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum DrawingStatus {
    #[default]
    Official,
    Draft,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DraftSourceFile {
    pub path: String,
    pub kind: String,
    pub archive_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DraftRevisionSnapshot {
    pub id: String,
    pub created_at: String,
    pub summary: String,
    pub actor: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model3d_sha256: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub drawing2d_sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct DraftWorkspace {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adapter_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry_path: Option<String>,
    #[serde(default)]
    pub sources: Vec<DraftSourceFile>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub build_metadata: Option<std::collections::HashMap<String, String>>,
    #[serde(default)]
    pub revisions: Vec<DraftRevisionSnapshot>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read_only: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DrawingEntry {
    pub id: String,
    #[serde(default)]
    pub version: String,
    pub filename: String,
    pub archive_path: String,
    pub page_count: u32,
    #[serde(default)]
    pub status: DrawingStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub draft_workspace: Option<DraftWorkspace>,
    #[serde(default, alias = "annotationRevisions")]
    pub annotsets: Vec<Annotset>,
    #[serde(default, alias = "latestAnnotationRevisionId")]
    pub latest_annotset_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model3d: Option<Model3dAttachment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PointGroupCalibration {
    #[serde(default)]
    pub x_zero: Option<f64>,
    #[serde(default)]
    pub y_zero: Option<f64>,
    #[serde(default)]
    pub anchor_x: Option<f64>,
    #[serde(default)]
    pub anchor_y: Option<f64>,
    #[serde(default)]
    pub anchor_val_x: String,
    #[serde(default)]
    pub anchor_val_y: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PointGroup {
    pub id: String,
    pub drawing_id: String,
    #[serde(default, alias = "annotationRevisionId")]
    pub annotset_id: Option<String>,
    pub page: u32,
    pub name: String,
    #[serde(default)]
    pub point_ids: Vec<String>,
    #[serde(default)]
    pub collapsed: bool,
    #[serde(default)]
    pub calibration: Option<PointGroupCalibration>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MeasurementAttributeColumn {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MeasurementSampleRow {
    pub id: String,
    #[serde(default)]
    pub attributes: HashMap<String, String>,
    #[serde(default)]
    pub values: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MeasurementDataset {
    pub id: String,
    pub part_id: String,
    pub drawing_id: String,
    #[serde(alias = "annotationRevisionId")]
    pub annotset_id: String,
    #[serde(rename = "type")]
    pub dataset_type: String,
    pub name: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_by: Option<String>,
    #[serde(default)]
    pub attribute_columns: Vec<MeasurementAttributeColumn>,
    #[serde(default)]
    pub rows: Vec<MeasurementSampleRow>,
    #[serde(default, alias = "nonDimColumnModes", skip_serializing_if = "HashMap::is_empty")]
    pub requirement_column_modes: HashMap<String, String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub excluded_dimension_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ProjectWorkspaceState {
    pub active_module: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selected_part_id: Option<String>,
    pub active_part_id: Option<String>,
    pub active_drawing_id: Option<String>,
    #[serde(alias = "activeAnnotationRevisionId")]
    pub active_annotset_id: Option<String>,
    pub drawing_sidebar_view: Option<String>,
    #[serde(alias = "drawingReviewMode")]
    pub drawing_annotset_mode: Option<String>,
    pub drawing_sort_mode: Option<String>,
    #[serde(default)]
    pub expanded_drawing_ids: Vec<String>,
    pub pdf_zoom: Option<f64>,
    pub pdf_scroll_left: Option<f64>,
    pub pdf_scroll_top: Option<f64>,
    pub pdf_current_page: Option<u32>,
    pub dimension_sidebar_scroll_top: Option<f64>,
    pub project_canvas_zoom: Option<f64>,
    pub project_canvas_scroll_left: Option<f64>,
    pub project_canvas_scroll_top: Option<f64>,
    pub annotations_mode: Option<String>,
    pub annotations_category: Option<String>,
    pub annotations_scroll_top: Option<f64>,
    pub active_measurement_dataset_id: Option<String>,
    pub measurement_kind_tab: Option<String>,
    #[serde(default)]
    pub measurement_scroll_left: Option<f64>,
    #[serde(default)]
    pub measurement_scroll_top: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_metrology_design_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_metrology_sub_module: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_metrology_dimension_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_simulation_analysis_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAssetEntry {
    pub id: String,
    pub filename: String,
    pub mime_type: String,
    pub archive_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyStepMention {
    pub group: String,
    pub token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element_kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub figure_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub annot_target_kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dimension_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub point_group_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyStep {
    pub id: String,
    #[serde(default)]
    pub text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub mentions: Vec<MetrologyStepMention>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyFigureFrame {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyFigureView {
    pub zoom_factor: f64,
    pub pan_x: f64,
    pub pan_y: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pan_x_norm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pan_y_norm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content_aspect: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub frame: Option<MetrologyFigureFrame>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyPoint {
    pub id: String,
    pub name: String,
    pub x: f64,
    pub y: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ref_point_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ref_drawing_point_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coord_x: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coord_y: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coord_z: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyAuxLine {
    pub id: String,
    pub name: String,
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub construction_kind: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub source_point_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub source_line_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_offset: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_offset: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyCircle {
    pub id: String,
    pub name: String,
    pub cx: f64,
    pub cy: f64,
    pub rx: f64,
    pub ry: f64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub source_point_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyEllipse {
    pub id: String,
    pub name: String,
    pub cx: f64,
    pub cy: f64,
    pub rx: f64,
    pub ry: f64,
    pub rotation_deg: f64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub source_point_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyPlaneVertex {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyPlane {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub vertices: Vec<MetrologyPlaneVertex>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub source_point_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyFigure {
    pub id: String,
    #[serde(default)]
    pub title: String,
    pub source_kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub drawing_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<String>,
    pub view: MetrologyFigureView,
    #[serde(default)]
    pub points: Vec<MetrologyPoint>,
    #[serde(default)]
    pub lines: Vec<MetrologyAuxLine>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub circles: Vec<MetrologyCircle>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ellipses: Vec<MetrologyEllipse>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub planes: Vec<MetrologyPlane>,
    #[serde(default)]
    pub locked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub needs_review: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyLabSpec {
    #[serde(default)]
    pub equipment_name: String,
    #[serde(default)]
    pub fixture_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub constraint_state: Option<String>,
    #[serde(default)]
    pub steps: Vec<MetrologyStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyGageSpec {
    #[serde(default)]
    pub gage_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fixture_name: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub gage_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inspection_frequency: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub constraint_state: Option<String>,
    #[serde(default)]
    pub steps: Vec<MetrologyStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyLabPlan {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub selected: bool,
    #[serde(default)]
    pub equipment_name: String,
    #[serde(default)]
    pub fixture_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub constraint_state: Option<String>,
    #[serde(default)]
    pub steps: Vec<MetrologyStep>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub figures: Option<Vec<MetrologyFigure>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyGagePlan {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub selected: bool,
    #[serde(default)]
    pub gage_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fixture_name: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub gage_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inspection_frequency: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub constraint_state: Option<String>,
    #[serde(default)]
    pub steps: Vec<MetrologyStep>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub figures: Option<Vec<MetrologyFigure>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyGrrStudySettings {
    pub parts: u32,
    pub operators: u32,
    pub trials: u32,
    pub study_var_multiplier: f64,
    pub pass_threshold_pct: f64,
    pub marginal_threshold_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyArrStudySettings {
    pub parts: u32,
    pub operators: u32,
    pub trials: u32,
    pub pass_threshold_pct: f64,
    pub kappa_threshold: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_miss_rate_pct: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_false_alarm_rate_pct: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum MetrologyCellValue {
    Bool(bool),
    Text(String),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyVerifyRow {
    pub id: String,
    #[serde(default)]
    pub part: String,
    #[serde(default)]
    pub operator: String,
    #[serde(default)]
    pub trial: String,
    #[serde(default)]
    pub values: HashMap<String, MetrologyCellValue>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyGrrStudy {
    pub settings: MetrologyGrrStudySettings,
    #[serde(default)]
    pub rows: Vec<MetrologyVerifyRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyArrStudy {
    pub settings: MetrologyArrStudySettings,
    #[serde(default)]
    pub standards: HashMap<String, HashMap<String, MetrologyCellValue>>,
    #[serde(default)]
    pub rows: Vec<MetrologyVerifyRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyVerifyChannelGrr {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lab: Option<MetrologyGrrStudy>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gage: Option<MetrologyGrrStudy>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyVerifyChannelArr {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lab: Option<MetrologyArrStudy>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gage: Option<MetrologyArrStudy>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyVerifyData {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grr: Option<MetrologyVerifyChannelGrr>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub arr: Option<MetrologyVerifyChannelArr>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyDimensionEntry {
    pub dimension_id: String,
    #[serde(default)]
    pub lab: MetrologyLabSpec,
    #[serde(default)]
    pub gage: MetrologyGageSpec,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lab_plans: Vec<MetrologyLabPlan>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub gage_plans: Vec<MetrologyGagePlan>,
    #[serde(default)]
    pub lab_figures: Vec<MetrologyFigure>,
    #[serde(default)]
    pub gage_figures: Vec<MetrologyFigure>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetrologyDesign {
    pub id: String,
    pub part_id: String,
    pub drawing_id: String,
    pub annotset_id: String,
    pub name: String,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub included_dimension_ids: Option<Vec<String>>,
    #[serde(default)]
    pub entries: HashMap<String, MetrologyDimensionEntry>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verify: Option<MetrologyVerifyData>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToleranceAnnotsetRef {
    pub part_id: String,
    pub drawing_id: String,
    pub annotset_id: String,
    pub dimension_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub drawing_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub annotset_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dimension_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToleranceMeasurementRef {
    pub part_id: String,
    pub dataset_id: String,
    pub column_key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dataset_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub use_empirical_mean: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToleranceTargetSpec {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nominal: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upper_tol: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lower_tol: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lsl: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usl: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToleranceContributor {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    #[serde(default)]
    pub name: String,
    pub sign: i8,
    pub sensitivity: f64,
    #[serde(default)]
    pub mean_shift: f64,
    #[serde(default)]
    pub nominal: String,
    #[serde(default)]
    pub upper_tol: String,
    #[serde(default)]
    pub lower_tol: String,
    #[serde(default)]
    pub distribution: String,
    #[serde(default)]
    pub sigma_source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ta_input_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manual_tol_band: Option<String>,
    pub manual_sigma: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub annotset_ref: Option<ToleranceAnnotsetRef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub measurement_ref: Option<ToleranceMeasurementRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub measurement_refs: Vec<ToleranceMeasurementRef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub measurement_aggregation: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToleranceAnalysisCase {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub method: String,
    pub target_sigma: f64,
    pub modified_rss_factor: f64,
    pub monte_carlo_samples: u32,
    pub monte_carlo_seed: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_spec: Option<ToleranceTargetSpec>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_annotset_ref: Option<ToleranceAnnotsetRef>,
    #[serde(default)]
    pub contributors: Vec<ToleranceContributor>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ToleranceAnalysis {
    pub id: String,
    pub part_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    pub name: String,
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub cases: Vec<ToleranceAnalysisCase>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectData {
    pub schema_version: u32,
    pub project_id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub parts: Vec<Part>,
    pub drawings: Vec<DrawingEntry>,
    pub dimensions: Vec<Dimension>,
    #[serde(default)]
    pub point_groups: Vec<PointGroup>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub measurements: Vec<MeasurementDataset>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub assets: Vec<ProjectAssetEntry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub metrology_designs: Vec<MetrologyDesign>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tolerance_analyses: Vec<ToleranceAnalysis>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_state: Option<ProjectWorkspaceState>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_legacy_part_and_drawing_without_collab_metadata_and_roundtrips_with_metadata() {
        let legacy_part = r#"{"id":"p1","parentId":null,"name":"Body","partNumber":"PN-1","revision":"A","notes":"","drawingIds":[]}"#;
        let part: Part = serde_json::from_str(legacy_part).expect("legacy part should deserialize");
        assert_eq!(part.created_by, None);
        assert_eq!(part.updated_by, None);

        let mut stamped = part.clone();
        stamped.created_by = Some("alice".to_string());
        stamped.created_at = Some("2026-12-14T00:00:00Z".to_string());
        let json = serde_json::to_string(&stamped).unwrap();
        assert!(json.contains("\"createdBy\":\"alice\""));
        assert!(!json.contains("\"updatedBy\""));

        let legacy_drawing = r#"{"id":"d1","version":"A","filename":"a.pdf","archivePath":"drawings/d1.pdf","pageCount":1,"annotsets":[]}"#;
        let drawing: DrawingEntry =
            serde_json::from_str(legacy_drawing).expect("legacy drawing should deserialize");
        assert_eq!(drawing.created_by, None);
        assert_eq!(drawing.updated_at, None);
    }

    #[test]
    fn roundtrips_metrology_plan_figures_and_gage_fixture_name() {
        let raw = r#"{
            "dimensionId": "dim-1",
            "lab": {"equipmentName": "CMM", "fixtureName": "F-1", "steps": []},
            "gage": {"gageName": "Pin", "fixtureName": "GF-1", "steps": []},
            "labPlans": [
                {"id": "lp-1", "name": "Plan A", "selected": true, "equipmentName": "CMM", "fixtureName": "F-1", "steps": [], "figures": []},
                {"id": "lp-2", "name": "Plan B", "selected": false, "equipmentName": "CMM", "fixtureName": "F-2", "steps": [], "figures": [
                    {"id": "fig-1", "title": "View 1", "sourceKind": "pdf", "drawingId": "drw-1", "page": 1, "view": {"zoomFactor": 1.0, "panX": 0.0, "panY": 0.0}, "points": [], "lines": [], "locked": false}
                ]},
                {"id": "lp-legacy", "name": "Legacy", "selected": false, "equipmentName": "CMM", "fixtureName": "", "steps": []}
            ],
            "gagePlans": [
                {"id": "gp-1", "name": "Gage A", "selected": true, "gageName": "Pin", "fixtureName": "GF-2", "steps": [], "figures": []}
            ],
            "labFigures": [],
            "gageFigures": []
        }"#;

        let entry: MetrologyDimensionEntry =
            serde_json::from_str(raw).expect("entry should deserialize");
        assert_eq!(entry.gage.fixture_name.as_deref(), Some("GF-1"));
        assert_eq!(entry.lab_plans[0].figures.as_ref().map(|v| v.len()), Some(0));
        assert_eq!(entry.lab_plans[1].figures.as_ref().map(|v| v.len()), Some(1));
        assert_eq!(entry.lab_plans[2].figures, None);
        assert_eq!(entry.gage_plans[0].fixture_name.as_deref(), Some("GF-2"));
        assert_eq!(entry.gage_plans[0].figures.as_ref().map(|v| v.len()), Some(0));

        let roundtripped: MetrologyDimensionEntry =
            serde_json::from_str(&serde_json::to_string(&entry).unwrap()).unwrap();
        assert_eq!(roundtripped, entry);
    }

    #[test]
    fn roundtrips_metrology_point_coords_notes_and_planes() {
        let raw = r#"{
            "id": "fig-plane",
            "title": "Top View",
            "sourceKind": "image",
            "assetId": "ast-1",
            "view": {"zoomFactor": 1.0, "panX": 0.0, "panY": 0.0},
            "points": [
                {"id": "p1", "name": "P1", "x": 0.1, "y": 0.2, "coordX": "10.5", "coordY": "20.0", "coordZ": "0.0", "notes": "Datum A"},
                {"id": "p2", "name": "P2", "x": 0.5, "y": 0.2},
                {"id": "p3", "name": "P3", "x": 0.5, "y": 0.6}
            ],
            "lines": [],
            "planes": [
                {"id": "pl1", "name": "PL1", "vertices": [{"x": 0.1, "y": 0.2}, {"x": 0.5, "y": 0.2}, {"x": 0.5, "y": 0.6}], "sourcePointIds": ["p1", "p2", "p3"]}
            ],
            "locked": false
        }"#;

        let fig: MetrologyFigure =
            serde_json::from_str(raw).expect("figure with planes and xyz/notes should deserialize");
        assert_eq!(fig.points[0].coord_x.as_deref(), Some("10.5"));
        assert_eq!(fig.points[0].coord_y.as_deref(), Some("20.0"));
        assert_eq!(fig.points[0].coord_z.as_deref(), Some("0.0"));
        assert_eq!(fig.points[0].notes.as_deref(), Some("Datum A"));
        assert_eq!(fig.points[1].coord_x, None);
        assert_eq!(fig.planes.len(), 1);
        assert_eq!(fig.planes[0].vertices.len(), 3);
        assert_eq!(fig.planes[0].source_point_ids, vec!["p1", "p2", "p3"]);

        let roundtripped: MetrologyFigure =
            serde_json::from_str(&serde_json::to_string(&fig).unwrap()).unwrap();
        assert_eq!(roundtripped, fig);
    }

    #[test]
    fn legacy_drawing_entry_without_status_defaults_to_official() {
        let legacy_drawing = r#"{"id":"d1","version":"A","filename":"a.pdf","archivePath":"drawings/d1.pdf","pageCount":1,"annotsets":[]}"#;
        let drawing: DrawingEntry =
            serde_json::from_str(legacy_drawing).expect("legacy drawing should deserialize");
        assert_eq!(drawing.status, DrawingStatus::Official);
        assert_eq!(drawing.draft_workspace, None);

        let draft_json = r#"{
            "id":"d2",
            "version":"Draft 1",
            "filename":"",
            "archivePath":"",
            "pageCount":0,
            "status":"draft",
            "draftWorkspace":{
                "adapterId":"mcad_opensource",
                "entryPath":"src/bracket.py",
                "sources":[{
                    "path":"src/bracket.py",
                    "kind":"python-build123d",
                    "archivePath":"drafts/d2/src/bracket.py",
                    "updatedAt":"2026-12-28T00:00:00Z"
                }],
                "revisions":[{
                    "id":"rev-1",
                    "createdAt":"2026-12-28T00:00:00Z",
                    "summary":"Initial bracket",
                    "actor":"ai"
                }]
            }
        }"#;
        let draft: DrawingEntry =
            serde_json::from_str(draft_json).expect("draft drawing should deserialize");
        assert_eq!(draft.status, DrawingStatus::Draft);
        let ws = draft.draft_workspace.as_ref().unwrap();
        assert_eq!(ws.adapter_id.as_deref(), Some("mcad_opensource"));
        assert_eq!(ws.sources.len(), 1);
        assert_eq!(ws.revisions.len(), 1);
        let serialized = serde_json::to_string(&draft).unwrap();
        assert!(serialized.contains("\"status\":\"draft\""));
        assert!(serialized.contains("\"draftWorkspace\""));
    }

    #[test]
    fn roundtrips_tolerance_analysis_and_defaults_empty_for_legacy_project() {
        let legacy_project = r#"{
            "schemaVersion": 1,
            "projectId": "p-legacy",
            "name": "Legacy",
            "createdAt": "2026-01-01T00:00:00Z",
            "updatedAt": "2026-01-01T00:00:00Z",
            "parts": [],
            "drawings": [],
            "dimensions": []
        }"#;
        let parsed: ProjectData =
            serde_json::from_str(legacy_project).expect("legacy project should deserialize");
        assert!(parsed.tolerance_analyses.is_empty());

        let ta_json = r#"{
            "id": "ta-1",
            "partId": "part-1",
            "kind": "tolerance_analysis",
            "name": "Housing Stackup",
            "unit": "mm",
            "cases": [{
                "id": "case-1",
                "targetId": "G-01",
                "description": "Gap A",
                "method": "rss",
                "targetSigma": 3.0,
                "modifiedRssFactor": 1.5,
                "monteCarloSamples": 50000,
                "monteCarloSeed": 1,
                "targetSpec": {"nominal": "2.0", "lsl": "1.7", "usl": "2.3"},
                "contributors": [{
                    "id": "c-1",
                    "name": "Housing Depth",
                    "sign": 1,
                    "sensitivity": 1.0,
                    "nominal": "25.0",
                    "upperTol": "0.15",
                    "lowerTol": "0.15",
                    "distribution": "normal",
                    "sigmaSource": "manual",
                    "manualSigma": 3.0,
                    "annotsetRef": {
                        "partId": "part-2",
                        "drawingId": "drw-1",
                        "annotsetId": "ann-1",
                        "dimensionId": "dim-1"
                    },
                    "measurementRef": {
                        "partId": "part-2",
                        "datasetId": "meas-1",
                        "columnKey": "dim:dim-1",
                        "useEmpiricalMean": true
                    }
                }]
            }],
            "createdAt": "2026-12-30T00:00:00Z"
        }"#;
        let ta: ToleranceAnalysis =
            serde_json::from_str(ta_json).expect("tolerance analysis should deserialize");
        let roundtripped: ToleranceAnalysis =
            serde_json::from_str(&serde_json::to_string(&ta).unwrap()).unwrap();
        assert_eq!(roundtripped, ta);
    }
}
