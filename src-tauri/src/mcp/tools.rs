use crate::mcp::compare::{build_annotset_comparison, CompareDiffStatus};
use crate::mcp::grid::format_marker_location;
use crate::mcp::validation::{
    build_cloned_annotset_with_discussions, build_validated_annotset, current_iso_timestamp,
    AddAnnotsetDiscussionsInput, CreateAnnotsetInput, McpCreatedAnnotsetPayload, AI_ANNOTSET_PREFIX,
    VALID_ANNOTATION_KINDS, VALID_GDT_SYMBOLS, VALID_MATERIAL_CONDITIONS, VALID_UNITS,
};
use crate::mcp::McpWindowProjectEntry;
use crate::project::{Dimension, DiscussionThread, DrawingEntry, PageGridConfig, ProjectData};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPageRequest {
    pub request_id: String,
    pub drawing_id: String,
    pub page: u32,
    pub scale: f64,
    pub annotset_id: Option<String>,
    pub annotset_name: Option<String>,
    pub dimensions: Vec<Dimension>,
    #[serde(default)]
    pub page_grid: Option<PageGridConfig>,
}

#[derive(Debug, Clone)]
pub struct PreparedRenderPage {
    pub request: RenderPageRequest,
    pub annotset_dimensions: Vec<Dimension>,
    pub all_page_grids: Vec<PageGridConfig>,
    pub discussions: Vec<DiscussionThread>,
    pub include_all_annotset_annotations: bool,
    pub total_annotset_dimensions: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPageResult {
    pub png_base64: String,
    pub width: u32,
    pub height: u32,
    pub rendered_marker_count: usize,
    #[serde(default)]
    pub rendered_grid: bool,
}

pub fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn sanitize_export_filename(filename: &str) -> String {
    let cleaned: String = filename
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('.');
    if trimmed.is_empty() {
        "drawing.pdf".to_string()
    } else if trimmed.to_lowercase().ends_with(".pdf") {
        trimmed.to_string()
    } else {
        format!("{trimmed}.pdf")
    }
}

#[derive(Debug, Clone)]
pub struct ToolExecutionOutcome {
    pub text: String,
    pub is_error: bool,
    pub created_annotset: Option<McpCreatedAnnotsetPayload>,
}

impl ToolExecutionOutcome {
    pub(crate) fn ok_json(val: Value) -> Self {
        Self {
            text: serde_json::to_string_pretty(&val).unwrap_or_else(|_| "{}".to_string()),
            is_error: false,
            created_annotset: None,
        }
    }

