use crate::db::Db;
use crate::keychain::{
    change_admin_password, hash_password, smk_decrypt, smk_encrypt, unlock_with_admin_password,
    verify_password, wrap_smk_for_password, KeychainState, UserProfile,
};
use chrono::{Duration, Utc};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthenticatedUser {
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub is_server_admin: bool,
    pub must_change_password: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginResult {
    pub token: String,
    pub user: AuthenticatedUser,
}

pub fn create_user(
    db: &Db,
    keychain: &KeychainState,
    username: &str,
    display_name: &str,
    email: Option<&str>,
    password: &str,
    is_approved: bool,
) -> Result<String, String> {
    let username = username.trim();
    if username.is_empty() {
        return Err("Username cannot be empty.".to_string());
    }
    let smk = keychain.get_smk()?;
    let pw_hash = hash_password(password)?;
    let profile = UserProfile {
        display_name: display_name.trim().to_string(),
        email: email.map(|e| e.trim().to_string()).filter(|e| !e.is_empty()),
    };
    let enc_profile = smk_encrypt(
        &smk,
        serde_json::to_vec(&profile)
            .map_err(|e| e.to_string())?
            .as_slice(),
    )?;

    let user_id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "INSERT INTO users (id, username, password_hash, is_server_admin, is_active, is_approved, must_change_password, encrypted_profile, created_at)
         VALUES (?1, ?2, ?3, 0, 1, ?4, 0, ?5, ?6)",
        params![user_id, username, pw_hash, is_approved as i64, enc_profile, now],
    )
    .map_err(|e| format!("Failed to create user: {e}"))?;
    Ok(user_id)
}

pub fn register_user(
    db: &Db,
    keychain: &KeychainState,
    username: &str,
    display_name: &str,
    password: &str,
) -> Result<(String, bool), String> {
    let policy: String = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT registration_policy FROM server_meta WHERE id = 1",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?
    };
    match policy.as_str() {
        "admin_only" => Err("Self-registration is disabled on this server.".to_string()),
        "approval_required" => {
            let id = create_user(db, keychain, username, display_name, None, password, false)?;
            Ok((id, false))
        }
        "auto_approve" => {
            let id = create_user(db, keychain, username, display_name, None, password, true)?;
            Ok((id, true))
        }
        other => Err(format!("Unknown registration policy '{other}'")),
    }
}

pub fn authenticate_user(
    db: &Db,
    keychain: &KeychainState,
    username: &str,
    password: &str,
) -> Result<LoginResult, String> {
    let smk = keychain.get_smk()?;
    let row: Option<(String, String, String, bool, bool, bool, bool, Option<Vec<u8>>)> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT id, username, password_hash, is_server_admin, is_active, is_approved, must_change_password, encrypted_profile
             FROM users WHERE username = ?1",
            params![username.trim()],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get::<_, i64>(3)? != 0,
                    r.get::<_, i64>(4)? != 0,
                    r.get::<_, i64>(5)? != 0,
                    r.get::<_, i64>(6)? != 0,
                    r.get(7)?,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
    };

    let (user_id, uname, pw_hash, is_admin, is_active, is_approved, must_change, enc_profile) =
        row.ok_or_else(|| "Invalid username or password.".to_string())?;

    if !verify_password(password, &pw_hash) {
        return Err("Invalid username or password.".to_string());
    }
    if !is_active {
        return Err("User account is disabled.".to_string());
    }
    if !is_approved {
        return Err("User account is pending administrator approval.".to_string());
    }
    if is_admin {
        let _ = unlock_with_admin_password(db, keychain, &uname, password);
    }

    let display_name = match enc_profile {
        Some(blob) => {
            let bytes = smk_decrypt(&smk, &blob)?;
            serde_json::from_slice::<UserProfile>(&bytes)
                .map(|p| p.display_name)
                .unwrap_or_else(|_| uname.clone())
        }
        None => uname.clone(),
    };

    let token = Uuid::new_v4().to_string();
    let now = Utc::now();
    let expires = now + Duration::days(7);
    {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)",
            params![token, user_id, now.to_rfc3339(), expires.to_rfc3339()],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(LoginResult {
        token,
        user: AuthenticatedUser {
            user_id,
            username: uname,
            display_name,
            is_server_admin: is_admin,
            must_change_password: must_change,
        },
    })
}

