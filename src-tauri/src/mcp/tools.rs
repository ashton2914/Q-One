use crate::mcp::validation::{
    build_validated_review, current_iso_timestamp, CreateReviewInput, McpCreatedReviewPayload,
    AI_REVIEW_PREFIX, VALID_ANNOTATION_KINDS, VALID_GDT_SYMBOLS, VALID_MATERIAL_CONDITIONS,
    VALID_UNITS,
};
use crate::project::{Dimension, DrawingEntry, ProjectData};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub struct ToolExecutionOutcome {
    pub text: String,
    pub is_error: bool,
    pub created_review: Option<McpCreatedReviewPayload>,
}

impl ToolExecutionOutcome {
    fn ok_json(val: Value) -> Self {
        Self {
            text: serde_json::to_string_pretty(&val).unwrap_or_else(|_| "{}".to_string()),
            is_error: false,
            created_review: None,
        }
    }

    fn err(msg: impl Into<String>) -> Self {
        Self {
            text: msg.into(),
            is_error: true,
            created_review: None,
        }
    }
}

fn dimension_item_schema() -> Value {
    let gdt_schema = json!({
        "type": "object",
        "description": "Required for kind 'gdt'.",
        "properties": {
            "symbol": { "type": "string", "enum": VALID_GDT_SYMBOLS },
            "diameterZone": { "type": "boolean", "default": false },
            "tolerance": { "type": "string" },
            "materialCondition": { "type": "string", "enum": VALID_MATERIAL_CONDITIONS, "default": "" },
            "datums": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "datum": { "type": "string" },
                        "materialCondition": { "type": "string", "enum": VALID_MATERIAL_CONDITIONS, "default": "" }
                    },
                    "required": ["datum"]
                }
            }
        },
        "required": ["symbol", "tolerance"]
    });

    let point_schema = json!({
        "type": "object",
        "description": "Required for kind 'point'; at least one of x, y, or z must be non-empty.",
        "properties": {
            "x": { "type": "string" },
            "y": { "type": "string" },
            "z": { "type": "string" },
            "datums": { "type": "array", "items": { "type": "string" } }
        }
    });

    let marker_schema = json!({
        "type": "object",
        "description": "Optional normalized [0..1] bounding box on the drawing page.",
        "properties": {
            "x": { "type": "number", "minimum": 0, "maximum": 1 },
            "y": { "type": "number", "minimum": 0, "maximum": 1 },
            "width": { "type": "number", "exclusiveMinimum": 0, "maximum": 1 },
            "height": { "type": "number", "exclusiveMinimum": 0, "maximum": 1 },
            "page": { "type": "integer", "minimum": 1 }
        },
        "required": ["x", "y"]
    });

    json!({
        "type": "object",
        "properties": {
            "tempId": {
                "type": "string",
                "description": "Optional local reference ID unique within this call, used by linkedPointRefs, linkedPointSets, linkedNoteRefs, and pointGroups."
            },
            "kind": {
                "type": "string",
                "enum": VALID_ANNOTATION_KINDS,
                "description": "Annotation kind. Required fields per kind: linear -> nominal; gdt -> gdt{symbol, tolerance}; non_dimensional/note -> notes; point -> point{x|y|z}; datum -> name."
            },
            "name": {
                "type": "string",
                "description": "Annotation identifier/balloon label (e.g. '101', 'A', 'P1', 'N1')."
            },
            "page": {
                "type": "integer",
                "minimum": 1,
                "description": "1-based page number (required for all kinds except 'datum')."
            },
            "balloonNumber": { "type": "integer", "minimum": 1 },
            "dimensionType": { "type": "string", "description": "Optional classification tag such as CTQ, CTF, SPC." },
            "quantity": { "type": "integer", "minimum": 1, "default": 1 },
            "nominal": { "type": "string", "description": "Required for kind 'linear'." },
            "upperTol": { "type": "string" },
            "lowerTol": { "type": "string" },
            "unit": { "type": "string", "enum": VALID_UNITS },
            "notes": { "type": "string", "description": "Required for kinds 'non_dimensional' and 'note'." },
            "gdt": gdt_schema,
            "point": point_schema,
            "linkedPointRefs": {
                "type": "array",
                "items": { "type": "string" },
                "description": "tempIds of 'point' annotations in this call."
            },
            "linkedPointSets": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string" },
                        "pointRefs": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["pointRefs"]
                }
            },
            "linkedNoteRefs": {
                "type": "array",
                "items": { "type": "string" },
                "description": "tempIds of 'note' annotations in this call."
            },
            "marker": marker_schema
        },
        "required": ["kind", "name"]
    })
}

