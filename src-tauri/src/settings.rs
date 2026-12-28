use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::Emitter;

pub const RECENT_PROJECTS_UPDATED_EVENT: &str = "qone://recent-projects-updated";
pub const MAX_RECENT_PROJECTS: usize = 20;

static SETTINGS_IO_LOCK: Mutex<()> = Mutex::new(());
static SETTINGS_TMP_SEQ: AtomicU64 = AtomicU64::new(0);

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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GeometryDisplaySettings {
    pub theme: String,
    pub background_style: String,
}

impl Default for GeometryDisplaySettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            background_style: "solid".to_string(),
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
    #[serde(default)]
    pub geometry_display: GeometryDisplaySettings,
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
            geometry_display: GeometryDisplaySettings::default(),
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
    let tmp_seq = SETTINGS_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!(
        "{}.{}.{}.tmp",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("settings.json"),
        std::process::id(),
        tmp_seq
    );
    let tmp_path = path.with_file_name(tmp_name);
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

fn normalize_timestamp_key(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Some(without_z) = trimmed.strip_suffix('Z') {
        if let Some((date_time, frac)) = without_z.split_once('.') {
            let digits: String = frac.chars().take_while(|c| c.is_ascii_digit()).collect();
            return format!("{date_time}.{digits:0<9}Z");
        }
        return format!("{without_z}.000000000Z");
    }
    trimmed.to_string()
}

fn normalize_recent_project_entry(entry: &RecentProjectEntry) -> Option<RecentProjectEntry> {
    let kind = entry.kind.trim();
    let name = entry.name.trim();
    let last_opened_at = entry.last_opened_at.trim().to_string();

    match kind {
        "local" => {
            let file_path = entry.file_path.as_deref()?.trim();
            if file_path.is_empty() {
                return None;
            }
            let fallback_name = file_path
                .rsplit(['/', '\\'])
                .find(|s| !s.is_empty())
                .unwrap_or(file_path);
            Some(RecentProjectEntry {
                id: format!("local:{file_path}"),
                kind: "local".to_string(),
                name: if name.is_empty() {
                    fallback_name.to_string()
                } else {
                    name.to_string()
                },
                last_opened_at,
                file_path: Some(file_path.to_string()),
                server_id: None,
                server_label: None,
                server_url: None,
                project_id: None,
            })
        }
        "remote" => {
            let server_id = entry.server_id.as_deref()?.trim();
            let project_id = entry.project_id.as_deref()?.trim();
            if server_id.is_empty() || project_id.is_empty() {
                return None;
            }
            let server_label = entry
                .server_label
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let server_url = entry
                .server_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            Some(RecentProjectEntry {
                id: format!("remote:{server_id}:{project_id}"),
                kind: "remote".to_string(),
                name: if name.is_empty() {
                    project_id.to_string()
                } else {
                    name.to_string()
                },
                last_opened_at,
                file_path: None,
                server_id: Some(server_id.to_string()),
                server_label,
                server_url,
                project_id: Some(project_id.to_string()),
            })
        }
        _ => None,
    }
}

fn normalize_recent_project_list(entries: &[RecentProjectEntry]) -> Vec<RecentProjectEntry> {
    let mut by_id: HashMap<String, RecentProjectEntry> = HashMap::new();
    for raw in entries {
        let Some(entry) = normalize_recent_project_entry(raw) else {
            continue;
        };
        let replace = match by_id.get(&entry.id) {
            None => true,
            Some(existing) => {
                normalize_timestamp_key(&entry.last_opened_at)
                    >= normalize_timestamp_key(&existing.last_opened_at)
            }
        };
        if replace {
            by_id.insert(entry.id.clone(), entry);
        }
    }
    let mut result: Vec<RecentProjectEntry> = by_id.into_values().collect();
    result.sort_by(|a, b| {
        normalize_timestamp_key(&b.last_opened_at)
            .cmp(&normalize_timestamp_key(&a.last_opened_at))
            .then_with(|| a.id.cmp(&b.id))
    });
    result.truncate(MAX_RECENT_PROJECTS);
    result
}

pub fn upsert_recent_project_in_list(
    list: &[RecentProjectEntry],
    entry: RecentProjectEntry,
) -> Vec<RecentProjectEntry> {
    let mut combined = Vec::with_capacity(list.len() + 1);
    combined.extend_from_slice(list);
    combined.push(entry);
    normalize_recent_project_list(&combined)
}

pub fn remove_recent_project_from_list(
    list: &[RecentProjectEntry],
    id: &str,
) -> Vec<RecentProjectEntry> {
    let target = id.trim();
    list.iter()
        .filter(|entry| entry.id != target)
        .cloned()
        .collect()
}

#[tauri::command]
pub fn load_app_settings() -> Result<AppSettings, String> {
    let _guard = SETTINGS_IO_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = resolve_settings_path()?;
    load_settings_from_path(&path)
}

