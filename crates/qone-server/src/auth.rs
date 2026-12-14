use crate::db::Db;
use crate::keychain::{
    change_admin_password, hash_password, smk_decrypt, smk_encrypt, unlock_with_admin_password,
    verify_password, KeychainState, UserProfile,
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
    }
}
