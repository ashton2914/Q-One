use keyring::{Entry, Error as KeyringError};

const SERVICE_NAME: &str = "com.q-one.desktop.server-session";

#[tauri::command]
pub fn save_server_session_token(server_id: String, token: String) -> Result<(), String> {
    let id = server_id.trim();
    if id.is_empty() {
        return Err("Server ID cannot be empty.".to_string());
    }
    let entry = Entry::new(SERVICE_NAME, id).map_err(|e| e.to_string())?;
    entry.set_password(&token).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_server_session_token(server_id: String) -> Result<Option<String>, String> {
    let id = server_id.trim();
    if id.is_empty() {
        return Ok(None);
    }
    let entry = Entry::new(SERVICE_NAME, id).map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(pw) => Ok(Some(pw)),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn delete_server_session_token(server_id: String) -> Result<(), String> {
    let id = server_id.trim();
    if id.is_empty() {
        return Ok(());
    }
    let entry = Entry::new(SERVICE_NAME, id).map_err(|e| e.to_string())?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
