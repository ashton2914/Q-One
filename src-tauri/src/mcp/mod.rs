pub mod compare;
pub mod grid;
pub mod protocol;
pub mod server;
pub mod tools;
pub mod validation;

use crate::mcp::server::{
    format_endpoint_url, start_mcp_http_server, McpServerStatus, PageRenderHook, RunningMcpServer,
};
use crate::mcp::tools::{RenderPageRequest, RenderPageResult};
use crate::mcp::validation::McpCreatedAnnotsetPayload;
use crate::project::{ProjectData, WindowStateMap};
use crate::settings::{load_app_settings, save_app_settings, McpSettings};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, RwLock};
use tauri::{AppHandle, Emitter};

pub const MCP_ANNOTSET_CREATED_EVENT: &str = "mcp://annotset-created";
pub const MCP_RENDER_PAGE_REQUEST_EVENT: &str = "mcp://render-page-request";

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

pub struct McpState {
    projects: Arc<RwLock<HashMap<String, McpWindowProjectEntry>>>,
    windows_map: WindowStateMap,
    pending_created: Arc<Mutex<Vec<(String, String, McpCreatedAnnotsetPayload)>>>,
    pending_renders: PendingRenderMap,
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
            pending_renders: Arc::new(Mutex::new(HashMap::new())),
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

    pub fn remove_window(&self, window_label: &str) {
        if let Ok(mut pending) = self.pending_created.lock() {
            pending.retain(|(w, _, _)| w != window_label);
        }
        if let Ok(mut guard) = self.projects.write() {
            guard.remove(window_label);
        }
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
    ) -> Result<(), String> {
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
            this_window_pending.retain(|(_, pid, _)| pid == &incoming_id);

            let mut still_pending = Vec::new();
            for (wlabel, pid, payload) in this_window_pending.drain(..) {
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
                    continue;
                }
                if let Some(drawing) = incoming
                    .drawings
                    .iter_mut()
                    .find(|d| d.id == payload.drawing_id)
                {
                    drawing.annotsets.push(payload.annotset.clone());
                    let existing_dim_ids: HashSet<String> =
                        incoming.dimensions.iter().map(|d| d.id.clone()).collect();
                    for dim in &payload.dimensions {
                        if !existing_dim_ids.contains(&dim.id) {
                            incoming.dimensions.push(dim.clone());
                        }
                    }
                    let existing_grp_ids: HashSet<String> =
                        incoming.point_groups.iter().map(|g| g.id.clone()).collect();
                    for grp in &payload.point_groups {
                        if !existing_grp_ids.contains(&grp.id) {
                            incoming.point_groups.push(grp.clone());
                        }
                    }
                    still_pending.push((wlabel, pid, payload));
                }
            }
            other_windows_pending.extend(still_pending);
        }
        *pending = other_windows_pending;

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
        Ok(())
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
            let hook = Arc::new(move |window_label: String, payload: McpCreatedAnnotsetPayload| {
                let current_project_id = projects_ref
                    .read()
                    .ok()
                    .and_then(|g| g.get(&window_label).map(|e| e.project.project_id.clone()));
                if let Some(pid) = current_project_id {
                    if let Ok(mut pending) = pending_ref.lock() {
                        pending.push((window_label.clone(), pid, payload.clone()));
                    }
                }
                let _ = app_clone.emit_to(&window_label, MCP_ANNOTSET_CREATED_EVENT, payload);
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

            match start_mcp_http_server(
                &normalized,
                self.projects.clone(),
                self.windows_map.clone(),
                hook,
                render_hook,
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
) -> Result<(), String> {
    state.sync_project_snapshot(window.label(), project, file_path)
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
        state
            .sync_project_snapshot(
                "main",
                Some(base_project),
                Some("/tmp/sync.qone".to_string()),
            )
            .unwrap();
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
}
