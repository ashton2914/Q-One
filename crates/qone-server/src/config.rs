use ed25519_dalek::SigningKey;
use qone_core::transport::server_identity_fingerprint;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ServerConfig {
    pub host: String,
    pub port: u16,
    pub data_dir: PathBuf,
    #[serde(default = "default_registration_policy")]
    pub registration_policy: String,
    #[serde(default)]
    pub auto_backup_enabled: bool,
    #[serde(default = "default_auto_backup_interval_hours")]
    pub auto_backup_interval_hours: u32,
    #[serde(default = "default_auto_backup_retain_count")]
    pub auto_backup_retain_count: u32,
    #[serde(default = "default_auto_backup_include_projects")]
    pub auto_backup_include_projects: bool,
}

fn default_registration_policy() -> String {
    "admin_only".to_string()
}

fn default_auto_backup_interval_hours() -> u32 {
    24
}

fn default_auto_backup_retain_count() -> u32 {
    7
}

fn default_auto_backup_include_projects() -> bool {
    true
}

impl ServerConfig {
    pub fn default_for_dir(data_dir: &Path) -> Self {
        Self {
            host: "127.0.0.1".to_string(),
            port: 7480,
            data_dir: data_dir.to_path_buf(),
            registration_policy: default_registration_policy(),
            auto_backup_enabled: false,
            auto_backup_interval_hours: default_auto_backup_interval_hours(),
            auto_backup_retain_count: default_auto_backup_retain_count(),
            auto_backup_include_projects: default_auto_backup_include_projects(),
        }
    }
}

pub fn default_config_path(data_dir: &Path) -> PathBuf {
    data_dir.join("config.json")
}

pub fn identity_key_path(data_dir: &Path) -> PathBuf {
    data_dir.join("server_identity.key")
}

pub fn load_or_init_config(config_path: &Path, data_dir: &Path) -> Result<ServerConfig, String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("Failed to create data directory '{}': {e}", data_dir.display()))?;
    fs::create_dir_all(data_dir.join("projects")).map_err(|e| {
        format!(
            "Failed to create projects directory '{}': {e}",
            data_dir.join("projects").display()
        )
    })?;

    if config_path.exists() {
        let text = fs::read_to_string(config_path)
            .map_err(|e| format!("Failed to read config '{}': {e}", config_path.display()))?;
        let cfg: ServerConfig = serde_json::from_str(&text)
            .map_err(|e| format!("Invalid config JSON '{}': {e}", config_path.display()))?;
        return Ok(cfg);
    }

    let cfg = ServerConfig::default_for_dir(data_dir);
    save_config(config_path, &cfg)?;
    Ok(cfg)
}

pub fn save_config(config_path: &Path, cfg: &ServerConfig) -> Result<(), String> {
    if let Some(parent) = config_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create config parent dir: {e}"))?;
    }
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Failed to serialize config: {e}"))?;
    fs::write(config_path, format!("{json}\n"))
        .map_err(|e| format!("Failed to write config '{}': {e}", config_path.display()))?;
    Ok(())
}

pub fn load_or_create_identity_key(data_dir: &Path) -> Result<(SigningKey, String), String> {
    let key_path = identity_key_path(data_dir);
    if key_path.exists() {
        let bytes = fs::read(&key_path)
            .map_err(|e| format!("Failed to read identity key '{}': {e}", key_path.display()))?;
        let arr: [u8; 32] = bytes
            .try_into()
            .map_err(|_| "Invalid server_identity.key length (expected 32 bytes)".to_string())?;
        let sk = SigningKey::from_bytes(&arr);
        let fp = server_identity_fingerprint(&sk.verifying_key().to_bytes());
        return Ok((sk, fp));
    }

    let sk = SigningKey::generate(&mut rand::thread_rng());
    fs::write(&key_path, sk.to_bytes())
        .map_err(|e| format!("Failed to write identity key '{}': {e}", key_path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&key_path, fs::Permissions::from_mode(0o600));
    }
    let fp = server_identity_fingerprint(&sk.verifying_key().to_bytes());
    Ok((sk, fp))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn init_creates_config_and_reuses_persistent_identity_key() {
        let dir = tempdir().unwrap();
        let cfg_path = default_config_path(dir.path());
        let mut cfg = load_or_init_config(&cfg_path, dir.path()).unwrap();
        assert_eq!(cfg.host, "127.0.0.1");
        assert_eq!(cfg.port, 7480);

        cfg.host = "0.0.0.0".to_string();
        cfg.port = 8443;
        save_config(&cfg_path, &cfg).unwrap();
        let reloaded = load_or_init_config(&cfg_path, dir.path()).unwrap();
        assert_eq!(reloaded.host, "0.0.0.0");
        assert_eq!(reloaded.port, 8443);

        let (_, fp1) = load_or_create_identity_key(dir.path()).unwrap();
        let (_, fp2) = load_or_create_identity_key(dir.path()).unwrap();
        assert_eq!(fp1, fp2);
        assert!(fp1.starts_with("SHA256:"));
    }
}
