use crate::mcp::tools::ToolExecutionOutcome;
use crate::mcp::validation::current_iso_timestamp;
use crate::mcp::McpWindowProjectEntry;
use crate::project::{
    create_blank_draft_drawing_inner, read_qone_entry, validate_draft_archive_path,
    validate_2d_drawing_bytes, DraftRevisionSnapshot, DraftSourceFile, DraftWorkspace, DrawingEntry,
    DrawingStatus, Model3dAttachment, ProjectData, WindowProjectState,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureDraftViewportRequest {
    pub request_id: String,
    pub drawing_id: String,
    pub mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureDraftViewportResult {
    pub png_base64: String,
    pub width: u32,
    pub height: u32,
    pub mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneDrawingToDraftRequest {
    pub request_id: String,
    pub source_drawing_id: String,
    #[serde(default)]
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftUpdatedEventPayload {
    pub project_id: String,
    pub drawing_id: String,
    pub updated_kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part_id: Option<String>,
    pub drawing: DrawingEntry,
}

pub fn draft_updated_kind_for_tool(name: &str) -> Option<&'static str> {
    match name {
        "create_draft_drawing" => Some("created"),
        "write_draft_source" | "delete_draft_source" => Some("source"),
        "update_draft_drawing2d" => Some("drawing2d"),
        "update_draft_model3d" => Some("model3d"),
        _ => None,
    }
}

pub fn draft_tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "list_drafts",
            "description": "List all Draft drawings across open projects (or in a specific projectId/windowLabel).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "get_draft_workspace",
            "description": "Return the DraftWorkspace (sources, entryPath, adapterId, buildMetadata, revisions) for a Draft drawing.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "drawingId": { "type": "string" }
                },
                "required": ["drawingId"]
            }
        }),
        json!({
            "name": "create_draft_drawing",
            "description": "Create a new blank Draft drawing under an optional partId (never updates Part.latestDrawingId).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "partId": { "type": "string" },
                    "version": { "type": "string" },
                    "filename": { "type": "string" },
                    "adapterId": { "type": "string" },
                    "entryPath": { "type": "string" },
                    "actor": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "read_draft_source",
            "description": "Read UTF-8 content of a DraftSourceFile by drawingId and relative path.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "drawingId": { "type": "string" },
                    "path": { "type": "string" }
                },
                "required": ["drawingId", "path"]
            }
        }),
        json!({
            "name": "write_draft_source",
            "description": "Create or update a DraftSourceFile in a Draft drawing (rejects Official drawings and path traversal).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "drawingId": { "type": "string" },
                    "path": { "type": "string" },
                    "kind": { "type": "string", "default": "text" },
                    "content": { "type": "string" }
                },
                "required": ["drawingId", "path", "content"]
            }
        }),
        json!({
            "name": "delete_draft_source",
            "description": "Delete a DraftSourceFile from a Draft drawing.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "drawingId": { "type": "string" },
                    "path": { "type": "string" }
                },
                "required": ["drawingId", "path"]
            }
        }),
        json!({
            "name": "update_draft_model3d",
            "description": "Ingest a local 3D model file (.step/.stp/.iges/.igs/.brep/.glb/.gltf/.obj/.stl/.3mf) into a Draft drawing and append a revision snapshot.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "drawingId": { "type": "string" },
                    "filePath": { "type": "string" },
                    "summary": { "type": "string" },
                    "actor": { "type": "string" }
                },
                "required": ["drawingId", "filePath"]
            }
        }),
        json!({
            "name": "update_draft_drawing2d",
            "description": "Ingest a local 2D PDF file (and optional DXF source) into a Draft drawing and append a revision snapshot.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "drawingId": { "type": "string" },
                    "pdfPath": { "type": "string" },
                    "dxfPath": { "type": "string" },
                    "pageCount": { "type": "integer", "minimum": 1 },
                    "summary": { "type": "string" },
                    "actor": { "type": "string" }
                },
                "required": ["drawingId", "pdfPath"]
            }
        }),
        json!({
            "name": "capture_draft_viewport",
            "description": "Capture a PNG screenshot of the live 3D or 2D viewport for a Draft drawing.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "drawingId": { "type": "string" },
                    "mode": { "type": "string", "enum": ["3d", "2d"], "default": "3d" }
                },
                "required": ["drawingId"]
            }
        }),
        json!({
            "name": "export_draft_model3d",
            "description": "Export a drawing's attached 3D model (.step/.stp/.iges/.igs/.brep/.glb/.stl/.obj/.3mf) to a local file path for inspection or modification.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "drawingId": { "type": "string" },
                    "outputPath": { "type": "string" }
                },
                "required": ["drawingId"]
            }
        }),
        json!({
            "name": "clone_drawing_to_draft",
            "description": "Clone an existing Official (or Draft) drawing version into a new Draft copy with an optional version label, preserving 2D PDF, 3D model, and draftWorkspace while stripping annotsets.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string" },
                    "windowLabel": { "type": "string" },
                    "sourceDrawingId": { "type": "string" },
                    "version": { "type": "string" }
                },
                "required": ["sourceDrawingId"]
            }
        }),
    ]
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn normalize_and_validate_draft_source_path(
    drawing_id: &str,
    raw_path: &str,
) -> Result<(String, String), String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() || trimmed.starts_with('/') || trimmed.contains('\\') || trimmed.contains("..") {
        return Err(format!("Invalid draft source path: '{raw_path}'"));
    }
    let archive_path = format!("drafts/{drawing_id}/{trimmed}");
    validate_draft_archive_path(&archive_path)?;
    Ok((trimmed.to_string(), archive_path))
}

