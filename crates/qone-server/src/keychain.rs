use crate::db::Db;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64URL;
use base64::Engine;
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use chrono::Utc;
use rand::RngCore;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::sync::RwLock;
use uuid::Uuid;

const WRAP_M_COST: u32 = 16_384;
const WRAP_T_COST: u32 = 2;
const WRAP_P_COST: u32 = 1;

#[derive(Default)]
pub struct KeychainState {
    smk: RwLock<Option<[u8; 32]>>,
}

impl KeychainState {
    pub fn is_unlocked(&self) -> bool {
        self.smk.read().map(|g| g.is_some()).unwrap_or(false)
    }

    pub fn get_smk(&self) -> Result<[u8; 32], String> {
        self.smk
            .read()
            .map_err(|_| "Keychain lock poisoned".to_string())?
            .ok_or_else(|| "503 ServerLocked: Server Master Key is locked.".to_string())
    }

    pub fn set_smk(&self, smk: [u8; 32]) -> Result<(), String> {
        let mut g = self
            .smk
            .write()
            .map_err(|_| "Keychain lock poisoned".to_string())?;
        *g = Some(smk);
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub display_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminSummary {
    pub id: String,
    pub username: String,
    pub created_at: String,
}

pub fn hash_password(password: &str) -> Result<String, String> {
    if password.trim().is_empty() {
        return Err("Password cannot be empty.".to_string());
    }
    let salt = SaltString::generate(&mut rand::thread_rng());
    let params = Params::new(WRAP_M_COST, WRAP_T_COST, WRAP_P_COST, None)
        .map_err(|e| format!("Argon2 params error: {e}"))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    argon2
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| format!("Password hashing failed: {e}"))
}

pub fn verify_password(password: &str, phc_hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(phc_hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn smk_encrypt(smk: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>, String> {
    let mut nonce = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce);
    let cipher = ChaCha20Poly1305::new(smk.into());
    let ct = cipher
        .encrypt(Nonce::from_slice(&nonce), plaintext)
        .map_err(|e| format!("SMK encryption failed: {e}"))?;
    let mut out = Vec::with_capacity(12 + ct.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(out)
}

pub fn smk_decrypt(smk: &[u8; 32], blob: &[u8]) -> Result<Vec<u8>, String> {
    if blob.len() < 12 + 16 {
        return Err("Corrupted SMK-encrypted blob.".to_string());
    }
    let cipher = ChaCha20Poly1305::new(smk.into());
    cipher
        .decrypt(Nonce::from_slice(&blob[..12]), &blob[12..])
        .map_err(|_| "SMK decryption failed.".to_string())
}

fn derive_kek(
    password: &str,
    salt: &[u8],
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
) -> Result<[u8; 32], String> {
    let params =
        Params::new(m_cost, t_cost, p_cost, Some(32)).map_err(|e| format!("Argon2 error: {e}"))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut kek = [0u8; 32];
    argon2
        .hash_password_into(password.as_bytes(), salt, &mut kek)
        .map_err(|e| format!("KEK derivation failed: {e}"))?;
    Ok(kek)
}

pub fn wrap_smk_for_password(
    smk: &[u8; 32],
    password: &str,
) -> Result<(Vec<u8>, u32, u32, u32, Vec<u8>, Vec<u8>), String> {
    let mut salt = [0u8; 16];
    let mut nonce = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce);
    let kek = derive_kek(password, &salt, WRAP_M_COST, WRAP_T_COST, WRAP_P_COST)?;
    let cipher = ChaCha20Poly1305::new((&kek).into());
    let wrapped = cipher
        .encrypt(Nonce::from_slice(&nonce), smk.as_slice())
        .map_err(|e| format!("SMK wrap failed: {e}"))?;
    Ok((
        salt.to_vec(),
        WRAP_M_COST,
        WRAP_T_COST,
        WRAP_P_COST,
        nonce.to_vec(),
        wrapped,
    ))
}

pub fn unwrap_smk_with_password(
    password: &str,
    salt: &[u8],
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
    nonce: &[u8],
    wrapped_smk: &[u8],
) -> Result<[u8; 32], String> {
    let kek = derive_kek(password, salt, m_cost, t_cost, p_cost)?;
    let cipher = ChaCha20Poly1305::new((&kek).into());
    let plain = cipher
        .decrypt(Nonce::from_slice(nonce), wrapped_smk)
        .map_err(|_| "Incorrect admin password.".to_string())?;
    plain
        .try_into()
        .map_err(|_| "Corrupted wrapped SMK length.".to_string())
}

pub fn has_any_admin(db: &Db) -> Result<bool, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM users WHERE is_server_admin = 1",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(count > 0)
}

pub fn create_admin(
    db: &Db,
    keychain: &KeychainState,
    username: &str,
    display_name: &str,
    password: &str,
) -> Result<String, String> {
    let username = username.trim();
    if username.is_empty() {
        return Err("Username cannot be empty.".to_string());
    }
    let pw_hash = hash_password(password)?;
    let has_admin = has_any_admin(db)?;

    let smk = if !has_admin {
        let mut generated = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut generated);
        generated
    } else {
        keychain.get_smk()?
    };

    let (salt, m, t, p, nonce, wrapped_smk) = wrap_smk_for_password(&smk, password)?;
    let profile = UserProfile {
        display_name: display_name.trim().to_string(),
        email: None,
    };
    let enc_profile = smk_encrypt(
        &smk,
        serde_json::to_vec(&profile)
            .map_err(|e| e.to_string())?
            .as_slice(),
    )?;

    let user_id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    {
        let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO users (id, username, password_hash, is_server_admin, is_active, is_approved, must_change_password, encrypted_profile, created_at)
             VALUES (?1, ?2, ?3, 1, 1, 1, 0, ?4, ?5)",
            params![user_id, username, pw_hash, enc_profile, now],
        )
        .map_err(|e| format!("Failed to insert admin user: {e}"))?;
        tx.execute(
            "INSERT INTO admin_key_wraps (user_id, salt, m_cost, t_cost, p_cost, nonce, wrapped_smk)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![user_id, salt, m, t, p, nonce, wrapped_smk],
        )
        .map_err(|e| format!("Failed to store admin key wrap: {e}"))?;
        tx.commit().map_err(|e| e.to_string())?;
    }

