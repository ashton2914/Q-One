use crate::mcp::drafts::{
    apply_draft_model3d_attachment, draft_updated_kind_for_tool,
    prepare_capture_draft_viewport_request, CaptureDraftViewportRequest,
    CaptureDraftViewportResult, CloneDrawingToDraftRequest, DraftUpdatedEventPayload,
};
use crate::mcp::grid::format_marker_location;
use crate::mcp::protocol::{handle_jsonrpc_message_multi, JsonRpcOutcome};
use crate::mcp::tools::{
    execute_get_drawing_pdf_with_lookup, execute_tool_on_project_with_state,
    prepare_render_page_request, resolve_target_window_label, RenderPageRequest, RenderPageResult,
};
use crate::mcp::validation::McpCreatedAnnotsetPayload;
use crate::mcp::McpWindowProjectEntry;
use crate::project::{
    get_drawing_bytes_inner, DrawingEntry, DrawingStatus, Model3dAttachment, WindowStateMap,
};
use crate::settings::McpSettings;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::Router;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, RwLock};
use tokio::net::TcpListener;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct McpServerStatus {
    pub running: bool,
    pub enabled: bool,
    pub host: String,
    pub port: u16,
    pub url: String,
    pub auth_enabled: bool,
    pub last_error: Option<String>,
}

pub type AnnotsetCreatedFuture = Pin<Box<dyn Future<Output = Result<(), String>> + Send>>;
pub type AnnotsetCreatedHook =
    Arc<dyn Fn(String, McpCreatedAnnotsetPayload) -> AnnotsetCreatedFuture + Send + Sync>;

pub type PageRenderFuture = Pin<Box<dyn Future<Output = Result<RenderPageResult, String>> + Send>>;
pub type PageRenderHook = Arc<dyn Fn(String, RenderPageRequest) -> PageRenderFuture + Send + Sync>;

pub type CaptureDraftViewportFuture =
    Pin<Box<dyn Future<Output = Result<CaptureDraftViewportResult, String>> + Send>>;
pub type CaptureDraftViewportHook =
    Arc<dyn Fn(String, CaptureDraftViewportRequest) -> CaptureDraftViewportFuture + Send + Sync>;

pub type DraftModel3dFuture =
    Pin<Box<dyn Future<Output = Result<Model3dAttachment, String>> + Send>>;
pub type DraftModel3dHook =
    Arc<dyn Fn(String, String, String) -> DraftModel3dFuture + Send + Sync>;

pub type DraftUpdatedHook = Arc<dyn Fn(String, DraftUpdatedEventPayload) + Send + Sync>;

pub type CloneDraftFuture =
    Pin<Box<dyn Future<Output = Result<DrawingEntry, String>> + Send>>;
pub type CloneDraftHook =
    Arc<dyn Fn(String, CloneDrawingToDraftRequest) -> CloneDraftFuture + Send + Sync>;

#[derive(Clone, Default)]
pub struct DraftServerHooks {
    pub on_capture_draft_viewport: Option<CaptureDraftViewportHook>,
    pub on_ingest_draft_model3d: Option<DraftModel3dHook>,
    pub on_draft_updated: Option<DraftUpdatedHook>,
    pub on_clone_drawing_to_draft: Option<CloneDraftHook>,
    pub geometry_cache_root: Option<std::path::PathBuf>,
}

pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn is_allowed_origin(origin: &str) -> bool {
    let trimmed = origin.trim();
    let rest = if let Some(r) = trimmed.strip_prefix("http://") {
        r
    } else if let Some(r) = trimmed.strip_prefix("https://") {
        r
    } else {
        return false;
    };
    let authority = rest.split('/').next().unwrap_or("");
    if authority.is_empty() {
        return false;
    }
    if let Some(after_bracket) = authority.strip_prefix("[::1]") {
        return after_bracket.is_empty()
            || after_bracket
                .strip_prefix(':')
                .is_some_and(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()));
    }
    let host = match authority.rsplit_once(':') {
        Some((h, port)) if !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()) => h,
        _ => authority,
    };
    host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1"
}

pub fn format_endpoint_url(host: &str, port: u16) -> String {
    let h = host.trim();
    let effective = if h.is_empty() { "127.0.0.1" } else { h };
    if effective.contains(':') && !effective.starts_with('[') {
        format!("http://[{effective}]:{port}/mcp")
    } else {
        format!("http://{effective}:{port}/mcp")
    }
}

pub struct RunningMcpServer {
    pub local_addr: std::net::SocketAddr,
    pub shutdown_tx: Option<tokio::sync::oneshot::Sender<()>>,
    pub join_handle: Option<tokio::task::JoinHandle<()>>,
}

impl RunningMcpServer {
    pub async fn shutdown(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        if let Some(mut handle) = self.join_handle.take() {
            if tokio::time::timeout(std::time::Duration::from_secs(2), &mut handle)
                .await
                .is_err()
            {
                handle.abort();
                let _ = handle.await;
            }
        }
    }
}

#[derive(Clone)]
struct HttpHandlerState {
    projects: Arc<RwLock<HashMap<String, McpWindowProjectEntry>>>,
    windows_map: WindowStateMap,
    api_key: String,
    on_annotset_created: AnnotsetCreatedHook,
    on_render_page: PageRenderHook,
    draft_hooks: DraftServerHooks,
}

fn check_origin(headers: &HeaderMap) -> Result<Option<String>, Response> {
    let Some(raw_origin) = headers.get(header::ORIGIN) else {
        return Ok(None);
    };
    let Ok(origin_str) = raw_origin.to_str() else {
        return Err((
            StatusCode::FORBIDDEN,
            axum::Json(json!({ "error": "Forbidden: invalid Origin header" })),
        )
            .into_response());
    };
    if !is_allowed_origin(origin_str) {
        return Err((
            StatusCode::FORBIDDEN,
            axum::Json(json!({
                "error": "Forbidden: only loopback Origin headers are permitted"
            })),
        )
            .into_response());
    }
    Ok(Some(origin_str.to_string()))
}

fn attach_cors_headers(resp: &mut Response, origin: Option<&str>) {
    if let Some(orig) = origin {
        if let Ok(val) = HeaderValue::from_str(orig) {
            resp.headers_mut()
                .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, val);
            resp.headers_mut().insert(
                header::ACCESS_CONTROL_ALLOW_METHODS,
                HeaderValue::from_static("POST, DELETE, OPTIONS"),
            );
            resp.headers_mut().insert(
                header::ACCESS_CONTROL_ALLOW_HEADERS,
                HeaderValue::from_static(
                    "Content-Type, Accept, Authorization, X-API-Key, Mcp-Session-Id, Mcp-Protocol-Version",
                ),
            );
            resp.headers_mut()
                .insert(header::VARY, HeaderValue::from_static("Origin"));
        }
    }
}

