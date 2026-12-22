use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PdfDisplaySettings {
    pub theme: String,
    pub line_weight_mode: String,
    pub custom_line_width: f64,
    pub high_contrast: bool,
    pub show_grid: bool,
}

impl Default for PdfDisplaySettings {
    fn default() -> Self {
        Self {
            theme: "light".to_string(),
            line_weight_mode: "original".to_string(),
            custom_line_width: 1.5,
            high_contrast: false,
            show_grid: false,
        }
    }
}

fn default_drawing_sort_mode() -> String {
    "custom".to_string()
}

fn default_language() -> String {
    "auto".to_string()
}

pub const DEFAULT_UI_ZOOM: f64 = 1.0;
pub const MIN_UI_ZOOM: f64 = 0.5;
pub const MAX_UI_ZOOM: f64 = 2.0;

pub fn normalize_ui_zoom(value: f64) -> f64 {
    if !value.is_finite() {
        return DEFAULT_UI_ZOOM;
    }
    (value.clamp(MIN_UI_ZOOM, MAX_UI_ZOOM) * 100.0).round() / 100.0
}

fn default_ui_zoom() -> f64 {
    DEFAULT_UI_ZOOM
}

fn default_mcp_enabled() -> bool {
    true
}

fn default_mcp_host() -> String {
    "127.0.0.1".to_string()
}