    if !has_admin {
        keychain.set_smk(smk)?;
    }
    Ok(user_id)
}

pub fn setup_initial_admin(
    db: &Db,
    keychain: &KeychainState,
    username: &str,
    display_name: &str,
    password: &str,
) -> Result<String, String> {
    let username = username.trim();
    if username.is_empty() {
        return Err("Username cannot be empty.".to_string());
    }
    let pw_hash = hash_password(password)?;
    let mut smk = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut smk);

    let (salt, m, t, p, nonce, wrapped_smk) = wrap_smk_for_password(&smk, password)?;
    let resolved_display = {
        let d = display_name.trim();
        if d.is_empty() {
            username.to_string()
        } else {
            d.to_string()
        }
    };
    let profile = UserProfile {
        display_name: resolved_display,
        email: None,
    };
    let enc_profile = smk_encrypt(
        &smk,
        serde_json::to_vec(&profile)
            .map_err(|e| e.to_string())?
            .as_slice(),
    )?;

    let user_id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    {
        let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM users WHERE is_server_admin = 1",
                [],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if count > 0 {
            return Err("Initial admin account already exists.".to_string());
        }
        tx.execute(
            "INSERT INTO users (id, username, password_hash, is_server_admin, is_active, is_approved, must_change_password, encrypted_profile, created_at)
             VALUES (?1, ?2, ?3, 1, 1, 1, 0, ?4, ?5)",
            params![user_id, username, pw_hash, enc_profile, now],
        )
        .map_err(|e| format!("Failed to insert admin user: {e}"))?;
        tx.execute(
            "INSERT INTO admin_key_wraps (user_id, salt, m_cost, t_cost, p_cost, nonce, wrapped_smk)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![user_id, salt, m, t, p, nonce, wrapped_smk],
        )
        .map_err(|e| format!("Failed to store admin key wrap: {e}"))?;
        tx.commit().map_err(|e| e.to_string())?;
    }

    keychain.set_smk(smk)?;
    Ok(user_id)
}

