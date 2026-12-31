pub mod compare;
pub mod drafts;
pub mod grid;
pub mod protocol;
pub mod server;
pub mod tools;
pub mod validation;

use crate::geometry::ingest_model3d_for_drawing;
use crate::mcp::drafts::{
    CaptureDraftViewportRequest, CaptureDraftViewportResult, CloneDrawingToDraftRequest,
    DraftUpdatedEventPayload,
};
use crate::mcp::server::{
    format_endpoint_url, start_mcp_http_server_with_hooks, CaptureDraftViewportHook,
    CloneDraftHook, DraftModel3dHook, DraftServerHooks, DraftUpdatedHook, McpServerStatus,
    PageRenderHook, RunningMcpServer,
};
use crate::mcp::tools::{RenderPageRequest, RenderPageResult};
use crate::mcp::validation::McpCreatedAnnotsetPayload;
use crate::project::{DrawingEntry, ProjectData, WindowStateMap};
use crate::settings::{load_app_settings, save_app_settings, McpSettings};
use serde::Deserialize;
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, RwLock};
use tauri::{AppHandle, Emitter};

pub const MCP_ANNOTSET_CREATED_EVENT: &str = "mcp://annotset-created";
pub const MCP_RENDER_PAGE_REQUEST_EVENT: &str = "mcp://render-page-request";
pub const MCP_DRAFT_UPDATED_EVENT: &str = "mcp://draft-updated";
pub const MCP_CAPTURE_DRAFT_VIEWPORT_REQUEST_EVENT: &str = "mcp://capture-draft-viewport-request";
pub const MCP_CLONE_DRAWING_TO_DRAFT_REQUEST_EVENT: &str = "mcp://clone-drawing-to-draft-request";

#[derive(Debug, Clone)]
pub struct McpWindowProjectEntry {
    pub window_label: String,
    pub project: ProjectData,
    pub file_path: Option<String>,
}

struct McpRuntime {
    settings: McpSettings,
    running: Option<RunningMcpServer>,
    last_error: Option<String>,
}

type PendingRenderMap =
    Arc<Mutex<HashMap<String, tokio::sync::oneshot::Sender<Result<RenderPageResult, String>>>>>;
type PendingDraftCaptureMap = Arc<
    Mutex<HashMap<String, tokio::sync::oneshot::Sender<Result<CaptureDraftViewportResult, String>>>>,
>;
type PendingDraftCloneMap =
    Arc<Mutex<HashMap<String, tokio::sync::oneshot::Sender<Result<DrawingEntry, String>>>>>;
type PendingAnnotsetAckMap =
    Arc<Mutex<HashMap<String, tokio::sync::oneshot::Sender<Result<(), String>>>>>;

pub struct McpState {
    projects: Arc<RwLock<HashMap<String, McpWindowProjectEntry>>>,
    windows_map: WindowStateMap,
    pending_created: Arc<Mutex<Vec<(String, String, McpCreatedAnnotsetPayload)>>>,
    pending_annotset_acks: PendingAnnotsetAckMap,
    pending_renders: PendingRenderMap,
    pending_draft_captures: PendingDraftCaptureMap,
    pending_draft_clones: PendingDraftCloneMap,
    runtime: Mutex<McpRuntime>,
    reconfigure_lock: tokio::sync::Mutex<()>,
}

impl Default for McpState {
    fn default() -> Self {
        Self::new(Arc::new(Mutex::new(HashMap::new())))
    }
}

impl McpState {
    pub fn new(windows_map: WindowStateMap) -> Self {
        Self {
            projects: Arc::new(RwLock::new(HashMap::new())),
            windows_map,
            pending_created: Arc::new(Mutex::new(Vec::new())),
            pending_annotset_acks: Arc::new(Mutex::new(HashMap::new())),
            pending_renders: Arc::new(Mutex::new(HashMap::new())),
            pending_draft_captures: Arc::new(Mutex::new(HashMap::new())),
            pending_draft_clones: Arc::new(Mutex::new(HashMap::new())),
            runtime: Mutex::new(McpRuntime {
                settings: McpSettings::default(),
                running: None,
                last_error: None,
            }),
            reconfigure_lock: tokio::sync::Mutex::new(()),
        }
    }

    pub fn record_pending_created_annotset(
        &self,
        window_label: &str,
        project_id: &str,
        payload: McpCreatedAnnotsetPayload,
    ) {
        let mut pending = match self.pending_created.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        pending.push((window_label.to_string(), project_id.to_string(), payload));
    }

