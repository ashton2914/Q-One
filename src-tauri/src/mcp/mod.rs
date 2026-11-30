pub mod protocol;
pub mod server;
pub mod tools;
pub mod validation;

use crate::mcp::server::{
    format_endpoint_url, start_mcp_http_server, McpServerStatus, RunningMcpServer,
};
use crate::project::ProjectData;
use crate::settings::{load_app_settings, save_app_settings, McpSettings};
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
    runtime: Mutex<McpRuntime>,
}

impl Default for McpState {
    fn default() -> Self {
        Self {
            project: Arc::new(RwLock::new(None)),
            runtime: Mutex::new(McpRuntime {
                settings: McpSettings::default(),
                running: None,
                last_error: None,
            }),
        }
    }
}

impl McpState {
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

        // Stop any running server first so the same host:port can be rebound cleanly
        {
            let mut guard = match self.runtime.lock() {
                Ok(g) => g,
                Err(poisoned) => poisoned.into_inner(),
            };
            if let Some(mut existing) = guard.running.take() {
                existing.shutdown();
            }
            guard.settings = normalized.clone();
            guard.last_error = None;
        }

        if normalized.enabled {
            let app_clone = app.clone();
            let hook = Arc::new(move |payload| {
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
    let mut guard = state
        .project
        .write()
        .map_err(|_| "MCP project state lock poisoned.".to_string())?;
    *guard = project;
    Ok(())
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
