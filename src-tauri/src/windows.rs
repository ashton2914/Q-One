use crate::mcp::McpState;
use crate::project::AppState;
use crate::project_lock::canonical_project_path;
use crate::{resolve_window_title, settings, WINDOW_TITLE_ENV};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const OPEN_PROJECT_FILE_EVENT: &str = "qone://open-project-file";
pub const DETACHED_MODULE_CLOSED_EVENT: &str = "qone://detached-module-closed";
pub const MODULE_SYNC_REQUEST_EVENT: &str = "qone://module-sync-request";
pub const MODULE_SYNC_STATE_EVENT: &str = "qone://module-sync-state";
pub const MODULE_SYNC_PATCH_EVENT: &str = "qone://module-sync-patch";
pub const MODULE_TAB_META_EVENT: &str = "qone://module-tab-meta";
pub const ANNOTSET_CLIPBOARD_CHANGED_EVENT: &str = "qone://annotset-clipboard-changed";

/// App-wide shared annotset clipboard so users can copy an annotset in one
/// project/window and paste it into another open project/window.
pub struct AnnotsetClipboardState(Mutex<Option<serde_json::Value>>);

impl Default for AnnotsetClipboardState {
    fn default() -> Self {
        Self::new()
    }
}

impl AnnotsetClipboardState {
    pub fn new() -> Self {
        Self(Mutex::new(None))
    }

    pub fn set(&self, payload: Option<serde_json::Value>) {
        if let Ok(mut guard) = self.0.lock() {
            *guard = payload;
        }
    }