pub fn list_admins(db: &Db) -> Result<Vec<AdminSummary>, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut stmt = conn
        .prepare("SELECT id, username, created_at FROM users WHERE is_server_admin = 1 ORDER BY created_at ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(AdminSummary {
                id: r.get(0)?,
                username: r.get(1)?,
                created_at: r.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn remove_admin(db: &Db, username: &str) -> Result<(), String> {
    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let count: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM users WHERE is_server_admin = 1",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if count <= 1 {
        return Err("Cannot remove the last Server Admin.".to_string());
    }
    let deleted = tx
        .execute(
            "DELETE FROM users WHERE username = ?1 AND is_server_admin = 1",
            params![username.trim()],
        )
        .map_err(|e| e.to_string())?;
    if deleted == 0 {
        return Err(format!("Server Admin '{}' not found.", username.trim()));
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn unlock_with_admin_password(
    db: &Db,
    keychain: &KeychainState,
    username: &str,
    password: &str,
) -> Result<[u8; 32], String> {
    let row: Option<(String, Vec<u8>, u32, u32, u32, Vec<u8>, Vec<u8>)> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT u.id, w.salt, w.m_cost, w.t_cost, w.p_cost, w.nonce, w.wrapped_smk
             FROM users u
             JOIN admin_key_wraps w ON w.user_id = u.id
             WHERE u.username = ?1 AND u.is_server_admin = 1 AND u.is_active = 1",
            params![username.trim()],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
    };

    let (_, salt, m, t, p, nonce, wrapped) =
        row.ok_or_else(|| "Invalid admin credentials.".to_string())?;
    let smk = unwrap_smk_with_password(password, &salt, m, t, p, &nonce, &wrapped)?;
    keychain.set_smk(smk)?;
    Ok(smk)
}

pub fn change_admin_password(
    db: &Db,
    keychain: &KeychainState,
    username: &str,
    old_password: &str,
    new_password: &str,
) -> Result<(), String> {
    let smk = unlock_with_admin_password(db, keychain, username, old_password)?;
    let new_hash = hash_password(new_password)?;
    let (salt, m, t, p, nonce, wrapped_smk) = wrap_smk_for_password(&smk, new_password)?;

    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE users SET password_hash = ?1, must_change_password = 0 WHERE username = ?2",
        params![new_hash, username.trim()],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE admin_key_wraps SET salt = ?1, m_cost = ?2, t_cost = ?3, p_cost = ?4, nonce = ?5, wrapped_smk = ?6
         WHERE user_id = (SELECT id FROM users WHERE username = ?7)",
        params![salt, m, t, p, nonce, wrapped_smk, username.trim()],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn promote_user_with_temp_password(
    db: &Db,
    keychain: &KeychainState,
    user_id: &str,
    temp_password: &str,
) -> Result<(), String> {
    let smk = keychain.get_smk()?;
    let temp_hash = hash_password(temp_password)?;
    let (salt, m, t, p, nonce, wrapped_smk) = wrap_smk_for_password(&smk, temp_password)?;

    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let updated = tx
        .execute(
            "UPDATE users SET is_server_admin = 1, password_hash = ?1, must_change_password = 1 WHERE id = ?2",
            params![temp_hash, user_id],
        )
        .map_err(|e| e.to_string())?;
    if updated == 0 {
        return Err("User not found.".to_string());
    }
    tx.execute(
        "INSERT OR REPLACE INTO admin_key_wraps (user_id, salt, m_cost, t_cost, p_cost, nonce, wrapped_smk)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![user_id, salt, m, t, p, nonce, wrapped_smk],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM sessions WHERE user_id = ?1", params![user_id])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn is_encrypted_mode(db: &Db) -> Result<bool, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let flag: i64 = conn
        .query_row("SELECT encrypted_mode FROM server_meta WHERE id = 1", [], |r| {
            r.get(0)
        })
        .map_err(|e| e.to_string())?;
    Ok(flag != 0)
}

pub fn generate_project_qone_password() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    B64URL.encode(bytes)
}

pub fn reveal_project_key(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    requester_is_server_admin: bool,
) -> Result<String, String> {
    if !requester_is_server_admin {
        return Err("Forbidden: only Server Admins can reveal project encryption keys.".to_string());
    }
    let smk = keychain.get_smk()?;
    let enc_pw: Option<Vec<u8>> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT encrypted_qone_password FROM project_keys WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
    };
    let blob = enc_pw.ok_or_else(|| "Project key not found (Encrypted Mode disabled or project missing).".to_string())?;
    let plain = smk_decrypt(&smk, &blob)?;
    String::from_utf8(plain).map_err(|_| "Corrupted project key encoding.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn admin_keychain_lifecycle_and_last_admin_guard() {
        let db = Db::open_in_memory().unwrap();
        let kc = KeychainState::default();

        let id1 = create_admin(&db, &kc, "alice", "Alice", "admin-pw-1").unwrap();
        assert!(kc.is_unlocked());
        let id2 = create_admin(&db, &kc, "bob", "Bob", "admin-pw-2").unwrap();
        assert_ne!(id1, id2);
        assert_eq!(list_admins(&db).unwrap().len(), 2);

        // Fresh keychain can unlock with bob's password
        let kc2 = KeychainState::default();
        assert!(!kc2.is_unlocked());
        assert!(unlock_with_admin_password(&db, &kc2, "bob", "wrong").is_err());
        let smk_a = unlock_with_admin_password(&db, &kc2, "bob", "admin-pw-2").unwrap();
        assert_eq!(smk_a, kc.get_smk().unwrap());

        remove_admin(&db, "bob").unwrap();
        assert!(remove_admin(&db, "alice").is_err());
    }

    #[test]
    fn promote_user_with_temp_password_unwraps_same_smk() {
        let db = Db::open_in_memory().unwrap();
        let kc = KeychainState::default();
        create_admin(&db, &kc, "root", "Root", "root-pw").unwrap();

        let smk = kc.get_smk().unwrap();
        let u_id = Uuid::new_v4().to_string();
        let pw_hash = hash_password("old-user-pw").unwrap();
        {
            let conn = db.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO users (id, username, password_hash, is_server_admin, created_at) VALUES (?1, 'charlie', ?2, 0, ?3)",
                params![u_id, pw_hash, Utc::now().to_rfc3339()],
            )
            .unwrap();
        }

        promote_user_with_temp_password(&db, &kc, &u_id, "temp-123").unwrap();
        let kc2 = KeychainState::default();
        let unwrapped = unlock_with_admin_password(&db, &kc2, "charlie", "temp-123").unwrap();
        assert_eq!(unwrapped, smk);

        change_admin_password(&db, &kc2, "charlie", "temp-123", "charlie-final-pw").unwrap();
        let kc3 = KeychainState::default();
        assert_eq!(
            unlock_with_admin_password(&db, &kc3, "charlie", "charlie-final-pw").unwrap(),
            smk
        );
    }
}