fn default_mcp_port() -> u16 {
    47891
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct McpSettings {
    #[serde(default = "default_mcp_enabled")]
    pub enabled: bool,
    #[serde(default = "default_mcp_host")]
    pub host: String,
    #[serde(default = "default_mcp_port")]
    pub port: u16,
    #[serde(default)]
    pub api_key: String,
}

impl Default for McpSettings {
    fn default() -> Self {
        Self {
            enabled: default_mcp_enabled(),
            host: default_mcp_host(),
            port: default_mcp_port(),
            api_key: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct SavedServerConnection {
    pub id: String,
    pub label: String,
    pub url: String,
    pub pinned_fingerprint: Option<String>,
    pub last_username: Option<String>,
}

impl Default for SavedServerConnection {
    fn default() -> Self {
        Self {
            id: String::new(),
            label: String::new(),
            url: String::new(),
            pinned_fingerprint: None,
            last_username: None,
        }
    }
}

fn default_auto_download_updates() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct RecentProjectEntry {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub last_opened_at: String,
    pub file_path: Option<String>,
    pub server_id: Option<String>,
    pub server_label: Option<String>,
    pub server_url: Option<String>,
    pub project_id: Option<String>,
}

impl Default for RecentProjectEntry {
    fn default() -> Self {
        Self {
            id: String::new(),
            kind: "local".to_string(),
            name: String::new(),
            last_opened_at: String::new(),
            file_path: None,
            server_id: None,
            server_label: None,
            server_url: None,
            project_id: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub pdf_display: PdfDisplaySettings,
    #[serde(default = "default_drawing_sort_mode")]
    pub drawing_sort_mode: String,
    #[serde(default)]
    pub auto_save_enabled: bool,
    #[serde(default)]
    pub receive_pre_releases: bool,
    #[serde(default = "default_auto_download_updates")]
    pub auto_download_updates: bool,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_ui_zoom")]
    pub ui_zoom: f64,
    #[serde(default)]
    pub mcp: McpSettings,
    #[serde(default)]
    pub saved_servers: Vec<SavedServerConnection>,
    #[serde(default)]
    pub recent_projects: Vec<RecentProjectEntry>,
    #[serde(default)]
    pub prefer_high_performance_gpu: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            pdf_display: PdfDisplaySettings::default(),
            drawing_sort_mode: default_drawing_sort_mode(),
            auto_save_enabled: false,
            receive_pre_releases: false,
            auto_download_updates: default_auto_download_updates(),
            language: default_language(),
            ui_zoom: default_ui_zoom(),
            mcp: McpSettings::default(),
            saved_servers: Vec::new(),
            recent_projects: Vec::new(),
            prefer_high_performance_gpu: false,
        }
    }
}

pub fn resolve_settings_path() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .ok_or_else(|| "Unable to determine user home directory".to_string())?;
    Ok(PathBuf::from(home)
        .join(".config")
        .join("qone")
        .join("settings.json"))
}

pub fn load_settings_from_path(path: &Path) -> Result<AppSettings, String> {
    if !path.exists() {
        return Ok(AppSettings::default());
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read settings file: {e}"))?;
    let mut parsed = serde_json::from_str::<AppSettings>(&raw)
        .map_err(|e| format!("Failed to parse settings file: {e}"))?;
    parsed.ui_zoom = normalize_ui_zoom(parsed.ui_zoom);
    Ok(parsed)
}

pub fn save_settings_to_path(path: &Path, settings: &AppSettings) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create settings directory: {e}"))?;
    }
    let mut normalized = settings.clone();
    normalized.ui_zoom = normalize_ui_zoom(normalized.ui_zoom);
    let payload = serde_json::to_string_pretty(&normalized)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, payload.as_bytes())
        .map_err(|e| format!("Failed to write temporary settings file: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o600);
        fs::set_permissions(&tmp_path, perms)
            .map_err(|e| format!("Failed to set permissions on settings file: {e}"))?;
    }
    fs::rename(&tmp_path, path)
        .map_err(|e| format!("Failed to finalize settings file: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn load_app_settings() -> Result<AppSettings, String> {
    let path = resolve_settings_path()?;
    load_settings_from_path(&path)
}

#[tauri::command]
pub fn save_app_settings(settings: AppSettings) -> Result<(), String> {
    let path = resolve_settings_path()?;
    save_settings_to_path(&path, &settings)
}

#[tauri::command]
pub fn check_files_exist(paths: Vec<String>) -> std::collections::HashMap<String, bool> {
    paths
        .into_iter()
        .map(|p| {
            let exists = Path::new(&p).is_file();
            (p, exists)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_settings_path() -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir()
            .join(format!("qone-settings-test-{nanos}"))
            .join(".config")
            .join("qone")
            .join("settings.json")
    }

    #[test]
    fn returns_defaults_when_settings_file_does_not_exist() {
        let path = unique_temp_settings_path();
        let loaded = load_settings_from_path(&path).unwrap();
        assert_eq!(loaded, AppSettings::default());
    }

    #[test]
    fn saves_and_loads_pdf_display_settings_round_trip() {
        let path = unique_temp_settings_path();
        let custom = AppSettings {
            pdf_display: PdfDisplaySettings {
                theme: "dark".to_string(),
                line_weight_mode: "custom".to_string(),
                custom_line_width: 2.25,
                high_contrast: true,
                show_grid: true,
            },
            drawing_sort_mode: "alpha_desc".to_string(),
            auto_save_enabled: true,
            receive_pre_releases: true,
            auto_download_updates: false,
            language: "zh-CN".to_string(),
            ui_zoom: 1.25,
            mcp: McpSettings::default(),
            saved_servers: Vec::new(),
            recent_projects: Vec::new(),
            prefer_high_performance_gpu: false,
        };
        save_settings_to_path(&path, &custom).unwrap();
        let loaded = load_settings_from_path(&path).unwrap();
        assert_eq!(loaded, custom);
        let _ = fs::remove_dir_all(path.parent().unwrap().parent().unwrap().parent().unwrap());
    }

    #[test]
    fn default_mcp_settings_are_enabled_on_loopback_47891() {
        let defaults = AppSettings::default();
        assert_eq!(
            defaults.mcp,
            McpSettings {
                enabled: true,
                host: "127.0.0.1".to_string(),
                port: 47891,
                api_key: String::new(),
            }
        );
    }

    #[test]
    fn loads_legacy_settings_json_without_mcp_field_using_defaults() {
        let path = unique_temp_settings_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        let legacy_json = r#"{
            "pdfDisplay": {
                "theme": "dark",
                "lineWeightMode": "original",
                "customLineWidth": 1.5,
                "highContrast": false
            },
            "drawingSortMode": "alpha_asc",
            "autoSaveEnabled": true,
            "autoSaveDelaySeconds": 10,
            "receivePreReleases": false
        }"#;
        fs::write(&path, legacy_json).unwrap();
        let loaded = load_settings_from_path(&path).unwrap();
        assert_eq!(loaded.mcp, McpSettings::default());
        assert_eq!(loaded.drawing_sort_mode, "alpha_asc");
        assert!(loaded.auto_save_enabled);
        assert!(loaded.auto_download_updates);
        assert_eq!(loaded.language, "auto");
        assert_eq!(loaded.ui_zoom, DEFAULT_UI_ZOOM);
        let _ = fs::remove_dir_all(path.parent().unwrap().parent().unwrap().parent().unwrap());
    }

    #[test]
    fn normalizes_out_of_range_and_non_finite_ui_zoom() {
        assert_eq!(normalize_ui_zoom(f64::NAN), DEFAULT_UI_ZOOM);
        assert_eq!(normalize_ui_zoom(f64::INFINITY), DEFAULT_UI_ZOOM);
        assert_eq!(normalize_ui_zoom(0.1), MIN_UI_ZOOM);
        assert_eq!(normalize_ui_zoom(3.5), MAX_UI_ZOOM);
        assert_eq!(normalize_ui_zoom(1.1000000000000003), 1.1);
    }

    #[test]
    fn saves_and_loads_normalized_ui_zoom_round_trip() {
        let path = unique_temp_settings_path();
        let mut custom = AppSettings::default();
        custom.ui_zoom = 2.75;
        save_settings_to_path(&path, &custom).unwrap();
        let loaded = load_settings_from_path(&path).unwrap();
        assert_eq!(loaded.ui_zoom, MAX_UI_ZOOM);
        let _ = fs::remove_dir_all(path.parent().unwrap().parent().unwrap().parent().unwrap());
    }

    #[test]
    fn saves_and_loads_mcp_settings_round_trip_with_private_permissions() {
        let path = unique_temp_settings_path();
        let mut custom = AppSettings::default();
        custom.mcp = McpSettings {
            enabled: false,
            host: "0.0.0.0".to_string(),
            port: 48000,
            api_key: "secret-test-key-123".to_string(),
        };
        save_settings_to_path(&path, &custom).unwrap();
        let loaded = load_settings_from_path(&path).unwrap();
        assert_eq!(loaded.mcp, custom.mcp);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }

        let _ = fs::remove_dir_all(path.parent().unwrap().parent().unwrap().parent().unwrap());
    }

    #[test]
    fn saves_and_loads_saved_servers_round_trip() {
        let path = unique_temp_settings_path();
        let mut custom = AppSettings::default();
        custom.saved_servers = vec![SavedServerConnection {
            id: "srv-1".to_string(),
            label: "Lab Server".to_string(),
            url: "http://192.168.1.50:8742".to_string(),
            pinned_fingerprint: Some("SHA256:abcd".to_string()),
            last_username: Some("alice".to_string()),
        }];
        save_settings_to_path(&path, &custom).unwrap();
        let loaded = load_settings_from_path(&path).unwrap();
        assert_eq!(loaded.saved_servers, custom.saved_servers);
        assert!(!loaded.prefer_high_performance_gpu);

        custom.prefer_high_performance_gpu = true;
        save_settings_to_path(&path, &custom).unwrap();
        let loaded_gpu = load_settings_from_path(&path).unwrap();
        assert!(loaded_gpu.prefer_high_performance_gpu);

        let _ = fs::remove_dir_all(path.parent().unwrap().parent().unwrap().parent().unwrap());
    }

    #[test]
    fn saves_and_loads_recent_projects_round_trip() {
        let path = unique_temp_settings_path();
        let mut custom = AppSettings::default();
        custom.recent_projects = vec![
            RecentProjectEntry {
                id: "local:/tmp/demo.qone".to_string(),
                kind: "local".to_string(),
                name: "Demo Project".to_string(),
                last_opened_at: "2026-12-22T09:00:00Z".to_string(),
                file_path: Some("/tmp/demo.qone".to_string()),
                server_id: None,
                server_label: None,
                server_url: None,
                project_id: None,
            },
            RecentProjectEntry {
                id: "remote:srv-1:proj-1".to_string(),
                kind: "remote".to_string(),
                name: "Remote Project".to_string(),
                last_opened_at: "2026-12-22T08:30:00Z".to_string(),
                file_path: None,
                server_id: Some("srv-1".to_string()),
                server_label: Some("Lab Server".to_string()),
                server_url: Some("http://192.168.1.50:8742".to_string()),
                project_id: Some("proj-1".to_string()),
            },
        ];
        save_settings_to_path(&path, &custom).unwrap();
        let loaded = load_settings_from_path(&path).unwrap();
        assert_eq!(loaded.recent_projects, custom.recent_projects);
        let _ = fs::remove_dir_all(path.parent().unwrap().parent().unwrap().parent().unwrap());
    }

    #[test]
    fn check_files_exist_reports_existing_and_missing_files() {
        let path = unique_temp_settings_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(&path, b"{}").unwrap();
        let existing_str = path.to_string_lossy().to_string();
        let missing_str = path
            .with_file_name("does-not-exist.qone")
            .to_string_lossy()
            .to_string();
        let result = check_files_exist(vec![existing_str.clone(), missing_str.clone()]);
        assert_eq!(result.get(&existing_str), Some(&true));
        assert_eq!(result.get(&missing_str), Some(&false));
        let _ = fs::remove_dir_all(path.parent().unwrap().parent().unwrap().parent().unwrap());
    }
}