    fn resolve_annotset_acks(
        pending_acks: &PendingAnnotsetAckMap,
        resolutions: Vec<(String, Result<(), String>)>,
    ) {
        if resolutions.is_empty() {
            return;
        }
        let senders: Vec<(tokio::sync::oneshot::Sender<Result<(), String>>, Result<(), String>)> = {
            let mut guard = match pending_acks.lock() {
                Ok(g) => g,
                Err(poisoned) => poisoned.into_inner(),
            };
            resolutions
                .into_iter()
                .filter_map(|(id, res)| guard.remove(&id).map(|tx| (tx, res)))
                .collect()
        };
        for (tx, res) in senders {
            let _ = tx.send(res);
        }
    }

    fn ensure_payload_in_project(project: &mut ProjectData, payload: &McpCreatedAnnotsetPayload) -> bool {
        let Some(drawing) = project
            .drawings
            .iter_mut()
            .find(|d| d.id == payload.drawing_id)
        else {
            return false;
        };
        if !drawing
            .annotsets
            .iter()
            .any(|r| r.id == payload.annotset.id)
        {
            drawing.annotsets.push(payload.annotset.clone());
        }
        let existing_dim_ids: HashSet<String> =
            project.dimensions.iter().map(|d| d.id.clone()).collect();
        for dim in &payload.dimensions {
            if !existing_dim_ids.contains(&dim.id) {
                project.dimensions.push(dim.clone());
            }
        }
        let existing_grp_ids: HashSet<String> =
            project.point_groups.iter().map(|g| g.id.clone()).collect();
        for grp in &payload.point_groups {
            if !existing_grp_ids.contains(&grp.id) {
                project.point_groups.push(grp.clone());
            }
        }
        true
    }

    fn rollback_pending_annotset_with_refs(
        projects_ref: &Arc<RwLock<HashMap<String, McpWindowProjectEntry>>>,
        pending_ref: &Arc<Mutex<Vec<(String, String, McpCreatedAnnotsetPayload)>>>,
        window_label: &str,
        annotset_id: &str,
    ) {
        if let Ok(mut pending) = pending_ref.lock() {
            pending.retain(|(w, _, p)| !(w == window_label && p.annotset.id == annotset_id));
        }
        if let Ok(mut guard) = projects_ref.write() {
            if let Some(entry) = guard.get_mut(window_label) {
                for drawing in &mut entry.project.drawings {
                    drawing.annotsets.retain(|r| r.id != annotset_id);
                }
                entry
                    .project
                    .dimensions
                    .retain(|d| d.annotset_id.as_deref() != Some(annotset_id));
                entry
                    .project
                    .point_groups
                    .retain(|g| g.annotset_id.as_deref() != Some(annotset_id));
            }
        }
    }

    pub fn get_pending_created_for_window(
        &self,
        window_label: &str,
    ) -> Vec<McpCreatedAnnotsetPayload> {
        let guard = match self.pending_created.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        guard
            .iter()
            .filter(|(w, _, _)| w == window_label)
            .map(|(_, _, payload)| payload.clone())
            .collect()
    }

    pub fn ack_created_annotsets(
        &self,
        window_label: &str,
        acked_ids: &[String],
        rejected: &[(String, String)],
    ) {
        let mut resolutions: Vec<(String, Result<(), String>)> = Vec::new();
        if !acked_ids.is_empty() {
            let ack_set: HashSet<&str> = acked_ids.iter().map(String::as_str).collect();
            if let Ok(mut pending) = self.pending_created.lock() {
                pending.retain(|(w, _, p)| !(w == window_label && ack_set.contains(p.annotset.id.as_str())));
            }
            for id in acked_ids {
                resolutions.push((id.clone(), Ok(())));
            }
        }
        for (id, reason) in rejected {
            Self::rollback_pending_annotset_with_refs(
                &self.projects,
                &self.pending_created,
                window_label,
                id,
            );
            resolutions.push((id.clone(), Err(reason.clone())));
        }
        Self::resolve_annotset_acks(&self.pending_annotset_acks, resolutions);
    }

    pub fn remove_window(&self, window_label: &str) {
        let mut removed_ids = Vec::new();
        if let Ok(mut pending) = self.pending_created.lock() {
            pending.retain(|(w, _, p)| {
                if w == window_label {
                    removed_ids.push(p.annotset.id.clone());
                    false
                } else {
                    true
                }
            });
        }
        if let Ok(mut guard) = self.projects.write() {
            guard.remove(window_label);
        }
        let resolutions = removed_ids
            .into_iter()
            .map(|id| {
                (
                    id,
                    Err("Target Q-One window was closed before the annotset could be applied."
                        .to_string()),
                )
            })
            .collect();
        Self::resolve_annotset_acks(&self.pending_annotset_acks, resolutions);
    }