fn summarize_draft_entry(project_id: &str, window_label: Option<&str>, d: &DrawingEntry) -> Value {
    let source_count = d
        .draft_workspace
        .as_ref()
        .map(|ws| ws.sources.len())
        .unwrap_or(0);
    let mut obj = json!({
        "projectId": project_id,
        "drawingId": d.id,
        "version": d.version,
        "filename": d.filename,
        "hasModel3d": d.model3d.is_some(),
        "pageCount": d.page_count,
        "sourceCount": source_count,
        "updatedAt": d.updated_at,
    });
    if let Some(label) = window_label {
        obj["windowLabel"] = Value::String(label.to_string());
    }
    obj
}

pub fn execute_list_drafts_multi(
    projects: &HashMap<String, McpWindowProjectEntry>,
    args: Value,
) -> ToolExecutionOutcome {
    let project_id_filter = args
        .get("projectId")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let window_label_filter = args
        .get("windowLabel")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut drafts = Vec::new();
    let mut keys: Vec<&String> = projects.keys().collect();
    keys.sort();
    for key in keys {
        let entry = &projects[key];
        if let Some(wl) = window_label_filter {
            if entry.window_label != wl {
                continue;
            }
        }
        if let Some(pid) = project_id_filter {
            if entry.project.project_id != pid {
                continue;
            }
        }
        for d in &entry.project.drawings {
            if d.status == DrawingStatus::Draft {
                drafts.push(summarize_draft_entry(
                    &entry.project.project_id,
                    Some(&entry.window_label),
                    d,
                ));
            }
        }
    }
    ToolExecutionOutcome::ok_json(json!({ "drafts": drafts }))
}

fn require_draft_drawing_mut<'a>(
    project: &'a mut ProjectData,
    drawing_id: &str,
) -> Result<&'a mut DrawingEntry, String> {
    let drawing = project
        .drawings
        .iter_mut()
        .find(|d| d.id == drawing_id)
        .ok_or_else(|| format!("Drawing '{drawing_id}' not found in the currently open project."))?;
    if drawing.status != DrawingStatus::Draft {
        return Err(format!(
            "Drawing '{drawing_id}' is Official; Draft tools only operate on Draft drawings."
        ));
    }
    Ok(drawing)
}

