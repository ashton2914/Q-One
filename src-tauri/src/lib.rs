use std::sync::Mutex;
use tauri::Manager;

pub mod blob_cache;
pub mod external_url;
pub mod mcp;
pub mod project;
pub mod project_lock;
pub mod releases;
pub mod server_auth;
pub mod settings;
pub mod workspace_state;

pub const WINDOW_TITLE_ENV: &str = "QONE_WINDOW_TITLE";

/// Holds a `.qone` file path passed via CLI arguments (e.g. Windows file association open)
/// until the frontend consumes it on initial mount.
#[derive(Default)]
pub struct StartupProjectPath(Mutex<Option<String>>);

/// Resolves an optional custom window title from a raw environment variable value.
pub fn resolve_window_title(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

/// Extracts the first `.qone` file path from process arguments (skipping argv[0] and flags).
pub fn resolve_startup_project_path<I, S>(args: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .map(|arg| arg.as_ref().trim().trim_matches('"').to_string())
        .find(|arg| {
            !arg.is_empty()
                && !arg.starts_with('-')
                && arg.to_ascii_lowercase().ends_with(".qone")
        })
}

#[tauri::command]
fn take_startup_project_path(state: tauri::State<'_, StartupProjectPath>) -> Option<String> {
    state.0.lock().ok().and_then(|mut guard| guard.take())
}

#[tauri::command]
fn set_ui_zoom(app: tauri::AppHandle, scale_factor: f64) -> Result<f64, String> {
    let normalized = settings::normalize_ui_zoom(scale_factor);
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_zoom(normalized)
            .map_err(|e| format!("Failed to set UI zoom: {e}"))?;
    }
    Ok(normalized)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let project_state = project::AppState::default();
    let mcp_state = mcp::McpState::new(project_state.drawings.clone());
    let startup_project = StartupProjectPath(Mutex::new(resolve_startup_project_path(
        std::env::args(),
    )));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(project_state)
        .manage(mcp_state)
        .manage(startup_project)
        .setup(|app| {
            let initial_settings = settings::load_app_settings().unwrap_or_default();
            if let Some(window) = app.get_webview_window("main") {
                if let Some(title) =
                    resolve_window_title(std::env::var(WINDOW_TITLE_ENV).ok().as_deref())
                {
                    let _ = window.set_title(&title);
                }
                let _ = window.set_zoom(settings::normalize_ui_zoom(initial_settings.ui_zoom));
            }
            let app_handle = app.handle().clone();
            let initial_mcp = initial_settings.mcp;
            tauri::async_runtime::spawn(async move {
                let state = app_handle.state::<mcp::McpState>();
                let _ = state.reconfigure(app_handle.clone(), initial_mcp).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            project::import_pdf,
            project::get_drawing_bytes,
            project::remove_drawing_bytes,
            project::clear_drawings,
            blob_cache::get_cached_blob,
            blob_cache::put_cached_blob,
            project::import_project_asset_bytes,
            project::get_project_asset_bytes,
            project::remove_project_asset_bytes,
            project::clear_project_assets,
            project::save_project,
            project::open_project,
            project::set_project_password,
            project::clear_project_password,
            project::release_project_lock,
            settings::load_app_settings,
            settings::save_app_settings,
            workspace_state::load_workspace_state,
            workspace_state::save_workspace_state,
            server_auth::save_server_session_token,
            server_auth::load_server_session_token,
            server_auth::delete_server_session_token,
            set_ui_zoom,
            mcp::sync_mcp_project_state,
            mcp::get_mcp_status,
            mcp::apply_mcp_settings,
            mcp::complete_mcp_render_request,
            releases::fetch_github_releases,
            external_url::open_external_url,
            take_startup_project_path
        ])
        .build(tauri::generate_context!())
        .expect("error while building Q-One application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                let state = app_handle.state::<project::AppState>();
                state.release_active_lock();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{resolve_startup_project_path, resolve_window_title};

    #[test]
    fn resolve_window_title_trims_non_empty_values() {
        assert_eq!(
            resolve_window_title(Some("  Q-One [Issue #8]  ")),
            Some("Q-One [Issue #8]".to_string())
        );
    }

    #[test]
    fn resolve_window_title_ignores_missing_or_blank_values() {
        assert_eq!(resolve_window_title(None), None);
        assert_eq!(resolve_window_title(Some("")), None);
        assert_eq!(resolve_window_title(Some("   \t\n  ")), None);
    }

    #[test]
    fn resolve_startup_project_path_extracts_qone_argument() {
        assert_eq!(
            resolve_startup_project_path([
                "C:\\Users\\Alice\\AppData\\Local\\Programs\\Q-One\\q-one.exe",
                "C:\\Projects\\My Inspection\\sample.qone",
            ]),
            Some("C:\\Projects\\My Inspection\\sample.qone".to_string())
        );
    }

    #[test]
    fn resolve_startup_project_path_matches_case_insensitively_and_skips_flags() {
        assert_eq!(
            resolve_startup_project_path([
                "q-one.exe",
                "--flag",
                "\"D:\\Drawings\\REV_B.QONE\"",
            ]),
            Some("D:\\Drawings\\REV_B.QONE".to_string())
        );
    }

    #[test]
    fn resolve_startup_project_path_ignores_non_qone_arguments() {
        assert_eq!(resolve_startup_project_path(["q-one.exe"]), None);
        assert_eq!(
            resolve_startup_project_path(["q-one.exe", "--devtools", "notes.pdf"]),
            None
        );
    }
}
