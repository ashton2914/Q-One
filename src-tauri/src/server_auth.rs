use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use keyring::{Entry, Error as KeyringError};

const SERVICE_NAME: &str = "com.q-one.desktop.server-session";
const VAULT_ACCOUNT: &str = "sessions-vault";

static SESSION_CACHE: OnceLock<Mutex<Option<HashMap<String, String>>>> = OnceLock::new();

fn cache_mutex() -> &'static Mutex<Option<HashMap<String, String>>> {
    SESSION_CACHE.get_or_init(|| Mutex::new(None))
}

fn decode_vault_json(raw: &str) -> HashMap<String, String> {
    serde_json::from_str::<HashMap<String, String>>(raw).unwrap_or_default()
}

fn encode_vault_json(map: &HashMap<String, String>) -> Result<String, String> {
    serde_json::to_string(map).map_err(|e| e.to_string())
}

fn read_vault_from_keyring() -> Result<HashMap<String, String>, String> {
    let entry = Entry::new(SERVICE_NAME, VAULT_ACCOUNT).map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(raw) => Ok(decode_vault_json(&raw)),
        Err(KeyringError::NoEntry) => Ok(HashMap::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn write_vault_to_keyring(map: &HashMap<String, String>) -> Result<(), String> {
    let entry = Entry::new(SERVICE_NAME, VAULT_ACCOUNT).map_err(|e| e.to_string())?;
    let json = encode_vault_json(map)?;
    entry.set_password(&json).map_err(|e| e.to_string())
}

fn ensure_vault_loaded<'a>(
    guard: &'a mut Option<HashMap<String, String>>,
) -> Result<&'a mut HashMap<String, String>, String> {
    if guard.is_none() {
        let loaded = read_vault_from_keyring()?;
        *guard = Some(loaded);
    }
    Ok(guard.as_mut().expect("vault initialized"))
}

#[tauri::command]
pub fn save_server_session_token(server_id: String, token: String) -> Result<(), String> {
    let id = server_id.trim();
    if id.is_empty() {
        return Err("Server ID cannot be empty.".to_string());
    }
    let mut guard = cache_mutex()
        .lock()
        .map_err(|_| "Session cache lock poisoned.".to_string())?;
    let map = ensure_vault_loaded(&mut guard)?;
    if map.get(id).is_some_and(|existing| existing == &token) {
        return Ok(());
    }
    map.insert(id.to_string(), token);
    write_vault_to_keyring(map)
}

#[tauri::command]
pub fn load_server_session_token(server_id: String) -> Result<Option<String>, String> {
    let id = server_id.trim();
    if id.is_empty() {
        return Ok(None);
    }
    let mut guard = cache_mutex()
        .lock()
        .map_err(|_| "Session cache lock poisoned.".to_string())?;
    let map = ensure_vault_loaded(&mut guard)?;
    Ok(map.get(id).cloned())
}

#[tauri::command]
pub fn delete_server_session_token(server_id: String) -> Result<(), String> {
    let id = server_id.trim();
    if id.is_empty() {
        return Ok(());
    }
    let mut guard = cache_mutex()
        .lock()
        .map_err(|_| "Session cache lock poisoned.".to_string())?;
    let map = ensure_vault_loaded(&mut guard)?;
    if map.remove(id).is_some() {
        write_vault_to_keyring(map)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vault_json_roundtrip_and_malformed_fallback() {
        let mut map = HashMap::new();
        map.insert("srv-1".to_string(), "tok-abc".to_string());
        map.insert("srv-2".to_string(), "tok-xyz".to_string());

        let encoded = encode_vault_json(&map).unwrap();
        let decoded = decode_vault_json(&encoded);
        assert_eq!(decoded.get("srv-1").map(String::as_str), Some("tok-abc"));
        assert_eq!(decoded.get("srv-2").map(String::as_str), Some("tok-xyz"));

        assert!(decode_vault_json("not-valid-json").is_empty());
    }
}
