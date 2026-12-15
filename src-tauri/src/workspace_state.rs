use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use tempfile::NamedTempFile;

fn project_key_hex(project_key: &str) -> String {
    let mut h1: u64 = 0xcbf29ce484222325;
    let mut h2: u64 = 0xaf63bd4c8601b7df;
    for &b in project_key.as_bytes() {
        h1 ^= b as u64;
        h1 = h1.wrapping_mul(0x100000001b3);
        h2 ^= (b as u64).wrapping_add(0x9e);
        h2 = h2.wrapping_mul(0x100000001b3);
    }
    format!("{h1:016x}{h2:016x}")
}

/// Resolves the OS-standard per-machine local state directory, kept strictly separate
/// from `~/.config/qone/settings.json` and `.qone` archives.
pub fn workspace_state_dir() -> PathBuf {
    if let Some(override_dir) = std::env::var_os("QONE_WORKSPACE_STATE_DIR") {
        if !override_dir.is_empty() {
            return PathBuf::from(override_dir);
        }
    }
    #[cfg(target_os = "macos")]
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home)
            .join("Library")
            .join("Application Support")
            .join("Q-One")
            .join("workspace-state");
    }
    #[cfg(target_os = "windows")]
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(local).join("Q-One").join("workspace-state");
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        if let Some(xdg) = std::env::var_os("XDG_STATE_HOME") {
            if !xdg.is_empty() {
                return PathBuf::from(xdg).join("qone").join("workspace-state");
            }
        }
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home)
                .join(".local")
                .join("state")
                .join("qone")
                .join("workspace-state");
        }
    }
    std::env::temp_dir().join("qone-workspace-state")
}

fn state_file_path(dir: &Path, project_key: &str) -> PathBuf {
    dir.join(format!("{}.json", project_key_hex(project_key)))
}

pub fn load_workspace_state_inner(dir: &Path, project_key: &str) -> Result<Option<Value>, String> {
    let trimmed = project_key.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let path = state_file_path(dir, trimmed);
    if !path.exists() {
        return Ok(None);
    }
    let text = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read workspace state '{}': {e}", path.display()))?;
    let val: Value = serde_json::from_str(&text)
        .map_err(|e| format!("Failed to parse workspace state '{}': {e}", path.display()))?;
    Ok(Some(val))
}

pub fn save_workspace_state_inner(
    dir: &Path,
    project_key: &str,
    state: &Value,
) -> Result<(), String> {
    let trimmed = project_key.trim();
    if trimmed.is_empty() {
        return Err("Workspace state project key cannot be empty.".to_string());
    }
    fs::create_dir_all(dir)
        .map_err(|e| format!("Failed to create workspace state dir '{}': {e}", dir.display()))?;
    let target = state_file_path(dir, trimmed);
    let json_bytes = serde_json::to_vec_pretty(state)
        .map_err(|e| format!("Failed to serialize workspace state: {e}"))?;
    let mut tmp = NamedTempFile::new_in(dir)
        .map_err(|e| format!("Failed to create temp workspace state file: {e}"))?;
    tmp.write_all(&json_bytes)
        .map_err(|e| format!("Failed to write temp workspace state file: {e}"))?;
    tmp.persist(&target)
        .map_err(|e| format!("Failed to persist workspace state '{}': {}", target.display(), e.error))?;
    Ok(())
}

#[tauri::command]
pub fn load_workspace_state(project_key: String) -> Result<Option<Value>, String> {
    load_workspace_state_inner(&workspace_state_dir(), &project_key)
}

#[tauri::command]
pub fn save_workspace_state(project_key: String, state: Value) -> Result<(), String> {
    save_workspace_state_inner(&workspace_state_dir(), &project_key, &state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    #[test]
    fn missing_key_returns_none_and_roundtrips_isolated_keys() {
        let dir = tempdir().unwrap();
        assert_eq!(load_workspace_state_inner(dir.path(), "local:p1").unwrap(), None);

        let local_val = json!({ "activeModule": "drawing", "activePartId": "part-1" });
        let remote_val = json!({ "activeModule": "measurement", "activePartId": "part-2" });

        save_workspace_state_inner(dir.path(), "local:p1", &local_val).unwrap();
        save_workspace_state_inner(dir.path(), "remote:fp1:p1", &remote_val).unwrap();

        assert_eq!(
            load_workspace_state_inner(dir.path(), "local:p1").unwrap(),
            Some(local_val)
        );
        assert_eq!(
            load_workspace_state_inner(dir.path(), "remote:fp1:p1").unwrap(),
            Some(remote_val)
        );

        let updated = json!({ "activeModule": "metrology", "activePartId": "part-3" });
        save_workspace_state_inner(dir.path(), "local:p1", &updated).unwrap();
        assert_eq!(
            load_workspace_state_inner(dir.path(), "local:p1").unwrap(),
            Some(updated)
        );
    }
}