pub fn verify_session_token(
    db: &Db,
    keychain: &KeychainState,
    token: &str,
) -> Result<AuthenticatedUser, String> {
    let smk = keychain.get_smk()?;
    let now = Utc::now().to_rfc3339();
    let row: Option<(String, String, bool, bool, bool, bool, Option<Vec<u8>>, String)> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT u.id, u.username, u.is_server_admin, u.is_active, u.is_approved, u.must_change_password, u.encrypted_profile, s.expires_at
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.token = ?1",
            params![token],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get::<_, i64>(2)? != 0,
                    r.get::<_, i64>(3)? != 0,
                    r.get::<_, i64>(4)? != 0,
                    r.get::<_, i64>(5)? != 0,
                    r.get(6)?,
                    r.get(7)?,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
    };

    let (user_id, uname, is_admin, is_active, is_approved, must_change, enc_profile, expires_at) =
        row.ok_or_else(|| "Unauthorized: invalid session token.".to_string())?;
    if !is_active || !is_approved || expires_at < now {
        return Err("Unauthorized: session expired or user inactive.".to_string());
    }
    let display_name = match enc_profile {
        Some(blob) => smk_decrypt(&smk, &blob)
            .ok()
            .and_then(|b| serde_json::from_slice::<UserProfile>(&b).ok())
            .map(|p| p.display_name)
            .unwrap_or_else(|| uname.clone()),
        None => uname.clone(),
    };
    Ok(AuthenticatedUser {
        user_id,
        username: uname,
        display_name,
        is_server_admin: is_admin,
        must_change_password: must_change,
    })
}

pub fn complete_password_change(
    db: &Db,
    keychain: &KeychainState,
    user: &AuthenticatedUser,
    old_password: &str,
    new_password: &str,
) -> Result<(), String> {
    if user.is_server_admin {
        return change_admin_password(db, keychain, &user.username, old_password, new_password);
    }
    let current_hash: String = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT password_hash FROM users WHERE id = ?1",
            params![user.user_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?
    };
    if !verify_password(old_password, &current_hash) {
        return Err("Incorrect current password.".to_string());
    }
    let new_hash = hash_password(new_password)?;
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "UPDATE users SET password_hash = ?1, must_change_password = 0 WHERE id = ?2",
        params![new_hash, user.user_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminUserSummary {
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub email: Option<String>,
    pub is_server_admin: bool,
    pub is_active: bool,
    pub is_approved: bool,
    pub must_change_password: bool,
    pub created_at: String,
}

pub fn logout_session(db: &Db, token: &str) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute("DELETE FROM sessions WHERE token = ?1", params![token])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_users(db: &Db, keychain: &KeychainState) -> Result<Vec<AdminUserSummary>, String> {
    let smk = keychain.get_smk()?;
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT id, username, is_server_admin, is_active, is_approved, must_change_password, encrypted_profile, created_at
             FROM users ORDER BY created_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)? != 0,
                r.get::<_, i64>(3)? != 0,
                r.get::<_, i64>(4)? != 0,
                r.get::<_, i64>(5)? != 0,
                r.get::<_, Option<Vec<u8>>>(6)?,
                r.get::<_, String>(7)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        let (user_id, username, is_server_admin, is_active, is_approved, must_change_password, enc_profile, created_at) =
            r.map_err(|e| e.to_string())?;
        let profile = enc_profile
            .and_then(|blob| smk_decrypt(&smk, &blob).ok())
            .and_then(|b| serde_json::from_slice::<UserProfile>(&b).ok());
        let display_name = profile
            .as_ref()
            .map(|p| p.display_name.clone())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| username.clone());
        let email = profile.and_then(|p| p.email);
        out.push(AdminUserSummary {
            user_id,
            username,
            display_name,
            email,
            is_server_admin,
            is_active,
            is_approved,
            must_change_password,
            created_at,
        });
    }
    Ok(out)
}