    fn err(msg: impl Into<String>) -> Self {
        Self {
            text: msg.into(),
            is_error: true,
            created_annotset: None,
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
                "description": "Annotation kind. Required fields per kind: linear -> nominal; gdt -> gdt{symbol, tolerance}; requirement/note -> notes; point -> point{x|y|z}; datum -> name."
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
            "notes": { "type": "string", "description": "Required for kinds 'requirement' and 'note'." },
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

fn with_project_id_prop(mut tool_def: Value) -> Value {
    if let Some(props) = tool_def
        .pointer_mut("/inputSchema/properties")
        .and_then(|v| v.as_object_mut())
    {
        props.insert(
            "projectId".to_string(),
            json!({
                "type": "string",
                "description": "Optional projectId or windowLabel to target when multiple Q-One project windows are open. Call list_open_projects to discover open projects. Optional when only one project is open."
            }),
        );
    }
    tool_def
}

pub fn list_tool_definitions() -> Vec<Value> {
    let mut tools = vec![json!({
        "name": "list_open_projects",
        "description": "List all Q-One projects currently open across desktop windows, including windowLabel, projectId, projectName, filePath, and counts. Call this first when multiple Q-One windows may be open to obtain projectId values.",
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
    })];

    let project_tools = vec![
        json!({
            "name": "get_project_overview",
            "description": "Return metadata for the currently open Q-One project, including its BOM parts hierarchy and all attached drawings with page counts and annotset counts. Call this first to obtain valid drawingId values.",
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
            "name": "list_annotsets",
            "description": "List all Annotsets across the currently open Q-One project, or filtered to a single drawingId, including annotation counts broken down by kind.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "drawingId": {
                        "type": "string",
                        "description": "Optional drawing ID to filter annotsets to a single drawing."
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
            "name": "get_annotset",
            "description": "Fetch the complete contents of a specific Annotset, including metadata, all dimensions/annotations, and all point groups.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "drawingId": {
                        "type": "string",
                        "description": "The drawing ID containing the annotset."
                    },
                    "annotsetId": {
                        "type": "string",
                        "description": "Exact annotset ID. Provide either annotsetId or annotsetName."
                    },
                    "annotsetName": {
                        "type": "string",
                        "description": "Case-insensitive annotset title (e.g. 'Annotset 1'). Provide either annotsetId or annotsetName."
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
            "name": "search_annotsets",
            "description": "Search annotations across all existing Annotsets in the open project by text query, drawingId, annotsetId, annotation kind, or page number.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Case-insensitive substring matching annotset name, dimension name, dimensionType, nominal, notes, GD&T symbol/tolerance/datums, or point coordinates."
                    },
                    "drawingId": { "type": "string" },
                    "annotsetId": { "type": "string" },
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
            "name": "get_drawing_pdf",
            "description": "Export the original raw PDF of a drawing from the currently open Q-One project to a local temporary file path (for local PDF/OCR tools) and optionally include base64-encoded PDF bytes.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "drawingId": {
                        "type": "string",
                        "description": "The drawing ID from get_project_overview."
                    },
                    "includeBase64": {
                        "type": "boolean",
                        "default": false,
                        "description": "Set true to also include base64-encoded PDF bytes in the response (useful for remote/sandboxed clients)."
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
            "name": "render_drawing_page",
            "description": "Render a specific page of a drawing as a native MCP PNG image. When annotsetId or annotsetName is omitted, returns the clean original drawing page; when provided, overlays all markers, balloon numbers, point labels, and the page Grid lines/zone labels from that Annotset onto the rendered page, and returns the page's annotations (with grid zone locations), pageGrid config, and the Annotset's discussions in the accompanying JSON.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "drawingId": {
                        "type": "string",
                        "description": "The drawing ID from get_project_overview."
                    },
                    "page": {
                        "type": "integer",
                        "minimum": 1,
                        "description": "1-based page number to render (1..=pageCount)."
                    },
                    "annotsetId": {
                        "type": "string",
                        "description": "Optional Annotset ID whose markers/balloons, Grid lines, annotations, and discussions should be included."
                    },
                    "annotsetName": {
                        "type": "string",
                        "description": "Optional case-insensitive Annotset name whose markers/balloons, Grid lines, annotations, and discussions should be included (ignored if annotsetId is provided)."
                    },
                    "scale": {
                        "type": "number",
                        "minimum": 0.5,
                        "maximum": 4.0,
                        "default": 2.0,
                        "description": "Render scale factor (0.5 to 4.0, default 2.0 for crisp CAD dimension legibility)."
                    },
                    "includeAllAnnotsetAnnotations": {
                        "type": "boolean",
                        "default": false,
                        "description": "When true, include all annotations across every page of the Annotset instead of only the requested page (plus datums)."
                    }
                },
                "required": ["drawingId", "page"],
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
            "name": "compare_annotsets",
            "description": "Compare two Annotsets (same drawing or across different drawings/revisions) using Q-One's canonical annotation diffing logic, returning summary counts and per-row diffs (same, modified, added, removed) with changedFields.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "baseDrawingId": {
                        "type": "string",
                        "description": "Drawing ID containing the baseline Annotset."
                    },
                    "baseAnnotsetId": {
                        "type": "string",
                        "description": "Baseline Annotset ID. Provide either baseAnnotsetId or baseAnnotsetName."
                    },
                    "baseAnnotsetName": {
                        "type": "string",
                        "description": "Case-insensitive baseline Annotset name. Provide either baseAnnotsetId or baseAnnotsetName."
                    },
                    "currentDrawingId": {
                        "type": "string",
                        "description": "Drawing ID containing the current Annotset (defaults to baseDrawingId when omitted)."
                    },
                    "currentAnnotsetId": {
                        "type": "string",
                        "description": "Current Annotset ID. Provide either currentAnnotsetId or currentAnnotsetName."
                    },
                    "currentAnnotsetName": {
                        "type": "string",
                        "description": "Case-insensitive current Annotset name. Provide either currentAnnotsetId or currentAnnotsetName."
                    },
                    "statusFilter": {
                        "type": "array",
                        "items": {
                            "type": "string",
                            "enum": ["same", "modified", "added", "removed"]
                        },
                        "description": "Optional filter to return only rows matching these statuses (e.g. ['modified', 'added', 'removed'])."
                    }
                },
                "required": ["baseDrawingId"],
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
            "name": "create_annotset",
            "description": "Atomically create a brand-new Annotset with its complete set of annotations, optional point groups, and optional discussions on a target drawing. Append-only: NEVER modifies or deletes any existing annotset (including prior AI-generated annotsets) and never changes the drawing's Selected annotset. The annotset title is automatically prefixed with 'AI Generate - ' and deduplicated if needed.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "drawingId": {
                        "type": "string",
                        "description": "Target drawing ID from get_project_overview."
                    },
                    "title": {
                        "type": "string",
                        "description": "Descriptive annotset title. Automatically prefixed with 'AI Generate - ' (e.g. 'Rev A Pass 1' -> 'AI Generate - Rev A Pass 1')."
                    },
                    "dimensions": {
                        "type": "array",
                        "description": "Complete list of annotations for this new annotset.",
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
                    },
                    "discussions": {
                        "type": "array",
                        "description": "Optional discussion threads (e.g. compliance findings). Supports @P1, @P1-A1, and @#101 mentions.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "content": { "type": "string" },
                                "status": { "type": "string", "enum": ["open", "resolved"], "default": "open" }
                            },
                            "required": ["content"]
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
        json!({
            "name": "add_annotset_discussions",
            "description": "Record compliance findings or review notes as Discussions based on an existing Annotset. STRICTLY IMMUTABLE: NEVER modifies the source Annotset (locked or unlocked, user or AI). Instead, clones the source Annotset (annotations, pointGroups, pageGrids, and existing discussions) into a brand-new 'AI Generate - ' Annotset copy and appends the new discussions to that copy.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "drawingId": {
                        "type": "string",
                        "description": "Drawing ID containing the source Annotset."
                    },
                    "baseAnnotsetId": {
                        "type": "string",
                        "description": "Source Annotset ID to clone. Provide either baseAnnotsetId or baseAnnotsetName."
                    },
                    "baseAnnotsetName": {
                        "type": "string",
                        "description": "Case-insensitive source Annotset name to clone. Provide either baseAnnotsetId or baseAnnotsetName."
                    },
                    "title": {
                        "type": "string",
                        "description": "Optional title for the new cloned Annotset (automatically prefixed with 'AI Generate - ')."
                    },
                    "discussions": {
                        "type": "array",
                        "minItems": 1,
                        "description": "One or more discussion threads to add to the new Annotset copy. Supports @P1, @P1-A1, @#101, @Pt:P1, @Datum:A, @Note:N1 mentions.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "content": { "type": "string" },
                                "status": { "type": "string", "enum": ["open", "resolved"], "default": "open" }
                            },
                            "required": ["content"]
                        }
                    }
                },
                "required": ["drawingId", "discussions"],
                "additionalProperties": false
            },
            "annotations": {
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": false,
                "openWorldHint": false
            }
        }),
    ];
    tools.extend(project_tools.into_iter().map(with_project_id_prop));
    tools.extend(crate::mcp::drafts::draft_tool_definitions());
    tools
}

fn dim_drawing_id(dim: &Dimension) -> Option<&str> {
    dim.drawing_id
        .as_deref()
        .or_else(|| dim.marker.as_ref().map(|m| m.drawing_id.as_str()))
}

fn dim_belongs_to_annotset(dim: &Dimension, drawing: &DrawingEntry, annotset_id: &str) -> bool {
    if dim_drawing_id(dim) != Some(drawing.id.as_str()) {
        return false;
    }
    match dim.annotset_id.as_deref() {
        Some(rid) => rid == annotset_id,
        None => {
            let fallback_rev_id = drawing.latest_annotset_id.as_deref().or_else(|| {
                drawing
                    .annotsets
                    .iter()
                    .find(|r| !r.name.starts_with(AI_ANNOTSET_PREFIX))
                    .map(|r| r.id.as_str())
            });
            fallback_rev_id == Some(annotset_id)
        }
    }
}

