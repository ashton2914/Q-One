use crate::project_lock::{
    acquire_project_lock, canonical_project_path, ActiveProjectLock,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tempfile::NamedTempFile;
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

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
    pub revision: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub drawing_ids: Vec<String>,
    #[serde(default)]
    pub latest_drawing_id: Option<String>,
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
}

fn is_false(v: &bool) -> bool {
    !*v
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
    #[serde(default, alias = "annotationRevisions")]
    pub annotsets: Vec<Annotset>,
    #[serde(default, alias = "latestAnnotationRevisionId")]
    pub latest_annotset_id: Option<String>,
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
pub struct MetrologyFigureView {
    pub zoom_factor: f64,
    pub pan_x: f64,
    pub pan_y: f64,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_state: Option<ProjectWorkspaceState>,
}

#[derive(Default)]
pub struct AppState {
    pub drawings: Arc<Mutex<HashMap<String, Vec<u8>>>>,
    pub assets: Arc<Mutex<HashMap<String, Vec<u8>>>>,
    pub active_lock: Mutex<Option<ActiveProjectLock>>,
}

impl AppState {
    pub fn release_active_lock(&self) {
        if let Ok(mut guard) = self.active_lock.lock() {
            if let Some(mut lock) = guard.take() {
                lock.release();
            }
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedPdfPayload {
    pub drawing_id: String,
    pub filename: String,
    pub pdf_bytes: Vec<u8>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProjectPayload {
    pub project: ProjectData,
    pub active_drawing_id: Option<String>,
    pub pdf_bytes: Option<Vec<u8>>,
}

pub fn validate_pdf_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < 5 || !bytes.starts_with(b"%PDF-") {
        return Err(
            "Selected file is not a valid PDF document (missing %PDF- header).".to_string(),
        );
    }
    Ok(())
}

fn validate_archive_path(archive_path: &str) -> Result<(), String> {
    if !archive_path.starts_with("drawings/")
        || archive_path.contains("..")
        || archive_path.contains('\\')
        || archive_path.len() <= "drawings/".len()
    {
        return Err(format!("Invalid drawing archive path: '{}'", archive_path));
    }
    Ok(())
}

fn validate_asset_archive_path(archive_path: &str) -> Result<(), String> {
    if !archive_path.starts_with("assets/")
        || archive_path.contains("..")
        || archive_path.contains('\\')
        || archive_path.len() <= "assets/".len()
    {
        return Err(format!("Invalid asset archive path: '{}'", archive_path));
    }
    Ok(())
}

fn asset_extension_for_mime(mime_type: &str, filename: &str) -> Result<&'static str, String> {
    match mime_type.trim().to_ascii_lowercase().as_str() {
        "image/png" => Ok("png"),
        "image/jpeg" | "image/jpg" => Ok("jpg"),
        "image/webp" => Ok("webp"),
        "image/gif" => Ok("gif"),
        _ => {
            let lower = filename.trim().to_ascii_lowercase();
            if lower.ends_with(".png") {
                Ok("png")
            } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
                Ok("jpg")
            } else if lower.ends_with(".webp") {
                Ok("webp")
            } else if lower.ends_with(".gif") {
                Ok("gif")
            } else {
                Err(format!("Unsupported image asset MIME type: '{}'", mime_type))
            }
        }
    }
}

pub fn write_qone_atomic(
    path: &Path,
    project: &ProjectData,
    drawings_map: &HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    let empty_assets = HashMap::new();
    write_qone_atomic_with_assets(path, project, drawings_map, &empty_assets)
}

pub fn write_qone_atomic_with_assets(
    path: &Path,
    project: &ProjectData,
    drawings_map: &HashMap<String, Vec<u8>>,
    assets_map: &HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    if project.schema_version != CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported project schema version: {}",
            project.schema_version
        ));
    }

    for drawing in &project.drawings {
        validate_archive_path(&drawing.archive_path)?;
        let bytes = drawings_map.get(&drawing.id).ok_or_else(|| {
            format!(
                "Missing cached PDF bytes for drawing '{}' ({}).",
                drawing.filename, drawing.id
            )
        })?;
        validate_pdf_bytes(bytes)?;
    }

    for asset in &project.assets {
        validate_asset_archive_path(&asset.archive_path)?;
        let bytes = assets_map.get(&asset.id).ok_or_else(|| {
            format!(
                "Missing cached image bytes for asset '{}' ({}).",
                asset.filename, asset.id
            )
        })?;
        if bytes.is_empty() {
            return Err(format!(
                "Asset '{}' ({}) is empty.",
                asset.filename, asset.id
            ));
        }
    }

    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));

    let mut temp_file = NamedTempFile::new_in(parent)
        .map_err(|e| format!("Failed to create temporary project file: {}", e))?;

    {
        let mut zip_writer = ZipWriter::new(temp_file.as_file_mut());

        let json_bytes = serde_json::to_vec_pretty(project)
            .map_err(|e| format!("Failed to serialize project metadata: {}", e))?;
        zip_writer
            .start_file(
                "project.json",
                SimpleFileOptions::default().compression_method(CompressionMethod::Deflated),
            )
            .map_err(|e| format!("Failed to start project.json entry: {}", e))?;
        zip_writer
            .write_all(&json_bytes)
            .map_err(|e| format!("Failed to write project.json: {}", e))?;

        for drawing in &project.drawings {
            let bytes = &drawings_map[&drawing.id];
            zip_writer
                .start_file(
                    &drawing.archive_path,
                    SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
                )
                .map_err(|e| format!("Failed to start drawing PDF entry: {}", e))?;
            zip_writer
                .write_all(bytes)
                .map_err(|e| format!("Failed to write drawing PDF bytes: {}", e))?;
        }

        for asset in &project.assets {
            let bytes = &assets_map[&asset.id];
            zip_writer
                .start_file(
                    &asset.archive_path,
                    SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
                )
                .map_err(|e| format!("Failed to start asset entry: {}", e))?;
            zip_writer
                .write_all(bytes)
                .map_err(|e| format!("Failed to write asset bytes: {}", e))?;
        }

        zip_writer
            .finish()
            .map_err(|e| format!("Failed to finalize .qone archive: {}", e))?;
    }

    temp_file
        .as_file()
        .sync_all()
        .map_err(|e| format!("Failed to flush project file to disk: {}", e))?;

    temp_file.persist(path).map_err(|e| {
        format!(
            "Failed to save project file '{}': {}",
            path.display(),
            e.error
        )
    })?;

    Ok(())
}

const LEGACY_ANNOTSET_JSON_KEYS: [&str; 5] = [
    "annotationRevisions",
    "latestAnnotationRevisionId",
    "annotationRevisionId",
    "activeAnnotationRevisionId",
    "drawingReviewMode",
];

fn json_value_has_legacy_annotset_keys(val: &serde_json::Value) -> bool {
    match val {
        serde_json::Value::Object(map) => {
            for key in LEGACY_ANNOTSET_JSON_KEYS {
                if map.contains_key(key) {
                    return true;
                }
            }
            map.values().any(json_value_has_legacy_annotset_keys)
        }
        serde_json::Value::Array(arr) => arr.iter().any(json_value_has_legacy_annotset_keys),
        _ => false,
    }
}

