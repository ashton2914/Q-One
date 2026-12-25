use crate::auth::AuthenticatedUser;
use crate::db::Db;
use crate::keychain::{
    generate_project_qone_password, hash_password, is_encrypted_mode, smk_decrypt, smk_encrypt,
    verify_password, KeychainState,
};
use crate::part_rbac::{
    can_manage_any_scope, filter_parts_rooted_subtree, is_effective_project_admin,
    project_has_part_acls, resolve_project_part_caps, user_has_any_part_access, EffectivePartCaps,
    ModuleAccessLevel,
};
use chrono::Utc;
use qone_core::archive::{stream_assemble_qone_from_blobs, stream_extract_qone_to_blobs};
use qone_core::crypto::{encrypt_qone_stream, EncryptedSeekableReader, QONE_ENC_MAGIC};
use qone_core::model::{
    Annotset, Dimension, DrawingEntry, MeasurementDataset, MetrologyDesign, Part, PointGroup,
    ProjectAssetEntry, ProjectData, CURRENT_SCHEMA_VERSION,
};
use qone_core::permissions::{authorize, PermissionContext, ProjectAction, ResourceRole};
use qone_core::sync::{AuditLogEntry, ConflictPayload, SyncUnitKind};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tempfile::NamedTempFile;
use tokio::sync::{Mutex as AsyncMutex, RwLock as AsyncRwLock, RwLockReadGuard, RwLockWriteGuard};
use uuid::Uuid;

#[derive(Default)]
pub struct ProjectLocks {
    mode_lock: AsyncRwLock<()>,
    locks: std::sync::Mutex<HashMap<String, Arc<AsyncMutex<()>>>>,
}

impl ProjectLocks {
    pub async fn mode_read(&self) -> RwLockReadGuard<'_, ()> {
        self.mode_lock.read().await
    }

    pub async fn mode_write(&self) -> RwLockWriteGuard<'_, ()> {
        self.mode_lock.write().await
    }

    pub fn get(&self, project_id: &str) -> Arc<AsyncMutex<()>> {
        let mut guard = self.locks.lock().unwrap();
        guard
            .entry(project_id.to_string())
            .or_insert_with(|| Arc::new(AsyncMutex::new(())))
            .clone()
    }
}

fn is_blob_encrypted(path: &Path) -> Result<bool, String> {
    let mut f = File::open(path).map_err(|e| e.to_string())?;
    let mut magic = [0u8; 8];
    let n = f.read(&mut magic).map_err(|e| e.to_string())?;
    Ok(n == 8 && &magic == QONE_ENC_MAGIC)
}

fn find_part_id_for_drawing(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    drawing_id: &str,
) -> Result<Option<String>, String> {
    let row: Option<(Vec<u8>, bool)> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT payload_json, is_smk_encrypted FROM project_units WHERE project_id = ?1 AND unit_key = 'part_tree'",
            params![project_id],
            |r| Ok((r.get(0)?, r.get::<_, i64>(1)? != 0)),
        )
        .optional()
        .map_err(|e| e.to_string())?
    };
    let Some((blob, is_enc)) = row else {
        return Ok(None);
    };
    let val = decode_unit_payload(keychain, &blob, is_enc)?;
    let Some(parts) = val
        .as_array()
        .or_else(|| val.get("parts").and_then(|p| p.as_array()))
    else {
        return Ok(None);
    };
    for part in parts {
        let part_id = part.get("id").and_then(|v| v.as_str());
        let drw_ids = part
            .get("drawingIds")
            .or_else(|| part.get("drawing_ids"))
            .and_then(|v| v.as_array());
        if let (Some(pid), Some(ids)) = (part_id, drw_ids) {
            if ids.iter().any(|d| d.as_str() == Some(drawing_id)) {
                return Ok(Some(pid.to_string()));
            }
        }
    }
    Ok(None)
}

