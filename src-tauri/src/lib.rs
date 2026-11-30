pub mod mcp;
pub mod project;
pub mod settings;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(project::AppState::default())
        .manage(mcp::McpState::default())
        .setup(|app| {
            let app_handle = app.handle().clone();
            let initial_mcp = settings::load_app_settings()
                .map(|s| s.mcp)
                .unwrap_or_default();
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
            project::save_project,
            project::open_project,
            settings::load_app_settings,
            settings::save_app_settings,
            mcp::sync_mcp_project_state,
            mcp::get_mcp_status,
            mcp::apply_mcp_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running Q-One application");
}