pub fn migrate_legacy_project_data(project: &mut ProjectData) -> bool {
    let mut migrated = false;
    for dim in &mut project.dimensions {
        if dim.kind == "non_dimensional" {
            dim.kind = "requirement".to_string();
            migrated = true;
        }
    }
    if let Some(ws) = project.workspace_state.as_mut() {
        if ws.annotations_category.as_deref() == Some("non_dimensional") {
            ws.annotations_category = Some("requirement".to_string());
            migrated = true;
        }
        if ws.measurement_kind_tab.as_deref() == Some("non_dimensional") {
            ws.measurement_kind_tab = Some("requirement".to_string());
            migrated = true;
        }
    }
    migrated
}

pub fn read_qone_with_migration(
    path: &Path,
) -> Result<(ProjectData, HashMap<String, Vec<u8>>, bool), String> {
    let (project, drawings_map, _assets_map, needs_migration) =
        read_qone_with_migration_and_assets(path)?;
    Ok((project, drawings_map, needs_migration))
}

pub fn read_qone_with_migration_and_assets(
    path: &Path,
) -> Result<
    (
        ProjectData,
        HashMap<String, Vec<u8>>,
        HashMap<String, Vec<u8>>,
        bool,
    ),
    String,
> {
    let file = File::open(path)
        .map_err(|e| format!("Failed to open project file '{}': {}", path.display(), e))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| format!("Project file is not a valid .qone archive: {}", e))?;

    let (mut project, mut needs_migration): (ProjectData, bool) = {
        let mut json_entry = archive
            .by_name("project.json")
            .map_err(|_| "Archive is missing project.json.".to_string())?;
        let mut json_text = String::new();
        json_entry
            .read_to_string(&mut json_text)
            .map_err(|e| format!("Failed to read project.json: {}", e))?;
        let raw_value: serde_json::Value = serde_json::from_str(&json_text)
            .map_err(|e| format!("Invalid project.json format: {}", e))?;
        let needs_migration = json_value_has_legacy_annotset_keys(&raw_value);
        let project: ProjectData = serde_json::from_value(raw_value)
            .map_err(|e| format!("Invalid project.json format: {}", e))?;
        (project, needs_migration)
    };

    if project.schema_version != CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported .qone schema version {} (expected {}).",
            project.schema_version, CURRENT_SCHEMA_VERSION
        ));
    }

    if migrate_legacy_project_data(&mut project) {
        needs_migration = true;
    }

    let mut drawings_map = HashMap::with_capacity(project.drawings.len());
    for drawing in &project.drawings {
        validate_archive_path(&drawing.archive_path)?;
        let mut pdf_bytes = Vec::new();
        {
            let mut pdf_entry = archive.by_name(&drawing.archive_path).map_err(|_| {
                format!("Archive is missing drawing '{}'.", drawing.archive_path)
            })?;
            pdf_entry
                .read_to_end(&mut pdf_bytes)
                .map_err(|e| format!("Failed to read drawing PDF: {}", e))?;
        }
        validate_pdf_bytes(&pdf_bytes)?;
        drawings_map.insert(drawing.id.clone(), pdf_bytes);
    }

    let mut assets_map = HashMap::with_capacity(project.assets.len());
    for asset in &project.assets {
        validate_asset_archive_path(&asset.archive_path)?;
        let mut bytes = Vec::new();
        {
            let mut asset_entry = archive.by_name(&asset.archive_path).map_err(|_| {
                format!("Archive is missing asset '{}'.", asset.archive_path)
            })?;
            asset_entry
                .read_to_end(&mut bytes)
                .map_err(|e| format!("Failed to read asset '{}': {}", asset.archive_path, e))?;
        }
        assets_map.insert(asset.id.clone(), bytes);
    }

    Ok((project, drawings_map, assets_map, needs_migration))
}

pub fn read_qone(path: &Path) -> Result<(ProjectData, HashMap<String, Vec<u8>>), String> {
    let (project, drawings_map, _) = read_qone_with_migration(path)?;
    Ok((project, drawings_map))
}

#[tauri::command]
pub fn import_pdf(
    path: String,
    state: tauri::State<'_, AppState>,
) -> Result<ImportedPdfPayload, String> {
    let pdf_path = Path::new(&path);
    let pdf_bytes = fs::read(pdf_path)
        .map_err(|e| format!("Failed to read PDF '{}': {}", pdf_path.display(), e))?;
    validate_pdf_bytes(&pdf_bytes)?;

    let filename = pdf_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("drawing.pdf")
        .to_string();
    let drawing_id = Uuid::new_v4().to_string();

    {
        let mut guard = state
            .drawings
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.insert(drawing_id.clone(), pdf_bytes.clone());
    }

    Ok(ImportedPdfPayload {
        drawing_id,
        filename,
        pdf_bytes,
    })
}