    pub fn get(&self) -> Option<serde_json::Value> {
        self.0.lock().ok().and_then(|guard| guard.clone())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetachedWindowInfo {
    pub host_label: String,
    pub module: String,
    pub tab_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct WindowBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

pub fn sanitize_window_bounds(
    bounds: WindowBounds,
    min_width: f64,
    min_height: f64,
) -> Option<WindowBounds> {
    if !bounds.x.is_finite()
        || !bounds.y.is_finite()
        || !bounds.width.is_finite()
        || !bounds.height.is_finite()
    {
        return None;
    }
    if bounds.width < 200.0 || bounds.height < 200.0 {
        return None;
    }
    Some(WindowBounds {
        x: bounds.x.clamp(-16384.0, 16384.0),
        y: bounds.y.clamp(-16384.0, 16384.0),
        width: bounds.width.max(min_width).min(16384.0),
        height: bounds.height.max(min_height).min(16384.0),
    })
}

fn capture_logical_bounds(win: &WebviewWindow) -> Option<WindowBounds> {
    let scale = win.scale_factor().ok().filter(|s| s.is_finite() && *s > 0.0).unwrap_or(1.0);
    let pos = win.outer_position().ok()?;
    let size = win.inner_size().ok()?;
    sanitize_window_bounds(
        WindowBounds {
            x: (pos.x as f64) / scale,
            y: (pos.y as f64) / scale,
            width: (size.width as f64) / scale,
            height: (size.height as f64) / scale,
        },
        200.0,
        200.0,
    )
}

pub fn is_detachable_module(module: &str) -> bool {
    matches!(
        module,
        "project" | "drawing" | "metrology" | "measurement"
    )
}

pub fn detached_window_label(host_label: &str, module: &str) -> String {
    format!("panel-{host_label}-{module}")
}

pub fn detached_tab_window_label(host_label: &str, module: &str, tab_id: &str) -> String {
    let safe_tab_id: String = tab_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("panel-{host_label}-{module}-{safe_tab_id}")
}

pub fn part_window_label(host_label: &str, part_id: &str) -> String {
    let safe_part_id: String = part_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("part-{host_label}-{safe_part_id}")
}

pub fn part_window_title(
    base_title: &str,
    project_name: Option<&str>,
    part_name: &str,
) -> String {
    let base = base_title.trim();
    let effective_base = if base.is_empty() { "Q-One" } else { base };
    let part_label = {
        let trimmed = part_name.trim();
        if trimmed.is_empty() {
            "Part"
        } else {
            trimmed
        }
    };
    match project_name.map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => format!("{part_label} — {name} — {effective_base}"),
        None => format!("{part_label} — {effective_base}"),
    }
}

pub fn detached_module_title(
    base_title: &str,
    project_name: Option<&str>,
    module_label: &str,
) -> String {
    let base = base_title.trim();
    let effective_base = if base.is_empty() { "Q-One" } else { base };
    let mod_name = module_label.trim();
    match project_name.map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => format!("{mod_name} — {name} — {effective_base}"),
        None => format!("{mod_name} — {effective_base}"),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpenFileRoute {
    FocusExisting(String),
    ReuseEmptyWindow(String),
    CreateNewWindow,
}

pub fn decide_open_file_route(
    existing_owner: Option<String>,
    empty_window: Option<String>,
) -> OpenFileRoute {
    if let Some(label) = existing_owner {
        return OpenFileRoute::FocusExisting(label);
    }
    if let Some(label) = empty_window {
        return OpenFileRoute::ReuseEmptyWindow(label);
    }
    OpenFileRoute::CreateNewWindow
}

pub fn format_window_title(base_title: &str, project_name: Option<&str>) -> String {
    let base = base_title.trim();
    let effective_base = if base.is_empty() { "Q-One" } else { base };
    match project_name.map(str::trim).filter(|s| !s.is_empty()) {
        Some(name) => format!("{name} — {effective_base}"),
        None => effective_base.to_string(),
    }
}

pub fn resolve_qone_paths_from_args<I, S>(args: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .map(|arg| arg.as_ref().trim().trim_matches('"').to_string())
        .filter(|arg| {
            !arg.is_empty()
                && !arg.starts_with('-')
                && arg.to_ascii_lowercase().ends_with(".qone")
        })
        .collect()
}

pub fn base_window_title() -> String {
    resolve_window_title(std::env::var(WINDOW_TITLE_ENV).ok().as_deref())
        .unwrap_or_else(|| "Q-One".to_string())
}

pub struct WindowRegistry {
    next_seq: AtomicU64,
    pending_startup_paths: Mutex<HashMap<String, String>>,
    detached_children: Mutex<HashMap<String, DetachedWindowInfo>>,
}

impl Default for WindowRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl WindowRegistry {
    pub fn new() -> Self {
        Self {
            next_seq: AtomicU64::new(1),
            pending_startup_paths: Mutex::new(HashMap::new()),
            detached_children: Mutex::new(HashMap::new()),
        }
    }

    pub fn allocate_label(&self) -> String {
        let id = self.next_seq.fetch_add(1, Ordering::Relaxed);
        format!("project-{id}")
    }

    pub fn set_pending_path(&self, label: &str, path: String) {
        if let Ok(mut guard) = self.pending_startup_paths.lock() {
            guard.insert(label.to_string(), path);
        }
    }

    pub fn take_pending_path(&self, label: &str) -> Option<String> {
        self.pending_startup_paths
            .lock()
            .ok()
            .and_then(|mut guard| guard.remove(label))
    }

    pub fn register_detached(
        &self,
        child_label: &str,
        host_label: &str,
        module: &str,
        tab_id: Option<String>,
    ) {
        if let Ok(mut guard) = self.detached_children.lock() {
            guard.insert(
                child_label.to_string(),
                DetachedWindowInfo {
                    host_label: host_label.to_string(),
                    module: module.to_string(),
                    tab_id,
                },
            );
        }
    }

    pub fn owner_label_for(&self, label: &str) -> String {
        self.detached_children
            .lock()
            .ok()
            .and_then(|guard| guard.get(label).map(|info| info.host_label.clone()))
            .unwrap_or_else(|| label.to_string())
    }

    pub fn is_detached_window(&self, label: &str) -> bool {
        self.detached_children
            .lock()
            .ok()
            .is_some_and(|guard| guard.contains_key(label))
    }

    pub fn children_of_host(&self, host_label: &str) -> Vec<(String, String)> {
        self.detached_children
            .lock()
            .ok()
            .map(|guard| {
                guard
                    .iter()
                    .filter(|(_, info)| info.host_label == host_label)
                    .map(|(child, info)| (child.clone(), info.module.clone()))
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn remove_window(&self, label: &str) -> Option<DetachedWindowInfo> {
        if let Ok(mut guard) = self.pending_startup_paths.lock() {
            guard.remove(label);
        }
        self.detached_children
            .lock()
            .ok()
            .and_then(|mut guard| guard.remove(label))
    }

    pub fn has_pending_path(&self, label: &str) -> bool {
        self.pending_startup_paths
            .lock()
            .ok()
            .is_some_and(|guard| guard.contains_key(label))
    }

    pub fn find_pending_window_by_path(&self, target: &Path) -> Option<String> {
        let target_canon = canonical_project_path(target);
        let guard = self.pending_startup_paths.lock().ok()?;
        for (label, raw_path) in guard.iter() {
            if canonical_project_path(Path::new(raw_path)) == target_canon {
                return Some(label.clone());
            }
        }
        None
    }
}

pub fn focus_window(app: &AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn spawn_project_window(
    app: &AppHandle,
    initial_path: Option<String>,
) -> Result<String, String> {
    let registry = app.state::<WindowRegistry>();
    let label = registry.allocate_label();
    if let Some(path) = initial_path {
        registry.set_pending_path(&label, path);
    }

    let title = base_window_title();
    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(&title)
        .inner_size(1280.0, 820.0)
        .min_inner_size(960.0, 640.0)
        .resizable(true)
        .build()
        .map_err(|e| {
            registry.remove_window(&label);
            format!("Failed to create Q-One window: {e}")
        })?;

    let zoom = settings::normalize_ui_zoom(settings::load_app_settings().unwrap_or_default().ui_zoom);
    let _ = window.set_zoom(zoom);
    focus_window(app, &label);
    Ok(label)
}

fn find_empty_window(app: &AppHandle) -> Option<String> {
    let app_state = app.state::<AppState>();
    let mcp_state = app.state::<McpState>();
    let registry = app.state::<WindowRegistry>();

    let mut labels: Vec<String> = app.webview_windows().keys().cloned().collect();
    labels.sort_by(|a, b| {
        if a == "main" {
            std::cmp::Ordering::Less
        } else if b == "main" {
            std::cmp::Ordering::Greater
        } else {
            a.cmp(b)
        }
    });

    labels.into_iter().find(|label| {
        !registry.is_detached_window(label)
            && !app_state.window_has_project_path(label)
            && !mcp_state.window_has_project(label)
            && !registry.has_pending_path(label)
    })
}

fn find_existing_project_owner(app: &AppHandle, target_path: &Path) -> Option<String> {
    let app_state = app.state::<AppState>();
    let registry = app.state::<WindowRegistry>();

    if let Some(label) = app_state.find_window_by_project_path(target_path) {
        if app.get_webview_window(&label).is_some() {
            return Some(label);
        }
    }
    if let Some(label) = registry.find_pending_window_by_path(target_path) {
        if app.get_webview_window(&label).is_some() {
            return Some(label);
        }
    }
    None
}

pub fn open_file_in_appropriate_window(
    app: &AppHandle,
    raw_path: &str,
) -> Result<String, String> {
    let target = Path::new(raw_path);
    let existing = find_existing_project_owner(app, target);
    let empty = if existing.is_some() {
        None
    } else {
        find_empty_window(app)
    };

    match decide_open_file_route(existing, empty) {
        OpenFileRoute::FocusExisting(label) => {
            focus_window(app, &label);
            Ok(label)
        }
        OpenFileRoute::ReuseEmptyWindow(label) => {
            app.emit_to(&label, OPEN_PROJECT_FILE_EVENT, raw_path.to_string())
                .map_err(|e| format!("Failed to route project file to window '{label}': {e}"))?;
            focus_window(app, &label);
            Ok(label)
        }
        OpenFileRoute::CreateNewWindow => spawn_project_window(app, Some(raw_path.to_string())),
    }
}

#[tauri::command]
pub async fn create_new_window(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || spawn_project_window(&app, None))
        .await
        .map_err(|e| format!("Failed to join window creation task: {e}"))?
}

#[tauri::command]
pub async fn open_project_in_new_window(app: AppHandle, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = Path::new(&path);
        if let Some(label) = find_existing_project_owner(&app, target) {
            focus_window(&app, &label);
            return Ok(label);
        }
        spawn_project_window(&app, Some(path))
    })
    .await
    .map_err(|e| format!("Failed to join window creation task: {e}"))?
}

#[tauri::command]
pub fn focus_project_window_if_open(
    app: AppHandle,
    window: WebviewWindow,
    path: String,
) -> Result<bool, String> {
    let target = Path::new(&path);
    if let Some(owner_label) = find_existing_project_owner(&app, target) {
        if owner_label != window.label() {
            focus_window(&app, &owner_label);
            return Ok(true);
        }
    }
    Ok(false)
}

#[tauri::command]
pub fn take_startup_project_path(
    window: WebviewWindow,
    registry: tauri::State<'_, WindowRegistry>,
) -> Option<String> {
    registry.take_pending_path(window.label())
}

#[tauri::command]
pub fn set_window_title(
    window: WebviewWindow,
    project_name: Option<String>,
) -> Result<(), String> {
    let title = format_window_title(&base_window_title(), project_name.as_deref());
    window
        .set_title(&title)
        .map_err(|e| format!("Failed to set window title: {e}"))
}

#[tauri::command]
pub async fn open_module_window(
    app: AppHandle,
    window: WebviewWindow,
    module: String,
    project_name: Option<String>,
    module_label: Option<String>,
    tab_id: Option<String>,
    bounds: Option<WindowBounds>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !is_detachable_module(&module) {
            return Err(format!("Module '{module}' cannot be detached."));
        }
        let normalized_tab_id = tab_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let registry = app.state::<WindowRegistry>();
        let host_label = registry.owner_label_for(window.label());
        let child_label = match normalized_tab_id.as_deref() {
            Some(tid) => detached_tab_window_label(&host_label, &module, tid),
            None => detached_window_label(&host_label, &module),
        };

        if app.get_webview_window(&child_label).is_some() {
            focus_window(&app, &child_label);
            return Ok(child_label);
        }

        registry.register_detached(&child_label, &host_label, &module, normalized_tab_id.clone());
        let title = detached_module_title(
            &base_window_title(),
            project_name.as_deref(),
            module_label.as_deref().unwrap_or(&module),
        );
        let url = match normalized_tab_id.as_deref() {
            Some(tid) => format!(
                "index.html?detachedModule={module}&hostWindow={host_label}&tabId={tid}"
            ),
            None => format!("index.html?detachedModule={module}&hostWindow={host_label}"),
        };
        let mut builder = WebviewWindowBuilder::new(&app, &child_label, WebviewUrl::App(url.into()))
            .title(&title)
            .min_inner_size(760.0, 520.0)
            .resizable(true);
        if let Some(b) = bounds.and_then(|raw| sanitize_window_bounds(raw, 760.0, 520.0)) {
            builder = builder.inner_size(b.width, b.height).position(b.x, b.y);
        } else {
            builder = builder.inner_size(1180.0, 780.0);
        }
        let child = builder
            .build()
            .map_err(|e| {
                registry.remove_window(&child_label);
                format!("Failed to open detached module window: {e}")
            })?;

        let zoom =
            settings::normalize_ui_zoom(settings::load_app_settings().unwrap_or_default().ui_zoom);
        let _ = child.set_zoom(zoom);
        focus_window(&app, &child_label);
        Ok(child_label)
    })
    .await
    .map_err(|e| format!("Failed to join detached window creation task: {e}"))?
}

#[tauri::command]
pub async fn open_part_window(
    app: AppHandle,
    window: WebviewWindow,
    part_id: String,
    project_name: Option<String>,
    part_name: Option<String>,
    bounds: Option<WindowBounds>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let normalized_part_id = part_id.trim().to_string();
        if normalized_part_id.is_empty() {
            return Err("Part ID cannot be empty.".to_string());
        }
        let registry = app.state::<WindowRegistry>();
        let host_label = registry.owner_label_for(window.label());
        let child_label = part_window_label(&host_label, &normalized_part_id);

        if app.get_webview_window(&child_label).is_some() {
            focus_window(&app, &child_label);
            return Ok(child_label);
        }

        registry.register_detached(
            &child_label,
            &host_label,
            "part",
            Some(normalized_part_id.clone()),
        );
        let title = part_window_title(
            &base_window_title(),
            project_name.as_deref(),
            part_name.as_deref().unwrap_or("Part"),
        );
        let url = format!(
            "index.html?partWindow=1&hostWindow={host_label}&partId={normalized_part_id}"
        );
        let mut builder = WebviewWindowBuilder::new(&app, &child_label, WebviewUrl::App(url.into()))
            .title(&title)
            .min_inner_size(900.0, 600.0)
            .resizable(true);
        if let Some(b) = bounds.and_then(|raw| sanitize_window_bounds(raw, 900.0, 600.0)) {
            builder = builder.inner_size(b.width, b.height).position(b.x, b.y);
        } else {
            builder = builder.inner_size(1280.0, 820.0);
        }
        let child = builder
            .build()
            .map_err(|e| {
                registry.remove_window(&child_label);
                format!("Failed to open part window: {e}")
            })?;

        let zoom =
            settings::normalize_ui_zoom(settings::load_app_settings().unwrap_or_default().ui_zoom);
        let _ = child.set_zoom(zoom);
        focus_window(&app, &child_label);
        Ok(child_label)
    })
    .await
    .map_err(|e| format!("Failed to join part window creation task: {e}"))?
}