fn check_auth(headers: &HeaderMap, expected_key: &str) -> Result<(), Response> {
    if expected_key.is_empty() {
        return Ok(());
    }
    let bearer_token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer ").or_else(|| s.strip_prefix("bearer ")))
        .map(str::trim);

    let api_key_header = headers
        .get("x-api-key")
        .and_then(|v| v.to_str().ok())
        .map(str::trim);

    let provided = bearer_token.or(api_key_header);
    match provided {
        Some(tok) if ct_eq(tok.as_bytes(), expected_key.as_bytes()) => Ok(()),
        _ => Err((
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, "Bearer realm=\"q-one-mcp\"")],
            axum::Json(json!({ "error": "Unauthorized: valid API key required" })),
        )
            .into_response()),
    }
}

async fn handle_post_mcp(
    State(state): State<HttpHandlerState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let origin = match check_origin(&headers) {
        Ok(o) => o,
        Err(resp) => return resp,
    };
    if let Err(mut resp) = check_auth(&headers, &state.api_key) {
        attach_cors_headers(&mut resp, origin.as_deref());
        return resp;
    }

    // Intercept drawing PDF export & async page rendering tools before falling back to sync JSON-RPC handler
    if let Ok(req_val) = serde_json::from_slice::<Value>(&body) {
        if let (Some(id), Some("tools/call"), Some(params)) = (
            req_val.get("id").cloned(),
            req_val.get("method").and_then(|m| m.as_str()),
            req_val.get("params"),
        ) {
            let tool_name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
            let args = params
                .get("arguments")
                .cloned()
                .filter(|v| !v.is_null())
                .unwrap_or_else(|| json!({}));

            if tool_name == "get_drawing_pdf" {
                let target_res: Result<(String, crate::project::ProjectData), (StatusCode, Value)> = {
                    let proj_guard = match state.projects.read() {
                        Ok(g) => g,
                        Err(_) => {
                            let mut resp = (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                axum::Json(json!({ "error": "Internal state lock poisoned" })),
                            )
                                .into_response();
                            attach_cors_headers(&mut resp, origin.as_deref());
                            return resp;
                        }
                    };
                    match resolve_target_window_label(&proj_guard, &args) {
                        Ok(label) => match proj_guard.get(&label) {
                            Some(entry) => Ok((label, entry.project.clone())),
                            None => Err((
                                StatusCode::OK,
                                json!({
                                    "jsonrpc": "2.0",
                                    "id": id,
                                    "result": {
                                        "content": [{ "type": "text", "text": "No project is currently open in Q-One. Open a .qone project in Q-One first." }],
                                        "isError": true
                                    }
                                }),
                            )),
                        },
                        Err(msg) => Err((
                            StatusCode::OK,
                            json!({
                                "jsonrpc": "2.0",
                                "id": id,
                                "result": {
                                    "content": [{ "type": "text", "text": msg }],
                                    "isError": true
                                }
                            }),
                        )),
                    }
                };

                let (window_label, project_snapshot) = match target_res {
                    Ok(pair) => pair,
                    Err((status, payload)) => {
                        let mut resp = (status, axum::Json(payload)).into_response();
                        attach_cors_headers(&mut resp, origin.as_deref());
                        return resp;
                    }
                };

                let win_state = {
                    let map_guard = match state.windows_map.lock() {
                        Ok(g) => g,
                        Err(_) => {
                            let mut resp = (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                axum::Json(json!({ "error": "Drawing cache lock poisoned" })),
                            )
                                .into_response();
                            attach_cors_headers(&mut resp, origin.as_deref());
                            return resp;
                        }
                    };
                    map_guard.get(&window_label).cloned()
                };

                let outcome = execute_get_drawing_pdf_with_lookup(
                    Some(&project_snapshot),
                    |drawing_id| match win_state.as_ref() {
                        Some(ws) => get_drawing_bytes_inner(drawing_id, ws),
                        None => Err(format!(
                            "PDF bytes for drawing '{drawing_id}' are not currently loaded in memory."
                        )),
                    },
                    args,
                );
                let mut resp = (
                    StatusCode::OK,
                    axum::Json(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": {
                            "content": [{ "type": "text", "text": outcome.text }],
                            "isError": outcome.is_error
                        }
                    })),
                )
                    .into_response();
                attach_cors_headers(&mut resp, origin.as_deref());
                return resp;
            }

            if tool_name == "render_drawing_page" {
                let prepared = {
                    let proj_guard = match state.projects.read() {
                        Ok(g) => g,
                        Err(_) => {
                            let mut resp = (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                axum::Json(json!({ "error": "Internal state lock poisoned" })),
                            )
                                .into_response();
                            attach_cors_headers(&mut resp, origin.as_deref());
                            return resp;
                        }
                    };
                    match resolve_target_window_label(&proj_guard, &args) {
                        Ok(label) => {
                            let entry_proj = proj_guard.get(&label).map(|e| &e.project);
                            prepare_render_page_request(entry_proj, args).map(|prep| (label, prep))
                        }
                        Err(msg) => Err(msg),
                    }
                };

                let result_val = match prepared {
                    Err(msg) => json!({
                        "content": [{ "type": "text", "text": msg }],
                        "isError": true
                    }),
                    Ok((window_label, prep)) => {
                        let meta_drawing_id = prep.request.drawing_id.clone();
                        let meta_page = prep.request.page;
                        let meta_annotset_id = prep.request.annotset_id.clone();
                        let meta_annotset_name = prep.request.annotset_name.clone();
                        let meta_page_grid = prep.request.page_grid.clone();
                        let meta_dims = prep.annotset_dimensions;
                        let meta_all_grids = prep.all_page_grids;
                        let meta_discussions = prep.discussions;
                        let meta_include_all = prep.include_all_annotset_annotations;
                        let meta_total_dims = prep.total_annotset_dimensions;
                        match (state.on_render_page)(window_label, prep.request).await {
                            Ok(rendered) => {
                                let mut meta_obj = json!({
                                    "drawingId": meta_drawing_id,
                                    "page": meta_page,
                                    "width": rendered.width,
                                    "height": rendered.height,
                                    "annotsetId": meta_annotset_id,
                                    "annotsetName": meta_annotset_name,
                                    "renderedMarkerCount": rendered.rendered_marker_count,
                                    "renderedGrid": rendered.rendered_grid
                                });
                                if meta_annotset_id.is_some() {
                                    let mut dimension_locations: HashMap<String, String> =
                                        HashMap::new();
                                    for dim in &meta_dims {
                                        if let Some(ref marker) = dim.marker {
                                            dimension_locations.insert(
                                                dim.id.clone(),
                                                format_marker_location(marker, &meta_all_grids),
                                            );
                                        }
                                    }
                                    meta_obj["totalAnnotsetDimensions"] = json!(meta_total_dims);
                                    meta_obj["includeAllAnnotsetAnnotations"] =
                                        json!(meta_include_all);
                                    meta_obj["pageGrid"] = json!(meta_page_grid);
                                    meta_obj["dimensions"] = json!(meta_dims);
                                    meta_obj["dimensionLocations"] = json!(dimension_locations);
                                    meta_obj["discussions"] = json!(meta_discussions);
                                }
                                let meta_text = serde_json::to_string_pretty(&meta_obj)
                                    .unwrap_or_else(|_| "{}".to_string());
                                json!({
                                    "content": [
                                        { "type": "text", "text": meta_text },
                                        {
                                            "type": "image",
                                            "data": rendered.png_base64,
                                            "mimeType": "image/png"
                                        }
                                    ],
                                    "isError": false
                                })
                            }
                            Err(err) => json!({
                                "content": [{ "type": "text", "text": err }],
                                "isError": true
                            }),
                        }
                    }
                };

                let mut resp = (
                    StatusCode::OK,
                    axum::Json(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": result_val
                    })),
                )
                    .into_response();
                attach_cors_headers(&mut resp, origin.as_deref());
                return resp;
            }

            if tool_name == "capture_draft_viewport" {
                let prepared = {
                    let proj_guard = match state.projects.read() {
                        Ok(g) => g,
                        Err(_) => {
                            let mut resp = (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                axum::Json(json!({ "error": "Internal state lock poisoned" })),
                            )
                                .into_response();
                            attach_cors_headers(&mut resp, origin.as_deref());
                            return resp;
                        }
                    };
                    match resolve_target_window_label(&proj_guard, &args) {
                        Ok(label) => {
                            let entry_proj = proj_guard.get(&label).map(|e| &e.project);
                            prepare_capture_draft_viewport_request(entry_proj, args)
                                .map(|req| (label, req))
                        }
                        Err(msg) => Err(msg),
                    }
                };

                let result_val = match prepared {
                    Err(msg) => json!({
                        "content": [{ "type": "text", "text": msg }],
                        "isError": true
                    }),
                    Ok((window_label, req)) => {
                        let meta_drawing_id = req.drawing_id.clone();
                        if let Some(ref hook) = state.draft_hooks.on_capture_draft_viewport {
                            match hook(window_label, req).await {
                                Ok(captured) => {
                                    let meta_text = serde_json::to_string_pretty(&json!({
                                        "drawingId": meta_drawing_id,
                                        "mode": captured.mode,
                                        "width": captured.width,
                                        "height": captured.height,
                                    }))
                                    .unwrap_or_else(|_| "{}".to_string());
                                    json!({
                                        "content": [
                                            { "type": "text", "text": meta_text },
                                            {
                                                "type": "image",
                                                "data": captured.png_base64,
                                                "mimeType": "image/png"
                                            }
                                        ],
                                        "isError": false
                                    })
                                }
                                Err(err) => json!({
                                    "content": [{ "type": "text", "text": err }],
                                    "isError": true
                                }),
                            }
                        } else {
                            json!({
                                "content": [{ "type": "text", "text": "Viewport capture hook is not configured." }],
                                "isError": true
                            })
                        }
                    }
                };

                let mut resp = (
                    StatusCode::OK,
                    axum::Json(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": result_val
                    })),
                )
                    .into_response();
                attach_cors_headers(&mut resp, origin.as_deref());
                return resp;
            }

            if tool_name == "clone_drawing_to_draft" {
                let source_drawing_id = args
                    .get("sourceDrawingId")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .unwrap_or("")
                    .to_string();
                let version = args
                    .get("version")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);

                let precheck = if source_drawing_id.is_empty() {
                    Err("Missing required string 'sourceDrawingId'".to_string())
                } else {
                    let proj_guard = match state.projects.read() {
                        Ok(g) => g,
                        Err(_) => {
                            let mut resp = (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                axum::Json(json!({ "error": "Internal state lock poisoned" })),
                            )
                                .into_response();
                            attach_cors_headers(&mut resp, origin.as_deref());
                            return resp;
                        }
                    };
                    match resolve_target_window_label(&proj_guard, &args) {
                        Ok(label) => match proj_guard.get(&label) {
                            Some(entry) => {
                                if entry.project.drawings.iter().any(|d| d.id == source_drawing_id) {
                                    Ok(label)
                                } else {
                                    Err(format!(
                                        "Source drawing '{source_drawing_id}' not found in the currently open project."
                                    ))
                                }
                            }
                            None => Err("No project is currently open in Q-One.".to_string()),
                        },
                        Err(msg) => Err(msg),
                    }
                };

                let result_val = match precheck {
                    Err(msg) => json!({
                        "content": [{ "type": "text", "text": msg }],
                        "isError": true
                    }),
                    Ok(window_label) => {
                        if let Some(ref hook) = state.draft_hooks.on_clone_drawing_to_draft {
                            let req = CloneDrawingToDraftRequest {
                                request_id: uuid::Uuid::new_v4().to_string(),
                                source_drawing_id: source_drawing_id.clone(),
                                version,
                            };
                            match hook(window_label.clone(), req).await {
                                Ok(cloned) => {
                                    let new_id = cloned.id.clone();
                                    let cloned_version = cloned.version.clone();
                                    let has_model3d = cloned.model3d.is_some();
                                    let page_count = cloned.page_count;
                                    if let Ok(mut proj_guard) = state.projects.write() {
                                        if let Some(entry) = proj_guard.get_mut(&window_label) {
                                            if !entry.project.drawings.iter().any(|d| d.id == new_id) {
                                                entry.project.drawings.push(cloned);
                                            }
                                            for part in &mut entry.project.parts {
                                                if part.drawing_ids.iter().any(|id| id == &source_drawing_id)
                                                    && !part.drawing_ids.iter().any(|id| id == &new_id)
                                                {
                                                    part.drawing_ids.push(new_id.clone());
                                                }
                                            }
                                        }
                                    }
                                    let text = serde_json::to_string_pretty(&json!({
                                        "ok": true,
                                        "drawingId": new_id,
                                        "version": cloned_version,
                                        "status": "draft",
                                        "sourceDrawingId": source_drawing_id,
                                        "hasModel3d": has_model3d,
                                        "pageCount": page_count,
                                    }))
                                    .unwrap_or_else(|_| "{}".to_string());
                                    json!({
                                        "content": [{ "type": "text", "text": text }],
                                        "isError": false
                                    })
                                }
                                Err(err) => json!({
                                    "content": [{ "type": "text", "text": err }],
                                    "isError": true
                                }),
                            }
                        } else {
                            json!({
                                "content": [{ "type": "text", "text": "Clone draft hook is not configured." }],
                                "isError": true
                            })
                        }
                    }
                };

                let mut resp = (
                    StatusCode::OK,
                    axum::Json(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": result_val
                    })),
                )
                    .into_response();
                attach_cors_headers(&mut resp, origin.as_deref());
                return resp;
            }

            if tool_name == "export_draft_model3d" {
                let drawing_id = args
                    .get("drawingId")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .unwrap_or("")
                    .to_string();
                let output_path = args
                    .get("outputPath")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let cache_root = state.draft_hooks.geometry_cache_root.as_deref();
                let export_res = if drawing_id.is_empty() {
                    Err("Missing required string 'drawingId'".to_string())
                } else {
                    let proj_guard = match state.projects.read() {
                        Ok(g) => g,
                        Err(_) => {
                            let mut resp = (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                axum::Json(json!({ "error": "Internal state lock poisoned" })),
                            )
                                .into_response();
                            attach_cors_headers(&mut resp, origin.as_deref());
                            return resp;
                        }
                    };
                    match resolve_target_window_label(&proj_guard, &args) {
                        Ok(window_label) => {
                            let win_state = state
                                .windows_map
                                .lock()
                                .ok()
                                .and_then(|m| m.get(&window_label).cloned());
                            match proj_guard.get(&window_label) {
                                Some(entry) => crate::mcp::drafts::export_draft_model3d_from_project(
                                    &entry.project,
                                    win_state.as_deref(),
                                    cache_root,
                                    &drawing_id,
                                    output_path.as_deref(),
                                ),
                                None => Err(format!("No open project in window '{window_label}'.")),
                            }
                        }
                        Err(msg) => Err(msg),
                    }
                };
                let result_val = match export_res {
                    Ok(val) => json!({
                        "content": [{ "type": "text", "text": serde_json::to_string_pretty(&val).unwrap_or_else(|_| "{}".to_string()) }],
                        "isError": false
                    }),
                    Err(err) => json!({
                        "content": [{ "type": "text", "text": err }],
                        "isError": true
                    }),
                };
                let mut resp = (
                    StatusCode::OK,
                    axum::Json(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": result_val
                    })),
                )
                    .into_response();
                attach_cors_headers(&mut resp, origin.as_deref());
                return resp;
            }

            if tool_name == "update_draft_model3d" {
                let drawing_id = args
                    .get("drawingId")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .unwrap_or("")
                    .to_string();
                let file_path = args
                    .get("filePath")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .unwrap_or("")
                    .to_string();
                let summary = args
                    .get("summary")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let actor = args
                    .get("actor")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);

                let precheck = if drawing_id.is_empty() || file_path.is_empty() {
                    Err("Both drawingId and filePath are required.".to_string())
                } else {
                    let proj_guard = match state.projects.read() {
                        Ok(g) => g,
                        Err(_) => {
                            let mut resp = (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                axum::Json(json!({ "error": "Internal state lock poisoned" })),
                            )
                                .into_response();
                            attach_cors_headers(&mut resp, origin.as_deref());
                            return resp;
                        }
                    };
                    match resolve_target_window_label(&proj_guard, &args) {
                        Ok(label) => match proj_guard.get(&label) {
                            Some(entry) => match entry.project.drawings.iter().find(|d| d.id == drawing_id) {
                                Some(d) if d.status == DrawingStatus::Draft => Ok(label),
                                Some(_) => Err(format!(
                                    "Drawing '{drawing_id}' is Official; Draft tools only operate on Draft drawings."
                                )),
                                None => Err(format!(
                                    "Drawing '{drawing_id}' not found in the currently open project."
                                )),
                            },
                            None => Err("No project is currently open in Q-One.".to_string()),
                        },
                        Err(msg) => Err(msg),
                    }
                };

                let result_val = match precheck {
                    Err(msg) => json!({
                        "content": [{ "type": "text", "text": msg }],
                        "isError": true
                    }),
                    Ok(window_label) => {
                        if let Some(ref hook) = state.draft_hooks.on_ingest_draft_model3d {
                            match hook(window_label.clone(), drawing_id.clone(), file_path).await {
                                Ok(attachment) => {
                                    let mut proj_guard = match state.projects.write() {
                                        Ok(g) => g,
                                        Err(_) => {
                                            let mut resp = (
                                                StatusCode::INTERNAL_SERVER_ERROR,
                                                axum::Json(json!({ "error": "Internal state lock poisoned" })),
                                            )
                                                .into_response();
                                            attach_cors_headers(&mut resp, origin.as_deref());
                                            return resp;
                                        }
                                    };
                                    if let Some(entry) = proj_guard.get_mut(&window_label) {
                                        match apply_draft_model3d_attachment(
                                            &mut entry.project,
                                            &drawing_id,
                                            attachment,
                                            summary.as_deref(),
                                            actor.as_deref(),
                                        ) {
                                            Ok((val, updated_drawing)) => {
                                                let pid = entry.project.project_id.clone();
                                                let part_id = entry
                                                    .project
                                                    .parts
                                                    .iter()
                                                    .find(|p| {
                                                        p.drawing_ids
                                                            .iter()
                                                            .any(|id| id == &drawing_id)
                                                    })
                                                    .map(|p| p.id.clone());
                                                if let Some(ref updated_hook) =
                                                    state.draft_hooks.on_draft_updated
                                                {
                                                    updated_hook(
                                                        window_label,
                                                        DraftUpdatedEventPayload {
                                                            project_id: pid,
                                                            drawing_id: drawing_id.clone(),
                                                            updated_kind: "model3d".to_string(),
                                                            part_id,
                                                            drawing: updated_drawing,
                                                        },
                                                    );
                                                }
                                                let text = serde_json::to_string_pretty(&val)
                                                    .unwrap_or_else(|_| "{}".to_string());
                                                json!({
                                                    "content": [{ "type": "text", "text": text }],
                                                    "isError": false
                                                })
                                            }
                                            Err(err) => json!({
                                                "content": [{ "type": "text", "text": err }],
                                                "isError": true
                                            }),
                                        }
                                    } else {
                                        json!({
                                            "content": [{ "type": "text", "text": "Target window project is no longer open." }],
                                            "isError": true
                                        })
                                    }
                                }
                                Err(err) => json!({
                                    "content": [{ "type": "text", "text": err }],
                                    "isError": true
                                }),
                            }
                        } else {
                            json!({
                                "content": [{ "type": "text", "text": "Draft 3D ingestion hook is not configured." }],
                                "isError": true
                            })
                        }
                    }
                };

                let mut resp = (
                    StatusCode::OK,
                    axum::Json(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": result_val
                    })),
                )
                    .into_response();
                attach_cors_headers(&mut resp, origin.as_deref());
                return resp;
            }

            if matches!(
                tool_name,
                "create_draft_drawing"
                    | "read_draft_source"
                    | "write_draft_source"
                    | "delete_draft_source"
                    | "update_draft_drawing2d"
            ) {
                let target_label = {
                    let proj_guard = match state.projects.read() {
                        Ok(g) => g,
                        Err(_) => {
                            let mut resp = (
                                StatusCode::INTERNAL_SERVER_ERROR,
                                axum::Json(json!({ "error": "Internal state lock poisoned" })),
                            )
                                .into_response();
                            attach_cors_headers(&mut resp, origin.as_deref());
                            return resp;
                        }
                    };
                    resolve_target_window_label(&proj_guard, &args)
                };

                let result_val = match target_label {
                    Err(msg) => json!({
                        "content": [{ "type": "text", "text": msg }],
                        "isError": true
                    }),
                    Ok(window_label) => {
                        let win_state = state
                            .windows_map
                            .lock()
                            .ok()
                            .and_then(|g| g.get(&window_label).cloned());
                        let mut proj_guard = match state.projects.write() {
                            Ok(g) => g,
                            Err(_) => {
                                let mut resp = (
                                    StatusCode::INTERNAL_SERVER_ERROR,
                                    axum::Json(json!({ "error": "Internal state lock poisoned" })),
                                )
                                    .into_response();
                                attach_cors_headers(&mut resp, origin.as_deref());
                                return resp;
                            }
                        };
                        if let Some(entry) = proj_guard.get_mut(&window_label) {
                            let outcome = execute_tool_on_project_with_state(
                                &mut entry.project,
                                win_state.as_deref(),
                                Some(&window_label),
                                tool_name,
                                args.clone(),
                            );
                            if !outcome.is_error {
                                if let Some(updated_kind) = draft_updated_kind_for_tool(tool_name) {
                                    let parsed_out: Option<Value> =
                                        serde_json::from_str(&outcome.text).ok();
                                    let did = parsed_out
                                        .as_ref()
                                        .and_then(|v| v.get("drawingId"))
                                        .and_then(|v| v.as_str())
                                        .or_else(|| args.get("drawingId").and_then(|v| v.as_str()))
                                        .unwrap_or("");
                                    if let Some(drawing) =
                                        entry.project.drawings.iter().find(|d| d.id == did).cloned()
                                    {
                                        let part_id = entry
                                            .project
                                            .parts
                                            .iter()
                                            .find(|p| {
                                                p.drawing_ids.iter().any(|id| id == &drawing.id)
                                            })
                                            .map(|p| p.id.clone())
                                            .or_else(|| {
                                                parsed_out
                                                    .as_ref()
                                                    .and_then(|v| v.get("partId"))
                                                    .and_then(|v| v.as_str())
                                                    .map(str::trim)
                                                    .filter(|s| !s.is_empty())
                                                    .map(str::to_string)
                                            });
                                        if let Some(ref updated_hook) =
                                            state.draft_hooks.on_draft_updated
                                        {
                                            updated_hook(
                                                window_label.clone(),
                                                DraftUpdatedEventPayload {
                                                    project_id: entry.project.project_id.clone(),
                                                    drawing_id: drawing.id.clone(),
                                                    updated_kind: updated_kind.to_string(),
                                                    part_id,
                                                    drawing,
                                                },
                                            );
                                        }
                                    }
                                }
                            }
                            json!({
                                "content": [{ "type": "text", "text": outcome.text }],
                                "isError": outcome.is_error
                            })
                        } else {
                            json!({
                                "content": [{ "type": "text", "text": "No project is currently open in Q-One." }],
                                "isError": true
                            })
                        }
                    }
                };

                let mut resp = (
                    StatusCode::OK,
                    axum::Json(json!({
                        "jsonrpc": "2.0",
                        "id": id,
                        "result": result_val
                    })),
                )
                    .into_response();
                attach_cors_headers(&mut resp, origin.as_deref());
                return resp;
            }
        }
    }

    let (outcome, created_payload) = {
        let mut guard = match state.projects.write() {
            Ok(g) => g,
            Err(_) => {
                let mut resp = (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    axum::Json(json!({ "error": "Internal state lock poisoned" })),
                )
                    .into_response();
                attach_cors_headers(&mut resp, origin.as_deref());
                return resp;
            }
        };
        handle_jsonrpc_message_multi(&mut guard, &body)
    };

    let mut outcome = outcome;
    if let Some((window_label, payload)) = created_payload {
        let annotset_name = payload.annotset.name.clone();
        if let Err(err_msg) = (state.on_annotset_created)(window_label, payload).await {
            if let JsonRpcOutcome::Response(ref mut val) = outcome {
                val["result"] = json!({
                    "content": [
                        {
                            "type": "text",
                            "text": format!(
                                "Failed to synchronize created annotset '{annotset_name}' to Q-One desktop window: {err_msg}. The change was rolled back so MCP and desktop stay in sync."
                            )
                        }
                    ],
                    "isError": true
                });
            }
        }
    }

    let mut resp = match outcome {
        JsonRpcOutcome::AcceptedNotification => StatusCode::ACCEPTED.into_response(),
        JsonRpcOutcome::Response(val) => (StatusCode::OK, axum::Json(val)).into_response(),
    };
    attach_cors_headers(&mut resp, origin.as_deref());
    resp
}