    pub fn window_has_project(&self, window_label: &str) -> bool {
        self.projects
            .read()
            .ok()
            .is_some_and(|guard| guard.contains_key(window_label))
    }

    pub fn sync_project_snapshot(
        &self,
        window_label: &str,
        mut project: Option<ProjectData>,
        file_path: Option<String>,
    ) -> Result<Vec<McpCreatedAnnotsetPayload>, String> {
        let mut ack_resolutions: Vec<(String, Result<(), String>)> = Vec::new();
        let mut missing_for_frontend: Vec<McpCreatedAnnotsetPayload> = Vec::new();

        {
            let mut pending = match self.pending_created.lock() {
                Ok(g) => g,
                Err(poisoned) => poisoned.into_inner(),
            };

            let mut other_windows_pending = Vec::new();
            let mut this_window_pending = Vec::new();
            for item in pending.drain(..) {
                if item.0 == window_label {
                    this_window_pending.push(item);
                } else {
                    other_windows_pending.push(item);
                }
            }

            if let Some(ref mut incoming) = project {
                let incoming_id = incoming.project_id.clone();
                let mut matching_project_pending = Vec::new();
                for (wlabel, pid, payload) in this_window_pending.drain(..) {
                    if pid == incoming_id {
                        matching_project_pending.push((wlabel, pid, payload));
                    } else {
                        ack_resolutions.push((
                            payload.annotset.id,
                            Err(
                                "Target Q-One window switched projects before the annotset could be applied."
                                    .to_string(),
                            ),
                        ));
                    }
                }

                let mut still_pending = Vec::new();
                for (wlabel, pid, payload) in matching_project_pending.drain(..) {
                    let already_present = incoming
                        .drawings
                        .iter()
                        .find(|d| d.id == payload.drawing_id)
                        .is_some_and(|d| {
                            d.annotsets
                                .iter()
                                .any(|r| r.id == payload.annotset.id)
                        });
                    if already_present {
                        ack_resolutions.push((payload.annotset.id, Ok(())));
                        continue;
                    }
                    if Self::ensure_payload_in_project(incoming, &payload) {
                        missing_for_frontend.push(payload.clone());
                        still_pending.push((wlabel, pid, payload));
                    } else {
                        ack_resolutions.push((
                            payload.annotset.id,
                            Err("Target drawing no longer exists in the open project.".to_string()),
                        ));
                    }
                }
                other_windows_pending.extend(still_pending);
            } else {
                for (_, _, payload) in this_window_pending.drain(..) {
                    ack_resolutions.push((
                        payload.annotset.id,
                        Err("Project was closed before the annotset could be applied.".to_string()),
                    ));
                }
            }
            *pending = other_windows_pending;
        }

        {
            let mut guard = self
                .projects
                .write()
                .map_err(|_| "MCP project state lock poisoned.".to_string())?;
            match project {
                Some(proj) => {
                    guard.insert(
                        window_label.to_string(),
                        McpWindowProjectEntry {
                            window_label: window_label.to_string(),
                            project: proj,
                            file_path,
                        },
                    );
                }
                None => {
                    guard.remove(window_label);
                }
            }
        }

        Self::resolve_annotset_acks(&self.pending_annotset_acks, ack_resolutions);
        Ok(missing_for_frontend)
    }

    pub fn status(&self) -> McpServerStatus {
        let guard = match self.runtime.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        let port = guard
            .running
            .as_ref()
            .map(|r| r.local_addr.port())
            .unwrap_or(guard.settings.port);
        McpServerStatus {
            running: guard.running.is_some(),
            enabled: guard.settings.enabled,
            host: guard.settings.host.clone(),
            port,
            url: format_endpoint_url(&guard.settings.host, port),
            auth_enabled: !guard.settings.api_key.is_empty(),
            last_error: guard.last_error.clone(),
        }
    }