#[tauri::command]
pub fn close_module_window(
    app: AppHandle,
    window: WebviewWindow,
    module: String,
    tab_id: Option<String>,
) -> Result<(), String> {
    let registry = app.state::<WindowRegistry>();
    let host_label = registry.owner_label_for(window.label());
    let normalized_tab_id = tab_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let child_label = match normalized_tab_id.as_deref() {
        Some(tid) => detached_tab_window_label(&host_label, &module, tid),
        None => detached_window_label(&host_label, &module),
    };
    if let Some(child) = app.get_webview_window(&child_label) {
        child
            .destroy()
            .map_err(|e| format!("Failed to close detached module window: {e}"))?;
    } else {
        registry.remove_window(&child_label);
    }
    Ok(())
}

#[tauri::command]
pub fn focus_window_by_label(app: AppHandle, label: String) -> Result<(), String> {
    focus_window(&app, &label);
    Ok(())
}

#[tauri::command]
pub fn get_project_window_bounds(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<HashMap<String, WindowBounds>, String> {
    let registry = app.state::<WindowRegistry>();
    let host_label = registry.owner_label_for(window.label());
    let mut map = HashMap::new();
    if let Some(host_win) = app.get_webview_window(&host_label) {
        if let Some(bounds) = capture_logical_bounds(&host_win) {
            map.insert("host".to_string(), bounds);
        }
    }
    for (child_label, _) in registry.children_of_host(&host_label) {
        if let Some(child_win) = app.get_webview_window(&child_label) {
            if let Some(bounds) = capture_logical_bounds(&child_win) {
                map.insert(child_label, bounds);
            }
        }
    }
    Ok(map)
}

#[tauri::command]
pub fn apply_window_bounds(window: WebviewWindow, bounds: WindowBounds) -> Result<(), String> {
    let Some(b) = sanitize_window_bounds(bounds, 760.0, 520.0) else {
        return Ok(());
    };
    window
        .set_size(tauri::LogicalSize::new(b.width, b.height))
        .map_err(|e| format!("Failed to set window size: {e}"))?;
    window
        .set_position(tauri::LogicalPosition::new(b.x, b.y))
        .map_err(|e| format!("Failed to set window position: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn close_all_detached_windows(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let registry = app.state::<WindowRegistry>();
    let host_label = registry.owner_label_for(window.label());
    for (child_label, _) in registry.children_of_host(&host_label) {
        if let Some(child) = app.get_webview_window(&child_label) {
            let _ = child.destroy();
        } else {
            registry.remove_window(&child_label);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn focus_host_window(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let registry = app.state::<WindowRegistry>();
    let host_label = registry.owner_label_for(window.label());
    focus_window(&app, &host_label);
    Ok(())
}

#[tauri::command]
pub fn relay_window_message(
    app: AppHandle,
    target_label: String,
    event_name: String,
    payload: serde_json::Value,
) -> Result<(), String> {
    if !matches!(
        event_name.as_str(),
        MODULE_SYNC_REQUEST_EVENT
            | MODULE_SYNC_STATE_EVENT
            | MODULE_SYNC_PATCH_EVENT
            | MODULE_TAB_META_EVENT
    ) {
        return Err(format!("Unsupported relay event '{event_name}'."));
    }
    app.emit_to(&target_label, &event_name, payload)
        .map_err(|e| format!("Failed to relay message to window '{target_label}': {e}"))
}

#[tauri::command]
pub fn set_annotset_clipboard(
    app: AppHandle,
    state: tauri::State<'_, AnnotsetClipboardState>,
    payload: Option<serde_json::Value>,
) -> Result<(), String> {
    state.set(payload.clone());
    app.emit(ANNOTSET_CLIPBOARD_CHANGED_EVENT, payload)
        .map_err(|e| format!("Failed to broadcast annotset clipboard update: {e}"))
}

#[tauri::command]
pub fn get_annotset_clipboard(
    state: tauri::State<'_, AnnotsetClipboardState>,
) -> Result<Option<serde_json::Value>, String> {
    Ok(state.get())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn decide_open_file_route_prefers_existing_then_empty_then_new() {
        assert_eq!(
            decide_open_file_route(Some("main".to_string()), Some("project-1".to_string())),
            OpenFileRoute::FocusExisting("main".to_string())
        );
        assert_eq!(
            decide_open_file_route(None, Some("main".to_string())),
            OpenFileRoute::ReuseEmptyWindow("main".to_string())
        );
        assert_eq!(
            decide_open_file_route(None, None),
            OpenFileRoute::CreateNewWindow
        );
    }

    #[test]
    fn format_window_title_preserves_base_and_project_name() {
        assert_eq!(
            format_window_title("Q-One [Issue #151]", None),
            "Q-One [Issue #151]"
        );
        assert_eq!(
            format_window_title("Q-One [Issue #151]", Some("   ")),
            "Q-One [Issue #151]"
        );
        assert_eq!(
            format_window_title("Q-One [Issue #151]", Some("Bracket-RevA")),
            "Bracket-RevA — Q-One [Issue #151]"
        );
    }

    #[test]
    fn resolve_qone_paths_from_args_extracts_all_qone_files() {
        let paths = resolve_qone_paths_from_args([
            "q-one",
            "--flag",
            "\"/tmp/a.qone\"",
            "notes.pdf",
            "/tmp/B.QONE",
        ]);
        assert_eq!(
            paths,
            vec!["/tmp/a.qone".to_string(), "/tmp/B.QONE".to_string()]
        );
    }

    #[test]
    fn window_registry_tracks_and_clears_pending_paths() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("demo.qone");
        std::fs::write(&file, b"stub").unwrap();

        let registry = WindowRegistry::new();
        assert_eq!(registry.allocate_label(), "project-1");
        assert_eq!(registry.allocate_label(), "project-2");

        registry.set_pending_path("project-1", file.to_string_lossy().to_string());
        assert!(registry.has_pending_path("project-1"));
        assert_eq!(
            registry.find_pending_window_by_path(&file).as_deref(),
            Some("project-1")
        );

        let taken = registry.take_pending_path("project-1");
        assert!(taken.is_some());
        assert!(!registry.has_pending_path("project-1"));
        assert!(registry.find_pending_window_by_path(&file).is_none());
    }

    #[test]
    fn detached_module_registry_resolves_owner_and_children() {
        assert!(is_detachable_module("project"));
        assert!(is_detachable_module("drawing"));
        assert!(!is_detachable_module("annotations"));
        assert!(is_detachable_module("metrology"));
        assert!(is_detachable_module("measurement"));
        assert!(!is_detachable_module("unknown"));

        assert_eq!(
            detached_module_title("Q-One [Issue #151]", Some("Bracket"), "Drawing"),
            "Drawing — Bracket — Q-One [Issue #151]"
        );

        let registry = WindowRegistry::new();
        let child = detached_window_label("main", "metrology");
        assert_eq!(child, "panel-main-metrology");
        assert_eq!(
            detached_tab_window_label("main", "measurement", "tab-1"),
            "panel-main-measurement-tab-1"
        );
        assert_eq!(
            part_window_label("main", "part:1/a"),
            "part-main-part_1_a"
        );
        assert_eq!(
            part_window_title("Q-One [Issue #151]", Some("Demo"), "Bracket"),
            "Bracket — Demo — Q-One [Issue #151]"
        );

        registry.register_detached(&child, "main", "metrology", Some("tab-9".to_string()));
        assert!(registry.is_detached_window(&child));
        assert!(!registry.is_detached_window("main"));
        assert_eq!(registry.owner_label_for(&child), "main");
        assert_eq!(registry.owner_label_for("main"), "main");
        assert_eq!(
            registry.children_of_host("main"),
            vec![(child.clone(), "metrology".to_string())]
        );

        let removed = registry.remove_window(&child).unwrap();
        assert_eq!(removed.host_label, "main");
        assert_eq!(removed.module, "metrology");
        assert_eq!(removed.tab_id.as_deref(), Some("tab-9"));
        assert!(!registry.is_detached_window(&child));
        assert!(registry.children_of_host("main").is_empty());
    }

    #[test]
    fn sanitize_window_bounds_validates_and_clamps() {
        assert!(sanitize_window_bounds(
            WindowBounds { x: f64::NAN, y: 0.0, width: 1000.0, height: 700.0 },
            760.0,
            520.0
        )
        .is_none());
        assert!(sanitize_window_bounds(
            WindowBounds { x: 10.0, y: 10.0, width: 120.0, height: 700.0 },
            760.0,
            520.0
        )
        .is_none());
        assert_eq!(
            sanitize_window_bounds(
                WindowBounds { x: 40.0, y: 60.0, width: 500.0, height: 400.0 },
                760.0,
                520.0
            ),
            Some(WindowBounds { x: 40.0, y: 60.0, width: 760.0, height: 520.0 })
        );
    }

    #[test]
    fn annotset_clipboard_state_stores_and_clears_payload() {
        let clipboard = AnnotsetClipboardState::new();
        assert!(clipboard.get().is_none());

        let payload = serde_json::json!({
            "version": 1,
            "name": "Baseline",
            "dimensions": []
        });
        clipboard.set(Some(payload.clone()));
        assert_eq!(clipboard.get(), Some(payload));

        clipboard.set(None);
        assert!(clipboard.get().is_none());
    }

    #[test]
    fn window_creation_commands_are_async_to_avoid_windows_deadlock() {
        let source = include_str!("windows.rs");
        for command_name in [
            "create_new_window",
            "open_project_in_new_window",
            "open_module_window",
            "open_part_window",
        ] {
            let expected_async = format!("pub async fn {command_name}(");
            let forbidden_sync = format!("pub fn {command_name}(");
            assert!(
                source.contains(&expected_async),
                "Expected Tauri command `{command_name}` to be declared `pub async fn` so WebviewWindowBuilder::build() cannot deadlock WebView2 on Windows"
            );
            assert!(
                !source.contains(&forbidden_sync),
                "Synchronous Tauri command `{command_name}` deadlocks WebView2 window creation on Windows"
            );
        }
    }
}
