use crate::auth::{
    authenticate_user, complete_password_change, create_user, delete_user, demote_admin,
    list_users, logout_session, register_user, reset_user_password, set_user_status,
    verify_session_token, AuthenticatedUser,
};
use crate::backup::{
    backups_dir, create_backup, delete_backup, finalize_uploaded_backup, list_backups,
    restore_backup, validate_backup_id,
};
use crate::config::{default_config_path, load_or_init_config, save_config, ServerConfig};
use crate::db::Db;
use crate::keychain::{
    has_any_admin, is_encrypted_mode, promote_user_with_temp_password, reveal_project_key,
    setup_initial_admin, unlock_with_admin_password, KeychainState,
};
use crate::part_rbac::{
    add_part_group_member, add_project_group_member, add_team_member, can_manage_scope_role,
    create_team, default_role_for_group, delete_team, filter_parts_rooted_subtree,
    get_part_group_member_effective_role, is_effective_project_admin, list_part_groups,
    list_project_groups, list_teams, remove_part_group_member, remove_project_group_member,
    remove_team_member, resolve_project_part_caps, set_part_group_member_downstream,
    set_part_group_member_role, set_project_group_member_role, update_team,
};
use crate::project_store::{
    commit_unit, create_empty_project, delete_project, delete_unit, disable_encrypted_mode,
    enable_encrypted_mode, export_qone_project, get_audit_logs, get_blob, get_project_outline,
    get_resource_collaboration, get_unit, get_units_batch, import_qone_project,
    list_my_collaborations, list_project_members, list_projects, load_all_parts, put_blob,
    remove_project_member, rename_project, search_resource_collab_candidates,
    set_part_drawing_admin, set_project_member, set_resource_acl, set_resource_collaborator,
    update_part_tree_for_user, CommitError, ProjectLocks,
};
use crate::ws::WsHub;
use crate::SERVER_VERSION;
use axum::extract::{ConnectInfo, Extension, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use chrono::Utc;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use ed25519_dalek::SigningKey;
use qone_core::permissions::{ProjectAction, ResourceRole};
use qone_core::sync::WsServerEvent;
use qone_core::transport::{
    open_envelope, seal_envelope, server_complete_handshake, server_identity_fingerprint,
    EncryptedRpcEnvelope, HandshakeRequest, HandshakeResponse, SessionKeys, PROTOCOL_VERSION,
};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use sysinfo::{CpuRefreshKind, Disks, ProcessRefreshKind, ProcessesToUpdate, System};
use tempfile::NamedTempFile;
use tokio::sync::RwLock;
use uuid::Uuid;

const E2EE_UNAUTH_IDLE_TTL: Duration = Duration::from_secs(300);
const E2EE_SESSION_IDLE_TTL: Duration = Duration::from_secs(3600);
const E2EE_SESSION_MAX_TTL: Duration = Duration::from_secs(86400);
const MAX_E2EE_SESSIONS: usize = 4096;

pub struct E2eeSession {
    pub keys: SessionKeys,
    pub min_c2s_seq: u64,
    pub next_s2c_seq: u64,
    pub created_at: Instant,
    pub last_active: Instant,
    pub created_at_utc: String,
    pub last_active_utc: String,
    pub remote_addr: Option<String>,
    pub user_agent: Option<String>,
    pub client_type: String,
    pub os: String,
    pub browser: String,
    pub user_id: Option<String>,
    pub username: Option<String>,
    pub display_name: Option<String>,
    pub is_server_admin: bool,
    pub logged_in_at_utc: Option<String>,
    pub auth_token: Option<String>,
}

impl E2eeSession {
    fn is_expired(&self, now: Instant) -> bool {
        let idle_ttl = if self.user_id.is_some() {
            E2EE_SESSION_IDLE_TTL
        } else {
            E2EE_UNAUTH_IDLE_TTL
        };
        now.duration_since(self.created_at) > E2EE_SESSION_MAX_TTL
            || now.duration_since(self.last_active) > idle_ttl
    }
}

pub struct PendingImport {
    pub temp_path: std::path::PathBuf,
    pub user_id: String,
    pub created_at: Instant,
    pub total_bytes: u64,
}

pub struct ServerState {
    pub config: RwLock<ServerConfig>,
    pub identity_key: SigningKey,
    pub fingerprint: String,
    pub db: Db,
    pub keychain: KeychainState,
    pub project_locks: ProjectLocks,
    pub ws_hub: WsHub,
    pub started_at: Instant,
    sys: std::sync::Mutex<System>,
    sessions: RwLock<HashMap<String, E2eeSession>>,
    pending_imports: RwLock<HashMap<String, PendingImport>>,
    pending_backup_uploads: RwLock<HashMap<String, PendingImport>>,
}

impl ServerState {
    pub fn new(config: ServerConfig, identity_key: SigningKey, db: Db) -> Self {
        let fingerprint = server_identity_fingerprint(&identity_key.verifying_key().to_bytes());
        let mut sys = System::new();
        sys.refresh_cpu_list(CpuRefreshKind::nothing());
        sys.refresh_memory();
        if let Ok(pid) = sysinfo::get_current_pid() {
            sys.refresh_processes_specifics(
                ProcessesToUpdate::Some(&[pid]),
                false,
                ProcessRefreshKind::nothing().with_cpu().with_memory(),
            );
        }
        Self {
            config: RwLock::new(config),
            identity_key,
            fingerprint,
            db,
            keychain: KeychainState::default(),
            project_locks: ProjectLocks::default(),
            ws_hub: WsHub::default(),
            started_at: Instant::now(),
            sys: std::sync::Mutex::new(sys),
            sessions: RwLock::new(HashMap::new()),
            pending_imports: RwLock::new(HashMap::new()),
            pending_backup_uploads: RwLock::new(HashMap::new()),
        }
    }

    pub async fn get_session_keys(&self, session_id: &str) -> Option<SessionKeys> {
        let now = Instant::now();
        let guard = self.sessions.read().await;
        guard
            .get(session_id)
            .filter(|s| !s.is_expired(now))
            .map(|s| s.keys.clone())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RpcInnerRequest {
    method: String,
    #[serde(default)]
    auth_token: Option<String>,
    #[serde(default)]
    params: serde_json::Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RpcInnerResponse {
    status: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

impl RpcInnerResponse {
    fn ok(val: serde_json::Value) -> Self {
        Self {
            status: 200,
            result: Some(val),
            error: None,
        }
    }

    fn err(status: u16, msg: impl Into<String>) -> Self {
        Self {
            status,
            result: None,
            error: Some(msg.into()),
        }
    }
}

fn extract_client_info(
    headers: &HeaderMap,
    peer_ip: Option<String>,
    explicit_client_type: Option<&str>,
) -> (Option<String>, Option<String>, String, String, String) {
    let forwarded = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let real_ip = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let remote_addr = forwarded.or(real_ip).or(peer_ip);

    let user_agent = headers
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let origin = headers
        .get(axum::http::header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let ua = user_agent.as_deref().unwrap_or("");

    let client_type = if explicit_client_type == Some("desktop") {
        "Q-One Desktop"
    } else if explicit_client_type == Some("webui") {
        "Web UI"
    } else if origin.starts_with("tauri://")
        || origin.contains("tauri.localhost")
        || ua.contains("Q-One")
    {
        "Q-One Desktop"
    } else if ua.contains("Mozilla/") {
        "Web UI"
    } else {
        "API Client"
    }
    .to_string();

    let os = if ua.contains("Mac OS X") || ua.contains("Macintosh") {
        "macOS"
    } else if ua.contains("Windows") {
        "Windows"
    } else if ua.contains("Android") {
        "Android"
    } else if ua.contains("iPhone") || ua.contains("iPad") {
        "iOS"
    } else if ua.contains("Linux") {
        "Linux"
    } else {
        "Unknown"
    }
    .to_string();

    let browser = if ua.contains("Edg/") {
        "Edge"
    } else if ua.contains("Chrome/") {
        "Chrome"
    } else if ua.contains("Firefox/") {
        "Firefox"
    } else if ua.contains("Safari/") && !ua.contains("Chrome/") {
        "Safari"
    } else if ua.contains("AppleWebKit/") {
        "WebKit"
    } else {
        "Unknown"
    }
    .to_string();

    (remote_addr, user_agent, client_type, os, browser)
}

async fn record_session_user(
    state: &ServerState,
    session_id: &str,
    user: &AuthenticatedUser,
    auth_token: Option<&str>,
) {
    let mut sessions = state.sessions.write().await;
    if let Some(sess) = sessions.get_mut(session_id) {
        let changed = sess.user_id.as_deref() != Some(user.user_id.as_str());
        sess.user_id = Some(user.user_id.clone());
        sess.username = Some(user.username.clone());
        sess.display_name = Some(user.display_name.clone());
        sess.is_server_admin = user.is_server_admin;
        if let Some(tok) = auth_token {
            sess.auth_token = Some(tok.to_string());
        }
        if changed || sess.logged_in_at_utc.is_none() {
            sess.logged_in_at_utc = Some(Utc::now().to_rfc3339());
        }
    }
}

async fn clear_session_user(state: &ServerState, session_id: &str) {
    let mut sessions = state.sessions.write().await;
    if let Some(sess) = sessions.get_mut(session_id) {
        sess.user_id = None;
        sess.username = None;
        sess.display_name = None;
        sess.is_server_admin = false;
        sess.logged_in_at_utc = None;
        sess.auth_token = None;
    }
}

async fn kill_all_user_sessions(state: &ServerState, target_user_id: &str) {
    if let Ok(conn) = state.db.conn.lock() {
        let _ = conn.execute(
            "DELETE FROM sessions WHERE user_id = ?1",
            rusqlite::params![target_user_id],
        );
    }
    let mut sessions = state.sessions.write().await;
    sessions.retain(|_, s| s.user_id.as_deref() != Some(target_user_id));
}

pub async fn handshake_handler(
    State(state): State<Arc<ServerState>>,
    headers: HeaderMap,
    peer: Option<Extension<ConnectInfo<std::net::SocketAddr>>>,
    Json(req): Json<HandshakeRequest>,
) -> Result<Json<HandshakeResponse>, (StatusCode, String)> {
    let session_id = Uuid::new_v4().to_string();
    let locked = !state.keychain.is_unlocked();
    let (resp, keys) =
        server_complete_handshake(&req, &state.identity_key, session_id.clone(), SERVER_VERSION, locked)
            .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;

    let peer_ip = peer.map(|Extension(ConnectInfo(addr))| addr.ip().to_string());
    let (remote_addr, user_agent, client_type, os, browser) =
        extract_client_info(&headers, peer_ip, req.client_type.as_deref());
    let now = Instant::now();
    let now_utc = Utc::now().to_rfc3339();
    let mut sessions = state.sessions.write().await;
    sessions.retain(|_, s| !s.is_expired(now));
    if sessions.len() >= MAX_E2EE_SESSIONS {
        if let Some(oldest_id) = sessions
            .iter()
            .min_by_key(|(_, s)| s.last_active)
            .map(|(id, _)| id.clone())
        {
            sessions.remove(&oldest_id);
        }
    }
    sessions.insert(
        session_id,
        E2eeSession {
            keys,
            min_c2s_seq: 1,
            next_s2c_seq: 1,
            created_at: now,
            last_active: now,
            created_at_utc: now_utc.clone(),
            last_active_utc: now_utc,
            remote_addr,
            user_agent,
            client_type,
            os,
            browser,
            user_id: None,
            username: None,
            display_name: None,
            is_server_admin: false,
            logged_in_at_utc: None,
            auth_token: None,
        },
    );
    Ok(Json(resp))
}

pub async fn rpc_handler(
    State(state): State<Arc<ServerState>>,
    Json(env): Json<EncryptedRpcEnvelope>,
) -> Result<Json<EncryptedRpcEnvelope>, (StatusCode, String)> {
    let (c2s_key, s2c_key, s2c_seq, plain_bytes) = {
        let now = Instant::now();
        let mut sessions = state.sessions.write().await;
        let sess = sessions
            .get_mut(&env.session_id)
            .ok_or_else(|| (StatusCode::UNAUTHORIZED, "Unknown E2EE session".to_string()))?;
        if sess.is_expired(now) {
            sessions.remove(&env.session_id);
            return Err((StatusCode::UNAUTHORIZED, "E2EE session expired".to_string()));
        }
        let plain = open_envelope(&sess.keys.c2s_rpc, &env.session_id, sess.min_c2s_seq, &env)
            .map_err(|e| (StatusCode::UNAUTHORIZED, e.to_string()))?;
        let next_min_c2s = env
            .seq
            .checked_add(1)
            .ok_or_else(|| (StatusCode::UNAUTHORIZED, "Sequence space exhausted".to_string()))?;
        let s2c_seq = sess.next_s2c_seq;
        let next_s2c = s2c_seq
            .checked_add(1)
            .ok_or_else(|| (StatusCode::UNAUTHORIZED, "Sequence space exhausted".to_string()))?;
        sess.min_c2s_seq = next_min_c2s;
        sess.next_s2c_seq = next_s2c;
        sess.last_active = now;
        sess.last_active_utc = Utc::now().to_rfc3339();
        (sess.keys.c2s_rpc, sess.keys.s2c_rpc, s2c_seq, plain)
    };
    let _ = c2s_key;

    let req: RpcInnerRequest = serde_json::from_slice(&plain_bytes)
        .map_err(|e| (StatusCode::BAD_REQUEST, format!("Invalid RPC JSON: {e}")))?;

    let resp = dispatch_rpc(state, &env.session_id, req).await;
    let resp_bytes = serde_json::to_vec(&resp)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let sealed = seal_envelope(&s2c_key, &env.session_id, s2c_seq, &resp_bytes)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(Json(sealed))
}

async fn dispatch_rpc(
    state: Arc<ServerState>,
    session_id: &str,
    req: RpcInnerRequest,
) -> RpcInnerResponse {
    match req.method.as_str() {
        "admin.setup" => {
            if has_any_admin(&state.db).unwrap_or(true) {
                return RpcInnerResponse::err(403, "Initial admin account already exists.");
            }
            let username = req.params["username"].as_str().unwrap_or("");
            let display_name = req.params["displayName"].as_str().unwrap_or(username);
            let password = req.params["password"].as_str().unwrap_or("");
            if let Err(e) =
                setup_initial_admin(&state.db, &state.keychain, username, display_name, password)
            {
                let status = if e.contains("already exists") { 403 } else { 400 };
                return RpcInnerResponse::err(status, e);
            }
            match authenticate_user(&state.db, &state.keychain, username, password) {
                Ok(login) => {
                    record_session_user(&state, session_id, &login.user, Some(&login.token)).await;
                    RpcInnerResponse::ok(serde_json::to_value(login).unwrap())
                }
                Err(e) => RpcInnerResponse::err(500, e),
            }
        }
        "admin.setup.restoreUploadInit" => {
            if has_any_admin(&state.db).unwrap_or(true) {
                return RpcInnerResponse::err(403, "Initial admin account already exists.");
            }
            let data_dir = state.config.read().await.data_dir.clone();
            let dir = backups_dir(&data_dir);
            if let Err(e) = std::fs::create_dir_all(&dir) {
                return RpcInnerResponse::err(500, e.to_string());
            }
            let now = Instant::now();
            let mut stale = Vec::new();
            {
                let mut uploads = state.pending_backup_uploads.write().await;
                uploads.retain(|_, p| {
                    if now.duration_since(p.created_at) > Duration::from_secs(7200) {
                        stale.push(p.temp_path.clone());
                        false
                    } else {
                        true
                    }
                });
            }
            for p in stale {
                let _ = std::fs::remove_file(p);
            }
            let upload_id = Uuid::new_v4().to_string();
            let temp_path = dir.join(format!("upload-{upload_id}.backup.part"));
            if let Err(e) = std::fs::File::create(&temp_path) {
                return RpcInnerResponse::err(500, format!("Failed to create temp backup file: {e}"));
            }
            state.pending_backup_uploads.write().await.insert(
                upload_id.clone(),
                PendingImport {
                    temp_path,
                    user_id: format!("setup:{session_id}"),
                    created_at: now,
                    total_bytes: 0,
                },
            );
            RpcInnerResponse::ok(serde_json::json!({ "uploadId": upload_id }))
        }
        "admin.setup.restoreUploadChunk" => {
            if has_any_admin(&state.db).unwrap_or(true) {
                return RpcInnerResponse::err(403, "Initial admin account already exists.");
            }
            let upload_id = req.params["uploadId"].as_str().unwrap_or("");
            let b64 = req.params["chunkBase64"].as_str().unwrap_or("");
            let Ok(bytes) = B64.decode(b64) else {
                return RpcInnerResponse::err(400, "Invalid base64 chunk.");
            };
            let setup_owner = format!("setup:{session_id}");
            let mut uploads = state.pending_backup_uploads.write().await;
            let Some(pending) = uploads.get_mut(upload_id) else {
                return RpcInnerResponse::err(404, "Backup upload session not found or expired.");
            };
            if pending.user_id != setup_owner {
                return RpcInnerResponse::err(403, "Forbidden: upload belongs to another session.");
            }
            let mut file = match std::fs::OpenOptions::new().append(true).open(&pending.temp_path) {
                Ok(f) => f,
                Err(e) => return RpcInnerResponse::err(500, e.to_string()),
            };
            if let Err(e) = std::io::Write::write_all(&mut file, &bytes) {
                return RpcInnerResponse::err(500, e.to_string());
            }
            pending.total_bytes = pending.total_bytes.saturating_add(bytes.len() as u64);
            RpcInnerResponse::ok(serde_json::json!({ "receivedBytes": pending.total_bytes }))
        }
        "admin.setup.restoreUploadAbort" => {
            if has_any_admin(&state.db).unwrap_or(true) {
                return RpcInnerResponse::err(403, "Initial admin account already exists.");
            }
            let upload_id = req.params["uploadId"].as_str().unwrap_or("");
            let setup_owner = format!("setup:{session_id}");
            let removed = {
                let mut uploads = state.pending_backup_uploads.write().await;
                if uploads.get(upload_id).is_some_and(|p| p.user_id == setup_owner) {
                    uploads.remove(upload_id)
                } else {
                    None
                }
            };
            if let Some(p) = removed {
                let _ = std::fs::remove_file(&p.temp_path);
            }
            RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
        }
        "admin.setup.restoreUploadFinish" => {
            if has_any_admin(&state.db).unwrap_or(true) {
                return RpcInnerResponse::err(403, "Initial admin account already exists.");
            }
            let upload_id = req.params["uploadId"].as_str().unwrap_or("");
            let setup_owner = format!("setup:{session_id}");
            let pending = {
                let mut uploads = state.pending_backup_uploads.write().await;
                let Some(existing) = uploads.get(upload_id) else {
                    return RpcInnerResponse::err(404, "Backup upload session not found or expired.");
                };
                if existing.user_id != setup_owner {
                    return RpcInnerResponse::err(403, "Forbidden: upload belongs to another session.");
                }
                uploads.remove(upload_id).unwrap()
            };
            let data_dir = state.config.read().await.data_dir.clone();
            let entry = match finalize_uploaded_backup(&pending.temp_path, &data_dir) {
                Ok(entry) => entry,
                Err(e) => {
                    let _ = std::fs::remove_file(&pending.temp_path);
                    return RpcInnerResponse::err(400, e);
                }
            };
            match restore_backup(&state.db, &state.project_locks, &data_dir, &entry.id).await {
                Ok(pre_restore) => {
                    let cfg_path = default_config_path(&data_dir);
                    if cfg_path.is_file() {
                        if let Ok(reloaded) = load_or_init_config(&cfg_path, &data_dir) {
                            *state.config.write().await = reloaded;
                        }
                    }
                    state.sessions.write().await.retain(|sid, _| sid == session_id);
                    RpcInnerResponse::ok(serde_json::json!({
                        "ok": true,
                        "restoredFrom": entry,
                        "preRestoreBackup": pre_restore,
                    }))
                }
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.unlock" => {
            let username = req.params["username"].as_str().unwrap_or("");
            let password = req.params["password"].as_str().unwrap_or("");
            match unlock_with_admin_password(&state.db, &state.keychain, username, password) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "unlocked": true })),
                Err(e) => RpcInnerResponse::err(401, e),
            }
        }
        "server.info" => {
            let enc_mode = is_encrypted_mode(&state.db).unwrap_or(false);
            let reg_policy: String = {
                let conn = state.db.conn.lock().unwrap();
                conn.query_row(
                    "SELECT registration_policy FROM server_meta WHERE id = 1",
                    [],
                    |r| r.get(0),
                )
                .unwrap_or_else(|_| "admin_only".to_string())
            };
            let has_admin = has_any_admin(&state.db).unwrap_or(false);
            let cfg = state.config.read().await;
            RpcInnerResponse::ok(serde_json::json!({
                "serverVersion": SERVER_VERSION,
                "protocolVersion": PROTOCOL_VERSION,
                "fingerprint": state.fingerprint,
                "hasAdmin": has_admin,
                "serverLocked": !state.keychain.is_unlocked(),
                "encryptedMode": enc_mode,
                "registrationPolicy": reg_policy,
                "listenHost": cfg.host,
                "listenPort": cfg.port,
            }))
        }
        "auth.login" => {
            if !state.keychain.is_unlocked() {
                return RpcInnerResponse::err(503, "Server Master Key is locked.");
            }
            let username = req.params["username"].as_str().unwrap_or("");
            let password = req.params["password"].as_str().unwrap_or("");
            match authenticate_user(&state.db, &state.keychain, username, password) {
                Ok(login) => {
                    record_session_user(&state, session_id, &login.user, Some(&login.token)).await;
                    RpcInnerResponse::ok(serde_json::to_value(login).unwrap())
                }
                Err(e) => RpcInnerResponse::err(401, e),
            }
        }
        "auth.register" => {
            if !state.keychain.is_unlocked() {
                return RpcInnerResponse::err(503, "Server Master Key is locked.");
            }
            let username = req.params["username"].as_str().unwrap_or("");
            let display_name = req.params["displayName"].as_str().unwrap_or(username);
            let password = req.params["password"].as_str().unwrap_or("");
            match register_user(&state.db, &state.keychain, username, display_name, password) {
                Ok((user_id, approved)) => {
                    RpcInnerResponse::ok(serde_json::json!({ "userId": user_id, "approved": approved }))
                }
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        _ => {
            if !state.keychain.is_unlocked() {
                return RpcInnerResponse::err(503, "Server Master Key is locked.");
            }
            let Some(token) = req.auth_token.as_deref() else {
                return RpcInnerResponse::err(401, "Missing authToken.");
            };
            let user = match verify_session_token(&state.db, &state.keychain, token) {
                Ok(u) => u,
                Err(e) => return RpcInnerResponse::err(401, e),
            };
            if req.method == "auth.logout" {
                return match logout_session(&state.db, token) {
                    Ok(_) => {
                        clear_session_user(&state, session_id).await;
                        RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
                    }
                    Err(e) => RpcInnerResponse::err(500, e),
                };
            }
            record_session_user(&state, session_id, &user, Some(token)).await;
            dispatch_authed_rpc(state, session_id, &user, &req.method, req.params).await
        }
    }
}

async fn dispatch_authed_rpc(
    state: Arc<ServerState>,
    session_id: &str,
    user: &AuthenticatedUser,
    method: &str,
    params: serde_json::Value,
) -> RpcInnerResponse {
    if user.must_change_password && !matches!(method, "auth.me" | "auth.changePassword") {
        return RpcInnerResponse::err(
            403,
            "Password change required before accessing other RPCs.",
        );
    }
    let data_dir = state.config.read().await.data_dir.clone();
    match method {
        "auth.me" => RpcInnerResponse::ok(serde_json::to_value(user).unwrap()),
        "auth.changePassword" => {
            let old_pw = params["oldPassword"].as_str().unwrap_or("");
            let new_pw = params["newPassword"].as_str().unwrap_or("");
            match complete_password_change(&state.db, &state.keychain, user, old_pw, new_pw) {
                Ok(_) => {
                    kill_all_user_sessions(&state, &user.user_id).await;
                    RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
                }
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.createUser" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let username = params["username"].as_str().unwrap_or("");
            let display_name = params["displayName"].as_str().unwrap_or(username);
            let email = params["email"].as_str();
            let password = params["password"].as_str().unwrap_or("");
            match create_user(
                &state.db,
                &state.keychain,
                username,
                display_name,
                email,
                password,
                true,
            ) {
                Ok(id) => RpcInnerResponse::ok(serde_json::json!({ "userId": id })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.promoteUser" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let target_id = params["userId"].as_str().unwrap_or("");
            let temp_pw = params["tempPassword"].as_str().unwrap_or("");
            match promote_user_with_temp_password(&state.db, &state.keychain, target_id, temp_pw) {
                Ok(_) => {
                    kill_all_user_sessions(&state, target_id).await;
                    RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
                }
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.enableEncryptedMode" => {
            let mode_pw = params["modePassword"].as_str().unwrap_or("");
            match enable_encrypted_mode(
                &state.db,
                &state.keychain,
                &state.project_locks,
                &data_dir,
                mode_pw,
                user,
            )
            .await
            {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "encryptedMode": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.disableEncryptedMode" => {
            let mode_pw = params["modePassword"].as_str().unwrap_or("");
            match disable_encrypted_mode(
                &state.db,
                &state.keychain,
                &state.project_locks,
                &data_dir,
                mode_pw,
                user,
            )
            .await
            {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "encryptedMode": false })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.listUsers" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            match list_users(&state.db, &state.keychain) {
                Ok(users) => RpcInnerResponse::ok(serde_json::to_value(users).unwrap()),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.setUserStatus" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let target_id = params["userId"].as_str().unwrap_or("");
            let is_active = params.get("isActive").and_then(|v| v.as_bool());
            let is_approved = params.get("isApproved").and_then(|v| v.as_bool());
            match set_user_status(&state.db, target_id, is_active, is_approved) {
                Ok(_) => {
                    kill_all_user_sessions(&state, target_id).await;
                    RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
                }
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.resetUserPassword" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let target_id = params["userId"].as_str().unwrap_or("");
            let temp_pw = params["tempPassword"].as_str().unwrap_or("");
            match reset_user_password(&state.db, &state.keychain, target_id, temp_pw) {
                Ok(_) => {
                    kill_all_user_sessions(&state, target_id).await;
                    RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
                }
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.demoteAdmin" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let target_id = params["userId"].as_str().unwrap_or("");
            match demote_admin(&state.db, target_id) {
                Ok(_) => {
                    kill_all_user_sessions(&state, target_id).await;
                    RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
                }
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.deleteUser" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let target_id = params["userId"].as_str().unwrap_or("");
            match delete_user(&state.db, target_id) {
                Ok(_) => {
                    kill_all_user_sessions(&state, target_id).await;
                    RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
                }
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.revealProjectKey" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            match reveal_project_key(&state.db, &state.keychain, project_id, user.is_server_admin) {
                Ok(key) => RpcInnerResponse::ok(serde_json::json!({ "qonePassword": key })),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.list" => match list_projects(&state.db, &state.keychain, &data_dir, user) {
            Ok(list) => RpcInnerResponse::ok(serde_json::to_value(list).unwrap()),
            Err(e) => RpcInnerResponse::err(400, e),
        },
        "project.listMembers" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            match list_project_members(&state.db, &state.keychain, project_id, user) {
                Ok(members) => RpcInnerResponse::ok(serde_json::to_value(members).unwrap()),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.removeMember" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let target_user_id = params["userId"].as_str().unwrap_or("");
            match remove_project_member(&state.db, project_id, target_user_id, user) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.delete" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            match delete_project(&state.db, &state.project_locks, &data_dir, project_id, user).await {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.create" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let name = params["name"].as_str().unwrap_or("Untitled Project");
            match create_empty_project(&state.db, &state.keychain, &data_dir, name, user) {
                Ok(pid) => RpcInnerResponse::ok(serde_json::json!({ "projectId": pid })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.rename" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let name = params["name"].as_str().unwrap_or("");
            match rename_project(&state.db, project_id, name, user) {
                Ok(trimmed) => {
                    state
                        .ws_hub
                        .broadcast(
                            project_id,
                            &WsServerEvent::ProjectMetaUpdated {
                                project_id: project_id.to_string(),
                            },
                        )
                        .await;
                    RpcInnerResponse::ok(serde_json::json!({ "ok": true, "name": trimmed }))
                }
                Err(e) => {
                    let code = if e.starts_with("Forbidden") { 403 } else { 400 };
                    RpcInnerResponse::err(code, e)
                }
            }
        }
        "project.importInit" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let now = Instant::now();
            let mut stale_paths = Vec::new();
            {
                let mut imports = state.pending_imports.write().await;
                imports.retain(|_, p| {
                    if now.duration_since(p.created_at) > Duration::from_secs(3600) {
                        stale_paths.push(p.temp_path.clone());
                        false
                    } else {
                        true
                    }
                });
            }
            for p in stale_paths {
                let _ = std::fs::remove_file(p);
            }
            let upload_id = Uuid::new_v4().to_string();
            let temp_path = data_dir.join(format!("import-{upload_id}.qone.part"));
            if let Err(e) = std::fs::File::create(&temp_path) {
                return RpcInnerResponse::err(500, format!("Failed to create temp import file: {e}"));
            }
            state.pending_imports.write().await.insert(
                upload_id.clone(),
                PendingImport {
                    temp_path,
                    user_id: user.user_id.clone(),
                    created_at: now,
                    total_bytes: 0,
                },
            );
            RpcInnerResponse::ok(serde_json::json!({ "uploadId": upload_id }))
        }
        "project.importChunk" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let upload_id = params["uploadId"].as_str().unwrap_or("");
            let b64 = params["chunkBase64"].as_str().unwrap_or("");
            let Ok(bytes) = B64.decode(b64) else {
                return RpcInnerResponse::err(400, "Invalid base64 chunk.");
            };
            let mut imports = state.pending_imports.write().await;
            let Some(pending) = imports.get_mut(upload_id) else {
                return RpcInnerResponse::err(404, "Upload session not found or expired.");
            };
            if pending.user_id != user.user_id {
                return RpcInnerResponse::err(403, "Forbidden: upload session belongs to another user.");
            }
            let mut file = match std::fs::OpenOptions::new().append(true).open(&pending.temp_path) {
                Ok(f) => f,
                Err(e) => return RpcInnerResponse::err(500, format!("Failed to open temp import: {e}")),
            };
            if let Err(e) = std::io::Write::write_all(&mut file, &bytes) {
                return RpcInnerResponse::err(500, format!("Failed to append import chunk: {e}"));
            }
            pending.total_bytes = pending.total_bytes.saturating_add(bytes.len() as u64);
            RpcInnerResponse::ok(serde_json::json!({ "receivedBytes": pending.total_bytes }))
        }
        "project.importFinish" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let upload_id = params["uploadId"].as_str().unwrap_or("");
            let pw = params["password"].as_str();
            let pending = {
                let mut imports = state.pending_imports.write().await;
                let Some(existing) = imports.get(upload_id) else {
                    return RpcInnerResponse::err(404, "Upload session not found or expired.");
                };
                if existing.user_id != user.user_id {
                    return RpcInnerResponse::err(403, "Forbidden: upload session belongs to another user.");
                }
                imports.remove(upload_id).unwrap()
            };
            let res = import_qone_project(
                &state.db,
                &state.keychain,
                &state.project_locks,
                &data_dir,
                &pending.temp_path,
                pw,
                user,
            )
            .await;
            let _ = std::fs::remove_file(&pending.temp_path);
            match res {
                Ok(pid) => RpcInnerResponse::ok(serde_json::json!({ "projectId": pid })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.importAbort" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let upload_id = params["uploadId"].as_str().unwrap_or("");
            let removed = {
                let mut imports = state.pending_imports.write().await;
                if imports.get(upload_id).is_some_and(|p| p.user_id == user.user_id) {
                    imports.remove(upload_id)
                } else {
                    None
                }
            };
            if let Some(p) = removed {
                let _ = std::fs::remove_file(&p.temp_path);
            }
            RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
        }
        "project.importQone" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let b64 = params["qoneBytesBase64"].as_str().unwrap_or("");
            let pw = params["password"].as_str();
            let Ok(bytes) = B64.decode(b64) else {
                return RpcInnerResponse::err(400, "Invalid base64 qone payload.");
            };
            let Ok(mut tmp) = NamedTempFile::new_in(&data_dir) else {
                return RpcInnerResponse::err(500, "Failed to allocate temp file.");
            };
            if std::io::Write::write_all(tmp.as_file_mut(), &bytes).is_err() {
                return RpcInnerResponse::err(500, "Failed to write temp .qone.");
            }
            match import_qone_project(
                &state.db,
                &state.keychain,
                &state.project_locks,
                &data_dir,
                tmp.path(),
                pw,
                user,
            )
            .await
            {
                Ok(pid) => RpcInnerResponse::ok(serde_json::json!({ "projectId": pid })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.exportQone" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let export_pw = params["exportPassword"].as_str();
            let Ok(tmp) = NamedTempFile::new_in(&data_dir) else {
                return RpcInnerResponse::err(500, "Failed to allocate temp file.");
            };
            match export_qone_project(
                &state.db,
                &state.keychain,
                &state.project_locks,
                &data_dir,
                project_id,
                user,
                export_pw,
                tmp.path(),
            )
            .await
            {
                Ok(_) => match std::fs::read(tmp.path()) {
                    Ok(bytes) => {
                        RpcInnerResponse::ok(serde_json::json!({ "qoneBytesBase64": B64.encode(bytes) }))
                    }
                    Err(e) => RpcInnerResponse::err(500, e.to_string()),
                },
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.putBlob" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let archive_path = params["archivePath"].as_str().unwrap_or("");
            let b64 = params["bytesBase64"].as_str().unwrap_or("");
            let requested_part_id = params["partId"].as_str().filter(|s| !s.is_empty());
            let Ok(bytes) = B64.decode(b64) else {
                return RpcInnerResponse::err(400, "Invalid base64 blob payload.");
            };
            match put_blob(
                &state.db,
                &state.keychain,
                &state.project_locks,
                &data_dir,
                project_id,
                archive_path,
                &bytes,
                requested_part_id,
                user,
            )
            .await
            {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(CommitError::Forbidden(msg)) => RpcInnerResponse::err(403, msg),
                Err(CommitError::Conflict(_)) => RpcInnerResponse::err(409, "Conflict"),
                Err(CommitError::Other(msg)) => RpcInnerResponse::err(400, msg),
            }
        }
        "project.getBlob" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let archive_path = params["archivePath"].as_str().unwrap_or("");
            match get_blob(
                &state.db,
                &state.keychain,
                &state.project_locks,
                &data_dir,
                project_id,
                archive_path,
                user,
            )
            .await
            {
                Ok(bytes) => RpcInnerResponse::ok(serde_json::json!({ "bytesBase64": B64.encode(bytes) })),
                Err(CommitError::Forbidden(msg)) => RpcInnerResponse::err(403, msg),
                Err(CommitError::Conflict(_)) => RpcInnerResponse::err(409, "Conflict"),
                Err(CommitError::Other(msg)) => RpcInnerResponse::err(400, msg),
            }
        }
        "project.outline" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            match get_project_outline(&state.db, &state.keychain, project_id, user) {
                Ok(outline) => RpcInnerResponse::ok(serde_json::to_value(outline).unwrap()),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.getPartTree" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let (_, all_parts) = match load_all_parts(&state.db, &state.keychain, project_id) {
                Ok(res) => res,
                Err(e) => return RpcInnerResponse::err(400, e),
            };
            let caps = match resolve_project_part_caps(&state.db, project_id, user, &all_parts) {
                Ok(c) => c,
                Err(e) => return RpcInnerResponse::err(403, e),
            };
            let visible_parts = filter_parts_rooted_subtree(&all_parts, &caps);
            if !user.is_server_admin && visible_parts.is_empty() && !all_parts.is_empty() {
                return RpcInnerResponse::err(403, "Forbidden: no visible parts in this project.");
            }
            let can_edit_part_tree =
                is_effective_project_admin(&state.db, project_id, user).unwrap_or(false);
            let mut part_groups = std::collections::HashMap::new();
            for p in &visible_parts {
                if let Ok(groups) =
                    list_part_groups(&state.db, &state.keychain, project_id, &p.id, &all_parts)
                {
                    part_groups.insert(p.id.clone(), groups);
                }
            }
            let project_groups = if can_edit_part_tree {
                list_project_groups(&state.db, &state.keychain, project_id).unwrap_or_default()
            } else {
                Vec::new()
            };
            let teams = list_teams(&state.db, &state.keychain).unwrap_or_default();
            let users = list_users(&state.db, &state.keychain).unwrap_or_default();
            RpcInnerResponse::ok(serde_json::json!({
                "parts": visible_parts,
                "capabilities": caps,
                "canEditPartTree": can_edit_part_tree,
                "canManageProjectPermissions": can_edit_part_tree,
                "projectGroups": project_groups,
                "partGroups": part_groups,
                "teams": teams,
                "users": users,
            }))
        }
        "project.savePartTree" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let parts: Vec<qone_core::model::Part> =
                match serde_json::from_value(params["parts"].clone()) {
                    Ok(p) => p,
                    Err(e) => return RpcInnerResponse::err(400, format!("Invalid parts payload: {e}")),
                };
            match update_part_tree_for_user(
                &state.db,
                &state.keychain,
                &state.project_locks,
                project_id,
                parts,
                user,
            )
            .await
            {
                Ok(env) => {
                    state
                        .ws_hub
                        .broadcast(
                            project_id,
                            &WsServerEvent::ProjectMetaUpdated {
                                project_id: project_id.to_string(),
                            },
                        )
                        .await;
                    RpcInnerResponse::ok(serde_json::to_value(env).unwrap())
                }
                Err(CommitError::Forbidden(e)) => RpcInnerResponse::err(403, e),
                Err(CommitError::Conflict(c)) => RpcInnerResponse {
                    status: 409,
                    result: Some(serde_json::to_value(c).unwrap()),
                    error: Some("Conflict".to_string()),
                },
                Err(CommitError::Other(e)) => RpcInnerResponse::err(400, e),
            }
        }
        "project.projectGroups.addMember" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let group_key = params["groupKey"].as_str().unwrap_or("");
            let principal_type = params["principalType"].as_str().unwrap_or("");
            let principal_id = params["principalId"].as_str().unwrap_or("");

            if !is_effective_project_admin(&state.db, project_id, user).unwrap_or(false) {
                return RpcInnerResponse::err(403, "Forbidden: Project Admin or Server Admin required.");
            }
            match add_project_group_member(
                &state.db,
                &state.keychain,
                project_id,
                group_key,
                principal_type,
                principal_id,
            ) {
                Ok(entry) => RpcInnerResponse::ok(serde_json::to_value(entry).unwrap()),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.projectGroups.removeMember" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let group_key = params["groupKey"].as_str().unwrap_or("");
            let principal_type = params["principalType"].as_str().unwrap_or("");
            let principal_id = params["principalId"].as_str().unwrap_or("");

            if !is_effective_project_admin(&state.db, project_id, user).unwrap_or(false) {
                return RpcInnerResponse::err(403, "Forbidden: Project Admin or Server Admin required.");
            }
            match remove_project_group_member(
                &state.db,
                project_id,
                group_key,
                principal_type,
                principal_id,
            ) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.projectGroups.setMemberRole" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let group_key = params["groupKey"].as_str().unwrap_or("");
            let principal_type = params["principalType"].as_str().unwrap_or("");
            let principal_id = params["principalId"].as_str().unwrap_or("");

            if !is_effective_project_admin(&state.db, project_id, user).unwrap_or(false) {
                return RpcInnerResponse::err(403, "Forbidden: Project Admin or Server Admin required.");
            }
            match set_project_group_member_role(
                &state.db,
                &state.keychain,
                project_id,
                principal_type,
                principal_id,
                group_key,
            ) {
                Ok(entry) => RpcInnerResponse::ok(serde_json::to_value(entry).unwrap()),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.partGroups.setMemberDownstream" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let part_id = params["partId"].as_str().unwrap_or("");
            let group_key = params["groupKey"].as_str().unwrap_or("");
            let principal_type = params["principalType"].as_str().unwrap_or("");
            let principal_id = params["principalId"].as_str().unwrap_or("");
            let include_downstream = params["includeDownstream"].as_bool().unwrap_or(false);

            let (_, all_parts) = match load_all_parts(&state.db, &state.keychain, project_id) {
                Ok(r) => r,
                Err(e) => return RpcInnerResponse::err(400, e),
            };
            let caps = match resolve_project_part_caps(&state.db, project_id, user, &all_parts) {
                Ok(c) => c,
                Err(e) => return RpcInnerResponse::err(403, e),
            };
            let is_pa = is_effective_project_admin(&state.db, project_id, user).unwrap_or(false);
            let part_parents: std::collections::HashMap<String, Option<String>> = all_parts
                .iter()
                .map(|p| (p.id.clone(), p.parent_id.clone()))
                .collect();
            let existing_role = get_part_group_member_effective_role(
                &state.db,
                project_id,
                part_id,
                group_key,
                principal_type,
                principal_id,
                &part_parents,
            )
            .ok()
            .flatten()
            .unwrap_or_else(|| "access".to_string());
            let part_caps = caps.get(part_id).cloned().unwrap_or_default();
            if !can_manage_scope_role(is_pa, &part_caps, group_key, &existing_role) {
                return RpcInnerResponse::err(403, "Forbidden: insufficient admin permission for this scope.");
            }
            match set_part_group_member_downstream(
                &state.db,
                project_id,
                part_id,
                group_key,
                principal_type,
                principal_id,
                include_downstream,
                &part_parents,
            ) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.partGroups.addMember" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let part_id = params["partId"].as_str().unwrap_or("");
            let group_key = params["groupKey"].as_str().unwrap_or("");
            let role_level = params["roleLevel"]
                .as_str()
                .unwrap_or_else(|| default_role_for_group(group_key));
            let principal_type = params["principalType"].as_str().unwrap_or("");
            let principal_id = params["principalId"].as_str().unwrap_or("");
            let include_downstream = params["includeDownstream"].as_bool().unwrap_or(false);

            let (_, all_parts) = match load_all_parts(&state.db, &state.keychain, project_id) {
                Ok(r) => r,
                Err(e) => return RpcInnerResponse::err(400, e),
            };
            let caps = match resolve_project_part_caps(&state.db, project_id, user, &all_parts) {
                Ok(c) => c,
                Err(e) => return RpcInnerResponse::err(403, e),
            };
            let is_pa = is_effective_project_admin(&state.db, project_id, user).unwrap_or(false);
            let part_caps = caps.get(part_id).cloned().unwrap_or_default();
            if !can_manage_scope_role(is_pa, &part_caps, group_key, role_level) {
                return RpcInnerResponse::err(403, "Forbidden: insufficient admin permission for this scope.");
            }
            let part_parents: std::collections::HashMap<String, Option<String>> = all_parts
                .iter()
                .map(|p| (p.id.clone(), p.parent_id.clone()))
                .collect();
            match add_part_group_member(
                &state.db,
                &state.keychain,
                project_id,
                part_id,
                group_key,
                role_level,
                principal_type,
                principal_id,
                include_downstream,
                &part_parents,
            ) {
                Ok(entry) => RpcInnerResponse::ok(serde_json::to_value(entry).unwrap()),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.partGroups.setMemberRole" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let part_id = params["partId"].as_str().unwrap_or("");
            let group_key = params["groupKey"].as_str().unwrap_or("");
            let role_level = params["roleLevel"].as_str().unwrap_or("");
            let principal_type = params["principalType"].as_str().unwrap_or("");
            let principal_id = params["principalId"].as_str().unwrap_or("");

            let (_, all_parts) = match load_all_parts(&state.db, &state.keychain, project_id) {
                Ok(r) => r,
                Err(e) => return RpcInnerResponse::err(400, e),
            };
            let caps = match resolve_project_part_caps(&state.db, project_id, user, &all_parts) {
                Ok(c) => c,
                Err(e) => return RpcInnerResponse::err(403, e),
            };
            let is_pa = is_effective_project_admin(&state.db, project_id, user).unwrap_or(false);
            let part_parents: std::collections::HashMap<String, Option<String>> = all_parts
                .iter()
                .map(|p| (p.id.clone(), p.parent_id.clone()))
                .collect();
            let existing_role = get_part_group_member_effective_role(
                &state.db,
                project_id,
                part_id,
                group_key,
                principal_type,
                principal_id,
                &part_parents,
            )
            .ok()
            .flatten()
            .unwrap_or_else(|| "access".to_string());
            let part_caps = caps.get(part_id).cloned().unwrap_or_default();
            if !can_manage_scope_role(is_pa, &part_caps, group_key, &existing_role)
                || !can_manage_scope_role(is_pa, &part_caps, group_key, role_level)
            {
                return RpcInnerResponse::err(403, "Forbidden: insufficient admin permission for this scope.");
            }
            match set_part_group_member_role(
                &state.db,
                project_id,
                part_id,
                group_key,
                principal_type,
                principal_id,
                role_level,
                &part_parents,
            ) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.partGroups.removeMember" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let part_id = params["partId"].as_str().unwrap_or("");
            let group_key = params["groupKey"].as_str().unwrap_or("");
            let principal_type = params["principalType"].as_str().unwrap_or("");
            let principal_id = params["principalId"].as_str().unwrap_or("");

            let (_, all_parts) = match load_all_parts(&state.db, &state.keychain, project_id) {
                Ok(r) => r,
                Err(e) => return RpcInnerResponse::err(400, e),
            };
            let caps = match resolve_project_part_caps(&state.db, project_id, user, &all_parts) {
                Ok(c) => c,
                Err(e) => return RpcInnerResponse::err(403, e),
            };
            let is_pa = is_effective_project_admin(&state.db, project_id, user).unwrap_or(false);
            let part_parents: std::collections::HashMap<String, Option<String>> = all_parts
                .iter()
                .map(|p| (p.id.clone(), p.parent_id.clone()))
                .collect();
            let existing_role = get_part_group_member_effective_role(
                &state.db,
                project_id,
                part_id,
                group_key,
                principal_type,
                principal_id,
                &part_parents,
            )
            .ok()
            .flatten()
            .unwrap_or_else(|| "access".to_string());
            let part_caps = caps.get(part_id).cloned().unwrap_or_default();
            if !can_manage_scope_role(is_pa, &part_caps, group_key, &existing_role) {
                return RpcInnerResponse::err(403, "Forbidden: insufficient admin permission for this scope.");
            }
            match remove_part_group_member(
                &state.db,
                project_id,
                part_id,
                group_key,
                principal_type,
                principal_id,
            ) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.teams.list" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            match list_teams(&state.db, &state.keychain) {
                Ok(teams) => RpcInnerResponse::ok(serde_json::to_value(teams).unwrap()),
                Err(e) => RpcInnerResponse::err(500, e),
            }
        }
        "admin.teams.create" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let name = params["name"].as_str().unwrap_or("");
            let desc = params["description"].as_str().unwrap_or("");
            let parent_id = params["parentId"].as_str().filter(|s| !s.trim().is_empty());
            match create_team(&state.db, name, desc, parent_id) {
                Ok(team) => RpcInnerResponse::ok(serde_json::to_value(team).unwrap()),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.teams.update" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let id = params["id"].as_str().unwrap_or("");
            let name = params["name"].as_str().unwrap_or("");
            let desc = params["description"].as_str().unwrap_or("");
            let parent_id = params["parentId"].as_str().filter(|s| !s.trim().is_empty());
            match update_team(&state.db, id, name, desc, parent_id) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.teams.delete" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let id = params["id"].as_str().unwrap_or("");
            match delete_team(&state.db, id) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.teams.setMember" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let team_id = params["teamId"].as_str().unwrap_or("");
            let user_id = params["userId"].as_str().unwrap_or("");
            match add_team_member(&state.db, team_id, user_id) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.teams.removeMember" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let team_id = params["teamId"].as_str().unwrap_or("");
            let user_id = params["userId"].as_str().unwrap_or("");
            match remove_team_member(&state.db, team_id, user_id) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "project.getUnit" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let unit_key = params["unitKey"].as_str().unwrap_or("");
            match get_unit(&state.db, &state.keychain, project_id, unit_key, user) {
                Ok(unit) => RpcInnerResponse::ok(serde_json::to_value(unit).unwrap()),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.getUnitsBatch" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let unit_keys: Option<Vec<String>> = params
                .get("unitKeys")
                .and_then(|v| serde_json::from_value(v.clone()).ok());
            let prefixes: Option<Vec<String>> = params
                .get("prefixes")
                .and_then(|v| serde_json::from_value(v.clone()).ok());
            match get_units_batch(
                &state.db,
                &state.keychain,
                project_id,
                unit_keys.as_deref(),
                prefixes.as_deref(),
                user,
            ) {
                Ok(units) => RpcInnerResponse::ok(serde_json::json!({ "units": units })),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.commitUnit" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let unit_key = params["unitKey"].as_str().unwrap_or("");
            let base_version = params["baseVersion"].as_u64().unwrap_or(0);
            let part_id = params["partId"].as_str();
            let summary = params["summary"].as_str().unwrap_or("Updated unit");
            let action = match params["action"].as_str().unwrap_or("editUnitContents") {
                "editPartTree" => ProjectAction::EditPartTree,
                "editDrawingFiles" => ProjectAction::EditDrawingFiles,
                "selectAnnotset" => ProjectAction::SelectAnnotset,
                "createChildUnit" => ProjectAction::CreateChildUnit,
                "manageUnitLifecycleAndAcl" => ProjectAction::ManageUnitLifecycleAndAcl,
                _ => ProjectAction::EditUnitContents,
            };
            let payload = params["payload"].clone();
            match commit_unit(
                &state.db,
                &state.keychain,
                &state.project_locks,
                project_id,
                unit_key,
                base_version,
                part_id,
                action,
                payload,
                summary,
                user,
            )
            .await
            {
                Ok(env) => {
                    state
                        .ws_hub
                        .broadcast(
                            project_id,
                            &WsServerEvent::UnitUpdated {
                                project_id: project_id.to_string(),
                                unit_key: env.unit_key.clone(),
                                new_version: env.version,
                                unit_data: env.payload.clone(),
                                actor: user.username.clone(),
                            },
                        )
                        .await;
                    RpcInnerResponse::ok(serde_json::to_value(env).unwrap())
                }
                Err(CommitError::Conflict(c)) => RpcInnerResponse {
                    status: 409,
                    result: Some(serde_json::to_value(c).unwrap()),
                    error: Some("Version conflict".to_string()),
                },
                Err(CommitError::Forbidden(msg)) => RpcInnerResponse::err(403, msg),
                Err(CommitError::Other(msg)) => RpcInnerResponse::err(400, msg),
            }
        }
        "project.deleteUnit" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let unit_key = params["unitKey"].as_str().unwrap_or("");
            let base_version = params["baseVersion"].as_u64().unwrap_or(0);
            match delete_unit(
                &state.db,
                &state.keychain,
                &state.project_locks,
                project_id,
                unit_key,
                base_version,
                user,
            )
            .await
            {
                Ok(new_version) => {
                    state
                        .ws_hub
                        .broadcast(
                            project_id,
                            &WsServerEvent::UnitUpdated {
                                project_id: project_id.to_string(),
                                unit_key: unit_key.to_string(),
                                new_version,
                                unit_data: serde_json::Value::Null,
                                actor: user.username.clone(),
                            },
                        )
                        .await;
                    RpcInnerResponse::ok(serde_json::json!({
                        "ok": true,
                        "version": new_version,
                    }))
                }
                Err(CommitError::Conflict(c)) => RpcInnerResponse {
                    status: 409,
                    result: Some(serde_json::to_value(c).unwrap()),
                    error: Some("Version conflict".to_string()),
                },
                Err(CommitError::Forbidden(msg)) => RpcInnerResponse::err(403, msg),
                Err(CommitError::Other(msg)) => RpcInnerResponse::err(400, msg),
            }
        }
        "project.setMember" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let target_user_id = params["userId"].as_str().unwrap_or("");
            let is_pa = params["isProjectAdmin"].as_bool().unwrap_or(false);
            match set_project_member(&state.db, project_id, target_user_id, is_pa, user) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.setDrawingAdmin" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let part_id = params["partId"].as_str().unwrap_or("");
            let target_user_id = params["userId"].as_str().unwrap_or("");
            let grant = params["grant"].as_bool().unwrap_or(true);
            match set_part_drawing_admin(
                &state.db,
                project_id,
                part_id,
                target_user_id,
                grant,
                user,
            ) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.setResourceAcl" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let kind = params["resourceKind"].as_str().unwrap_or("");
            let rid = params["resourceId"].as_str().unwrap_or("");
            let target_user_id = params["userId"].as_str().unwrap_or("");
            let role = params["role"].as_str().and_then(ResourceRole::parse);
            match set_resource_acl(&state.db, project_id, kind, rid, target_user_id, role, user) {
                Ok(_) => {
                    state
                        .ws_hub
                        .broadcast(
                            project_id,
                            &WsServerEvent::AclUpdated {
                                project_id: project_id.to_string(),
                                resource_kind: kind.to_string(),
                                resource_id: rid.to_string(),
                            },
                        )
                        .await;
                    RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
                }
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.collab.get" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let kind = params["resourceKind"].as_str().unwrap_or("");
            let rid = params["resourceId"].as_str().unwrap_or("");
            match get_resource_collaboration(&state.db, &state.keychain, project_id, kind, rid, user) {
                Ok(res) => RpcInnerResponse::ok(serde_json::to_value(res).unwrap()),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.collab.searchCandidates" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let kind = params["resourceKind"].as_str().unwrap_or("");
            let rid = params["resourceId"].as_str().unwrap_or("");
            let query = params["query"].as_str().unwrap_or("");
            let limit = params["limit"].as_u64().unwrap_or(8) as usize;
            match search_resource_collab_candidates(
                &state.db,
                &state.keychain,
                project_id,
                kind,
                rid,
                query,
                limit,
                user,
            ) {
                Ok(res) => RpcInnerResponse::ok(serde_json::to_value(res).unwrap()),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "project.collab.set" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let kind = params["resourceKind"].as_str().unwrap_or("");
            let rid = params["resourceId"].as_str().unwrap_or("");
            let target_user_id = params["userId"].as_str().unwrap_or("");
            let add = params["add"].as_bool().unwrap_or(true);
            match set_resource_collaborator(
                &state.db,
                &state.keychain,
                project_id,
                kind,
                rid,
                target_user_id,
                add,
                user,
            ) {
                Ok(res) => {
                    state
                        .ws_hub
                        .broadcast(
                            project_id,
                            &WsServerEvent::AclUpdated {
                                project_id: project_id.to_string(),
                                resource_kind: kind.to_string(),
                                resource_id: rid.to_string(),
                            },
                        )
                        .await;
                    RpcInnerResponse::ok(serde_json::to_value(res).unwrap())
                }
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "collab.listMine" => {
            match list_my_collaborations(&state.db, &state.keychain, user) {
                Ok(res) => RpcInnerResponse::ok(serde_json::to_value(res).unwrap()),
                Err(e) => RpcInnerResponse::err(500, e),
            }
        }
        "project.auditLogs" => {
            let project_id = params["projectId"].as_str().unwrap_or("");
            let limit = params["limit"].as_u64().unwrap_or(100) as usize;
            match get_audit_logs(&state.db, project_id, user, limit) {
                Ok(logs) => RpcInnerResponse::ok(serde_json::to_value(logs).unwrap()),
                Err(e) => RpcInnerResponse::err(403, e),
            }
        }
        "admin.setRegistrationPolicy" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let policy = params["policy"].as_str().unwrap_or("admin_only");
            if !matches!(policy, "admin_only" | "approval_required" | "auto_approve") {
                return RpcInnerResponse::err(400, "Invalid registration policy.");
            }
            let conn = state.db.conn.lock().unwrap();
            let _ = conn.execute(
                "UPDATE server_meta SET registration_policy = ?1 WHERE id = 1",
                params![policy],
            );
            RpcInnerResponse::ok(serde_json::json!({ "registrationPolicy": policy }))
        }
        "admin.backup.list" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let backups = match list_backups(&data_dir) {
                Ok(b) => b,
                Err(e) => return RpcInnerResponse::err(500, e),
            };
            let cfg = state.config.read().await;
            RpcInnerResponse::ok(serde_json::json!({
                "backups": backups,
                "config": {
                    "enabled": cfg.auto_backup_enabled,
                    "intervalHours": cfg.auto_backup_interval_hours,
                    "retainCount": cfg.auto_backup_retain_count,
                    "includeProjects": cfg.auto_backup_include_projects,
                }
            }))
        }
        "admin.backup.create" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let include_projects = params["includeProjects"].as_bool().unwrap_or(true);
            match create_backup(
                &state.db,
                &state.project_locks,
                &data_dir,
                "manual",
                None,
                include_projects,
            )
            .await
            {
                Ok(entry) => RpcInnerResponse::ok(serde_json::to_value(entry).unwrap()),
                Err(e) => RpcInnerResponse::err(500, e),
            }
        }
        "admin.backup.downloadChunk" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let id = params["id"].as_str().unwrap_or("");
            let clean_id = match validate_backup_id(id) {
                Ok(c) => c,
                Err(e) => return RpcInnerResponse::err(400, e),
            };
            let path = backups_dir(&data_dir).join(clean_id);
            if !path.is_file() {
                return RpcInnerResponse::err(404, "Backup file not found.");
            }
            let offset = params["offset"].as_u64().unwrap_or(0);
            let length = params["length"].as_u64().unwrap_or(4 * 1024 * 1024).min(4 * 1024 * 1024);
            let total_bytes = match std::fs::metadata(&path) {
                Ok(m) => m.len(),
                Err(e) => return RpcInnerResponse::err(500, e.to_string()),
            };
            if offset >= total_bytes {
                return RpcInnerResponse::ok(serde_json::json!({
                    "chunkBase64": "",
                    "totalBytes": total_bytes,
                    "done": true,
                }));
            }
            use std::io::{Read, Seek, SeekFrom};
            let mut f = match std::fs::File::open(&path) {
                Ok(f) => f,
                Err(e) => return RpcInnerResponse::err(500, e.to_string()),
            };
            if let Err(e) = f.seek(SeekFrom::Start(offset)) {
                return RpcInnerResponse::err(500, e.to_string());
            }
            let to_read = (total_bytes - offset).min(length) as usize;
            let mut buf = vec![0u8; to_read];
            if let Err(e) = f.read_exact(&mut buf) {
                return RpcInnerResponse::err(500, e.to_string());
            }
            let done = offset + (to_read as u64) >= total_bytes;
            RpcInnerResponse::ok(serde_json::json!({
                "chunkBase64": B64.encode(buf),
                "totalBytes": total_bytes,
                "done": done,
            }))
        }
        "admin.backup.uploadInit" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let dir = backups_dir(&data_dir);
            if let Err(e) = std::fs::create_dir_all(&dir) {
                return RpcInnerResponse::err(500, e.to_string());
            }
            let now = Instant::now();
            let mut stale = Vec::new();
            {
                let mut uploads = state.pending_backup_uploads.write().await;
                uploads.retain(|_, p| {
                    if now.duration_since(p.created_at) > Duration::from_secs(3600) {
                        stale.push(p.temp_path.clone());
                        false
                    } else {
                        true
                    }
                });
            }
            for p in stale {
                let _ = std::fs::remove_file(p);
            }
            let upload_id = Uuid::new_v4().to_string();
            let temp_path = dir.join(format!("upload-{upload_id}.backup.part"));
            if let Err(e) = std::fs::File::create(&temp_path) {
                return RpcInnerResponse::err(500, format!("Failed to create temp backup file: {e}"));
            }
            state.pending_backup_uploads.write().await.insert(
                upload_id.clone(),
                PendingImport {
                    temp_path,
                    user_id: user.user_id.clone(),
                    created_at: now,
                    total_bytes: 0,
                },
            );
            RpcInnerResponse::ok(serde_json::json!({ "uploadId": upload_id }))
        }
        "admin.backup.uploadChunk" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let upload_id = params["uploadId"].as_str().unwrap_or("");
            let b64 = params["chunkBase64"].as_str().unwrap_or("");
            let Ok(bytes) = B64.decode(b64) else {
                return RpcInnerResponse::err(400, "Invalid base64 chunk.");
            };
            let mut uploads = state.pending_backup_uploads.write().await;
            let Some(pending) = uploads.get_mut(upload_id) else {
                return RpcInnerResponse::err(404, "Backup upload session not found or expired.");
            };
            if pending.user_id != user.user_id {
                return RpcInnerResponse::err(403, "Forbidden: upload belongs to another user.");
            }
            let mut file = match std::fs::OpenOptions::new().append(true).open(&pending.temp_path) {
                Ok(f) => f,
                Err(e) => return RpcInnerResponse::err(500, e.to_string()),
            };
            if let Err(e) = std::io::Write::write_all(&mut file, &bytes) {
                return RpcInnerResponse::err(500, e.to_string());
            }
            pending.total_bytes = pending.total_bytes.saturating_add(bytes.len() as u64);
            RpcInnerResponse::ok(serde_json::json!({ "receivedBytes": pending.total_bytes }))
        }
        "admin.backup.uploadFinish" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let upload_id = params["uploadId"].as_str().unwrap_or("");
            let pending = {
                let mut uploads = state.pending_backup_uploads.write().await;
                let Some(existing) = uploads.get(upload_id) else {
                    return RpcInnerResponse::err(404, "Backup upload session not found or expired.");
                };
                if existing.user_id != user.user_id {
                    return RpcInnerResponse::err(403, "Forbidden: upload belongs to another user.");
                }
                uploads.remove(upload_id).unwrap()
            };
            let res = finalize_uploaded_backup(&pending.temp_path, &data_dir);
            if res.is_err() {
                let _ = std::fs::remove_file(&pending.temp_path);
            }
            match res {
                Ok(entry) => RpcInnerResponse::ok(serde_json::to_value(entry).unwrap()),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.backup.uploadAbort" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let upload_id = params["uploadId"].as_str().unwrap_or("");
            let removed = {
                let mut uploads = state.pending_backup_uploads.write().await;
                if uploads.get(upload_id).is_some_and(|p| p.user_id == user.user_id) {
                    uploads.remove(upload_id)
                } else {
                    None
                }
            };
            if let Some(p) = removed {
                let _ = std::fs::remove_file(&p.temp_path);
            }
            RpcInnerResponse::ok(serde_json::json!({ "ok": true }))
        }
        "admin.backup.restore" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let id = params["id"].as_str().unwrap_or("");
            match restore_backup(&state.db, &state.project_locks, &data_dir, id).await {
                Ok(pre_restore) => {
                    let cfg_path = default_config_path(&data_dir);
                    if cfg_path.is_file() {
                        if let Ok(reloaded) = load_or_init_config(&cfg_path, &data_dir) {
                            *state.config.write().await = reloaded;
                        }
                    }
                    state.sessions.write().await.retain(|sid, _| sid == session_id);
                    RpcInnerResponse::ok(serde_json::json!({
                        "ok": true,
                        "preRestoreBackup": pre_restore,
                    }))
                }
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.backup.delete" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let id = params["id"].as_str().unwrap_or("");
            match delete_backup(&data_dir, id) {
                Ok(_) => RpcInnerResponse::ok(serde_json::json!({ "ok": true })),
                Err(e) => RpcInnerResponse::err(400, e),
            }
        }
        "admin.backup.updateConfig" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let enabled = params["enabled"].as_bool().unwrap_or(false);
            let interval_hours = params["intervalHours"].as_u64().unwrap_or(24).clamp(1, 720) as u32;
            let retain_count = params["retainCount"].as_u64().unwrap_or(7).clamp(1, 100) as u32;
            let mut cfg = state.config.write().await;
            let include_projects = params["includeProjects"]
                .as_bool()
                .unwrap_or(cfg.auto_backup_include_projects);
            cfg.auto_backup_enabled = enabled;
            cfg.auto_backup_interval_hours = interval_hours;
            cfg.auto_backup_retain_count = retain_count;
            cfg.auto_backup_include_projects = include_projects;
            let cfg_path = default_config_path(&cfg.data_dir);
            if let Err(e) = save_config(&cfg_path, &cfg) {
                return RpcInnerResponse::err(500, e);
            }
            RpcInnerResponse::ok(serde_json::json!({
                "enabled": cfg.auto_backup_enabled,
                "intervalHours": cfg.auto_backup_interval_hours,
                "retainCount": cfg.auto_backup_retain_count,
                "includeProjects": cfg.auto_backup_include_projects,
            }))
        }
        "admin.updateNetworkConfig" => {
            if !user.is_server_admin {
                return RpcInnerResponse::err(403, "Server Admin required.");
            }
            let host = params["host"].as_str().unwrap_or("").trim().to_string();
            let Some(port_u64) = params["port"].as_u64() else {
                return RpcInnerResponse::err(400, "Invalid port.");
            };
            if host.is_empty() || port_u64 == 0 || port_u64 > 65535 {
                return RpcInnerResponse::err(400, "Invalid host or port (1-65535).");
            }
            let port = port_u64 as u16;
            let mut cfg = state.config.write().await;
            cfg.host = host.clone();
            cfg.port = port;
            let cfg_path = default_config_path(&cfg.data_dir);
            if let Err(e) = save_config(&cfg_path, &cfg) {
                return RpcInnerResponse::err(500, e);
            }
            RpcInnerResponse::ok(serde_json::json!({
                "listenHost": host,
                "listenPort": port,
                "restartRequired": true,
            }))
        }
        "server.status" => {
            let (cpu_pct, mem_used, mem_total) = {
                let mut sys = state.sys.lock().unwrap_or_else(|e| e.into_inner());
                sys.refresh_memory();
                let mem_total = sys.total_memory();
                if let Ok(pid) = sysinfo::get_current_pid() {
                    sys.refresh_processes_specifics(
                        ProcessesToUpdate::Some(&[pid]),
                        false,
                        ProcessRefreshKind::nothing().with_cpu().with_memory(),
                    );
                    if let Some(proc_info) = sys.process(pid) {
                        let cpu_count = sys.cpus().len().max(1) as f32;
                        let cpu_pct = (proc_info.cpu_usage() / cpu_count).clamp(0.0, 100.0);
                        (cpu_pct, proc_info.memory(), mem_total)
                    } else {
                        (0.0, 0, mem_total)
                    }
                } else {
                    (0.0, 0, mem_total)
                }
            };

            let canonical_data = std::fs::canonicalize(&data_dir).unwrap_or_else(|_| data_dir.clone());
            let disks = Disks::new_with_refreshed_list();
            let mut best_disk: Option<(usize, u64)> = None;
            for d in disks.list() {
                let mp = d.mount_point();
                if canonical_data.starts_with(mp) {
                    let len = mp.as_os_str().len();
                    if best_disk.map_or(true, |(best_len, _)| len > best_len) {
                        best_disk = Some((len, d.total_space()));
                    }
                }
            }
            let disk_total = best_disk.map(|(_, t)| t).unwrap_or(0);
            let data_dir_bytes = dir_size_bytes(&data_dir);
            let enc_mode = is_encrypted_mode(&state.db).unwrap_or(false);
            let cfg = state.config.read().await;
            RpcInnerResponse::ok(serde_json::json!({
                "running": true,
                "uptimeSeconds": state.started_at.elapsed().as_secs(),
                "serverVersion": SERVER_VERSION,
                "protocolVersion": PROTOCOL_VERSION,
                "fingerprint": state.fingerprint,
                "listenHost": cfg.host,
                "listenPort": cfg.port,
                "encryptedMode": enc_mode,
                "cpuUsagePercent": cpu_pct,
                "memoryUsedBytes": mem_used,
                "memoryTotalBytes": mem_total,
                "diskUsedBytes": data_dir_bytes,
                "diskTotalBytes": disk_total,
                "dataDirBytes": data_dir_bytes,
            }))
        }
        "server.sessions" => {
            let now = Instant::now();
            let sessions = state.sessions.read().await;
            let mut items: Vec<_> = sessions
                .iter()
                .filter(|(id, s)| {
                    !s.is_expired(now)
                        && (user.is_server_admin
                            || s.user_id.as_deref() == Some(user.user_id.as_str())
                            || id.as_str() == session_id)
                })
                .map(|(id, s)| (s.last_active, id.clone(), s))
                .collect();
            items.sort_by(|a, b| b.0.cmp(&a.0));
            let payload: Vec<serde_json::Value> = items
                .into_iter()
                .map(|(_, id, s)| {
                    serde_json::json!({
                        "sessionId": id,
                        "isCurrent": id == session_id,
                        "clientType": s.client_type,
                        "os": s.os,
                        "browser": s.browser,
                        "userAgent": s.user_agent,
                        "remoteAddr": s.remote_addr,
                        "authenticated": s.user_id.is_some(),
                        "username": s.username,
                        "displayName": s.display_name,
                        "isServerAdmin": s.is_server_admin,
                        "createdAt": s.created_at_utc,
                        "lastActiveAt": s.last_active_utc,
                        "loggedInAt": s.logged_in_at_utc,
                    })
                })
                .collect();
            RpcInnerResponse::ok(serde_json::Value::Array(payload))
        }
        "server.killSession" => {
            let target_id = params["sessionId"].as_str().unwrap_or("");
            if target_id.is_empty() {
                return RpcInnerResponse::err(400, "Missing sessionId.");
            }
            let removed_token = {
                let mut sessions = state.sessions.write().await;
                let Some(target) = sessions.get(target_id) else {
                    return RpcInnerResponse::err(404, "Session not found.");
                };
                let allowed = user.is_server_admin
                    || target.user_id.as_deref() == Some(user.user_id.as_str())
                    || target_id == session_id;
                if !allowed {
                    return RpcInnerResponse::err(403, "Forbidden: cannot kill another user's session.");
                }
                sessions.remove(target_id).and_then(|s| s.auth_token)
            };
            if let Some(tok) = removed_token {
                let _ = logout_session(&state.db, &tok);
            }
            RpcInnerResponse::ok(serde_json::json!({
                "ok": true,
                "killedSelf": target_id == session_id,
            }))
        }
        _ => RpcInnerResponse::err(404, format!("Unknown RPC method '{method}'")),
    }
}

fn dir_size_bytes(path: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    let mut total = 0u64;
    for entry in entries.flatten() {
        let p = entry.path();
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                total = total.saturating_add(meta.len());
            } else if meta.is_dir() {
                total = total.saturating_add(dir_size_bytes(&p));
            }
        }
    }
    total
}