#[tauri::command]
pub fn get_drawing_bytes(
    drawing_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<u8>, String> {
    let guard = state
        .drawings
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;
    guard
        .get(&drawing_id)
        .cloned()
        .ok_or_else(|| format!("Drawing '{}' is not loaded in memory.", drawing_id))
}

#[tauri::command]
pub fn remove_drawing_bytes(
    drawing_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let mut guard = state
        .drawings
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;
    guard.remove(&drawing_id);
    Ok(())
}

#[tauri::command]
pub fn clear_drawings(state: tauri::State<'_, AppState>) -> Result<(), String> {
    {
        let mut guard = state
            .drawings
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clear();
    }
    {
        let mut guard = state
            .assets
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clear();
    }
    Ok(())
}

#[tauri::command]
pub fn import_project_asset_bytes(
    filename: String,
    mime_type: String,
    bytes: Vec<u8>,
    state: tauri::State<'_, AppState>,
) -> Result<ProjectAssetEntry, String> {
    if bytes.is_empty() {
        return Err("Image asset cannot be empty.".to_string());
    }
    let ext = asset_extension_for_mime(&mime_type, &filename)?;
    let asset_id = Uuid::new_v4().to_string();
    let archive_path = format!("assets/{}.{}", asset_id, ext);
    let normalized_filename = if filename.trim().is_empty() {
        format!("image.{}", ext)
    } else {
        filename.trim().to_string()
    };

    {
        let mut guard = state
            .assets
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.insert(asset_id.clone(), bytes);
    }

    Ok(ProjectAssetEntry {
        id: asset_id,
        filename: normalized_filename,
        mime_type,
        archive_path,
    })
}

#[tauri::command]
pub fn get_project_asset_bytes(
    asset_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<u8>, String> {
    let guard = state
        .assets
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;
    guard
        .get(&asset_id)
        .cloned()
        .ok_or_else(|| format!("Asset '{}' is not loaded in memory.", asset_id))
}

#[tauri::command]
pub fn remove_project_asset_bytes(
    asset_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let mut guard = state
        .assets
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;
    guard.remove(&asset_id);
    Ok(())
}

#[tauri::command]
pub fn clear_project_assets(state: tauri::State<'_, AppState>) -> Result<(), String> {
    let mut guard = state
        .assets
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;
    guard.clear();
    Ok(())
}

#[tauri::command]
pub fn release_project_lock(state: tauri::State<'_, AppState>) -> Result<(), String> {
    state.release_active_lock();
    Ok(())
}

#[tauri::command]
pub fn save_project(
    path: String,
    project: ProjectData,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    let target_path = Path::new(&path);
    let target_canon = canonical_project_path(target_path);

    let snapshot = {
        let guard = state
            .drawings
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };

    let assets_snapshot = {
        let guard = state
            .assets
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };

    let mut lock_guard = state
        .active_lock
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;

    let already_holds_target = lock_guard
        .as_ref()
        .map(|lock| lock.project_path() == target_canon)
        .unwrap_or(false);

    if already_holds_target {
        if let Some(ref existing) = *lock_guard {
            existing.verify_ownership()?;
        }
        write_qone_atomic_with_assets(target_path, &project, &snapshot, &assets_snapshot)?;
        Ok(())
    } else {
        // First Save of a new project or Save As to a different file:
        // acquire lock on target first so we never overwrite a project open elsewhere.
        let new_lock = acquire_project_lock(target_path, false)?;
        write_qone_atomic_with_assets(target_path, &project, &snapshot, &assets_snapshot)?;
        // Swap to the new lock (dropping and cleaning up the previous project's lock).
        *lock_guard = Some(new_lock);
        Ok(())
    }
}

#[tauri::command]
pub fn open_project(
    path: String,
    force_unlock: Option<bool>,
    state: tauri::State<'_, AppState>,
) -> Result<OpenedProjectPayload, String> {
    let target_path = Path::new(&path);
    let target_canon = canonical_project_path(target_path);
    let force = force_unlock.unwrap_or(false);

    let mut lock_guard = state
        .active_lock
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;

    let reuse_existing_lock = lock_guard
        .as_ref()
        .map(|lock| lock.project_path() == target_canon && lock.verify_ownership().is_ok())
        .unwrap_or(false);

    let acquired_new_lock = if reuse_existing_lock {
        None
    } else {
        Some(acquire_project_lock(target_path, force)?)
    };

    let (project, drawings_map, assets_map, needs_migration) =
        read_qone_with_migration_and_assets(target_path)?;
    if needs_migration {
        // Best-effort auto-migration of legacy annotationRevision* keys on open
        let _ = write_qone_atomic_with_assets(target_path, &project, &drawings_map, &assets_map);
    }
    let active_drawing_id = project.drawings.first().map(|d| d.id.clone());
    let pdf_bytes = active_drawing_id
        .as_ref()
        .and_then(|id| drawings_map.get(id).cloned());

    {
        let mut guard = state
            .drawings
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        *guard = drawings_map;
    }

    {
        let mut guard = state
            .assets
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        *guard = assets_map;
    }

    if let Some(new_lock) = acquired_new_lock {
        *lock_guard = Some(new_lock);
    }

    Ok(OpenedProjectPayload {
        project,
        active_drawing_id,
        pdf_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, File};
    use std::io::Write;
    use tempfile::tempdir;
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    fn sample_pdf(tag: &str) -> Vec<u8> {
        format!("%PDF-1.7\n% {}\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n", tag).into_bytes()
    }

    fn sample_multi_drawing_project() -> (ProjectData, HashMap<String, Vec<u8>>) {
        let mut map = HashMap::new();
        map.insert("drw-1".to_string(), sample_pdf("ASM"));
        map.insert("drw-2".to_string(), sample_pdf("SUB"));

        let project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-1".to_string(),
            name: "C-Cover-Assembly".to_string(),
            created_at: "2026-11-25T07:00:00Z".to_string(),
            updated_at: "2026-11-25T07:15:00Z".to_string(),
            parts: vec![
                Part {
                    id: "part-1".to_string(),
                    parent_id: None,
                    name: "C-Cover Assembly".to_string(),
                    part_number: "M1292339".to_string(),
                    revision: "Rev B".to_string(),
                    notes: String::new(),
                    drawing_ids: vec!["drw-1".to_string()],
                    latest_drawing_id: Some("drw-1".to_string()),
                },
                Part {
                    id: "part-2".to_string(),
                    parent_id: Some("part-1".to_string()),
                    name: "Metal C-Cover".to_string(),
                    part_number: "M1292340".to_string(),
                    revision: "Rev A".to_string(),
                    notes: "CNC machined".to_string(),
                    drawing_ids: vec!["drw-2".to_string()],
                    latest_drawing_id: None,
                },
            ],
            drawings: vec![
                DrawingEntry {
                    id: "drw-1".to_string(),
                    version: "Rev B".to_string(),
                    filename: "c_cover_asm.pdf".to_string(),
                    archive_path: "drawings/drw-1.pdf".to_string(),
                    page_count: 10,
                    annotsets: vec![
                        Annotset {
                            id: "rev-drw-1-1".to_string(),
                            name: "Rev 1".to_string(),
                            created_at: "2026-11-28T00:00:00Z".to_string(),
                            updated_at: Some("2026-11-28T00:30:00Z".to_string()),
                            locked: true,
                            locked_at: Some("2026-11-28T00:45:00Z".to_string()),
                            review_results: HashMap::from([(
                                "dim-1".to_string(),
                                DimensionReviewEntry {
                                    dimension_id: "dim-1".to_string(),
                                    status: "flagged".to_string(),
                                    diffs: vec!["Nominal: 25.00 → 25.10".to_string()],
                                    flagged_snapshot: Some("{\"nominal\":\"25.00\"}".to_string()),
                                },
                            )]),
                            page_grids: vec![PageGridConfig {
                                page: 1,
                                x_lines: vec![0.25, 0.5, 0.75],
                                y_lines: vec![0.5],
                                bounds: Some(PageGridBounds {
                                    left: 0.02,
                                    right: 0.98,
                                    top: 0.02,
                                    bottom: 0.98,
                                }),
                                row_direction: Some("top_to_bottom".to_string()),
                                col_direction: Some("left_to_right".to_string()),
                                row_labels: vec![],
                                col_labels: vec![],
                            }],
                            discussions: vec![DiscussionThread {
                                id: "disc-1".to_string(),
                                content: "Check @P1-A1 and @#1".to_string(),
                                mentions: vec![DiscussionMention {
                                    token: "@P1-A1".to_string(),
                                    kind: "grid".to_string(),
                                    page: Some(1),
                                    zone: Some("A1".to_string()),
                                    dimension_id: None,
                                    label: Some("P1-A1".to_string()),
                                }],
                                status: "open".to_string(),
                                created_at: "2026-11-28T00:50:00Z".to_string(),
                                updated_at: None,
                                resolved_at: None,
                                comments: vec![DiscussionComment {
                                    id: "cmt-1".to_string(),
                                    content: "Confirmed on @P1".to_string(),
                                    mentions: vec![],
                                    created_at: "2026-11-28T00:55:00Z".to_string(),
                                }],
                            }],
                        },
                        Annotset {
                            id: "rev-drw-1-2".to_string(),
                            name: "Disputed Copy".to_string(),
                            created_at: "2026-11-28T01:00:00Z".to_string(),
                            updated_at: None,
                            locked: false,
                            locked_at: None,
                            review_results: HashMap::new(),
                            page_grids: vec![],
                            discussions: vec![],
                        },
                    ],
                    latest_annotset_id: Some("rev-drw-1-1".to_string()),
                },
                DrawingEntry {
                    id: "drw-2".to_string(),
                    version: "Rev A".to_string(),
                    filename: "metal_c_cover.pdf".to_string(),
                    archive_path: "drawings/drw-2.pdf".to_string(),
                    page_count: 4,
                    annotsets: vec![],
                    latest_annotset_id: None,
                },
            ],
            dimensions: vec![
                Dimension {
                    id: "dim-1".to_string(),
                    drawing_id: Some("drw-1".to_string()),
                    annotset_id: Some("rev-drw-1-1".to_string()),
                    page: Some(1),
                    kind: "linear".to_string(),
                    balloon_number: 1,
                    dimension_type: "CTF".to_string(),
                    name: "103".to_string(),
                    quantity: 3,
                    nominal: "25.00".to_string(),
                    upper_tol: "+0.05".to_string(),
                    lower_tol: "-0.05".to_string(),
                    unit: "mm".to_string(),
                    notes: "Critical mating surface".to_string(),
                    requirement_input_mode: None,
                    gdt: None,
                    point: None,
                    linked_point_ids: vec![],
                    linked_point_sets: vec![],
                    linked_note_ids: vec![],
                    marker: Some(MarkerPosition {
                        drawing_id: "drw-1".to_string(),
                        page: 1,
                        x: 0.4125,
                        y: 0.3082,
                        width: 0.08,
                        height: 0.035,
                    }),
                },
                Dimension {
                    id: "dim-2".to_string(),
                    drawing_id: Some("drw-2".to_string()),
                    annotset_id: None,
                    page: None,
                    kind: "gdt".to_string(),
                    balloon_number: 1,
                    dimension_type: "CTQ".to_string(),
                    name: "101".to_string(),
                    quantity: 1,
                    nominal: String::new(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: "mm".to_string(),
                    notes: "True position".to_string(),
                    requirement_input_mode: None,
                    gdt: Some(GdtSpec {
                        symbol: "position".to_string(),
                        diameter_zone: true,
                        tolerance: "0.05".to_string(),
                        material_condition: "MMC".to_string(),
                        datums: vec![
                            GdtDatumRef {
                                datum: "A".to_string(),
                                material_condition: String::new(),
                            },
                            GdtDatumRef {
                                datum: "B".to_string(),
                                material_condition: "MMC".to_string(),
                            },
                        ],
                    }),
                    point: None,
                    linked_point_ids: vec!["pt-1".to_string()],
                    linked_point_sets: vec![],
                    linked_note_ids: vec!["note-1".to_string()],
                    marker: None,
                },
            ],
            point_groups: vec![PointGroup {
                id: "grp-1".to_string(),
                drawing_id: "drw-1".to_string(),
                annotset_id: Some("rev-drw-1-1".to_string()),
                page: 1,
                name: "F1~F3".to_string(),
                point_ids: vec!["pt-1".to_string(), "pt-2".to_string(), "pt-3".to_string()],
                collapsed: true,
                calibration: Some(PointGroupCalibration {
                    x_zero: Some(0.2),
                    y_zero: Some(0.8),
                    anchor_x: Some(0.7),
                    anchor_y: Some(0.3),
                    anchor_val_x: "100".to_string(),
                    anchor_val_y: "50".to_string(),
                }),
            }],
            workspace_state: Some(ProjectWorkspaceState {
                active_module: Some("drawing".to_string()),
                active_part_id: Some("part-root".to_string()),
                active_drawing_id: Some("drw-1".to_string()),
                active_annotset_id: Some("rev-drw-1-1".to_string()),
                drawing_sidebar_view: Some("dimensions".to_string()),
                drawing_annotset_mode: Some("annotation".to_string()),
                drawing_sort_mode: Some("alpha_desc".to_string()),
                expanded_drawing_ids: vec!["drw-1".to_string()],
                pdf_zoom: Some(1.75),
                pdf_scroll_left: Some(240.0),
                pdf_scroll_top: Some(1280.5),
                pdf_current_page: Some(3),
                dimension_sidebar_scroll_top: Some(420.0),
                project_canvas_zoom: Some(0.9),
                project_canvas_scroll_left: Some(80.0),
                project_canvas_scroll_top: Some(45.0),
                annotations_mode: Some("edit".to_string()),
                annotations_category: Some("linear".to_string()),
                annotations_scroll_top: Some(150.0),
                active_measurement_dataset_id: Some("meas-1".to_string()),
                measurement_kind_tab: Some("linear".to_string()),
                measurement_scroll_left: Some(240.0),
                measurement_scroll_top: Some(84.0),
                active_metrology_design_id: None,
                active_metrology_sub_module: None,
                active_metrology_dimension_id: None,
            }),
            assets: vec![],
            metrology_designs: vec![],
            measurements: vec![MeasurementDataset {
                id: "meas-1".to_string(),
                part_id: "part-1".to_string(),
                drawing_id: "drw-1".to_string(),
                annotset_id: "rev-drw-1-1".to_string(),
                dataset_type: "fai".to_string(),
                name: "FAI-01".to_string(),
                created_at: "2026-12-01T00:00:00Z".to_string(),
                updated_at: Some("2026-12-01T00:10:00Z".to_string()),
                attribute_columns: vec![
                    MeasurementAttributeColumn {
                        id: "attr-sn".to_string(),
                        name: "Sample ID".to_string(),
                    },
                    MeasurementAttributeColumn {
                        id: "attr-cav".to_string(),
                        name: "Cavity".to_string(),
                    },
                ],
                rows: vec![MeasurementSampleRow {
                    id: "row-1".to_string(),
                    attributes: HashMap::from([
                        ("attr-sn".to_string(), "SN-001".to_string()),
                        ("attr-cav".to_string(), "Cav-1".to_string()),
                    ]),
                    values: HashMap::from([("dim-1".to_string(), "25.02".to_string())]),
                }],
                requirement_column_modes: HashMap::from([(
                    "nd-1".to_string(),
                    "boolean".to_string(),
                )]),
                excluded_dimension_ids: vec![],
            }],
        };
        (project, map)
    }

    #[test]
    fn test_validate_pdf_bytes_accepts_valid_header_and_rejects_invalid() {
        assert!(validate_pdf_bytes(&sample_pdf("ok")).is_ok());
        assert!(validate_pdf_bytes(&[]).is_err());
        assert!(validate_pdf_bytes(b"not a pdf").is_err());
    }

    #[test]
    fn test_qone_round_trip_supports_zero_and_multiple_drawings_with_parts() {
        let dir = tempdir().unwrap();

        // Zero-drawing project (New Project before attaching PDFs)
        let empty_path = dir.path().join("empty.qone");
        let empty_project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-empty".to_string(),
            name: "Draft BOM".to_string(),
            created_at: "2026-11-25T07:00:00Z".to_string(),
            updated_at: "2026-11-25T07:00:00Z".to_string(),
            parts: vec![Part {
                id: "p-1".to_string(),
                parent_id: None,
                name: "Top Assembly".to_string(),
                part_number: String::new(),
                revision: String::new(),
                notes: String::new(),
                drawing_ids: vec![],
                latest_drawing_id: None,
            }],
            drawings: vec![],
            dimensions: vec![],
            point_groups: vec![],
            measurements: vec![],
            assets: vec![],
            metrology_designs: vec![],
            workspace_state: None,
        };
        let empty_map = HashMap::new();
        write_qone_atomic(&empty_path, &empty_project, &empty_map).unwrap();
        let (loaded_empty, loaded_empty_map) = read_qone(&empty_path).unwrap();
        assert_eq!(loaded_empty, empty_project);
        assert!(loaded_empty_map.is_empty());

        // Multi-drawing project with nested parts
        let multi_path = dir.path().join("assembly.qone");
        let (project, map) = sample_multi_drawing_project();
        write_qone_atomic(&multi_path, &project, &map).unwrap();
        let (loaded_project, loaded_map) = read_qone(&multi_path).unwrap();
        assert_eq!(loaded_project, project);
        assert_eq!(loaded_map, map);
    }

    #[test]
    fn test_atomic_save_overwrites_existing_and_leaves_no_temp_files() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("overwrite.qone");
        let (mut project, map) = sample_multi_drawing_project();

        write_qone_atomic(&file_path, &project, &map).unwrap();

        project.dimensions[0].nominal = "30.00".to_string();
        write_qone_atomic(&file_path, &project, &map).unwrap();

        let (loaded_project, loaded_map) = read_qone(&file_path).unwrap();
        assert_eq!(loaded_project, project);
        assert_eq!(loaded_map, map);

        let entries: Vec<String> = fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(entries, vec!["overwrite.qone".to_string()]);
    }

    #[test]
    fn test_read_qone_backward_compatible_with_milestone1_archive() {
        let dir = tempdir().unwrap();
        let legacy_path = dir.path().join("legacy_m1.qone");
        let legacy_json = r#"{
          "schemaVersion": 1,
          "projectId": "legacy-1",
          "name": "LegacyPart",
          "createdAt": "2026-11-25T07:00:00Z",
          "updatedAt": "2026-11-25T07:05:00Z",
          "drawings": [
            {
              "id": "drw-legacy",
              "filename": "legacy.pdf",
              "archivePath": "drawings/drw-legacy.pdf",
              "pageCount": 2
            }
          ],
          "dimensions": [
            {
              "id": "d-1",
              "balloonNumber": 1,
              "name": "101",
              "nominal": "10.00",
              "upperTol": "+0.05",
              "lowerTol": "-0.05",
              "unit": "mm",
              "notes": "",
              "marker": {
                "drawingId": "drw-legacy",
                "page": 1,
                "x": 0.5,
                "y": 0.5
              }
            }
          ]
        }"#;

        {
            let mut z = ZipWriter::new(File::create(&legacy_path).unwrap());
            z.start_file("project.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(legacy_json.as_bytes()).unwrap();
            z.start_file(
                "drawings/drw-legacy.pdf",
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .unwrap();
            z.write_all(&sample_pdf("LEGACY")).unwrap();
            z.finish().unwrap();
        }

        let (loaded, map) = read_qone(&legacy_path).unwrap();
        assert!(loaded.parts.is_empty());
        assert_eq!(loaded.drawings.len(), 1);
        assert_eq!(loaded.dimensions[0].drawing_id, None);
        assert_eq!(loaded.dimensions[0].quantity, 1);
        assert!(map.contains_key("drw-legacy"));
    }

    #[test]
    fn test_read_qone_rejects_corrupt_zip_missing_entries_bad_version_and_unsafe_path() {
        let dir = tempdir().unwrap();

        // (a) Corrupt ZIP
        let corrupt = dir.path().join("corrupt.qone");
        fs::write(&corrupt, b"not a zip").unwrap();
        assert!(read_qone(&corrupt).is_err());

        // (b) Missing project.json
        let no_json = dir.path().join("no_json.qone");
        {
            let mut z = ZipWriter::new(File::create(&no_json).unwrap());
            z.start_file(
                "drawings/drw-1.pdf",
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .unwrap();
            z.write_all(&sample_pdf("x")).unwrap();
            z.finish().unwrap();
        }
        assert!(read_qone(&no_json).is_err());

        // (c) Unsupported schemaVersion
        let bad_ver = dir.path().join("bad_ver.qone");
        let (mut p_bad_ver, _) = sample_multi_drawing_project();
        p_bad_ver.schema_version = 99;
        {
            let mut z = ZipWriter::new(File::create(&bad_ver).unwrap());
            z.start_file("project.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(serde_json::to_string(&p_bad_ver).unwrap().as_bytes())
                .unwrap();
            z.finish().unwrap();
        }
        assert!(read_qone(&bad_ver).is_err());

        // (d) Unsafe archivePath traversal
        let traversal = dir.path().join("traversal.qone");
        let (mut p_trav, _) = sample_multi_drawing_project();
        p_trav.drawings[0].archive_path = "../evil.pdf".to_string();
        {
            let mut z = ZipWriter::new(File::create(&traversal).unwrap());
            z.start_file("project.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(serde_json::to_string(&p_trav).unwrap().as_bytes())
                .unwrap();
            z.finish().unwrap();
        }
        assert!(read_qone(&traversal).is_err());
    }

    #[test]
    fn test_write_qone_rejects_missing_cached_drawing_bytes() {
        let dir = tempdir().unwrap();
        let out = dir.path().join("missing_bytes.qone");
        let (project, mut map) = sample_multi_drawing_project();
        map.remove("drw-2");
        assert!(write_qone_atomic(&out, &project, &map).is_err());
    }

    #[test]
    fn test_measurement_dataset_requirement_column_modes_serde() {
        let legacy_json = r#"{
            "id": "meas-legacy",
            "partId": "part-1",
            "drawingId": "drw-1",
            "annotationRevisionId": "rev-1",
            "type": "fai",
            "name": "FAI 1",
            "createdAt": "2026-12-01T00:00:00Z",
            "attributeColumns": [],
            "rows": []
        }"#;
        let parsed: MeasurementDataset = serde_json::from_str(legacy_json).unwrap();
        assert!(parsed.requirement_column_modes.is_empty());
        let reserialized = serde_json::to_string(&parsed).unwrap();
        assert!(!reserialized.contains("requirementColumnModes"));

        let mut with_modes = parsed;
        with_modes
            .requirement_column_modes
            .insert("nd-1".to_string(), "numeric".to_string());
        let json_with = serde_json::to_string(&with_modes).unwrap();
        assert!(json_with.contains("\"requirementColumnModes\":{\"nd-1\":\"numeric\"}"));
    }

    #[test]
    fn test_dimension_requirement_input_mode_serde() {
        let legacy_json = r#"{
            "id": "dim-req-1",
            "drawingId": "drw-1",
            "kind": "requirement",
            "balloonNumber": 1,
            "name": "101",
            "nominal": "",
            "upperTol": "",
            "lowerTol": "",
            "unit": "mm",
            "notes": "Torque",
            "marker": null
        }"#;
        let parsed: Dimension = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(parsed.requirement_input_mode, None);
        let reserialized = serde_json::to_string(&parsed).unwrap();
        assert!(!reserialized.contains("requirementInputMode"));

        let mut with_mode = parsed;
        with_mode.requirement_input_mode = Some("boolean".to_string());
        let json_with = serde_json::to_string(&with_mode).unwrap();
        assert!(json_with.contains("\"requirementInputMode\":\"boolean\""));
        let roundtrip: Dimension = serde_json::from_str(&json_with).unwrap();
        assert_eq!(roundtrip.requirement_input_mode.as_deref(), Some("boolean"));
    }

    #[test]
    fn test_read_qone_migrates_legacy_non_dimensional_project() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("legacy.qone");
        let legacy_project_json = r#"{
            "schemaVersion": 1,
            "projectId": "proj-legacy",
            "name": "Legacy",
            "createdAt": "2026-12-01T00:00:00Z",
            "updatedAt": "2026-12-01T00:00:00Z",
            "parts": [],
            "drawings": [],
            "dimensions": [
                {
                    "id": "dim-legacy-1",
                    "drawingId": "drw-1",
                    "kind": "non_dimensional",
                    "balloonNumber": 1,
                    "name": "101",
                    "nominal": "",
                    "upperTol": "",
                    "lowerTol": "",
                    "unit": "mm",
                    "notes": "Torque",
                    "nonDimInputMode": "boolean",
                    "marker": null
                }
            ],
            "pointGroups": [],
            "measurements": [
                {
                    "id": "meas-1",
                    "partId": "part-1",
                    "drawingId": "drw-1",
                    "annotationRevisionId": "rev-1",
                    "type": "fai",
                    "name": "FAI 1",
                    "createdAt": "2026-12-01T00:00:00Z",
                    "attributeColumns": [],
                    "rows": [],
                    "nonDimColumnModes": { "dim-legacy-1": "text" }
                }
            ],
            "workspaceState": {
                "annotationsCategory": "non_dimensional",
                "measurementKindTab": "non_dimensional"
            }
        }"#;
        {
            let file = File::create(&path).unwrap();
            let mut zip = ZipWriter::new(file);
            let options =
                SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            zip.start_file("project.json", options).unwrap();
            zip.write_all(legacy_project_json.as_bytes()).unwrap();
            zip.finish().unwrap();
        }

        let (project, _) = read_qone(&path).unwrap();
        assert_eq!(project.dimensions[0].kind, "requirement");
        assert_eq!(
            project.dimensions[0].requirement_input_mode.as_deref(),
            Some("boolean")
        );
        assert_eq!(
            project.measurements[0]
                .requirement_column_modes
                .get("dim-legacy-1")
                .map(String::as_str),
            Some("text")
        );
        let ws = project.workspace_state.as_ref().unwrap();
        assert_eq!(ws.annotations_category.as_deref(), Some("requirement"));
        assert_eq!(ws.measurement_kind_tab.as_deref(), Some("requirement"));

        let reserialized = serde_json::to_string(&project).unwrap();
        assert!(reserialized.contains("\"requirement\""));
        assert!(reserialized.contains("\"requirementInputMode\""));
        assert!(reserialized.contains("\"requirementColumnModes\""));
        assert!(!reserialized.contains("non_dimensional"));
        assert!(!reserialized.contains("nonDimInputMode"));
        assert!(!reserialized.contains("nonDimColumnModes"));
    }

    #[test]
    fn test_measurement_dataset_excluded_dimension_ids_serde() {
        let legacy_json = r#"{
            "id": "meas-legacy",
            "partId": "part-1",
            "drawingId": "drw-1",
            "annotationRevisionId": "rev-1",
            "type": "fai",
            "name": "FAI 1",
            "createdAt": "2026-12-01T00:00:00Z",
            "attributeColumns": [],
            "rows": []
        }"#;
        let parsed: MeasurementDataset = serde_json::from_str(legacy_json).unwrap();
        assert!(parsed.excluded_dimension_ids.is_empty());
        let reserialized = serde_json::to_string(&parsed).unwrap();
        assert!(!reserialized.contains("excludedDimensionIds"));

        let mut with_excluded = parsed;
        with_excluded.excluded_dimension_ids = vec!["dim-1".to_string(), "dim-2".to_string()];
        let json_with = serde_json::to_string(&with_excluded).unwrap();
        assert!(json_with.contains("\"excludedDimensionIds\":[\"dim-1\",\"dim-2\"]"));
        let roundtrip: MeasurementDataset = serde_json::from_str(&json_with).unwrap();
        assert_eq!(
            roundtrip.excluded_dimension_ids,
            vec!["dim-1".to_string(), "dim-2".to_string()]
        );
    }

    #[test]
    fn test_read_qone_migrates_legacy_annotation_revision_keys() {
        let dir = tempdir().unwrap();
        let legacy_path = dir.path().join("legacy_annotset.qone");
        let legacy_json = r#"{
          "schemaVersion": 1,
          "projectId": "proj-legacy-rev",
          "name": "Legacy Review Project",
          "createdAt": "2026-11-28T00:00:00Z",
          "updatedAt": "2026-11-28T00:00:00Z",
          "drawings": [
            {
              "id": "drw-1",
              "filename": "part.pdf",
              "archivePath": "drawings/drw-1.pdf",
              "pageCount": 1,
              "annotationRevisions": [
                {
                  "id": "rev-1",
                  "name": "Review 1",
                  "createdAt": "2026-11-28T00:00:00Z",
                  "reviewResults": {
                    "dim-1": { "dimensionId": "dim-1", "status": "verified", "diffs": [] }
                  }
                }
              ],
              "latestAnnotationRevisionId": "rev-1"
            }
          ],
          "dimensions": [
            {
              "id": "dim-1",
              "drawingId": "drw-1",
              "annotationRevisionId": "rev-1",
              "balloonNumber": 1,
              "name": "101",
              "nominal": "10.00",
              "upperTol": "+0.05",
              "lowerTol": "-0.05",
              "unit": "mm",
              "notes": "",
              "marker": null
            }
          ],
          "pointGroups": [
            {
              "id": "pg-1",
              "drawingId": "drw-1",
              "annotationRevisionId": "rev-1",
              "page": 1,
              "name": "PG1",
              "pointIds": []
            }
          ],
          "measurements": [
            {
              "id": "m-1",
              "partId": "p-1",
              "drawingId": "drw-1",
              "annotationRevisionId": "rev-1",
              "type": "fai",
              "name": "FAI-1",
              "createdAt": "2026-11-28T00:00:00Z",
              "attributeColumns": [],
              "rows": []
            }
          ],
          "workspaceState": {
            "activeAnnotationRevisionId": "rev-1",
            "drawingReviewMode": "annotation"
          }
        }"#;

        {
            let mut z = ZipWriter::new(File::create(&legacy_path).unwrap());
            z.start_file("project.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(legacy_json.as_bytes()).unwrap();
            z.start_file(
                "drawings/drw-1.pdf",
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .unwrap();
            z.write_all(&sample_pdf("MIGRATE")).unwrap();
            z.finish().unwrap();
        }

        let (project, drawings_map, needs_migration) =
            read_qone_with_migration(&legacy_path).unwrap();
        assert!(needs_migration);
        assert_eq!(project.drawings[0].annotsets.len(), 1);
        assert_eq!(project.drawings[0].annotsets[0].name, "Review 1");
        assert!(project.drawings[0].annotsets[0]
            .review_results
            .contains_key("dim-1"));
        assert_eq!(
            project.drawings[0].latest_annotset_id.as_deref(),
            Some("rev-1")
        );
        assert_eq!(project.dimensions[0].annotset_id.as_deref(), Some("rev-1"));
        assert_eq!(project.point_groups[0].annotset_id.as_deref(), Some("rev-1"));
        assert_eq!(project.measurements[0].annotset_id, "rev-1");
        let ws = project.workspace_state.as_ref().unwrap();
        assert_eq!(ws.active_annotset_id.as_deref(), Some("rev-1"));
        assert_eq!(ws.drawing_annotset_mode.as_deref(), Some("annotation"));

        // Rewriting atomically eliminates legacy keys
        write_qone_atomic(&legacy_path, &project, &drawings_map).unwrap();
        let (reloaded, _, still_needs_migration) = read_qone_with_migration(&legacy_path).unwrap();
        assert!(!still_needs_migration);
        assert_eq!(reloaded, project);
    }

    #[test]
    fn test_qone_round_trip_persists_metrology_designs_and_binary_assets() {
        let dir = tempdir().unwrap();
        let qone_path = dir.path().join("metrology.qone");
        let (mut project, drawings_map) = sample_multi_drawing_project();

        let png_bytes = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];
        project.assets.push(ProjectAssetEntry {
            id: "asset-1".to_string(),
            filename: "gage-setup.png".to_string(),
            mime_type: "image/png".to_string(),
            archive_path: "assets/asset-1.png".to_string(),
        });

        let mut entries = HashMap::new();
        entries.insert(
            "dim-1".to_string(),
            MetrologyDimensionEntry {
                dimension_id: "dim-1".to_string(),
                lab: MetrologyLabSpec {
                    equipment_name: "Zeiss Contura CMM".to_string(),
                    fixture_name: "Datum A-B Nest".to_string(),
                    output_type: Some("variable".to_string()),
                    constraint_state: Some("restrict".to_string()),
                    steps: vec![MetrologyStep {
                        id: "step-1".to_string(),
                        text: "Probe @P1 on Datum A plane".to_string(),
                        mentions: vec![
                            MetrologyStepMention {
                                group: "mtd".to_string(),
                                token: "P1".to_string(),
                                element_kind: Some("point".to_string()),
                                element_id: Some("pt-1".to_string()),
                                figure_id: Some("fig-1".to_string()),
                                annot_target_kind: None,
                                dimension_id: None,
                                point_group_id: None,
                            },
                            MetrologyStepMention {
                                group: "annot".to_string(),
                                token: "@G1".to_string(),
                                element_kind: None,
                                element_id: None,
                                figure_id: None,
                                annot_target_kind: Some("pointGroup".to_string()),
                                dimension_id: None,
                                point_group_id: Some("grp-1".to_string()),
                            },
                        ],
                    }],
                },
                gage: MetrologyGageSpec {
                    gage_name: "Pin Gage 25.00".to_string(),
                    gage_type: "Pin Gage".to_string(),
                    inspection_frequency: Some("5 pcs / shift".to_string()),
                    output_type: Some("attribute".to_string()),
                    constraint_state: Some("free".to_string()),
                    steps: vec![MetrologyStep {
                        id: "gstep-1".to_string(),
                        text: "Check Go/No-Go fit".to_string(),
                        mentions: Vec::new(),
                    }],
                },
                lab_figures: vec![MetrologyFigure {
                    id: "fig-1".to_string(),
                    title: "Drawing View".to_string(),
                    source_kind: "pdf".to_string(),
                    drawing_id: Some("drw-1".to_string()),
                    page: Some(1),
                    asset_id: None,
                    view: MetrologyFigureView {
                        zoom_factor: 1.5,
                        pan_x: 12.0,
                        pan_y: -8.0,
                    },
                    points: vec![MetrologyPoint {
                        id: "pt-1".to_string(),
                        name: "P1".to_string(),
                        x: 0.42,
                        y: 0.31,
                        ref_point_id: None,
                        ref_drawing_point_id: None,
                    }],
                    lines: vec![MetrologyAuxLine {
                        id: "ln-1".to_string(),
                        name: "L1".to_string(),
                        x1: 0.2,
                        y1: 0.3,
                        x2: 0.6,
                        y2: 0.3,
                        construction_kind: Some("fit_line".to_string()),
                        source_point_ids: vec!["pt-1".to_string()],
                        source_line_ids: vec![],
                        start_offset: None,
                        end_offset: None,
                    }],
                    circles: vec![MetrologyCircle {
                        id: "cir-1".to_string(),
                        name: "C1".to_string(),
                        cx: 0.42,
                        cy: 0.31,
                        rx: 0.08,
                        ry: 0.08,
                        source_point_ids: vec!["pt-1".to_string()],
                    }],
                    ellipses: vec![MetrologyEllipse {
                        id: "elp-1".to_string(),
                        name: "E1".to_string(),
                        cx: 0.5,
                        cy: 0.5,
                        rx: 0.12,
                        ry: 0.06,
                        rotation_deg: 25.0,
                        source_point_ids: vec![],
                    }],
                    locked: true,
                    needs_review: Some(false),
                }],
                gage_figures: vec![MetrologyFigure {
                    id: "fig-2".to_string(),
                    title: "Gage Photo".to_string(),
                    source_kind: "image".to_string(),
                    drawing_id: None,
                    page: None,
                    asset_id: Some("asset-1".to_string()),
                    view: MetrologyFigureView {
                        zoom_factor: 1.0,
                        pan_x: 0.0,
                        pan_y: 0.0,
                    },
                    points: vec![],
                    lines: vec![],
                    circles: vec![],
                    ellipses: vec![],
                    locked: false,
                    needs_review: None,
                }],
                updated_at: Some("2026-12-07T06:00:00Z".to_string()),
            },
        );

        project.metrology_designs.push(MetrologyDesign {
            id: "mtd-1".to_string(),
            part_id: "part-1".to_string(),
            drawing_id: "drw-1".to_string(),
            annotset_id: "rev-drw-1-1".to_string(),
            name: "MTD-Rev1".to_string(),
            created_at: "2026-12-07T06:00:00Z".to_string(),
            updated_at: Some("2026-12-07T06:00:00Z".to_string()),
            locked: Some(true),
            locked_at: Some("2026-12-07T06:05:00Z".to_string()),
            included_dimension_ids: Some(vec!["dim-1".to_string()]),
            entries,
            verify: Some(MetrologyVerifyData {
                grr: Some(MetrologyVerifyChannelGrr {
                    lab: Some(MetrologyGrrStudy {
                        settings: MetrologyGrrStudySettings {
                            parts: 10,
                            operators: 3,
                            trials: 3,
                            study_var_multiplier: 6.0,
                            pass_threshold_pct: 10.0,
                            marginal_threshold_pct: 30.0,
                        },
                        rows: vec![MetrologyVerifyRow {
                            id: "vrow-1".to_string(),
                            part: "P1".to_string(),
                            operator: "Op1".to_string(),
                            trial: "1".to_string(),
                            values: HashMap::from([(
                                "dim-1".to_string(),
                                MetrologyCellValue::Text("25.01".to_string()),
                            )]),
                        }],
                    }),
                    gage: None,
                }),
                arr: Some(MetrologyVerifyChannelArr {
                    lab: None,
                    gage: Some(MetrologyArrStudy {
                        settings: MetrologyArrStudySettings {
                            parts: 30,
                            operators: 3,
                            trials: 3,
                            pass_threshold_pct: 90.0,
                            kappa_threshold: 0.75,
                            max_miss_rate_pct: Some(2.0),
                            max_false_alarm_rate_pct: Some(5.0),
                        },
                        standards: HashMap::from([(
                            "P1".to_string(),
                            HashMap::from([("dim-1".to_string(), MetrologyCellValue::Bool(true))]),
                        )]),
                        rows: vec![MetrologyVerifyRow {
                            id: "arow-1".to_string(),
                            part: "P1".to_string(),
                            operator: "Op1".to_string(),
                            trial: "1".to_string(),
                            values: HashMap::from([(
                                "dim-1".to_string(),
                                MetrologyCellValue::Bool(false),
                            )]),
                        }],
                    }),
                }),
            }),
        });
        project.metrology_designs.push(MetrologyDesign {
            id: "mtd-empty".to_string(),
            part_id: "part-1".to_string(),
            drawing_id: "drw-1".to_string(),
            annotset_id: "rev-drw-1-1".to_string(),
            name: "MTD-Empty".to_string(),
            created_at: "2026-12-07T06:00:00Z".to_string(),
            updated_at: None,
            locked: None,
            locked_at: None,
            included_dimension_ids: Some(Vec::new()),
            entries: HashMap::new(),
            verify: None,
        });

        let mut assets_map = HashMap::new();
        assets_map.insert("asset-1".to_string(), png_bytes.clone());

        write_qone_atomic_with_assets(&qone_path, &project, &drawings_map, &assets_map).unwrap();

        let (loaded, _loaded_drawings, loaded_assets, needs_migration) =
            read_qone_with_migration_and_assets(&qone_path).unwrap();
        assert!(!needs_migration);
        assert_eq!(loaded, project);
        assert_eq!(loaded_assets.get("asset-1"), Some(&png_bytes));
    }

    #[test]
    fn metrology_cell_value_supports_booleans_and_legacy_strings() {
        let json = r#"{
            "settings": {
                "parts": 2,
                "operators": 2,
                "trials": 2,
                "passThresholdPct": 90.0,
                "kappaThreshold": 0.75
            },
            "standards": {
                "P1": { "dim-1": true, "dim-2": "NG" }
            },
            "rows": [
                {
                    "id": "r1",
                    "part": "P1",
                    "operator": "Op1",
                    "trial": "1",
                    "values": { "dim-1": false, "dim-2": "OK" }
                }
            ]
        }"#;

        let parsed: MetrologyArrStudy = serde_json::from_str(json).unwrap();
        assert_eq!(
            parsed.standards["P1"]["dim-1"],
            MetrologyCellValue::Bool(true)
        );
        assert_eq!(
            parsed.standards["P1"]["dim-2"],
            MetrologyCellValue::Text("NG".to_string())
        );
        assert_eq!(
            parsed.rows[0].values["dim-1"],
            MetrologyCellValue::Bool(false)
        );
        assert_eq!(
            parsed.rows[0].values["dim-2"],
            MetrologyCellValue::Text("OK".to_string())
        );
        assert_eq!(parsed.settings.max_miss_rate_pct, None);
        assert_eq!(parsed.settings.max_false_alarm_rate_pct, None);

        let serialized = serde_json::to_string(&parsed).unwrap();
        assert!(serialized.contains("\"dim-1\":true"));
        assert!(serialized.contains("\"dim-1\":false"));
    }

    #[test]
    fn metrology_point_reference_fields_round_trip_and_back_compat() {
        let legacy_json = r#"{"id":"pt-1","name":"P1","x":0.25,"y":0.75}"#;
        let legacy: MetrologyPoint = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(legacy.ref_point_id, None);
        assert_eq!(legacy.ref_drawing_point_id, None);
        let legacy_ser = serde_json::to_string(&legacy).unwrap();
        assert!(!legacy_ser.contains("refPointId"));
        assert!(!legacy_ser.contains("refDrawingPointId"));

        let ref_mtd = MetrologyPoint {
            id: "pt-2".to_string(),
            name: "P1".to_string(),
            x: 0.5,
            y: 0.5,
            ref_point_id: Some("pt-1".to_string()),
            ref_drawing_point_id: None,
        };
        let ref_mtd_json = serde_json::to_string(&ref_mtd).unwrap();
        assert!(ref_mtd_json.contains("\"refPointId\":\"pt-1\""));
        assert!(!ref_mtd_json.contains("refDrawingPointId"));
        assert_eq!(
            serde_json::from_str::<MetrologyPoint>(&ref_mtd_json).unwrap(),
            ref_mtd
        );

        let ref_drw = MetrologyPoint {
            id: "pt-3".to_string(),
            name: "Y1".to_string(),
            x: 0.1,
            y: 0.9,
            ref_point_id: None,
            ref_drawing_point_id: Some("dim-pt-1".to_string()),
        };
        let ref_drw_json = serde_json::to_string(&ref_drw).unwrap();
        assert!(ref_drw_json.contains("\"refDrawingPointId\":\"dim-pt-1\""));
        assert!(!ref_drw_json.contains("refPointId"));
        assert_eq!(
            serde_json::from_str::<MetrologyPoint>(&ref_drw_json).unwrap(),
            ref_drw
        );
    }
}