    pub async fn reconfigure(&self, app: AppHandle, settings: McpSettings) -> McpServerStatus {
        let _reconfig_guard = self.reconfigure_lock.lock().await;
        let normalized = McpSettings {
            enabled: settings.enabled,
            host: {
                let h = settings.host.trim();
                if h.is_empty() {
                    "127.0.0.1".to_string()
                } else {
                    h.to_string()
                }
            },
            port: if settings.port == 0 { 47891 } else { settings.port },
            api_key: settings.api_key,
        };

        // Take running server out of the mutex and await graceful shutdown before rebinding
        let existing_server = {
            let mut guard = match self.runtime.lock() {
                Ok(g) => g,
                Err(poisoned) => poisoned.into_inner(),
            };
            guard.settings = normalized.clone();
            guard.last_error = None;
            guard.running.take()
        };
        if let Some(mut existing) = existing_server {
            existing.shutdown().await;
        }

        if normalized.enabled {
            let app_clone = app.clone();
            let projects_ref = self.projects.clone();
            let pending_ref = self.pending_created.clone();
            let pending_acks_ref = self.pending_annotset_acks.clone();
            let hook: crate::mcp::server::AnnotsetCreatedHook =
                Arc::new(move |window_label: String, payload: McpCreatedAnnotsetPayload| {
                    let app_for_req = app_clone.clone();
                    let projects_for_req = projects_ref.clone();
                    let pending_for_req = pending_ref.clone();
                    let acks_for_req = pending_acks_ref.clone();
                    Box::pin(async move {
                        let annotset_id = payload.annotset.id.clone();
                        let drawing_id = payload.drawing_id.clone();
                        let current_project_id = projects_for_req
                            .read()
                            .ok()
                            .and_then(|g| g.get(&window_label).map(|e| e.project.project_id.clone()));
                        let Some(pid) = current_project_id else {
                            Self::rollback_pending_annotset_with_refs(
                                &projects_for_req,
                                &pending_for_req,
                                &window_label,
                                &annotset_id,
                            );
                            return Err(format!(
                                "No open project found in Q-One window '{window_label}'."
                            ));
                        };

                        if let Ok(mut pending) = pending_for_req.lock() {
                            pending.push((window_label.clone(), pid, payload.clone()));
                        }
                        if let Ok(mut guard) = projects_for_req.write() {
                            if let Some(entry) = guard.get_mut(&window_label) {
                                Self::ensure_payload_in_project(&mut entry.project, &payload);
                            }
                        }

                        let (tx, mut rx) = tokio::sync::oneshot::channel();
                        {
                            let mut guard = acks_for_req
                                .lock()
                                .map_err(|_| "Annotset ACK queue lock poisoned.".to_string())?;
                            guard.insert(annotset_id.clone(), tx);
                        }

                        let signal_payload = json!({
                            "annotsetId": annotset_id,
                            "drawingId": drawing_id
                        });

                        if let Err(e) = app_for_req.emit_to(
                            &window_label,
                            MCP_ANNOTSET_CREATED_EVENT,
                            signal_payload.clone(),
                        ) {
                            if let Ok(mut guard) = acks_for_req.lock() {
                                guard.remove(&annotset_id);
                            }
                            Self::rollback_pending_annotset_with_refs(
                                &projects_for_req,
                                &pending_for_req,
                                &window_label,
                                &annotset_id,
                            );
                            return Err(format!(
                                "Failed to notify Q-One window '{window_label}': {e}"
                            ));
                        }

                        let wait_stages = [2u64, 4u64, 9u64];
                        for (idx, secs) in wait_stages.iter().enumerate() {
                            match tokio::time::timeout(
                                std::time::Duration::from_secs(*secs),
                                &mut rx,
                            )
                            .await
                            {
                                Ok(Ok(Ok(()))) => return Ok(()),
                                Ok(Ok(Err(reason))) => {
                                    Self::rollback_pending_annotset_with_refs(
                                        &projects_for_req,
                                        &pending_for_req,
                                        &window_label,
                                        &annotset_id,
                                    );
                                    return Err(reason);
                                }
                                Ok(Err(_)) => {
                                    Self::rollback_pending_annotset_with_refs(
                                        &projects_for_req,
                                        &pending_for_req,
                                        &window_label,
                                        &annotset_id,
                                    );
                                    return Err(
                                        "Annotset synchronization was cancelled before desktop confirmation."
                                            .to_string(),
                                    );
                                }
                                Err(_) => {
                                    if idx + 1 < wait_stages.len() {
                                        let _ = app_for_req.emit_to(
                                            &window_label,
                                            MCP_ANNOTSET_CREATED_EVENT,
                                            signal_payload.clone(),
                                        );
                                    }
                                }
                            }
                        }

                        if let Ok(mut guard) = acks_for_req.lock() {
                            guard.remove(&annotset_id);
                        }
                        Self::rollback_pending_annotset_with_refs(
                            &projects_for_req,
                            &pending_for_req,
                            &window_label,
                            &annotset_id,
                        );
                        Err("Timed out waiting for Q-One desktop UI to apply the created annotset (15s). Ensure the Q-One window is responsive and try again.".to_string())
                    })
                });

            let render_app = app.clone();
            let pending_renders_ref = self.pending_renders.clone();
            let render_hook: PageRenderHook =
                Arc::new(move |window_label: String, req: RenderPageRequest| {
                    let app_for_req = render_app.clone();
                    let pending_map = pending_renders_ref.clone();
                    Box::pin(async move {
                        let req_id = req.request_id.clone();
                        let (tx, rx) = tokio::sync::oneshot::channel();
                        {
                            let mut guard = pending_map
                                .lock()
                                .map_err(|_| "Render queue lock poisoned".to_string())?;
                            guard.insert(req_id.clone(), tx);
                        }
                        if let Err(e) =
                            app_for_req.emit_to(&window_label, MCP_RENDER_PAGE_REQUEST_EVENT, req)
                        {
                            if let Ok(mut guard) = pending_map.lock() {
                                guard.remove(&req_id);
                            }
                            return Err(format!("Failed to dispatch page render request: {e}"));
                        }
                        match tokio::time::timeout(std::time::Duration::from_secs(30), rx).await {
                            Ok(Ok(result)) => result,
                            Ok(Err(_)) => Err("Page render request was cancelled.".to_string()),
                            Err(_) => {
                                if let Ok(mut guard) = pending_map.lock() {
                                    guard.remove(&req_id);
                                }
                                Err("Timed out waiting for Q-One UI to render drawing page (30s). Ensure Q-One window is open.".to_string())
                            }
                        }
                    })
                });

            let cap_app = app.clone();
            let pending_captures_ref = self.pending_draft_captures.clone();
            let capture_hook: CaptureDraftViewportHook =
                Arc::new(move |window_label: String, req: CaptureDraftViewportRequest| {
                    let app_for_req = cap_app.clone();
                    let pending_map = pending_captures_ref.clone();
                    Box::pin(async move {
                        let req_id = req.request_id.clone();
                        let (tx, rx) = tokio::sync::oneshot::channel();
                        {
                            let mut guard = pending_map
                                .lock()
                                .map_err(|_| "Draft capture queue lock poisoned".to_string())?;
                            guard.insert(req_id.clone(), tx);
                        }
                        if let Err(e) = app_for_req.emit_to(
                            &window_label,
                            MCP_CAPTURE_DRAFT_VIEWPORT_REQUEST_EVENT,
                            req,
                        ) {
                            if let Ok(mut guard) = pending_map.lock() {
                                guard.remove(&req_id);
                            }
                            return Err(format!("Failed to dispatch draft viewport capture: {e}"));
                        }
                        match tokio::time::timeout(std::time::Duration::from_secs(30), rx).await {
                            Ok(Ok(result)) => result,
                            Ok(Err(_)) => Err("Draft viewport capture was cancelled.".to_string()),
                            Err(_) => {
                                if let Ok(mut guard) = pending_map.lock() {
                                    guard.remove(&req_id);
                                }
                                Err("Timed out waiting for Q-One UI to capture draft viewport (30s). Ensure Q-One window is open.".to_string())
                            }
                        }
                    })
                });

            let model3d_app = app.clone();
            let windows_map_for_model3d = self.windows_map.clone();
            let model3d_hook: DraftModel3dHook =
                Arc::new(move |window_label: String, drawing_id: String, file_path: String| {
                    let app_for_req = model3d_app.clone();
                    let wmap = windows_map_for_model3d.clone();
                    Box::pin(async move {
                        let win_state = {
                            let mut guard = wmap
                                .lock()
                                .map_err(|_| "Window state lock poisoned.".to_string())?;
                            guard
                                .entry(window_label)
                                .or_insert_with(|| {
                                    Arc::new(crate::project::WindowProjectState::default())
                                })
                                .clone()
                        };
                        ingest_model3d_for_drawing(
                            &app_for_req,
                            &win_state,
                            &drawing_id,
                            &file_path,
                            None,
                        )
                        .await
                    })
                });

            let updated_app = app.clone();
            let draft_updated_hook: DraftUpdatedHook =
                Arc::new(move |window_label: String, payload: DraftUpdatedEventPayload| {
                    let _ = updated_app.emit_to(&window_label, MCP_DRAFT_UPDATED_EVENT, payload);
                });

            let clone_app = app.clone();
            let pending_clones_ref = self.pending_draft_clones.clone();
            let clone_hook: CloneDraftHook =
                Arc::new(move |window_label: String, req: CloneDrawingToDraftRequest| {
                    let app_for_req = clone_app.clone();
                    let pending_map = pending_clones_ref.clone();
                    Box::pin(async move {
                        let req_id = req.request_id.clone();
                        let (tx, rx) = tokio::sync::oneshot::channel();
                        {
                            let mut guard = pending_map
                                .lock()
                                .map_err(|_| "Draft clone queue lock poisoned".to_string())?;
                            guard.insert(req_id.clone(), tx);
                        }
                        if let Err(e) = app_for_req.emit_to(
                            &window_label,
                            MCP_CLONE_DRAWING_TO_DRAFT_REQUEST_EVENT,
                            req,
                        ) {
                            if let Ok(mut guard) = pending_map.lock() {
                                guard.remove(&req_id);
                            }
                            return Err(format!("Failed to dispatch draft clone request: {e}"));
                        }
                        match tokio::time::timeout(std::time::Duration::from_secs(60), rx).await {
                            Ok(Ok(result)) => result,
                            Ok(Err(_)) => Err("Draft clone request was cancelled.".to_string()),
                            Err(_) => {
                                if let Ok(mut guard) = pending_map.lock() {
                                    guard.remove(&req_id);
                                }
                                Err("Timed out waiting for Q-One UI to clone draft (60s). Ensure Q-One window is open.".to_string())
                            }
                        }
                    })
                });

            let draft_hooks = DraftServerHooks {
                on_capture_draft_viewport: Some(capture_hook),
                on_ingest_draft_model3d: Some(model3d_hook),
                on_draft_updated: Some(draft_updated_hook),
                on_clone_drawing_to_draft: Some(clone_hook),
                geometry_cache_root: crate::geometry::app_geometry_cache_root(&app).ok(),
            };

            match start_mcp_http_server_with_hooks(
                &normalized,
                self.projects.clone(),
                self.windows_map.clone(),
                hook,
                render_hook,
                draft_hooks,
            )
            .await
            {
                Ok(running) => {
                    let mut guard = match self.runtime.lock() {
                        Ok(g) => g,
                        Err(poisoned) => poisoned.into_inner(),
                    };
                    guard.running = Some(running);
                    guard.last_error = None;
                }
                Err(err) => {
                    let mut guard = match self.runtime.lock() {
                        Ok(g) => g,
                        Err(poisoned) => poisoned.into_inner(),
                    };
                    guard.running = None;
                    guard.last_error = Some(err);
                }
            }
        }

        self.status()
    }
}

