use tauri::{Emitter, Manager};

pub mod blob_cache;
pub mod external_url;
pub mod geometry;
pub mod mcp;
pub mod project;
pub mod project_lock;
pub mod releases;
pub mod server_auth;
pub mod settings;
pub mod updater;
pub mod windows;
pub mod workspace_state;

pub const WINDOW_TITLE_ENV: &str = "QONE_WINDOW_TITLE";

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
    windows::resolve_qone_paths_from_args(args)
        .into_iter()
        .next()
}

#[tauri::command]
fn set_ui_zoom(app: tauri::AppHandle, scale_factor: f64) -> Result<f64, String> {
    let normalized = settings::normalize_ui_zoom(scale_factor);
    for window in app.webview_windows().values() {
        window
            .set_zoom(normalized)
            .map_err(|e| format!("Failed to set UI zoom: {e}"))?;
    }
    Ok(normalized)
}

pub fn merge_webview2_gpu_args(existing: Option<&str>, enabled: bool) -> Option<String> {
    if !enabled {
        return None;
    }
    const GPU_FLAGS: [&str; 3] = [
        "--force_high_performance_gpu",
        "--enable-gpu-rasterization",
        "--enable-zero-copy",
    ];
    let mut parts: Vec<&str> = existing
        .unwrap_or("")
        .split_whitespace()
        .filter(|s| !s.is_empty())
        .collect();
    for flag in GPU_FLAGS {
        if !parts.contains(&flag) {
            parts.push(flag);
        }
    }
    Some(parts.join(" "))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    {
        let initial_gpu_pref = settings::load_app_settings()
            .map(|s| s.prefer_high_performance_gpu)
            .unwrap_or(false);
        let existing_args = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok();
        if let Some(merged) =
            merge_webview2_gpu_args(existing_args.as_deref(), initial_gpu_pref)
        {
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", merged);
        }
    }

    let project_state = project::AppState::default();
    let mcp_state = mcp::McpState::new(project_state.windows_map());
    let window_registry = windows::WindowRegistry::new();
    let initial_paths = windows::resolve_qone_paths_from_args(std::env::args());
    let mut initial_paths_iter = initial_paths.into_iter();
    if let Some(first_path) = initial_paths_iter.next() {
        window_registry.set_pending_path("main", first_path);
    }
    let extra_startup_paths: Vec<String> = initial_paths_iter.collect();

    let mut builder = tauri::Builder::default();
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let app_handle = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let paths = windows::resolve_qone_paths_from_args(argv);
                if !paths.is_empty() {
                    for path in paths {
                        let _ = windows::open_file_in_appropriate_window(&app_handle, &path);
                    }
                } else if app_handle.get_webview_window("main").is_some() {
                    windows::focus_window(&app_handle, "main");
                } else if let Some(first_label) = app_handle.webview_windows().keys().next().cloned()
                {
                    windows::focus_window(&app_handle, &first_label);
                } else {
                    let _ = windows::spawn_project_window(&app_handle, None);
                }
            });
        }));
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(project_state)
        .manage(mcp_state)
        .manage(window_registry)
        .manage(windows::AnnotsetClipboardState::new())
        .manage(updater::UpdaterState::new())
        .setup(move |app| {
            let initial_settings = settings::load_app_settings().unwrap_or_default();
            if let Some(window) = app.get_webview_window("main") {
                if let Some(title) =
                    resolve_window_title(std::env::var(WINDOW_TITLE_ENV).ok().as_deref())
                {
                    let _ = window.set_title(&title);
                }
                let _ = window.set_zoom(settings::normalize_ui_zoom(initial_settings.ui_zoom));
            }
            if !extra_startup_paths.is_empty() {
                let startup_handle = app.handle().clone();
                tauri::async_runtime::spawn_blocking(move || {
                    for extra_path in extra_startup_paths {
                        let _ = windows::spawn_project_window(&startup_handle, Some(extra_path));
                    }
                });
            }
            let app_handle = app.handle().clone();
            let initial_mcp = initial_settings.mcp;
            tauri::async_runtime::spawn(async move {
                let state = app_handle.state::<mcp::McpState>();
                let _ = state.reconfigure(app_handle.clone(), initial_mcp).await;
            });
            if std::env::var_os("QONE_DISABLE_AUTO_UPDATE").is_none() {
                let update_handle = app.handle().clone();
                let receive_pre_releases = initial_settings.receive_pre_releases;
                let auto_download_updates = initial_settings.auto_download_updates;
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(4)).await;
                    updater::run_startup_check(
                        update_handle,
                        receive_pre_releases,
                        auto_download_updates,
                    )
                    .await;
                });
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                let label = window.label().to_string();
                let app = window.app_handle();
                let registry = app.state::<windows::WindowRegistry>();
                if let Some(detached_info) = registry.remove_window(&label) {
                    let _ = app.emit_to(
                        &detached_info.host_label,
                        windows::DETACHED_MODULE_CLOSED_EVENT,
                        serde_json::json!({
                            "module": detached_info.module,
                            "childLabel": label,
                            "tabId": detached_info.tab_id,
                        }),
                    );
                } else {
                    for (child_label, _) in registry.children_of_host(&label) {
                        if let Some(child) = app.get_webview_window(&child_label) {
                            let _ = child.destroy();
                        }
                        registry.remove_window(&child_label);
                    }
                    app.state::<project::AppState>().remove_window(&label);
                    app.state::<mcp::McpState>().remove_window(&label);
                }
                if app.webview_windows().is_empty() {
                    app.exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            project::import_pdf,
            project::create_blank_draft_drawing,
            project::clone_drawing_to_draft,
            project::promote_draft_to_official,
            project::get_drawing_bytes,
            project::remove_drawing_bytes,
            project::clear_drawings,
            geometry::attach_drawing_model3d,
            geometry::cancel_geometry_task,
            geometry::remove_drawing_model3d,
            geometry::cache_drawing_model3d_blob,
            geometry::cache_drawing_model3d_qmesh_blob,
            geometry::load_drawing_model3d_raw,
            geometry::load_drawing_model3d_qmesh,
            blob_cache::get_cached_blob,
            blob_cache::put_cached_blob,
            project::import_project_asset_bytes,
            project::get_project_asset_bytes,
            project::remove_project_asset_bytes,
            project::clear_project_assets,
            project::save_project,
            project::export_binary_file,
            project::open_project,
            project::set_project_password,
            project::clear_project_password,
            project::release_project_lock,
            settings::load_app_settings,
            settings::save_app_settings,
            settings::upsert_recent_project,
            settings::remove_recent_project,
            settings::check_files_exist,
            workspace_state::load_workspace_state,
            workspace_state::save_workspace_state,
            server_auth::save_server_session_token,
            server_auth::load_server_session_token,
            server_auth::delete_server_session_token,
            set_ui_zoom,
            mcp::sync_mcp_project_state,
            mcp::get_pending_mcp_annotsets,
            mcp::ack_mcp_annotset_created,
            mcp::get_mcp_status,
            mcp::apply_mcp_settings,
            mcp::complete_mcp_render_request,
            mcp::ack_capture_draft_viewport,
            mcp::ack_clone_drawing_to_draft,
            releases::fetch_github_releases,
            updater::get_update_state,
            updater::check_for_updates,
            updater::download_available_update,
            updater::install_downloaded_update,
            external_url::open_external_url,
            windows::take_startup_project_path,
            windows::create_new_window,
            windows::open_project_in_new_window,
            windows::focus_project_window_if_open,
            windows::set_window_title,
            windows::open_module_window,
            windows::open_part_window,
            windows::close_module_window,
            windows::close_all_detached_windows,
            windows::focus_host_window,
            windows::focus_window_by_label,
            windows::get_project_window_bounds,
            windows::apply_window_bounds,
            windows::relay_window_message,
            windows::set_annotset_clipboard,
            windows::get_annotset_clipboard
        ])
        .build(tauri::generate_context!())
        .expect("error while building Q-One application")
        .run(|app_handle, event| match event {
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            tauri::RunEvent::Opened { urls } => {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        if path
                            .extension()
                            .and_then(|ext| ext.to_str())
                            .is_some_and(|ext| ext.eq_ignore_ascii_case("qone"))
                        {
                            let path_str = path.to_string_lossy().to_string();
                            let _ = windows::open_file_in_appropriate_window(app_handle, &path_str);
                        }
                    }
                }
            }
            tauri::RunEvent::Exit => {
                let state = app_handle.state::<project::AppState>();
                state.release_all_locks();
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::{merge_webview2_gpu_args, resolve_startup_project_path, resolve_window_title};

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

    #[test]
    fn merge_webview2_gpu_args_handles_disabled_and_deduplicates() {
        assert_eq!(merge_webview2_gpu_args(None, false), None);
        assert_eq!(
            merge_webview2_gpu_args(Some("--enable-logging"), false),
            None
        );
        assert_eq!(
            merge_webview2_gpu_args(None, true).as_deref(),
            Some("--force_high_performance_gpu --enable-gpu-rasterization --enable-zero-copy")
        );
        assert_eq!(
            merge_webview2_gpu_args(
                Some("--enable-logging --enable-zero-copy"),
                true
            )
            .as_deref(),
            Some(
                "--enable-logging --enable-zero-copy --force_high_performance_gpu --enable-gpu-rasterization"
            )
        );
    }
}