async fn handle_get_mcp(State(state): State<HttpHandlerState>, headers: HeaderMap) -> Response {
    let origin = match check_origin(&headers) {
        Ok(o) => o,
        Err(resp) => return resp,
    };
    if let Err(mut resp) = check_auth(&headers, &state.api_key) {
        attach_cors_headers(&mut resp, origin.as_deref());
        return resp;
    }
    let mut resp = (
        StatusCode::METHOD_NOT_ALLOWED,
        [(header::ALLOW, "POST, DELETE, OPTIONS")],
        axum::Json(json!({ "error": "Method Not Allowed: use POST /mcp" })),
    )
        .into_response();
    attach_cors_headers(&mut resp, origin.as_deref());
    resp
}

async fn handle_delete_mcp(State(state): State<HttpHandlerState>, headers: HeaderMap) -> Response {
    let origin = match check_origin(&headers) {
        Ok(o) => o,
        Err(resp) => return resp,
    };
    if let Err(mut resp) = check_auth(&headers, &state.api_key) {
        attach_cors_headers(&mut resp, origin.as_deref());
        return resp;
    }
    let mut resp = StatusCode::NO_CONTENT.into_response();
    attach_cors_headers(&mut resp, origin.as_deref());
    resp
}

async fn handle_options_mcp(headers: HeaderMap) -> Response {
    let origin = match check_origin(&headers) {
        Ok(o) => o,
        Err(resp) => return resp,
    };
    let mut resp = StatusCode::NO_CONTENT.into_response();
    attach_cors_headers(&mut resp, origin.as_deref());
    resp
}