fn require_draft_drawing<'a>(
    project: &'a ProjectData,
    drawing_id: &str,
) -> Result<&'a DrawingEntry, String> {
    let drawing = project
        .drawings
        .iter()
        .find(|d| d.id == drawing_id)
        .ok_or_else(|| format!("Drawing '{drawing_id}' not found in the currently open project."))?;
    if drawing.status != DrawingStatus::Draft {
        return Err(format!(
            "Drawing '{drawing_id}' is Official; Draft tools only operate on Draft drawings."
        ));
    }
    Ok(drawing)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DrawingIdArgs {
    drawing_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateDraftArgs {
    part_id: Option<String>,
    version: Option<String>,
    filename: Option<String>,
    adapter_id: Option<String>,
    entry_path: Option<String>,
    actor: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadDraftSourceArgs {
    drawing_id: String,
    path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WriteDraftSourceArgs {
    drawing_id: String,
    path: String,
    kind: Option<String>,
    content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteDraftSourceArgs {
    drawing_id: String,
    path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateDraftDrawing2dArgs {
    drawing_id: String,
    pdf_path: String,
    dxf_path: Option<String>,
    page_count: Option<u32>,
    summary: Option<String>,
    actor: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CaptureDraftViewportArgs {
    drawing_id: String,
    mode: Option<String>,
}

pub fn prepare_capture_draft_viewport_request(
    project_opt: Option<&ProjectData>,
    args: Value,
) -> Result<CaptureDraftViewportRequest, String> {
    let project = project_opt.ok_or_else(|| {
        "No project is currently open in Q-One. Open a .qone project in Q-One first.".to_string()
    })?;
    let parsed: CaptureDraftViewportArgs =
        serde_json::from_value(args).map_err(|e| format!("Invalid arguments: {e}"))?;
    let drawing = require_draft_drawing(project, &parsed.drawing_id)?;
    let mode = parsed
        .mode
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("3d")
        .to_ascii_lowercase();
    if mode != "3d" && mode != "2d" {
        return Err(format!("Invalid viewport capture mode '{mode}'; expected '3d' or '2d'."));
    }
    Ok(CaptureDraftViewportRequest {
        request_id: format!("cap-{}", Uuid::new_v4()),
        drawing_id: drawing.id.clone(),
        mode,
    })
}

const MAX_DRAFT_REVISIONS: usize = 50;

fn push_draft_revision_bounded(ws: &mut DraftWorkspace, snapshot: DraftRevisionSnapshot) {
    ws.revisions.push(snapshot);
    if ws.revisions.len() > MAX_DRAFT_REVISIONS {
        let excess = ws.revisions.len() - MAX_DRAFT_REVISIONS;
        ws.revisions.drain(..excess);
    }
}

pub fn apply_draft_model3d_attachment(
    project: &mut ProjectData,
    drawing_id: &str,
    attachment: Model3dAttachment,
    summary: Option<&str>,
    actor: Option<&str>,
) -> Result<(Value, DrawingEntry), String> {
    let now = current_iso_timestamp();
    let drawing = require_draft_drawing_mut(project, drawing_id)?;
    let sha = attachment.sha256.clone();
    let rev_id = format!("drev-{}", Uuid::new_v4());
    let actor_str = actor
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("ai")
        .to_string();
    let summary_str = summary
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Updated 3D model")
        .to_string();

    drawing.model3d = Some(attachment.clone());
    drawing.updated_at = Some(now.clone());
    let ws = drawing
        .draft_workspace
        .get_or_insert_with(DraftWorkspace::default);
    push_draft_revision_bounded(
        ws,
        DraftRevisionSnapshot {
            id: rev_id.clone(),
            created_at: now.clone(),
            summary: summary_str,
            actor: actor_str,
            model3d_sha256: sha,
            drawing2d_sha256: None,
        },
    );
    let updated_drawing = drawing.clone();
    project.updated_at = now.clone();

    Ok((
        json!({
            "drawingId": drawing_id,
            "model3d": attachment,
            "revisionId": rev_id,
            "updatedAt": now,
        }),
        updated_drawing,
    ))
}

fn read_source_bytes(
    win_state: Option<&WindowProjectState>,
    archive_path: &str,
) -> Result<Vec<u8>, String> {
    if let Some(ws) = win_state {
        if let Ok(guard) = ws.draft_sources.lock() {
            if let Some(bytes) = guard.get(archive_path) {
                return Ok(bytes.clone());
            }
        }
        if let Ok(oa_guard) = ws.open_archive.lock() {
            if let Some(ref handle) = *oa_guard {
                if let Ok(bytes) =
                    read_qone_entry(&handle.path, handle.password.as_deref(), archive_path)
                {
                    return Ok(bytes);
                }
            }
        }
    }
    Err(format!(
        "Draft source '{archive_path}' content is not loaded in memory."
    ))
}

pub fn export_draft_model3d_from_project(
    project: &ProjectData,
    win_state: Option<&WindowProjectState>,
    cache_root: Option<&std::path::Path>,
    drawing_id: &str,
    output_path: Option<&str>,
) -> Result<Value, String> {
    let drawing = project
        .drawings
        .iter()
        .find(|d| d.id == drawing_id)
        .ok_or_else(|| format!("Drawing '{drawing_id}' not found."))?;
    let model3d = drawing
        .model3d
        .as_ref()
        .ok_or_else(|| format!("Drawing '{drawing_id}' has no attached 3D model."))?;

    let ext = std::path::Path::new(&model3d.archive_path)
        .extension()
        .and_then(|e| e.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(model3d.format.as_str());

    let mut resolved_bytes: Option<Vec<u8>> = None;

    if let Some(ws) = win_state {
        let staged = ws
            .dirty_model_paths
            .lock()
            .ok()
            .and_then(|g| {
                g.get(&model3d.archive_path)
                    .or_else(|| g.get(&drawing.id))
                    .cloned()
            });
        if let Some(path) = staged.filter(|p| p.is_file()) {
            resolved_bytes = Some(
                std::fs::read(&path)
                    .map_err(|e| format!("Failed to read staged 3D model '{}': {e}", path.display()))?,
            );
        }

        if resolved_bytes.is_none() {
            let open_handle = ws.open_archive.lock().ok().and_then(|g| g.clone());
            if let Some(handle) = open_handle {
                if let Ok(bytes) = crate::project::read_qone_entry(
                    &handle.path,
                    handle.password.as_deref(),
                    &model3d.archive_path,
                ) {
                    resolved_bytes = Some(bytes);
                }
            }
        }
    }

    if resolved_bytes.is_none() {
        if let Some(root) = cache_root {
            let models_dir = root.join("models");
            let mut candidate_keys: Vec<&str> = Vec::new();
            if let Some(ref sha) = model3d.sha256 {
                if !sha.trim().is_empty() {
                    candidate_keys.push(sha.trim());
                }
            }
            candidate_keys.push(drawing.id.as_str());
            for key in candidate_keys {
                let candidate = models_dir.join(format!("{key}.{ext}"));
                if candidate.is_file() {
                    resolved_bytes = Some(
                        std::fs::read(&candidate).map_err(|e| {
                            format!("Failed to read cached 3D model '{}': {e}", candidate.display())
                        })?,
                    );
                    break;
                }
            }
        }
    }

    let bytes = resolved_bytes.ok_or_else(|| {
        format!(
            "3D model '{}' for drawing '{}' is not available locally or in cache.",
            model3d.archive_path, drawing.id
        )
    })?;

    let dest = match output_path.map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => std::path::PathBuf::from(raw),
        None => std::env::temp_dir().join(format!("qone-export-{}.{ext}", drawing.id)),
    };
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create export directory: {e}"))?;
    }
    std::fs::write(&dest, &bytes)
        .map_err(|e| format!("Failed to write exported 3D model '{}': {e}", dest.display()))?;

    Ok(json!({
        "ok": true,
        "drawingId": drawing.id,
        "filename": model3d.filename,
        "format": model3d.format,
        "filePath": dest.to_string_lossy(),
        "fileSize": bytes.len(),
        "sha256": model3d.sha256,
    }))
}

pub fn execute_draft_tool(
    project: &mut ProjectData,
    win_state: Option<&WindowProjectState>,
    name: &str,
    args: Value,
) -> Option<Result<Value, String>> {
    match name {
        "clone_drawing_to_draft" => {
            let source_id = args
                .get("sourceDrawingId")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            if source_id.is_empty() {
                return Some(Err("Missing required string 'sourceDrawingId'".to_string()));
            }
            let version = args.get("version").and_then(|v| v.as_str());
            let actor = args.get("actor").and_then(|v| v.as_str()).or(Some("ai"));
            Some(
                crate::project::clone_drawing_to_draft_inner(project, win_state, source_id, version, actor)
                    .map(|cloned| {
                        let new_id = cloned.id.clone();
                        project.drawings.push(cloned.clone());
                        for part in &mut project.parts {
                            if part.drawing_ids.iter().any(|id| id == source_id)
                                && !part.drawing_ids.iter().any(|id| id == &new_id)
                            {
                                part.drawing_ids.push(new_id.clone());
                            }
                        }
                        json!({
                            "ok": true,
                            "drawingId": new_id,
                            "version": cloned.version,
                            "status": "draft",
                            "sourceDrawingId": source_id,
                            "hasModel3d": cloned.model3d.is_some(),
                            "pageCount": cloned.page_count,
                        })
                    }),
            )
        }
        "export_draft_model3d" => {
            let drawing_id = args
                .get("drawingId")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            if drawing_id.is_empty() {
                return Some(Err("Missing required string 'drawingId'".to_string()));
            }
            let output_path = args.get("outputPath").and_then(|v| v.as_str());
            Some(export_draft_model3d_from_project(
                project,
                win_state,
                None,
                drawing_id,
                output_path,
            ))
        }
        "list_drafts" => {
            let drafts: Vec<Value> = project
                .drawings
                .iter()
                .filter(|d| d.status == DrawingStatus::Draft)
                .map(|d| summarize_draft_entry(&project.project_id, None, d))
                .collect();
            Some(Ok(json!({ "drafts": drafts })))
        }
        "get_draft_workspace" => {
            let parsed: DrawingIdArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return Some(Err(format!("Invalid arguments: {e}"))),
            };
            let drawing = match require_draft_drawing(project, &parsed.drawing_id) {
                Ok(d) => d,
                Err(e) => return Some(Err(e)),
            };
            let ws = drawing
                .draft_workspace
                .clone()
                .unwrap_or_default();
            Some(Ok(serde_json::to_value(ws).unwrap_or_else(|_| json!({}))))
        }
        "create_draft_drawing" => {
            let parsed: CreateDraftArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return Some(Err(format!("Invalid arguments: {e}"))),
            };
            let entry = match create_blank_draft_drawing_inner(
                project,
                parsed.part_id.as_deref(),
                parsed.version.as_deref(),
                parsed.filename.as_deref(),
                parsed.adapter_id.as_deref(),
                parsed.entry_path.as_deref(),
                parsed.actor.as_deref(),
            ) {
                Ok(d) => d,
                Err(e) => return Some(Err(e)),
            };
            let linked_part_id = project
                .parts
                .iter()
                .find(|p| p.drawing_ids.iter().any(|id| id == &entry.id))
                .map(|p| p.id.clone());
            Some(Ok(json!({
                "drawingId": entry.id,
                "partId": linked_part_id,
                "version": entry.version,
                "filename": entry.filename,
                "status": "draft",
                "draftWorkspace": entry.draft_workspace,
            })))
        }
        "read_draft_source" => {
            let parsed: ReadDraftSourceArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return Some(Err(format!("Invalid arguments: {e}"))),
            };
            let drawing = match require_draft_drawing(project, &parsed.drawing_id) {
                Ok(d) => d,
                Err(e) => return Some(Err(e)),
            };
            let (rel_path, archive_path) =
                match normalize_and_validate_draft_source_path(&drawing.id, &parsed.path) {
                    Ok(p) => p,
                    Err(e) => return Some(Err(e)),
                };
            let src_meta = drawing
                .draft_workspace
                .as_ref()
                .and_then(|ws| ws.sources.iter().find(|s| s.path == rel_path))
                .cloned();
            let Some(meta) = src_meta else {
                return Some(Err(format!(
                    "Draft source '{rel_path}' not found on drawing '{}'.",
                    drawing.id
                )));
            };
            let bytes = match read_source_bytes(win_state, &archive_path) {
                Ok(b) => b,
                Err(e) => return Some(Err(e)),
            };
            let content = match String::from_utf8(bytes) {
                Ok(s) => s,
                Err(e) => return Some(Err(format!("Draft source '{rel_path}' is not valid UTF-8: {e}"))),
            };
            Some(Ok(json!({
                "drawingId": drawing.id,
                "path": meta.path,
                "kind": meta.kind,
                "sha256": meta.sha256,
                "updatedAt": meta.updated_at,
                "content": content,
            })))
        }
        "write_draft_source" => {
            let parsed: WriteDraftSourceArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return Some(Err(format!("Invalid arguments: {e}"))),
            };
            let now = current_iso_timestamp();
            let drawing = match require_draft_drawing_mut(project, &parsed.drawing_id) {
                Ok(d) => d,
                Err(e) => return Some(Err(e)),
            };
            let (rel_path, archive_path) =
                match normalize_and_validate_draft_source_path(&drawing.id, &parsed.path) {
                    Ok(p) => p,
                    Err(e) => return Some(Err(e)),
                };
            let kind = parsed
                .kind
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("text")
                .to_string();
            let bytes = parsed.content.into_bytes();
            let sha = sha256_hex(&bytes);

            if let Some(ws) = win_state {
                let mut guard = match ws.draft_sources.lock() {
                    Ok(g) => g,
                    Err(_) => return Some(Err("Draft source lock poisoned.".to_string())),
                };
                guard.insert(archive_path.clone(), bytes);
            }

            let dws = drawing
                .draft_workspace
                .get_or_insert_with(DraftWorkspace::default);
            if let Some(existing) = dws.sources.iter_mut().find(|s| s.path == rel_path) {
                existing.kind = kind.clone();
                existing.archive_path = archive_path.clone();
                existing.sha256 = Some(sha.clone());
                existing.updated_at = now.clone();
            } else {
                dws.sources.push(DraftSourceFile {
                    path: rel_path.clone(),
                    kind: kind.clone(),
                    archive_path: archive_path.clone(),
                    sha256: Some(sha.clone()),
                    updated_at: now.clone(),
                });
            }
            drawing.updated_at = Some(now.clone());
            let drawing_id_out = drawing.id.clone();
            project.updated_at = now.clone();

            Some(Ok(json!({
                "drawingId": drawing_id_out,
                "path": rel_path,
                "kind": kind,
                "archivePath": archive_path,
                "sha256": sha,
                "updatedAt": now,
            })))
        }
        "delete_draft_source" => {
            let parsed: DeleteDraftSourceArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return Some(Err(format!("Invalid arguments: {e}"))),
            };
            let now = current_iso_timestamp();
            let drawing = match require_draft_drawing_mut(project, &parsed.drawing_id) {
                Ok(d) => d,
                Err(e) => return Some(Err(e)),
            };
            let (rel_path, archive_path) =
                match normalize_and_validate_draft_source_path(&drawing.id, &parsed.path) {
                    Ok(p) => p,
                    Err(e) => return Some(Err(e)),
                };
            let dws = drawing
                .draft_workspace
                .get_or_insert_with(DraftWorkspace::default);
            let before = dws.sources.len();
            dws.sources.retain(|s| s.path != rel_path);
            if dws.sources.len() == before {
                return Some(Err(format!(
                    "Draft source '{rel_path}' not found on drawing '{}'.",
                    drawing.id
                )));
            }
            if let Some(ws) = win_state {
                if let Ok(mut guard) = ws.draft_sources.lock() {
                    guard.remove(&archive_path);
                }
            }
            drawing.updated_at = Some(now.clone());
            let drawing_id_out = drawing.id.clone();
            project.updated_at = now;
            Some(Ok(json!({
                "drawingId": drawing_id_out,
                "path": rel_path,
                "deleted": true,
            })))
        }
        "update_draft_drawing2d" => {
            let parsed: UpdateDraftDrawing2dArgs = match serde_json::from_value(args) {
                Ok(v) => v,
                Err(e) => return Some(Err(format!("Invalid arguments: {e}"))),
            };
            let pdf_bytes = match fs::read(&parsed.pdf_path) {
                Ok(b) => b,
                Err(e) => {
                    return Some(Err(format!(
                        "Failed to read PDF '{}': {e}",
                        parsed.pdf_path
                    )))
                }
            };
            if let Err(e) = validate_2d_drawing_bytes(&pdf_bytes, &parsed.pdf_path) {
                return Some(Err(e));
            }
            let pdf_sha = sha256_hex(&pdf_bytes);
            let pdf_filename = Path::new(&parsed.pdf_path)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("draft.pdf")
                .to_string();
            let drawing_ext = Path::new(&parsed.pdf_path)
                .extension()
                .and_then(|e| e.to_str())
                .filter(|s| s.eq_ignore_ascii_case("dxf") || s.eq_ignore_ascii_case("pdf"))
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_else(|| "pdf".to_string());

            let dxf_info = if let Some(ref dxf_path) = parsed.dxf_path {
                let dxf_bytes = match fs::read(dxf_path) {
                    Ok(b) => b,
                    Err(e) => {
                        return Some(Err(format!("Failed to read DXF '{dxf_path}': {e}")))
                    }
                };
                let dxf_name = Path::new(dxf_path)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("drawing.dxf")
                    .to_string();
                let dxf_sha = sha256_hex(&dxf_bytes);
                Some((format!("2d/{dxf_name}"), dxf_bytes, dxf_sha))
            } else {
                None
            };

            let now = current_iso_timestamp();
            let drawing = match require_draft_drawing_mut(project, &parsed.drawing_id) {
                Ok(d) => d,
                Err(e) => return Some(Err(e)),
            };
            let drawing_id_out = drawing.id.clone();
            let archive_path = format!("drawings/{drawing_id_out}.{drawing_ext}");
            let page_count = parsed.page_count.unwrap_or(1).max(1);

            if let Some(ws) = win_state {
                let mut guard = match ws.drawings.lock() {
                    Ok(g) => g,
                    Err(_) => return Some(Err("Drawing cache lock poisoned.".to_string())),
                };
                guard.insert(drawing_id_out.clone(), pdf_bytes);
                drop(guard);
                if let Ok(mut cache) = ws.drawing_cache.lock() {
                    cache.remove(&drawing_id_out);
                }
            }

            drawing.archive_path = archive_path.clone();
            drawing.filename = pdf_filename.clone();
            drawing.page_count = page_count;
            drawing.updated_at = Some(now.clone());

            let dws = drawing
                .draft_workspace
                .get_or_insert_with(DraftWorkspace::default);

            if let Some((rel_dxf_path, dxf_bytes, dxf_sha)) = dxf_info {
                let dxf_archive_path = format!("drafts/{drawing_id_out}/{rel_dxf_path}");
                if let Err(e) = validate_draft_archive_path(&dxf_archive_path) {
                    return Some(Err(e));
                }
                if let Some(ws) = win_state {
                    if let Ok(mut guard) = ws.draft_sources.lock() {
                        guard.insert(dxf_archive_path.clone(), dxf_bytes);
                    }
                }
                if let Some(existing) = dws.sources.iter_mut().find(|s| s.path == rel_dxf_path) {
                    existing.kind = "dxf".to_string();
                    existing.archive_path = dxf_archive_path;
                    existing.sha256 = Some(dxf_sha);
                    existing.updated_at = now.clone();
                } else {
                    dws.sources.push(DraftSourceFile {
                        path: rel_dxf_path,
                        kind: "dxf".to_string(),
                        archive_path: dxf_archive_path,
                        sha256: Some(dxf_sha),
                        updated_at: now.clone(),
                    });
                }
            }

            let rev_id = format!("drev-{}", Uuid::new_v4());
            push_draft_revision_bounded(
                dws,
                DraftRevisionSnapshot {
                    id: rev_id.clone(),
                    created_at: now.clone(),
                    summary: parsed
                        .summary
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .unwrap_or("Updated 2D drawing")
                        .to_string(),
                    actor: parsed
                        .actor
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .unwrap_or("ai")
                        .to_string(),
                    model3d_sha256: None,
                    drawing2d_sha256: Some(pdf_sha.clone()),
                },
            );

            project.updated_at = now.clone();
            Some(Ok(json!({
                "drawingId": drawing_id_out,
                "archivePath": archive_path,
                "filename": pdf_filename,
                "pageCount": page_count,
                "drawing2dSha256": pdf_sha,
                "revisionId": rev_id,
                "updatedAt": now,
            })))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{DrawingEntry, DrawingStatus, Part, CURRENT_SCHEMA_VERSION};
    use tempfile::tempdir;

    fn sample_draft_project() -> ProjectData {
        ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-draft-test".to_string(),
            name: "Draft Test".to_string(),
            created_at: "2026-12-28T00:00:00Z".to_string(),
            updated_at: "2026-12-28T00:00:00Z".to_string(),
            parts: vec![Part {
                id: "part-1".to_string(),
                parent_id: None,
                name: "Bracket".to_string(),
                part_number: "BRK-001".to_string(),
                notes: String::new(),
                drawing_ids: vec!["drw-official".to_string()],
                latest_drawing_id: Some("drw-official".to_string()),
                created_by: None,
                created_at: None,
                updated_by: None,
                updated_at: None,
            }],
            drawings: vec![DrawingEntry {
                id: "drw-official".to_string(),
                version: "Rev A".to_string(),
                filename: "bracket.pdf".to_string(),
                archive_path: "drawings/drw-official.pdf".to_string(),
                page_count: 1,
                status: DrawingStatus::Official,
                draft_workspace: None,
                annotsets: vec![],
                latest_annotset_id: None,
                model3d: None,
                created_by: None,
                created_at: None,
                updated_by: None,
                updated_at: None,
            }],
            dimensions: vec![],
            point_groups: vec![],
            measurements: vec![],
            assets: vec![],
            metrology_designs: vec![],
            tolerance_analyses: vec![],
            workspace_state: None,
        }
    }

    #[test]
    fn write_draft_source_rejects_official_drawing_and_path_traversal() {
        let mut proj = sample_draft_project();
        let win_state = WindowProjectState::default();

        // Official drawing must be rejected
        let official_res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "write_draft_source",
            json!({
                "drawingId": "drw-official",
                "path": "src/part.py",
                "kind": "python",
                "content": "print('hi')"
            }),
        )
        .expect("write_draft_source must be handled");
        assert!(official_res.is_err());
        assert!(official_res.unwrap_err().to_lowercase().contains("draft"));

        // Official drawing must be rejected for update_draft_drawing2d and apply_draft_model3d_attachment
        let temp_dir = tempdir().unwrap();
        let temp_pdf = temp_dir.path().join("dummy.pdf");
        fs::write(&temp_pdf, b"%PDF-1.4\n%%EOF\n").unwrap();
        let official_2d_res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "update_draft_drawing2d",
            json!({
                "drawingId": "drw-official",
                "pdfPath": temp_pdf.to_string_lossy().to_string(),
                "summary": "should fail"
            }),
        )
        .expect("update_draft_drawing2d must be handled");
        assert!(official_2d_res.is_err());
        assert!(official_2d_res.unwrap_err().to_lowercase().contains("draft"));

        let official_3d_err = apply_draft_model3d_attachment(
            &mut proj,
            "drw-official",
            crate::project::Model3dAttachment {
                filename: "part.step".to_string(),
                archive_path: "models/drw-official.step".to_string(),
                format: "step".to_string(),
                file_size: 4,
                sha256: Some("abc".to_string()),
                qmesh_archive_path: None,
                saved_views: vec![],
            },
            None,
            None,
        )
        .unwrap_err();
        assert!(official_3d_err.to_lowercase().contains("draft"));

        // Create a draft drawing, then test path traversal rejection
        let created = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "create_draft_drawing",
            json!({ "partId": "part-1", "version": "Draft 1" }),
        )
        .expect("create_draft_drawing must be handled")
        .expect("create_draft_drawing should succeed");
        let draft_id = created["drawingId"].as_str().unwrap().to_string();

        for bad_path in ["../secret.py", "src/../../evil.py", "/abs/path.py", "a\\b.py", ""] {
            let res = execute_draft_tool(
                &mut proj,
                Some(&win_state),
                "write_draft_source",
                json!({
                    "drawingId": draft_id,
                    "path": bad_path,
                    "kind": "python",
                    "content": "x = 1"
                }),
            )
            .expect("write_draft_source must be handled");
            assert!(res.is_err(), "expected path '{bad_path}' to be rejected");
        }
    }

    #[test]
    fn create_draft_drawing_and_read_write_delete_source_round_trip() {
        let mut proj = sample_draft_project();
        let win_state = WindowProjectState::default();

        let created = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "create_draft_drawing",
            json!({
                "partId": "part-1",
                "version": "AI Concept 1",
                "adapterId": "mcad_opensource",
                "entryPath": "src/bracket.py"
            }),
        )
        .expect("create_draft_drawing must be handled")
        .expect("create_draft_drawing should succeed");

        let draft_id = created["drawingId"].as_str().unwrap().to_string();
        assert_eq!(proj.parts[0].latest_drawing_id.as_deref(), Some("drw-official"));
        assert!(proj.parts[0].drawing_ids.contains(&draft_id));

        let write_res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "write_draft_source",
            json!({
                "drawingId": draft_id,
                "path": "src/bracket.py",
                "kind": "build123d",
                "content": "from build123d import *\nbox = Box(10, 20, 5)\n"
            }),
        )
        .expect("write_draft_source must be handled")
        .expect("write_draft_source should succeed");
        assert_eq!(write_res["path"], "src/bracket.py");

        let read_res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "read_draft_source",
            json!({
                "drawingId": draft_id,
                "path": "src/bracket.py"
            }),
        )
        .expect("read_draft_source must be handled")
        .expect("read_draft_source should succeed");
        assert!(read_res["content"].as_str().unwrap().contains("Box(10, 20, 5)"));

        let ws_res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "get_draft_workspace",
            json!({ "drawingId": draft_id }),
        )
        .expect("get_draft_workspace must be handled")
        .expect("get_draft_workspace should succeed");
        assert_eq!(ws_res["sources"].as_array().unwrap().len(), 1);

        let del_res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "delete_draft_source",
            json!({
                "drawingId": draft_id,
                "path": "src/bracket.py"
            }),
        )
        .expect("delete_draft_source must be handled")
        .expect("delete_draft_source should succeed");
        assert_eq!(del_res["deleted"], true);

        let read_after = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "read_draft_source",
            json!({
                "drawingId": draft_id,
                "path": "src/bracket.py"
            }),
        )
        .expect("read_draft_source must be handled");
        assert!(read_after.is_err());
    }

    #[test]
    fn update_draft_drawing2d_validates_pdf_and_appends_revision() {
        let mut proj = sample_draft_project();
        let win_state = WindowProjectState::default();
        let dir = tempdir().unwrap();

        let created = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "create_draft_drawing",
            json!({ "partId": "part-1" }),
        )
        .expect("create_draft_drawing must be handled")
        .expect("create_draft_drawing should succeed");
        let draft_id = created["drawingId"].as_str().unwrap().to_string();

        let bad_pdf = dir.path().join("bad.pdf");
        std::fs::write(&bad_pdf, b"not a pdf").unwrap();
        let bad_res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "update_draft_drawing2d",
            json!({
                "drawingId": draft_id,
                "pdfPath": bad_pdf.to_string_lossy()
            }),
        )
        .expect("update_draft_drawing2d must be handled");
        assert!(bad_res.is_err());

        let good_pdf = dir.path().join("bracket_2d.pdf");
        std::fs::write(&good_pdf, b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF").unwrap();
        let dxf_path = dir.path().join("bracket_2d.dxf");
        std::fs::write(&dxf_path, b"0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n").unwrap();

        let ok_res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "update_draft_drawing2d",
            json!({
                "drawingId": draft_id,
                "pdfPath": good_pdf.to_string_lossy(),
                "dxfPath": dxf_path.to_string_lossy(),
                "pageCount": 2,
                "summary": "Initial 2D views"
            }),
        )
        .expect("update_draft_drawing2d must be handled")
        .expect("update_draft_drawing2d should succeed");

        assert_eq!(ok_res["pageCount"], 2);
        let drawing = proj.drawings.iter().find(|d| d.id == draft_id).unwrap();
        assert_eq!(drawing.archive_path, format!("drawings/{draft_id}.pdf"));
        assert_eq!(drawing.page_count, 2);
        let ws = drawing.draft_workspace.as_ref().unwrap();
        assert_eq!(ws.revisions.len(), 1);
        assert!(ws.revisions[0].drawing2d_sha256.is_some());
        assert_eq!(ws.sources.len(), 1);
        assert_eq!(ws.sources[0].kind, "dxf");
    }

    #[test]
    fn draft_revisions_are_bounded_to_latest_50_entries() {
        let mut proj = sample_draft_project();
        let win_state = WindowProjectState::default();
        let dir = tempdir().unwrap();

        let created = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "create_draft_drawing",
            json!({ "partId": "part-1" }),
        )
        .expect("create_draft_drawing must be handled")
        .expect("create_draft_drawing should succeed");
        assert_eq!(created["partId"], "part-1");
        let draft_id = created["drawingId"].as_str().unwrap().to_string();

        let good_pdf = dir.path().join("bounded.pdf");
        std::fs::write(
            &good_pdf,
            b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF",
        )
        .unwrap();

        for i in 0..55 {
            let summary = format!("rev-{i}");
            if i % 2 == 0 {
                execute_draft_tool(
                    &mut proj,
                    Some(&win_state),
                    "update_draft_drawing2d",
                    json!({
                        "drawingId": draft_id,
                        "pdfPath": good_pdf.to_string_lossy(),
                        "summary": summary,
                    }),
                )
                .unwrap()
                .unwrap();
            } else {
                apply_draft_model3d_attachment(
                    &mut proj,
                    &draft_id,
                    Model3dAttachment {
                        filename: "m.step".to_string(),
                        archive_path: format!("models/{draft_id}.step"),
                        format: "step".to_string(),
                        file_size: 10,
                        sha256: Some("abc".to_string()),
                        qmesh_archive_path: None,
                        saved_views: vec![],
                    },
                    Some(&summary),
                    None,
                )
                .unwrap();
            }
        }

        let drawing = proj.drawings.iter().find(|d| d.id == draft_id).unwrap();
        let ws = drawing.draft_workspace.as_ref().unwrap();
        assert_eq!(ws.revisions.len(), 50);
        assert_eq!(ws.revisions.first().unwrap().summary, "rev-5");
        assert_eq!(ws.revisions.last().unwrap().summary, "rev-54");
    }

    #[test]
    fn export_draft_model3d_writes_staged_or_cached_model_bytes() {
        let mut proj = sample_draft_project();
        let win_state = WindowProjectState::default();
        let dir = tempdir().unwrap();

        let staged_step = dir.path().join("staged.step");
        let step_bytes = b"ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n";
        std::fs::write(&staged_step, step_bytes).unwrap();

        let drw = proj.drawings.iter_mut().find(|d| d.id == "drw-official").unwrap();
        drw.model3d = Some(Model3dAttachment {
            filename: "shaft.step".to_string(),
            archive_path: "models/drw-official.step".to_string(),
            format: "step".to_string(),
            file_size: step_bytes.len() as u64,
            sha256: Some("deadbeef".to_string()),
            qmesh_archive_path: None,
            saved_views: vec![],
        });
        win_state
            .dirty_model_paths
            .lock()
            .unwrap()
            .insert("models/drw-official.step".to_string(), staged_step);

        let out_step = dir.path().join("exports").join("shaft_out.step");
        let res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "export_draft_model3d",
            json!({
                "drawingId": "drw-official",
                "outputPath": out_step.to_string_lossy()
            }),
        )
        .expect("export_draft_model3d must be handled")
        .expect("export_draft_model3d should succeed");

        assert_eq!(res["ok"], true);
        assert_eq!(res["format"], "step");
        assert_eq!(std::fs::read(&out_step).unwrap(), step_bytes);
    }

    #[test]
    fn clone_drawing_to_draft_creates_draft_with_custom_version_and_strips_annotsets() {
        let mut proj = sample_draft_project();
        let win_state = WindowProjectState::default();
        win_state
            .drawings
            .lock()
            .unwrap()
            .insert("drw-official".to_string(), b"%PDF-1.4\n%%EOF\n".to_vec());

        let res = execute_draft_tool(
            &mut proj,
            Some(&win_state),
            "clone_drawing_to_draft",
            json!({
                "sourceDrawingId": "drw-official",
                "version": "Rev B-Gear-Draft"
            }),
        )
        .expect("clone_drawing_to_draft must be handled")
        .expect("clone_drawing_to_draft should succeed");

        assert_eq!(res["ok"], true);
        assert_eq!(res["version"], "Rev B-Gear-Draft");
        assert_eq!(res["status"], "draft");
        let new_id = res["drawingId"].as_str().unwrap();
        let cloned = proj.drawings.iter().find(|d| d.id == new_id).unwrap();
        assert_eq!(cloned.status, DrawingStatus::Draft);
        assert!(cloned.annotsets.is_empty());
        assert!(proj.parts[0].drawing_ids.contains(&new_id.to_string()));
    }
}