fn validate_locked_lifecycle_mutation(
    kind: &SyncUnitKind,
    old_snap: &serde_json::Value,
    new_payload: &serde_json::Value,
) -> Result<(), String> {
    match kind {
        SyncUnitKind::Annotset(_) => {
            if new_payload.get("drawingId") != old_snap.get("drawingId")
                || new_payload.get("dimensions") != old_snap.get("dimensions")
                || new_payload.get("pointGroups") != old_snap.get("pointGroups")
            {
                return Err("Forbidden: locked annotset contents cannot be modified.".to_string());
            }
            let old_ann = old_snap.get("annotset").and_then(|v| v.as_object());
            let new_ann = new_payload.get("annotset").and_then(|v| v.as_object());
            if let (Some(oa), Some(na)) = (old_ann, new_ann) {
                for key in ["id", "createdAt", "createdBy", "reviewResults", "pageGrids", "discussions"] {
                    if na.get(key) != oa.get(key) {
                        return Err("Forbidden: locked annotset contents cannot be modified.".to_string());
                    }
                }
            } else {
                return Err("Invalid annotset payload.".to_string());
            }
            Ok(())
        }
        SyncUnitKind::Mtd(_) => {
            let old_obj = old_snap.as_object();
            let new_obj = new_payload.as_object();
            if let (Some(oo), Some(no)) = (old_obj, new_obj) {
                for (k, v) in oo {
                    if matches!(k.as_str(), "locked" | "lockedAt" | "name" | "updatedAt" | "updatedBy") {
                        continue;
                    }
                    if no.get(k) != Some(v) {
                        return Err("Forbidden: locked MTD contents cannot be modified.".to_string());
                    }
                }
                for k in no.keys() {
                    if !matches!(k.as_str(), "locked" | "lockedAt" | "name" | "updatedAt" | "updatedBy")
                        && !oo.contains_key(k)
                    {
                        return Err("Forbidden: locked MTD contents cannot be modified.".to_string());
                    }
                }
                Ok(())
            } else {
                Err("Invalid MTD payload.".to_string())
            }
        }
        _ => Ok(()),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotsetUnitPayload {
    pub drawing_id: String,
    pub annotset: Annotset,
    #[serde(default)]
    pub dimensions: Vec<Dimension>,
    #[serde(default)]
    pub point_groups: Vec<PointGroup>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitEnvelope {
    pub unit_key: String,
    pub version: u64,
    pub updated_at: String,
    pub updated_by: String,
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
    pub is_project_admin: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectOutline {
    pub id: String,
    pub name: String,
    pub units: Vec<UnitSummary>,
    pub part_capabilities: HashMap<String, EffectivePartCaps>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitSummary {
    pub unit_key: String,
    pub version: u64,
    pub updated_at: String,
    pub updated_by: String,
}

#[derive(Debug)]
pub enum CommitError {
    Conflict(ConflictPayload),
    Forbidden(String),
    Other(String),
}

pub fn project_blobs_dir(data_dir: &Path, project_id: &str) -> PathBuf {
    data_dir.join("projects").join(project_id).join("blobs")
}

fn blob_file_name(archive_path: &str) -> String {
    archive_path.replace('/', "_")
}

fn read_project_password(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
) -> Result<Option<String>, String> {
    if !is_encrypted_mode(db)? {
        return Ok(None);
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
    match enc_pw {
        Some(blob) => {
            let bytes = smk_decrypt(&smk, &blob)?;
            let pw = String::from_utf8(bytes).map_err(|_| "Corrupted project key".to_string())?;
            Ok(Some(pw))
        }
        None => Ok(None),
    }
}

fn encode_unit_payload(
    keychain: &KeychainState,
    encrypted_mode: bool,
    payload: &serde_json::Value,
) -> Result<(Vec<u8>, bool), String> {
    let raw = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    if encrypted_mode {
        let smk = keychain.get_smk()?;
        Ok((smk_encrypt(&smk, &raw)?, true))
    } else {
        Ok((raw, false))
    }
}

fn decode_unit_payload(
    keychain: &KeychainState,
    blob: &[u8],
    is_smk_encrypted: bool,
) -> Result<serde_json::Value, String> {
    let raw = if is_smk_encrypted {
        let smk = keychain.get_smk()?;
        smk_decrypt(&smk, blob)?
    } else {
        blob.to_vec()
    };
    serde_json::from_slice(&raw).map_err(|e| format!("Invalid unit JSON: {e}"))
}

fn append_audit_log(
    conn: &rusqlite::Connection,
    project_id: &str,
    actor: &AuthenticatedUser,
    resource_kind: &str,
    resource_id: &str,
    resource_name: &str,
    action: &str,
    summary: &str,
) -> Result<(), String> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO audit_logs (id, project_id, timestamp, actor_user_id, actor_username, resource_kind, resource_id, resource_name, action, summary)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            project_id,
            now,
            actor.user_id,
            actor.username,
            resource_kind,
            resource_id,
            resource_name,
            action,
            summary
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn create_empty_project(
    db: &Db,
    keychain: &KeychainState,
    data_dir: &Path,
    name: &str,
    creator: &AuthenticatedUser,
) -> Result<String, String> {
    let project_id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let enc_mode = is_encrypted_mode(db)?;
    let (payload_bytes, is_enc) =
        encode_unit_payload(keychain, enc_mode, &serde_json::json!(Vec::<Part>::new()))?;

    fs::create_dir_all(project_blobs_dir(data_dir, &project_id))
        .map_err(|e| format!("Failed to create project blobs dir: {e}"))?;

    let enc_proj_key = if enc_mode {
        let smk = keychain.get_smk()?;
        let pw = generate_project_qone_password();
        Some(smk_encrypt(&smk, pw.as_bytes())?)
    } else {
        None
    };

    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO projects (id, name, created_at, updated_at, created_by) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![project_id, name.trim(), now, now, creator.username],
    )
    .map_err(|e| e.to_string())?;
    if let Some(blob) = enc_proj_key {
        tx.execute(
            "INSERT INTO project_keys (project_id, encrypted_qone_password) VALUES (?1, ?2)",
            params![project_id, blob],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "INSERT INTO project_members (project_id, user_id, is_project_admin) VALUES (?1, ?2, 1)",
        params![project_id, creator.user_id],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO project_units (project_id, unit_key, version, updated_at, updated_by, payload_json, is_smk_encrypted)
         VALUES (?1, 'part_tree', 1, ?2, ?3, ?4, ?5)",
        params![project_id, now, creator.username, payload_bytes, is_enc as i64],
    )
    .map_err(|e| e.to_string())?;
    append_audit_log(
        &tx,
        &project_id,
        creator,
        "project",
        &project_id,
        name.trim(),
        "create",
        "Created empty project",
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(project_id)
}

pub fn rename_project(
    db: &Db,
    project_id: &str,
    new_name: &str,
    actor: &AuthenticatedUser,
) -> Result<String, String> {
    let trimmed = new_name.trim();
    if trimmed.is_empty() {
        return Err("Project name cannot be empty.".to_string());
    }
    let now = Utc::now().to_rfc3339();
    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    if !actor.is_server_admin {
        let is_proj_admin: Option<i64> = tx
            .query_row(
                "SELECT is_project_admin FROM project_members WHERE project_id = ?1 AND user_id = ?2",
                params![project_id, actor.user_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if is_proj_admin != Some(1) {
            return Err("Forbidden: project admin or server admin required.".to_string());
        }
    }
    let updated = tx
        .execute(
            "UPDATE projects SET name = ?1, updated_at = ?2 WHERE id = ?3",
            params![trimmed, now, project_id],
        )
        .map_err(|e| e.to_string())?;
    if updated == 0 {
        return Err("Project not found.".to_string());
    }
    let _ = append_audit_log(
        &tx,
        project_id,
        actor,
        "project",
        project_id,
        trimmed,
        "rename",
        &format!("Renamed project to {trimmed}"),
    );
    tx.commit().map_err(|e| e.to_string())?;
    Ok(trimmed.to_string())
}

fn write_blob_to_disk(
    blob_path: &Path,
    reader: &mut dyn Read,
    project_pw: Option<&str>,
) -> Result<(), String> {
    let parent = blob_path.parent().unwrap_or_else(|| Path::new("."));
    let mut temp = NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    if let Some(pw) = project_pw {
        let mut plain_temp = NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
        io::copy(reader, plain_temp.as_file_mut()).map_err(|e| e.to_string())?;
        let len = plain_temp.as_file().metadata().map_err(|e| e.to_string())?.len();
        use std::io::{Seek, SeekFrom};
        plain_temp.as_file_mut().seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
        encrypt_qone_stream(plain_temp.as_file_mut(), len, temp.as_file_mut(), pw)
            .map_err(|e| e.to_string())?;
    } else {
        io::copy(reader, temp.as_file_mut()).map_err(|e| e.to_string())?;
    }
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    temp.persist(blob_path).map_err(|e| e.error.to_string())?;
    Ok(())
}

pub async fn import_qone_project(
    db: &Db,
    keychain: &KeychainState,
    locks: &ProjectLocks,
    data_dir: &Path,
    qone_path: &Path,
    import_password: Option<&str>,
    creator: &AuthenticatedUser,
) -> Result<String, String> {
    let _mode_guard = locks.mode_read().await;
    let project_id = Uuid::new_v4().to_string();
    let blobs_dir = project_blobs_dir(data_dir, &project_id);
    fs::create_dir_all(&blobs_dir).map_err(|e| e.to_string())?;

    let enc_mode = is_encrypted_mode(db)?;
    let project_pw = if enc_mode {
        Some(generate_project_qone_password())
    } else {
        None
    };

    let project = stream_extract_qone_to_blobs(qone_path, import_password, |archive_path, reader| {
        let dest = blobs_dir.join(blob_file_name(archive_path));
        write_blob_to_disk(&dest, reader, project_pw.as_deref())
    })
    .map_err(|e| e.to_string())?;

    let now = Utc::now().to_rfc3339();
    let enc_proj_key = match &project_pw {
        Some(pw) => {
            let smk = keychain.get_smk()?;
            Some(smk_encrypt(&smk, pw.as_bytes())?)
        }
        None => None,
    };

    let mut units_to_insert: Vec<(String, serde_json::Value)> = Vec::new();
    units_to_insert.push((
        "part_tree".to_string(),
        serde_json::to_value(&project.parts).map_err(|e| e.to_string())?,
    ));

    let mut acl_entries: Vec<(&'static str, String)> = Vec::new();
    for drw in &project.drawings {
        let mut drw_shell = drw.clone();
        drw_shell.annotsets = Vec::new();
        units_to_insert.push((
            SyncUnitKind::Drawing(drw.id.clone()).unit_key(),
            serde_json::to_value(&drw_shell).map_err(|e| e.to_string())?,
        ));
        for ann in &drw.annotsets {
            let dims: Vec<Dimension> = project
                .dimensions
                .iter()
                .filter(|d| {
                    d.drawing_id.as_deref() == Some(drw.id.as_str())
                        && d.annotset_id.as_deref() == Some(ann.id.as_str())
                })
                .cloned()
                .collect();
            let pgs: Vec<PointGroup> = project
                .point_groups
                .iter()
                .filter(|pg| {
                    pg.drawing_id == drw.id && pg.annotset_id.as_deref() == Some(ann.id.as_str())
                })
                .cloned()
                .collect();
            let payload = AnnotsetUnitPayload {
                drawing_id: drw.id.clone(),
                annotset: ann.clone(),
                dimensions: dims,
                point_groups: pgs,
            };
            units_to_insert.push((
                SyncUnitKind::Annotset(ann.id.clone()).unit_key(),
                serde_json::to_value(&payload).map_err(|e| e.to_string())?,
            ));
            acl_entries.push(("annotset", ann.id.clone()));
        }
    }

    for mtd in &project.metrology_designs {
        units_to_insert.push((
            SyncUnitKind::Mtd(mtd.id.clone()).unit_key(),
            serde_json::to_value(mtd).map_err(|e| e.to_string())?,
        ));
        acl_entries.push(("mtd", mtd.id.clone()));
    }
    for meas in &project.measurements {
        units_to_insert.push((
            SyncUnitKind::Measurement(meas.id.clone()).unit_key(),
            serde_json::to_value(meas).map_err(|e| e.to_string())?,
        ));
        acl_entries.push(("measurement", meas.id.clone()));
    }
    for asset in &project.assets {
        units_to_insert.push((
            SyncUnitKind::Asset(asset.id.clone()).unit_key(),
            serde_json::to_value(asset).map_err(|e| e.to_string())?,
        ));
    }

    let mut encoded_units = Vec::with_capacity(units_to_insert.len());
    for (uk, val) in units_to_insert {
        let (bytes, is_enc) = encode_unit_payload(keychain, enc_mode, &val)?;
        encoded_units.push((uk, bytes, is_enc));
    }

    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO projects (id, name, created_at, updated_at, created_by) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![project_id, project.name, now, now, creator.username],
    )
    .map_err(|e| e.to_string())?;
    if let Some(blob) = enc_proj_key {
        tx.execute(
            "INSERT INTO project_keys (project_id, encrypted_qone_password) VALUES (?1, ?2)",
            params![project_id, blob],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "INSERT INTO project_members (project_id, user_id, is_project_admin) VALUES (?1, ?2, 1)",
        params![project_id, creator.user_id],
    )
    .map_err(|e| e.to_string())?;
    for part in &project.parts {
        tx.execute(
            "INSERT OR IGNORE INTO part_drawing_admins (project_id, part_id, user_id) VALUES (?1, ?2, ?3)",
            params![project_id, part.id, creator.user_id],
        )
        .map_err(|e| e.to_string())?;
    }
    for (kind, id) in acl_entries {
        tx.execute(
            "INSERT OR IGNORE INTO resource_acls (project_id, resource_kind, resource_id, user_id, role)
             VALUES (?1, ?2, ?3, ?4, 'owner')",
            params![project_id, kind, id, creator.user_id],
        )
        .map_err(|e| e.to_string())?;
    }
    for (uk, bytes, is_enc) in encoded_units {
        tx.execute(
            "INSERT INTO project_units (project_id, unit_key, version, updated_at, updated_by, payload_json, is_smk_encrypted)
             VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6)",
            params![project_id, uk, now, creator.username, bytes, is_enc as i64],
        )
        .map_err(|e| e.to_string())?;
    }
    append_audit_log(
        &tx,
        &project_id,
        creator,
        "project",
        &project_id,
        &project.name,
        "import",
        "Imported .qone project",
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(project_id)
}

pub async fn export_qone_project(
    db: &Db,
    keychain: &KeychainState,
    locks: &ProjectLocks,
    data_dir: &Path,
    project_id: &str,
    requester: &AuthenticatedUser,
    export_password: Option<&str>,
    dest_path: &Path,
) -> Result<(), String> {
    let _mode_guard = locks.mode_read().await;
    let project_mutex = locks.get(project_id);
    let _proj_guard = project_mutex.lock().await;
    let ctx = load_permission_context(db, project_id, &requester.user_id, None, None, false)?;
    if !requester.is_server_admin {
        authorize(&ctx, ProjectAction::ViewProject).map_err(|e| e.to_string())?;
    }

    let enc_mode = is_encrypted_mode(db)?;
    let server_proj_pw = read_project_password(db, keychain, project_id)?;

    let out_pw: Option<String> = if enc_mode {
        if requester.is_server_admin && export_password.is_none() {
            server_proj_pw.clone()
        } else {
            let pw = export_password
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    "An export password is required to export an encrypted project offline."
                        .to_string()
                })?;
            Some(pw.to_string())
        }
    } else {
        export_password
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };

    let (proj_name, created_at, updated_at, raw_units): (
        String,
        String,
        String,
        Vec<(String, Vec<u8>, bool)>,
    ) = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let (name, ca, ua): (String, String, String) = conn
            .query_row(
                "SELECT name, created_at, updated_at FROM projects WHERE id = ?1",
                params![project_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(|_| "Project not found.".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT unit_key, payload_json, is_smk_encrypted FROM project_units WHERE project_id = ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![project_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? != 0))
            })
            .map_err(|e| e.to_string())?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        (name, ca, ua, list)
    };

    let mut parts: Vec<Part> = Vec::new();
    let mut drawings_map: HashMap<String, DrawingEntry> = HashMap::new();
    let mut pending_annotsets: Vec<AnnotsetUnitPayload> = Vec::new();
    let mut dimensions: Vec<Dimension> = Vec::new();
    let mut point_groups: Vec<PointGroup> = Vec::new();
    let mut metrology_designs: Vec<MetrologyDesign> = Vec::new();
    let mut measurements: Vec<MeasurementDataset> = Vec::new();
    let mut assets: Vec<ProjectAssetEntry> = Vec::new();

    for (uk, blob, is_enc) in raw_units {
        let val = decode_unit_payload(keychain, &blob, is_enc)?;
        match SyncUnitKind::parse(&uk) {
            Some(SyncUnitKind::PartTree) => {
                parts = serde_json::from_value(val).map_err(|e| e.to_string())?;
            }
            Some(SyncUnitKind::Drawing(id)) => {
                let d: DrawingEntry = serde_json::from_value(val).map_err(|e| e.to_string())?;
                drawings_map.insert(id, d);
            }
            Some(SyncUnitKind::Annotset(_)) => {
                let payload: AnnotsetUnitPayload =
                    serde_json::from_value(val).map_err(|e| e.to_string())?;
                pending_annotsets.push(payload);
            }
            Some(SyncUnitKind::Mtd(_)) => {
                metrology_designs.push(serde_json::from_value(val).map_err(|e| e.to_string())?);
            }
            Some(SyncUnitKind::Measurement(_)) => {
                measurements.push(serde_json::from_value(val).map_err(|e| e.to_string())?);
            }
            Some(SyncUnitKind::Asset(_)) => {
                assets.push(serde_json::from_value(val).map_err(|e| e.to_string())?);
            }
            None => {}
        }
    }

    for payload in pending_annotsets {
        if let Some(drw) = drawings_map.get_mut(&payload.drawing_id) {
            drw.annotsets.push(payload.annotset);
        }
        dimensions.extend(payload.dimensions);
        point_groups.extend(payload.point_groups);
    }

    let project_data = ProjectData {
        schema_version: CURRENT_SCHEMA_VERSION,
        project_id: project_id.to_string(),
        name: proj_name,
        created_at,
        updated_at,
        parts,
        drawings: drawings_map.into_values().collect(),
        dimensions,
        point_groups,
        measurements,
        assets,
        metrology_designs,
        workspace_state: None,
    };

    let blobs_dir = project_blobs_dir(data_dir, project_id);
    stream_assemble_qone_from_blobs(dest_path, &project_data, out_pw.as_deref(), |archive_path| {
        let p = blobs_dir.join(blob_file_name(archive_path));
        let file = File::open(&p).map_err(|e| format!("Missing blob '{}': {e}", p.display()))?;
        if let Some(ref pw) = server_proj_pw {
            let len = file.metadata().map_err(|e| e.to_string())?.len();
            let enc = EncryptedSeekableReader::open(file, len, pw).map_err(|e| e.to_string())?;
            Ok(Box::new(enc))
        } else {
            Ok(Box::new(file))
        }
    })
}

pub fn load_permission_context(
    db: &Db,
    project_id: &str,
    user_id: &str,
    part_id: Option<&str>,
    resource: Option<(&str, &str)>,
    is_locked: bool,
) -> Result<PermissionContext, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let is_project_admin_opt: Option<i64> = conn
        .query_row(
            "SELECT is_project_admin FROM project_members WHERE project_id = ?1 AND user_id = ?2",
            params![project_id, user_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let is_member = is_project_admin_opt.is_some();
    let is_pa = is_project_admin_opt.unwrap_or(0);

    let is_part_drawing_admin = if is_member {
        if let Some(pid) = part_id {
            conn.query_row(
                "SELECT 1 FROM part_drawing_admins WHERE project_id = ?1 AND part_id = ?2 AND user_id = ?3",
                params![project_id, pid, user_id],
                |_| Ok(true),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or(false)
        } else {
            false
        }
    } else {
        false
    };

    let resource_role = if let Some((kind, rid)) = resource {
        let role_str: Option<String> = conn
            .query_row(
                "SELECT role FROM resource_acls WHERE project_id = ?1 AND resource_kind = ?2 AND resource_id = ?3 AND user_id = ?4",
                params![project_id, kind, rid, user_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        role_str.as_deref().and_then(ResourceRole::parse)
    } else {
        None
    };

    Ok(PermissionContext {
        is_member,
        is_project_admin: is_pa != 0,
        is_part_drawing_admin,
        resource_role,
        is_locked,
    })
}

fn build_drawing_part_map(parts: &[Part]) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for p in parts {
        for drw_id in &p.drawing_ids {
            map.insert(drw_id.clone(), p.id.clone());
        }
    }
    map
}

pub fn load_all_parts(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
) -> Result<(u64, Vec<Part>), String> {
    let row: Option<(u64, Vec<u8>, bool)> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT version, payload_json, is_smk_encrypted
             FROM project_units WHERE project_id = ?1 AND unit_key = 'part_tree'",
            params![project_id],
            |r| Ok((r.get::<_, i64>(0)? as u64, r.get(1)?, r.get::<_, i64>(2)? != 0)),
        )
        .optional()
        .map_err(|e| e.to_string())?
    };
    let Some((ver, blob, is_enc)) = row else {
        return Ok((0, Vec::new()));
    };
    let val = decode_unit_payload(keychain, &blob, is_enc)?;
    let parts: Vec<Part> = serde_json::from_value(val).unwrap_or_default();
    Ok((ver, parts))
}

fn resolve_unit_part_id(
    unit_key: &str,
    payload: Option<&serde_json::Value>,
    drawing_part_map: &HashMap<String, String>,
) -> Option<String> {
    if let Some(drw_id) = unit_key.strip_prefix("drawing:") {
        if let Some(pid) = drawing_part_map.get(drw_id) {
            return Some(pid.clone());
        }
    }
    let p = payload?;
    if let Some(pid) = p.get("partId").and_then(|v| v.as_str()) {
        if !pid.is_empty() {
            return Some(pid.to_string());
        }
    }
    if let Some(drw_id) = p.get("drawingId").and_then(|v| v.as_str()) {
        if let Some(pid) = drawing_part_map.get(drw_id) {
            return Some(pid.clone());
        }
    }
    None
}

fn can_view_unit(unit_key: &str, caps: &EffectivePartCaps) -> bool {
    match SyncUnitKind::parse(unit_key) {
        Some(SyncUnitKind::Drawing(_)) => caps.drawing_role >= ModuleAccessLevel::Access,
        Some(SyncUnitKind::Annotset(_)) => caps.annotset_role >= ModuleAccessLevel::Access,
        Some(SyncUnitKind::Mtd(_)) => caps.metrology_role >= ModuleAccessLevel::Access,
        Some(SyncUnitKind::Measurement(_)) => caps.measurement_role >= ModuleAccessLevel::Access,
        _ => caps.can_view,
    }
}

pub fn get_unit(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    unit_key: &str,
    user: &AuthenticatedUser,
) -> Result<UnitEnvelope, String> {
    let has_acls = project_has_part_acls(db, project_id)?;
    let (_, all_parts) = load_all_parts(db, keychain, project_id)?;
    let caps = resolve_project_part_caps(db, project_id, user, &all_parts)?;
    let is_pa = is_effective_project_admin(db, project_id, user)?;
    if !is_pa {
        let ctx = load_permission_context(db, project_id, &user.user_id, None, None, false)?;
        let has_any_visible = caps.values().any(|c| c.can_view);
        if !ctx.is_member && !has_any_visible {
            return Err("Forbidden: user is not a member of this project.".to_string());
        }
        if has_acls && !has_any_visible {
            return Err("Forbidden: no visible parts in this project.".to_string());
        }
    }

    let row: Option<(u64, String, String, Vec<u8>, bool)> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT version, updated_at, updated_by, payload_json, is_smk_encrypted
             FROM project_units WHERE project_id = ?1 AND unit_key = ?2",
            params![project_id, unit_key],
            |r| {
                Ok((
                    r.get::<_, i64>(0)? as u64,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get::<_, i64>(4)? != 0,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
    };

    let (version, updated_at, updated_by, blob, is_enc) =
        row.ok_or_else(|| format!("Unit '{unit_key}' not found."))?;
    let mut payload = decode_unit_payload(keychain, &blob, is_enc)?;

    if unit_key == "part_tree" {
        let filtered = filter_parts_rooted_subtree(&all_parts, &caps);
        payload = serde_json::to_value(filtered).map_err(|e| e.to_string())?;
    } else if has_acls && !is_pa {
        let drw_map = build_drawing_part_map(&all_parts);
        if let Some(pid) = resolve_unit_part_id(unit_key, Some(&payload), &drw_map) {
            if !caps.get(&pid).is_some_and(|c| can_view_unit(unit_key, c)) {
                return Err("Forbidden: module access required.".to_string());
            }
        }
    }

    Ok(UnitEnvelope {
        unit_key: unit_key.to_string(),
        version,
        updated_at,
        updated_by,
        payload,
    })
}

pub fn get_units_batch(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    unit_keys: Option<&[String]>,
    prefixes: Option<&[String]>,
    user: &AuthenticatedUser,
) -> Result<Vec<UnitEnvelope>, String> {
    let has_acls = project_has_part_acls(db, project_id)?;
    let (_, all_parts) = load_all_parts(db, keychain, project_id)?;
    let caps = resolve_project_part_caps(db, project_id, user, &all_parts)?;
    let is_pa = is_effective_project_admin(db, project_id, user)?;
    if !is_pa {
        let ctx = load_permission_context(db, project_id, &user.user_id, None, None, false)?;
        let has_any_visible = caps.values().any(|c| c.can_view);
        if !ctx.is_member && !has_any_visible {
            return Err("Forbidden: user is not a member of this project.".to_string());
        }
        if has_acls && !has_any_visible {
            return Err("Forbidden: no visible parts in this project.".to_string());
        }
    }

    let raw_rows: Vec<(String, u64, String, String, Vec<u8>, bool)> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT unit_key, version, updated_at, updated_by, payload_json, is_smk_encrypted
                 FROM project_units WHERE project_id = ?1",
            )
            .map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map(params![project_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)? as u64,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get::<_, i64>(5)? != 0,
                ))
            })
            .map_err(|e| e.to_string())?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    let key_filter: Option<std::collections::HashSet<&str>> =
        unit_keys.map(|ks| ks.iter().map(String::as_str).collect());
    let drw_map = build_drawing_part_map(&all_parts);
    let mut out = Vec::new();

    for (unit_key, version, updated_at, updated_by, blob, is_enc) in raw_rows {
        let matches_key = key_filter
            .as_ref()
            .map(|set| set.contains(unit_key.as_str()))
            .unwrap_or(false);
        let matches_prefix = prefixes
            .map(|ps| ps.iter().any(|p| unit_key.starts_with(p.as_str())))
            .unwrap_or(false);
        if key_filter.is_some() || prefixes.is_some() {
            if !matches_key && !matches_prefix {
                continue;
            }
        }

        let mut payload = decode_unit_payload(keychain, &blob, is_enc)?;
        if unit_key == "part_tree" {
            let filtered = filter_parts_rooted_subtree(&all_parts, &caps);
            payload = serde_json::to_value(filtered).map_err(|e| e.to_string())?;
        } else if has_acls && !is_pa {
            if let Some(pid) = resolve_unit_part_id(&unit_key, Some(&payload), &drw_map) {
                if !caps.get(&pid).is_some_and(|c| can_view_unit(&unit_key, c)) {
                    continue;
                }
            }
        }

        out.push(UnitEnvelope {
            unit_key,
            version,
            updated_at,
            updated_by,
            payload,
        });
    }

    Ok(out)
}

pub fn get_project_outline(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    user: &AuthenticatedUser,
) -> Result<ProjectOutline, String> {
    let has_acls = project_has_part_acls(db, project_id)?;
    let (_, all_parts) = load_all_parts(db, keychain, project_id)?;
    let caps = resolve_project_part_caps(db, project_id, user, &all_parts)?;
    let is_pa = is_effective_project_admin(db, project_id, user)?;
    if !is_pa {
        let ctx = load_permission_context(db, project_id, &user.user_id, None, None, false)?;
        let has_any_visible = caps.values().any(|c| c.can_view);
        if !ctx.is_member && !has_any_visible {
            return Err("Forbidden: user is not a member of this project.".to_string());
        }
        if has_acls && !has_any_visible {
            return Err("Forbidden: no visible parts in this project.".to_string());
        }
    }

    let drw_map = build_drawing_part_map(&all_parts);
    let (name, raw_rows) = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let name: String = conn
            .query_row(
                "SELECT name FROM projects WHERE id = ?1",
                params![project_id],
                |r| r.get(0),
            )
            .map_err(|_| "Project not found.".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT unit_key, version, updated_at, updated_by, payload_json, is_smk_encrypted
                 FROM project_units WHERE project_id = ?1 ORDER BY unit_key",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![project_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)? as u64,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Vec<u8>>(4)?,
                    r.get::<_, i64>(5)? != 0,
                ))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        (name, rows)
    };

    let mut units = Vec::new();
    for (unit_key, version, updated_at, updated_by, blob, is_enc) in raw_rows {
        if has_acls && !is_pa && unit_key != "part_tree" {
            let pid = if unit_key.starts_with("drawing:") {
                resolve_unit_part_id(&unit_key, None, &drw_map)
            } else {
                let decoded = decode_unit_payload(keychain, &blob, is_enc).ok();
                resolve_unit_part_id(&unit_key, decoded.as_ref(), &drw_map)
            };
            if let Some(ref p) = pid {
                if !caps.get(p).is_some_and(|c| can_view_unit(&unit_key, c)) {
                    continue;
                }
            }
        }
        units.push(UnitSummary {
            unit_key,
            version,
            updated_at,
            updated_by,
        });
    }
    Ok(ProjectOutline {
        id: project_id.to_string(),
        name,
        units,
        part_capabilities: caps,
    })
}

#[allow(clippy::too_many_arguments)]
pub async fn commit_unit(
    db: &Db,
    keychain: &KeychainState,
    locks: &ProjectLocks,
    project_id: &str,
    unit_key: &str,
    base_version: u64,
    _requested_part_id: Option<&str>,
    requested_action: ProjectAction,
    new_payload: serde_json::Value,
    summary: &str,
    actor: &AuthenticatedUser,
) -> Result<UnitEnvelope, CommitError> {
    let kind = SyncUnitKind::parse(unit_key)
        .ok_or_else(|| CommitError::Other(format!("Invalid unit key '{unit_key}'")))?;
    let _mode_guard = locks.mode_read().await;
    let project_mutex = locks.get(project_id);
    let _guard = project_mutex.lock().await;

    let enc_mode = is_encrypted_mode(db).map_err(CommitError::Other)?;

    // Check existing unit + lock status BEFORE checking baseVersion so unauthorized callers get 403
    let existing: Option<(u64, String, String, Vec<u8>, bool)> = {
        let conn = db.conn.lock().map_err(|_| CommitError::Other("DB lock poisoned".into()))?;
        conn.query_row(
            "SELECT version, updated_at, updated_by, payload_json, is_smk_encrypted
             FROM project_units WHERE project_id = ?1 AND unit_key = ?2",
            params![project_id, unit_key],
            |r| {
                Ok((
                    r.get::<_, i64>(0)? as u64,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get::<_, i64>(4)? != 0,
                ))
            },
        )
        .optional()
        .map_err(|e| CommitError::Other(e.to_string()))?
    };

    let (current_version, updated_by, updated_at, is_locked, current_snapshot) = match existing {
        Some((ver, ua, ub, blob, is_enc)) => {
            let snap = decode_unit_payload(keychain, &blob, is_enc).map_err(CommitError::Other)?;
            let locked = match &kind {
                SyncUnitKind::Annotset(_) => snap
                    .get("annotset")
                    .and_then(|a| a.get("locked"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false),
                SyncUnitKind::Mtd(_) => snap
                    .get("locked")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false),
                _ => false,
            };
            (ver, Some(ub), Some(ua), locked, Some(snap))
        }
        None => (0, None, None, false, None),
    };

    // Derive authoritative part_id & action on the server
    let authoritative_part_id: Option<String> = match &kind {
        SyncUnitKind::Drawing(drw_id) => {
            find_part_id_for_drawing(db, keychain, project_id, drw_id).map_err(CommitError::Other)?
        }
        _ => None,
    };

    let authoritative_action = match &kind {
        SyncUnitKind::PartTree => ProjectAction::EditPartTree,
        SyncUnitKind::Drawing(_) => match requested_action {
            ProjectAction::SelectAnnotset if current_snapshot.is_some() => {
                ProjectAction::SelectAnnotset
            }
            _ => ProjectAction::EditDrawingFiles,
        },
        SyncUnitKind::Annotset(_) | SyncUnitKind::Mtd(_) | SyncUnitKind::Measurement(_) => {
            if current_snapshot.is_none() {
                ProjectAction::CreateChildUnit
            } else if matches!(requested_action, ProjectAction::ManageUnitLifecycleAndAcl) {
                ProjectAction::ManageUnitLifecycleAndAcl
            } else {
                ProjectAction::EditUnitContents
            }
        }
        SyncUnitKind::Asset(_) => {
            if current_snapshot.is_none() {
                ProjectAction::CreateChildUnit
            } else {
                ProjectAction::EditUnitContents
            }
        }
    };

    let resource_pair = kind
        .resource_id()
        .map(|rid| (kind.resource_kind(), rid));
    let ctx = load_permission_context(
        db,
        project_id,
        &actor.user_id,
        authoritative_part_id.as_deref(),
        resource_pair,
        is_locked,
    )
    .map_err(CommitError::Other)?;
    let has_acls = project_has_part_acls(db, project_id).map_err(CommitError::Other)?;
    let via_part_acl = user_has_any_part_access(db, project_id, &actor.user_id).map_err(CommitError::Other)?;
    let is_pa = is_effective_project_admin(db, project_id, actor).map_err(CommitError::Other)?;
    if actor.is_server_admin || is_pa || has_acls || via_part_acl {
        let (_, all_parts) = load_all_parts(db, keychain, project_id).map_err(CommitError::Other)?;
        let caps = resolve_project_part_caps(db, project_id, actor, &all_parts)
            .map_err(CommitError::Other)?;
        let drw_map = build_drawing_part_map(&all_parts);
        let target_pid = authoritative_part_id
            .clone()
            .or_else(|| resolve_unit_part_id(unit_key, Some(&new_payload), &drw_map));
        let part_caps = if actor.is_server_admin {
            Some(EffectivePartCaps::all())
        } else {
            target_pid.as_deref().and_then(|pid| caps.get(pid)).cloned()
        };
        let is_owner = ctx.resource_role == Some(ResourceRole::Owner);
        let allowed = match &kind {
            SyncUnitKind::PartTree => is_pa,
            SyncUnitKind::Drawing(_) => {
                if current_snapshot.is_none() {
                    part_caps.is_some_and(|c| c.drawing_role >= ModuleAccessLevel::Maintainer)
                } else if matches!(authoritative_action, ProjectAction::SelectAnnotset) {
                    part_caps.is_some_and(|c| {
                        c.drawing_role == ModuleAccessLevel::Admin
                            || (c.drawing_role == ModuleAccessLevel::Maintainer && is_owner)
                            || c.annotset_role == ModuleAccessLevel::Admin
                    })
                } else {
                    part_caps.is_some_and(|c| {
                        c.drawing_role == ModuleAccessLevel::Admin
                            || (c.drawing_role == ModuleAccessLevel::Maintainer && is_owner)
                    })
                }
            }
            SyncUnitKind::Annotset(_) => {
                if current_snapshot.is_none() {
                    part_caps.is_some_and(|c| c.annotset_role >= ModuleAccessLevel::Maintainer)
                } else if matches!(authoritative_action, ProjectAction::ManageUnitLifecycleAndAcl) {
                    part_caps.is_some_and(|c| {
                        c.annotset_role == ModuleAccessLevel::Admin
                            || (c.annotset_role == ModuleAccessLevel::Maintainer && is_owner)
                    })
                } else {
                    !is_locked
                        && part_caps.is_some_and(|c| {
                            c.annotset_role == ModuleAccessLevel::Admin
                                || (c.annotset_role == ModuleAccessLevel::Maintainer && is_owner)
                        })
                }
            }
            SyncUnitKind::Mtd(_) => {
                if current_snapshot.is_none() {
                    part_caps.is_some_and(|c| c.metrology_role >= ModuleAccessLevel::Maintainer)
                } else if matches!(authoritative_action, ProjectAction::ManageUnitLifecycleAndAcl) {
                    part_caps.is_some_and(|c| {
                        c.metrology_role == ModuleAccessLevel::Admin
                            || (c.metrology_role == ModuleAccessLevel::Maintainer && is_owner)
                    })
                } else {
                    !is_locked
                        && part_caps.is_some_and(|c| {
                            c.metrology_role == ModuleAccessLevel::Admin
                                || (c.metrology_role == ModuleAccessLevel::Maintainer && is_owner)
                        })
                }
            }
            SyncUnitKind::Measurement(_) => {
                if current_snapshot.is_none() {
                    part_caps.is_some_and(|c| c.measurement_role >= ModuleAccessLevel::Maintainer)
                } else {
                    part_caps.is_some_and(|c| {
                        c.measurement_role == ModuleAccessLevel::Admin
                            || (c.measurement_role == ModuleAccessLevel::Maintainer && is_owner)
                    })
                }
            }
            SyncUnitKind::Asset(_) => {
                actor.is_server_admin || caps.values().any(|c| c.can_edit_contents)
            }
        };
        if !allowed {
            return Err(CommitError::Forbidden(
                "Forbidden: insufficient part/module permission.".to_string(),
            ));
        }
    } else {
        authorize(&ctx, authoritative_action).map_err(|e| CommitError::Forbidden(e.to_string()))?;
    }

    if is_locked && matches!(authoritative_action, ProjectAction::ManageUnitLifecycleAndAcl) {
        if let Some(ref snap) = current_snapshot {
            validate_locked_lifecycle_mutation(&kind, snap, &new_payload)
                .map_err(CommitError::Forbidden)?;
        }
    }

    if current_version != base_version {
        return Err(CommitError::Conflict(ConflictPayload {
            unit_key: unit_key.to_string(),
            current_version,
            updated_by,
            updated_at,
            latest_snapshot: current_snapshot.unwrap_or(serde_json::Value::Null),
        }));
    }

    let new_version = current_version + 1;
    let now = Utc::now().to_rfc3339();
    let (encoded, is_enc) =
        encode_unit_payload(keychain, enc_mode, &new_payload).map_err(CommitError::Other)?;

    let mut conn = db
        .conn
        .lock()
        .map_err(|_| CommitError::Other("DB lock poisoned".into()))?;
    let tx = conn.transaction().map_err(|e| CommitError::Other(e.to_string()))?;
    tx.execute(
        "INSERT INTO project_units (project_id, unit_key, version, updated_at, updated_by, payload_json, is_smk_encrypted)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(project_id, unit_key) DO UPDATE SET
           version = excluded.version,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by,
           payload_json = excluded.payload_json,
           is_smk_encrypted = excluded.is_smk_encrypted",
        params![
            project_id,
            unit_key,
            new_version as i64,
            now,
            actor.username,
            encoded,
            is_enc as i64
        ],
    )
    .map_err(|e| CommitError::Other(e.to_string()))?;

    if current_snapshot.is_none() {
        if let Some(rid) = kind.resource_id() {
            if matches!(
                kind,
                SyncUnitKind::Drawing(_)
                    | SyncUnitKind::Annotset(_)
                    | SyncUnitKind::Mtd(_)
                    | SyncUnitKind::Measurement(_)
            ) {
                tx.execute(
                    "INSERT OR IGNORE INTO resource_acls (project_id, resource_kind, resource_id, user_id, role)
                     VALUES (?1, ?2, ?3, ?4, 'owner')",
                    params![project_id, kind.resource_kind(), rid, actor.user_id],
                )
                .map_err(|e| CommitError::Other(e.to_string()))?;
            }
        }
    }

    tx.execute(
        "UPDATE projects SET updated_at = ?1 WHERE id = ?2",
        params![now, project_id],
    )
    .map_err(|e| CommitError::Other(e.to_string()))?;

    append_audit_log(
        &tx,
        project_id,
        actor,
        kind.resource_kind(),
        kind.resource_id().unwrap_or("part_tree"),
        unit_key,
        if current_snapshot.is_none() {
            "create"
        } else {
            "update"
        },
        summary,
    )
    .map_err(CommitError::Other)?;

    tx.commit().map_err(|e| CommitError::Other(e.to_string()))?;

    Ok(UnitEnvelope {
        unit_key: unit_key.to_string(),
        version: new_version,
        updated_at: now,
        updated_by: actor.username.clone(),
        payload: new_payload,
    })
}

pub async fn delete_unit(
    db: &Db,
    keychain: &KeychainState,
    locks: &ProjectLocks,
    project_id: &str,
    unit_key: &str,
    base_version: u64,
    actor: &AuthenticatedUser,
) -> Result<u64, CommitError> {
    let kind = SyncUnitKind::parse(unit_key)
        .ok_or_else(|| CommitError::Other(format!("Invalid unit key '{unit_key}'")))?;
    if matches!(kind, SyncUnitKind::PartTree) {
        return Err(CommitError::Forbidden("Cannot delete part_tree unit.".to_string()));
    }
    let _mode_guard = locks.mode_read().await;
    let project_mutex = locks.get(project_id);
    let _guard = project_mutex.lock().await;

    let existing: Option<(u64, String, String, Vec<u8>, bool)> = {
        let conn = db.conn.lock().map_err(|_| CommitError::Other("DB lock poisoned".into()))?;
        conn.query_row(
            "SELECT version, updated_at, updated_by, payload_json, is_smk_encrypted
             FROM project_units WHERE project_id = ?1 AND unit_key = ?2",
            params![project_id, unit_key],
            |r| {
                Ok((
                    r.get::<_, i64>(0)? as u64,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get::<_, i64>(4)? != 0,
                ))
            },
        )
        .optional()
        .map_err(|e| CommitError::Other(e.to_string()))?
    };

    let Some((current_version, updated_at, updated_by, blob, is_enc)) = existing else {
        return Ok(base_version);
    };

    let snap = decode_unit_payload(keychain, &blob, is_enc).map_err(CommitError::Other)?;
    let is_locked = match &kind {
        SyncUnitKind::Annotset(_) => snap
            .get("annotset")
            .and_then(|a| a.get("locked"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        SyncUnitKind::Mtd(_) => snap
            .get("locked")
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        _ => false,
    };

    let authoritative_part_id: Option<String> = match &kind {
        SyncUnitKind::Drawing(drw_id) => {
            find_part_id_for_drawing(db, keychain, project_id, drw_id).map_err(CommitError::Other)?
        }
        _ => None,
    };

    let action = match &kind {
        SyncUnitKind::Drawing(_) => ProjectAction::EditDrawingFiles,
        SyncUnitKind::Asset(_) => ProjectAction::EditUnitContents,
        _ => ProjectAction::ManageUnitLifecycleAndAcl,
    };

    let resource_pair = kind.resource_id().map(|rid| (kind.resource_kind(), rid));
    let ctx = load_permission_context(
        db,
        project_id,
        &actor.user_id,
        authoritative_part_id.as_deref(),
        resource_pair,
        is_locked,
    )
    .map_err(CommitError::Other)?;
    let has_acls = project_has_part_acls(db, project_id).map_err(CommitError::Other)?;
    let via_part_acl = user_has_any_part_access(db, project_id, &actor.user_id).map_err(CommitError::Other)?;
    let is_pa = is_effective_project_admin(db, project_id, actor).map_err(CommitError::Other)?;
    if actor.is_server_admin || is_pa || has_acls || via_part_acl {
        let (_, all_parts) = load_all_parts(db, keychain, project_id).map_err(CommitError::Other)?;
        let caps = resolve_project_part_caps(db, project_id, actor, &all_parts)
            .map_err(CommitError::Other)?;
        let drw_map = build_drawing_part_map(&all_parts);
        let target_pid = authoritative_part_id
            .clone()
            .or_else(|| resolve_unit_part_id(unit_key, Some(&snap), &drw_map));
        let part_caps = if actor.is_server_admin {
            Some(EffectivePartCaps::all())
        } else {
            target_pid.as_deref().and_then(|pid| caps.get(pid)).cloned()
        };
        let is_owner = ctx.resource_role == Some(ResourceRole::Owner);
        let allowed = match &kind {
            SyncUnitKind::PartTree => false,
            SyncUnitKind::Drawing(_) => part_caps.is_some_and(|c| {
                c.drawing_role == ModuleAccessLevel::Admin
                    || (c.drawing_role == ModuleAccessLevel::Maintainer && is_owner)
            }),
            SyncUnitKind::Annotset(_) => part_caps.is_some_and(|c| {
                c.annotset_role == ModuleAccessLevel::Admin
                    || (c.annotset_role == ModuleAccessLevel::Maintainer && is_owner)
            }),
            SyncUnitKind::Mtd(_) => part_caps.is_some_and(|c| {
                c.metrology_role == ModuleAccessLevel::Admin
                    || (c.metrology_role == ModuleAccessLevel::Maintainer && is_owner)
            }),
            SyncUnitKind::Measurement(_) => part_caps.is_some_and(|c| {
                c.measurement_role == ModuleAccessLevel::Admin
                    || (c.measurement_role == ModuleAccessLevel::Maintainer && is_owner)
            }),
            SyncUnitKind::Asset(_) => {
                actor.is_server_admin || caps.values().any(|c| c.can_edit_contents)
            }
        };
        if !allowed {
            return Err(CommitError::Forbidden(
                "Forbidden: insufficient module admin permission to delete.".to_string(),
            ));
        }
    } else {
        authorize(&ctx, action).map_err(|e| CommitError::Forbidden(e.to_string()))?;
    }

    if base_version > 0 && current_version != base_version {
        return Err(CommitError::Conflict(ConflictPayload {
            unit_key: unit_key.to_string(),
            current_version,
            updated_by: Some(updated_by),
            updated_at: Some(updated_at),
            latest_snapshot: snap,
        }));
    }

    let new_version = current_version + 1;
    let now = Utc::now().to_rfc3339();
    let mut conn = db
        .conn
        .lock()
        .map_err(|_| CommitError::Other("DB lock poisoned".into()))?;
    let tx = conn.transaction().map_err(|e| CommitError::Other(e.to_string()))?;
    tx.execute(
        "DELETE FROM project_units WHERE project_id = ?1 AND unit_key = ?2",
        params![project_id, unit_key],
    )
    .map_err(|e| CommitError::Other(e.to_string()))?;

    if let Some(rid) = kind.resource_id() {
        let _ = tx.execute(
            "DELETE FROM resource_acls WHERE project_id = ?1 AND resource_kind = ?2 AND resource_id = ?3",
            params![project_id, kind.resource_kind(), rid],
        );
    }

    tx.execute(
        "UPDATE projects SET updated_at = ?1 WHERE id = ?2",
        params![now, project_id],
    )
    .map_err(|e| CommitError::Other(e.to_string()))?;

    append_audit_log(
        &tx,
        project_id,
        actor,
        kind.resource_kind(),
        kind.resource_id().unwrap_or(unit_key),
        unit_key,
        "delete",
        &format!("Deleted {unit_key}"),
    )
    .map_err(CommitError::Other)?;

    tx.commit().map_err(|e| CommitError::Other(e.to_string()))?;
    Ok(new_version)
}

pub async fn update_part_tree_for_user(
    db: &Db,
    keychain: &KeychainState,
    locks: &ProjectLocks,
    project_id: &str,
    updated_visible_parts: Vec<Part>,
    actor: &AuthenticatedUser,
) -> Result<UnitEnvelope, CommitError> {
    let _mode_guard = locks.mode_read().await;
    let project_mutex = locks.get(project_id);
    let _guard = project_mutex.lock().await;

    if !is_effective_project_admin(db, project_id, actor).map_err(CommitError::Other)? {
        return Err(CommitError::Forbidden(
            "Forbidden: Project Admin or Server Admin permission required to edit the BOM part tree."
                .to_string(),
        ));
    }

    let (current_version, _) =
        load_all_parts(db, keychain, project_id).map_err(CommitError::Other)?;
    let merged_parts = updated_visible_parts;

    let enc_mode = is_encrypted_mode(db).map_err(CommitError::Other)?;
    let new_payload = serde_json::to_value(&merged_parts).map_err(|e| CommitError::Other(e.to_string()))?;
    let (encoded, is_enc) =
        encode_unit_payload(keychain, enc_mode, &new_payload).map_err(CommitError::Other)?;
    let new_version = current_version + 1;
    let now = Utc::now().to_rfc3339();

    let mut conn = db
        .conn
        .lock()
        .map_err(|_| CommitError::Other("DB lock poisoned".into()))?;
    let tx = conn.transaction().map_err(|e| CommitError::Other(e.to_string()))?;
    tx.execute(
        "INSERT INTO project_units (project_id, unit_key, version, updated_at, updated_by, payload_json, is_smk_encrypted)
         VALUES (?1, 'part_tree', ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(project_id, unit_key) DO UPDATE SET
           version = excluded.version,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by,
           payload_json = excluded.payload_json,
           is_smk_encrypted = excluded.is_smk_encrypted",
        params![
            project_id,
            new_version as i64,
            now,
            actor.username,
            encoded,
            is_enc as i64
        ],
    )
    .map_err(|e| CommitError::Other(e.to_string()))?;
    tx.execute(
        "UPDATE projects SET updated_at = ?1 WHERE id = ?2",
        params![now, project_id],
    )
    .map_err(|e| CommitError::Other(e.to_string()))?;
    append_audit_log(
        &tx,
        project_id,
        actor,
        "project",
        "part_tree",
        "part_tree",
        "update",
        "Updated part tree on server",
    )
    .map_err(CommitError::Other)?;
    tx.commit().map_err(|e| CommitError::Other(e.to_string()))?;
    drop(conn);

    Ok(UnitEnvelope {
        unit_key: "part_tree".to_string(),
        version: new_version,
        updated_at: now,
        updated_by: actor.username.clone(),
        payload: serde_json::to_value(merged_parts).unwrap(),
    })
}

pub fn set_project_member(
    db: &Db,
    project_id: &str,
    target_user_id: &str,
    is_project_admin: bool,
    actor: &AuthenticatedUser,
) -> Result<(), String> {
    if !actor.is_server_admin {
        let ctx = load_permission_context(db, project_id, &actor.user_id, None, None, false)?;
        authorize(&ctx, ProjectAction::EditPartTree).map_err(|e| e.to_string())?;
    }
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "INSERT INTO project_members (project_id, user_id, is_project_admin)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(project_id, user_id) DO UPDATE SET is_project_admin = excluded.is_project_admin",
        params![project_id, target_user_id, is_project_admin as i64],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn set_part_drawing_admin(
    db: &Db,
    project_id: &str,
    part_id: &str,
    target_user_id: &str,
    grant: bool,
    actor: &AuthenticatedUser,
) -> Result<(), String> {
    let ctx = load_permission_context(db, project_id, &actor.user_id, Some(part_id), None, false)?;
    authorize(&ctx, ProjectAction::ManageDrawingAdmins).map_err(|e| e.to_string())?;
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    if grant {
        conn.execute(
            "INSERT OR IGNORE INTO part_drawing_admins (project_id, part_id, user_id) VALUES (?1, ?2, ?3)",
            params![project_id, part_id, target_user_id],
        )
        .map_err(|e| e.to_string())?;
    } else {
        conn.execute(
            "DELETE FROM part_drawing_admins WHERE project_id = ?1 AND part_id = ?2 AND user_id = ?3",
            params![project_id, part_id, target_user_id],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn set_resource_acl(
    db: &Db,
    project_id: &str,
    resource_kind: &str,
    resource_id: &str,
    target_user_id: &str,
    role: Option<ResourceRole>,
    actor: &AuthenticatedUser,
) -> Result<(), String> {
    let ctx = load_permission_context(
        db,
        project_id,
        &actor.user_id,
        None,
        Some((resource_kind, resource_id)),
        false,
    )?;
    if !ctx.is_project_admin {
        authorize(&ctx, ProjectAction::ManageUnitLifecycleAndAcl).map_err(|e| e.to_string())?;
    }

    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let current_target_role: Option<String> = tx
        .query_row(
            "SELECT role FROM resource_acls WHERE project_id = ?1 AND resource_kind = ?2 AND resource_id = ?3 AND user_id = ?4",
            params![project_id, resource_kind, resource_id, target_user_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let is_removing_or_demoting_owner =
        current_target_role.as_deref() == Some("owner") && role != Some(ResourceRole::Owner);
    if is_removing_or_demoting_owner {
        let owner_count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM resource_acls WHERE project_id = ?1 AND resource_kind = ?2 AND resource_id = ?3 AND role = 'owner'",
                params![project_id, resource_kind, resource_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if owner_count <= 1 {
            return Err("Cannot remove or demote the last Owner of this resource.".to_string());
        }
    }

    match role {
        Some(r) => {
            tx.execute(
                "INSERT INTO resource_acls (project_id, resource_kind, resource_id, user_id, role)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(project_id, resource_kind, resource_id, user_id) DO UPDATE SET role = excluded.role",
                params![project_id, resource_kind, resource_id, target_user_id, r.as_str()],
            )
            .map_err(|e| e.to_string())?;
        }
        None => {
            tx.execute(
                "DELETE FROM resource_acls WHERE project_id = ?1 AND resource_kind = ?2 AND resource_id = ?3 AND user_id = ?4",
                params![project_id, resource_kind, resource_id, target_user_id],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    append_audit_log(
        &tx,
        project_id,
        actor,
        resource_kind,
        resource_id,
        resource_id,
        "acl_change",
        &format!(
            "Updated ACL for user {target_user_id} -> {}",
            role.map(|r| r.as_str()).unwrap_or("none")
        ),
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn get_audit_logs(
    db: &Db,
    project_id: &str,
    user: &AuthenticatedUser,
    limit: usize,
) -> Result<Vec<AuditLogEntry>, String> {
    let ctx = load_permission_context(db, project_id, &user.user_id, None, None, false)?;
    authorize(&ctx, ProjectAction::ViewProject).map_err(|e| e.to_string())?;

    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT id, project_id, timestamp, actor_user_id, actor_username, resource_kind, resource_id, resource_name, action, summary
             FROM audit_logs WHERE project_id = ?1 ORDER BY timestamp DESC LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![project_id, limit as i64], |r| {
            Ok(AuditLogEntry {
                id: r.get(0)?,
                project_id: r.get(1)?,
                timestamp: r.get(2)?,
                actor_user_id: r.get(3)?,
                actor_username: r.get(4)?,
                resource_kind: r.get(5)?,
                resource_id: r.get(6)?,
                resource_name: r.get(7)?,
                action: r.get(8)?,
                summary: r.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectListEntry {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
    pub member_count: u64,
    pub blob_bytes: u64,
    pub encrypted_mode: bool,
    pub is_project_admin: bool,
    pub can_manage_parts: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMemberEntry {
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub is_project_admin: bool,
}

fn dir_files_bytes(dir: &Path) -> u64 {
    let Ok(rd) = fs::read_dir(dir) else {
        return 0;
    };
    let mut total = 0u64;
    for entry in rd.flatten() {
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

pub fn list_projects(
    db: &Db,
    keychain: &KeychainState,
    data_dir: &Path,
    actor: &AuthenticatedUser,
) -> Result<Vec<ProjectListEntry>, String> {
    let enc_mode = is_encrypted_mode(db)?;
    let raw_rows: Vec<(String, String, String, String, u64, bool)> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let sql = if actor.is_server_admin {
            "SELECT p.id, p.name, p.created_at, p.updated_at,
                    (SELECT COUNT(*) FROM project_members pm2 WHERE pm2.project_id = p.id) AS member_count,
                    COALESCE((SELECT pm.is_project_admin FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ?1), 0) AS is_pa
             FROM projects p
             ORDER BY p.updated_at DESC"
        } else {
            "WITH RECURSIVE effective_teams(team_id) AS (
                SELECT team_id FROM team_members WHERE user_id = ?1
                UNION
                SELECT t.parent_id FROM teams t
                JOIN effective_teams et ON t.id = et.team_id
                WHERE t.parent_id IS NOT NULL
             )
             SELECT DISTINCT p.id, p.name, p.created_at, p.updated_at,
                    (SELECT COUNT(*) FROM project_members pm2 WHERE pm2.project_id = p.id) AS member_count,
                    COALESCE((SELECT pm.is_project_admin FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ?1), 0) AS is_pa
             FROM projects p
             LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?1
             WHERE pm.user_id IS NOT NULL
                OR EXISTS (
                    SELECT 1 FROM part_group_members pgm
                    WHERE pgm.project_id = p.id AND pgm.principal_type = 'user' AND pgm.principal_id = ?1
                )
                OR EXISTS (
                    SELECT 1 FROM part_group_members pgm
                    WHERE pgm.project_id = p.id AND pgm.principal_type = 'team'
                      AND pgm.principal_id IN (SELECT team_id FROM effective_teams)
                )
                OR EXISTS (
                    SELECT 1 FROM project_group_members prgm
                    WHERE prgm.project_id = p.id AND prgm.principal_type = 'user' AND prgm.principal_id = ?1
                )
                OR EXISTS (
                    SELECT 1 FROM project_group_members prgm
                    WHERE prgm.project_id = p.id AND prgm.principal_type = 'team'
                      AND prgm.principal_id IN (SELECT team_id FROM effective_teams)
                )
             ORDER BY p.updated_at DESC"
        };
        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map(params![actor.user_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)? as u64,
                    r.get::<_, i64>(5)? != 0,
                ))
            })
            .map_err(|e| e.to_string())?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    let mut out = Vec::new();
    for (id, name, created_at, updated_at, member_count, is_pa_col) in raw_rows {
        let is_project_admin =
            is_pa_col || is_effective_project_admin(db, &id, actor).unwrap_or(false);
        let can_manage_parts = if is_project_admin {
            true
        } else {
            let (_, parts) = load_all_parts(db, keychain, &id).unwrap_or((0, Vec::new()));
            resolve_project_part_caps(db, &id, actor, &parts)
                .map(|m| m.values().any(|c| can_manage_any_scope(false, c)))
                .unwrap_or(false)
        };
        let blob_bytes = dir_files_bytes(&project_blobs_dir(data_dir, &id));
        out.push(ProjectListEntry {
            id,
            name,
            created_at,
            updated_at,
            member_count,
            blob_bytes,
            encrypted_mode: enc_mode,
            is_project_admin,
            can_manage_parts,
        });
    }
    Ok(out)
}

pub fn list_project_members(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    actor: &AuthenticatedUser,
) -> Result<Vec<ProjectMemberEntry>, String> {
    if !actor.is_server_admin {
        let ctx = load_permission_context(db, project_id, &actor.user_id, None, None, false)?;
        authorize(&ctx, ProjectAction::ViewProject).map_err(|e| e.to_string())?;
    }
    let smk = keychain.get_smk()?;
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT pm.user_id, u.username, u.encrypted_profile, pm.is_project_admin
             FROM project_members pm
             JOIN users u ON u.id = pm.user_id
             WHERE pm.project_id = ?1
             ORDER BY u.username ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![project_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<Vec<u8>>>(2)?,
                r.get::<_, i64>(3)? != 0,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        let (user_id, username, enc_profile, is_project_admin) = r.map_err(|e| e.to_string())?;
        let display_name = enc_profile
            .and_then(|blob| smk_decrypt(&smk, &blob).ok())
            .and_then(|b| serde_json::from_slice::<crate::keychain::UserProfile>(&b).ok())
            .map(|p| p.display_name)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| username.clone());
        out.push(ProjectMemberEntry {
            user_id,
            username,
            display_name,
            is_project_admin,
        });
    }
    Ok(out)
}

pub fn remove_project_member(
    db: &Db,
    project_id: &str,
    target_user_id: &str,
    actor: &AuthenticatedUser,
) -> Result<(), String> {
    let ctx = load_permission_context(db, project_id, &actor.user_id, None, None, false)?;
    if !actor.is_server_admin {
        authorize(&ctx, ProjectAction::EditPartTree).map_err(|e| e.to_string())?;
    }
    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "DELETE FROM part_drawing_admins WHERE project_id = ?1 AND user_id = ?2",
        params![project_id, target_user_id],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "DELETE FROM project_members WHERE project_id = ?1 AND user_id = ?2",
        params![project_id, target_user_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn delete_project(
    db: &Db,
    locks: &ProjectLocks,
    data_dir: &Path,
    project_id: &str,
    actor: &AuthenticatedUser,
) -> Result<(), String> {
    if !actor.is_server_admin {
        return Err("Forbidden: only Server Admins can delete projects.".to_string());
    }
    let _mode_guard = locks.mode_read().await;
    let project_mutex = locks.get(project_id);
    let _guard = project_mutex.lock().await;
    {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let n = conn
            .execute("DELETE FROM projects WHERE id = ?1", params![project_id])
            .map_err(|e| e.to_string())?;
        if n == 0 {
            return Err("Project not found.".to_string());
        }
    }
    let proj_dir = data_dir.join("projects").join(project_id);
    if proj_dir.exists() {
        fs::remove_dir_all(&proj_dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub async fn put_blob(
    db: &Db,
    keychain: &KeychainState,
    locks: &ProjectLocks,
    data_dir: &Path,
    project_id: &str,
    archive_path: &str,
    bytes: &[u8],
    actor: &AuthenticatedUser,
) -> Result<(), CommitError> {
    if archive_path.is_empty()
        || archive_path.contains("..")
        || (!archive_path.starts_with("drawings/") && !archive_path.starts_with("assets/"))
    {
        return Err(CommitError::Other("Invalid archivePath.".to_string()));
    }
    let _mode_guard = locks.mode_read().await;
    let project_mutex = locks.get(project_id);
    let _guard = project_mutex.lock().await;

    let (part_id, action) = if let Some(rest) = archive_path.strip_prefix("drawings/") {
        let drw_id = rest.strip_suffix(".pdf").unwrap_or(rest);
        let pid = find_part_id_for_drawing(db, keychain, project_id, drw_id)
            .map_err(CommitError::Other)?;
        (pid, ProjectAction::EditDrawingFiles)
    } else {
        (None, ProjectAction::CreateChildUnit)
    };

    let ctx = load_permission_context(
        db,
        project_id,
        &actor.user_id,
        part_id.as_deref(),
        None,
        false,
    )
    .map_err(CommitError::Other)?;
    let has_acls = project_has_part_acls(db, project_id).map_err(CommitError::Other)?;
    let via_part_acl = user_has_any_part_access(db, project_id, &actor.user_id).map_err(CommitError::Other)?;
    let is_pa = is_effective_project_admin(db, project_id, actor).map_err(CommitError::Other)?;
    if actor.is_server_admin || is_pa || has_acls || via_part_acl {
        let (_, all_parts) = load_all_parts(db, keychain, project_id).map_err(CommitError::Other)?;
        let caps = resolve_project_part_caps(db, project_id, actor, &all_parts)
            .map_err(CommitError::Other)?;
        let allowed = if let Some(pid) = part_id.as_deref() {
            caps.get(pid).is_some_and(|c| c.can_manage_drawings)
        } else {
            actor.is_server_admin
                || caps.values().any(|c| c.can_edit_contents)
        };
        if !allowed {
            return Err(CommitError::Forbidden(
                "Forbidden: Drawing Admin or edit permission required to upload blob.".to_string(),
            ));
        }
    } else {
        authorize(&ctx, action).map_err(|e| CommitError::Forbidden(e.to_string()))?;
    }

    let blobs_dir = project_blobs_dir(data_dir, project_id);
    fs::create_dir_all(&blobs_dir).map_err(|e| CommitError::Other(e.to_string()))?;
    let dest = blobs_dir.join(blob_file_name(archive_path));
    let pw = read_project_password(db, keychain, project_id).map_err(CommitError::Other)?;
    write_blob_to_disk(&dest, &mut Cursor::new(bytes), pw.as_deref())
        .map_err(CommitError::Other)?;
    Ok(())
}

pub async fn get_blob(
    db: &Db,
    keychain: &KeychainState,
    locks: &ProjectLocks,
    data_dir: &Path,
    project_id: &str,
    archive_path: &str,
    actor: &AuthenticatedUser,
) -> Result<Vec<u8>, CommitError> {
    if archive_path.is_empty()
        || archive_path.contains("..")
        || (!archive_path.starts_with("drawings/") && !archive_path.starts_with("assets/"))
    {
        return Err(CommitError::Other("Invalid archivePath.".to_string()));
    }
    let _mode_guard = locks.mode_read().await;
    let has_acls = project_has_part_acls(db, project_id).map_err(CommitError::Other)?;
    let (_, all_parts) = load_all_parts(db, keychain, project_id).map_err(CommitError::Other)?;
    let caps = resolve_project_part_caps(db, project_id, actor, &all_parts).map_err(CommitError::Other)?;
    if !actor.is_server_admin {
        let ctx = load_permission_context(db, project_id, &actor.user_id, None, None, false)
            .map_err(CommitError::Other)?;
        let has_any_visible = caps.values().any(|c| c.can_view);
        if !ctx.is_member && !has_any_visible {
            return Err(CommitError::Forbidden("Forbidden: user is not a member of this project.".into()));
        }
        if has_acls && !ctx.is_project_admin && archive_path.starts_with("drawings/") {
            let mut allowed_drawing = false;
            let drw_map = build_drawing_part_map(&all_parts);
            let rows: Vec<(String, Vec<u8>, bool)> = {
                let conn = db.conn.lock().map_err(|_| CommitError::Other("DB lock poisoned".into()))?;
                let mut stmt = conn
                    .prepare("SELECT unit_key, payload_json, is_smk_encrypted FROM project_units WHERE project_id = ?1 AND unit_key LIKE 'drawing:%'")
                    .map_err(|e| CommitError::Other(e.to_string()))?;
                let mapped = stmt
                    .query_map(params![project_id], |r| {
                        Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?, r.get::<_, i64>(2)? != 0))
                    })
                    .map_err(|e| CommitError::Other(e.to_string()))?;
                mapped.collect::<Result<Vec<_>, _>>().map_err(|e| CommitError::Other(e.to_string()))?
            };
            for (ukey, blob, is_enc) in rows {
                if let Ok(val) = decode_unit_payload(keychain, &blob, is_enc) {
                    if val.get("archivePath").and_then(|v| v.as_str()) == Some(archive_path) {
                        if let Some(drw_id) = ukey.strip_prefix("drawing:") {
                            if let Some(pid) = drw_map.get(drw_id) {
                                if caps.get(pid).is_some_and(|c| {
                                    c.drawing_role >= ModuleAccessLevel::Access
                                        || c.annotset_role >= ModuleAccessLevel::Access
                                }) {
                                    allowed_drawing = true;
                                }
                            }
                        }
                        break;
                    }
                }
            }
            if !allowed_drawing {
                return Err(CommitError::Forbidden("Forbidden: part access required for this drawing.".into()));
            }
        }
    }

    let path = project_blobs_dir(data_dir, project_id).join(blob_file_name(archive_path));
    if !path.exists() {
        return Err(CommitError::Other("Blob not found.".to_string()));
    }
    let pw = read_project_password(db, keychain, project_id).map_err(CommitError::Other)?;
    let is_enc = is_blob_encrypted(&path).map_err(CommitError::Other)?;
    if is_enc {
        let pw = pw.ok_or_else(|| CommitError::Other("Missing project encryption key.".into()))?;
        let file = File::open(&path).map_err(|e| CommitError::Other(e.to_string()))?;
        let len = file.metadata().map_err(|e| CommitError::Other(e.to_string()))?.len();
        let mut reader = EncryptedSeekableReader::open(file, len, &pw)
            .map_err(|e| CommitError::Other(e.to_string()))?;
        let mut out = Vec::new();
        reader.read_to_end(&mut out).map_err(|e| CommitError::Other(e.to_string()))?;
        Ok(out)
    } else {
        fs::read(&path).map_err(|e| CommitError::Other(e.to_string()))
    }
}

pub async fn enable_encrypted_mode(
    db: &Db,
    keychain: &KeychainState,
    locks: &ProjectLocks,
    data_dir: &Path,
    mode_password: &str,
    actor: &AuthenticatedUser,
) -> Result<(), String> {
    if !actor.is_server_admin {
        return Err("Forbidden: only Server Admins can enable Encrypted Mode.".to_string());
    }
    let _mode_guard = locks.mode_write().await;
    if is_encrypted_mode(db)? {
        return Err("Encrypted Mode is already enabled.".to_string());
    }
    let smk = keychain.get_smk()?;
    let mode_hash = hash_password(mode_password)?;

    let project_ids: Vec<String> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn.prepare("SELECT id FROM projects").map_err(|e| e.to_string())?;
        let rows = stmt.query_map([], |r| r.get(0)).map_err(|e| e.to_string())?;
        let mut ids = Vec::new();
        for r in rows {
            ids.push(r.map_err(|e| e.to_string())?);
        }
        ids
    };

    for pid in &project_ids {
        let existing_enc_pw: Option<Vec<u8>> = {
            let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
            conn.query_row(
                "SELECT encrypted_qone_password FROM project_keys WHERE project_id = ?1",
                params![pid],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
        };
        let pw = match existing_enc_pw {
            Some(blob) => {
                String::from_utf8(smk_decrypt(&smk, &blob)?).map_err(|e| e.to_string())?
            }
            None => {
                let pw = generate_project_qone_password();
                let enc_pw = smk_encrypt(&smk, pw.as_bytes())?;
                let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
                conn.execute(
                    "INSERT OR REPLACE INTO project_keys (project_id, encrypted_qone_password) VALUES (?1, ?2)",
                    params![pid, enc_pw],
                )
                .map_err(|e| e.to_string())?;
                pw
            }
        };
        let blobs_dir = project_blobs_dir(data_dir, pid);
        if blobs_dir.exists() {
            for entry in fs::read_dir(&blobs_dir).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let p = entry.path();
                if p.is_file() && !is_blob_encrypted(&p)? {
                    let mut f = File::open(&p).map_err(|e| e.to_string())?;
                    write_blob_to_disk(&p, &mut f, Some(&pw))?;
                }
            }
        }
    }

    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let plain_units: Vec<(String, String, Vec<u8>)> = {
        let mut stmt = tx
            .prepare("SELECT project_id, unit_key, payload_json FROM project_units WHERE is_smk_encrypted = 0")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        out
    };
    for (pid, uk, raw) in plain_units {
        let enc = smk_encrypt(&smk, &raw)?;
        tx.execute(
            "UPDATE project_units SET payload_json = ?1, is_smk_encrypted = 1 WHERE project_id = ?2 AND unit_key = ?3",
            params![enc, pid, uk],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "UPDATE server_meta SET encrypted_mode = 1, mode_password_hash = ?1 WHERE id = 1",
        params![mode_hash],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn disable_encrypted_mode(
    db: &Db,
    keychain: &KeychainState,
    locks: &ProjectLocks,
    data_dir: &Path,
    mode_password: &str,
    actor: &AuthenticatedUser,
) -> Result<(), String> {
    if !actor.is_server_admin {
        return Err("Forbidden: only Server Admins can disable Encrypted Mode.".to_string());
    }
    let _mode_guard = locks.mode_write().await;
    let smk = keychain.get_smk()?;
    let mode_hash: Option<String> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT mode_password_hash FROM server_meta WHERE id = 1",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?
    };
    let hash = mode_hash.ok_or_else(|| "Encrypted Mode is not enabled.".to_string())?;
    if !verify_password(mode_password, &hash) {
        return Err("Incorrect Encrypted Mode password.".to_string());
    }

    let keys: Vec<(String, Vec<u8>)> = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare("SELECT project_id, encrypted_qone_password FROM project_keys")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| e.to_string())?);
        }
        list
    };

    for (pid, enc_pw) in keys {
        let pw = String::from_utf8(smk_decrypt(&smk, &enc_pw)?).map_err(|e| e.to_string())?;
        let blobs_dir = project_blobs_dir(data_dir, &pid);
        if blobs_dir.exists() {
            for entry in fs::read_dir(&blobs_dir).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let p = entry.path();
                if p.is_file() && is_blob_encrypted(&p)? {
                    let file = File::open(&p).map_err(|e| e.to_string())?;
                    let len = file.metadata().map_err(|e| e.to_string())?.len();
                    let mut dec =
                        EncryptedSeekableReader::open(file, len, &pw).map_err(|e| e.to_string())?;
                    write_blob_to_disk(&p, &mut dec, None)?;
                }
            }
        }
    }

    let mut conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let enc_units: Vec<(String, String, Vec<u8>)> = {
        let mut stmt = tx
            .prepare("SELECT project_id, unit_key, payload_json FROM project_units WHERE is_smk_encrypted = 1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        out
    };
    for (pid, uk, blob) in enc_units {
        let raw = smk_decrypt(&smk, &blob)?;
        tx.execute(
            "UPDATE project_units SET payload_json = ?1, is_smk_encrypted = 0 WHERE project_id = ?2 AND unit_key = ?3",
            params![raw, pid, uk],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute("DELETE FROM project_keys", []).map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE server_meta SET encrypted_mode = 0, mode_password_hash = NULL WHERE id = 1",
        [],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::create_user;
    use crate::keychain::{create_admin, reveal_project_key};
    use qone_core::archive::{read_qone_with_password, write_qone_atomic_with_password};
    use tempfile::tempdir;

    #[tokio::test]
    async fn import_commit_occ_acl_and_encrypted_export_roundtrip() {
        let dir = tempdir().unwrap();
        let db = Db::open(dir.path()).unwrap();
        let kc = KeychainState::default();
        let locks = ProjectLocks::default();

        let admin_id = create_admin(&db, &kc, "admin", "Admin", "admin-pw").unwrap();
        let admin = AuthenticatedUser {
            user_id: admin_id,
            username: "admin".into(),
            display_name: "Admin".into(),
            is_server_admin: true,
            must_change_password: false,
        };
        let bob_id =
            create_user(&db, &kc, "bob", "Bob", None, "bob-pw", true).unwrap();
        let bob = AuthenticatedUser {
            user_id: bob_id.clone(),
            username: "bob".into(),
            display_name: "Bob".into(),
            is_server_admin: false,
            must_change_password: false,
        };

        // Create local .qone and import it
        let src_qone = dir.path().join("src.qone");
        let mut pdata = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "local-1".into(),
            name: "Collab Project".into(),
            created_at: "2026-12-14T00:00:00Z".into(),
            updated_at: "2026-12-14T00:00:00Z".into(),
            parts: vec![],
            drawings: vec![],
            dimensions: vec![],
            point_groups: vec![],
            measurements: vec![MeasurementDataset {
                id: "meas-1".into(),
                part_id: "part-1".into(),
                drawing_id: "drw-1".into(),
                annotset_id: "ann-1".into(),
                dataset_type: "cpk".into(),
                name: "CPK 1".into(),
                created_at: "2026-12-14T00:00:00Z".into(),
                updated_at: None,
                created_by: None,
                updated_by: None,
                attribute_columns: vec![],
                rows: vec![],
                requirement_column_modes: HashMap::new(),
                excluded_dimension_ids: vec![],
            }],
            assets: vec![],
            metrology_designs: vec![],
            workspace_state: None,
        };
        write_qone_atomic_with_password(&src_qone, &pdata, &HashMap::new(), &HashMap::new(), None)
            .unwrap();

        let pid = import_qone_project(&db, &kc, &locks, dir.path(), &src_qone, None, &admin)
            .await
            .unwrap();
        set_project_member(&db, &pid, &bob_id, false, &admin).unwrap();
        set_resource_acl(
            &db,
            &pid,
            "measurement",
            "meas-1",
            &bob_id,
            Some(ResourceRole::Contributor),
            &admin,
        )
        .unwrap();

        // Last-Owner guard blocks removing admin as sole owner
        assert!(set_resource_acl(
            &db,
            &pid,
            "measurement",
            "meas-1",
            &admin.user_id,
            None,
            &admin
        )
        .is_err());

        // Bob commits measurement:1
        pdata.measurements[0].name = "CPK Updated".into();
        let env = commit_unit(
            &db,
            &kc,
            &locks,
            &pid,
            "measurement:meas-1",
            1,
            None,
            ProjectAction::EditUnitContents,
            serde_json::to_value(&pdata.measurements[0]).unwrap(),
            "Renamed measurement",
            &bob,
        )
        .await
        .unwrap();
        assert_eq!(env.version, 2);

        // Stale baseVersion=1 returns OCC Conflict
        let conflict = commit_unit(
            &db,
            &kc,
            &locks,
            &pid,
            "measurement:meas-1",
            1,
            None,
            ProjectAction::EditUnitContents,
            serde_json::to_value(&pdata.measurements[0]).unwrap(),
            "Stale write",
            &admin,
        )
        .await
        .unwrap_err();
        assert!(matches!(conflict, CommitError::Conflict(c) if c.current_version == 2));

        // Enable Encrypted Mode
        enable_encrypted_mode(&db, &kc, &locks, dir.path(), "mode-secret", &admin)
            .await
            .unwrap();
        assert!(reveal_project_key(&db, &kc, &pid, false).is_err());
        let server_key = reveal_project_key(&db, &kc, &pid, true).unwrap();
        assert!(!server_key.is_empty());

        // Non-admin export requires export password
        let bob_export = dir.path().join("bob-offline.qone");
        assert!(export_qone_project(&db, &kc, &locks, dir.path(), &pid, &bob, None, &bob_export)
            .await
            .is_err());
        export_qone_project(
            &db,
            &kc,
            &locks,
            dir.path(),
            &pid,
            &bob,
            Some("bob-export-pw"),
            &bob_export,
        )
        .await
        .unwrap();
        let (opened, _, _, _) =
            read_qone_with_password(&bob_export, Some("bob-export-pw")).unwrap();
        assert_eq!(opened.measurements[0].name, "CPK Updated");
        assert!(!get_audit_logs(&db, &pid, &bob, 10).unwrap().is_empty());
    }
}