fn dim_matches_query(dim: &Dimension, annotset_name: &str, q_lower: &str) -> bool {
    if annotset_name.to_lowercase().contains(q_lower)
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
struct ListAnnotsetsArgs {
    drawing_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GetAnnotsetArgs {
    drawing_id: String,
    annotset_id: Option<String>,
    annotset_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchAnnotsetsArgs {
    query: Option<String>,
    drawing_id: Option<String>,
    annotset_id: Option<String>,
    kind: Option<String>,
    page: Option<u32>,
    limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GetDrawingPdfArgs {
    drawing_id: String,
    #[serde(default)]
    include_base64: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenderDrawingPageArgs {
    drawing_id: String,
    page: u32,
    annotset_id: Option<String>,
    annotset_name: Option<String>,
    scale: Option<f64>,
    #[serde(default)]
    include_all_annotset_annotations: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CompareAnnotsetsArgs {
    base_drawing_id: String,
    base_annotset_id: Option<String>,
    base_annotset_name: Option<String>,
    current_drawing_id: Option<String>,
    current_annotset_id: Option<String>,
    current_annotset_name: Option<String>,
    #[serde(default)]
    status_filter: Vec<String>,
}

pub fn execute_get_drawing_pdf_with_lookup<F>(
    project_opt: Option<&ProjectData>,
    mut lookup_bytes: F,
    args: Value,
) -> ToolExecutionOutcome
where
    F: FnMut(&str) -> Result<Vec<u8>, String>,
{
    let Some(project) = project_opt else {
        return ToolExecutionOutcome::err(
            "No project is currently open in Q-One. Open a .qone project in Q-One first.",
        );
    };
    let parsed: GetDrawingPdfArgs = match serde_json::from_value(args) {
        Ok(v) => v,
        Err(e) => return ToolExecutionOutcome::err(format!("Invalid arguments: {e}")),
    };
    let Some(drawing) = project.drawings.iter().find(|d| d.id == parsed.drawing_id) else {
        return ToolExecutionOutcome::err(format!(
            "Drawing '{}' not found in the currently open project.",
            parsed.drawing_id
        ));
    };
    let bytes = match lookup_bytes(&drawing.id) {
        Ok(b) => b,
        Err(err) => return ToolExecutionOutcome::err(err),
    };

    let export_dir = std::env::temp_dir().join("q-one-mcp-exports");
    if let Err(e) = fs::create_dir_all(&export_dir) {
        return ToolExecutionOutcome::err(format!(
            "Failed to create MCP export directory: {e}"
        ));
    }
    let safe_name = sanitize_export_filename(&drawing.filename);
    let file_path = export_dir.join(format!("{}-{safe_name}", drawing.id));
    if let Err(e) = fs::write(&file_path, &bytes) {
        return ToolExecutionOutcome::err(format!("Failed to export drawing PDF: {e}"));
    }

    let mut payload = json!({
        "drawingId": drawing.id,
        "filename": drawing.filename,
        "version": drawing.version,
        "pageCount": drawing.page_count,
        "sizeBytes": bytes.len(),
        "filePath": file_path.to_string_lossy(),
        "mimeType": "application/pdf"
    });
    if parsed.include_base64 {
        payload["pdfBase64"] = Value::String(encode_base64(&bytes));
    }
    ToolExecutionOutcome::ok_json(payload)
}

pub fn execute_get_drawing_pdf(
    project_opt: Option<&ProjectData>,
    drawings_bytes: &HashMap<String, Vec<u8>>,
    args: Value,
) -> ToolExecutionOutcome {
    execute_get_drawing_pdf_with_lookup(
        project_opt,
        |drawing_id| {
            drawings_bytes.get(drawing_id).cloned().ok_or_else(|| {
                format!("PDF bytes for drawing '{drawing_id}' are not currently loaded in memory.")
            })
        },
        args,
    )
}

pub fn prepare_render_page_request(
    project_opt: Option<&ProjectData>,
    args: Value,
) -> Result<PreparedRenderPage, String> {
    let Some(project) = project_opt else {
        return Err(
            "No project is currently open in Q-One. Open a .qone project in Q-One first."
                .to_string(),
        );
    };
    let parsed: RenderDrawingPageArgs =
        serde_json::from_value(args).map_err(|e| format!("Invalid arguments: {e}"))?;
    let Some(drawing) = project.drawings.iter().find(|d| d.id == parsed.drawing_id) else {
        return Err(format!(
            "Drawing '{}' not found in the currently open project.",
            parsed.drawing_id
        ));
    };
    let max_page = drawing.page_count.max(1);
    if parsed.page < 1 || parsed.page > max_page {
        return Err(format!(
            "Page {} is out of range for drawing '{}' (1..={max_page}).",
            parsed.page, drawing.id
        ));
    }

    let scale = parsed
        .scale
        .filter(|s| s.is_finite())
        .unwrap_or(2.0)
        .clamp(0.5, 4.0);

    if parsed.annotset_id.is_some() || parsed.annotset_name.is_some() {
        let target_rev = if let Some(ref rid) = parsed.annotset_id {
            drawing.annotsets.iter().find(|r| r.id == *rid)
        } else if let Some(ref rname) = parsed.annotset_name {
            let needle = rname.trim().to_lowercase();
            drawing
                .annotsets
                .iter()
                .find(|r| r.name.trim().to_lowercase() == needle)
        } else {
            None
        };
        let Some(rev) = target_rev else {
            return Err(format!("Annotset not found on drawing '{}'.", drawing.id));
        };

        let all_rev_dims: Vec<Dimension> = project
            .dimensions
            .iter()
            .filter(|dim| dim_belongs_to_annotset(dim, drawing, &rev.id))
            .cloned()
            .collect();
        let total_annotset_dimensions = all_rev_dims.len();

        let page_marker_dims: Vec<Dimension> = all_rev_dims
            .iter()
            .filter(|dim| {
                let dim_page = dim.marker.as_ref().map(|m| m.page).or(dim.page);
                dim_page == Some(parsed.page)
            })
            .cloned()
            .collect();

        let annotset_dimensions = if parsed.include_all_annotset_annotations {
            all_rev_dims
        } else {
            all_rev_dims
                .into_iter()
                .filter(|dim| {
                    if dim.kind == "datum" {
                        return true;
                    }
                    let dim_page = dim.marker.as_ref().map(|m| m.page).or(dim.page);
                    dim_page == Some(parsed.page)
                })
                .collect()
        };

        let page_grid = rev
            .page_grids
            .iter()
            .find(|g| g.page == parsed.page)
            .cloned();

        Ok(PreparedRenderPage {
            request: RenderPageRequest {
                request_id: Uuid::new_v4().to_string(),
                drawing_id: drawing.id.clone(),
                page: parsed.page,
                scale,
                annotset_id: Some(rev.id.clone()),
                annotset_name: Some(rev.name.clone()),
                dimensions: page_marker_dims,
                page_grid,
            },
            annotset_dimensions,
            all_page_grids: rev.page_grids.clone(),
            discussions: rev.discussions.clone(),
            include_all_annotset_annotations: parsed.include_all_annotset_annotations,
            total_annotset_dimensions,
        })
    } else {
        Ok(PreparedRenderPage {
            request: RenderPageRequest {
                request_id: Uuid::new_v4().to_string(),
                drawing_id: drawing.id.clone(),
                page: parsed.page,
                scale,
                annotset_id: None,
                annotset_name: None,
                dimensions: Vec::new(),
                page_grid: None,
            },
            annotset_dimensions: Vec::new(),
            all_page_grids: Vec::new(),
            discussions: Vec::new(),
            include_all_annotset_annotations: parsed.include_all_annotset_annotations,
            total_annotset_dimensions: 0,
        })
    }
}

fn format_open_projects_summary(projects: &HashMap<String, McpWindowProjectEntry>) -> String {
    let mut items: Vec<&McpWindowProjectEntry> = projects.values().collect();
    items.sort_by(|a, b| a.window_label.cmp(&b.window_label));
    items
        .into_iter()
        .map(|entry| {
            format!(
                "- {} (projectId='{}', windowLabel='{}')",
                entry.project.name, entry.project.project_id, entry.window_label
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn resolve_target_window_label(
    projects: &HashMap<String, McpWindowProjectEntry>,
    args: &Value,
) -> Result<String, String> {
    if projects.is_empty() {
        return Err(
            "No project is currently open in Q-One. Open a .qone project in Q-One first."
                .to_string(),
        );
    }

    let explicit_target = args
        .get("projectId")
        .or_else(|| args.get("windowLabel"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if let Some(target) = explicit_target {
        if let Some((label, _)) = projects
            .iter()
            .find(|(_, entry)| entry.project.project_id == target)
        {
            return Ok(label.clone());
        }
        if let Some((label, _)) = projects
            .iter()
            .find(|(label, _)| label.as_str() == target)
        {
            return Ok(label.clone());
        }
        let name_matches: Vec<String> = projects
            .iter()
            .filter(|(_, entry)| entry.project.name.eq_ignore_ascii_case(target))
            .map(|(label, _)| label.clone())
            .collect();
        if name_matches.len() == 1 {
            return Ok(name_matches[0].clone());
        }
        return Err(format!(
            "Project '{target}' not found among open Q-One windows. Open projects:\n{}",
            format_open_projects_summary(projects)
        ));
    }

    if projects.len() == 1 {
        if let Some(only_label) = projects.keys().next() {
            return Ok(only_label.clone());
        }
    }

    // Best-effort disambiguation by drawingId when multiple windows are open
    if let Some(drawing_id) = args
        .get("drawingId")
        .or_else(|| args.get("baseDrawingId"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let drawing_matches: Vec<String> = projects
            .iter()
            .filter(|(_, entry)| entry.project.drawings.iter().any(|d| d.id == drawing_id))
            .map(|(label, _)| label.clone())
            .collect();
        if drawing_matches.len() == 1 {
            return Ok(drawing_matches[0].clone());
        }
    }

    Err(format!(
        "Multiple Q-One project windows are currently open. Specify 'projectId' (or call 'list_open_projects' first). Open projects:\n{}",
        format_open_projects_summary(projects)
    ))
}

pub fn execute_list_open_projects(
    projects: &HashMap<String, McpWindowProjectEntry>,
) -> ToolExecutionOutcome {
    let mut entries: Vec<&McpWindowProjectEntry> = projects.values().collect();
    entries.sort_by(|a, b| a.window_label.cmp(&b.window_label));
    let items: Vec<Value> = entries
        .into_iter()
        .map(|entry| {
            json!({
                "windowLabel": entry.window_label,
                "projectId": entry.project.project_id,
                "projectName": entry.project.name,
                "filePath": entry.file_path,
                "partCount": entry.project.parts.len(),
                "drawingCount": entry.project.drawings.len(),
                "dimensionCount": entry.project.dimensions.len(),
                "updatedAt": entry.project.updated_at
            })
        })
        .collect();
    ToolExecutionOutcome::ok_json(json!({
        "count": items.len(),
        "projects": items
    }))
}

pub fn execute_tool_multi(
    projects: &mut HashMap<String, McpWindowProjectEntry>,
    name: &str,
    args: Value,
) -> (ToolExecutionOutcome, Option<(String, McpCreatedAnnotsetPayload)>) {
    if name == "list_open_projects" {
        return (execute_list_open_projects(projects), None);
    }
    if name == "list_drafts" {
        return (crate::mcp::drafts::execute_list_drafts_multi(projects, args), None);
    }

    let window_label = match resolve_target_window_label(projects, &args) {
        Ok(label) => label,
        Err(msg) => return (ToolExecutionOutcome::err(msg), None),
    };
    let Some(entry) = projects.get_mut(&window_label) else {
        return (
            ToolExecutionOutcome::err(
                "No project is currently open in Q-One. Open a .qone project in Q-One first.",
            ),
            None,
        );
    };

    let outcome = execute_tool_on_project(&mut entry.project, Some(&window_label), name, args);
    let created = outcome
        .created_annotset
        .clone()
        .map(|payload| (window_label, payload));
    (outcome, created)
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
    execute_tool_on_project(project, None, name, args)
}

pub fn execute_tool_on_project_with_state(
    project: &mut ProjectData,
    win_state: Option<&crate::project::WindowProjectState>,
    window_label: Option<&str>,
    name: &str,
    args: Value,
) -> ToolExecutionOutcome {
    if let Some(res) = crate::mcp::drafts::execute_draft_tool(project, win_state, name, args.clone()) {
        return match res {
            Ok(val) => ToolExecutionOutcome::ok_json(val),
            Err(err) => ToolExecutionOutcome::err(err),
        };
    }
    execute_tool_on_project_legacy(project, window_label, name, args)
}

fn execute_tool_on_project(
    project: &mut ProjectData,
    window_label: Option<&str>,
    name: &str,
    args: Value,
) -> ToolExecutionOutcome {
    execute_tool_on_project_with_state(project, None, window_label, name, args)
}

fn execute_tool_on_project_legacy(
    project: &mut ProjectData,
    window_label: Option<&str>,
    name: &str,
    args: Value,
) -> ToolExecutionOutcome {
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
                        "annotsetCount": d.annotsets.len(),
                        "latestAnnotsetId": d.latest_annotset_id
                    })
                })
                .collect();
            let mut payload = json!({
                "projectId": project.project_id,
                "name": project.name,
                "createdAt": project.created_at,
                "updatedAt": project.updated_at,
                "parts": project.parts,
                "drawings": drawings
            });
            if let Some(label) = window_label {
                payload["windowLabel"] = Value::String(label.to_string());
            }
            ToolExecutionOutcome::ok_json(payload)
        }
        "list_annotsets" => {
            let parsed: ListAnnotsetsArgs = match serde_json::from_value(args) {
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
            let mut annotsets = Vec::new();
            for drawing in &project.drawings {
                if let Some(ref did) = parsed.drawing_id {
                    if drawing.id != *did {
                        continue;
                    }
                }
                for rev in &drawing.annotsets {
                    let mut counts: HashMap<&str, usize> = HashMap::from([
                        ("linear", 0),
                        ("gdt", 0),
                        ("requirement", 0),
                        ("note", 0),
                        ("point", 0),
                        ("datum", 0),
                    ]);
                    let mut dim_count = 0usize;
                    for dim in &project.dimensions {
                        if dim_belongs_to_annotset(dim, drawing, &rev.id) {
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
                                && g.annotset_id.as_deref() == Some(rev.id.as_str())
                        })
                        .count();
                    let open_discussion_count = rev
                        .discussions
                        .iter()
                        .filter(|d| d.status != "resolved")
                        .count();
                    annotsets.push(json!({
                        "drawingId": drawing.id,
                        "drawingFilename": drawing.filename,
                        "drawingVersion": drawing.version,
                        "annotsetId": rev.id,
                        "name": rev.name,
                        "isSelected": drawing.latest_annotset_id.as_deref() == Some(rev.id.as_str()),
                        "locked": rev.locked,
                        "lockedAt": rev.locked_at,
                        "createdAt": rev.created_at,
                        "updatedAt": rev.updated_at,
                        "dimensionCount": dim_count,
                        "pointGroupCount": pg_count,
                        "pageGridCount": rev.page_grids.len(),
                        "savedViewCount": rev.saved_views.len(),
                        "discussionCount": rev.discussions.len(),
                        "openDiscussionCount": open_discussion_count,
                        "countsByKind": counts
                    }));
                }
            }
            ToolExecutionOutcome::ok_json(json!({ "annotsets": annotsets }))
        }
        "get_annotset" => {
            let parsed: GetAnnotsetArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return ToolExecutionOutcome::err(format!("Invalid arguments: {e}")),
            };
            let Some(drawing) = project.drawings.iter().find(|d| d.id == parsed.drawing_id) else {
                return ToolExecutionOutcome::err(format!(
                    "Drawing '{}' not found in the currently open project.",
                    parsed.drawing_id
                ));
            };
            let target_rev = if let Some(ref rid) = parsed.annotset_id {
                drawing.annotsets.iter().find(|r| r.id == *rid)
            } else if let Some(ref rname) = parsed.annotset_name {
                let needle = rname.trim().to_lowercase();
                drawing
                    .annotsets
                    .iter()
                    .find(|r| r.name.trim().to_lowercase() == needle)
            } else {
                let available: Vec<String> = drawing
                    .annotsets
                    .iter()
                    .map(|r| format!("{} ({})", r.name, r.id))
                    .collect();
                return ToolExecutionOutcome::err(format!(
                    "Provide either annotsetId or annotsetName. Available annotsets for drawing '{}': {}",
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
                    "Annotset not found on drawing '{}'.",
                    drawing.id
                ));
            };
            let dims: Vec<&Dimension> = project
                .dimensions
                .iter()
                .filter(|dim| dim_belongs_to_annotset(dim, drawing, &rev.id))
                .collect();
            let groups: Vec<_> = project
                .point_groups
                .iter()
                .filter(|g| {
                    g.drawing_id == drawing.id
                        && g.annotset_id.as_deref() == Some(rev.id.as_str())
                })
                .collect();
            let mut dimension_locations: HashMap<String, String> = HashMap::new();
            for dim in &dims {
                if let Some(ref marker) = dim.marker {
                    dimension_locations.insert(
                        dim.id.clone(),
                        format_marker_location(marker, &rev.page_grids),
                    );
                }
            }
            ToolExecutionOutcome::ok_json(json!({
                "drawing": {
                    "id": drawing.id,
                    "version": drawing.version,
                    "filename": drawing.filename,
                    "pageCount": drawing.page_count
                },
                "annotset": {
                    "id": rev.id,
                    "name": rev.name,
                    "createdAt": rev.created_at,
                    "updatedAt": rev.updated_at,
                    "locked": rev.locked,
                    "lockedAt": rev.locked_at,
                    "isSelected": drawing.latest_annotset_id.as_deref() == Some(rev.id.as_str()),
                    "reviewResults": rev.review_results
                },
                "dimensions": dims,
                "dimensionLocations": dimension_locations,
                "pointGroups": groups,
                "pageGrids": rev.page_grids,
                "savedViews": rev.saved_views,
                "discussions": rev.discussions
            }))
        }
        "search_annotsets" => {
            let parsed: SearchAnnotsetsArgs = match serde_json::from_value(args) {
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
                for rev in &drawing.annotsets {
                    if let Some(ref rid) = parsed.annotset_id {
                        if rev.id != *rid {
                            continue;
                        }
                    }
                    for dim in &project.dimensions {
                        if !dim_belongs_to_annotset(dim, drawing, &rev.id) {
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
                                "annotsetId": rev.id,
                                "annotsetName": rev.name,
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
        "compare_annotsets" => {
            let parsed: CompareAnnotsetsArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return ToolExecutionOutcome::err(format!("Invalid arguments: {e}")),
            };
            let Some(base_drawing) = project.drawings.iter().find(|d| d.id == parsed.base_drawing_id) else {
                return ToolExecutionOutcome::err(format!(
                    "Base drawing '{}' not found in the currently open project.",
                    parsed.base_drawing_id
                ));
            };
            let base_rev = if let Some(ref rid) = parsed.base_annotset_id {
                base_drawing.annotsets.iter().find(|r| r.id == *rid)
            } else if let Some(ref rname) = parsed.base_annotset_name {
                let needle = rname.trim().to_lowercase();
                base_drawing
                    .annotsets
                    .iter()
                    .find(|r| r.name.trim().to_lowercase() == needle)
            } else {
                return ToolExecutionOutcome::err(
                    "Provide either baseAnnotsetId or baseAnnotsetName.",
                );
            };
            let Some(base_rev) = base_rev else {
                return ToolExecutionOutcome::err(format!(
                    "Base annotset not found on drawing '{}'.",
                    base_drawing.id
                ));
            };

            let cur_drawing_id = parsed
                .current_drawing_id
                .as_deref()
                .unwrap_or(&parsed.base_drawing_id);
            let Some(cur_drawing) = project.drawings.iter().find(|d| d.id == cur_drawing_id) else {
                return ToolExecutionOutcome::err(format!(
                    "Current drawing '{}' not found in the currently open project.",
                    cur_drawing_id
                ));
            };
            let cur_rev = if let Some(ref rid) = parsed.current_annotset_id {
                cur_drawing.annotsets.iter().find(|r| r.id == *rid)
            } else if let Some(ref rname) = parsed.current_annotset_name {
                let needle = rname.trim().to_lowercase();
                cur_drawing
                    .annotsets
                    .iter()
                    .find(|r| r.name.trim().to_lowercase() == needle)
            } else {
                return ToolExecutionOutcome::err(
                    "Provide either currentAnnotsetId or currentAnnotsetName.",
                );
            };
            let Some(cur_rev) = cur_rev else {
                return ToolExecutionOutcome::err(format!(
                    "Current annotset not found on drawing '{}'.",
                    cur_drawing.id
                ));
            };

            let base_dims: Vec<Dimension> = project
                .dimensions
                .iter()
                .filter(|dim| dim_belongs_to_annotset(dim, base_drawing, &base_rev.id))
                .cloned()
                .collect();
            let cur_dims: Vec<Dimension> = project
                .dimensions
                .iter()
                .filter(|dim| dim_belongs_to_annotset(dim, cur_drawing, &cur_rev.id))
                .cloned()
                .collect();

            let mut comparison = build_annotset_comparison(&base_dims, &cur_dims);
            if !parsed.status_filter.is_empty() {
                let allowed: std::collections::HashSet<String> = parsed
                    .status_filter
                    .iter()
                    .map(|s| s.trim().to_lowercase())
                    .collect();
                comparison.rows.retain(|row| {
                    let s = match row.status {
                        CompareDiffStatus::Same => "same",
                        CompareDiffStatus::Modified => "modified",
                        CompareDiffStatus::Added => "added",
                        CompareDiffStatus::Removed => "removed",
                    };
                    allowed.contains(s)
                });
            }

            ToolExecutionOutcome::ok_json(json!({
                "base": {
                    "drawingId": base_drawing.id,
                    "drawingFilename": base_drawing.filename,
                    "drawingVersion": base_drawing.version,
                    "annotsetId": base_rev.id,
                    "annotsetName": base_rev.name
                },
                "current": {
                    "drawingId": cur_drawing.id,
                    "drawingFilename": cur_drawing.filename,
                    "drawingVersion": cur_drawing.version,
                    "annotsetId": cur_rev.id,
                    "annotsetName": cur_rev.name
                },
                "summary": comparison.summary,
                "rows": comparison.rows
            }))
        }
        "create_annotset" => {
            let parsed: CreateAnnotsetInput = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => {
                    return ToolExecutionOutcome::err(format!(
                        "Invalid create_annotset payload: {e}"
                    ))
                }
            };
            let (payload, temp_id_map) = match build_validated_annotset(project, parsed) {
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
                drawing.annotsets.push(payload.annotset.clone());
            }
            project.dimensions.extend(payload.dimensions.clone());
            project.point_groups.extend(payload.point_groups.clone());
            project.updated_at = current_iso_timestamp();

            let summary = json!({
                "drawingId": payload.drawing_id,
                "annotsetId": payload.annotset.id,
                "annotsetName": payload.annotset.name,
                "createdAt": payload.annotset.created_at,
                "dimensionCount": payload.dimensions.len(),
                "pointGroupCount": payload.point_groups.len(),
                "discussionCount": payload.annotset.discussions.len(),
                "tempIdMap": temp_id_map
            });
            ToolExecutionOutcome {
                text: serde_json::to_string_pretty(&summary).unwrap_or_else(|_| "{}".to_string()),
                is_error: false,
                created_annotset: Some(payload),
            }
        }
        "add_annotset_discussions" => {
            let parsed: AddAnnotsetDiscussionsInput = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => {
                    return ToolExecutionOutcome::err(format!(
                        "Invalid add_annotset_discussions payload: {e}"
                    ))
                }
            };
            let (payload, base_annotset_id, added_discussion_count) =
                match build_cloned_annotset_with_discussions(project, parsed) {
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
                drawing.annotsets.push(payload.annotset.clone());
            }
            project.dimensions.extend(payload.dimensions.clone());
            project.point_groups.extend(payload.point_groups.clone());
            project.updated_at = current_iso_timestamp();

            let summary = json!({
                "drawingId": payload.drawing_id,
                "sourceAnnotsetId": base_annotset_id,
                "annotsetId": payload.annotset.id,
                "annotsetName": payload.annotset.name,
                "createdAt": payload.annotset.created_at,
                "dimensionCount": payload.dimensions.len(),
                "pointGroupCount": payload.point_groups.len(),
                "addedDiscussionCount": added_discussion_count,
                "totalDiscussionCount": payload.annotset.discussions.len()
            });
            ToolExecutionOutcome {
                text: serde_json::to_string_pretty(&summary).unwrap_or_else(|_| "{}".to_string()),
                is_error: false,
                created_annotset: Some(payload),
            }
        }
        unknown => ToolExecutionOutcome::err(format!(
            "Unknown tool '{unknown}'. Available tools: get_project_overview, list_annotsets, get_annotset, search_annotsets, get_drawing_pdf, render_drawing_page, compare_annotsets, create_annotset, add_annotset_discussions."
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{
        Annotset, Dimension, DrawingEntry, Part, CURRENT_SCHEMA_VERSION,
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
                notes: String::new(),
                drawing_ids: vec!["drw-1".to_string(), "drw-legacy".to_string()],
                latest_drawing_id: Some("drw-1".to_string()),
                created_by: None,
                created_at: None,
                updated_by: None,
                updated_at: None,
            }],
            drawings: vec![
                DrawingEntry {
                    id: "drw-1".to_string(),
                    version: "Rev A".to_string(),
                    filename: "bracket.pdf".to_string(),
                    archive_path: "drawings/drw-1.pdf".to_string(),
                    page_count: 2,
                    status: crate::project::DrawingStatus::Official,
                    draft_workspace: None,
                    annotsets: vec![Annotset {
                        id: "rev-1".to_string(),
                        name: "Annotset 1".to_string(),
                        created_at: "2026-11-30T00:00:00Z".to_string(),
                        updated_at: Some("2026-11-30T00:00:00Z".to_string()),
                        created_by: None,
                        updated_by: None,
                        locked: false,
                        locked_at: None,
                        review_results: HashMap::new(),
                        page_grids: vec![],
                        discussions: vec![],
                        saved_views: vec![],
                    }],
                    latest_annotset_id: Some("rev-1".to_string()),
                    model3d: None,
                    created_by: None,
                    created_at: None,
                    updated_by: None,
                    updated_at: None,
                },
                DrawingEntry {
                    id: "drw-legacy".to_string(),
                    version: "Rev 0".to_string(),
                    filename: "legacy.pdf".to_string(),
                    archive_path: "drawings/drw-legacy.pdf".to_string(),
                    page_count: 1,
                    status: crate::project::DrawingStatus::Official,
                    draft_workspace: None,
                    annotsets: vec![],
                    latest_annotset_id: None,
                    model3d: None,
                    created_by: None,
                    created_at: None,
                    updated_by: None,
                    updated_at: None,
                },
            ],
            dimensions: vec![Dimension {
                id: "dim-1".to_string(),
                drawing_id: Some("drw-1".to_string()),
                annotset_id: Some("rev-1".to_string()),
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
                requirement_input_mode: None,
                gdt: None,
                point: None,
                linked_point_ids: vec![],
                linked_point_sets: vec![],
                linked_note_ids: vec![],
                marker: None,
            }],
            point_groups: vec![],
            measurements: vec![],
            assets: vec![],
            metrology_designs: vec![],
            tolerance_analyses: vec![],
            workspace_state: None,
        }
    }

    #[test]
    fn exposes_all_mcp_tools() {
        let defs = list_tool_definitions();
        let names: Vec<&str> = defs
            .iter()
            .filter_map(|d| d.get("name").and_then(|n| n.as_str()))
            .collect();
        assert_eq!(
            names,
            vec![
                "list_open_projects",
                "get_project_overview",
                "list_annotsets",
                "get_annotset",
                "search_annotsets",
                "get_drawing_pdf",
                "render_drawing_page",
                "compare_annotsets",
                "create_annotset",
                "add_annotset_discussions",
                "list_drafts",
                "get_draft_workspace",
                "create_draft_drawing",
                "read_draft_source",
                "write_draft_source",
                "delete_draft_source",
                "update_draft_model3d",
                "update_draft_drawing2d",
                "capture_draft_viewport",
                "export_draft_model3d",
                "clone_drawing_to_draft"
            ]
        );
    }

    #[test]
    fn get_drawing_pdf_exports_file_and_optional_base64() {
        let proj = Some(sample_project());
        let mut pdf_map = HashMap::new();
        let sample_bytes = b"%PDF-1.7\n% sample\n%%EOF\n".to_vec();
        pdf_map.insert("drw-1".to_string(), sample_bytes.clone());

        let out = execute_get_drawing_pdf(
            proj.as_ref(),
            &pdf_map,
            json!({ "drawingId": "drw-1" }),
        );
        assert!(!out.is_error, "unexpected error: {}", out.text);
        let v: Value = serde_json::from_str(&out.text).unwrap();
        assert_eq!(v["drawingId"], "drw-1");
        assert_eq!(v["sizeBytes"], sample_bytes.len());
        assert!(v.get("pdfBase64").is_none());
        let path = v["filePath"].as_str().unwrap();
        assert_eq!(std::fs::read(path).unwrap(), sample_bytes);

        let out_b64 = execute_get_drawing_pdf(
            proj.as_ref(),
            &pdf_map,
            json!({ "drawingId": "drw-1", "includeBase64": true }),
        );
        assert!(!out_b64.is_error);
        let v2: Value = serde_json::from_str(&out_b64.text).unwrap();
        assert_eq!(
            v2["pdfBase64"].as_str().unwrap(),
            encode_base64(&sample_bytes)
        );

        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn prepare_render_page_request_filters_annotset_dimensions_for_page() {
        let mut proj = sample_project();
        proj.drawings[0].annotsets[0].page_grids.push(PageGridConfig {
            page: 1,
            x_lines: vec![0.5],
            y_lines: vec![0.5],
            bounds: None,
            row_direction: None,
            col_direction: None,
            row_labels: vec![],
            col_labels: vec![],
        });
        let prepared = prepare_render_page_request(
            Some(&proj),
            json!({
                "drawingId": "drw-1",
                "page": 1,
                "annotsetName": "Annotset 1",
                "scale": 2.5
            }),
        )
        .unwrap();
        let req = &prepared.request;
        assert_eq!(req.drawing_id, "drw-1");
        assert_eq!(req.page, 1);
        assert_eq!(req.annotset_id.as_deref(), Some("rev-1"));
        assert_eq!(req.annotset_name.as_deref(), Some("Annotset 1"));
        assert_eq!(req.scale, 2.5);
        assert_eq!(req.dimensions.len(), 1);
        assert_eq!(req.dimensions[0].id, "dim-1");
        assert!(req.page_grid.is_some());
        assert_eq!(prepared.annotset_dimensions.len(), 1);

        // Clean page without annotset returns empty dimensions
        let clean = prepare_render_page_request(
            Some(&proj),
            json!({ "drawingId": "drw-1", "page": 2 }),
        )
        .unwrap();
        assert!(clean.request.annotset_id.is_none());
        assert!(clean.request.dimensions.is_empty());
        assert!(clean.request.page_grid.is_none());

        // Out-of-range page rejected
        assert!(prepare_render_page_request(
            Some(&proj),
            json!({ "drawingId": "drw-1", "page": 99 })
        )
        .is_err());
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

        let listed = execute_tool(&mut proj, "list_annotsets", json!({}));
        assert!(!listed.is_error);
        let list_val: Value = serde_json::from_str(&listed.text).unwrap();
        assert_eq!(list_val["annotsets"].as_array().unwrap().len(), 1);

        let got = execute_tool(
            &mut proj,
            "get_annotset",
            json!({ "drawingId": "drw-1", "annotsetName": "Annotset 1" }),
        );
        assert!(!got.is_error);
        let got_val: Value = serde_json::from_str(&got.text).unwrap();
        assert_eq!(got_val["dimensions"].as_array().unwrap().len(), 1);

        let searched = execute_tool(
            &mut proj,
            "search_annotsets",
            json!({ "query": "mounting", "kind": "linear" }),
        );
        assert!(!searched.is_error);
        let search_val: Value = serde_json::from_str(&searched.text).unwrap();
        assert_eq!(search_val["totalMatches"], 1);
    }

    #[test]
    fn create_annotset_is_append_only_and_preserves_existing_annotsets_and_selected() {
        let mut proj = Some(sample_project());
        let original_dim = proj.as_ref().unwrap().dimensions[0].clone();

        let out = execute_tool(
            &mut proj,
            "create_annotset",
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
        let created = out.created_annotset.expect("should return created payload");
        assert_eq!(created.annotset.name, "AI Generate - First AI Pass");

        let p = proj.as_ref().unwrap();
        assert_eq!(p.drawings[0].annotsets.len(), 2);
        assert_eq!(
            p.drawings[0].latest_annotset_id.as_deref(),
            Some("rev-1")
        );
        assert_eq!(p.dimensions[0], original_dim);
        assert_eq!(p.dimensions.len(), 2);
    }

    #[test]
    fn legacy_none_revision_dims_do_not_double_count_or_leak_into_ai_annotsets() {
        let mut project = sample_project();
        // Add a second annotset to drw-1 and make rev-2 the latest, plus a legacy None-annotset dim
        project.drawings[0].annotsets.push(Annotset {
            id: "rev-2".to_string(),
            name: "Annotset 2".to_string(),
            created_at: "2026-11-30T01:00:00Z".to_string(),
            updated_at: None,
            created_by: None,
            updated_by: None,
            locked: false,
            locked_at: None,
            review_results: HashMap::new(),
            page_grids: vec![],
            discussions: vec![],
            saved_views: vec![],
        });
        project.drawings[0].latest_annotset_id = Some("rev-2".to_string());
        project.dimensions.push(Dimension {
            id: "dim-none-rev".to_string(),
            drawing_id: Some("drw-1".to_string()),
            annotset_id: None,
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
            requirement_input_mode: None,
            gdt: None,
            point: None,
            linked_point_ids: vec![],
            linked_point_sets: vec![],
            linked_note_ids: vec![],
            marker: None,
        });
        // Add a legacy None-annotset dim on drw-legacy (which has empty annotsets)
        project.dimensions.push(Dimension {
            id: "dim-legacy-unassigned".to_string(),
            drawing_id: Some("drw-legacy".to_string()),
            annotset_id: None,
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
            requirement_input_mode: None,
            gdt: None,
            point: None,
            linked_point_ids: vec![],
            linked_point_sets: vec![],
            linked_note_ids: vec![],
            marker: None,
        });

        let mut opt = Some(project);

        // rev-1 should have 1 dim (dim-1), rev-2 should have 1 dim (dim-none-rev) — NOT double-counted!
        let r1 = execute_tool(&mut opt, "get_annotset", json!({ "drawingId": "drw-1", "annotsetId": "rev-1" }));
        let r1_val: Value = serde_json::from_str(&r1.text).unwrap();
        assert_eq!(r1_val["dimensions"].as_array().unwrap().len(), 1);

        let r2 = execute_tool(&mut opt, "get_annotset", json!({ "drawingId": "drw-1", "annotsetId": "rev-2" }));
        let r2_val: Value = serde_json::from_str(&r2.text).unwrap();
        assert_eq!(r2_val["dimensions"].as_array().unwrap().len(), 1);

        // Creating an AI annotset on drw-legacy must NOT attribute dim-legacy-unassigned to the new AI annotset
        let created = execute_tool(
            &mut opt,
            "create_annotset",
            json!({
                "drawingId": "drw-legacy",
                "title": "Legacy AI Pass",
                "dimensions": [{ "kind": "datum", "name": "C" }]
            }),
        );
        assert!(!created.is_error);
        let ai_rev_id = created.created_annotset.unwrap().annotset.id;
        let ai_got = execute_tool(
            &mut opt,
            "get_annotset",
            json!({ "drawingId": "drw-legacy", "annotsetId": ai_rev_id }),
        );
        let ai_val: Value = serde_json::from_str(&ai_got.text).unwrap();
        assert_eq!(ai_val["dimensions"].as_array().unwrap().len(), 1);
        assert_eq!(ai_val["dimensions"][0]["name"], "C");
    }

    #[test]
    fn compare_annotsets_and_add_annotset_discussions_follow_strict_immutability() {
        let mut proj = Some(sample_project());
        // Create a second AI annotset with a modified nominal and added datum
        let created = execute_tool(
            &mut proj,
            "create_annotset",
            json!({
                "drawingId": "drw-1",
                "title": "Second Pass",
                "dimensions": [
                    {
                        "kind": "linear",
                        "name": "101",
                        "page": 1,
                        "nominal": "13.00",
                        "upperTol": "+0.05",
                        "lowerTol": "-0.05"
                    },
                    { "kind": "datum", "name": "A" }
                ]
            }),
        );
        assert!(!created.is_error);
        let second_rev_id = created.created_annotset.unwrap().annotset.id;

        let cmp = execute_tool(
            &mut proj,
            "compare_annotsets",
            json!({
                "baseDrawingId": "drw-1",
                "baseAnnotsetId": "rev-1",
                "currentAnnotsetId": second_rev_id,
                "statusFilter": ["modified", "added"]
            }),
        );
        assert!(!cmp.is_error, "compare failed: {}", cmp.text);
        let cmp_val: Value = serde_json::from_str(&cmp.text).unwrap();
        assert_eq!(cmp_val["summary"]["modified"], 1);
        assert_eq!(cmp_val["summary"]["added"], 1);
        assert_eq!(cmp_val["rows"].as_array().unwrap().len(), 2);

        // Add discussion based on rev-1: must create a NEW AI annotset and leave rev-1 untouched
        let disc_out = execute_tool(
            &mut proj,
            "add_annotset_discussions",
            json!({
                "drawingId": "drw-1",
                "baseAnnotsetId": "rev-1",
                "discussions": [
                    { "content": "Non-compliant pitch on @#101 at @P1" }
                ]
            }),
        );
        assert!(!disc_out.is_error, "add_annotset_discussions failed: {}", disc_out.text);
        let disc_payload = disc_out.created_annotset.unwrap();
        assert_ne!(disc_payload.annotset.id, "rev-1");
        assert_eq!(disc_payload.annotset.discussions.len(), 1);

        let p = proj.as_ref().unwrap();
        assert_eq!(p.drawings[0].annotsets.len(), 3);
        assert!(p.drawings[0].annotsets[0].discussions.is_empty());
        assert_eq!(
            p.drawings[0].latest_annotset_id.as_deref(),
            Some("rev-1")
        );
    }

    #[test]
    fn multi_project_tools_list_disambiguate_and_route_writes() {
        let mut p1 = sample_project();
        p1.project_id = "proj-alpha".to_string();
        p1.name = "Alpha Bracket".to_string();
        p1.drawings[0].id = "drw-alpha".to_string();

        let mut p2 = sample_project();
        p2.project_id = "proj-beta".to_string();
        p2.name = "Beta Housing".to_string();
        p2.drawings[0].id = "drw-beta".to_string();

        let mut map = HashMap::new();
        map.insert(
            "main".to_string(),
            McpWindowProjectEntry {
                window_label: "main".to_string(),
                project: p1,
                file_path: Some("/tmp/alpha.qone".to_string()),
            },
        );
        map.insert(
            "project-1".to_string(),
            McpWindowProjectEntry {
                window_label: "project-1".to_string(),
                project: p2,
                file_path: Some("/tmp/beta.qone".to_string()),
            },
        );

        let (listed, created) = execute_tool_multi(&mut map, "list_open_projects", json!({}));
        assert!(!listed.is_error);
        assert!(created.is_none());
        let listed_val: Value = serde_json::from_str(&listed.text).unwrap();
        assert_eq!(listed_val["count"], 2);
        assert_eq!(listed_val["projects"][0]["windowLabel"], "main");
        assert_eq!(listed_val["projects"][1]["windowLabel"], "project-1");

        // Ambiguous call without projectId fails with helpful listing
        let (ambig, _) = execute_tool_multi(&mut map, "get_project_overview", json!({}));
        assert!(ambig.is_error);
        assert!(ambig.text.contains("proj-alpha"));
        assert!(ambig.text.contains("proj-beta"));

        // Explicit projectId targets Beta Housing
        let (beta_overview, _) = execute_tool_multi(
            &mut map,
            "get_project_overview",
            json!({ "projectId": "proj-beta" }),
        );
        assert!(!beta_overview.is_error);
        let beta_val: Value = serde_json::from_str(&beta_overview.text).unwrap();
        assert_eq!(beta_val["projectId"], "proj-beta");
        assert_eq!(beta_val["windowLabel"], "project-1");

        // Unique drawingId also disambiguates automatically
        let (create_out, created_info) = execute_tool_multi(
            &mut map,
            "create_annotset",
            json!({
                "drawingId": "drw-beta",
                "title": "Beta Pass",
                "dimensions": [{ "kind": "datum", "name": "A" }]
            }),
        );
        assert!(!create_out.is_error, "create failed: {}", create_out.text);
        let (target_label, payload) = created_info.unwrap();
        assert_eq!(target_label, "project-1");
        assert_eq!(payload.drawing_id, "drw-beta");
        assert_eq!(map["main"].project.drawings[0].annotsets.len(), 1);
        assert_eq!(map["project-1"].project.drawings[0].annotsets.len(), 2);
    }

    #[test]
    fn create_annotset_and_add_discussions_reject_draft_drawing() {
        let mut proj = sample_project();
        proj.drawings[0].status = crate::project::DrawingStatus::Draft;
        let mut opt = Some(proj);

        let create_res = execute_tool(
            &mut opt,
            "create_annotset",
            json!({
                "drawingId": "drw-1",
                "title": "Should Fail",
                "dimensions": [{ "kind": "datum", "name": "A" }]
            }),
        );
        assert!(create_res.is_error);
        assert!(
            create_res.text.to_lowercase().contains("draft"),
            "expected draft rejection error, got: {}",
            create_res.text
        );

        let disc_res = execute_tool(
            &mut opt,
            "add_annotset_discussions",
            json!({
                "drawingId": "drw-1",
                "baseAnnotsetId": "rev-1",
                "discussions": [{ "content": "Should fail on draft" }]
            }),
        );
        assert!(disc_res.is_error);
        assert!(
            disc_res.text.to_lowercase().contains("draft"),
            "expected draft rejection error, got: {}",
            disc_res.text
        );
    }
}