fn ensure_not_last_active_admin(conn: &rusqlite::Connection, target_user_id: &str) -> Result<(), String> {
    let is_target_active_admin: Option<bool> = conn
        .query_row(
            "SELECT (is_server_admin != 0 AND is_active != 0 AND is_approved != 0) FROM users WHERE id = ?1",
            params![target_user_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(is_active_admin) = is_target_active_admin else {
        return Err("User not found.".to_string());
    };
    if is_active_admin {
        let active_admins: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM users WHERE is_server_admin = 1 AND is_active = 1 AND is_approved = 1",
                [],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if active_admins <= 1 {
            return Err("Cannot disable, demote, or delete the last active Server Admin.".to_string());
        }
    }
    Ok(())
}

pub fn set_user_status(
    db: &Db,
    user_id: &str,
    is_active: Option<bool>,
    is_approved: Option<bool>,
) -> Result<(), String> {
    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    if is_active == Some(false) || is_approved == Some(false) {
        ensure_not_last_active_admin(&tx, user_id)?;
    }
    if let Some(active) = is_active {
        let n = tx
            .execute(
                "UPDATE users SET is_active = ?1 WHERE id = ?2",
                params![if active { 1 } else { 0 }, user_id],
            )
            .map_err(|e| e.to_string())?;
        if n == 0 {
            return Err("User not found.".to_string());
        }
        if !active {
            tx.execute("DELETE FROM sessions WHERE user_id = ?1", params![user_id])
                .map_err(|e| e.to_string())?;
        }
    }
    if let Some(approved) = is_approved {
        let n = tx
            .execute(
                "UPDATE users SET is_approved = ?1 WHERE id = ?2",
                params![if approved { 1 } else { 0 }, user_id],
            )
            .map_err(|e| e.to_string())?;
        if n == 0 {
            return Err("User not found.".to_string());
        }
        if !approved {
            tx.execute("DELETE FROM sessions WHERE user_id = ?1", params![user_id])
                .map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn reset_user_password(
    db: &Db,
    keychain: &KeychainState,
    user_id: &str,
    temp_password: &str,
) -> Result<(), String> {
    if temp_password.trim().is_empty() {
        return Err("Temporary password cannot be empty.".to_string());
    }
    let smk = keychain.get_smk()?;
    let temp_hash = hash_password(temp_password)?;

    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let is_admin: bool = tx
        .query_row(
            "SELECT is_server_admin != 0 FROM users WHERE id = ?1",
            params![user_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "User not found.".to_string())?;

    tx.execute(
        "UPDATE users SET password_hash = ?1, must_change_password = 1 WHERE id = ?2",
        params![temp_hash, user_id],
    )
    .map_err(|e| e.to_string())?;

    if is_admin {
        let (salt, m, t, p, nonce, wrapped_smk) = wrap_smk_for_password(&smk, temp_password)?;
        tx.execute(
            "INSERT OR REPLACE INTO admin_key_wraps (user_id, salt, m_cost, t_cost, p_cost, nonce, wrapped_smk)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![user_id, salt, m, t, p, nonce, wrapped_smk],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute("DELETE FROM sessions WHERE user_id = ?1", params![user_id])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn demote_admin(db: &Db, user_id: &str) -> Result<(), String> {
    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    ensure_not_last_active_admin(&tx, user_id)?;
    tx.execute("DELETE FROM admin_key_wraps WHERE user_id = ?1", params![user_id])
        .map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE users SET is_server_admin = 0 WHERE id = ?1",
        params![user_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_user(db: &Db, user_id: &str) -> Result<(), String> {
    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    ensure_not_last_active_admin(&tx, user_id)?;
    tx.execute("DELETE FROM users WHERE id = ?1", params![user_id])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keychain::create_admin;

    #[test]
    fn user_creation_login_session_and_registration_policies() {
        let db = Db::open_in_memory().unwrap();
        let kc = KeychainState::default();
        create_admin(&db, &kc, "admin", "Admin", "admin-pw").unwrap();

        assert!(register_user(&db, &kc, "bob", "Bob", "bob-pw").is_err());

        create_user(&db, &kc, "alice", "Alice A", Some("alice@example.com"), "alice-pw", true)
            .unwrap();
        let login = authenticate_user(&db, &kc, "alice", "alice-pw").unwrap();
        assert_eq!(login.user.display_name, "Alice A");
        let verified = verify_session_token(&db, &kc, &login.token).unwrap();
        assert_eq!(verified.username, "alice");

        let users = list_users(&db, &kc).unwrap();
        assert_eq!(users.len(), 2);
        let alice_id = users.iter().find(|u| u.username == "alice").unwrap().user_id.clone();

        reset_user_password(&db, &kc, &alice_id, "temp-alice").unwrap();
        assert!(verify_session_token(&db, &kc, &login.token).is_err());

        let login2 = authenticate_user(&db, &kc, "alice", "temp-alice").unwrap();
        assert!(login2.user.must_change_password);
        logout_session(&db, &login2.token).unwrap();
        assert!(verify_session_token(&db, &kc, &login2.token).is_err());
    }
}