#[tauri::command]
pub fn save_app_settings(settings: AppSettings) -> Result<(), String> {
    let _guard = SETTINGS_IO_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = resolve_settings_path()?;
    save_settings_to_path(&path, &settings)
}

#[tauri::command]
pub fn upsert_recent_project(
    app: tauri::AppHandle,
    entry: RecentProjectEntry,
) -> Result<Vec<RecentProjectEntry>, String> {
    let next_recent = {
        let _guard = SETTINGS_IO_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let path = resolve_settings_path()?;
        let mut settings = load_settings_from_path(&path)?;
        let next = upsert_recent_project_in_list(&settings.recent_projects, entry);
        settings.recent_projects = next.clone();
        save_settings_to_path(&path, &settings)?;
        next
    };
    let _ = app.emit(RECENT_PROJECTS_UPDATED_EVENT, &next_recent);
    Ok(next_recent)
}

#[tauri::command]
pub fn remove_recent_project(
    app: tauri::AppHandle,
    id: String,
) -> Result<Vec<RecentProjectEntry>, String> {
    let next_recent = {
        let _guard = SETTINGS_IO_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let path = resolve_settings_path()?;
        let mut settings = load_settings_from_path(&path)?;
        let next = remove_recent_project_from_list(&settings.recent_projects, &id);
        settings.recent_projects = next.clone();
        save_settings_to_path(&path, &settings)?;
        next
    };
    let _ = app.emit(RECENT_PROJECTS_UPDATED_EVENT, &next_recent);
    Ok(next_recent)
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
            geometry_display: GeometryDisplaySettings {
                theme: "light".to_string(),
                background_style: "grid".to_string(),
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

    #[test]
    fn upsert_recent_project_in_list_normalizes_deduplicates_sorts_and_caps() {
        let mut list = Vec::new();
        for i in 0..22 {
            let entry = RecentProjectEntry {
                id: format!("stale-id-{i}"),
                kind: "local".to_string(),
                name: format!("Project {i}"),
                last_opened_at: format!("2026-12-01T00:00:{i:02}Z"),
                file_path: Some(format!("/tmp/project-{i}.qone")),
                ..RecentProjectEntry::default()
            };
            list = upsert_recent_project_in_list(&list, entry);
        }

        assert_eq!(list.len(), MAX_RECENT_PROJECTS);
        assert_eq!(list[0].id, "local:/tmp/project-21.qone");
        assert_eq!(list[MAX_RECENT_PROJECTS - 1].id, "local:/tmp/project-2.qone");

        // Re-opening an existing local project updates its name/timestamp and moves it to front
        let updated = RecentProjectEntry {
            id: "ignored-custom-id".to_string(),
            kind: "local".to_string(),
            name: "  Project 10 Updated  ".to_string(),
            last_opened_at: "2026-12-22T09:00:00.500Z".to_string(),
            file_path: Some(" /tmp/project-10.qone ".to_string()),
            ..RecentProjectEntry::default()
        };
        list = upsert_recent_project_in_list(&list, updated);
        assert_eq!(list.len(), MAX_RECENT_PROJECTS);
        assert_eq!(list[0].id, "local:/tmp/project-10.qone");
        assert_eq!(list[0].name, "Project 10 Updated");
        assert_eq!(
            list.iter()
                .filter(|e| e.id == "local:/tmp/project-10.qone")
                .count(),
            1
        );

        // Invalid entry (empty file_path) is ignored without corrupting the list
        let invalid = RecentProjectEntry {
            kind: "local".to_string(),
            name: "Invalid".to_string(),
            file_path: Some("   ".to_string()),
            ..RecentProjectEntry::default()
        };
        let after_invalid = upsert_recent_project_in_list(&list, invalid);
        assert_eq!(after_invalid, list);
    }

    #[test]
    fn remove_recent_project_from_list_removes_matching_entry() {
        let remote = RecentProjectEntry {
            id: "remote:srv-1:proj-1".to_string(),
            kind: "remote".to_string(),
            name: "Remote".to_string(),
            last_opened_at: "2026-12-22T08:00:00Z".to_string(),
            server_id: Some("srv-1".to_string()),
            project_id: Some("proj-1".to_string()),
            ..RecentProjectEntry::default()
        };
        let local = RecentProjectEntry {
            id: "local:/tmp/a.qone".to_string(),
            kind: "local".to_string(),
            name: "Local".to_string(),
            last_opened_at: "2026-12-22T09:00:00Z".to_string(),
            file_path: Some("/tmp/a.qone".to_string()),
            ..RecentProjectEntry::default()
        };
        let list = vec![local.clone(), remote];
        let next = remove_recent_project_from_list(&list, "remote:srv-1:proj-1");
        assert_eq!(next, vec![local]);
    }
}