pub fn list_tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "get_project_overview",
            "description": "Return metadata for the currently open Q-One project, including its BOM parts hierarchy and all attached drawings with page counts and review counts. Call this first to obtain valid drawingId values.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        }),
        json!({
            "name": "list_reviews",
            "description": "List all Reviews (AnnotationRevisions) across the currently open Q-One project, or filtered to a single drawingId, including annotation counts broken down by kind.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "drawingId": {
                        "type": "string",
                        "description": "Optional drawing ID to filter reviews to a single drawing."
                    }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        }),
        json!({
            "name": "get_review",
            "description": "Fetch the complete contents of a specific Review, including revision metadata, all dimensions/annotations, and all point groups.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "drawingId": {
                        "type": "string",
                        "description": "The drawing ID containing the review."
                    },
                    "reviewId": {
                        "type": "string",
                        "description": "Exact review (AnnotationRevision) ID. Provide either reviewId or reviewName."
                    },
                    "reviewName": {
                        "type": "string",
                        "description": "Case-insensitive review title (e.g. 'Review 1'). Provide either reviewId or reviewName."
                    }
                },
                "required": ["drawingId"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        }),
        json!({
            "name": "search_reviews",
            "description": "Search annotations across all existing Reviews in the open project by text query, drawingId, reviewId, annotation kind, or page number.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Case-insensitive substring matching review name, dimension name, dimensionType, nominal, notes, GD&T symbol/tolerance/datums, or point coordinates."
                    },
                    "drawingId": { "type": "string" },
                    "reviewId": { "type": "string" },
                    "kind": {
                        "type": "string",
                        "enum": VALID_ANNOTATION_KINDS
                    },
                    "page": {
                        "type": "integer",
                        "minimum": 1
                    },
                    "limit": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 200,
                        "default": 50
                    }
                },
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false
            }
        }),
        json!({
            "name": "create_review",
            "description": "Atomically create a brand-new Review with its complete set of annotations and optional point groups on a target drawing. Append-only: NEVER modifies or deletes any existing review (including prior AI-generated reviews) and never changes the drawing's Selected review. The review title is automatically prefixed with 'AI Generate - ' and deduplicated if needed.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "drawingId": {
                        "type": "string",
                        "description": "Target drawing ID from get_project_overview."
                    },
                    "title": {
                        "type": "string",
                        "description": "Descriptive review title. Automatically prefixed with 'AI Generate - ' (e.g. 'Rev A Pass 1' -> 'AI Generate - Rev A Pass 1')."
                    },
                    "dimensions": {
                        "type": "array",
                        "description": "Complete list of annotations for this new review.",
                        "items": dimension_item_schema()
                    },
                    "pointGroups": {
                        "type": "array",
                        "description": "Optional collapsible point groups referencing point tempIds on the same page.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "page": { "type": "integer", "minimum": 1 },
                                "name": { "type": "string" },
                                "pointRefs": { "type": "array", "items": { "type": "string" }, "minItems": 1 }
                            },
                            "required": ["page", "name", "pointRefs"]
                        }
                    }
                },
                "required": ["drawingId", "title", "dimensions"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": false,
                "openWorldHint": false
            }
        }),
    ]
}

fn dim_drawing_id(dim: &Dimension) -> Option<&str> {
    dim.drawing_id
        .as_deref()
        .or_else(|| dim.marker.as_ref().map(|m| m.drawing_id.as_str()))
}