pub async fn start_mcp_http_server(
    settings: &McpSettings,
    projects: Arc<RwLock<HashMap<String, McpWindowProjectEntry>>>,
    windows_map: WindowStateMap,
    on_annotset_created: AnnotsetCreatedHook,
    on_render_page: PageRenderHook,
) -> Result<RunningMcpServer, String> {
    start_mcp_http_server_with_hooks(
        settings,
        projects,
        windows_map,
        on_annotset_created,
        on_render_page,
        DraftServerHooks::default(),
    )
    .await
}

pub async fn start_mcp_http_server_with_hooks(
    settings: &McpSettings,
    projects: Arc<RwLock<HashMap<String, McpWindowProjectEntry>>>,
    windows_map: WindowStateMap,
    on_annotset_created: AnnotsetCreatedHook,
    on_render_page: PageRenderHook,
    draft_hooks: DraftServerHooks,
) -> Result<RunningMcpServer, String> {
    let host = settings.host.trim();
    let effective_host = if host.is_empty() { "127.0.0.1" } else { host };
    let bind_addr = if effective_host.contains(':') && !effective_host.starts_with('[') {
        format!("[{effective_host}]:{}", settings.port)
    } else {
        format!("{effective_host}:{}", settings.port)
    };

    let listener = TcpListener::bind(&bind_addr)
        .await
        .map_err(|e| format!("Failed to bind MCP server to {bind_addr}: {e}"))?;
    let local_addr = listener
        .local_addr()
        .map_err(|e| format!("Failed to read MCP bound address: {e}"))?;

    let handler_state = HttpHandlerState {
        projects,
        windows_map,
        api_key: settings.api_key.clone(),
        on_annotset_created,
        on_render_page,
        draft_hooks,
    };

    let app = Router::new()
        .route(
            "/mcp",
            post(handle_post_mcp)
                .get(handle_get_mcp)
                .delete(handle_delete_mcp)
                .options(handle_options_mcp),
        )
        .with_state(handler_state);

    let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel::<()>();
    let join_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            })
            .await;
    });

    Ok(RunningMcpServer {
        local_addr,
        shutdown_tx: Some(shutdown_tx),
        join_handle: Some(join_handle),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{Annotset, DrawingEntry, ProjectData, WindowProjectState, CURRENT_SCHEMA_VERSION};
    use serde_json::json;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Mutex;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    async fn raw_http(
        addr: std::net::SocketAddr,
        method: &str,
        headers: &[(&str, &str)],
        body: &str,
    ) -> (u16, String) {
        let mut stream = TcpStream::connect(addr).await.unwrap();
        let mut req = format!(
            "{method} /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\nContent-Length: {}\r\n",
            body.len()
        );
        for (k, v) in headers {
            req.push_str(&format!("{k}: {v}\r\n"));
        }
        req.push_str("\r\n");
        req.push_str(body);
        stream.write_all(req.as_bytes()).await.unwrap();
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.unwrap();
        let text = String::from_utf8_lossy(&buf).to_string();
        let status = text
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|c| c.parse::<u16>().ok())
            .unwrap_or(0);
        let body_part = text
            .split_once("\r\n\r\n")
            .map(|(_, b)| b.to_string())
            .unwrap_or_default();
        (status, body_part)
    }

    #[test]
    fn origin_validation_allows_loopback_and_rejects_remote_origins() {
        assert!(is_allowed_origin("http://localhost:5173"));
        assert!(is_allowed_origin("http://127.0.0.1:47891"));
        assert!(is_allowed_origin("http://[::1]:3000"));
        assert!(is_allowed_origin("https://localhost"));
        assert!(!is_allowed_origin("https://evil.example"));
        assert!(!is_allowed_origin("http://localhost.evil.com"));
        assert!(!is_allowed_origin("null"));
    }

    #[test]
    fn constant_time_eq_compares_bytes_accurately() {
        assert!(ct_eq(b"secret123", b"secret123"));
        assert!(!ct_eq(b"secret123", b"secret124"));
        assert!(!ct_eq(b"secret123", b"secret12"));
    }

    fn noop_renderer() -> PageRenderHook {
        Arc::new(|_window_label, req| {
            Box::pin(async move {
                Ok(RenderPageResult {
                    png_base64: "iVBORw0KGgo=".to_string(),
                    width: 800,
                    height: 600,
                    rendered_marker_count: req.dimensions.len(),
                    rendered_grid: req.page_grid.is_some(),
                })
            })
        })
    }

    #[tokio::test]
    async fn live_http_server_enforces_auth_origin_and_creates_annotset() {
        let project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-http".to_string(),
            name: "HTTP Test".to_string(),
            created_at: "2026-11-30T00:00:00Z".to_string(),
            updated_at: "2026-11-30T00:00:00Z".to_string(),
            parts: vec![],
            drawings: vec![DrawingEntry {
                id: "drw-1".to_string(),
                version: "Rev A".to_string(),
                filename: "test.pdf".to_string(),
                archive_path: "drawings/drw-1.pdf".to_string(),
                page_count: 2,
                status: crate::project::DrawingStatus::Official,
                draft_workspace: None,
                annotsets: vec![Annotset {
                    id: "rev-1".to_string(),
                    name: "Annotset 1".to_string(),
                    created_at: "2026-11-30T00:00:00Z".to_string(),
                    updated_at: None,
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
            }],
            dimensions: vec![],
            point_groups: vec![],
            measurements: vec![],
            assets: vec![],
            metrology_designs: vec![],
            tolerance_analyses: vec![],
            workspace_state: None,
        };
        let shared = Arc::new(RwLock::new(HashMap::from([(
            "main".to_string(),
            McpWindowProjectEntry {
                window_label: "main".to_string(),
                project,
                file_path: None,
            },
        )])));
        let callback_hits = Arc::new(AtomicUsize::new(0));
        let cb_clone = callback_hits.clone();
        let settings = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: 0,
            api_key: "top-secret".to_string(),
        };

        let win_state = Arc::new(WindowProjectState::default());
        *win_state.drawings.lock().unwrap() = HashMap::from([(
            "drw-1".to_string(),
            b"%PDF-1.7\n% test\n%%EOF\n".to_vec(),
        )]);
        let windows_map: WindowStateMap =
            Arc::new(Mutex::new(HashMap::from([("main".to_string(), win_state)])));
        let mut server = start_mcp_http_server(
            &settings,
            shared.clone(),
            windows_map,
            Arc::new(move |_, _| {
                cb_clone.fetch_add(1, Ordering::SeqCst);
                Box::pin(async { Ok(()) })
            }),
            noop_renderer(),
        )
        .await
        .unwrap();
        let addr = server.local_addr;

        // 1. Remote Origin rejected with 403
        let (st, _) = raw_http(
            addr,
            "POST",
            &[
                ("Origin", "https://evil.example"),
                ("Authorization", "Bearer top-secret"),
                ("Content-Type", "application/json"),
            ],
            "{}",
        )
        .await;
        assert_eq!(st, 403);

        // 2. Missing auth rejected with 401
        let (st, _) = raw_http(addr, "POST", &[("Content-Type", "application/json")], "{}").await;
        assert_eq!(st, 401);

        // 3. GET returns 405
        let (st, _) = raw_http(
            addr,
            "GET",
            &[("Authorization", "Bearer top-secret")],
            "",
        )
        .await;
        assert_eq!(st, 405);

        // 4. OPTIONS from loopback origin succeeds with 204
        let (st, _) = raw_http(addr, "OPTIONS", &[("Origin", "http://localhost:5173")], "").await;
        assert_eq!(st, 204);

        // 5. create_annotset via X-API-Key succeeds and fires hook
        let create_body = json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "create_annotset",
                "arguments": {
                    "drawingId": "drw-1",
                    "title": "HTTP Pass",
                    "dimensions": [
                        { "kind": "datum", "name": "A" }
                    ]
                }
            }
        })
        .to_string();
        let (st, resp_body) = raw_http(
            addr,
            "POST",
            &[
                ("X-API-Key", "top-secret"),
                ("Content-Type", "application/json"),
            ],
            &create_body,
        )
        .await;
        assert_eq!(st, 200);
        let parsed: serde_json::Value = serde_json::from_str(&resp_body).unwrap();
        assert_eq!(parsed["result"]["isError"], false);
        assert_eq!(callback_hits.load(Ordering::SeqCst), 1);

        // 6. get_drawing_pdf exports PDF
        let pdf_body = json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "get_drawing_pdf",
                "arguments": { "drawingId": "drw-1", "includeBase64": true }
            }
        })
        .to_string();
        let (st, resp_pdf) = raw_http(
            addr,
            "POST",
            &[("X-API-Key", "top-secret"), ("Content-Type", "application/json")],
            &pdf_body,
        )
        .await;
        assert_eq!(st, 200);
        let pdf_parsed: serde_json::Value = serde_json::from_str(&resp_pdf).unwrap();
        assert_eq!(pdf_parsed["result"]["isError"], false);
        let pdf_meta: serde_json::Value =
            serde_json::from_str(pdf_parsed["result"]["content"][0]["text"].as_str().unwrap())
                .unwrap();
        assert!(pdf_meta["pdfBase64"].as_str().unwrap().len() > 10);
        let _ = std::fs::remove_file(pdf_meta["filePath"].as_str().unwrap());

        // 7. render_drawing_page returns text metadata + native MCP image/png block
        let render_body = json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "render_drawing_page",
                "arguments": { "drawingId": "drw-1", "page": 1, "annotsetName": "Annotset 1" }
            }
        })
        .to_string();
        let (st, resp_render) = raw_http(
            addr,
            "POST",
            &[("X-API-Key", "top-secret"), ("Content-Type", "application/json")],
            &render_body,
        )
        .await;
        assert_eq!(st, 200);
        let render_parsed: serde_json::Value = serde_json::from_str(&resp_render).unwrap();
        assert_eq!(render_parsed["result"]["isError"], false);
        assert_eq!(render_parsed["result"]["content"][1]["type"], "image");
        assert_eq!(render_parsed["result"]["content"][1]["mimeType"], "image/png");
        assert_eq!(render_parsed["result"]["content"][1]["data"], "iVBORw0KGgo=");

        server.shutdown().await;
    }

    #[tokio::test]
    async fn port_conflict_returns_err_instead_of_panicking() {
        let occupied = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let busy_port = occupied.local_addr().unwrap().port();
        let settings = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: busy_port,
            api_key: String::new(),
        };
        let res = start_mcp_http_server(
            &settings,
            Arc::new(RwLock::new(HashMap::new())),
            Arc::new(Mutex::new(HashMap::new())),
            Arc::new(|_, _| Box::pin(async { Ok(()) })),
            noop_renderer(),
        )
        .await;
        assert!(res.is_err());
        drop(occupied);
    }

    #[tokio::test]
    async fn hot_restart_on_same_port_succeeds_with_updated_api_key() {
        let shared = Arc::new(RwLock::new(HashMap::new()));
        let bytes = Arc::new(Mutex::new(HashMap::new()));
        let initial = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: 0,
            api_key: "key-v1".to_string(),
        };
        let mut s1 = start_mcp_http_server(
            &initial,
            shared.clone(),
            bytes.clone(),
            Arc::new(|_, _| Box::pin(async { Ok(()) })),
            noop_renderer(),
        )
        .await
        .unwrap();
        let port = s1.local_addr.port();

        s1.shutdown().await;

        let restarted = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port,
            api_key: "key-v2".to_string(),
        };
        let mut s2 = start_mcp_http_server(
            &restarted,
            shared,
            bytes,
            Arc::new(|_, _| Box::pin(async { Ok(()) })),
            noop_renderer(),
        )
        .await
        .expect("rebind on same port after shutdown must succeed");

        let ping = json!({"jsonrpc": "2.0", "id": 1, "method": "ping"}).to_string();
        let (st_old, _) = raw_http(
            s2.local_addr,
            "POST",
            &[("Authorization", "Bearer key-v1"), ("Content-Type", "application/json")],
            &ping,
        )
        .await;
        assert_eq!(st_old, 401);

        let (st_new, _) = raw_http(
            s2.local_addr,
            "POST",
            &[("Authorization", "Bearer key-v2"), ("Content-Type", "application/json")],
            &ping,
        )
        .await;
        assert_eq!(st_new, 200);

        s2.shutdown().await;
    }

    #[tokio::test]
    async fn cors_preflight_allows_mcp_protocol_version_and_accept_headers() {
        let settings = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: 0,
            api_key: String::new(),
        };
        let mut server = start_mcp_http_server(
            &settings,
            Arc::new(RwLock::new(HashMap::new())),
            Arc::new(Mutex::new(HashMap::new())),
            Arc::new(|_, _| Box::pin(async { Ok(()) })),
            noop_renderer(),
        )
        .await
        .unwrap();
        let mut stream = TcpStream::connect(server.local_addr).await.unwrap();
        stream
            .write_all(
                b"OPTIONS /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: http://localhost:5173\r\nConnection: close\r\n\r\n",
            )
            .await
            .unwrap();
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.unwrap();
        let raw_resp = String::from_utf8_lossy(&buf).to_lowercase();
        assert!(raw_resp.contains("mcp-protocol-version"));
        assert!(raw_resp.contains("accept"));
        server.shutdown().await;
    }

    #[tokio::test]
    async fn multi_window_http_server_routes_by_project_id_and_tracks_window_labels() {
        let mk_proj = |pid: &str, name: &str, did: &str| ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: pid.to_string(),
            name: name.to_string(),
            created_at: "2026-11-30T00:00:00Z".to_string(),
            updated_at: "2026-11-30T00:00:00Z".to_string(),
            parts: vec![],
            drawings: vec![DrawingEntry {
                id: did.to_string(),
                version: "Rev A".to_string(),
                filename: format!("{did}.pdf"),
                archive_path: format!("drawings/{did}.pdf"),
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
            }],
            dimensions: vec![],
            point_groups: vec![],
            measurements: vec![],
            assets: vec![],
            metrology_designs: vec![],
            tolerance_analyses: vec![],
            workspace_state: None,
        };

        let projects = Arc::new(RwLock::new(HashMap::from([
            (
                "main".to_string(),
                McpWindowProjectEntry {
                    window_label: "main".to_string(),
                    project: mk_proj("proj-1", "Project One", "drw-1"),
                    file_path: Some("/tmp/one.qone".to_string()),
                },
            ),
            (
                "project-1".to_string(),
                McpWindowProjectEntry {
                    window_label: "project-1".to_string(),
                    project: mk_proj("proj-2", "Project Two", "drw-2"),
                    file_path: Some("/tmp/two.qone".to_string()),
                },
            ),
        ])));

        let ws1 = Arc::new(WindowProjectState::default());
        *ws1.drawings.lock().unwrap() =
            HashMap::from([("drw-1".to_string(), b"%PDF-1.7\n% one\n%%EOF\n".to_vec())]);
        let ws2 = Arc::new(WindowProjectState::default());
        *ws2.drawings.lock().unwrap() =
            HashMap::from([("drw-2".to_string(), b"%PDF-1.7\n% two\n%%EOF\n".to_vec())]);
        let windows_map: WindowStateMap = Arc::new(Mutex::new(HashMap::from([
            ("main".to_string(), ws1),
            ("project-1".to_string(), ws2),
        ])));

        let created_labels = Arc::new(Mutex::new(Vec::<String>::new()));
        let created_labels_ref = created_labels.clone();
        let rendered_labels = Arc::new(Mutex::new(Vec::<String>::new()));
        let rendered_labels_ref = rendered_labels.clone();

        let settings = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: 0,
            api_key: String::new(),
        };
        let mut server = start_mcp_http_server(
            &settings,
            projects,
            windows_map,
            Arc::new(move |label, _| {
                created_labels_ref.lock().unwrap().push(label);
                Box::pin(async { Ok(()) })
            }),
            Arc::new(move |label, req| {
                rendered_labels_ref.lock().unwrap().push(label);
                Box::pin(async move {
                    Ok(RenderPageResult {
                        png_base64: "iVBORw0KGgo=".to_string(),
                        width: 100,
                        height: 100,
                        rendered_marker_count: req.dimensions.len(),
                        rendered_grid: false,
                    })
                })
            }),
        )
        .await
        .unwrap();

        let list_req = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": { "name": "list_open_projects", "arguments": {} }
        })
        .to_string();
        let (st, body) = raw_http(
            server.local_addr,
            "POST",
            &[("Content-Type", "application/json")],
            &list_req,
        )
        .await;
        assert_eq!(st, 200);
        assert!(body.contains("proj-1"));
        assert!(body.contains("proj-2"));

        let render_req = json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "render_drawing_page",
                "arguments": { "projectId": "proj-2", "drawingId": "drw-2", "page": 1 }
            }
        })
        .to_string();
        let (st2, _) = raw_http(
            server.local_addr,
            "POST",
            &[("Content-Type", "application/json")],
            &render_req,
        )
        .await;
        assert_eq!(st2, 200);
        assert_eq!(*rendered_labels.lock().unwrap(), vec!["project-1".to_string()]);

        let create_req = json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "create_annotset",
                "arguments": {
                    "projectId": "proj-2",
                    "drawingId": "drw-2",
                    "title": "Second Window",
                    "dimensions": [{ "kind": "datum", "name": "A" }]
                }
            }
        })
        .to_string();
        let (st3, _) = raw_http(
            server.local_addr,
            "POST",
            &[("Content-Type", "application/json")],
            &create_req,
        )
        .await;
        assert_eq!(st3, 200);
        assert_eq!(*created_labels.lock().unwrap(), vec!["project-1".to_string()]);

        server.shutdown().await;
    }

    #[tokio::test]
    async fn create_annotset_returns_error_and_does_not_leak_split_brain_when_sync_hook_fails() {
        let project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-rollback".to_string(),
            name: "Rollback Test".to_string(),
            created_at: "2026-12-16T00:00:00Z".to_string(),
            updated_at: "2026-12-16T00:00:00Z".to_string(),
            parts: vec![],
            drawings: vec![
                DrawingEntry {
                    id: "drw-a".to_string(),
                    version: "Rev A".to_string(),
                    filename: "a.pdf".to_string(),
                    archive_path: "drawings/drw-a.pdf".to_string(),
                    page_count: 1,
                    status: crate::project::DrawingStatus::Official,
                    draft_workspace: None,
                    annotsets: vec![Annotset {
                        id: "rev-a1".to_string(),
                        name: "Annotset 1".to_string(),
                        created_at: "2026-12-16T00:00:00Z".to_string(),
                        updated_at: None,
                        created_by: None,
                        updated_by: None,
                        locked: false,
                        locked_at: None,
                        review_results: HashMap::new(),
                        page_grids: vec![],
                        discussions: vec![],
                        saved_views: vec![],
                    }],
                    latest_annotset_id: Some("rev-a1".to_string()),
                    model3d: None,
                    created_by: None,
                    created_at: None,
                    updated_by: None,
                    updated_at: None,
                },
                DrawingEntry {
                    id: "drw-b".to_string(),
                    version: "Rev A".to_string(),
                    filename: "b.pdf".to_string(),
                    archive_path: "drawings/drw-b.pdf".to_string(),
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
                DrawingEntry {
                    id: "drw-c".to_string(),
                    version: "Rev A".to_string(),
                    filename: "c.pdf".to_string(),
                    archive_path: "drawings/drw-c.pdf".to_string(),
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
            dimensions: vec![],
            point_groups: vec![],
            measurements: vec![],
            assets: vec![],
            metrology_designs: vec![],
            tolerance_analyses: vec![],
            workspace_state: None,
        };
        let shared = Arc::new(RwLock::new(HashMap::from([(
            "main".to_string(),
            McpWindowProjectEntry {
                window_label: "main".to_string(),
                project,
                file_path: None,
            },
        )])));
        let shared_for_hook = shared.clone();
        let settings = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: 0,
            api_key: String::new(),
        };
        let mut server = start_mcp_http_server(
            &settings,
            shared.clone(),
            Arc::new(Mutex::new(HashMap::new())),
            Arc::new(move |window_label, payload| {
                let projects_ref = shared_for_hook.clone();
                Box::pin(async move {
                    if payload.drawing_id == "drw-a" {
                        if let Ok(mut guard) = projects_ref.write() {
                            if let Some(entry) = guard.get_mut(&window_label) {
                                for d in &mut entry.project.drawings {
                                    d.annotsets.retain(|r| r.id != payload.annotset.id);
                                }
                                entry
                                    .project
                                    .dimensions
                                    .retain(|d| d.annotset_id.as_deref() != Some(payload.annotset.id.as_str()));
                            }
                        }
                        return Err("Simulated unacknowledged frontend event".to_string());
                    }
                    Ok(())
                })
            }),
            noop_renderer(),
        )
        .await
        .unwrap();

        let call_create = |id: u64, drawing_id: &str, title: &str| {
            let addr = server.local_addr;
            let body = json!({
                "jsonrpc": "2.0",
                "id": id,
                "method": "tools/call",
                "params": {
                    "name": "create_annotset",
                    "arguments": {
                        "drawingId": drawing_id,
                        "title": title,
                        "dimensions": [{ "kind": "datum", "name": title }]
                    }
                }
            })
            .to_string();
            async move {
                raw_http(addr, "POST", &[("Content-Type", "application/json")], &body).await
            }
        };

        let ((st_a, resp_a), (st_b, resp_b), (st_c, resp_c)) = tokio::join!(
            call_create(1, "drw-a", "Fail A"),
            call_create(2, "drw-b", "Pass B"),
            call_create(3, "drw-c", "Pass C"),
        );
        assert_eq!(st_a, 200);
        assert_eq!(st_b, 200);
        assert_eq!(st_c, 200);

        let parsed_a: serde_json::Value = serde_json::from_str(&resp_a).unwrap();
        let parsed_b: serde_json::Value = serde_json::from_str(&resp_b).unwrap();
        let parsed_c: serde_json::Value = serde_json::from_str(&resp_c).unwrap();
        assert_eq!(parsed_a["result"]["isError"], true);
        assert!(parsed_a["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("rolled back"));
        assert_eq!(parsed_b["result"]["isError"], false);
        assert_eq!(parsed_c["result"]["isError"], false);

        // Verify list_annotsets on drw-a does NOT contain the rolled-back annotset
        let list_a = json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "list_annotsets",
                "arguments": { "drawingId": "drw-a" }
            }
        })
        .to_string();
        let (st_list, resp_list) = raw_http(
            server.local_addr,
            "POST",
            &[("Content-Type", "application/json")],
            &list_a,
        )
        .await;
        assert_eq!(st_list, 200);
        assert!(!resp_list.contains("Fail A"));
        assert!(resp_list.contains("rev-a1"));

        server.shutdown().await;
    }
}
