pub mod protocol;
pub mod server;
pub mod tools;
pub mod validation;

use crate::mcp::server::{
    format_endpoint_url, start_mcp_http_server, McpServerStatus, RunningMcpServer,
};
use crate::mcp::validation::McpCreatedReviewPayload;
use crate::project::ProjectData;
use crate::settings::{load_app_settings, save_app_settings, McpSettings};
use std::collections::HashSet;
use std::sync::{Arc, Mutex, RwLock};
use tauri::{AppHandle, Emitter};

pub const MCP_REVIEW_CREATED_EVENT: &str = "mcp://review-created";

struct McpRuntime {
    settings: McpSettings,
    running: Option<RunningMcpServer>,
    last_error: Option<String>,
}

pub struct McpState {
    project: Arc<RwLock<Option<ProjectData>>>,
    pending_created: Arc<Mutex<Vec<(String, McpCreatedReviewPayload)>>>,
    runtime: Mutex<McpRuntime>,
    reconfigure_lock: tokio::sync::Mutex<()>,
}

impl Default for McpState {
    fn default() -> Self {
        Self {
            project: Arc::new(RwLock::new(None)),
            pending_created: Arc::new(Mutex::new(Vec::new())),
            runtime: Mutex::new(McpRuntime {
                settings: McpSettings::default(),
                running: None,
                last_error: None,
            }),
            reconfigure_lock: tokio::sync::Mutex::new(()),
        }
    }
}

impl McpState {
    pub fn record_pending_created_review(
        &self,
        project_id: &str,
        payload: McpCreatedReviewPayload,
    ) {
        let mut pending = match self.pending_created.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        pending.push((project_id.to_string(), payload));
    }

    pub fn sync_project_snapshot(&self, mut project: Option<ProjectData>) -> Result<(), String> {
        let mut pending = match self.pending_created.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };

        if let Some(ref mut incoming) = project {
            let incoming_id = incoming.project_id.clone();
            pending.retain(|(pid, _)| pid == &incoming_id);

            let mut still_pending = Vec::new();
            for (pid, payload) in pending.drain(..) {
                let already_present = incoming
                    .drawings
                    .iter()
                    .find(|d| d.id == payload.drawing_id)
                    .is_some_and(|d| {
                        d.annotation_revisions
                            .iter()
                            .any(|r| r.id == payload.revision.id)
                    });
                if already_present {
                    continue;
                }
                if let Some(drawing) = incoming
                    .drawings
                    .iter_mut()
                    .find(|d| d.id == payload.drawing_id)
                {
                    drawing.annotation_revisions.push(payload.revision.clone());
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
                    still_pending.push((pid, payload));
                }
            }
            *pending = still_pending;
        } else {
            pending.clear();
        }

        let mut guard = self
            .project
            .write()
            .map_err(|_| "MCP project state lock poisoned.".to_string())?;
        *guard = project;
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
            let project_ref = self.project.clone();
            let pending_ref = self.pending_created.clone();
            let hook = Arc::new(move |payload: McpCreatedReviewPayload| {
                let current_project_id = project_ref
                    .read()
                    .ok()
                    .and_then(|g| g.as_ref().map(|p| p.project_id.clone()));
                if let Some(pid) = current_project_id {
                    if let Ok(mut pending) = pending_ref.lock() {
                        pending.push((pid, payload.clone()));
                    }
                }
                let _ = app_clone.emit(MCP_REVIEW_CREATED_EVENT, payload);
            });
            match start_mcp_http_server(&normalized, self.project.clone(), hook).await {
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
    project: Option<ProjectData>,
    state: tauri::State<'_, McpState>,
) -> Result<(), String> {
    state.sync_project_snapshot(project)
}

#[tauri::command]
pub fn get_mcp_status(state: tauri::State<'_, McpState>) -> McpServerStatus {
    state.status()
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
    use crate::mcp::tools::execute_tool;
    use crate::project::{AnnotationRevision, DrawingEntry, CURRENT_SCHEMA_VERSION};
    use serde_json::json;
    use std::collections::HashMap;

    #[test]
    fn sync_project_snapshot_preserves_unacknowledged_mcp_created_review() {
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
                annotation_revisions: vec![AnnotationRevision {
                    id: "rev-1".to_string(),
                    name: "Review 1".to_string(),
                    created_at: "2026-11-30T00:00:00Z".to_string(),
                    updated_at: None,
                    review_results: HashMap::new(),
                }],
                latest_annotation_revision_id: Some("rev-1".to_string()),
            }],
            dimensions: vec![],
            point_groups: vec![],
            workspace_state: None,
        };

        let state = McpState::default();
        state.sync_project_snapshot(Some(base_project.clone())).unwrap();

        // Simulate create_review in Rust
        let created = {
            let mut guard = state.project.write().unwrap();
            execute_tool(
                &mut guard,
                "create_review",
                json!({
                    "drawingId": "drw-1",
                    "title": "Race Pass",
                    "dimensions": [{ "kind": "datum", "name": "A" }]
                }),
            )
            .created_review
            .unwrap()
        };
        state.record_pending_created_review(&base_project.project_id, created.clone());

        // Now a stale frontend snapshot arrives BEFORE frontend merged mcp://review-created
        state.sync_project_snapshot(Some(base_project)).unwrap();
        let guard = state.project.read().unwrap();
        let proj = guard.as_ref().unwrap();
        assert_eq!(proj.drawings[0].annotation_revisions.len(), 2);
        assert!(proj
            .drawings[0]
            .annotation_revisions
            .iter()
            .any(|r| r.id == created.revision.id));
        assert_eq!(proj.dimensions.len(), 1);
    }
}