fn dim_belongs_to_review(dim: &Dimension, drawing: &DrawingEntry, review_id: &str) -> bool {
    if dim_drawing_id(dim) != Some(drawing.id.as_str()) {
        return false;
    }
    match dim.annotation_revision_id.as_deref() {
        Some(rid) => rid == review_id,
        None => {
            let fallback_rev_id = drawing.latest_annotation_revision_id.as_deref().or_else(|| {
                drawing
                    .annotation_revisions
                    .iter()
                    .find(|r| !r.name.starts_with(AI_REVIEW_PREFIX))
                    .map(|r| r.id.as_str())
            });
            fallback_rev_id == Some(review_id)
        }
    }
}

fn dim_matches_query(dim: &Dimension, review_name: &str, q_lower: &str) -> bool {
    if review_name.to_lowercase().contains(q_lower)
        || dim.name.to_lowercase().contains(q_lower)
        || dim.dimension_type.to_lowercase().contains(q_lower)
        || dim.nominal.to_lowercase().contains(q_lower)
        || dim.notes.to_lowercase().contains(q_lower)
    {
        return true;
    }
    if let Some(gdt) = &dim.gdt {
        if gdt.symbol.to_lowercase().contains(q_lower)
            || gdt.tolerance.to_lowercase().contains(q_lower)
            || gdt
                .datums
                .iter()
                .any(|d| d.datum.to_lowercase().contains(q_lower))
        {
            return true;
        }
    }
    if let Some(pt) = &dim.point {
        if pt.x.to_lowercase().contains(q_lower)
            || pt.y.to_lowercase().contains(q_lower)
            || pt.z.to_lowercase().contains(q_lower)
            || pt.datums.iter().any(|d| d.to_lowercase().contains(q_lower))
        {
            return true;
        }
    }
    false
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListReviewsArgs {
    drawing_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GetReviewArgs {
    drawing_id: String,
    review_id: Option<String>,
    review_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchReviewsArgs {
    query: Option<String>,
    drawing_id: Option<String>,
    review_id: Option<String>,
    kind: Option<String>,
    page: Option<u32>,
    limit: Option<usize>,
}

pub fn execute_tool(
    project_opt: &mut Option<ProjectData>,
    name: &str,
    args: Value,
) -> ToolExecutionOutcome {
    let Some(project) = project_opt.as_mut() else {
        return ToolExecutionOutcome::err(
            "No project is currently open in Q-One. Open a .qone project in Q-One first.",
        );
    };

    match name {
        "get_project_overview" => {
            let drawings: Vec<Value> = project
                .drawings
                .iter()
                .map(|d| {
                    json!({
                        "id": d.id,
                        "version": d.version,
                        "filename": d.filename,
                        "pageCount": d.page_count,
                        "reviewCount": d.annotation_revisions.len(),
                        "latestAnnotationRevisionId": d.latest_annotation_revision_id
                    })
                })
                .collect();
            ToolExecutionOutcome::ok_json(json!({
                "projectId": project.project_id,
                "name": project.name,
                "createdAt": project.created_at,
                "updatedAt": project.updated_at,
                "parts": project.parts,
                "drawings": drawings
            }))
        }
        "list_reviews" => {
            let parsed: ListReviewsArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return ToolExecutionOutcome::err(format!("Invalid arguments: {e}")),
            };
            if let Some(ref did) = parsed.drawing_id {
                if !project.drawings.iter().any(|d| d.id == *did) {
                    return ToolExecutionOutcome::err(format!(
                        "Drawing '{did}' not found in the currently open project."
                    ));
                }
            }
            let mut reviews = Vec::new();
            for drawing in &project.drawings {
                if let Some(ref did) = parsed.drawing_id {
                    if drawing.id != *did {
                        continue;
                    }
                }
                for rev in &drawing.annotation_revisions {
                    let mut counts: HashMap<&str, usize> = HashMap::from([
                        ("linear", 0),
                        ("gdt", 0),
                        ("non_dimensional", 0),
                        ("note", 0),
                        ("point", 0),
                        ("datum", 0),
                    ]);
                    let mut dim_count = 0usize;
                    for dim in &project.dimensions {
                        if dim_belongs_to_review(dim, drawing, &rev.id) {
                            dim_count += 1;
                            if let Some(entry) = counts.get_mut(dim.kind.as_str()) {
                                *entry += 1;
                            }
                        }
                    }
                    let pg_count = project
                        .point_groups
                        .iter()
                        .filter(|g| {
                            g.drawing_id == drawing.id
                                && g.annotation_revision_id.as_deref() == Some(rev.id.as_str())
                        })
                        .count();
                    reviews.push(json!({
                        "drawingId": drawing.id,
                        "drawingFilename": drawing.filename,
                        "drawingVersion": drawing.version,
                        "reviewId": rev.id,
                        "name": rev.name,
                        "isSelected": drawing.latest_annotation_revision_id.as_deref() == Some(rev.id.as_str()),
                        "createdAt": rev.created_at,
                        "updatedAt": rev.updated_at,
                        "dimensionCount": dim_count,
                        "pointGroupCount": pg_count,
                        "countsByKind": counts
                    }));
                }
            }
            ToolExecutionOutcome::ok_json(json!({ "reviews": reviews }))
        }
        "get_review" => {
            let parsed: GetReviewArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return ToolExecutionOutcome::err(format!("Invalid arguments: {e}")),
            };
            let Some(drawing) = project.drawings.iter().find(|d| d.id == parsed.drawing_id) else {
                return ToolExecutionOutcome::err(format!(
                    "Drawing '{}' not found in the currently open project.",
                    parsed.drawing_id
                ));
            };
            let target_rev = if let Some(ref rid) = parsed.review_id {
                drawing.annotation_revisions.iter().find(|r| r.id == *rid)
            } else if let Some(ref rname) = parsed.review_name {
                let needle = rname.trim().to_lowercase();
                drawing
                    .annotation_revisions
                    .iter()
                    .find(|r| r.name.trim().to_lowercase() == needle)
            } else {
                let available: Vec<String> = drawing
                    .annotation_revisions
                    .iter()
                    .map(|r| format!("{} ({})", r.name, r.id))
                    .collect();
                return ToolExecutionOutcome::err(format!(
                    "Provide either reviewId or reviewName. Available reviews for drawing '{}': {}",
                    drawing.id,
                    if available.is_empty() {
                        "(none)".to_string()
                    } else {
                        available.join(", ")
                    }
                ));
            };
            let Some(rev) = target_rev else {
                return ToolExecutionOutcome::err(format!(
                    "Review not found on drawing '{}'.",
                    drawing.id
                ));
            };
            let dims: Vec<&Dimension> = project
                .dimensions
                .iter()
                .filter(|dim| dim_belongs_to_review(dim, drawing, &rev.id))
                .collect();
            let groups: Vec<_> = project
                .point_groups
                .iter()
                .filter(|g| {
                    g.drawing_id == drawing.id
                        && g.annotation_revision_id.as_deref() == Some(rev.id.as_str())
                })
                .collect();
            ToolExecutionOutcome::ok_json(json!({
                "drawing": {
                    "id": drawing.id,
                    "version": drawing.version,
                    "filename": drawing.filename,
                    "pageCount": drawing.page_count
                },
                "review": {
                    "id": rev.id,
                    "name": rev.name,
                    "createdAt": rev.created_at,
                    "updatedAt": rev.updated_at,
                    "isSelected": drawing.latest_annotation_revision_id.as_deref() == Some(rev.id.as_str()),
                    "reviewResults": rev.review_results
                },
                "dimensions": dims,
                "pointGroups": groups
            }))
        }
        "search_reviews" => {
            let parsed: SearchReviewsArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return ToolExecutionOutcome::err(format!("Invalid arguments: {e}")),
            };
            let limit = parsed.limit.unwrap_or(50).clamp(1, 200);
            let q_lower = parsed
                .query
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_lowercase);

            let mut total_matches = 0usize;
            let mut matches = Vec::new();

            for drawing in &project.drawings {
                if let Some(ref did) = parsed.drawing_id {
                    if drawing.id != *did {
                        continue;
                    }
                }
                for rev in &drawing.annotation_revisions {
                    if let Some(ref rid) = parsed.review_id {
                        if rev.id != *rid {
                            continue;
                        }
                    }
                    for dim in &project.dimensions {
                        if !dim_belongs_to_review(dim, drawing, &rev.id) {
                            continue;
                        }
                        if let Some(ref kind) = parsed.kind {
                            if dim.kind != *kind {
                                continue;
                            }
                        }
                        if let Some(page) = parsed.page {
                            let dim_page = dim.marker.as_ref().map(|m| m.page).or(dim.page);
                            if dim_page != Some(page) {
                                continue;
                            }
                        }
                        if let Some(ref q) = q_lower {
                            if !dim_matches_query(dim, &rev.name, q) {
                                continue;
                            }
                        }
                        total_matches += 1;
                        if matches.len() < limit {
                            matches.push(json!({
                                "drawingId": drawing.id,
                                "drawingFilename": drawing.filename,
                                "reviewId": rev.id,
                                "reviewName": rev.name,
                                "dimension": dim
                            }));
                        }
                    }
                }
            }

            ToolExecutionOutcome::ok_json(json!({
                "totalMatches": total_matches,
                "truncated": total_matches > matches.len(),
                "matches": matches
            }))
        }
        "create_review" => {
            let parsed: CreateReviewInput = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => {
                    return ToolExecutionOutcome::err(format!(
                        "Invalid create_review payload: {e}"
                    ))
                }
            };
            let (payload, temp_id_map) = match build_validated_review(project, parsed) {
                Ok(res) => res,
                Err(errs) => {
                    return ToolExecutionOutcome::err(format!(
                        "Validation failed ({} error{}):\n- {}",
                        errs.len(),
                        if errs.len() == 1 { "" } else { "s" },
                        errs.join("\n- ")
                    ));
                }
            };

            if let Some(drawing) = project
                .drawings
                .iter_mut()
                .find(|d| d.id == payload.drawing_id)
            {
                drawing.annotation_revisions.push(payload.revision.clone());
            }
            project.dimensions.extend(payload.dimensions.clone());
            project.point_groups.extend(payload.point_groups.clone());
            project.updated_at = current_iso_timestamp();

            let summary = json!({
                "drawingId": payload.drawing_id,
                "reviewId": payload.revision.id,
                "reviewName": payload.revision.name,
                "createdAt": payload.revision.created_at,
                "dimensionCount": payload.dimensions.len(),
                "pointGroupCount": payload.point_groups.len(),
                "tempIdMap": temp_id_map
            });
            ToolExecutionOutcome {
                text: serde_json::to_string_pretty(&summary).unwrap_or_else(|_| "{}".to_string()),
                is_error: false,
                created_review: Some(payload),
            }
        }
        unknown => ToolExecutionOutcome::err(format!(
            "Unknown tool '{unknown}'. Available tools: get_project_overview, list_reviews, get_review, search_reviews, create_review."
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{
        AnnotationRevision, Dimension, DrawingEntry, Part, CURRENT_SCHEMA_VERSION,
    };
    use serde_json::json;
    use std::collections::HashMap;

    fn sample_project() -> ProjectData {
        ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-1".to_string(),
            name: "Bracket".to_string(),
            created_at: "2026-11-30T00:00:00Z".to_string(),
            updated_at: "2026-11-30T00:00:00Z".to_string(),
            parts: vec![Part {
                id: "part-1".to_string(),
                parent_id: None,
                name: "Bracket".to_string(),
                part_number: "BR-01".to_string(),
                revision: "A".to_string(),
                notes: String::new(),
                drawing_ids: vec!["drw-1".to_string(), "drw-legacy".to_string()],
                latest_drawing_id: Some("drw-1".to_string()),
            }],
            drawings: vec![
                DrawingEntry {
                    id: "drw-1".to_string(),
                    version: "Rev A".to_string(),
                    filename: "bracket.pdf".to_string(),
                    archive_path: "drawings/drw-1.pdf".to_string(),
                    page_count: 2,
                    annotation_revisions: vec![AnnotationRevision {
                        id: "rev-1".to_string(),
                        name: "Review 1".to_string(),
                        created_at: "2026-11-30T00:00:00Z".to_string(),
                        updated_at: Some("2026-11-30T00:00:00Z".to_string()),
                        review_results: HashMap::new(),
                    }],
                    latest_annotation_revision_id: Some("rev-1".to_string()),
                },
                DrawingEntry {
                    id: "drw-legacy".to_string(),
                    version: "Rev 0".to_string(),
                    filename: "legacy.pdf".to_string(),
                    archive_path: "drawings/drw-legacy.pdf".to_string(),
                    page_count: 1,
                    annotation_revisions: vec![],
                    latest_annotation_revision_id: None,
                },
            ],
            dimensions: vec![Dimension {
                id: "dim-1".to_string(),
                drawing_id: Some("drw-1".to_string()),
                annotation_revision_id: Some("rev-1".to_string()),
                page: Some(1),
                kind: "linear".to_string(),
                balloon_number: 1,
                dimension_type: "CTQ".to_string(),
                name: "101".to_string(),
                quantity: 1,
                nominal: "12.50".to_string(),
                upper_tol: "+0.05".to_string(),
                lower_tol: "-0.05".to_string(),
                unit: "mm".to_string(),
                notes: "Mounting hole pitch".to_string(),
                gdt: None,
                point: None,
                linked_point_ids: vec![],
                linked_point_sets: vec![],
                linked_note_ids: vec![],
                marker: None,
            }],
            point_groups: vec![],
            workspace_state: None,
        }
    }

    #[test]
    fn exposes_only_the_five_read_and_create_tools() {
        let defs = list_tool_definitions();
        let names: Vec<&str> = defs
            .iter()
            .filter_map(|d| d.get("name").and_then(|n| n.as_str()))
            .collect();
        assert_eq!(
            names,
            vec![
                "get_project_overview",
                "list_reviews",
                "get_review",
                "search_reviews",
                "create_review"
            ]
        );
    }

    #[test]
    fn returns_error_when_no_project_is_open() {
        let mut proj: Option<ProjectData> = None;
        let out = execute_tool(&mut proj, "get_project_overview", json!({}));
        assert!(out.is_error);
        assert!(out.text.contains("No project is currently open"));
    }

    #[test]
    fn read_tools_inspect_overview_list_get_and_search_including_legacy_drawings() {
        let mut proj = Some(sample_project());

        let overview = execute_tool(&mut proj, "get_project_overview", json!({}));
        assert!(!overview.is_error);
        let ov_val: Value = serde_json::from_str(&overview.text).unwrap();
        assert_eq!(ov_val["name"], "Bracket");
        assert_eq!(ov_val["drawings"].as_array().unwrap().len(), 2);

        let listed = execute_tool(&mut proj, "list_reviews", json!({}));
        assert!(!listed.is_error);
        let list_val: Value = serde_json::from_str(&listed.text).unwrap();
        assert_eq!(list_val["reviews"].as_array().unwrap().len(), 1);

        let got = execute_tool(
            &mut proj,
            "get_review",
            json!({ "drawingId": "drw-1", "reviewName": "Review 1" }),
        );
        assert!(!got.is_error);
        let got_val: Value = serde_json::from_str(&got.text).unwrap();
        assert_eq!(got_val["dimensions"].as_array().unwrap().len(), 1);

        let searched = execute_tool(
            &mut proj,
            "search_reviews",
            json!({ "query": "mounting", "kind": "linear" }),
        );
        assert!(!searched.is_error);
        let search_val: Value = serde_json::from_str(&searched.text).unwrap();
        assert_eq!(search_val["totalMatches"], 1);
    }

    #[test]
    fn create_review_is_append_only_and_preserves_existing_reviews_and_selected() {
        let mut proj = Some(sample_project());
        let original_dim = proj.as_ref().unwrap().dimensions[0].clone();

        let out = execute_tool(
            &mut proj,
            "create_review",
            json!({
                "drawingId": "drw-1",
                "title": "First AI Pass",
                "dimensions": [
                    {
                        "kind": "linear",
                        "name": "102",
                        "page": 1,
                        "nominal": "40.00",
                        "upperTol": "+0.10",
                        "lowerTol": "-0.10"
                    }
                ]
            }),
        );
        assert!(!out.is_error, "unexpected error: {}", out.text);
        let created = out.created_review.expect("should return created payload");
        assert_eq!(created.revision.name, "AI Generate - First AI Pass");

        let p = proj.as_ref().unwrap();
        assert_eq!(p.drawings[0].annotation_revisions.len(), 2);
        assert_eq!(
            p.drawings[0].latest_annotation_revision_id.as_deref(),
            Some("rev-1")
        );
        assert_eq!(p.dimensions[0], original_dim);
        assert_eq!(p.dimensions.len(), 2);
    }

    #[test]
    fn legacy_none_revision_dims_do_not_double_count_or_leak_into_ai_reviews() {
        let mut project = sample_project();
        // Add a second revision to drw-1 and make rev-2 the latest, plus a legacy None-revision dim
        project.drawings[0].annotation_revisions.push(AnnotationRevision {
            id: "rev-2".to_string(),
            name: "Review 2".to_string(),
            created_at: "2026-11-30T01:00:00Z".to_string(),
            updated_at: None,
            review_results: HashMap::new(),
        });
        project.drawings[0].latest_annotation_revision_id = Some("rev-2".to_string());
        project.dimensions.push(Dimension {
            id: "dim-none-rev".to_string(),
            drawing_id: Some("drw-1".to_string()),
            annotation_revision_id: None,
            page: Some(1),
            kind: "datum".to_string(),
            balloon_number: 2,
            dimension_type: String::new(),
            name: "A".to_string(),
            quantity: 1,
            nominal: String::new(),
            upper_tol: String::new(),
            lower_tol: String::new(),
            unit: String::new(),
            notes: String::new(),
            gdt: None,
            point: None,
            linked_point_ids: vec![],
            linked_point_sets: vec![],
            linked_note_ids: vec![],
            marker: None,
        });
        // Add a legacy None-revision dim on drw-legacy (which has empty annotation_revisions)
        project.dimensions.push(Dimension {
            id: "dim-legacy-unassigned".to_string(),
            drawing_id: Some("drw-legacy".to_string()),
            annotation_revision_id: None,
            page: Some(1),
            kind: "datum".to_string(),
            balloon_number: 1,
            dimension_type: String::new(),
            name: "B".to_string(),
            quantity: 1,
            nominal: String::new(),
            upper_tol: String::new(),
            lower_tol: String::new(),
            unit: String::new(),
            notes: String::new(),
            gdt: None,
            point: None,
            linked_point_ids: vec![],
            linked_point_sets: vec![],
            linked_note_ids: vec![],
            marker: None,
        });

        let mut opt = Some(project);

        // rev-1 should have 1 dim (dim-1), rev-2 should have 1 dim (dim-none-rev) — NOT double-counted!
        let r1 = execute_tool(&mut opt, "get_review", json!({ "drawingId": "drw-1", "reviewId": "rev-1" }));
        let r1_val: Value = serde_json::from_str(&r1.text).unwrap();
        assert_eq!(r1_val["dimensions"].as_array().unwrap().len(), 1);

        let r2 = execute_tool(&mut opt, "get_review", json!({ "drawingId": "drw-1", "reviewId": "rev-2" }));
        let r2_val: Value = serde_json::from_str(&r2.text).unwrap();
        assert_eq!(r2_val["dimensions"].as_array().unwrap().len(), 1);

        // Creating an AI review on drw-legacy must NOT attribute dim-legacy-unassigned to the new AI review
        let created = execute_tool(
            &mut opt,
            "create_review",
            json!({
                "drawingId": "drw-legacy",
                "title": "Legacy AI Pass",
                "dimensions": [{ "kind": "datum", "name": "C" }]
            }),
        );
        assert!(!created.is_error);
        let ai_rev_id = created.created_review.unwrap().revision.id;
        let ai_got = execute_tool(
            &mut opt,
            "get_review",
            json!({ "drawingId": "drw-legacy", "reviewId": ai_rev_id }),
        );
        let ai_val: Value = serde_json::from_str(&ai_got.text).unwrap();
        assert_eq!(ai_val["dimensions"].as_array().unwrap().len(), 1);
        assert_eq!(ai_val["dimensions"][0]["name"], "C");
    }
}