#[tauri::command]
pub fn sync_mcp_project_state(
    window: tauri::WebviewWindow,
    project: Option<ProjectData>,
    file_path: Option<String>,
    state: tauri::State<'_, McpState>,
) -> Result<Vec<McpCreatedAnnotsetPayload>, String> {
    state.sync_project_snapshot(window.label(), project, file_path)
}

#[tauri::command]
pub fn get_pending_mcp_annotsets(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, McpState>,
) -> Result<Vec<McpCreatedAnnotsetPayload>, String> {
    Ok(state.get_pending_created_for_window(window.label()))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RejectedMcpAnnotset {
    pub annotset_id: String,
    pub reason: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AckMcpAnnotsetsPayload {
    #[serde(default)]
    pub acked_ids: Vec<String>,
    #[serde(default)]
    pub rejected: Vec<RejectedMcpAnnotset>,
}

#[tauri::command]
pub fn ack_mcp_annotset_created(
    window: tauri::WebviewWindow,
    payload: AckMcpAnnotsetsPayload,
    state: tauri::State<'_, McpState>,
) -> Result<(), String> {
    let rejected: Vec<(String, String)> = payload
        .rejected
        .into_iter()
        .map(|r| (r.annotset_id, r.reason))
        .collect();
    state.ack_created_annotsets(window.label(), &payload.acked_ids, &rejected);
    Ok(())
}

#[tauri::command]
pub fn get_mcp_status(state: tauri::State<'_, McpState>) -> McpServerStatus {
    state.status()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompleteRenderRequestPayload {
    pub request_id: String,
    pub png_base64: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub rendered_marker_count: Option<usize>,
    #[serde(default)]
    pub rendered_grid: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub fn complete_mcp_render_request(
    payload: CompleteRenderRequestPayload,
    state: tauri::State<'_, McpState>,
) -> Result<(), String> {
    let tx = {
        let mut guard = state
            .pending_renders
            .lock()
            .map_err(|_| "Render queue lock poisoned.".to_string())?;
        guard.remove(&payload.request_id)
    };
    if let Some(sender) = tx {
        let res = if let Some(err) = payload.error {
            Err(err)
        } else if let Some(png_base64) = payload.png_base64 {
            Ok(RenderPageResult {
                png_base64,
                width: payload.width.unwrap_or(0),
                height: payload.height.unwrap_or(0),
                rendered_marker_count: payload.rendered_marker_count.unwrap_or(0),
                rendered_grid: payload.rendered_grid,
            })
        } else {
            Err("Frontend render completed without PNG data.".to_string())
        };
        let _ = sender.send(res);
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AckCaptureDraftViewportPayload {
    pub request_id: String,
    pub png_base64: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub mode: Option<String>,
    pub error: Option<String>,
}

#[tauri::command]
pub fn ack_capture_draft_viewport(
    payload: AckCaptureDraftViewportPayload,
    state: tauri::State<'_, McpState>,
) -> Result<(), String> {
    let tx = {
        let mut guard = state
            .pending_draft_captures
            .lock()
            .map_err(|_| "Draft capture queue lock poisoned.".to_string())?;
        guard.remove(&payload.request_id)
    };
    if let Some(sender) = tx {
        let res = if let Some(err) = payload.error {
            Err(err)
        } else if let Some(png_base64) = payload.png_base64 {
            Ok(CaptureDraftViewportResult {
                png_base64,
                width: payload.width.unwrap_or(0),
                height: payload.height.unwrap_or(0),
                mode: payload.mode.unwrap_or_else(|| "3d".to_string()),
            })
        } else {
            Err("Frontend viewport capture completed without PNG data.".to_string())
        };
        let _ = sender.send(res);
    }
    Ok(())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AckCloneDrawingToDraftPayload {
    pub request_id: String,
    pub drawing: Option<DrawingEntry>,
    pub error: Option<String>,
}

#[tauri::command]
pub fn ack_clone_drawing_to_draft(
    payload: AckCloneDrawingToDraftPayload,
    state: tauri::State<'_, McpState>,
) -> Result<(), String> {
    let tx = {
        let mut guard = state
            .pending_draft_clones
            .lock()
            .map_err(|_| "Draft clone queue lock poisoned.".to_string())?;
        guard.remove(&payload.request_id)
    };
    if let Some(sender) = tx {
        let res = if let Some(err) = payload.error {
            Err(err)
        } else if let Some(drawing) = payload.drawing {
            Ok(drawing)
        } else {
            Err("Frontend draft clone completed without DrawingEntry payload.".to_string())
        };
        let _ = sender.send(res);
    }
    Ok(())
}

#[tauri::command]
pub async fn apply_mcp_settings(
    settings: McpSettings,
    app: AppHandle,
    state: tauri::State<'_, McpState>,
) -> Result<McpServerStatus, String> {
    let mut app_settings = load_app_settings().unwrap_or_default();
    app_settings.mcp = settings.clone();
    save_app_settings(app_settings)?;
    Ok(state.reconfigure(app, settings).await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::tools::execute_tool_multi;
    use crate::project::{Annotset, DrawingEntry, CURRENT_SCHEMA_VERSION};
    use serde_json::json;
    use std::collections::HashMap;

    #[test]
    fn sync_project_snapshot_preserves_unacknowledged_mcp_created_annotset_per_window() {
        let base_project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-sync".to_string(),
            name: "Sync Test".to_string(),
            created_at: "2026-11-30T00:00:00Z".to_string(),
            updated_at: "2026-11-30T00:00:00Z".to_string(),
            parts: vec![],
            drawings: vec![DrawingEntry {
                id: "drw-1".to_string(),
                version: "Rev A".to_string(),
                filename: "sync.pdf".to_string(),
                archive_path: "drawings/drw-1.pdf".to_string(),
                page_count: 1,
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

        let mut second_project = base_project.clone();
        second_project.project_id = "proj-other".to_string();
        second_project.name = "Other Window".to_string();

        let state = McpState::default();
        state
            .sync_project_snapshot(
                "main",
                Some(base_project.clone()),
                Some("/tmp/sync.qone".to_string()),
            )
            .unwrap();
        state
            .sync_project_snapshot(
                "project-1",
                Some(second_project),
                Some("/tmp/other.qone".to_string()),
            )
            .unwrap();

        // Simulate create_annotset in Rust targeting "main"
        let (target_label, created) = {
            let mut guard = state.projects.write().unwrap();
            let (_out, created_opt) = execute_tool_multi(
                &mut guard,
                "create_annotset",
                json!({
                    "projectId": "proj-sync",
                    "drawingId": "drw-1",
                    "title": "Race Pass",
                    "dimensions": [{ "kind": "datum", "name": "A" }]
                }),
            );
            created_opt.unwrap()
        };
        assert_eq!(target_label, "main");
        state.record_pending_created_annotset("main", &base_project.project_id, created.clone());

        // Now a stale frontend snapshot arrives for "main" BEFORE frontend merged mcp://annotset-created
        let missing = state
            .sync_project_snapshot(
                "main",
                Some(base_project),
                Some("/tmp/sync.qone".to_string()),
            )
            .unwrap();
        assert_eq!(missing.len(), 1);
        assert_eq!(missing[0].annotset.id, created.annotset.id);
        {
            let guard = state.projects.read().unwrap();
            let proj = &guard.get("main").unwrap().project;
            assert_eq!(proj.drawings[0].annotsets.len(), 2);
            assert!(proj
                .drawings[0]
                .annotsets
                .iter()
                .any(|r| r.id == created.annotset.id));
            assert_eq!(proj.dimensions.len(), 1);
            // Second window remains completely isolated
            assert_eq!(guard.get("project-1").unwrap().project.drawings[0].annotsets.len(), 1);
        }

        // Closing "main" removes only "main"
        state.remove_window("main");
        assert!(!state.window_has_project("main"));
        assert!(state.window_has_project("project-1"));
    }

    #[tokio::test]
    async fn ack_created_annotsets_resolves_acked_and_rolls_back_rejected() {
        let base_project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-ack".to_string(),
            name: "Ack Test".to_string(),
            created_at: "2026-12-16T00:00:00Z".to_string(),
            updated_at: "2026-12-16T00:00:00Z".to_string(),
            parts: vec![],
            drawings: vec![DrawingEntry {
                id: "drw-1".to_string(),
                version: "Rev A".to_string(),
                filename: "ack.pdf".to_string(),
                archive_path: "drawings/drw-1.pdf".to_string(),
                page_count: 1,
                status: crate::project::DrawingStatus::Official,
                draft_workspace: None,
                model3d: None,
                annotsets: vec![Annotset {
                    id: "rev-1".to_string(),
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
                latest_annotset_id: Some("rev-1".to_string()),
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

        let state = McpState::default();
        state
            .sync_project_snapshot("main", Some(base_project.clone()), None)
            .unwrap();

        let create_one = |title: &str| {
            let mut guard = state.projects.write().unwrap();
            let (_out, created_opt) = execute_tool_multi(
                &mut guard,
                "create_annotset",
                json!({
                    "projectId": "proj-ack",
                    "drawingId": "drw-1",
                    "title": title,
                    "dimensions": [{ "kind": "datum", "name": title }]
                }),
            );
            created_opt.unwrap().1
        };

        let c_ok = create_one("OK Set");
        let c_rej = create_one("Reject Set");
        state.record_pending_created_annotset("main", &base_project.project_id, c_ok.clone());
        state.record_pending_created_annotset("main", &base_project.project_id, c_rej.clone());

        let (tx_ok, rx_ok) = tokio::sync::oneshot::channel();
        let (tx_rej, rx_rej) = tokio::sync::oneshot::channel();
        {
            let mut acks = state.pending_annotset_acks.lock().unwrap();
            acks.insert(c_ok.annotset.id.clone(), tx_ok);
            acks.insert(c_rej.annotset.id.clone(), tx_rej);
        }

        assert_eq!(state.get_pending_created_for_window("main").len(), 2);
        state.ack_created_annotsets(
            "main",
            &[c_ok.annotset.id.clone()],
            &[(c_rej.annotset.id.clone(), "Rejected by test".to_string())],
        );

        assert!(rx_ok.await.unwrap().is_ok());
        assert_eq!(rx_rej.await.unwrap().unwrap_err(), "Rejected by test");
        assert!(state.get_pending_created_for_window("main").is_empty());

        let guard = state.projects.read().unwrap();
        let proj = &guard.get("main").unwrap().project;
        assert!(proj.drawings[0]
            .annotsets
            .iter()
            .any(|r| r.id == c_ok.annotset.id));
        assert!(!proj.drawings[0]
            .annotsets
            .iter()
            .any(|r| r.id == c_rej.annotset.id));
        assert_eq!(proj.dimensions.len(), 1);
    }
}
